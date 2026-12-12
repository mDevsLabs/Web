import "server-only";

import { and, asc, desc, eq, lte } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { type MaiSearchAlertRow, maiSearchAlert } from "@/lib/db/schema";
import type {
  AlertDigestHit,
  SearchAlertFrequency,
} from "@/lib/search/alerts-logic";

/**
 * Requêtes PostgreSQL pour les alertes de veille mAI Search (`mai_search_alerts`).
 */

export async function listUserSearchAlerts(
  userId: string
): Promise<MaiSearchAlertRow[]> {
  const db = await dbReady();
  return await db
    .select()
    .from(maiSearchAlert)
    .where(eq(maiSearchAlert.userId, userId))
    .orderBy(desc(maiSearchAlert.createdAt))
    .limit(100);
}

export async function getUserSearchAlertById(
  id: string,
  userId: string
): Promise<MaiSearchAlertRow | null> {
  const db = await dbReady();
  const [row] = await db
    .select()
    .from(maiSearchAlert)
    .where(and(eq(maiSearchAlert.id, id), eq(maiSearchAlert.userId, userId)))
    .limit(1);
  return row ?? null;
}

export async function createUserSearchAlert(params: {
  frequency: SearchAlertFrequency;
  lang: string;
  nextRunAt: Date;
  query: string;
  resultCount: number;
  sources: string[];
  timezone: string;
  userId: string;
}): Promise<MaiSearchAlertRow> {
  const db = await dbReady();
  const [created] = await db
    .insert(maiSearchAlert)
    .values({
      enabled: true,
      frequency: params.frequency,
      lang: params.lang,
      nextRunAt: params.nextRunAt,
      query: params.query,
      resultCount: params.resultCount,
      sources: params.sources,
      timezone: params.timezone,
      userId: params.userId,
    })
    .returning();
  return created;
}

export async function updateUserSearchAlert(params: {
  enabled?: boolean;
  frequency?: SearchAlertFrequency;
  id: string;
  nextRunAt?: Date;
  pauseReason?: string | null;
  userId: string;
}): Promise<MaiSearchAlertRow | null> {
  const db = await dbReady();
  const patch: Partial<typeof maiSearchAlert.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (params.enabled !== undefined) patch.enabled = params.enabled;
  if (params.frequency !== undefined) patch.frequency = params.frequency;
  if (params.nextRunAt !== undefined) patch.nextRunAt = params.nextRunAt;
  if (params.pauseReason !== undefined) patch.pauseReason = params.pauseReason;

  const [updated] = await db
    .update(maiSearchAlert)
    .set(patch)
    .where(
      and(
        eq(maiSearchAlert.id, params.id),
        eq(maiSearchAlert.userId, params.userId)
      )
    )
    .returning();
  return updated ?? null;
}

export async function deleteUserSearchAlert(
  id: string,
  userId: string
): Promise<boolean> {
  const db = await dbReady();
  const deleted = await db
    .delete(maiSearchAlert)
    .where(and(eq(maiSearchAlert.id, id), eq(maiSearchAlert.userId, userId)))
    .returning({ id: maiSearchAlert.id });
  return deleted.length > 0;
}

export async function listDueSearchAlerts(
  now: Date,
  limit = 25
): Promise<MaiSearchAlertRow[]> {
  const db = await dbReady();
  return await db
    .select()
    .from(maiSearchAlert)
    .where(
      and(eq(maiSearchAlert.enabled, true), lte(maiSearchAlert.nextRunAt, now))
    )
    .orderBy(asc(maiSearchAlert.nextRunAt))
    .limit(limit);
}

export async function recordSearchAlertRun(params: {
  id: string;
  lastDigestHashes: string[];
  lastDigestPreview: AlertDigestHit[];
  lastRunAt: Date;
  nextRunAt: Date;
}): Promise<void> {
  const db = await dbReady();
  await db
    .update(maiSearchAlert)
    .set({
      lastDigestHashes: params.lastDigestHashes,
      lastDigestPreview: params.lastDigestPreview,
      lastRunAt: params.lastRunAt,
      nextRunAt: params.nextRunAt,
      pauseReason: null,
      updatedAt: params.lastRunAt,
    })
    .where(eq(maiSearchAlert.id, params.id));
}

export async function pauseSearchAlertWithReason(params: {
  id: string;
  reason: string;
}): Promise<void> {
  const db = await dbReady();
  await db
    .update(maiSearchAlert)
    .set({
      enabled: false,
      pauseReason: params.reason,
      updatedAt: new Date(),
    })
    .where(eq(maiSearchAlert.id, params.id));
}
