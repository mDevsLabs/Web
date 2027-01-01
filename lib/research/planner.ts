import "server-only";

import { streamText } from "ai";
import { and, asc, eq, sql } from "drizzle-orm";
import {
  emptyNormalizedUsage,
  type NormalizedUsage,
  normalizeProviderUsage,
} from "@/lib/agent/usage";
import { getInternalModelId } from "@/lib/ai/internal-models";
import { getLanguageModel } from "@/lib/ai/providers";
import { dbReady } from "@/lib/db/queries/connection";
import {
  deepResearchAngle,
  deepResearchJob,
  deepResearchPlanEvent,
} from "@/lib/db/schema";
import type { DeepResearchDepthConfig } from "./config";

export type GeneratedPlanAngle = {
  queries: string[];
  question: string;
  title: string;
};

/**
 * Génère un plan initial structuré d'angles et de requêtes via le modèle
 * interne invisible `research_planner`, avec repli déterministe si le JSON
 * produit est incomplet.
 */
export async function generateInitialResearchPlan(params: {
  config: DeepResearchDepthConfig;
  onReasoningDelta?: (delta: string) => void;
  query: string;
  sessionToken?: string | null;
  userId: string;
}): Promise<{
  angles: GeneratedPlanAngle[];
  tokensUsed: number;
  usage: NormalizedUsage;
}> {
  const modelId = await getInternalModelId("research_planner");
  let normalizedUsage: NormalizedUsage = emptyNormalizedUsage();
  let tokensUsed = 0;
  try {
    const stream = streamText({
      abortSignal: AbortSignal.timeout(25_000),
      maxOutputTokens: 1200,
      model: getLanguageModel(modelId, {
        sessionToken: params.sessionToken,
        userId: params.userId,
      }),
      prompt: `Sujet : ${params.query}\nNombre d'angles souhaités : ${params.config.maxAngles}.\nRéponds STRICTEMENT en JSON : {"angles":[{"title":"...","question":"...","queries":["...","..."]}]}`,
      system:
        "Tu es un planificateur de recherche francophone rigoureux. Décompose le sujet en angles complémentaires, concrets et vérifiables (définitions/contexte, données récentes, comparatifs/alternatives, risques/limites). N'utilise aucun nom de modèle ni de fournisseur. Retourne uniquement un JSON valide.",
    });

    let fullText = "";
    for await (const part of stream.fullStream) {
      if (part.type === "reasoning-delta" && part.text) {
        params.onReasoningDelta?.(part.text);
      } else if (part.type === "text-delta" && part.text) {
        fullText += part.text;
      }
    }

    const rawUsage = await Promise.resolve(stream.usage).catch(() => null);
    normalizedUsage = normalizeProviderUsage(rawUsage);
    tokensUsed = normalizedUsage.totalTokens;
    const raw = fullText
      .trim()
      .replace(/^```json\s*/i, "")
      .replace(/```$/, "");
    const parsed = JSON.parse(raw) as { angles?: unknown };
    if (Array.isArray(parsed.angles)) {
      const cleaned: GeneratedPlanAngle[] = parsed.angles
        .slice(0, params.config.maxAngles)
        .flatMap((entry) => {
          if (!entry || typeof entry !== "object") return [];
          const rec = entry as {
            queries?: unknown;
            question?: unknown;
            title?: unknown;
          };
          const title = typeof rec.title === "string" ? rec.title.trim() : "";
          const question =
            typeof rec.question === "string" ? rec.question.trim() : title;
          const queries = Array.isArray(rec.queries)
            ? rec.queries
                .filter(
                  (q): q is string =>
                    typeof q === "string" && q.trim().length > 0
                )
                .map((q) => q.trim().slice(0, 180))
                .slice(0, 3)
            : [params.query.slice(0, 180)];
          if (!title) return [];
          return [
            {
              queries: queries.length > 0 ? queries : [title.slice(0, 180)],
              question: question.slice(0, 400),
              title: title.slice(0, 140),
            },
          ];
        });
      if (cleaned.length > 0) {
        return { angles: cleaned, tokensUsed, usage: normalizedUsage };
      }
    }
    return {
      angles: fallbackPlan(params.query, params.config.maxAngles),
      tokensUsed,
      usage: normalizedUsage,
    };
  } catch (err) {
    // BUG-05b : conserver les tokens réellement consommés par le planning
    // même si JSON.parse ou la validation du plan échoue.
    console.warn(
      "[research/planner] Plan non parsable, repli déterministe (tokens conservés):",
      {
        error: err instanceof Error ? err.message : String(err),
        tokensUsed,
      }
    );
    return {
      angles: fallbackPlan(params.query, params.config.maxAngles),
      tokensUsed,
      usage: normalizedUsage,
    };
  }
}

function fallbackPlan(query: string, maxAngles: number): GeneratedPlanAngle[] {
  const base = query.slice(0, 140);
  const candidates: GeneratedPlanAngle[] = [
    {
      queries: [base, `${base} synthèse`],
      question: `Quels sont les faits essentiels et le contexte actuel autour de « ${base} » ?`,
      title: "Contexte et faits établis",
    },
    {
      queries: [`${base} chiffres récents`, `${base} analyse`],
      question: `Quelles données récentes et sources de référence documentent « ${base} » ?`,
      title: "Données et preuves récentes",
    },
    {
      queries: [`${base} comparatif`, `${base} limites risques`],
      question: `Quelles alternatives, divergences ou limites ressortent sur « ${base} » ?`,
      title: "Comparatifs, contradictions et limites",
    },
  ];
  return candidates.slice(0, Math.max(1, maxAngles));
}

export async function modifyResearchPlan(params: {
  action: "add" | "remove" | "retry";
  angleId?: string;
  jobId: string;
  queries?: string[];
  question?: string;
  title?: string;
  userId: string;
}): Promise<{ ok: boolean; error?: string; planVersion?: number }> {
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
    return { error: "Recherche introuvable.", ok: false };
  }
  if (job.status === "cancelled" || job.status === "completed") {
    return {
      error: "Le plan ne peut plus être modifié sur une recherche terminée.",
      ok: false,
    };
  }

  let affectedAngleId: string | null = params.angleId ?? null;
  let eventType = "";
  let detail: Record<string, unknown> = {};

  if (params.action === "add") {
    const cleanTitle = (params.title ?? "").trim().slice(0, 140);
    if (!cleanTitle) {
      return { error: "Le titre de l'angle est requis.", ok: false };
    }
    const existing = await db
      .select({ position: deepResearchAngle.position })
      .from(deepResearchAngle)
      .where(eq(deepResearchAngle.jobId, job.id))
      .orderBy(asc(deepResearchAngle.position));
    const nextPos = existing.length;
    const queries =
      params.queries && params.queries.length > 0
        ? params.queries.slice(0, 3).map((q) => q.slice(0, 180))
        : [cleanTitle];
    const [inserted] = await db
      .insert(deepResearchAngle)
      .values({
        jobId: job.id,
        position: nextPos,
        queries,
        question: (params.question ?? cleanTitle).trim().slice(0, 400),
        status: "pending",
        title: cleanTitle,
        userId: params.userId,
      })
      .returning({ id: deepResearchAngle.id });
    affectedAngleId = inserted?.id ?? null;
    eventType = "add_angle";
    detail = { queries, title: cleanTitle };
  } else if (params.action === "remove") {
    if (!params.angleId) {
      return { error: "Identifiant d'angle manquant.", ok: false };
    }
    await db
      .update(deepResearchAngle)
      .set({ status: "removed", updatedAt: new Date() })
      .where(
        and(
          eq(deepResearchAngle.id, params.angleId),
          eq(deepResearchAngle.jobId, job.id),
          eq(deepResearchAngle.userId, params.userId)
        )
      );
    eventType = "remove_angle";
    detail = { angleId: params.angleId };
  } else {
    if (!params.angleId) {
      return { error: "Identifiant d'angle manquant.", ok: false };
    }
    await db
      .update(deepResearchAngle)
      .set({
        error: null,
        round: sql`${deepResearchAngle.round} + 1`,
        status: "pending",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(deepResearchAngle.id, params.angleId),
          eq(deepResearchAngle.jobId, job.id),
          eq(deepResearchAngle.userId, params.userId)
        )
      );
    eventType = "retry_angle";
    detail = { angleId: params.angleId };
  }

  const nextVersion = job.planVersion + 1;
  await db
    .update(deepResearchJob)
    .set({
      planVersion: nextVersion,
      updatedAt: new Date(),
    })
    .where(eq(deepResearchJob.id, job.id));

  await db.insert(deepResearchPlanEvent).values({
    angleId: affectedAngleId,
    detail,
    eventType,
    jobId: job.id,
    userId: params.userId,
  });

  return { ok: true, planVersion: nextVersion };
}
