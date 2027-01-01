import { NextResponse } from "next/server";
import { resolveTranscriptionModelForTier } from "@/lib/ai/catalog/media-models-pure";
import { getInternalModelId } from "@/lib/ai/internal-models";
import { readBoundedMultipart } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { transcribeAudioWithOpenRouter } from "@/lib/audio/transcription";
import {
  MAX_TRANSCRIPTION_BYTES,
  validateAudioForTranscription,
} from "@/lib/audio/transcription-pure";
import {
  planGuardResponse,
  requireAuthenticatedTier,
} from "@/lib/auth/plan-guard";
import {
  releaseDailyTranscriptionQuota,
  releaseWeeklySpeechQuota,
  reserveDailyTranscriptionQuota,
  reserveWeeklySpeechQuota,
} from "@/lib/db/queries/generations";
import {
  estimateTranscriptionSpeechTokens,
  getTierSpeechWeeklyLimit,
  getTierTranscriptionDailyMinutes,
} from "@/lib/plans/tier-limits";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * Route de transcription audio serveur (STT).
 *
 * - Valide le format MIME, la taille, les octets magiques et la durée AVANT
 *   tout appel fournisseur.
 * - Exclut le mode fantôme (pattern `lib/chat/tool-policy.ts`).
 * - Réserve le quota audio avant l'appel et le libère en cas d'échec amont.
 * - Ne crée aucune copie durable du fichier uploadé.
 */
export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const guard = await requireAuthenticatedTier();
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }
  const { tier, user } = guard;
  const userId = user.id || user.email;

  const limited = await enforceApiRateLimit({
    action: "audio_generation",
    request,
    userId,
  });
  if (limited) {
    return limited;
  }

  // Marge de 512 Ko pour les frontières multipart.
  const multipart = await readBoundedMultipart(
    request,
    MAX_TRANSCRIPTION_BYTES + 512 * 1024
  );
  if (!multipart.ok) {
    return errorResponse("invalid_request", {
      message:
        multipart.reason === "too_large"
          ? "Le fichier audio dépasse la limite autorisée (25 Mo)."
          : "Impossible de lire le formulaire audio.",
      status: multipart.reason === "too_large" ? 413 : 400,
    });
  }

  const formData = multipart.formData;
  if (String(formData.get("isGhostMode") ?? "") === "true") {
    return errorResponse("access_denied", {
      message: "La transcription audio est désactivée en mode fantôme.",
      status: 403,
    });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return errorResponse("invalid_request", {
      message: "Fichier audio manquant (champ `file`).",
      status: 400,
    });
  }

  const requestedModel = String(formData.get("model") ?? "").trim() || null;
  const resolvedModel = resolveTranscriptionModelForTier(requestedModel, tier);
  if (!resolvedModel) {
    return errorResponse("access_denied", {
      message:
        "Ce modèle de transcription n'est pas accessible avec votre forfait.",
      status: 403,
    });
  }

  const rawLang = String(formData.get("language") ?? "").trim() || null;
  const rawDuration = Number(formData.get("durationSeconds") ?? "");
  const declaredDuration = Number.isFinite(rawDuration) ? rawDuration : null;
  const bytes = new Uint8Array(await file.arrayBuffer());

  const maxMinutes = getTierTranscriptionDailyMinutes(tier);
  const validation = validateAudioForTranscription({
    bytes,
    declaredDurationSeconds: declaredDuration,
    maxDurationSeconds: maxMinutes * 60,
    mimeType: file.type,
  });

  if (!validation.ok) {
    return errorResponse("invalid_request", {
      message: validation.message,
      status: validation.status,
    });
  }

  // Comptabilisation AVANT tout appel fournisseur : cumul journalier en
  // secondes (BUG-08, jour UTC) + quota audio hebdomadaire.
  const userKeys = [user.id, user.email, user.username];
  const dailyReservation = await reserveDailyTranscriptionQuota({
    dailyLimitMinutes: maxMinutes,
    seconds: validation.durationSeconds,
    userId,
    userKeys,
  });
  if (!dailyReservation.ok) {
    return errorResponse("quota_exceeded", {
      details: {
        limitSeconds: dailyReservation.limitSeconds,
        usedSeconds: dailyReservation.usedSeconds,
      },
      message: `Votre quota journalier de transcription (${maxMinutes} min/jour) est épuisé. Réinitialisation à minuit UTC.`,
      status: 429,
    });
  }

  const estimatedTokens = estimateTranscriptionSpeechTokens(
    validation.durationSeconds
  );
  const speechLimit = getTierSpeechWeeklyLimit(tier);
  const reservation = await reserveWeeklySpeechQuota({
    tokens: estimatedTokens,
    userId,
    userKeys,
    weeklyLimit: speechLimit,
  });

  if (!reservation.ok) {
    await releaseDailyTranscriptionQuota({
      seconds: validation.durationSeconds,
      usageDate: dailyReservation.usageDate,
      userId,
      userKeys,
    }).catch((err) => {
      console.error("Erreur libération quota transcription journalier:", err);
    });
    return errorResponse("quota_exceeded", {
      message:
        "Votre quota audio hebdomadaire est épuisé pour la transcription.",
      status: 429,
    });
  }

  const configuredVoiceStt = requestedModel
    ? null
    : await getInternalModelId("voice_stt").catch(() => null);
  const sttModelId = configuredVoiceStt || resolvedModel.id;

  const result = await transcribeAudioWithOpenRouter({
    bytes,
    estimatedDurationSeconds: validation.durationSeconds,
    format: validation.format,
    language: rawLang,
    modelId: sttModelId,
    userId,
  });

  if (!result.ok) {
    await Promise.all([
      releaseWeeklySpeechQuota({
        tokens: estimatedTokens,
        userId,
        userKeys,
        weekStart: reservation.weekStart,
      }).catch((err) => {
        console.error("Erreur libération quota audio hebdo:", err);
      }),
      releaseDailyTranscriptionQuota({
        seconds: validation.durationSeconds,
        usageDate: dailyReservation.usageDate,
        userId,
        userKeys,
      }).catch((err) => {
        console.error("Erreur libération quota transcription journalier:", err);
      }),
    ]);
    return errorResponse(
      result.status === 503 ? "service_unavailable" : "upstream_error",
      {
        message: result.message,
        status: result.status,
      }
    );
  }

  return NextResponse.json(
    {
      ...result.result,
      model: sttModelId,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
