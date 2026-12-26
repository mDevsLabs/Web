import "server-only";

import { generateText } from "ai";
import { and, asc, eq, gt } from "drizzle-orm";
import { getInternalModelId } from "@/lib/ai/internal-models";
import { getLanguageModel } from "@/lib/ai/providers";
import { recordTokenUsage } from "@/lib/db/queries/chats";
import { dbReady } from "@/lib/db/queries/connection";
import { mayContextSummary, message } from "@/lib/db/schema";
import {
  extractSearchTextFromParts,
  MAY_COMPACTION_KEEP_RECENT,
  MAY_COMPACTION_TRIGGER_MESSAGES,
} from "@/lib/may/contracts";

/**
 * Compaction persistante et invisible du fil infini May (`MayContextSummary`).
 *
 * - Compaction incrémentale dès que le nombre de messages non compactés dépasse
 *   `MAY_COMPACTION_TRIGGER_MESSAGES`.
 * - Recalcul propre si un message couvert est édité ou supprimé (`recalcStatus = "dirty"`).
 * - Consommation comptabilisée au quota global mAI (`chatMode = "may"`).
 */

export async function getMayContextSummary(params: {
  chatId: string;
  userId: string;
}) {
  const db = await dbReady();
  const [row] = await db
    .select()
    .from(mayContextSummary)
    .where(
      and(
        eq(mayContextSummary.chatId, params.chatId),
        eq(mayContextSummary.userId, params.userId)
      )
    )
    .limit(1);
  return row ?? null;
}

export async function markMayCompactionDirty(params: {
  chatId: string;
}): Promise<void> {
  const db = await dbReady();
  await db
    .update(mayContextSummary)
    .set({ recalcStatus: "dirty", updatedAt: new Date() })
    .where(eq(mayContextSummary.chatId, params.chatId))
    .catch(() => {});
}

export async function ensureMayCompactionUpToDate(params: {
  chatId: string;
  sessionToken?: string | null;
  userId: string;
}): Promise<string | null> {
  const db = await dbReady();
  const current = await getMayContextSummary({
    chatId: params.chatId,
    userId: params.userId,
  });

  const needsFullRecalc = current?.recalcStatus === "dirty";
  const allCandidateMessages = await db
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
    .limit(200);

  if (
    !needsFullRecalc &&
    allCandidateMessages.length < MAY_COMPACTION_TRIGGER_MESSAGES
  ) {
    return current?.summary ?? null;
  }

  const sliceEnd = Math.max(
    0,
    allCandidateMessages.length - MAY_COMPACTION_KEEP_RECENT
  );
  const toCompact = allCandidateMessages.slice(0, sliceEnd);
  if (toCompact.length === 0) {
    if (needsFullRecalc && current) {
      await db
        .update(mayContextSummary)
        .set({ recalcStatus: "clean", summary: "", updatedAt: new Date() })
        .where(eq(mayContextSummary.id, current.id));
      return null;
    }
    return current?.summary ?? null;
  }

  const transcript = toCompact
    .map((row) => {
      const text = extractSearchTextFromParts(row.parts).slice(0, 800);
      const dateStr = row.createdAt.toISOString().slice(0, 10);
      return `[${dateStr}] ${row.role === "user" ? "Utilisateur" : "May"}: ${text}`;
    })
    .join("\n")
    .slice(0, 26_000);

  const previousBlock =
    !needsFullRecalc && current?.summary
      ? `Résumé existant à enrichir :\n${current.summary}\n\n`
      : "";

  try {
    const mayMainModelId = await getInternalModelId("may_main");
    const result = await generateText({
      abortSignal: AbortSignal.timeout(18_000),
      model: getLanguageModel(mayMainModelId, {
        sessionToken: params.sessionToken,
        userId: params.userId,
      }),
      prompt: `${previousBlock}Nouveaux échanges à intégrer dans le résumé persistant du fil :\n${transcript}`,
      system:
        "Tu maintiens la mémoire de contexte interne de May en français. Résume de façon factuelle, concise et datée (20 puces maximum) : décisions, projets suivis, habitudes, promesses en cours, préférences exprimées et actions déjà effectuées. Supprime le bavardage. N'inclus aucune donnée sensible de santé, politique, religion, orientation sexuelle ou finances personnelles. Aucun commentaire méta.",
    });

    await recordTokenUsage({
      chatId: params.chatId,
      chatMode: "may",
      inputTokens: result.usage?.inputTokens ?? 0,
      model: mayMainModelId,
      outputTokens: result.usage?.outputTokens ?? 0,
      totalTokens: result.usage?.totalTokens ?? 0,
      userId: params.userId,
    }).catch(() => {});

    const nextSummary = result.text.trim();
    const lastCovered = toCompact.at(-1)!;
    const now = new Date();

    if (current) {
      await db
        .update(mayContextSummary)
        .set({
          lastMessageAt: lastCovered.createdAt,
          lastMessageId: lastCovered.id,
          recalcStatus: "clean",
          summary: nextSummary,
          updatedAt: now,
          version: current.version + 1,
        })
        .where(eq(mayContextSummary.id, current.id));
    } else {
      await db
        .insert(mayContextSummary)
        .values({
          chatId: params.chatId,
          lastMessageAt: lastCovered.createdAt,
          lastMessageId: lastCovered.id,
          recalcStatus: "clean",
          summary: nextSummary,
          userId: params.userId,
          version: 1,
        })
        .onConflictDoUpdate({
          set: {
            lastMessageAt: lastCovered.createdAt,
            lastMessageId: lastCovered.id,
            recalcStatus: "clean",
            summary: nextSummary,
            updatedAt: now,
          },
          target: mayContextSummary.chatId,
        });
    }

    return nextSummary;
  } catch {
    return current?.summary ?? null;
  }
}
