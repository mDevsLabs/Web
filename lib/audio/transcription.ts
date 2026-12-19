import "server-only";

import { resolveOpenRouterApiKey } from "@/lib/ai/providers";
import type { OpenRouterAudioInputFormat } from "@/lib/audio/transcription-pure";

/**
 * Client serveur de transcription audio via OpenRouter
 * (`POST https://openrouter.ai/api/v1/audio/transcriptions`).
 *
 * Résout la clé via `resolveOpenRouterApiKey` (clé d'instance
 * `OPENROUTER_API_KEY`, ou clé `sk-or-…` fournie explicitement).
 */

const OPENROUTER_STT_URL = "https://openrouter.ai/api/v1/audio/transcriptions";
const STT_TIMEOUT_MS = 45_000;

export type TranscriptionSegment = {
  end: number;
  start: number;
  text: string;
};

export type TranscriptionResult = {
  duree: number;
  langue: string | null;
  segments?: TranscriptionSegment[];
  texte: string;
};

export async function transcribeAudioWithOpenRouter(params: {
  bytes: Uint8Array;
  estimatedDurationSeconds: number;
  fetchImpl?: typeof fetch;
  format: OpenRouterAudioInputFormat;
  language?: string | null;
  modelId: string;
  userId?: string | null;
  userOpenRouterKey?: string | null;
}): Promise<
  | { ok: true; result: TranscriptionResult }
  | { message: string; ok: false; status: number }
> {
  const apiKey = resolveOpenRouterApiKey({
    apiKey: params.userOpenRouterKey,
  });
  if (!apiKey) {
    return {
      message:
        "La transcription serveur n'est pas configurée sur cette instance (clé OpenRouter absente).",
      ok: false,
      status: 503,
    };
  }

  const doFetch = params.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), STT_TIMEOUT_MS);

  try {
    const payload: Record<string, unknown> = {
      input_audio: {
        data: Buffer.from(params.bytes).toString("base64"),
        format: params.format,
      },
      model: params.modelId,
      response_format: "verbose_json",
    };
    if (params.language && /^[a-z]{2}(-[A-Z]{2})?$/.test(params.language)) {
      payload.language = params.language.slice(0, 2);
    }

    const res = await doFetch(OPENROUTER_STT_URL, {
      body: JSON.stringify(payload),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "X-Title": "mAI Web",
      },
      method: "POST",
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        message:
          res.status === 429
            ? "Le fournisseur de transcription est saturé. Réessayez dans un instant."
            : "Le fournisseur de transcription a refusé la requête.",
        ok: false,
        status: res.status === 429 ? 429 : 502,
      };
    }

    const json = (await res.json()) as {
      duration?: number;
      language?: string;
      segments?: Array<{ end?: number; start?: number; text?: string }>;
      text?: string;
    };

    const texte = typeof json.text === "string" ? json.text.trim() : "";
    const duree =
      typeof json.duration === "number" && Number.isFinite(json.duration)
        ? json.duration
        : params.estimatedDurationSeconds;
    const langue =
      typeof json.language === "string" && json.language.trim()
        ? json.language.trim()
        : (params.language ?? null);
    const segments = Array.isArray(json.segments)
      ? json.segments
          .filter(
            (s) =>
              typeof s.start === "number" &&
              typeof s.end === "number" &&
              typeof s.text === "string"
          )
          .map((s) => ({
            end: s.end as number,
            start: s.start as number,
            text: (s.text as string).trim(),
          }))
      : undefined;

    return {
      ok: true,
      result: {
        duree,
        langue,
        ...(segments && segments.length > 0 ? { segments } : {}),
        texte,
      },
    };
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === "AbortError";
    return {
      message: isTimeout
        ? "Délai dépassé lors de la transcription audio."
        : "Impossible de joindre le fournisseur de transcription.",
      ok: false,
      status: isTimeout ? 504 : 502,
    };
  } finally {
    clearTimeout(timer);
  }
}
