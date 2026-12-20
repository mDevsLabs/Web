"use client";

import type { VoiceEnginePreference } from "@/lib/voice/preferences";

export type TtsEngineStatus =
  "idle" | "loading" | "ready" | "error" | "browser";

export type TtsStatusSnapshot = {
  device: "webgpu" | "wasm" | "browser" | null;
  error?: string;
  progress?: number;
  status: TtsEngineStatus;
};

export type TtsAudioResult = {
  cancelled?: boolean;
  pcm?: Float32Array;
  sampleRate?: number;
  text: string;
  turnId: number;
};

type PendingSynth = {
  reject: (reason?: unknown) => void;
  resolve: (value: TtsAudioResult) => void;
};

/**
 * Client léger pilotant le Web Worker `kokoro-js` côté navigateur.
 * Pendant le premier chargement du modèle (ou si `engine === "browser"`),
 * l'appelant bascule instantanément sur `window.speechSynthesis`.
 */
export class VoiceTtsClient {
  private worker: Worker | null = null;
  private status: TtsStatusSnapshot = { device: null, status: "idle" };
  private readonly pending = new Map<string, PendingSynth>();
  private readonly listeners = new Set<(snapshot: TtsStatusSnapshot) => void>();
  private seq = 0;

  getStatus(): TtsStatusSnapshot {
    return this.status;
  }

  subscribe(listener: (snapshot: TtsStatusSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.status);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(next: TtsStatusSnapshot) {
    this.status = next;
    for (const listener of this.listeners) {
      listener(next);
    }
  }

  private ensureWorker(): Worker | null {
    if (typeof window === "undefined" || typeof Worker === "undefined") {
      return null;
    }
    if (this.worker) {
      return this.worker;
    }
    const worker = new Worker(new URL("./tts.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.addEventListener("message", (event: MessageEvent) => {
      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== "object") return;

      if (data.type === "status") {
        const status = data.status as TtsEngineStatus;
        this.emit({
          device:
            data.device === "webgpu" || data.device === "wasm"
              ? data.device
              : null,
          error: typeof data.error === "string" ? data.error : undefined,
          progress:
            typeof data.progress === "number" ? data.progress : undefined,
          status,
        });
        return;
      }

      if (data.type === "audio" && typeof data.id === "string") {
        const req = this.pending.get(data.id);
        if (!req) return;
        this.pending.delete(data.id);
        req.resolve({
          cancelled: data.cancelled === true,
          pcm: data.pcm instanceof Float32Array ? data.pcm : undefined,
          sampleRate:
            typeof data.sampleRate === "number" ? data.sampleRate : 24_000,
          text: typeof data.text === "string" ? data.text : "",
          turnId: typeof data.turnId === "number" ? data.turnId : 0,
        });
        return;
      }

      if (data.type === "error" && typeof data.id === "string") {
        const req = this.pending.get(data.id);
        if (!req) return;
        this.pending.delete(data.id);
        req.reject(
          new Error(
            typeof data.error === "string"
              ? data.error
              : "Erreur de synthèse vocale locale."
          )
        );
      }
    });
    worker.addEventListener("error", (event) => {
      this.emit({
        device: null,
        error: event.message || "Erreur Web Worker TTS.",
        status: "error",
      });
    });
    this.worker = worker;
    return worker;
  }

  init(engine: VoiceEnginePreference): void {
    if (engine === "browser") {
      this.emit({ device: "browser", status: "browser" });
      return;
    }
    const worker = this.ensureWorker();
    if (!worker) {
      this.emit({ device: "browser", status: "browser" });
      return;
    }
    if (this.status.status === "idle" || this.status.status === "error") {
      this.emit({ device: null, status: "loading" });
    }
    worker.postMessage({ engine, type: "init" });
  }

  synthesize(params: {
    speed: number;
    text: string;
    turnId: number;
    voice: string;
  }): Promise<TtsAudioResult> {
    const worker = this.ensureWorker();
    if (!worker) {
      return Promise.reject(new Error("Web Worker indisponible."));
    }
    const id = `tts-${++this.seq}`;
    return new Promise<TtsAudioResult>((resolve, reject) => {
      this.pending.set(id, { reject, resolve });
      worker.postMessage({
        id,
        speed: params.speed,
        text: params.text,
        turnId: params.turnId,
        type: "synthesize",
        voice: params.voice,
      });
    });
  }

  cancel(nextValidTurnId: number): void {
    if (this.worker) {
      this.worker.postMessage({ minTurnId: nextValidTurnId, type: "cancel" });
    }
    for (const [id, req] of this.pending) {
      this.pending.delete(id);
      req.resolve({ cancelled: true, text: "", turnId: nextValidTurnId - 1 });
    }
  }

  dispose(): void {
    this.cancel(Number.MAX_SAFE_INTEGER);
    this.worker?.terminate();
    this.worker = null;
    this.listeners.clear();
  }
}

/** Secours instantané via `window.speechSynthesis` (pendant le 1er chargement). */
export function speakWithBrowserSynthesis(params: {
  onEnd?: () => void;
  onStart?: () => void;
  speed: number;
  text: string;
}): () => void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    params.onEnd?.();
    return () => undefined;
  }
  const utterance = new SpeechSynthesisUtterance(params.text);
  utterance.lang = "fr-FR";
  utterance.rate = Math.min(2, Math.max(0.5, params.speed));
  const voices = window.speechSynthesis.getVoices();
  const frVoice =
    voices.find((v) => v.lang.toLowerCase().startsWith("fr-fr")) ??
    voices.find((v) => v.lang.toLowerCase().startsWith("fr"));
  if (frVoice) {
    utterance.voice = frVoice;
  }
  utterance.onstart = () => params.onStart?.();
  utterance.onend = () => params.onEnd?.();
  utterance.onerror = () => params.onEnd?.();
  window.speechSynthesis.speak(utterance);
  return () => {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore les erreurs d'annulation sur navigateurs anciens.
    }
  };
}
