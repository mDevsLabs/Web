import { stepCountIs, streamText } from "ai";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { resolveBillableTotal } from "@/lib/agent/usage";
import { fetchUserModels } from "@/lib/ai/models.server";
import {
  getPromoAccessErrorMessage,
  resolvePromoModelRuntime,
} from "@/lib/ai/promo-models.server";
import {
  getLanguageModel,
  resolveTierCompatibleModelId,
} from "@/lib/ai/providers";
import { isModelAllowedForTier } from "@/lib/ai/registry/tiers";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { planGuardResponse, requirePaidPlan } from "@/lib/auth/plan-guard";
import { getMaiSessionToken } from "@/lib/auth/session";
import { enforceChatRateLimit, reserveWeeklyTokenQuota } from "@/lib/chat/auth";
import { buildMemoryContext, joinMemoryBlocks } from "@/lib/chat/memory";
import { estimateQuotaReservationTokens } from "@/lib/chat/quota-estimate";
import { recordTokenUsage, saveChat, saveMessages } from "@/lib/db/queries";
import { getDb } from "@/lib/db/queries/connection";
import { getUserPreferences } from "@/lib/db/queries/users";
import { chat } from "@/lib/db/schema";
import { getProjectAccess } from "@/lib/projects/access";
import { buildPlanSystemPrompt } from "@/lib/prompts/plan";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import { resolveAuthorizedAppTools } from "@/lib/tools-platform/registry";
import { buildDeclarativeAppAiTools } from "@/lib/tools-platform/runtime-bridge";
import { generateUUID } from "@/lib/utils";

export const maxDuration = 120;

const planRequestSchema = z.object({
  chatId: z.string().uuid().optional(),
  modelId: z.string().min(1).max(200).optional(),
  projectId: z.string().uuid().nullable().optional(),
  prompt: z.string().trim().min(1).max(20_000),
});

/**
 * POST /api/plan — Runtime Cloud du mode Plan (strictement lecture seule).
 *
 * - Réservé aux forfaits Plus, Pro et Max (quota hebdomadaire partagé).
 * - Mode fixe par conversation : refuse de lancer Plan sur un fil `chat` ou `agent`.
 * - N'expose côté serveur que des outils strictement `read` (aucune écriture,
 *   aucun média, aucune exécution de code).
 */
export async function POST(request: Request) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) {
    return refused;
  }

  const guard = await requirePaidPlan("plus");
  if (!guard.allowed) {
    return planGuardResponse(guard) as Response;
  }

  const user = guard.user;
  const userId = user.id || user.email;
  const tier = guard.tier;
  const sessionToken = (await getMaiSessionToken()) ?? "";

  let quotaReservation: Awaited<
    ReturnType<typeof reserveWeeklyTokenQuota>
  > | null = null;
  let quotaHandedOff = false;
  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const parsed = planRequestSchema.safeParse(json);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }

    await enforceChatRateLimit(request, userId);
    // C-19 / BUG-02 : réservation atomique haute réaliste et retour immédiat si refusé.
    quotaReservation = await reserveWeeklyTokenQuota({
      reserveTokens: estimateQuotaReservationTokens({
        message: (parsed.data as { message?: unknown }).message,
        messages: (parsed.data as { messages?: unknown }).messages,
      }),
      tier,
      userId,
    });
    if (quotaReservation.response) {
      return quotaReservation.response;
    }

    const requestedModel =
      parsed.data.modelId ?? resolveTierCompatibleModelId("mai-2-mini", tier);
    // Vérification stricte contre le catalogue réel du compte (comme en Chat) :
    // un identifiant inconnu ne doit jamais être routé en silence vers OpenRouter.
    const userModels = await fetchUserModels(user);
    const requestedCatalogModel = userModels.find(
      (candidate) =>
        candidate.id === requestedModel ||
        candidate.id.toLowerCase() === requestedModel.toLowerCase()
    );
    if (!requestedCatalogModel) {
      const promoResolution = await resolvePromoModelRuntime(
        requestedModel
      ).catch(() => ({ status: "not_found" as const }));
      const promoError = getPromoAccessErrorMessage(promoResolution, tier);
      if (promoError) {
        return errorResponse("model_access_denied", {
          message: promoError,
          status: 403,
        });
      }
    }
    if (
      !requestedCatalogModel ||
      !isModelAllowedForTier(requestedCatalogModel.id, tier, {
        fournisseur: requestedCatalogModel.fournisseur,
        isFree: requestedCatalogModel.isFree,
        minTier: requestedCatalogModel.promo?.minTier ?? null,
        promo: requestedCatalogModel.promo ?? null,
      })
    ) {
      return errorResponse("model_access_denied", {
        message: "Ce modèle n'est pas accessible avec votre forfait actuel.",
        status: 403,
      });
    }
    const effectiveModelId = requestedCatalogModel.id;

    // Vérifier l'appartenance au projet avant de rattacher la conversation ou de
    // lire le contexte mémoire associé.
    const requestedProjectId = parsed.data.projectId ?? null;
    if (requestedProjectId) {
      const projectAccess = await getProjectAccess({
        projectId: requestedProjectId,
        userEmail: user.email,
        userId,
      });
      if (!projectAccess) {
        return errorResponse("access_denied", {
          message: "Projet introuvable ou accès refusé.",
          status: 403,
        });
      }
    }

    const db = getDb();
    let chatId = parsed.data.chatId ?? generateUUID();
    if (parsed.data.chatId) {
      const [existing] = await db
        .select({ id: chat.id, mode: chat.mode, userId: chat.userId })
        .from(chat)
        .where(eq(chat.id, parsed.data.chatId))
        .limit(1);
      if (existing) {
        if (existing.userId !== userId) {
          return errorResponse("access_denied", { status: 403 });
        }
        if (existing.mode !== "plan") {
          return errorResponse("invalid_request", {
            message:
              "Le mode d'une conversation est fixe : impossible de basculer ce fil en mode Plan.",
            status: 409,
          });
        }
        chatId = existing.id;
      }
    } else {
      await saveChat({
        id: chatId,
        mode: "plan",
        projectId: requestedProjectId,
        title: parsed.data.prompt.slice(0, 72),
        userId,
        visibility: "private",
      });
    }

    const userMsgId = generateUUID();
    await saveMessages({
      messages: [
        {
          attachments: [],
          chatId,
          createdAt: new Date(),
          id: userMsgId,
          parts: [{ text: parsed.data.prompt, type: "text" }],
          role: "user",
        },
      ],
    });

    // Résolution des capacités mAI Tools strictement lecture seule côté serveur
    // + mémoire partagée et instructions personnalisées du compte.
    const [
      authorizedReadTools,
      declarativePlanTools,
      userPrefs,
      memoryContext,
    ] = await Promise.all([
      resolveAuthorizedAppTools({
        mode: "plan",
        modelSupportsTools: true,
        runtime: "cloud",
        userId,
      }).catch(() => []),
      buildDeclarativeAppAiTools({
        chatId,
        mode: "plan",
        userId,
      }).catch(() => ({ toolIds: [] as string[], tools: {} })),
      getUserPreferences(userId).catch(() => null),
      buildMemoryContext({
        effectiveAgentId: null,
        effectiveProjectId: parsed.data.projectId ?? null,
        isGhostMode: false,
        tier,
        userId,
      }),
    ]);

    const memoryBlock = joinMemoryBlocks(memoryContext);
    const accountInstructions =
      userPrefs?.enabled && userPrefs.customInstructions?.trim()
        ? userPrefs.customInstructions.trim()
        : null;
    const combinedUserInstructions = [
      accountInstructions,
      memoryBlock ? `MÉMOIRE PARTAGÉE\n${memoryBlock}` : null,
    ]
      .filter(Boolean)
      .join("\n\n");

    const readCapabilitiesNote =
      authorizedReadTools.length > 0
        ? `Applications mAI Tools disponibles en lecture seule : ${authorizedReadTools
            .map((t) => `${t.appName} (${t.declaration.label})`)
            .join(", ")}.`
        : null;

    const model = getLanguageModel(effectiveModelId, {
      fournisseur: requestedCatalogModel.fournisseur,
      sessionToken,
      userId,
    });

    const result = streamText({
      model,
      onFinish: async ({ text, usage }) => {
        const assistantId = generateUUID();
        const planText = text.trim();
        await saveMessages({
          messages: [
            {
              attachments: [],
              chatId,
              createdAt: new Date(),
              id: assistantId,
              parts: [{ text: planText, type: "text" }],
              role: "assistant",
            },
          ],
        }).catch(() => {});

        await db
          .update(chat)
          .set({
            lastMessageAt: new Date(),
            planMeta: {
              summary: planText.slice(0, 400),
              title: parsed.data.prompt.slice(0, 100),
            },
          })
          .where(eq(chat.id, chatId))
          .catch(() => {});

        const billable = resolveBillableTotal({
          inputTokens: usage.inputTokens ?? 0,
          outputTokens: usage.outputTokens ?? 0,
          reasoningTokens: usage.outputTokenDetails?.reasoningTokens ?? 0,
          totalTokens: usage.totalTokens ?? 0,
        });
        if (billable > 0) {
          await recordTokenUsage({
            chatId,
            chatMode: "plan",
            inputTokens: usage.inputTokens ?? 0,
            model: effectiveModelId,
            outputTokens: usage.outputTokens ?? 0,
            reservedTokens: quotaReservation?.reservedTokens,
            totalTokens: billable,
            userId,
          }).catch(() => {});
          quotaReservation?.markCommitted();
        } else {
          await quotaReservation?.release();
        }
      },
      prompt: parsed.data.prompt,
      ...(declarativePlanTools.toolIds.length > 0
        ? {
            stopWhen: stepCountIs(4),
            tools: declarativePlanTools.tools,
          }
        : {}),
      system: buildPlanSystemPrompt({
        extraInstructions: readCapabilitiesNote,
        userInstructions: combinedUserInstructions || null,
      }),
    });

    quotaHandedOff = true;
    const response = result.toTextStreamResponse();
    response.headers.set("X-Mai-Plan-Chat-Id", chatId);
    return response;
  } catch (error) {
    if (!quotaHandedOff) {
      await quotaReservation?.release();
    }
    logError("POST /api/plan", error);
    return errorResponse("internal_error", {
      message: "Impossible d'exécuter le mode Plan pour le moment.",
    });
  } finally {
    if (!quotaHandedOff) {
      await quotaReservation?.release();
    }
  }
}
