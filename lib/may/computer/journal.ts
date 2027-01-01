import "server-only";

import { and, desc, eq, gt, lte } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { mayComputerJournalEntry } from "@/lib/db/schema";
import {
  MAY_COMPUTER_JOURNAL_TTL_DAYS,
  type MayComputerJournalStepType,
  type MayComputerPublicJournalEntryDTO,
} from "@/lib/may/computer/constants";

/**
 * Journal en lecture seule de l'ordinateur de May (rétention 7 jours).
 *
 * Règles de confidentialité :
 * - Uniquement des étapes résumées en français et l'hôte/URL publique visitée.
 * - Jamais de commande brute, jamais de contenu complet de page, jamais de secret.
 */

export function sanitizeVisitedSite(
  rawUrl: string | null | undefined
): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.hostname.slice(0, 120);
  } catch {
    return null;
  }
}

export function sanitizeJournalSummary(summary: string): string {
  return summary
    .replace(/\b(ibk_|sk-|Bearer\s+)[A-Za-z0-9._-]+/gi, "[masqué]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

export async function appendComputerJournalEntry(params: {
  sessionId?: string | null;
  stepType: MayComputerJournalStepType;
  summaryFr: string;
  userId: string;
  visitedSite?: string | null;
}): Promise<void> {
  try {
    const db = await dbReady();
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + MAY_COMPUTER_JOURNAL_TTL_DAYS * 24 * 60 * 60 * 1000
    );
    await db.insert(mayComputerJournalEntry).values({
      expiresAt,
      sessionId: params.sessionId ?? null,
      stepType: params.stepType,
      summaryFr: sanitizeJournalSummary(params.summaryFr),
      userId: params.userId,
      visitedSite: sanitizeVisitedSite(params.visitedSite),
    });
  } catch {
    // Journalisation non bloquante
  }
}

export async function listUserComputerJournal(params: {
  limit?: number;
  userId: string;
}): Promise<MayComputerPublicJournalEntryDTO[]> {
  const db = await dbReady();
  const now = new Date();
  const limit = Math.min(Math.max(params.limit ?? 100, 1), 250);

  const rows = await db
    .select()
    .from(mayComputerJournalEntry)
    .where(
      and(
        eq(mayComputerJournalEntry.userId, params.userId),
        gt(mayComputerJournalEntry.expiresAt, now)
      )
    )
    .orderBy(desc(mayComputerJournalEntry.createdAt))
    .limit(limit);

  return rows.map((r) => ({
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
    id: r.id,
    stepType: r.stepType as MayComputerJournalStepType,
    summaryFr: r.summaryFr,
    visitedSite: r.visitedSite,
  }));
}

export async function purgeExpiredComputerJournalEntries(): Promise<number> {
  const db = await dbReady();
  const now = new Date();
  const deleted = await db
    .delete(mayComputerJournalEntry)
    .where(lte(mayComputerJournalEntry.expiresAt, now))
    .returning({ id: mayComputerJournalEntry.id });
  return deleted.length;
}
