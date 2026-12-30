/**
 * Requêtes de messages, votes, flux et métadonnées de conversation.
 * Scindé de `messages-and-usage.ts` pour séparer la persistance des messages
 * du suivi du quota hebdomadaire.
 */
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
import { estimateTokensFromText } from "@/lib/ai/usage-accounting";
import { extractContextTextFromParts } from "@/lib/chat/context-budget";
import { ChatbotError } from "@/lib/errors";
import {
  chat,
  chatContextSummary,
  chatSecurity,
  type DBMessage,
  message,
  stream,
  vote,
} from "../../schema";
import { dbReady } from "../connection";

function computeMessageEstimatedTokens(parts: unknown): number {
  return estimateTokensFromText(extractContextTextFromParts(parts));
}

function isMissingColumnError(error: unknown): boolean {
  const err = error as { code?: unknown; cause?: { code?: unknown } };
  return err?.code === "42703" || err?.cause?.code === "42703";
}

export async function saveMessages({ messages }: { messages: DBMessage[] }) {
  if (messages.length === 0) {
    return [];
  }
  const enrichedMessages = messages.map((msg) => ({
    ...msg,
    estimatedTokens:
      typeof msg.estimatedTokens === "number"
        ? msg.estimatedTokens
        : computeMessageEstimatedTokens(msg.parts),
  }));
  const stripEstimatedTokens = () =>
    messages.map(({ estimatedTokens: _ignored, ...rest }) => rest);

  const runSave = async (withEstimatedTokens: boolean) => {
    const db = await dbReady();
    return await db.transaction(async (tx) => {
      const result = await tx
        .insert(message)
        .values(
          withEstimatedTokens
            ? enrichedMessages
            : (stripEstimatedTokens() as DBMessage[])
        )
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
  };

  try {
    return await runSave(true);
  } catch (error) {
    if (isMissingColumnError(error)) {
      try {
        return await runSave(false);
      } catch (retryError) {
        throw new ChatbotError("bad_request:database", { cause: retryError });
      }
    }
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
  const estimatedTokens = computeMessageEstimatedTokens(parts);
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
    try {
      return await db
        .update(message)
        .set({ estimatedTokens, parts })
        .where(and(...conditions));
    } catch (error) {
      if (isMissingColumnError(error)) {
        return await db
          .update(message)
          .set({ parts })
          .where(and(...conditions));
      }
      throw error;
    }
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
        // BUG-51 : départager les égalités d'horodatage par id.
        .orderBy(desc(message.createdAt), desc(message.id))
        .limit(limit);
      return recent.reverse();
    }
    return await db
      .select()
      .from(message)
      .where(eq(message.chatId, id))
      .orderBy(asc(message.createdAt), asc(message.id));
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

      const deleted = await db
        .delete(message)
        .where(
          and(eq(message.chatId, chatId), inArray(message.id, messageIds))
        );

      await db
        .update(chatContextSummary)
        .set({ recalcStatus: "dirty", updatedAt: new Date() })
        .where(eq(chatContextSummary.chatId, chatId))
        .catch((summaryErr) => {
          console.warn(
            "[messages] Impossible de marquer le résumé de contexte dirty:",
            summaryErr instanceof Error ? summaryErr.message : summaryErr
          );
        });

      return deleted;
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
    const trailingIds = await db.transaction(async (tx) => {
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
      const ids = trailing.map((row) => row.id);
      if (ids.length === 0) {
        return [];
      }
      await tx
        .delete(vote)
        .where(and(eq(vote.chatId, chatId), inArray(vote.messageId, ids)));
      await tx
        .delete(message)
        .where(and(eq(message.chatId, chatId), inArray(message.id, ids)));
      return ids;
    });
    if (trailingIds.length > 0) {
      await db
        .update(chatContextSummary)
        .set({ recalcStatus: "dirty", updatedAt: new Date() })
        .where(eq(chatContextSummary.chatId, chatId))
        .catch((summaryErr) => {
          console.warn(
            "[messages] Impossible de marquer le résumé de contexte dirty:",
            summaryErr instanceof Error ? summaryErr.message : summaryErr
          );
        });
    }
    return trailingIds;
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
