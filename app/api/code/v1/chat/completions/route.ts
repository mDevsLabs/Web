import {
  INSTABOX_FOURNISSEUR,
  isInstaboxFamilyModelId,
} from "@/lib/ai/instabox-access";
import {
  getInstaboxApiKey,
  getInstaboxBaseUrl,
  hasInstaboxApiKey,
} from "@/lib/ai/instabox-client";
import { injectMaiIdentityPrompt } from "@/lib/ai/mai-identity";
import type { ChatModel } from "@/lib/ai/models";
import { fetchModelsForUser, fetchUserModels } from "@/lib/ai/models.server";
import { isHiddenBackingModelId } from "@/lib/ai/openrouter-models";
import { PROMO_FOURNISSEUR } from "@/lib/ai/promo-models-shared";
import {
  extractAffordableMaxTokens,
  fetchWithModelCallTimeout,
  isNetlifyGuardrailBlockError,
  MAI_BACKING_MODELS,
  prepareOpenRouterRequestBody,
  resolveOpenRouterApiKey,
  resolveOpenRouterBaseUrl,
  resolveOpenRouterModelId,
} from "@/lib/ai/providers";
import { isModelAllowedForTier } from "@/lib/ai/registry/tiers";
import { ensureUsageIncluded } from "@/lib/ai/usage-accounting";
import { readBoundedBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import {
  enforceChatRateLimit,
  reserveWeeklyTokenQuota,
  resolveEffectiveUserTier,
} from "@/lib/chat/auth";
import { requireCodeBearerUser } from "@/lib/code/auth-bearer";
import {
  estimateTextTokens,
  forwardOpenAiCompatibleResponse,
} from "@/lib/code/chat-proxy";
import { ChatbotError } from "@/lib/errors";
import { RateLimitUnavailableError } from "@/lib/ratelimit";

const MAX_CODE_CHAT_BODY_BYTES = 8 * 1024 * 1024;

function findModelInCatalog(
  catalog: readonly ChatModel[],
  requested: string
): ChatModel | undefined {
  const clean = requested.trim().toLowerCase();
  return catalog.find((candidate) => {
    const id = candidate.id.toLowerCase();
    return id === clean || id === `mdevslabs/${clean}`;
  });
}

function openAiStyleError(
  message: string,
  code: string,
  type: string,
  status: number,
  param?: string
): Response {
  return Response.json(
    {
      error: {
        code,
        message,
        ...(param ? { param } : {}),
        type,
      },
    },
    { status }
  );
}

export async function POST(request: Request) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    await enforceChatRateLimit(request, auth.userId, "code");
  } catch (rateError) {
    if (rateError instanceof RateLimitUnavailableError) {
      return errorResponse("service_unavailable", {
        message: rateError.message,
      });
    }
    if (rateError instanceof ChatbotError) {
      return rateError.toResponse();
    }
    return errorResponse("rate_limited");
  }

  const bodyResult = await readBoundedBody(request, MAX_CODE_CHAT_BODY_BYTES);
  if (!bodyResult.ok) {
    return openAiStyleError(
      bodyResult.reason === "too_large"
        ? "Le corps de la requête dépasse la limite autorisée (8 Mo)."
        : "Impossible de lire le corps de la requête.",
      bodyResult.reason === "too_large"
        ? "payload_too_large"
        : "invalid_request_body",
      "invalid_request_error",
      bodyResult.reason === "too_large" ? 413 : 400
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(bodyResult.text) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return openAiStyleError(
        "Le corps JSON doit être un objet.",
        "invalid_request_body",
        "invalid_request_error",
        400
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return openAiStyleError(
      "Le corps de la requête doit être un JSON valide.",
      "invalid_request_body",
      "invalid_request_error",
      400
    );
  }

  const rawModel = typeof body.model === "string" ? body.model.trim() : "";
  if (!rawModel) {
    return openAiStyleError(
      "Le paramètre « model » est obligatoire.",
      "missing_model",
      "invalid_request_error",
      400,
      "model"
    );
  }
  const requestedModel = rawModel.startsWith("mai/")
    ? rawModel.slice(4).trim()
    : rawModel;

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return openAiStyleError(
      "Le paramètre « messages » doit contenir au moins un message.",
      "invalid_messages",
      "invalid_request_error",
      400,
      "messages"
    );
  }

  if (isHiddenBackingModelId(requestedModel)) {
    return openAiStyleError(
      `Le modèle « ${requestedModel} » est introuvable dans le catalogue mAI.`,
      "model_not_found",
      "invalid_request_error",
      400,
      "model"
    );
  }

  // Vérification du catalogue & du forfait en amont (fail-closed).
  // Les modèles promotionnels Chat/Agent/Plan ne sont pas exposés sur mAI Code.
  const [rawFullCatalog, rawUserModels] = await Promise.all([
    fetchUserModels({ tier: "max" }),
    fetchModelsForUser({ apiKey: null, userId: auth.userId }),
  ]);
  const fullCatalog = rawFullCatalog.filter(
    (model) => model.fournisseur !== PROMO_FOURNISSEUR && !model.promo
  );
  const userModels = rawUserModels.filter(
    (model) => model.fournisseur !== PROMO_FOURNISSEUR && !model.promo
  );

  const fullMatch = findModelInCatalog(fullCatalog, requestedModel);
  const userMatch = findModelInCatalog(userModels, requestedModel);

  if (!fullMatch && !userMatch) {
    return openAiStyleError(
      `Le modèle « ${requestedModel} » est introuvable dans le catalogue mAI.`,
      "model_not_found",
      "invalid_request_error",
      400,
      "model"
    );
  }

  const effectiveCatalogEntry = userMatch ?? fullMatch!;
  const effectiveModelId = effectiveCatalogEntry.id;

  const tierResult = await resolveEffectiveUserTier(auth.user);
  if (!tierResult.ok) {
    return tierResult.response;
  }
  const effectiveTier = tierResult.tier;

  const allowedByTier =
    Boolean(userMatch) &&
    isModelAllowedForTier(effectiveModelId, effectiveTier, {
      fournisseur: effectiveCatalogEntry.fournisseur,
      isFree: effectiveCatalogEntry.isFree,
    });

  if (!allowedByTier) {
    return openAiStyleError(
      `Le modèle « ${effectiveModelId} » nécessite un forfait payant mAI (Plus, Pro ou Max). Choisissez un modèle gratuit (mAI-3-Omni, mAI-3-Omni-OSS, mAI-2, mAI-2-Mini, mAI-2.5-Omni) ou passez à un forfait supérieur.`,
      "model_access_denied",
      "permission_error",
      403,
      "model"
    );
  }

  // Réservation atomique fail-closed du quota hebdomadaire sur Neon (`weekly_usage`, C-19).
  const estimatedReserve = Math.min(
    4096,
    Math.max(1, estimateTextTokens(JSON.stringify(body.messages ?? body)))
  );
  const quotaReservation = await reserveWeeklyTokenQuota({
    reserveTokens: estimatedReserve,
    resetAt: auth.user.resetAt,
    tier: effectiveTier,
    tokensUsedHint: auth.user.tokensUsed,
    userId: auth.userId,
  });
  if (quotaReservation.response) {
    return quotaReservation.response;
  }

  // Nettoyage strict de toute clé ou en-tête injecté par le client.
  const {
    api_key: _dropApiKey,
    authorization: _dropAuthLower,
    Authorization: _dropAuthUpper,
    ...safeBody
  } = body;

  const isOpenRouterAlias = Boolean(
    MAI_BACKING_MODELS[effectiveModelId.toLowerCase().trim()]
  );
  const isInstaboxOnly =
    !isOpenRouterAlias &&
    (effectiveCatalogEntry.fournisseur === INSTABOX_FOURNISSEUR ||
      isInstaboxFamilyModelId(effectiveModelId));

  try {
    if (isInstaboxOnly) {
      if (!hasInstaboxApiKey()) {
        await quotaReservation.release();
        return errorResponse("service_unavailable", {
          message: "Ce modèle souverain local est temporairement indisponible.",
        });
      }
      const instaboxBody = ensureUsageIncluded(
        injectMaiIdentityPrompt(
          {
            ...safeBody,
            model: effectiveModelId,
          },
          effectiveModelId,
          "openai"
        )
      );
      const upstream = await fetchWithModelCallTimeout(
        `${getInstaboxBaseUrl()}/chat/completions`,
        {
          body: JSON.stringify(instaboxBody),
          headers: {
            Authorization: `Bearer ${getInstaboxApiKey()}`,
            "Content-Type": "application/json",
          },
          method: "POST",
          signal: request.signal,
        }
      );
      return await forwardOpenAiCompatibleResponse({
        model: effectiveModelId,
        onReleaseReservation: quotaReservation.release,
        requestBody: instaboxBody,
        reservedTokens: quotaReservation.reservedTokens,
        upstream,
        userEmail: auth.user.email,
        userId: auth.userId,
      });
    }

    const openRouterBaseUrl = resolveOpenRouterBaseUrl();

    let openRouterKey: string;
    try {
      openRouterKey = resolveOpenRouterApiKey({
        baseUrl: openRouterBaseUrl,
      });
    } catch (keyError) {
      await quotaReservation.release();
      return errorResponse("service_unavailable", {
        message:
          keyError instanceof Error
            ? keyError.message
            : "Fournisseur IA mAI non configuré.",
      });
    }

    const targetModelId = resolveOpenRouterModelId(effectiveModelId);
    const preparedBody = ensureUsageIncluded(
      prepareOpenRouterRequestBody(
        { ...safeBody, model: targetModelId },
        effectiveModelId,
        targetModelId
      )
    );

    const requestHeaders = {
      Authorization: `Bearer ${openRouterKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://mai-officiel.vercel.app",
      "X-Title": "mAI Code",
    };

    let upstream = await fetchWithModelCallTimeout(
      `${openRouterBaseUrl}/chat/completions`,
      {
        body: JSON.stringify(preparedBody),
        headers: requestHeaders,
        method: "POST",
        signal: request.signal,
      }
    );

    let activeRequestBody = preparedBody;

    if (
      upstream.status === 400 &&
      ("reasoning" in activeRequestBody ||
        "temperature" in activeRequestBody ||
        "top_p" in activeRequestBody)
    ) {
      await upstream.body?.cancel().catch(() => {});
      const stripped = { ...activeRequestBody };
      delete stripped.reasoning;
      delete stripped.temperature;
      delete stripped.top_p;
      activeRequestBody = stripped;
      upstream = await fetchWithModelCallTimeout(
        `${openRouterBaseUrl}/chat/completions`,
        {
          body: JSON.stringify(activeRequestBody),
          headers: requestHeaders,
          method: "POST",
          signal: request.signal,
        }
      );
    }

    // Repli automatique transparent sur HTTP 402 dû à un `max_tokens` trop élevé :
    // ajuste dynamiquement `max_tokens` à 90 % du budget disponible et réessaie une fois.
    if (upstream.status === 402) {
      const errPreview = await upstream
        .clone()
        .text()
        .catch(() => "");
      const currentLimit =
        typeof activeRequestBody.max_tokens === "number"
          ? activeRequestBody.max_tokens
          : typeof activeRequestBody.max_completion_tokens === "number"
            ? activeRequestBody.max_completion_tokens
            : undefined;
      const retryMaxTokens = extractAffordableMaxTokens(
        errPreview,
        currentLimit
      );
      if (retryMaxTokens !== null) {
        await upstream.body?.cancel().catch(() => {});
        const reduced: Record<string, unknown> = {
          ...activeRequestBody,
          max_tokens: retryMaxTokens,
        };
        if ("max_completion_tokens" in reduced) {
          reduced.max_completion_tokens = retryMaxTokens;
        }
        activeRequestBody = reduced;
        upstream = await fetchWithModelCallTimeout(
          `${openRouterBaseUrl}/chat/completions`,
          {
            body: JSON.stringify(activeRequestBody),
            headers: requestHeaders,
            method: "POST",
            signal: request.signal,
          }
        );
      }
    }

    if (upstream.status === 404) {
      const errPreview = await upstream
        .clone()
        .text()
        .catch(() => "");
      if (
        isNetlifyGuardrailBlockError(
          upstream.status,
          errPreview,
          openRouterBaseUrl
        )
      ) {
        await upstream.body?.cancel().catch(() => {});
        await quotaReservation.release();
        return openAiStyleError(
          "Le proxy AI Gateway de l'hébergeur a bloqué ce modèle gratuit par ses propres restrictions ZDR. Vérifiez que votre clé OPENROUTER_API_KEY (ou MAI_OPENROUTER_API_KEY) est bien exposée sur ce contexte de déploiement (Preview / Branch deploy).",
          "netlify_ai_gateway_guardrail",
          "configuration_error",
          503
        );
      }
    }

    return await forwardOpenAiCompatibleResponse({
      model: effectiveModelId,
      onReleaseReservation: quotaReservation.release,
      requestBody: activeRequestBody,
      reservedTokens: quotaReservation.reservedTokens,
      upstream,
      userEmail: auth.user.email,
      userId: auth.userId,
    });
  } catch (error) {
    await quotaReservation.release();
    logError("POST /api/code/v1/chat/completions", error);
    return errorResponse("upstream_error", {
      message:
        "Erreur lors de la communication avec le moteur d'inférence mAI.",
    });
  }
}
