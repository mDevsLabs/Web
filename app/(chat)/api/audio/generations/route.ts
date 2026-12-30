import { type NextRequest, NextResponse } from "next/server";
import { invalidateSettingsCache } from "@/lib/account/settings-cache";
import { resolveSpeechModelForRequest } from "@/lib/ai/catalog/media-models";
import { getInternalModelId } from "@/lib/ai/internal-models";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import {
  ALLOWED_AUDIO_FORMATS,
  parseRequestedAudioFormat,
} from "@/lib/audio/format";
import {
  OPENROUTER_SPEECH_ERROR_MESSAGE,
  OPENROUTER_SPEECH_FALLBACK_MODELS,
  synthesizeSpeechWithFallback,
} from "@/lib/audio/openrouter-speech-fallback";
import { requireUser } from "@/lib/auth/require-user";
import { getMaiSessionToken } from "@/lib/auth/session";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import {
  estimateSpeechTokens,
  recordSpeechGeneration,
  releaseWeeklySpeechQuota,
  reserveWeeklySpeechQuota,
} from "@/lib/db/queries/generations";
import { createDevNoAiAudioDataUrl } from "@/lib/dev/mock-ai";
import { isDevNoAiEnabled } from "@/lib/dev/preview";
import { getTierSpeechWeeklyLimit } from "@/lib/plans/tier-limits";

// Un corps de synthèse vocale se mesure en kilo-octets, pas en méga-octets :
// lire au-delà de ce plafond coûte de la mémoire pour un envoi qui sera refusé.
const SPEECH_BODY_MAX_BYTES = BODY_LIMITS.SIMPLE_ACTION;

// Plages des fournisseurs : le chemin HTTP ne bornait ni la taille du texte ni
// la vitesse, qui partaient tels quels vers l'amont.
const SPEECH_INPUT_MAX_LENGTH = 5000;
const SPEECH_SPEED_MIN = 0.25;
const SPEECH_SPEED_MAX = 4;
const SPEECH_FIELD_MAX_LENGTH = 120;

function readShortString(value: unknown, fallback: string): string {
  if (typeof value !== "string") {
    return fallback;
  }
  const trimmed = value.trim();
  return trimmed && trimmed.length <= SPEECH_FIELD_MAX_LENGTH
    ? trimmed
    : fallback;
}

export async function POST(req: NextRequest) {
  try {
    // Session vérifiée obligatoire : la simple présence d'un cookie suffisait
    // auparavant à déclencher un appel payé avec la clé de la plateforme.
    const token = await getMaiSessionToken();
    const auth = await requireUser(token ?? undefined);
    if (!auth) {
      return errorResponse("auth_required", {
        message: "Non authentifié. Veuillez vous connecter.",
      });
    }
    const { user, userId } = auth;

    const limited = await enforceApiRateLimit({
      action: "audio_generation",
      request: req,
      userId,
    });
    if (limited) {
      return limited;
    }

    // Corps borné en flux (chunked compris) avant toute lecture de quota :
    // la taille du texte est la seule donnée que l'appelant contrôle.
    const bodyResult = await readBoundedJsonBody(req, SPEECH_BODY_MAX_BYTES, {
      fallbackOnInvalidJson: null,
    });
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsed = bodyResult.data;
    if (!parsed || typeof parsed !== "object") {
      return errorResponse("invalid_request", {
        message: "Corps de requête invalide.",
      });
    }
    const body = parsed as Record<string, unknown>;
    const rawInput = body.input || body.prompt || body.text || "";

    if (typeof rawInput !== "string" || !rawInput.trim()) {
      return errorResponse("invalid_request", {
        message: "Le texte à synthétiser est obligatoire.",
      });
    }
    const input = rawInput.trim();

    if (input.length > SPEECH_INPUT_MAX_LENGTH) {
      return errorResponse("invalid_request", {
        details: { limit: SPEECH_INPUT_MAX_LENGTH },
        message: `Le texte à synthétiser dépasse ${SPEECH_INPUT_MAX_LENGTH} caractères.`,
      });
    }

    const requestedModel = readShortString(body.model, "");
    const requestedVoice = readShortString(body.voice, "");
    const requestedFormat = parseRequestedAudioFormat(body.response_format);
    if (!requestedFormat) {
      return errorResponse("invalid_request", {
        details: { allowed: ALLOWED_AUDIO_FORMATS },
        message: `Format audio non pris en charge. Formats autorisés : ${ALLOWED_AUDIO_FORMATS.join(", ")}.`,
      });
    }

    if (isDevNoAiEnabled()) {
      const audioUrl = createDevNoAiAudioDataUrl();
      return NextResponse.json({
        audio_url: audioUrl,
        character_count: input.length,
        created: Math.floor(Date.now() / 1000),
        format: "wav",
        id: `audio_dev_${Date.now()}`,
        mime_type: "audio/wav",
        model: requestedModel || "dev-no-ai",
        success: true,
        text: input,
        tokens_used: 0,
        voice: requestedVoice || "alloy",
      });
    }

    // `Number("abc")` vaut NaN et traversait le calcul de quota. On borne
    // explicitement, et une valeur illisible retombe sur le défaut.
    const rawSpeed = Number(body.speed);
    const speed = Number.isFinite(rawSpeed)
      ? Math.min(Math.max(rawSpeed, SPEECH_SPEED_MIN), SPEECH_SPEED_MAX)
      : 1.0;

    const openRouterApiKey = process.env.OPENROUTER_API_KEY;
    if (!openRouterApiKey) {
      return errorResponse("service_unavailable", {
        message: "La synthèse vocale n'est pas configurée.",
      });
    }

    const tierResult = await resolveEffectiveUserTier(user);
    if (!tierResult.ok) {
      return tierResult.response;
    }
    const tier = tierResult.tier;
    const resolved = await resolveSpeechModelForRequest({
      allowLegacyFallback: true,
      requestedFormat,
      requestedModel,
      requestedSpeed: speed,
      requestedVoice,
      tier,
    }).catch(() => null);

    // En cas d'indisponibilité catalogue ou d'absence de modèle explicite, on
    // lit la configuration interne `voice_tts` (repli silencieux sur la chaîne
    // officielle des 3 modèles gratuits OpenRouter).
    const configuredVoiceTts = requestedModel
      ? null
      : await getInternalModelId("voice_tts").catch(() => null);
    const model =
      configuredVoiceTts ||
      (resolved?.ok ? resolved.model.id : OPENROUTER_SPEECH_FALLBACK_MODELS[0]);
    const voice = resolved?.ok ? resolved.voice : requestedVoice;
    const responseFormat = resolved?.ok
      ? resolved.responseFormat
      : requestedFormat;
    const basePayload = resolved?.ok
      ? (resolved.payload as Record<string, unknown>)
      : undefined;

    // Réservation atomique et verrouillée du quota Speech hebdomadaire AVANT
    // l'appel externe (BUG-001 & BUG-003) : aucune concurrence ni erreur
    // d'enregistrement post-génération ne peut contourner le quota.
    const weeklyLimit = getTierSpeechWeeklyLimit(tier);
    const tokensUsed = estimateSpeechTokens(input);
    const reservation = await reserveWeeklySpeechQuota({
      tokens: tokensUsed,
      userId,
      userKeys: [user.id, user.email, user.username],
      weeklyLimit,
    });
    if (!reservation.ok) {
      return errorResponse("quota_exceeded", {
        details: { limit: reservation.limit, used: reservation.used },
        message:
          "Votre quota hebdomadaire de synthèse vocale est épuisé. Réinitialisation lundi à minuit UTC.",
      });
    }
    if (token) {
      invalidateSettingsCache(token);
    }

    const releaseReservation = async () => {
      try {
        await releaseWeeklySpeechQuota({
          tokens: tokensUsed,
          userId,
          userKeys: [user.id, user.email, user.username],
          weekStart: reservation.weekStart,
        });
        if (token) {
          invalidateSettingsCache(token);
        }
      } catch (releaseErr) {
        logError("Erreur libération réservation quota Speech", releaseErr);
      }
    };

    let synthesis: Awaited<ReturnType<typeof synthesizeSpeechWithFallback>>;
    try {
      synthesis = await synthesizeSpeechWithFallback({
        apiKey: openRouterApiKey,
        basePayload,
        input,
        onAttemptError: (failedModel, detail) => {
          logError(
            "Erreur amont audio/generations (fallback suivant)",
            new Error(`${failedModel}: ${detail}`)
          );
        },
        requestedModel: model,
        responseFormat,
        speed,
        timeoutMs: 25_000,
        voice,
      });
    } catch (fetchErr) {
      await releaseReservation();
      throw fetchErr;
    }

    if (!synthesis.ok) {
      await releaseReservation();
      return errorResponse("upstream_error", {
        message: OPENROUTER_SPEECH_ERROR_MESSAGE,
        status: synthesis.status,
      });
    }

    const audioUrl = synthesis.audioUrl;
    const resolvedMimeType = synthesis.mimeType;
    const resolvedFormat = synthesis.format;
    const resolvedModel = synthesis.model;

    // Le quota est déjà durablement réservé et confirmé avant la réponse.
    // L'historique reste enregistré sans pouvoir annuler la comptabilisation.
    try {
      await recordSpeechGeneration({
        audioUrl,
        characterCount: input.length,
        inputText: input,
        model: resolvedModel,
        tokensCount: tokensUsed,
        userId,
        voice,
      });
    } catch (historyErr) {
      logError("Erreur enregistrement historique audio", historyErr);
    }

    return NextResponse.json({
      audio_url: audioUrl,
      character_count: input.length,
      created: Math.floor(Date.now() / 1000),
      format: resolvedFormat,
      id: `audio_${Date.now()}`,
      mime_type: resolvedMimeType,
      model: resolvedModel,
      success: true,
      text: input,
      tokens_used: tokensUsed,
      voice,
    });
  } catch (error: unknown) {
    logError("Erreur API audio/generations", error);
    return errorResponse("internal_error", {
      message: OPENROUTER_SPEECH_ERROR_MESSAGE,
    });
  }
}
