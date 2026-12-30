import { NextResponse } from "next/server";
import { z } from "zod";
import { readReasoningTokens, resolveBillableTotal } from "@/lib/agent/usage";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { fetchUserModels } from "@/lib/ai/models.server";
import { resolveTierCompatibleModelId } from "@/lib/ai/providers";
import { isModelAllowedForTier } from "@/lib/ai/registry/tiers";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { getMaiSessionToken } from "@/lib/auth/session";
import {
  enforceChatRateLimit,
  reserveWeeklyTokenQuota,
  resolveEffectiveUserTier,
} from "@/lib/chat/auth";
import { recordTokenUsage } from "@/lib/db/queries/chats";
import { getUserPreferences } from "@/lib/db/queries/users";
import { ChatbotError } from "@/lib/errors";
import { runMusicAssistant } from "@/lib/music/assistant";
import type { MusicAssistantResponsePayload } from "@/lib/music/types";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import { generateUUID } from "@/lib/utils";

export const maxDuration = 60;

const assistantBodySchema = z.object({
  activePlaylistId: z.string().uuid().optional(),
  currentTrackId: z.string().uuid().optional(),
  mentionedPlaylistIds: z.array(z.string().uuid()).max(10).optional(),
  mentionedTrackIds: z.array(z.string().uuid()).max(20).optional(),
  messages: z
    .array(
      z.object({
        content: z.string().trim().min(1).max(2000),
        role: z.enum(["user", "assistant"]),
      })
    )
    .min(1, "Veuillez saisir une demande.")
    .max(24),
  modelId: z.string().trim().min(1).max(160).optional(),
});

/**
 * Route de mAI intégré dans la sous-application Music.
 * Contrôle la provenance, la session, le forfait (accès au modèle demandé),
 * le quota hebdomadaire de jetons et la limitation de débit avant d'exécuter
 * les outils de curation et de contrôle lecteur.
 */
export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }

  let quotaReservation: Awaited<
    ReturnType<typeof reserveWeeklyTokenQuota>
  > | null = null;
  let usageRecorded = false;

  try {
    const tierResult = await resolveEffectiveUserTier(auth.user);
    if (!tierResult.ok) {
      return tierResult.response;
    }

    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }

    const parsed = assistantBodySchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }

    const lastMessage = parsed.data.messages.at(-1);
    if (lastMessage?.role !== "user") {
      return errorResponse("invalid_request", {
        message: "Le dernier message doit provenir de l'utilisateur.",
      });
    }

    await enforceChatRateLimit(request, auth.userId);

    const [userModels, prefs] = await Promise.all([
      fetchUserModels({ tier: tierResult.tier }).catch(() => []),
      getUserPreferences(auth.userId).catch(() => null),
    ]);

    const preferredFallback = resolveTierCompatibleModelId(
      prefs?.defaultChatModel?.trim() || DEFAULT_CHAT_MODEL,
      tierResult.tier
    );
    const requestedModel = parsed.data.modelId ?? preferredFallback;

    let effectiveModelId = requestedModel;
    if (userModels.length > 0) {
      const matched = userModels.find(
        (candidate) =>
          candidate.id === requestedModel ||
          candidate.id.toLowerCase() === requestedModel.toLowerCase()
      );
      if (
        !matched ||
        !isModelAllowedForTier(matched.id, tierResult.tier, {
          fournisseur: matched.fournisseur,
          isFree: matched.isFree,
        })
      ) {
        if (parsed.data.modelId) {
          return errorResponse("model_access_denied", {
            message:
              "Ce modèle n'est pas accessible avec votre forfait actuel.",
            status: 403,
          });
        }
        const safeFallback = userModels.find((candidate) =>
          isModelAllowedForTier(candidate.id, tierResult.tier, {
            fournisseur: candidate.fournisseur,
            isFree: candidate.isFree,
          })
        );
        if (!safeFallback) {
          return errorResponse("model_access_denied", {
            message:
              "Aucun modèle compatible n'est disponible pour votre forfait.",
            status: 403,
          });
        }
        effectiveModelId = safeFallback.id;
      } else {
        effectiveModelId = matched.id;
      }
    } else if (!isModelAllowedForTier(effectiveModelId, tierResult.tier)) {
      if (parsed.data.modelId) {
        return errorResponse("model_access_denied", {
          message: "Ce modèle n'est pas accessible avec votre forfait actuel.",
          status: 403,
        });
      }
      effectiveModelId = resolveTierCompatibleModelId(
        DEFAULT_CHAT_MODEL,
        tierResult.tier
      );
    }

    quotaReservation = await reserveWeeklyTokenQuota({
      reserveTokens: 1024,
      resetAt: auth.user.resetAt,
      tier: tierResult.tier,
      tokensUsedHint: auth.user.tokensUsed,
      userId: auth.userId,
    });
    if (quotaReservation.response) {
      return quotaReservation.response;
    }

    const sessionToken = await getMaiSessionToken();
    const outcome = await runMusicAssistant({
      abortSignal: request.signal,
      activePlaylistId: parsed.data.activePlaylistId,
      catalogue: userModels,
      currentTrackId: parsed.data.currentTrackId,
      mentionedPlaylistIds: parsed.data.mentionedPlaylistIds,
      mentionedTrackIds: parsed.data.mentionedTrackIds,
      messages: parsed.data.messages,
      modelId: effectiveModelId,
      reasoningLevel: prefs?.reasoningLevel,
      sessionToken,
      userId: auth.userId,
    });

    const inputTokens =
      outcome.usage.inputTokens ?? outcome.usage.promptTokens ?? 0;
    const outputTokens =
      outcome.usage.outputTokens ?? outcome.usage.completionTokens ?? 0;
    const reasoningTokens = readReasoningTokens(outcome.usage);
    const totalTokens = resolveBillableTotal({
      inputTokens,
      outputTokens,
      reasoningTokens,
      totalTokens: outcome.usage.totalTokens ?? 0,
    });

    if (totalTokens > 0) {
      await recordTokenUsage({
        chatId: null,
        chatMode: "chat",
        chatProjectId: null,
        idempotencyKey: generateUUID(),
        inputTokens,
        model: outcome.modelId,
        outputTokens,
        reasoningTokens,
        reservedTokens: quotaReservation.reservedTokens,
        totalTokens,
        userEmail: auth.user.email,
        userId: auth.userId,
      });
      quotaReservation.markCommitted();
      usageRecorded = true;
    } else {
      await quotaReservation.release();
      usageRecorded = true;
    }

    const payload: MusicAssistantResponsePayload = {
      actions: outcome.actions,
      autoPlayQueue: outcome.autoPlayQueue,
      deletedPlaylistIds: outcome.deletedPlaylistIds,
      favoriteChanges: outcome.favoriteChanges,
      modelId: outcome.modelId,
      ok: true,
      playerCommands: outcome.playerCommands,
      playlists: outcome.playlists,
      ...(outcome.preferencesUpdated ? { preferencesUpdated: true } : {}),
      ...(outcome.reasoning ? { reasoning: outcome.reasoning } : {}),
      reply: outcome.reply,
      tracks: outcome.tracks,
    };

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (!usageRecorded && quotaReservation) {
      await quotaReservation.release().catch(() => undefined);
    }
    if (error instanceof ChatbotError) {
      return error.toResponse();
    }
    logError("POST /api/music/assistant", error);
    return errorResponse("internal_error", {
      message:
        "mAI est momentanément indisponible dans Music. Réessayez dans un instant.",
    });
  }
}
