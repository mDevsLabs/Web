import "server-only";

import { generateText } from "ai";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { getLanguageModel } from "@/lib/ai/providers";
import { estimateTokensFromText } from "@/lib/ai/usage-accounting";
import {
  type ContextBreakdown,
  clampAutoCompactThresholdPct,
  computeContextBreakdown,
  DEFAULT_AUTO_COMPACT_THRESHOLD_PCT,
  estimateDeepResearchSnapshotTokens,
  extractContextTextFromParts,
  hasNonEmptyTextPart,
  resolveModelContextWindow,
} from "@/lib/chat/context-budget";
import { getUserPreferences, recordTokenUsage } from "@/lib/db/queries";
import { dbReady } from "@/lib/db/queries/connection";
import {
  chat,
  chatContextSummary,
  deepResearchAngle,
  deepResearchJob,
  deepResearchSource,
  document,
  message,
  usageEvent,
} from "@/lib/db/schema";

/**
 * Compaction persistée du contexte des conversations Chat, Agent et Plan.
 *
 * - Stockée dans `ChatContextSummary` : l'historique visuel des messages
 *   (`Message_v2`) reste intégralement lisible à l'écran.
 * - Déclenchable manuellement (`/compact` ou bouton du panneau de contexte) ou
 *   automatiquement lorsque le remplissage dépasse le seuil configuré.
 */

export const CHAT_COMPACTION_KEEP_RECENT = 6;

const ACTIVE_DEEP_RESEARCH_STATUSES = new Set([
  "queued",
  "planning",
  "researching",
  "synthesizing",
]);

export async function getChatContextSummary(params: {
  chatId: string;
  userId: string;
}) {
  const db = await dbReady();
  const [row] = await db
    .select()
    .from(chatContextSummary)
    .where(
      and(
        eq(chatContextSummary.chatId, params.chatId),
        eq(chatContextSummary.userId, params.userId)
      )
    )
    .limit(1);
  return row ?? null;
}

/** Un résumé marqué `dirty` ou vide ne doit jamais être injecté ni utilisé comme curseur de coupe. */
export function isCompactionSummaryUsable(
  row:
    | { recalcStatus?: string | null; summary?: string | null }
    | null
    | undefined
): boolean {
  if (!row) {
    return false;
  }
  return (
    row.recalcStatus !== "dirty" &&
    typeof row.summary === "string" &&
    row.summary.trim().length > 0
  );
}

export async function markChatCompactionDirty(params: {
  chatId: string;
}): Promise<void> {
  const db = await dbReady();
  await db
    .update(chatContextSummary)
    .set({ recalcStatus: "dirty", updatedAt: new Date() })
    .where(eq(chatContextSummary.chatId, params.chatId))
    .catch((error) => {
      console.warn(
        "[chat-compaction] Impossible de marquer le résumé dirty:",
        error instanceof Error ? error.message : error
      );
    });
}

export type ChatCompactionResult = {
  afterTokens: number;
  beforeTokens: number;
  compactedCount: number;
  ok: boolean;
  savedTokens: number;
  summary: string;
  version: number;
};

export async function compactChatContext(params: {
  chatId: string;
  force?: boolean;
  keepRecentMessages?: number;
  mode: "chat" | "agent" | "plan";
  modelId: string;
  sessionToken?: string | null;
  userId: string;
}): Promise<ChatCompactionResult> {
  const db = await dbReady();
  const keepRecent = Math.max(
    2,
    params.keepRecentMessages ?? CHAT_COMPACTION_KEEP_RECENT
  );
  const current = await getChatContextSummary({
    chatId: params.chatId,
    userId: params.userId,
  });
  const needsFullRecalc = current?.recalcStatus === "dirty";

  const candidates = await db
    .select({
      createdAt: message.createdAt,
      id: message.id,
      parts: message.parts,
      role: message.role,
    })
    .from(message)
    .where(
      !needsFullRecalc && current?.lastMessageAt
        ? and(
            eq(message.chatId, params.chatId),
            gt(message.createdAt, current.lastMessageAt)
          )
        : eq(message.chatId, params.chatId)
    )
    .orderBy(asc(message.createdAt))
    .limit(300);

  const sliceEnd = Math.max(0, candidates.length - keepRecent);
  const toCompact = candidates.slice(0, sliceEnd);

  if (toCompact.length === 0) {
    return {
      afterTokens: estimateTokensFromText(current?.summary ?? ""),
      beforeTokens: estimateTokensFromText(current?.summary ?? ""),
      compactedCount: 0,
      ok: true,
      savedTokens: 0,
      summary: current?.summary ?? "",
      version: current?.version ?? 0,
    };
  }

  const transcript = toCompact
    .map((row) => {
      const text = extractContextTextFromParts(row.parts).slice(0, 1200);
      const roleLabel = row.role === "user" ? "Utilisateur" : "Assistant";
      return `[${row.createdAt.toISOString().slice(0, 16)}] ${roleLabel}: ${text}`;
    })
    .join("\n\n")
    .slice(0, 36_000);

  const previousSummary =
    !needsFullRecalc && current?.summary ? current.summary : "";
  const beforeTokens =
    estimateTokensFromText(previousSummary) +
    estimateTokensFromText(transcript);

  const prompt = previousSummary
    ? `Résumé existant :\n${previousSummary}\n\nNouveaux échanges à fusionner :\n${transcript}`
    : `Échanges à compacter :\n${transcript}`;

  const result = await generateText({
    abortSignal: AbortSignal.timeout(25_000),
    model: getLanguageModel(params.modelId, {
      sessionToken: params.sessionToken ?? undefined,
      userId: params.userId,
    }),
    prompt,
    system:
      "Tu compactes le contexte d'une conversation mAI en français. Produis un résumé structuré, factuel et dense (objectifs, décisions prises, contraintes, fichiers/outils cités, état actuel et prochaines étapes). Supprime toute redondance et tout bavardage. Ne rien inventer.",
  });

  await recordTokenUsage({
    chatId: params.chatId,
    chatMode: params.mode,
    inputTokens: result.usage?.inputTokens ?? 0,
    model: params.modelId,
    outputTokens: result.usage?.outputTokens ?? 0,
    totalTokens: result.usage?.totalTokens ?? 0,
    userId: params.userId,
  }).catch(() => {});

  const nextSummary = result.text.trim();
  const afterTokens = estimateTokensFromText(nextSummary);
  const lastCovered = toCompact.at(-1)!;
  const nextCount =
    (needsFullRecalc ? 0 : (current?.compactedCount ?? 0)) + toCompact.length;
  const now = new Date();

  let version = 1;
  if (current) {
    version = current.version + 1;
    await db
      .update(chatContextSummary)
      .set({
        compactedCount: nextCount,
        compactedTokens: Math.max(0, beforeTokens - afterTokens),
        lastMessageAt: lastCovered.createdAt,
        lastMessageId: lastCovered.id,
        recalcStatus: "clean",
        summary: nextSummary,
        updatedAt: now,
        version,
      })
      .where(eq(chatContextSummary.id, current.id));
  } else {
    await db
      .insert(chatContextSummary)
      .values({
        chatId: params.chatId,
        compactedCount: nextCount,
        compactedTokens: Math.max(0, beforeTokens - afterTokens),
        lastMessageAt: lastCovered.createdAt,
        lastMessageId: lastCovered.id,
        recalcStatus: "clean",
        summary: nextSummary,
        updatedAt: now,
        userId: params.userId,
        version: 1,
      })
      .onConflictDoUpdate({
        set: {
          compactedCount: nextCount,
          compactedTokens: Math.max(0, beforeTokens - afterTokens),
          lastMessageAt: lastCovered.createdAt,
          lastMessageId: lastCovered.id,
          recalcStatus: "clean",
          summary: nextSummary,
          updatedAt: now,
        },
        target: chatContextSummary.chatId,
      });
  }

  return {
    afterTokens,
    beforeTokens,
    compactedCount: toCompact.length,
    ok: true,
    savedTokens: Math.max(0, beforeTokens - afterTokens),
    summary: nextSummary,
    version,
  };
}

export async function buildChatContextSnapshot(params: {
  chatId: string;
  explicitContextWindow?: number | null;
  modelId: string;
  userId: string;
}): Promise<ContextBreakdown> {
  const db = await dbReady();
  const [chatRow] = await db
    .select({
      customInstructions: chat.customInstructions,
      id: chat.id,
      mode: chat.mode,
      skillId: chat.skillId,
      userId: chat.userId,
    })
    .from(chat)
    .where(and(eq(chat.id, params.chatId), eq(chat.userId, params.userId)))
    .limit(1);

  const [summary, prefs, usageAgg, researchJobs] = await Promise.all([
    chatRow
      ? getChatContextSummary({ chatId: params.chatId, userId: params.userId })
      : Promise.resolve(null),
    getUserPreferences(params.userId).catch(() => null),
    db
      .select({
        total: sql<number>`COALESCE(SUM(${usageEvent.totalTokens}), 0)::int`,
      })
      .from(usageEvent)
      .where(
        and(
          eq(usageEvent.chatId, params.chatId),
          eq(usageEvent.userId, params.userId)
        )
      )
      .catch(() => [{ total: 0 }]),
    chatRow
      ? db
          .select({
            completedAt: deepResearchJob.completedAt,
            consumed: deepResearchJob.consumed,
            createdAt: deepResearchJob.createdAt,
            documentId: deepResearchJob.documentId,
            id: deepResearchJob.id,
            progress: deepResearchJob.progress,
            query: deepResearchJob.query,
            status: deepResearchJob.status,
          })
          .from(deepResearchJob)
          .where(
            and(
              eq(deepResearchJob.chatId, params.chatId),
              eq(deepResearchJob.userId, params.userId)
            )
          )
          .catch(() => [])
      : Promise.resolve([]),
  ]);

  const usableSummary = isCompactionSummaryUsable(summary) ? summary : null;
  const activeMessageCondition = usableSummary?.lastMessageAt
    ? and(
        eq(message.chatId, params.chatId),
        gt(message.createdAt, usableSummary.lastMessageAt)
      )
    : eq(message.chatId, params.chatId);

  // Agrégation directe des tokens côté PostgreSQL (via `estimatedTokens`
  // pré-calculé à l'écriture, avec repli `OCTET_LENGTH(parts::text)/4` pour
  // l'historique antérieur à la migration 0159) : évite de rapatrier jusqu'à
  // 300 blobs JSON complets `Message_v2.parts` en mémoire Node.js.
  let activeTokensFromSql = 0;
  if (chatRow) {
    try {
      const [aggRow] = await db
        .select({
          totalTokens: sql<number>`COALESCE(
            SUM(
              COALESCE(
                ${message.estimatedTokens},
                GREATEST(1, CEIL(OCTET_LENGTH(${message.parts}::text) / 4.0))::int
              )
            ),
            0
          )::int`,
        })
        .from(message)
        .where(activeMessageCondition);
      activeTokensFromSql = Number(aggRow?.totalTokens ?? 0);
    } catch {
      // Repli si la colonne `estimatedTokens` n'est pas encore migrée.
      const [fallbackRow] = await db
        .select({
          totalTokens: sql<number>`COALESCE(
            SUM(GREATEST(1, CEIL(OCTET_LENGTH(${message.parts}::text) / 4.0))::int),
            0
          )::int`,
        })
        .from(message)
        .where(activeMessageCondition)
        .catch(() => [{ totalTokens: 0 }]);
      activeTokensFromSql = Number(fallbackRow?.totalTokens ?? 0);
    }
  }

  let conversationTokens =
    estimateTokensFromText(usableSummary?.summary ?? "") + activeTokensFromSql;

  // Uniquement si des jobs Deep Research existent pour ce chat, on vérifie
  // la présence textuelle des seuls messages assistants référencés par ces jobs.
  const activeMessageIds = new Set<string>();
  const assistantMessagesWithText = new Set<string>();
  if (chatRow && researchJobs.length > 0) {
    const drAssistantIds = [
      ...new Set(
        researchJobs
          .map((job) =>
            typeof job.progress?.assistantMessageId === "string"
              ? job.progress.assistantMessageId
              : null
          )
          .filter((id): id is string => Boolean(id))
      ),
    ];
    if (drAssistantIds.length > 0) {
      const drMessages = await db
        .select({ id: message.id, parts: message.parts })
        .from(message)
        .where(and(activeMessageCondition, inArray(message.id, drAssistantIds)))
        .catch(() => []);
      for (const row of drMessages) {
        activeMessageIds.add(row.id);
        if (hasNonEmptyTextPart(row.parts)) {
          assistantMessagesWithText.add(row.id);
        }
      }
    }
  }

  let deepResearchConsumedTokens = 0;
  const missingTextJobs = researchJobs.filter((job) => {
    const tokens = Number(job.consumed?.tokens ?? 0);
    if (Number.isFinite(tokens) && tokens > 0) {
      deepResearchConsumedTokens += Math.round(tokens);
    }
    const isAfterCompaction =
      !usableSummary?.lastMessageAt ||
      ACTIVE_DEEP_RESEARCH_STATUSES.has(job.status) ||
      job.createdAt > usableSummary.lastMessageAt ||
      (job.completedAt !== null &&
        job.completedAt > usableSummary.lastMessageAt);
    if (!isAfterCompaction) {
      return false;
    }
    const assistantMessageId =
      typeof job.progress?.assistantMessageId === "string"
        ? job.progress.assistantMessageId
        : null;
    return !(
      assistantMessageId && assistantMessagesWithText.has(assistantMessageId)
    );
  });

  if (missingTextJobs.length > 0) {
    const docIds = [
      ...new Set(
        missingTextJobs
          .map((job) => job.documentId)
          .filter((id): id is string => typeof id === "string" && id.length > 0)
      ),
    ];
    const docs =
      docIds.length > 0
        ? await db
            .select({ content: document.content, id: document.id })
            .from(document)
            .where(
              and(
                inArray(document.id, docIds),
                eq(document.userId, params.userId)
              )
            )
            .catch(() => [])
        : [];
    const docContentById = new Map<string, string>();
    for (const doc of docs) {
      if (doc.content?.trim() && !docContentById.has(doc.id)) {
        docContentById.set(doc.id, doc.content);
      }
    }

    const jobsNeedingWorkState = missingTextJobs
      .filter((job) => !(job.documentId && docContentById.has(job.documentId)))
      .map((job) => job.id);

    const [anglesRows, sourcesRows] =
      jobsNeedingWorkState.length > 0
        ? await Promise.all([
            db
              .select({
                jobId: deepResearchAngle.jobId,
                queries: deepResearchAngle.queries,
                question: deepResearchAngle.question,
                title: deepResearchAngle.title,
              })
              .from(deepResearchAngle)
              .where(
                and(
                  inArray(deepResearchAngle.jobId, jobsNeedingWorkState),
                  eq(deepResearchAngle.userId, params.userId)
                )
              )
              .catch(() => []),
            db
              .select({
                contentExcerpt: deepResearchSource.contentExcerpt,
                jobId: deepResearchSource.jobId,
                snippet: deepResearchSource.snippet,
                title: deepResearchSource.title,
              })
              .from(deepResearchSource)
              .where(
                and(
                  inArray(deepResearchSource.jobId, jobsNeedingWorkState),
                  eq(deepResearchSource.userId, params.userId)
                )
              )
              .catch(() => []),
          ])
        : [[], []];

    const anglesByJob = new Map<string, typeof anglesRows>();
    for (const angle of anglesRows) {
      const list = anglesByJob.get(angle.jobId) ?? [];
      list.push(angle);
      anglesByJob.set(angle.jobId, list);
    }
    const sourcesByJob = new Map<string, typeof sourcesRows>();
    for (const source of sourcesRows) {
      const list = sourcesByJob.get(source.jobId) ?? [];
      list.push(source);
      sourcesByJob.set(source.jobId, list);
    }

    for (const job of missingTextJobs) {
      const assistantMessageId =
        typeof job.progress?.assistantMessageId === "string"
          ? job.progress.assistantMessageId
          : null;
      conversationTokens += estimateDeepResearchSnapshotTokens({
        angles: anglesByJob.get(job.id),
        documentContent: job.documentId
          ? (docContentById.get(job.documentId) ?? null)
          : null,
        hasReportInMessage: false,
        includeQueryFallback: !(
          assistantMessageId && activeMessageIds.has(assistantMessageId)
        ),
        query: job.query,
        sources: sourcesByJob.get(job.id),
      });
    }
  }

  const rulesText = [
    prefs?.enabled ? prefs.customInstructions : "",
    chatRow?.customInstructions ?? "",
  ]
    .filter(Boolean)
    .join("\n");

  const { contextWindow, estimated } = resolveModelContextWindow({
    explicitContextWindow: params.explicitContextWindow,
    modelId: params.modelId,
  });

  return computeContextBreakdown({
    autoCompactEnabled: prefs?.autoCompactEnabled ?? true,
    autoCompactThresholdPct: clampAutoCompactThresholdPct(
      prefs?.autoCompactThresholdPct ?? DEFAULT_AUTO_COMPACT_THRESHOLD_PCT
    ),
    compactedCount: usableSummary?.compactedCount ?? 0,
    compactedTokens: usableSummary?.compactedTokens ?? 0,
    contextWindow,
    contextWindowEstimated: estimated,
    conversationTokens,
    cumulativeTokens: Math.max(
      usageAgg[0]?.total ?? 0,
      deepResearchConsumedTokens
    ),
    rulesTokens: rulesText ? estimateTokensFromText(rulesText) : 110,
    skillsTokens: chatRow?.skillId ? 626 : 0,
    systemTokens:
      chatRow?.mode === "agent" || chatRow?.mode === "plan" ? 2800 : 2500,
    toolsTokens: chatRow?.mode === "agent" ? 2400 : 1500,
  });
}
