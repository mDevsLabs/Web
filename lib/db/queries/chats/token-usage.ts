/**
 * Suivi du quota hebdomadaire de jetons (réservation, débit, libération).
 * Scindé de `messages-and-usage.ts` pour isoler la comptabilité du quota.
 */
import "server-only";
import { resolveBillableTotal } from "@/lib/agent/usage";
import * as connection from "../connection";
import { _rawClient, dbReady, getRawClient } from "../connection";

export type RecordTokenUsageResult =
  { ok: true } | { ok: false; queued: boolean; reason: string };

const MAX_PG_INT = 2_147_483_647;
const WEEK_START_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Lundi 00:00 UTC au format `YYYY-MM-DD`. */
export function getUtcWeekStartKey(now: Date = new Date()): string {
  const day = now.getUTCDay();
  const diff = now.getUTCDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), diff)
  );
  return monday.toISOString().split("T")[0];
}

function clampPgInt(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(MAX_PG_INT, Math.max(0, Math.floor(value)));
}

function resolveWeekStartParam(weekStart?: string | null): string {
  if (typeof weekStart === "string" && WEEK_START_PATTERN.test(weekStart)) {
    return weekStart;
  }
  return getUtcWeekStartKey();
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
  weekStart,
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
  /** Semaine UTC d'origine de la réservation (`YYYY-MM-DD`, BUG-04). */
  weekStart?: string;
}): Promise<RecordTokenUsageResult> {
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
        weekStart,
      });
    }
    return { ok: true };
  }

  // Semaine figée à celle de la réservation quand elle est fournie (BUG-04).
  const weekStartStr = resolveWeekStartParam(weekStart);
  const safeKey = (idempotencyKey ?? crypto.randomUUID()).slice(0, 256);
  const safeInputTokens = clampPgInt(inputTokens || 0);
  const safeOutputTokens = clampPgInt(outputTokens || 0);
  const safeReasoningTokens = clampPgInt(reasoningTokens || 0);
  const safeTotalTokens = clampPgInt(actualTotal);
  const safeReservedTokens = clampPgInt(reservedTokens || 0);
  const safeChatId =
    chatId && /^[0-9a-fA-F-]{36}$/.test(chatId) ? chatId : null;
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

  const enqueueReconciliation = async (
    targetUserId: string,
    reason: string
  ): Promise<boolean> => {
    try {
      const hasDbUrl = Boolean(
        process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
      );
      const httpSql =
        hasDbUrl && typeof connection.getHttpSql === "function"
          ? connection.getHttpSql()
          : null;
      const queueQuery = `
        INSERT INTO quota_reconciliation_queue (
          idempotency_key, user_id, week_start, input_tokens, output_tokens,
          reasoning_tokens, total_tokens, reserved_tokens, model, chat_id,
          chat_mode, chat_project_id, is_ghost_mode, last_error, status
        ) VALUES (
          $1, $2, $3::date, $4::bigint, $5::bigint,
          $6::bigint, $7::bigint, $8::bigint, $9, $10::uuid,
          $11::varchar, $12::uuid, $13::boolean, $14, 'pending'
        )
        ON CONFLICT (idempotency_key) DO NOTHING
      `;
      const queueParams = [
        safeKey,
        targetUserId,
        weekStartStr,
        safeInputTokens,
        safeOutputTokens,
        safeReasoningTokens,
        safeTotalTokens,
        safeReservedTokens,
        model,
        safeChatId,
        safeChatMode,
        safeChatProjectId,
        isGhostMode,
        reason.slice(0, 500),
      ];
      if (httpSql) {
        await httpSql.query(queueQuery, queueParams);
        return true;
      }
      await dbReady();
      if (!_rawClient) {
        return false;
      }
      await _rawClient.unsafe(queueQuery, queueParams);
      return true;
    } catch (queueErr) {
      console.error(
        "Erreur mise en file quota_reconciliation_queue:",
        queueErr instanceof Error ? queueErr.message : queueErr
      );
      return false;
    }
  };

  try {
    let targetUserId = userId || userEmail || "";
    if (!targetUserId) {
      return { ok: false, queued: false, reason: "missing_user_id" };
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
    // backend mAI). Si `targetUserId` n'est pas numérique, on tente de résoudre
    // l'identifiant canonique au lieu de sauter le débit en silence (BUG-05).
    let numericUserId = String(targetUserId).match(/^\d+$/)?.[0] ?? null;
    if (!numericUserId) {
      const resolvedId = await (async () => {
        try {
          const { resolveCanonicalIdentity, resolveCanonicalUserIdByEmail } =
            await import("@/lib/auth/identity-scope");
          const byId = await resolveCanonicalIdentity(targetUserId);
          if (byId?.id && /^\d+$/.test(byId.id)) {
            return byId.id;
          }
          if (userEmail) {
            const byEmail = await resolveCanonicalUserIdByEmail(userEmail);
            if (byEmail && /^\d+$/.test(byEmail)) {
              return byEmail;
            }
          }
          return null;
        } catch {
          return null;
        }
      })();
      if (resolvedId) {
        numericUserId = resolvedId;
        targetUserId = resolvedId;
      }
    }

    /**
     * UN aller-retour pour les deux écritures qui comptent.
     *
     * Priorité au driver HTTP serverless Neon (`httpSql`) afin d'éliminer les
     * `CONNECT_TIMEOUT` TCP lors des démarrages à froid Vercel.
     * Borne `LEAST(2147483647, GREATEST(0, ...))` en bigint pour éviter tout
     * dépassement `::int` (BUG-05).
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
      const query = `WITH inserted AS (
          INSERT INTO "UsageEvent" (${columns.map((column) => `"${column}"`).join(", ")})
          VALUES (${placeholders.join(", ")})
          ON CONFLICT ("id") DO NOTHING
          RETURNING "id"
        ), debited AS (
          INSERT INTO weekly_usage (user_id, week_start, tokens_used)
          SELECT $${userIdParam}::int, $${weekParam}::date, LEAST(2147483647::bigint, GREATEST(0::bigint, $${totalParam}::bigint - $${reservedParam}::bigint))
          FROM inserted
          WHERE $${userIdParam}::int IS NOT NULL
          ON CONFLICT (user_id, week_start)
          DO UPDATE SET tokens_used = LEAST(2147483647::bigint, GREATEST(0::bigint, weekly_usage.tokens_used::bigint + $${totalParam}::bigint - $${reservedParam}::bigint))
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
          if (!numericUserId) {
            console.error(
              "recordTokenUsage : identifiant non numérique impossible à débiter dans weekly_usage",
              { idempotencyKey: safeKey, userId: targetUserId }
            );
            const queued = await enqueueReconciliation(
              targetUserId,
              "non_numeric_user_id"
            );
            return { ok: false, queued, reason: "non_numeric_user_id" };
          }
          return { ok: true };
        } catch (tierError) {
          if ((tierError as { code?: string })?.code !== "42703") {
            throw tierError;
          }
        }
      }

      // Repli ultime : aucune colonne d'attribution n'est disponible. Le quota
      // hebdomadaire reste débité (en réconciliant la réservation préalable).
      if (numericUserId) {
        await runQuery(
          `INSERT INTO weekly_usage (user_id, week_start, tokens_used)
           VALUES ($1::int, $2::date, LEAST(2147483647::bigint, GREATEST(0::bigint, $3::bigint - $4::bigint)))
           ON CONFLICT (user_id, week_start)
           DO UPDATE SET tokens_used = LEAST(2147483647::bigint, GREATEST(0::bigint, weekly_usage.tokens_used::bigint + $3::bigint - $4::bigint))`,
          [
            Number(numericUserId),
            weekStartStr,
            safeTotalTokens,
            safeReservedTokens,
          ]
        );
        console.warn(
          "UsageEvent indisponible, comptage direct conservé (aucun palier n'a abouti)."
        );
        return { ok: true };
      }

      const queued = await enqueueReconciliation(
        targetUserId,
        "usage_event_unavailable_and_non_numeric_user"
      );
      return { ok: false, queued, reason: "non_numeric_user_id" };
    } catch (eventError) {
      // Une seule instruction atomique : un échec n'a rien écrit. On place le
      // débit dans la file de réconciliation et on remonte l'échec à l'appelant.
      const reason =
        eventError instanceof Error ? eventError.message : String(eventError);
      console.error("Erreur recordTokenUsage direct en BDD:", eventError);
      const queued = await enqueueReconciliation(targetUserId, reason);
      return { ok: false, queued, reason: "db_error" };
    }
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.error("Erreur recordTokenUsage direct en BDD:", err);
    const targetUserId = userId || userEmail || "";
    const queued = targetUserId
      ? await enqueueReconciliation(targetUserId, reason)
      : false;
    return { ok: false, queued, reason: "db_error" };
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
  now,
  reserveTokens,
  userId,
}: {
  limit: number;
  now?: Date;
  reserveTokens: number;
  userId: string;
}): Promise<
  | { allowed: true; reservedTokens: number; used: number; weekStart: string }
  | { allowed: false; used: number; weekStart: string }
  | { allowed: null }
> {
  const numericUserId = String(userId).match(/^\d+$/)?.[0] ?? null;
  if (!numericUserId) {
    // C-19 : échec fermé — un identifiant non numérique (UUID/email) ne peut
    // pas être réservé atomiquement dans weekly_usage.user_id (INTEGER) et ne
    // doit jamais contourner la réservation par une simple lecture.
    return { allowed: null };
  }

  const safeReserve = Math.max(1, clampPgInt(reserveTokens || 1));
  const safeLimit = Math.max(0, Math.floor(limit || 0));
  const weekStartStr = getUtcWeekStartKey(now);

  const query = `
    INSERT INTO weekly_usage (user_id, week_start, tokens_used)
    SELECT $1::int, $2::date, $3::bigint
    WHERE $4::bigint <= 0 OR $3::bigint <= $4::bigint
    ON CONFLICT (user_id, week_start)
    DO UPDATE SET tokens_used = LEAST(2147483647::bigint, weekly_usage.tokens_used::bigint + $3::bigint)
    WHERE $4::bigint <= 0 OR weekly_usage.tokens_used::bigint + $3::bigint <= $4::bigint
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
        weekStart: weekStartStr,
      };
    }
    const used = (await getWeeklyAiTokenUsage({ userId })) ?? safeLimit;
    return { allowed: false, used, weekStart: weekStartStr };
  } catch {
    return { allowed: null };
  }
}

/**
 * Libère une réservation préalable de jetons sur sa semaine UTC d'origine
 * si l'appel fournisseur échoue ou est annulé avant enregistrement (BUG-04).
 */
export async function releaseWeeklyTokenUsage({
  reservedTokens,
  userId,
  weekStart,
}: {
  reservedTokens: number;
  userId: string;
  weekStart?: string;
}): Promise<void> {
  const numericUserId = String(userId).match(/^\d+$/)?.[0] ?? null;
  const safeReserve = clampPgInt(reservedTokens || 0);
  if (!numericUserId || safeReserve <= 0) {
    return;
  }

  const weekStartStr = resolveWeekStartParam(weekStart);

  const query = `
    UPDATE weekly_usage
    SET tokens_used = GREATEST(0::bigint, tokens_used::bigint - $3::bigint)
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
