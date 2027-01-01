import "server-only";

import {
  type AudioResponseFormat,
  audioFormatFromMime,
  buildAudioDataUrl,
  isPcmMimeType,
  normalizePlayableAudioBinary,
  parsePcmAudioParams,
  resolveAudioMimeType,
  wrapPcm16AsWav,
} from "@/lib/audio/format";

/**
 * Chaîne officielle de synthèse vocale (TTS) gratuite via OpenRouter.
 *
 * Ordre de tentative strict :
 * 1. `fish-audio/s3-pro:free`
 * 2. `heygen/heygen-voice-1-turbo:free`
 * 3. `fish-audio/s2.1-pro-free:free`
 *
 * Si les trois modèles échouent, seul le message générique
 * `OPENROUTER_SPEECH_ERROR_MESSAGE` remonte vers le client (aucun nom de
 * fournisseur ni d'identifiant technique n'est exposé).
 */

export const OPENROUTER_SPEECH_FALLBACK_MODELS = [
  "fish-audio/s3-pro:free",
  "heygen/heygen-voice-1-turbo:free",
  "fish-audio/s2.1-pro-free:free",
] as const;

export const OPENROUTER_SPEECH_ERROR_MESSAGE =
  "Nos serveurs rencontrent des difficultés.";

const OPENROUTER_SPEECH_URL = "https://openrouter.ai/api/v1/audio/speech";

function buildCandidateChain(requestedModel?: string | null): string[] {
  const ordered: string[] = [];
  const trimmed = requestedModel?.trim() ?? "";
  if (
    trimmed &&
    !(OPENROUTER_SPEECH_FALLBACK_MODELS as readonly string[]).includes(trimmed)
  ) {
    ordered.push(trimmed);
  }
  for (const modelId of OPENROUTER_SPEECH_FALLBACK_MODELS) {
    if (!ordered.includes(modelId)) {
      ordered.push(modelId);
    }
  }
  return ordered;
}

function buildPayloadForModel(params: {
  basePayload?: Record<string, unknown>;
  input: string;
  modelId: string;
  responseFormat: AudioResponseFormat;
  speed: number;
  voice?: string | null;
}): Record<string, unknown> {
  const { basePayload, input, modelId, responseFormat, speed, voice } = params;
  const isHeyGen = modelId.startsWith("heygen/");
  const isFish = modelId.startsWith("fish-audio/");

  // Si l'appelant avait déjà un payload calibré pour ce modèle exact, on le conserve.
  if (basePayload && basePayload.model === modelId) {
    return {
      input,
      ...basePayload,
    };
  }

  const payload: Record<string, unknown> = {
    input,
    model: modelId,
    response_format: isHeyGen ? "pcm" : responseFormat,
  };

  if (Number.isFinite(speed) && speed !== 1.0 && !isFish) {
    payload.speed = speed;
  }
  // N'envoie la voix HeyGen par défaut qu'aux modèles HeyGen pour éviter un
  // rejet de voix inconnue sur Fish Audio.
  if (
    voice?.trim() &&
    (!isFish || !["nadine", "bram"].includes(voice.trim().toLowerCase()))
  ) {
    payload.voice = voice.trim();
  }

  return payload;
}

export type SpeechFallbackSuccess = {
  audioUrl: string;
  format: AudioResponseFormat;
  mimeType: string;
  model: string;
  ok: true;
};

export type SpeechFallbackFailure = {
  message: string;
  ok: false;
  status: number;
};

export async function synthesizeSpeechWithFallback(params: {
  apiKey: string;
  basePayload?: Record<string, unknown>;
  fetchImpl?: typeof fetch;
  input: string;
  onAttemptError?: (modelId: string, detail: string) => void;
  referer?: string;
  requestedModel?: string | null;
  responseFormat: AudioResponseFormat;
  speed: number;
  timeoutMs?: number;
  title?: string;
  voice?: string | null;
}): Promise<SpeechFallbackSuccess | SpeechFallbackFailure> {
  const doFetch = params.fetchImpl ?? fetch;
  const candidates = buildCandidateChain(params.requestedModel);
  const perModelTimeout = params.timeoutMs ?? 25_000;

  for (const modelId of candidates) {
    const payload = buildPayloadForModel({
      basePayload: params.basePayload,
      input: params.input,
      modelId,
      responseFormat: params.responseFormat,
      speed: params.speed,
      voice: params.voice,
    });

    try {
      const res = await doFetch(OPENROUTER_SPEECH_URL, {
        body: JSON.stringify(payload),
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${params.apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": params.referer ?? "https://mai.mdevs.fr",
          "X-Title": params.title ?? "mAI Speech",
        },
        method: "POST",
        signal: AbortSignal.timeout(perModelTimeout),
      });

      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        params.onAttemptError?.(
          modelId,
          `HTTP ${res.status}: ${detail.slice(0, 300)}`
        );
        continue;
      }

      const contentType = res.headers.get("content-type") || "";
      let audioUrl = "";
      let mimeType = resolveAudioMimeType({
        requestedFormat: params.responseFormat,
        upstreamContentType: contentType,
      });

      if (contentType.includes("application/json")) {
        const json = (await res.json().catch(() => null)) as {
          audioContent?: unknown;
          audio_url?: unknown;
          content_type?: unknown;
          format?: unknown;
          mime_type?: unknown;
        } | null;
        mimeType = resolveAudioMimeType({
          jsonFormat: json?.format,
          jsonMimeType: json?.mime_type ?? json?.content_type,
          requestedFormat: params.responseFormat,
        });
        if (typeof json?.audio_url === "string" && json.audio_url) {
          audioUrl = json.audio_url;
        } else if (
          typeof json?.audioContent === "string" &&
          json.audioContent
        ) {
          if (isPcmMimeType(mimeType)) {
            const wavBytes = wrapPcm16AsWav(
              Buffer.from(json.audioContent, "base64"),
              parsePcmAudioParams(
                typeof json.mime_type === "string"
                  ? json.mime_type
                  : contentType
              )
            );
            mimeType = "audio/wav";
            audioUrl = buildAudioDataUrl(
              Buffer.from(wavBytes).toString("base64"),
              "audio/wav"
            );
          } else {
            audioUrl = buildAudioDataUrl(json.audioContent, mimeType);
          }
        }
      } else {
        const arrayBuf = await res.arrayBuffer();
        if (arrayBuf.byteLength > 0) {
          const normalized = normalizePlayableAudioBinary({
            bytes: new Uint8Array(arrayBuf),
            requestedFormat: params.responseFormat,
            upstreamContentType: contentType,
          });
          mimeType = normalized.mimeType;
          audioUrl = buildAudioDataUrl(
            Buffer.from(normalized.bytes).toString("base64"),
            normalized.mimeType
          );
        }
      }

      if (!audioUrl) {
        params.onAttemptError?.(modelId, "Réponse audio vide.");
        continue;
      }

      return {
        audioUrl,
        format: audioFormatFromMime(mimeType, params.responseFormat),
        mimeType,
        model: modelId,
        ok: true,
      };
    } catch (error) {
      params.onAttemptError?.(
        modelId,
        error instanceof Error ? error.message.slice(0, 300) : String(error)
      );
    }
  }

  return {
    message: OPENROUTER_SPEECH_ERROR_MESSAGE,
    ok: false,
    status: 502,
  };
}
