import "server-only";

import { generateText } from "ai";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { getLanguageModel } from "@/lib/ai/providers";
import { estimateTokensFromText } from "@/lib/ai/usage-accounting";
import {
  type ContextBreakdown,
  clampAutoCompactThresholdPct,
  computeContextBreakdown,
  DEFAULT_AUTO_COMPACT_THRESHOLD_PCT,
  resolveModelContextWindow,
} from "@/lib/chat/context-budget";
import { getUserPreferences, recordTokenUsage } from "@/lib/db/queries";
import { dbReady } from "@/lib/db/queries/connection";
import { chat, chatContextSummary, message, usageEvent } from "@/lib/db/schema";

/**
 * Compaction persistée du contexte des conversations Chat, Agent et Plan.
 *
 * - Stockée dans `ChatContextSummary` : l'historique visuel des messages
 *   (`Message_v2`) reste intégralement lisible à l'écran.
 * - Déclenchable manuellement (`/compact` ou bouton du panneau de contexte) ou
 *   automatiquement lorsque le remplissage dépasse le seuil configuré.
 */

export const CHAT_COMPACTION_KEEP_RECENT = 6;

function extractTextFromParts(parts: unknown): string {
  if (!Array.isArray(parts)) {
    return "";
  }
  const chunks: string[] = [];
  for (const part of parts) {
    if (!part || typeof part !== "object") continue;
    const rec = part as Record<string, unknown>;
    if (rec.type === "text" && typeof rec.text === "string") {
      chunks.push(rec.text);
    } else if (
      typeof rec.type === "string" &&
      rec.type.startsWith("tool-") &&
      rec.output !== undefined
    ) {
      chunks.push(JSON.stringify(rec.output).slice(0, 600));
    }
  }
  return chunks.join("\n").trim();
}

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

export async function markChatCompactionDirty(params: {
  chatId: string;
}): Promise<void> {
  const db = await dbReady();
  await db
    .update(chatContextSummary)
    .set({ recalcStatus: "dirty", updatedAt: new Date() })
    .where(eq(chatContextSummary.chatId, params.chatId))
    .catch(() => {});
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
      const text = extractTextFromParts(row.parts).slice(0, 1200);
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

  const [summary, prefs, usageAgg] = await Promise.all([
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
  ]);

  const activeMessages = chatRow
    ? await db
        .select({ parts: message.parts })
        .from(message)
        .where(
          summary?.lastMessageAt
            ? and(
                eq(message.chatId, params.chatId),
                gt(message.createdAt, summary.lastMessageAt)
              )
            : eq(message.chatId, params.chatId)
        )
        .limit(300)
    : [];

  let conversationTokens = estimateTokensFromText(summary?.summary ?? "");
  for (const row of activeMessages) {
    conversationTokens += estimateTokensFromText(
      extractTextFromParts(row.parts)
    );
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
    compactedCount: summary?.compactedCount ?? 0,
    compactedTokens: summary?.compactedTokens ?? 0,
    contextWindow,
    contextWindowEstimated: estimated,
    conversationTokens,
    cumulativeTokens: usageAgg[0]?.total ?? 0,
    rulesTokens: rulesText ? estimateTokensFromText(rulesText) : 110,
    skillsTokens: chatRow?.skillId ? 626 : 0,
    systemTokens:
      chatRow?.mode === "agent" || chatRow?.mode === "plan" ? 2800 : 2500,
    toolsTokens: chatRow?.mode === "agent" ? 2400 : 1500,
  });
}
