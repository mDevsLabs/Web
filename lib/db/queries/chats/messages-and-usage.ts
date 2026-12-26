import "server-only";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  ne,
  notInArray,
  sql,
} from "drizzle-orm";
import { resolveBillableTotal } from "@/lib/agent/usage";
import { ChatbotError } from "@/lib/errors";
import {
  chat,
  chatSecurity,
  type DBMessage,
  message,
  stream,
  vote,
} from "../../schema";
import * as connection from "../connection";
import { _rawClient, dbReady, getRawClient } from "../connection";

export async function saveMessages({ messages }: { messages: DBMessage[] }) {
  if (messages.length === 0) {
    return [];
  }
  try {
    const db = await dbReady();
    return await db.transaction(async (tx) => {
      const result = await tx
        .insert(message)
        .values(messages)
        .onConflictDoNothing({ target: message.id });

      // Met à jour `lastMessageAt` avec l'horodatage le plus récent des messages
      // enregistrés afin que le tri de l'historique reflète le dernier message.
      // Une seule requête groupée (UPDATE ... FROM VALUES) au lieu d'un UPDATE par
      // conversation : le lot touchait N chats, donc N allers-retours Neon.
      const latestByChat = new Map<string, number>();
      for (const msg of messages) {
        const ts = msg.createdAt
          ? new Date(msg.createdAt).getTime()
          : Date.now();
        const prev = latestByChat.get(msg.chatId) ?? 0;
        if (ts > prev) {
          latestByChat.set(msg.chatId, ts);
        }
      }
      const latestEntries = [...latestByChat.entries()];
      if (latestEntries.length > 0) {
        const values = sql.join(
          latestEntries.map(
            ([targetChatId, maxMs]) =>
              sql`(${targetChatId}::uuid, ${new Date(maxMs).toISOString()}::timestamp)`
          ),
          sql`, `
        );
        await tx.execute(sql`
          UPDATE "Chat" AS c
          SET "lastMessageAt" = GREATEST(c."lastMessageAt", v.ts)
          FROM (VALUES ${values}) AS v(id, ts)
          WHERE c.id = v.id
        `);
      }

      return result;
    });
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function updateMessage({
  id,
  chatId,
  userId,
  parts,
}: {
  id: string;
  /** Conversation attendue : un identifiant de message seul n'est pas une
   *  autorisation. Une écriture qui ne matche pas la conversation modifie
   *  0 ligne au lieu d'écrire dans le fil d'un autre. */
  chatId: string;
  parts: DBMessage["parts"];
  /** Défense en profondeur : si fourni, la conversation doit appartenir au
   *  compte. Les appelants qui la tiennent d'une session le fournissent. */
  userId?: string;
}) {
  try {
    const db = await dbReady();
    const conditions = [eq(message.id, id), eq(message.chatId, chatId)];
    if (userId) {
      conditions.push(
        inArray(
          message.chatId,
          db
            .select({ id: chat.id })
            .from(chat)
            .where(
              and(
                eq(chat.id, chatId),
                sql`${chat.userId}::text = ${userId}::text`
              )
            )
        )
      );
    }
    return await db
      .update(message)
      .set({ parts })
      .where(and(...conditions));
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getMessagesByChatId({
  id,
  limit,
}: {
  id: string;
  /**
   * Nombre maximal de messages, en gardant les PLUS RÉCENTS.
   *
   * `undefined` conserve le contrat historique (tout l'historique), utilisé
   * par l'interface, les exports et les forks. Le prompt IA, lui, n'a pas
   * besoin de rejouer des centaines de messages : la borne évite de charger
   * et de convertir un historique entier à chaque tour.
   */
  limit?: number;
}) {
  if (!id || typeof id !== "string") {
    return [];
  }
  try {
    const db = await dbReady();
    if (limit && limit > 0) {
      // Tri décroissant pour prendre la FIN de l'historique, puis remise en
      // ordre chronologique : le modèle reçoit la conversation dans le bon
      // sens, et la coupure ne retire que les messages les plus anciens.
      const recent = await db
        .select()
        .from(message)
        .where(eq(message.chatId, id))
        .orderBy(desc(message.createdAt))
        .limit(limit);
      return recent.reverse();
    }
    return await db
      .select()
      .from(message)
      .where(eq(message.chatId, id))
      .orderBy(asc(message.createdAt));
  } catch {
    return [];
  }
}

/**
 * Historique complet d'un utilisateur, à plat, pour l'export Markdown.
 *
 * Une seule requête, et non `getChatsByUserId` suivi d'un
 * `getMessagesByChatId` par conversation : l'export porte sur TOUT
 * l'historique, donc la variante N+1 reviendrait à faire une requête par
 * discussion — plusieurs centaines sur un compte ancien. Le groupement par
 * `chatId` est fait par l'appelant.
 *
 * `userId` est comparé en texte : la colonne est un `text` et contient
 * indifféremment un uuid, un pseudo ou un e-mail selon l'origine de la ligne.
 */
export async function getMessagesForExportByUserId({
  userId,
  limit,
}: {
  userId: string;
  limit: number;
}): Promise<
  {
    chatCreatedAt: Date;
    chatId: string;
    chatTags: string[];
    chatTitle: string;
    createdAt: Date;
    parts: unknown;
    role: string;
  }[]
> {
  try {
    const db = await dbReady();
    return (await db
      .select({
        chatCreatedAt: chat.createdAt,
        chatId: chat.id,
        chatTags: chat.tags,
        chatTitle: chat.title,
        createdAt: message.createdAt,
        parts: message.parts,
        role: message.role,
      })
      .from(message)
      .innerJoin(chat, eq(message.chatId, chat.id))
      .where(
        and(
          sql`${chat.userId}::text = ${userId}::text`,
          // Le fil May possède son propre export dédié et n'apparaît jamais
          // dans les exports ordinaires de conversations.
          ne(chat.mode, "may"),
          // Une conversation sécurisée est exclue de l'export global : le
          // fichier ne doit pas contourner un PIN. Son export individuel reste
          // disponible après déverrouillage.
          sql`NOT EXISTS (
            SELECT 1 FROM "ChatSecurity" cs WHERE cs."chatId" = ${chat.id}
          )`
        )
      )
      .orderBy(desc(chat.createdAt), asc(message.createdAt))
      .limit(limit)) as never;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function messageBelongsToChat({
  chatId,
  messageId,
}: {
  chatId: string;
  messageId: string;
}): Promise<boolean> {
  try {
    const db = await dbReady();
    const [row] = await db
      .select({ id: message.id })
      .from(message)
      .where(and(eq(message.chatId, chatId), eq(message.id, messageId)))
      .limit(1);
    return Boolean(row);
  } catch {
    return false;
  }
}

export async function voteMessage({
  chatId,
  messageId,
  type,
}: {
  chatId: string;
  messageId: string;
  type: "up" | "down";
}) {
  try {
    const db = await dbReady();
    const isUpvoted = type === "up";
    return await db
      .insert(vote)
      .values({
        chatId,
        isUpvoted,
        messageId,
      })
      .onConflictDoUpdate({
        set: { isUpvoted },
        target: [vote.chatId, vote.messageId],
      });
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getVotesByChatId({ id }: { id: string }) {
  try {
    const db = await dbReady();
    return await db.select().from(vote).where(eq(vote.chatId, id));
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getMessageById({ id }: { id: string }) {
  try {
    const db = await dbReady();
    return await db.select().from(message).where(eq(message.id, id));
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function deleteMessagesByChatIdAfterTimestamp({
  chatId,
  timestamp,
}: {
  chatId: string;
  timestamp: Date;
}) {
  try {
    const db = await dbReady();
    const messagesToDelete = await db
      .select({ id: message.id })
      .from(message)
      .where(
        and(eq(message.chatId, chatId), gte(message.createdAt, timestamp))
      );

    const messageIds = messagesToDelete.map((m) => m.id);

    if (messageIds.length > 0) {
      await db
        .delete(vote)
        .where(
          and(eq(vote.chatId, chatId), inArray(vote.messageId, messageIds))
        );

      return await db
        .delete(message)
        .where(
          and(eq(message.chatId, chatId), inArray(message.id, messageIds))
        );
    }
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

/**
 * Volet « suppression » du remplacement différé d'une régénération (truncate).
 *
 * Supprime les messages du chat POSTÉRIEURS au message repère — jamais le
 * repère lui-même — sauf ceux de la liste blanche (`keepIds` : la nouvelle
 * réponse et les messages du tour en cours), ainsi que leurs votes.
 *
 * Cette fonction n'est appelée qu'APRÈS la persistance de la nouvelle réponse
 * (issue #46) : supprimer avant, c'était détruire le tour valide dès qu'une
 * génération échouait. Un repère introuvable ou hors du chat ne supprime rien
 * (fail-safe : la perte n'est jamais dans le sens de l'effacement).
 */
export async function deleteMessagesAfterMessageId({
  chatId,
  keepIds,
  messageId,
}: {
  chatId: string;
  keepIds: string[];
  messageId: string;
}): Promise<string[]> {
  try {
    const db = await dbReady();
    return await db.transaction(async (tx) => {
      const [anchor] = await tx
        .select({ createdAt: message.createdAt, id: message.id })
        .from(message)
        .where(and(eq(message.chatId, chatId), eq(message.id, messageId)))
        .limit(1);
      if (!anchor) {
        return [];
      }
      const trailing = await tx
        .select({ id: message.id })
        .from(message)
        .where(
          and(
            eq(message.chatId, chatId),
            gt(message.createdAt, anchor.createdAt),
            keepIds.length > 0 ? notInArray(message.id, keepIds) : undefined
          )
        );
      const trailingIds = trailing.map((row) => row.id);
      if (trailingIds.length === 0) {
        return [];
      }
      await tx
        .delete(vote)
        .where(
          and(eq(vote.chatId, chatId), inArray(vote.messageId, trailingIds))
        );
      await tx
        .delete(message)
        .where(
          and(eq(message.chatId, chatId), inArray(message.id, trailingIds))
        );
      return trailingIds;
    });
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function updateChatVisibilityById({
  chatId,
  visibility,
}: {
  chatId: string;
  visibility: "private" | "public";
}) {
  try {
    const db = await dbReady();
    // Invariant : une conversation privée ne conserve jamais de PIN. Le
    // passage en privé efface la ligne dans la même transaction que la
    // visibilité ; les appelants refusent d'abord le changement si la session
    // n'est pas déverrouillée (le PIN ne se retire pas sans le connaître).
    return await db.transaction(async (tx) => {
      const result = await tx
        .update(chat)
        .set({ visibility })
        .where(eq(chat.id, chatId))
        .returning();
      if (visibility === "private") {
        await tx.delete(chatSecurity).where(eq(chatSecurity.chatId, chatId));
      }
      return result;
    });
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function updateChatTitleById({
  chatId,
  title,
}: {
  chatId: string;
  title: string;
}) {
  try {
    const db = await dbReady();
    return await db.update(chat).set({ title }).where(eq(chat.id, chatId));
  } catch {
    // Best effort title update.
  }
}

export async function getMessageCountByUserId({
  id,
  differenceInHours,
}: {
  id: string;
  differenceInHours: number;
}) {
  try {
    const db = await dbReady();
    const cutoffTime = new Date(
      Date.now() - differenceInHours * 60 * 60 * 1000
    );

    const [stats] = await db
      .select({ count: count(message.id) })
      .from(message)
      .innerJoin(chat, eq(message.chatId, chat.id))
      .where(
        and(
          sql`${chat.userId}::text = ${id}::text`,
          gte(message.createdAt, cutoffTime),
          eq(message.role, "user")
        )
      )
      .execute();

    return stats?.count ?? 0;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function createStreamId({
  streamId,
  chatId,
}: {
  streamId: string;
  chatId: string;
}) {
  try {
    const db = await dbReady();
    await db
      .insert(stream)
      .values({ chatId, createdAt: new Date(), id: streamId });
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getStreamIdsByChatId({ chatId }: { chatId: string }) {
  try {
    const db = await dbReady();
    const streamIds = await db
      .select({ id: stream.id })
      .from(stream)
      .where(eq(stream.chatId, chatId))
      .orderBy(asc(stream.createdAt))
      .execute();

    return streamIds.map(({ id }) => id);
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function recordTokenUsage({
  userId,
  userEmail,
  inputTokens = 0,
  outputTokens = 0,
  reasoningTokens = 0,
  totalTokens = 0,
  model = "default",
  isGhostMode = false,
  idempotencyKey,
  chatId = null,
  chatMode = null,
  chatProjectId = null,
  reservedTokens = 0,
}: {
  userId: string;
  userEmail?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  // Décomposition du quota : les tokens de réflexion sont un sous-ensemble des
  // tokens de sortie côté fournisseur, mais l'AI SDK les sort de `outputTokens`.
  // Ils sont donc comptés à part pour rester lisibles, et inclus dans
  // `actualTotal` s'ils n'y sont pas déjà.
  reasoningTokens?: number;
  totalTokens?: number;
  model?: string;
  isGhostMode?: boolean;
  idempotencyKey?: string;
  // Conversation à l'origine de l'appel (migration 0033). Facultatif : les
  // lignes de planification peuvent être écrites sans conversation persistée.
  // Volontairement hors du chemin critique du quota — une colonne NOT NULL
  // ferait échouer le débit, qui doit rester garanti même si `UsageEvent` est
  // en retard de migration (le `catch` plus bas conserve alors le débit).
  chatId?: string | null;
  // Mode et projet de cette conversation, figés ici (migration 0035) : la
  // jointure `Chat` disparaît avec la conversation, et `Chat.projectId` est en
  // `ON DELETE SET NULL`. Un filtre de la page Statistiques appliqué plus tard
  // ne doit donc pas dépendre du fait que la conversation existe encore.
  chatMode?: "chat" | "agent" | "plan" | "may" | null;
  chatProjectId?: string | null;
  /** Jetons déjà réservés atomiquement avant l'appel (C-19) à réconcilier. */
  reservedTokens?: number;
}) {
  const actualTotal = resolveBillableTotal({
    inputTokens,
    outputTokens,
    reasoningTokens,
    totalTokens,
  });

  if (
    actualTotal <= 0 &&
    (!inputTokens || inputTokens <= 0) &&
    (!outputTokens || outputTokens <= 0)
  ) {
    if (reservedTokens && reservedTokens > 0 && (userId || userEmail)) {
      await releaseWeeklyTokenUsage({
        reservedTokens,
        userId: userId || userEmail || "",
      });
    }
    return;
  }

  try {
    // Calcul du début de la semaine (Lundi 00:00 UTC)
    const now = new Date();
    const day = now.getUTCDay();
    const diff = now.getUTCDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), diff)
    );
    const weekStartStr = monday.toISOString().split("T")[0];

    const targetUserId = userId || userEmail || "";
    if (!targetUserId) {
      return;
    }

    const hasDbUrl = Boolean(
      process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
    );
    const httpSql =
      hasDbUrl && typeof connection.getHttpSql === "function"
        ? connection.getHttpSql()
        : null;

    const runQuery = async (
      query: string,
      params: (string | number | boolean | null)[]
    ) => {
      const execute = async () => {
        if (httpSql) {
          return httpSql.query(query, params);
        }
        await dbReady();
        if (!_rawClient) {
          return null;
        }
        return _rawClient.unsafe(query, params);
      };
      try {
        return await execute();
      } catch (err) {
        const code = (err as { code?: string })?.code;
        const msg = err instanceof Error ? err.message : String(err);
        const isTransient =
          code === "CONNECT_TIMEOUT" ||
          code === "ETIMEDOUT" ||
          code === "ECONNRESET" ||
          /CONNECT_TIMEOUT|ETIMEDOUT|fetch failed|socket hang up/i.test(msg);
        if (!isTransient) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
        return await execute();
      }
    };

    // weekly_usage.user_id est un INTEGER (table plateforme partagée avec le
    // backend mAI : handleGetUsage passe un integer). On n'y débite que les
    // identifiants numériques (users.id) ; les autres formats (uuid, emails)
    // ne sont pas comptabilisés ici — le quota hebdomadaire reste cohérent.
    const numericUserId = String(targetUserId).match(/^\d+$/)?.[0] ?? null;

    // Sans clé d'idempotence, l'événement reçoit un identifiant neuf : il est
    // bien enregistré, une seule fois, et le débit reste attaché à CETTE
    // insertion. Auparavant les appels sans clé n'écrivaient pas UsageEvent.
    const safeKey = (idempotencyKey ?? crypto.randomUUID()).slice(0, 256);
    const safeInputTokens = Math.max(0, Math.floor(inputTokens || 0));
    const safeOutputTokens = Math.max(0, Math.floor(outputTokens || 0));
    const safeReasoningTokens = Math.max(0, Math.floor(reasoningTokens || 0));
    const safeTotalTokens = Math.max(0, Math.floor(actualTotal));
    // Un `chatId` non uuid (identifiant historique d'une autre forme) doit
    // faire perdre le lien, pas l'INSERT : on l'écarte plutôt que de laisser
    // Postgres rejeter l'ensemble de la ligne.
    const safeChatId =
      chatId && /^[0-9a-fA-F-]{36}$/.test(chatId) ? chatId : null;
    // Même règle que pour `chatId` : un identifiant de projet mal formé perd
    // l'attribution, il ne doit pas faire échouer l'INSERT entier.
    const safeChatProjectId =
      chatProjectId && /^[0-9a-fA-F-]{36}$/.test(chatProjectId)
        ? chatProjectId
        : null;
    const safeChatMode =
      chatMode === "agent" ||
      chatMode === "chat" ||
      chatMode === "plan" ||
      chatMode === "may"
        ? chatMode
        : null;

    /**
     * UN aller-retour pour les deux écritures qui comptent.
     *
     * Priorité au driver HTTP serverless Neon (`httpSql`) afin d'éliminer les
     * `CONNECT_TIMEOUT` TCP lors des démarrages à froid Vercel.
     */
    const insertUsage = async (
      withChatId: boolean,
      withAttribution: boolean
    ) => {
      const columns = [
        "id",
        "userId",
        "model",
        "inputTokens",
        "outputTokens",
        "reasoningTokens",
        "totalTokens",
        "isGhostMode",
      ];
      const values: (string | number | boolean | null)[] = [
        safeKey,
        targetUserId,
        model,
        safeInputTokens,
        safeOutputTokens,
        safeReasoningTokens,
        safeTotalTokens,
        isGhostMode,
      ];
      if (withChatId) {
        columns.push("chatId");
        values.push(safeChatId);
      }
      if (withAttribution) {
        columns.push("chatMode", "chatProjectId");
        values.push(safeChatMode, safeChatProjectId);
      }
      const placeholders = columns.map((column, index) => {
        const position = `$${index + 1}`;
        if (column === "chatId" || column === "chatProjectId") {
          return `${position}::uuid`;
        }
        if (column === "chatMode") {
          return `${position}::varchar`;
        }
        return position;
      });
      const userIdParam = values.length + 1;
      const weekParam = values.length + 2;
      const totalParam = values.length + 3;
      const reservedParam = values.length + 4;
      const safeReservedTokens = Math.max(0, Math.floor(reservedTokens || 0));
      const query = `WITH inserted AS (
          INSERT INTO "UsageEvent" (${columns.map((column) => `"${column}"`).join(", ")})
          VALUES (${placeholders.join(", ")})
          ON CONFLICT ("id") DO NOTHING
          RETURNING "id"
        ), debited AS (
          INSERT INTO weekly_usage (user_id, week_start, tokens_used)
          SELECT $${userIdParam}::int, $${weekParam}::date, GREATEST(0, $${totalParam}::int - $${reservedParam}::int)
          FROM inserted
          WHERE $${userIdParam}::int IS NOT NULL
          ON CONFLICT (user_id, week_start)
          DO UPDATE SET tokens_used = GREATEST(0, weekly_usage.tokens_used + $${totalParam}::int - $${reservedParam}::int)
        )
        SELECT "id" FROM inserted`;
      return runQuery(query, [
        ...values,
        numericUserId ? Number(numericUserId) : null,
        weekStartStr,
        safeTotalTokens,
        safeReservedTokens,
      ]);
    };

    try {
      const attempts: [boolean, boolean][] = [
        [true, true],
        [true, false],
        [false, false],
      ];
      for (const [withChatId, withAttribution] of attempts) {
        try {
          await insertUsage(withChatId, withAttribution);
          return;
        } catch (tierError) {
          if ((tierError as { code?: string })?.code !== "42703") {
            throw tierError;
          }
        }
      }

      // Repli ultime : aucune colonne d'attribution n'est disponible. Le quota
      // hebdomadaire reste débité (en réconciliant la réservation préalable).
      if (numericUserId) {
        const safeReservedTokens = Math.max(0, Math.floor(reservedTokens || 0));
        await runQuery(
          `INSERT INTO weekly_usage (user_id, week_start, tokens_used)
           VALUES ($1::int, $2::date, GREATEST(0, $3::int - $4::int))
           ON CONFLICT (user_id, week_start)
           DO UPDATE SET tokens_used = GREATEST(0, weekly_usage.tokens_used + $3::int - $4::int)`,
          [
            Number(numericUserId),
            weekStartStr,
            safeTotalTokens,
            safeReservedTokens,
          ]
        );
      }
      console.warn(
        "UsageEvent indisponible, comptage direct conservé (aucun palier n'a abouti)."
      );
    } catch (eventError) {
      // Une seule instruction atomique : un échec n'a rien écrit, il n'y a
      // donc rien à compenser.
      console.error("Erreur recordTokenUsage direct en BDD:", eventError);
    }
  } catch (err) {
    console.error("Erreur recordTokenUsage direct en BDD:", err);
  }
}

export async function getWeeklyAiTokenUsage({
  userId,
}: {
  userId: string;
}): Promise<number | null> {
  const query = `SELECT COALESCE(tokens_used, 0)::bigint AS tokens_used
       FROM weekly_usage
       WHERE user_id::text = $1
         AND week_start = date_trunc('week', now() AT TIME ZONE 'UTC')::date
       LIMIT 1`;
  try {
    const hasDbUrl = Boolean(
      process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
    );
    if (hasDbUrl && typeof connection.getHttpSql === "function") {
      const httpSql = connection.getHttpSql();
      const rows = (await httpSql.query(query, [userId])) as {
        tokens_used: number | string;
      }[];
      return rows[0] ? Number(rows[0].tokens_used) : 0;
    }
    await dbReady();
    const client = getRawClient();
    if (!client) return null;
    const rows = await client.unsafe<{ tokens_used: number | string }[]>(
      query,
      [userId]
    );
    return rows[0] ? Number(rows[0].tokens_used) : 0;
  } catch {
    return null;
  }
}

/**
 * Réserve atomiquement une tranche de jetons dans `weekly_usage` AVANT
 * l'appel au fournisseur IA (C-19) afin d'empêcher deux requêtes concurrentes
 * de franchir simultanément le plafond hebdomadaire.
 */
export async function reserveWeeklyTokenUsage({
  limit,
  reserveTokens,
  userId,
}: {
  limit: number;
  reserveTokens: number;
  userId: string;
}): Promise<
  | { allowed: true; reservedTokens: number; used: number }
  | { allowed: false; used: number }
  | { allowed: null }
> {
  const numericUserId = String(userId).match(/^\d+$/)?.[0] ?? null;
  if (!numericUserId) {
    // C-19 : échec fermé — un identifiant non numérique (UUID/email) ne peut
    // pas être réservé atomiquement dans weekly_usage.user_id (INTEGER) et ne
    // doit jamais contourner la réservation par une simple lecture.
    return { allowed: null };
  }

  const safeReserve = Math.max(1, Math.floor(reserveTokens || 1));
  const safeLimit = Math.max(0, Math.floor(limit || 0));
  const now = new Date();
  const day = now.getUTCDay();
  const diff = now.getUTCDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), diff)
  );
  const weekStartStr = monday.toISOString().split("T")[0];

  const query = `
    INSERT INTO weekly_usage (user_id, week_start, tokens_used)
    SELECT $1::int, $2::date, $3::int
    WHERE $4::bigint <= 0 OR $3::bigint <= $4::bigint
    ON CONFLICT (user_id, week_start)
    DO UPDATE SET tokens_used = weekly_usage.tokens_used + $3::int
    WHERE $4::bigint <= 0 OR weekly_usage.tokens_used + $3::bigint <= $4::bigint
    RETURNING tokens_used::bigint AS tokens_used
  `;

  try {
    const hasDbUrl = Boolean(
      process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
    );
    let rows: { tokens_used: number | string }[];
    if (hasDbUrl && typeof connection.getHttpSql === "function") {
      const httpSql = connection.getHttpSql();
      rows = (await httpSql.query(query, [
        Number(numericUserId),
        weekStartStr,
        safeReserve,
        safeLimit,
      ])) as { tokens_used: number | string }[];
    } else {
      await dbReady();
      const client = getRawClient();
      if (!client) return { allowed: null };
      rows = await client.unsafe<{ tokens_used: number | string }[]>(query, [
        Number(numericUserId),
        weekStartStr,
        safeReserve,
        safeLimit,
      ]);
    }
    if (rows.length > 0) {
      return {
        allowed: true,
        reservedTokens: safeReserve,
        used: Number(rows[0].tokens_used),
      };
    }
    const used = (await getWeeklyAiTokenUsage({ userId })) ?? safeLimit;
    return { allowed: false, used };
  } catch {
    return { allowed: null };
  }
}

/**
 * Libère une réservation préalable de jetons si l'appel fournisseur échoue ou
 * est annulé avant enregistrement d'usage (C-19).
 */
export async function releaseWeeklyTokenUsage({
  reservedTokens,
  userId,
}: {
  reservedTokens: number;
  userId: string;
}): Promise<void> {
  const numericUserId = String(userId).match(/^\d+$/)?.[0] ?? null;
  const safeReserve = Math.max(0, Math.floor(reservedTokens || 0));
  if (!numericUserId || safeReserve <= 0) {
    return;
  }

  const now = new Date();
  const day = now.getUTCDay();
  const diff = now.getUTCDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), diff)
  );
  const weekStartStr = monday.toISOString().split("T")[0];

  const query = `
    UPDATE weekly_usage
    SET tokens_used = GREATEST(0, tokens_used - $3::int)
    WHERE user_id = $1::int AND week_start = $2::date
  `;
  try {
    const hasDbUrl = Boolean(
      process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
    );
    if (hasDbUrl && typeof connection.getHttpSql === "function") {
      const httpSql = connection.getHttpSql();
      await httpSql.query(query, [
        Number(numericUserId),
        weekStartStr,
        safeReserve,
      ]);
      return;
    }
    await dbReady();
    const client = getRawClient();
    if (!client) return;
    await client.unsafe(query, [
      Number(numericUserId),
      weekStartStr,
      safeReserve,
    ]);
  } catch (error) {
    console.error("Erreur releaseWeeklyTokenUsage:", error);
  }
}
