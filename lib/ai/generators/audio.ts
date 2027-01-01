import "server-only";

import { invalidateSettingsCache } from "@/lib/account/settings-cache";
import { resolveSpeechModelForRequest } from "@/lib/ai/catalog/media-models";
import { logError } from "@/lib/api/error-response";
import {
  OPENROUTER_SPEECH_ERROR_MESSAGE,
  OPENROUTER_SPEECH_FALLBACK_MODELS,
  synthesizeSpeechWithFallback,
} from "@/lib/audio/openrouter-speech-fallback";
import { getMaiUser } from "@/lib/auth/session";
import { getUserPreferences } from "@/lib/db/queries";
import {
  estimateSpeechTokens,
  recordSpeechGeneration,
  releaseWeeklySpeechQuota,
  reserveWeeklySpeechQuota,
} from "@/lib/db/queries/generations";
import { createDevNoAiAudioDataUrl } from "@/lib/dev/mock-ai";
import { isDevNoAiEnabled } from "@/lib/dev/preview";
import { getTierSpeechWeeklyLimit } from "@/lib/plans/tier-limits";

// Cœur de synthèse vocale, extrait de l'outil du Chat
// (lib/ai/tools/audio-generate.ts) pour être partagé avec Agent sans
// duplication : quota hebdomadaire Speech, préférences utilisateur (modèle,
// voix, vitesse), appel API mAI et gestion des deux formats de réponse.
// La prévisualisation temps réel (data-audioDelta) reste de la responsabilité
// de l'appelant via le callback onAudio.

export type AudioGenerationRequest = {
  model?: string;
  recordHistory?: boolean;
  speed?: number;
  text: string;
  voice?: string;
};

export type AudioGenerationResult = {
  audio_url?: string;
  character_count?: number;
  error?: string;
  id?: string;
  limit?: number;
  model?: string;
  text?: string;
  tokens_used?: number;
  used?: number;
  voice?: string;
};

const SPEECH_SPEED_MIN = 0.25;
const SPEECH_SPEED_MAX = 4;
const SPEECH_GENERIC_ERROR = OPENROUTER_SPEECH_ERROR_MESSAGE;

export async function generateAudioViaMai(params: {
  onAudio?: (audioUrl: string) => void;
  request: AudioGenerationRequest;
  resolveToken: () => string | null;
  userId: string;
}): Promise<AudioGenerationResult> {
  const { text } = params.request;
  try {
    const token = params.resolveToken();
    if (!token) {
      return {
        error:
          "Génération audio non disponible sans session valide. Redirige vers /audio.",
      };
    }
    if (!text.trim()) {
      return { error: "Le texte à synthétiser est obligatoire." };
    }

    if (isDevNoAiEnabled()) {
      const audioUrl = createDevNoAiAudioDataUrl();
      params.onAudio?.(audioUrl);
      return {
        audio_url: audioUrl,
        character_count: text.length,
        model: params.request.model || "dev-no-ai",
        text,
        tokens_used: 0,
        voice: params.request.voice || "alloy",
      };
    }

    const openRouterApiKey = process.env.OPENROUTER_API_KEY;
    if (!openRouterApiKey) {
      return { error: "Synthèse vocale indisponible pour le moment." };
    }

    // Réservation atomique et verrouillée du quota Speech hebdomadaire AVANT
    // l'appel payant (BUG-001 & BUG-003). En cas d'échec de lecture/réservation
    // en base, on refuse (fail-closed).
    const user = await getMaiUser(token).catch(() => null);
    const weeklyLimit = getTierSpeechWeeklyLimit(user?.tier);
    const tokensUsed = estimateSpeechTokens(text);
    let reservation: Awaited<ReturnType<typeof reserveWeeklySpeechQuota>>;
    try {
      reservation = await reserveWeeklySpeechQuota({
        tokens: tokensUsed,
        userId: params.userId,
        userKeys: [user?.id, user?.email, user?.username, params.userId],
        weeklyLimit,
      });
    } catch (quotaError) {
      logError("Réservation du quota Speech impossible", quotaError);
      return {
        error:
          "Quota Speech momentanément invérifiable. Réessayez dans un instant.",
      };
    }
    if (!reservation.ok) {
      return {
        error:
          "Votre quota hebdomadaire de synthèse vocale est épuisé. Réinitialisation lundi à minuit UTC.",
        limit: reservation.limit,
        used: reservation.used,
      };
    }
    invalidateSettingsCache(token);

    const releaseReservation = async () => {
      try {
        await releaseWeeklySpeechQuota({
          tokens: tokensUsed,
          userId: params.userId,
          weekStart: reservation.weekStart,
        });
        invalidateSettingsCache(token);
      } catch (releaseError) {
        logError("Erreur libération réservation quota Speech", releaseError);
      }
    };

    // Préférences utilisateur : lecture directe en base Neon, puis validation
    // contre le catalogue Speech réel et le forfait de l'utilisateur.
    const prefs = await getUserPreferences(params.userId).catch(() => null);
    const requestedModel = params.request.model || prefs?.defaultAudioModel;
    const requestedVoice = params.request.voice || prefs?.defaultAudioVoice;
    const rawSpeed = params.request.speed ?? prefs?.defaultAudioSpeed ?? 1.0;
    const numericSpeed = Number(rawSpeed);
    const safeSpeed = Number.isFinite(numericSpeed)
      ? Math.min(Math.max(numericSpeed, SPEECH_SPEED_MIN), SPEECH_SPEED_MAX)
      : 1.0;

    const resolved = await resolveSpeechModelForRequest({
      allowLegacyFallback: true,
      requestedFormat: "mp3",
      requestedModel,
      requestedSpeed: safeSpeed,
      requestedVoice,
      tier: user?.tier,
    }).catch(() => null);

    const targetModel = resolved?.ok
      ? resolved.model.id
      : OPENROUTER_SPEECH_FALLBACK_MODELS[0];
    const targetVoice = resolved?.ok ? resolved.voice : requestedVoice || "";
    const responseFormat = resolved?.ok ? resolved.responseFormat : "mp3";
    const basePayload = resolved?.ok
      ? (resolved.payload as Record<string, unknown>)
      : undefined;

    let synthesis: Awaited<ReturnType<typeof synthesizeSpeechWithFallback>>;
    try {
      synthesis = await synthesizeSpeechWithFallback({
        apiKey: openRouterApiKey,
        basePayload,
        input: text,
        onAttemptError: (failedModel, detail) => {
          logError("Erreur amont synthèse vocale (fallback suivant)", {
            detail,
            model: failedModel,
          });
        },
        requestedModel: targetModel,
        responseFormat,
        speed: safeSpeed,
        timeoutMs: 25_000,
        voice: targetVoice,
      });
    } catch (fetchError) {
      await releaseReservation();
      throw fetchError;
    }

    if (!synthesis.ok) {
      await releaseReservation();
      return { error: OPENROUTER_SPEECH_ERROR_MESSAGE };
    }

    const audioUrl = synthesis.audioUrl;
    const finalModel = synthesis.model;

    // Le quota est déjà acté avant l'appel externe : l'historique ne peut plus
    // annuler la comptabilisation en cas d'erreur d'écriture.
    if (params.request.recordHistory !== false) {
      try {
        await recordSpeechGeneration({
          audioUrl,
          characterCount: text.length,
          inputText: text,
          model: finalModel,
          tokensCount: tokensUsed,
          userId: params.userId,
          voice: targetVoice,
        });
      } catch (historyErr) {
        logError("Erreur enregistrement audio en base", historyErr);
      }
    }

    params.onAudio?.(audioUrl);

    return {
      audio_url: audioUrl,
      character_count: text.length,
      model: finalModel,
      text,
      tokens_used: tokensUsed,
      voice: targetVoice,
    };
  } catch (error) {
    logError("Erreur de génération audio", error);
    return { error: SPEECH_GENERIC_ERROR };
  }
}
