"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Préférences vocales côté client (0 € — stockées en `localStorage`,
 * synchronisées instantanément entre Paramètres, May et l'overlay d'appel).
 *
 * Synthèse 100 % navigateur (zéro WebGPU, zéro téléchargement de modèle).
 */

export type VoiceBargeInSensitivity = "low" | "normal" | "high";

export type VoicePreferences = {
  /** Délai d'inactivité avant mise en pause automatique (secondes, 0 = désactivé). */
  autoPauseSeconds: number;
  /** Sensibilité de détection d'interruption (barge-in) pendant la parole IA. */
  bargeInSensitivity: VoiceBargeInSensitivity;
  /** Activer l'annulation d'écho et la réduction de bruit micro. */
  echoCancellation: boolean;
  /** Hauteur / intonation de la voix navigateur (0.80 à 1.20). */
  pitch: number;
  /** Enregistrer chaque appel dans une nouvelle conversation vocale dédiée. */
  saveTranscript: boolean;
  /** Afficher la conversation en bulles dès l'ouverture de l'appel. */
  showSubtitles: boolean;
  /** Délai de silence avant envoi du tour (ms). */
  silenceTimeoutMs: number;
  /** Vitesse de parole (0.60× à 1.50×). */
  speed: number;
  /** Couper la voix IA par défaut (lecture silencieuse des bulles). */
  startAiMuted: boolean;
  /** URI exacte de la voix navigateur sélectionnée (`""` = meilleure voix FR auto). */
  voiceURI: string;
};

export const DEFAULT_VOICE_PREFERENCES: VoicePreferences = {
  autoPauseSeconds: 90,
  bargeInSensitivity: "normal",
  echoCancellation: true,
  pitch: 1.0,
  saveTranscript: true,
  showSubtitles: true,
  silenceTimeoutMs: 550,
  speed: 1.05,
  startAiMuted: false,
  voiceURI: "",
};

const STORAGE_KEY = "mai.voice.preferences.v2";
const LEGACY_STORAGE_KEY = "mai.voice.preferences.v1";
const SYNC_EVENT = "mai:voice-preferences-changed";

export function normalizeVoicePreferences(raw: unknown): VoicePreferences {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_VOICE_PREFERENCES };
  }
  const obj = raw as Partial<
    Record<keyof VoicePreferences | "voiceId", unknown>
  >;
  const speedNum =
    typeof obj.speed === "number" ? obj.speed : Number(obj.speed);
  const pitchNum =
    typeof obj.pitch === "number" ? obj.pitch : Number(obj.pitch);
  const pauseNum =
    typeof obj.autoPauseSeconds === "number"
      ? obj.autoPauseSeconds
      : Number(obj.autoPauseSeconds);
  const silenceNum =
    typeof obj.silenceTimeoutMs === "number"
      ? obj.silenceTimeoutMs
      : Number(obj.silenceTimeoutMs);

  // Migration douce : l'ancien identifiant `ff_siwis` / moteur `webgpu` est ignoré.
  const safeVoiceURI =
    typeof obj.voiceURI === "string" && obj.voiceURI !== "ff_siwis"
      ? obj.voiceURI.trim()
      : "";

  return {
    autoPauseSeconds:
      Number.isFinite(pauseNum) && pauseNum >= 0 && pauseNum <= 600
        ? Math.round(pauseNum)
        : DEFAULT_VOICE_PREFERENCES.autoPauseSeconds,
    bargeInSensitivity:
      obj.bargeInSensitivity === "low" ||
      obj.bargeInSensitivity === "normal" ||
      obj.bargeInSensitivity === "high"
        ? obj.bargeInSensitivity
        : DEFAULT_VOICE_PREFERENCES.bargeInSensitivity,
    echoCancellation:
      typeof obj.echoCancellation === "boolean"
        ? obj.echoCancellation
        : DEFAULT_VOICE_PREFERENCES.echoCancellation,
    pitch:
      Number.isFinite(pitchNum) && pitchNum >= 0.8 && pitchNum <= 1.2
        ? Math.round(pitchNum * 20) / 20
        : DEFAULT_VOICE_PREFERENCES.pitch,
    saveTranscript:
      typeof obj.saveTranscript === "boolean"
        ? obj.saveTranscript
        : DEFAULT_VOICE_PREFERENCES.saveTranscript,
    showSubtitles:
      typeof obj.showSubtitles === "boolean"
        ? obj.showSubtitles
        : DEFAULT_VOICE_PREFERENCES.showSubtitles,
    silenceTimeoutMs:
      Number.isFinite(silenceNum) && silenceNum >= 300 && silenceNum <= 2000
        ? Math.round(silenceNum)
        : DEFAULT_VOICE_PREFERENCES.silenceTimeoutMs,
    speed:
      Number.isFinite(speedNum) && speedNum >= 0.6 && speedNum <= 1.5
        ? Math.round(speedNum * 20) / 20
        : DEFAULT_VOICE_PREFERENCES.speed,
    startAiMuted:
      typeof obj.startAiMuted === "boolean"
        ? obj.startAiMuted
        : DEFAULT_VOICE_PREFERENCES.startAiMuted,
    voiceURI: safeVoiceURI,
  };
}

export function loadVoicePreferences(): VoicePreferences {
  if (typeof window === "undefined") {
    return { ...DEFAULT_VOICE_PREFERENCES };
  }
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_VOICE_PREFERENCES };
    }
    return normalizeVoicePreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_VOICE_PREFERENCES };
  }
}

export function saveVoicePreferences(next: VoicePreferences): VoicePreferences {
  const normalized = normalizeVoicePreferences(next);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
      window.dispatchEvent(
        new CustomEvent<VoicePreferences>(SYNC_EVENT, { detail: normalized })
      );
    } catch {
      // Stockage bloqué (mode privé strict) : l'état React courant reste valide.
    }
  }
  return normalized;
}

export function updateVoicePreferences(
  patch: Partial<VoicePreferences>
): VoicePreferences {
  const current = loadVoicePreferences();
  return saveVoicePreferences({ ...current, ...patch });
}

export function useVoicePreferences(): {
  preferences: VoicePreferences;
  reset: () => void;
  update: (patch: Partial<VoicePreferences>) => void;
} {
  const [preferences, setPreferences] = useState<VoicePreferences>(() =>
    loadVoicePreferences()
  );

  useEffect(() => {
    setPreferences(loadVoicePreferences());

    const onSync = (event: Event) => {
      const detail = (event as CustomEvent<VoicePreferences>).detail;
      setPreferences(
        detail ? normalizeVoicePreferences(detail) : loadVoicePreferences()
      );
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === LEGACY_STORAGE_KEY) {
        setPreferences(loadVoicePreferences());
      }
    };

    window.addEventListener(SYNC_EVENT, onSync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(SYNC_EVENT, onSync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const update = useCallback((patch: Partial<VoicePreferences>) => {
    setPreferences((prev) => saveVoicePreferences({ ...prev, ...patch }));
  }, []);

  const reset = useCallback(() => {
    setPreferences(saveVoicePreferences({ ...DEFAULT_VOICE_PREFERENCES }));
  }, []);

  return { preferences, reset, update };
}

/** Seuils VAD (`positiveSpeechThreshold`) dérivés de la sensibilité choisie. */
export function resolveVadThresholds(sensitivity: VoiceBargeInSensitivity): {
  idleThreshold: number;
  speakingThreshold: number;
} {
  switch (sensitivity) {
    case "high":
      return { idleThreshold: 0.45, speakingThreshold: 0.68 };
    case "low":
      return { idleThreshold: 0.68, speakingThreshold: 0.9 };
    default:
      return { idleThreshold: 0.56, speakingThreshold: 0.82 };
  }
}
