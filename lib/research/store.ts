import "server-only";

import { and, asc, desc, eq, sql } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import {
  deepResearchAngle,
  deepResearchJob,
  deepResearchPlanEvent,
  deepResearchSource,
} from "@/lib/db/schema";
import type { DeepResearchJobDTO } from "./types";

/**
 * Empreinte légère de progression d'une recherche approfondie en une seule
 * requête SQL : évite au flux SSE de charger et sérialiser les 4 tables
 * complètes (sources, snippets, événements) tant qu'aucune donnée n'a changé.
 */
export async function getDeepResearchJobChangeStamp(params: {
  jobId: string;
  userId: string;
}): Promise<{ stamp: string; status: string } | null> {
  const db = await dbReady();
  const [row] = await db
    .select({
      anglesDigest: sql<string>`COALESCE((
        SELECT string_agg(a.status || ':' || a.round::text, ',' ORDER BY a.position)
        FROM "DeepResearchAngle" a
        WHERE a."jobId" = ${deepResearchJob.id} AND a."userId" = ${deepResearchJob.userId}
      ), '')`,
      documentId: deepResearchJob.documentId,
      eventsCount: sql<number>`(
        SELECT COUNT(*)::int
        FROM "DeepResearchPlanEvent" e
        WHERE e."jobId" = ${deepResearchJob.id} AND e."userId" = ${deepResearchJob.userId}
      )`,
      lastEventAt: sql<string>`COALESCE((
        SELECT MAX(e."createdAt")::text
        FROM "DeepResearchPlanEvent" e
        WHERE e."jobId" = ${deepResearchJob.id} AND e."userId" = ${deepResearchJob.userId}
      ), '')`,
      planVersion: deepResearchJob.planVersion,
      progress: deepResearchJob.progress,
      sourcesCount: sql<number>`(
        SELECT COUNT(*)::int
        FROM "DeepResearchSource" s
        WHERE s."jobId" = ${deepResearchJob.id} AND s."userId" = ${deepResearchJob.userId}
      )`,
      status: deepResearchJob.status,
      updatedAt: deepResearchJob.updatedAt,
    })
    .from(deepResearchJob)
    .where(
      and(
        eq(deepResearchJob.id, params.jobId),
        eq(deepResearchJob.userId, params.userId)
      )
    )
    .limit(1);

  if (!row) {
    return null;
  }

  return {
    stamp: [
      row.status,
      row.updatedAt.toISOString(),
      row.planVersion,
      row.progress,
      row.documentId ?? "",
      row.anglesDigest,
      row.eventsCount,
      row.lastEventAt,
      row.sourcesCount,
    ].join("|"),
    status: row.status,
  };
}

export async function getDeepResearchJobDTO(params: {
  jobId: string;
  userId: string;
}): Promise<DeepResearchJobDTO | null> {
  const db = await dbReady();
  const [job] = await db
    .select()
    .from(deepResearchJob)
    .where(
      and(
        eq(deepResearchJob.id, params.jobId),
        eq(deepResearchJob.userId, params.userId)
      )
    )
    .limit(1);
  if (!job) {
    return null;
  }

  const [angles, events, sources] = await Promise.all([
    db
      .select()
      .from(deepResearchAngle)
      .where(
        and(
          eq(deepResearchAngle.jobId, job.id),
          eq(deepResearchAngle.userId, params.userId)
        )
      )
      .orderBy(asc(deepResearchAngle.position)),
    db
      .select()
      .from(deepResearchPlanEvent)
      .where(
        and(
          eq(deepResearchPlanEvent.jobId, job.id),
          eq(deepResearchPlanEvent.userId, params.userId)
        )
      )
      .orderBy(asc(deepResearchPlanEvent.createdAt)),
    db
      .select()
      .from(deepResearchSource)
      .where(
        and(
          eq(deepResearchSource.jobId, job.id),
          eq(deepResearchSource.userId, params.userId)
        )
      )
      .orderBy(desc(deepResearchSource.reliabilityScore)),
  ]);

  return {
    angles: angles.map((a) => ({
      error: a.error ?? null,
      id: a.id,
      position: a.position,
      queries: a.queries,
      question: a.question,
      round: a.round,
      status: a.status,
      summary: a.summary ?? null,
      title: a.title,
    })),
    budget: job.budget,
    chatId: job.chatId ?? null,
    completedAt: job.completedAt ? job.completedAt.toISOString() : null,
    consumed: job.consumed,
    createdAt: job.createdAt.toISOString(),
    depth: job.depth,
    documentId: job.documentId ?? null,
    error: job.error ?? null,
    id: job.id,
    mode: job.mode,
    planEvents: events.map((ev) => ({
      angleId: ev.angleId ?? null,
      createdAt: ev.createdAt.toISOString(),
      detail: ev.detail,
      eventType: ev.eventType,
      id: ev.id,
    })),
    planVersion: job.planVersion,
    progress: job.progress,
    query: job.query,
    selectedSources: job.selectedSources,
    sources: sources.map((s) => ({
      angleId: s.angleId ?? null,
      fetchedOk: s.fetchedOk,
      id: s.id,
      isPersonal: s.isPersonal,
      originKind: s.originKind,
      publishedAt: s.publishedAt ?? null,
      reliabilityBreakdown: s.reliabilityBreakdown,
      reliabilityScore: s.reliabilityScore,
      snippet: s.snippet,
      title: s.title,
      url: s.url ?? null,
    })),
    startedAt: job.startedAt ? job.startedAt.toISOString() : null,
    status: job.status,
    updatedAt: job.updatedAt.toISOString(),
  };
}

export async function listDeepResearchJobsForUser(params: {
  limit?: number;
  userId: string;
}) {
  const db = await dbReady();
  const rows = await db
    .select({
      completedAt: deepResearchJob.completedAt,
      createdAt: deepResearchJob.createdAt,
      depth: deepResearchJob.depth,
      documentId: deepResearchJob.documentId,
      id: deepResearchJob.id,
      mode: deepResearchJob.mode,
      progress: deepResearchJob.progress,
      query: deepResearchJob.query,
      status: deepResearchJob.status,
    })
    .from(deepResearchJob)
    .where(eq(deepResearchJob.userId, params.userId))
    .orderBy(desc(deepResearchJob.createdAt))
    .limit(Math.min(Math.max(params.limit ?? 20, 1), 50));

  return rows.map((r) => ({
    ...r,
    completedAt: r.completedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}
