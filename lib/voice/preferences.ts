"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Préférences vocales côté client (0 € — stockées en `localStorage`,
 * synchronisées instantanément entre Paramètres, May et l'overlay d'appel).
 */

export type VoiceEnginePreference = "auto" | "webgpu" | "wasm" | "browser";
export type VoiceBargeInSensitivity = "low" | "normal" | "high";

export type VoiceCatalogEntry = {
  id: string;
  label: string;
  language: string;
  description: string;
  gender: "F" | "M";
};

export const KOKORO_VOICES: readonly VoiceCatalogEntry[] = [
  {
    description: "Voix française naturelle et claire (recommandée)",
    gender: "F",
    id: "ff_siwis",
    label: "Siwis (FR)",
    language: "fr-FR",
  },
  {
    description: "Voix anglaise chaleureuse et posée",
    gender: "F",
    id: "af_heart",
    label: "Heart (EN)",
    language: "en-US",
  },
  {
    description: "Voix anglaise douce et fluide",
    gender: "F",
    id: "af_bella",
    label: "Bella (EN)",
    language: "en-US",
  },
  {
    description: "Voix anglaise claire et dynamique",
    gender: "F",
    id: "af_sarah",
    label: "Sarah (EN)",
    language: "en-US",
  },
  {
    description: "Voix anglaise grave et calme",
    gender: "M",
    id: "am_adam",
    label: "Adam (EN)",
    language: "en-US",
  },
  {
    description: "Voix britannique posée",
    gender: "F",
    id: "bf_emma",
    label: "Emma (UK)",
    language: "en-GB",
  },
];

export type VoicePreferences = {
  /** Voix `kokoro-js` sélectionnée (par défaut : `ff_siwis`). */
  voiceId: string;
  /** Vitesse de parole (0.75× à 1.5×). */
  speed: number;
  /** Moteur de synthèse vocale préféré. */
  engine: VoiceEnginePreference;
  /** Sensibilité de détection d'interruption (barge-in) pendant la parole IA. */
  bargeInSensitivity: VoiceBargeInSensitivity;
  /** Délai d'inactivité avant mise en pause automatique (secondes, 0 = désactivé). */
  autoPauseSeconds: number;
  /** Afficher les sous-titres par défaut à l'ouverture de l'appel. */
  showSubtitles: boolean;
  /** Activer l'annulation d'écho et la réduction de bruit micro. */
  echoCancellation: boolean;
  /** Couper la voix IA par défaut (lecture silencieuse des sous-titres). */
  startAiMuted: boolean;
  /** Enregistrer automatiquement la transcription dans le fil à la fin de l'appel. */
  saveTranscript: boolean;
};

export const DEFAULT_VOICE_PREFERENCES: VoicePreferences = {
  autoPauseSeconds: 90,
  bargeInSensitivity: "normal",
  echoCancellation: true,
  engine: "auto",
  saveTranscript: true,
  showSubtitles: true,
  speed: 1.0,
  startAiMuted: false,
  voiceId: "ff_siwis",
};

const STORAGE_KEY = "mai.voice.preferences.v1";
const SYNC_EVENT = "mai:voice-preferences-changed";

const VALID_VOICE_IDS = new Set(KOKORO_VOICES.map((voice) => voice.id));

export function normalizeVoicePreferences(raw: unknown): VoicePreferences {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_VOICE_PREFERENCES };
  }
  const obj = raw as Partial<Record<keyof VoicePreferences, unknown>>;
  const speedNum =
    typeof obj.speed === "number" ? obj.speed : Number(obj.speed);
  const pauseNum =
    typeof obj.autoPauseSeconds === "number"
      ? obj.autoPauseSeconds
      : Number(obj.autoPauseSeconds);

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
    engine:
      obj.engine === "auto" ||
      obj.engine === "webgpu" ||
      obj.engine === "wasm" ||
      obj.engine === "browser"
        ? obj.engine
        : DEFAULT_VOICE_PREFERENCES.engine,
    saveTranscript:
      typeof obj.saveTranscript === "boolean"
        ? obj.saveTranscript
        : DEFAULT_VOICE_PREFERENCES.saveTranscript,
    showSubtitles:
      typeof obj.showSubtitles === "boolean"
        ? obj.showSubtitles
        : DEFAULT_VOICE_PREFERENCES.showSubtitles,
    speed:
      Number.isFinite(speedNum) && speedNum >= 0.7 && speedNum <= 1.6
        ? Math.round(speedNum * 20) / 20
        : DEFAULT_VOICE_PREFERENCES.speed,
    startAiMuted:
      typeof obj.startAiMuted === "boolean"
        ? obj.startAiMuted
        : DEFAULT_VOICE_PREFERENCES.startAiMuted,
    voiceId:
      typeof obj.voiceId === "string" && VALID_VOICE_IDS.has(obj.voiceId)
        ? obj.voiceId
        : DEFAULT_VOICE_PREFERENCES.voiceId,
  };
}

export function loadVoicePreferences(): VoicePreferences {
  if (typeof window === "undefined") {
    return { ...DEFAULT_VOICE_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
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
  update: (patch: Partial<VoicePreferences>) => void;
  reset: () => void;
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
      if (event.key === STORAGE_KEY) {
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
      return { idleThreshold: 0.65, speakingThreshold: 0.88 };
    default:
      return { idleThreshold: 0.55, speakingThreshold: 0.8 };
  }
}
