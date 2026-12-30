import { randomUUID } from "node:crypto";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { after } from "next/server";
import { z } from "zod";
import { AGENT_MODES } from "@/lib/agent/channel";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { getMaiSessionToken } from "@/lib/auth/session";
import {
  reserveWeeklyTokenQuota,
  resolveEffectiveUserTier,
} from "@/lib/chat/auth";
import { getChatById, saveChat, saveMessages } from "@/lib/db/queries/chats";
import { dbReady } from "@/lib/db/queries/connection";
import { deepResearchJob } from "@/lib/db/schema";
import { isDeepResearchEnabled } from "@/lib/features/connector-research-flags";
import { getTierDeepResearchPolicy } from "@/lib/plans/tier-limits";
import {
  DEEP_RESEARCH_DEPTHS,
  getDeepResearchDepthConfig,
} from "@/lib/research/config";
import { runDeepResearchStep } from "@/lib/research/runner";
import { listDeepResearchJobsForUser } from "@/lib/research/store";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

export const maxDuration = 120;

const createSchema = z.object({
  chatId: z.string().uuid().nullable().optional(),
  depth: z.enum(DEEP_RESEARCH_DEPTHS).default("standard"),
  mode: z.enum(AGENT_MODES).default("chat"),
  query: z.string().trim().min(3).max(4000),
  selectedSources: z
    .object({
      connectorIds: z.array(z.string().max(32)).max(10).default([]),
      files: z.boolean().default(true),
      library: z.boolean().default(true),
      projects: z.boolean().default(true),
      web: z.boolean().default(true),
    })
    .default({
      connectorIds: [],
      files: true,
      library: true,
      projects: true,
      web: true,
    }),
});

export async function GET() {
  const session = await requireUser();
  if (!session) return unauthorizedResponse();
  const jobs = await listDeepResearchJobsForUser({ userId: session.userId });
  return Response.json({ jobs });
}

export async function POST(request: Request) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) return refused;
  if (!isDeepResearchEnabled()) {
    return errorResponse("service_unavailable", {
      message: "La Recherche approfondie est temporairement désactivée.",
    });
  }

  const session = await requireUser();
  if (!session) return unauthorizedResponse();

  const limited = await enforceApiRateLimit({
    action: "deep_research",
    request,
    userId: session.userId,
  });
  if (limited) return limited;

  const bodyResult = await readBoundedJsonBody(
    request,
    BODY_LIMITS.RICH_CONTENT,
    {
      fallbackOnInvalidJson: null,
    }
  );
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const parsed = createSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const tierResult = await resolveEffectiveUserTier(session.user);
  if (!tierResult.ok) {
    return tierResult.response;
  }
  const tier = tierResult.tier;
  const policy = getTierDeepResearchPolicy(tier);
  if (!policy.allowedDepths.includes(parsed.data.depth)) {
    return errorResponse("access_denied", {
      message: "Cette profondeur n'est pas incluse dans votre forfait actuel.",
      status: 403,
    });
  }

  try {
    const db = await dbReady();
    // Vérifie la concurrence et le plafond hebdomadaire éventuel (Free).
    const activeCount = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(deepResearchJob)
      .where(
        and(
          eq(deepResearchJob.userId, session.userId),
          inArray(deepResearchJob.status, [
            "queued",
            "planning",
            "researching",
            "synthesizing",
          ])
        )
      );
    if ((activeCount[0]?.count ?? 0) >= policy.maxConcurrentJobs) {
      return errorResponse("rate_limited", {
        message: `Vous avez déjà ${policy.maxConcurrentJobs} recherche(s) en cours. Patientez ou annulez-en une.`,
        status: 429,
      });
    }

    if (policy.weeklyRunLimit !== null) {
      const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const weekly = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(deepResearchJob)
        .where(
          and(
            eq(deepResearchJob.userId, session.userId),
            gte(deepResearchJob.createdAt, weekAgo)
          )
        );
      if ((weekly[0]?.count ?? 0) >= policy.weeklyRunLimit) {
        return errorResponse("rate_limited", {
          message: `Limite hebdomadaire de ${policy.weeklyRunLimit} recherches approfondies atteinte sur votre forfait.`,
          status: 429,
        });
      }
    }

    const depthConfig = getDeepResearchDepthConfig(parsed.data.depth);
    // Vérification et réservation atomique haute du quota global hebdomadaire (BUG-02).
    const quota = await reserveWeeklyTokenQuota({
      reserveTokens: Math.max(1024, depthConfig.estimatedTokens),
      tier: tier === "plus" || tier === "pro" || tier === "max" ? tier : "free",
      userId: session.userId,
    });
    if (quota.response) {
      return quota.response;
    }

    // Rattachement conversationnel (non bloquant) : réutilise la conversation
    // si elle appartient au compte, sinon en crée une dédiée visible dans
    // l'historique dès le lancement.
    let targetChatId: string | null = parsed.data.chatId ?? null;
    if (targetChatId) {
      const existingChat = await getChatById({ id: targetChatId });
      if (!existingChat || existingChat.userId !== session.userId) {
        await quota.release().catch(() => {});
        return errorResponse("not_found", {
          message: "Conversation introuvable pour cette recherche.",
        });
      }
    } else if (parsed.data.mode !== "may") {
      targetChatId = randomUUID();
      await saveChat({
        id: targetChatId,
        mode: parsed.data.mode,
        title: `Recherche : ${parsed.data.query.slice(0, 72)}`,
        userId: session.userId,
        visibility: "private",
      });
    }

    const assistantMessageId =
      targetChatId && parsed.data.mode !== "may" ? randomUUID() : null;

    const [created] = await db
      .insert(deepResearchJob)
      .values({
        budget: {
          maxDurationMs: depthConfig.maxDurationMs,
          maxQueries: depthConfig.maxQueries,
          maxSourcesRead: depthConfig.maxSourcesRead,
          maxTokensBudget: depthConfig.maxTokensBudget,
        },
        chatId: targetChatId,
        depth: parsed.data.depth,
        mode: parsed.data.mode,
        progress: {
          ...(assistantMessageId ? { assistantMessageId } : {}),
          label: "Initialisation…",
          step: "queued",
        },
        query: parsed.data.query,
        selectedSources: parsed.data.selectedSources,
        status: "queued",
        userId: session.userId,
      })
      .returning({ id: deepResearchJob.id });

    if (targetChatId && assistantMessageId && parsed.data.mode !== "may") {
      const nowMs = Date.now();
      await saveMessages({
        messages: [
          {
            attachments: [],
            chatId: targetChatId,
            createdAt: new Date(nowMs),
            id: randomUUID(),
            parts: [{ text: parsed.data.query, type: "text" }],
            role: "user",
          },
          {
            attachments: [],
            chatId: targetChatId,
            createdAt: new Date(nowMs + 1),
            id: assistantMessageId,
            parts: [
              {
                data: {
                  depth: parsed.data.depth,
                  documentId: null,
                  jobId: created.id,
                  query: parsed.data.query,
                  status: "queued",
                },
                type: "data-deep-research",
              },
            ],
            role: "assistant",
          },
        ],
      }).catch(() => {});
    }

    // La réservation est conservée pendant l'exécution du job et libérée/réconciliée
    // à l'intérieur de `after()` (BUG-02 & BUG-04).
    let handedOff = false;
    const sessionToken = (await getMaiSessionToken()) ?? "";
    try {
      after(async () => {
        try {
          const stepResult = await runDeepResearchStep({
            jobId: created.id,
            sessionToken,
          });
          if (stepResult.done) {
            await quota.release();
          }
        } catch (bgError) {
          logError("after(runDeepResearchStep)", bgError);
          await quota.release().catch((relErr) => {
            logError("deep-research release quota", relErr);
          });
        }
      });
      handedOff = true;
    } finally {
      if (!handedOff) {
        await quota.release().catch((relErr) => {
          logError("deep-research release quota", relErr);
        });
      }
    }

    return Response.json(
      { chatId: targetChatId, id: created.id, status: "queued" },
      { status: 201 }
    );
  } catch (error) {
    logError("POST /api/deep-research", error);
    return errorResponse("internal_error", {
      message: "Impossible de démarrer la recherche approfondie.",
    });
  }
}
