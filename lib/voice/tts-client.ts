"use client";

import {
  type BrowserVoiceEntry,
  speakWithBrowserTts,
  stopBrowserSpeech,
  subscribeBrowserVoices,
} from "@/lib/voice/browser-tts";

export const VOICE_SERVER_DIFFICULTIES_MESSAGE =
  "Nos serveurs rencontrent des difficultés.";

export type VoiceSynthesisResult =
  { audioUrl: string; ok: true } | { message: string; ok: false };

/**
 * Demande la synthèse vocale au serveur (`/api/audio/generations`), qui
 * enchaîne automatiquement les 3 modèles audio gratuits OpenRouter :
 * `fish-audio/s3-pro:free` -> `heygen/heygen-voice-1-turbo:free` ->
 * `fish-audio/s2.1-pro-free:free`.
 */
export async function synthesizeVoiceViaApi(params: {
  signal?: AbortSignal;
  speed: number;
  text: string;
}): Promise<VoiceSynthesisResult> {
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  try {
    const response = await fetch(`${basePath}/api/audio/generations`, {
      body: JSON.stringify({
        input: params.text,
        response_format: "mp3",
        speed: params.speed,
      }),
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      method: "POST",
      signal: params.signal,
    });

    const data = (await response.json().catch(() => null)) as {
      audio_url?: string;
      message?: string;
    } | null;

    if (!response.ok || !data?.audio_url) {
      return {
        message: data?.message || VOICE_SERVER_DIFFICULTIES_MESSAGE,
        ok: false,
      };
    }

    return {
      audioUrl: data.audio_url,
      ok: true,
    };
  } catch {
    return {
      message: VOICE_SERVER_DIFFICULTIES_MESSAGE,
      ok: false,
    };
  }
}

export type VoiceTranscriptionResult =
  { ok: true; text: string } | { ok: false };

/**
 * Transcrit un segment audio via `/api/audio/transcriptions`
 * (`fish-audio/transcribe-2-pro:free` par défaut). Retourne `{ ok: false }`
 * afin de basculer immédiatement sur la reconnaissance vocale du navigateur.
 */
export async function transcribeVoiceViaApi(params: {
  blob: Blob;
  filename?: string;
  language?: string;
  signal?: AbortSignal;
}): Promise<VoiceTranscriptionResult> {
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  try {
    const formData = new FormData();
    const file = new File([params.blob], params.filename ?? "segment.wav", {
      type: params.blob.type || "audio/wav",
    });
    formData.append("file", file);
    if (params.language) {
      formData.append("language", params.language.slice(0, 2));
    }

    const response = await fetch(`${basePath}/api/audio/transcriptions`, {
      body: formData,
      credentials: "same-origin",
      method: "POST",
      signal: params.signal,
    });

    if (!response.ok) {
      return { ok: false };
    }

    const data = (await response.json().catch(() => null)) as {
      texte?: string;
    } | null;
    const text = typeof data?.texte === "string" ? data.texte.trim() : "";
    if (!text) {
      return { ok: false };
    }
    return { ok: true, text };
  } catch {
    return { ok: false };
  }
}

export function speakWithBrowserSynthesis(params: {
  onEnd?: () => void;
  onEnergy?: (pulse: number) => void;
  onStart?: () => void;
  pitch?: number;
  speed: number;
  text: string;
  voiceURI?: string;
}): () => void {
  return speakWithBrowserTts(params);
}

export { type BrowserVoiceEntry, stopBrowserSpeech, subscribeBrowserVoices };
