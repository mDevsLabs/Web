import "server-only";

import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, lte, or } from "drizzle-orm";
import { planifierReveil } from "@/lib/cron/schedule";
import { recordTokenUsage } from "@/lib/db/queries/chats";
import { dbReady } from "@/lib/db/queries/connection";
import {
  deepResearchAngle,
  deepResearchJob,
  deepResearchPlanEvent,
  deepResearchSource,
  document,
  notification,
} from "@/lib/db/schema";
import { getMayChat, insertIdempotentMayMessage } from "@/lib/may/thread";
import { getDeepResearchDepthConfig } from "./config";
import { dedupeCandidateSources } from "./dedupe";
import { generateInitialResearchPlan } from "./planner";
import { scoreSourceReliability } from "./reliability";
import { collectConnectorSources } from "./sources/connector-collector";
import { collectWebSourcesForQueries } from "./sources/web-collector";
import { collectWorkspaceSources } from "./sources/workspace-collector";
import { synthesizeResearchReport } from "./synthesizer";
import type { CandidateSource } from "./types";

/**
 * Moteur d'exécution asynchrone persisté Deep Research (DR-3, DR-5, DR-7, DR-9).
 *
 * - Bail SQL (`leaseOwner`/`leaseUntil`) pour éviter toute double exécution.
 * - Arrêt net sur `cancelRequested`, budget de requêtes/sources/tokens ou durée max.
 * - Rapport honnête `partial` si un angle échoue ou si la limite est atteinte.
 * - Reprise événementielle QStash (`/api/cron/deep-research`) ou réouverture.
 */

const LEASE_DURATION_MS = 120_000;
const SINGLE_SLICE_BUDGET_MS = 75_000;

async function acquireJobLease(jobId: string, owner: string): Promise<boolean> {
  const db = await dbReady();
  const now = new Date();
  const leaseUntil = new Date(now.getTime() + LEASE_DURATION_MS);
  const rows = await db
    .update(deepResearchJob)
    .set({
      leaseOwner: owner,
      leaseUntil,
      updatedAt: now,
    })
    .where(
      and(
        eq(deepResearchJob.id, jobId),
        or(
          isNull(deepResearchJob.leaseUntil),
          lte(deepResearchJob.leaseUntil, now)
        )
      )
    )
    .returning({ id: deepResearchJob.id });
  return rows.length > 0;
}

async function releaseJobLease(jobId: string, owner: string): Promise<void> {
  const db = await dbReady();
  await db
    .update(deepResearchJob)
    .set({ leaseOwner: null, leaseUntil: null, updatedAt: new Date() })
    .where(
      and(eq(deepResearchJob.id, jobId), eq(deepResearchJob.leaseOwner, owner))
    )
    .catch(() => {});
}

async function isCancelRequested(jobId: string): Promise<boolean> {
  const db = await dbReady();
  const [row] = await db
    .select({ cancelRequested: deepResearchJob.cancelRequested })
    .from(deepResearchJob)
    .where(eq(deepResearchJob.id, jobId))
    .limit(1);
  return Boolean(row?.cancelRequested);
}

async function persistSources(params: {
  angleId: string | null;
  candidates: readonly CandidateSource[];
  jobId: string;
  userId: string;
}): Promise<number> {
  if (params.candidates.length === 0) return 0;
  const deduped = dedupeCandidateSources(params.candidates);
  const db = await dbReady();
  let inserted = 0;
  for (const src of deduped) {
    const scored = scoreSourceReliability({ source: src });
    const rows = await db
      .insert(deepResearchSource)
      .values({
        angleId: params.angleId,
        contentExcerpt: src.contentExcerpt,
        contentHash: src.contentHash,
        fetchedOk: src.fetchedOk,
        isPersonal: src.isPersonal,
        jobId: params.jobId,
        originKind: src.originKind,
        publishedAt: src.publishedAt,
        reliabilityBreakdown: scored.breakdown as unknown as Record<
          string,
          unknown
        >,
        reliabilityScore: scored.score,
        snippet: src.snippet.slice(0, 600),
        title: src.title.slice(0, 300),
        url: src.url,
        userId: params.userId,
      })
      .onConflictDoNothing()
      .returning({ id: deepResearchSource.id });
    if (rows.length > 0) inserted += 1;
  }
  return inserted;
}

export async function runDeepResearchStep(params: {
  jobId: string;
  sessionToken?: string | null;
}): Promise<{ done: boolean; status: string }> {
  const owner = `dr-${randomUUID()}`;
  const acquired = await acquireJobLease(params.jobId, owner);
  if (!acquired) {
    return { done: false, status: "locked" };
  }

  const db = await dbReady();
  const sliceStart = Date.now();
  try {
    const [job] = await db
      .select()
      .from(deepResearchJob)
      .where(eq(deepResearchJob.id, params.jobId))
      .limit(1);
    if (!job) {
      return { done: true, status: "not_found" };
    }
    if (
      job.status === "completed" ||
      job.status === "partial" ||
      job.status === "cancelled" ||
      job.status === "failed"
    ) {
      return { done: true, status: job.status };
    }
    if (job.cancelRequested) {
      await db
        .update(deepResearchJob)
        .set({
          completedAt: new Date(),
          status: "cancelled",
          updatedAt: new Date(),
        })
        .where(eq(deepResearchJob.id, job.id));
      return { done: true, status: "cancelled" };
    }

    const config = getDeepResearchDepthConfig(job.depth);
    const consumed = {
      queries: Number(job.consumed?.queries ?? 0),
      sourcesRead: Number(job.consumed?.sourcesRead ?? 0),
      tokens: Number(job.consumed?.tokens ?? 0),
    };
    const startedAt = job.startedAt ?? new Date();
    const elapsedTotalMs = Date.now() - startedAt.getTime();
    const unverifiedNotes: string[] = [];

    // 1. Planification initiale (sans validation bloquante)
    if (job.status === "queued" || job.status === "planning") {
      await db
        .update(deepResearchJob)
        .set({
          progress: {
            label: "Génération du plan de recherche…",
            step: "planning",
          },
          startedAt,
          status: "planning",
          updatedAt: new Date(),
        })
        .where(eq(deepResearchJob.id, job.id));

      const plan = await generateInitialResearchPlan({
        config,
        query: job.query,
        sessionToken: params.sessionToken,
        userId: job.userId,
      });
      consumed.tokens += plan.tokensUsed;

      for (let i = 0; i < plan.angles.length; i += 1) {
        const angle = plan.angles[i];
        await db.insert(deepResearchAngle).values({
          jobId: job.id,
          position: i,
          queries: angle.queries,
          question: angle.question,
          status: "pending",
          title: angle.title,
          userId: job.userId,
        });
      }
      await db.insert(deepResearchPlanEvent).values({
        detail: { count: plan.angles.length },
        eventType: "auto_generated",
        jobId: job.id,
        userId: job.userId,
      });

      // Collecte initiale des sources personnelles (espace + connecteurs)
      const [workspaceSources, connectorSources] = await Promise.all([
        collectWorkspaceSources({
          query: job.query,
          selection: job.selectedSources,
          userId: job.userId,
        }).catch(() => []),
        collectConnectorSources({
          connectorIds: job.selectedSources.connectorIds ?? [],
          limit: 12,
          query: job.query,
          userId: job.userId,
        }).catch(() => []),
      ]);

      const personalInserted = await persistSources({
        angleId: null,
        candidates: [...workspaceSources, ...connectorSources],
        jobId: job.id,
        userId: job.userId,
      });
      consumed.sourcesRead += personalInserted;

      await db
        .update(deepResearchJob)
        .set({
          consumed,
          progress: {
            label: "Plan prêt — collecte multi-sources en cours…",
            step: "researching",
          },
          status: "researching",
          updatedAt: new Date(),
        })
        .where(eq(deepResearchJob.id, job.id));
    }

    // 2. Collecte angle par angle (respecte les ajouts/retraits/relances live)
    const angles = await db
      .select()
      .from(deepResearchAngle)
      .where(eq(deepResearchAngle.jobId, job.id))
      .orderBy(asc(deepResearchAngle.position));

    let hitBudgetOrTime = false;
    for (const angle of angles) {
      if (await isCancelRequested(job.id)) {
        await db
          .update(deepResearchJob)
          .set({
            completedAt: new Date(),
            status: "cancelled",
            updatedAt: new Date(),
          })
          .where(eq(deepResearchJob.id, job.id));
        return { done: true, status: "cancelled" };
      }

      if (angle.status !== "pending") {
        continue;
      }

      if (
        consumed.queries >= config.maxQueries ||
        consumed.sourcesRead >= config.maxSourcesRead ||
        consumed.tokens >= config.maxTokensBudget ||
        elapsedTotalMs + (Date.now() - sliceStart) >= config.maxDurationMs
      ) {
        hitBudgetOrTime = true;
        unverifiedNotes.push(
          `Angle « ${angle.title} » non approfondi (budget ou durée maximale atteint).`
        );
        continue;
      }

      if (Date.now() - sliceStart >= SINGLE_SLICE_BUDGET_MS) {
        // Reprise événementielle QStash pour continuer proprement hors timeout HTTP.
        await db
          .update(deepResearchJob)
          .set({ consumed, updatedAt: new Date() })
          .where(eq(deepResearchJob.id, job.id));
        await planifierReveil({
          deduplicationId: `dr:${job.id}:${Date.now()}`,
          echeance: new Date(Date.now() + 2000),
          payload: { jobId: job.id },
          route: "/api/cron/deep-research",
        }).catch(() => {});
        return { done: false, status: "researching" };
      }

      await db
        .update(deepResearchAngle)
        .set({ status: "running", updatedAt: new Date() })
        .where(eq(deepResearchAngle.id, angle.id));
      await db
        .update(deepResearchJob)
        .set({
          consumed,
          progress: {
            activeAngleTitle: angle.title,
            label: `Exploration : ${angle.title}`,
            step: "researching",
          },
          updatedAt: new Date(),
        })
        .where(eq(deepResearchJob.id, job.id));

      try {
        const remainingSources = Math.max(
          1,
          config.maxSourcesRead - consumed.sourcesRead
        );
        if (job.selectedSources.web) {
          const webRes = await collectWebSourcesForQueries({
            maxParallel: config.maxParallelRequests,
            maxToRead: Math.min(remainingSources, 5),
            queries: angle.queries,
          });
          consumed.queries += webRes.queriesExecuted;
          const added = await persistSources({
            angleId: angle.id,
            candidates: webRes.sources,
            jobId: job.id,
            userId: job.userId,
          });
          consumed.sourcesRead += added;
        }

        if ((job.selectedSources.connectorIds ?? []).length > 0) {
          const connHits = await collectConnectorSources({
            connectorIds: job.selectedSources.connectorIds,
            limit: 6,
            query: angle.queries[0] ?? angle.title,
            userId: job.userId,
          }).catch(() => []);
          const added = await persistSources({
            angleId: angle.id,
            candidates: connHits,
            jobId: job.id,
            userId: job.userId,
          });
          consumed.sourcesRead += added;
        }

        await db
          .update(deepResearchAngle)
          .set({
            status: "completed",
            summary: `Collecte terminée (${consumed.sourcesRead} sources au total).`,
            updatedAt: new Date(),
          })
          .where(eq(deepResearchAngle.id, angle.id));
      } catch (angleErr) {
        const errMsg =
          angleErr instanceof Error ? angleErr.message.slice(0, 200) : "Erreur";
        unverifiedNotes.push(
          `Angle « ${angle.title} » partiellement indisponible.`
        );
        await db
          .update(deepResearchAngle)
          .set({ error: errMsg, status: "failed", updatedAt: new Date() })
          .where(eq(deepResearchAngle.id, angle.id));
      }
    }

    // 3. Synthèse finale en artefact Document structuré
    await db
      .update(deepResearchJob)
      .set({
        consumed,
        progress: {
          label:
            "Rédaction du rapport structuré et vérification des citations…",
          step: "synthesizing",
        },
        status: "synthesizing",
        updatedAt: new Date(),
      })
      .where(eq(deepResearchJob.id, job.id));

    const [finalAngles, allSources] = await Promise.all([
      db
        .select()
        .from(deepResearchAngle)
        .where(eq(deepResearchAngle.jobId, job.id))
        .orderBy(asc(deepResearchAngle.position)),
      db
        .select()
        .from(deepResearchSource)
        .where(eq(deepResearchSource.jobId, job.id)),
    ]);

    const hasFailedAngles = finalAngles.some((a) => a.status === "failed");
    const isPartial = hitBudgetOrTime || hasFailedAngles;

    const synthesis = await synthesizeResearchReport({
      angles: finalAngles,
      isPartial,
      maxOutputTokens:
        job.depth === "deep" ? 5000 : job.depth === "standard" ? 3500 : 2000,
      query: job.query,
      sessionToken: params.sessionToken,
      sources: allSources,
      unverifiedNotes,
      userId: job.userId,
    });
    consumed.tokens += synthesis.tokensUsed;

    const [docRow] = await db
      .insert(document)
      .values({
        content: synthesis.markdown,
        kind: "text",
        title: `Recherche — ${job.query.slice(0, 80)}`,
        userId: job.userId,
      })
      .returning({ id: document.id });

    if (consumed.tokens > 0) {
      await recordTokenUsage({
        chatId: job.chatId ?? undefined,
        chatMode: job.mode,
        inputTokens: Math.round(consumed.tokens * 0.7),
        model: "mai-3-omni",
        outputTokens: Math.round(consumed.tokens * 0.3),
        totalTokens: consumed.tokens,
        userId: job.userId,
      }).catch(() => {});
    }

    const finalStatus = isPartial ? "partial" : "completed";
    await db
      .update(deepResearchJob)
      .set({
        completedAt: new Date(),
        consumed,
        documentId: docRow?.id ?? null,
        progress: {
          label: isPartial
            ? "Rapport partiel disponible (limites précisées)."
            : "Rapport complet prêt.",
          step: finalStatus,
        },
        status: finalStatus,
        updatedAt: new Date(),
      })
      .where(eq(deepResearchJob.id, job.id));

    // Notification in-app
    await db
      .insert(notification)
      .values({
        body: isPartial
          ? `Votre recherche « ${job.query.slice(0, 90)} » est prête (rapport partiel honnête).`
          : `Votre rapport « ${job.query.slice(0, 90)} » est prêt.`,
        dedupeKey: `dr:done:${job.id}`,
        link: job.chatId ? `/chat/${job.chatId}` : "/search",
        origin: "mai",
        title: "Recherche approfondie terminée",
        type: "ai_response",
        userId: job.userId,
      })
      .onConflictDoNothing()
      .catch(() => {});

    // Si lancé depuis May, publie le résultat dans le fil unique.
    if (job.mode === "may") {
      const mayChat = await getMayChat(job.userId).catch(() => null);
      if (mayChat) {
        await insertIdempotentMayMessage({
          chatId: mayChat.id,
          idempotencyKey: `may:dr:${job.id}`,
          parts: [
            {
              cardKind: "task_result",
              links: docRow?.id
                ? [
                    {
                      title: "Ouvrir le rapport",
                      url: `/api/document/export?id=${docRow.id}&format=md`,
                    },
                  ]
                : [],
              status: "completed",
              summary: synthesis.markdown.slice(0, 1200),
              taskLabel: `Recherche approfondie : ${job.query.slice(0, 80)}`,
              type: "data-may-card",
            },
          ],
          role: "assistant",
          userId: job.userId,
        }).catch(() => {});
      }
    }

    return { done: true, status: finalStatus };
  } catch (error) {
    await db
      .update(deepResearchJob)
      .set({
        completedAt: new Date(),
        error:
          "La recherche a rencontré une erreur technique. Vous pouvez relancer un angle ou démarrer une nouvelle recherche.",
        status: "failed",
        updatedAt: new Date(),
      })
      .where(eq(deepResearchJob.id, params.jobId))
      .catch(() => {});
    void error;
    return { done: true, status: "failed" };
  } finally {
    await releaseJobLease(params.jobId, owner);
  }
}
