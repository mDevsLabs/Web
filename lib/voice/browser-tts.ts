"use client";

/**
 * Synthèse vocale 100 % navigateur (`window.speechSynthesis`).
 *
 * Zéro WebGPU, zéro téléchargement de modèle, zéro coût et latence minimale :
 * - Sélection automatique des meilleures voix françaises installées ;
 * - Découverte dynamique asynchrone (`voiceschanged`) pour alimenter les réglages ;
 * - Watchdog anti-blocage (certains navigateurs omettent `onend` sur un segment) ;
 * - Enveloppe d'énergie rythmique pilotée par `onboundary` afin d'animer l'aura
 *   centrale en temps réel pendant la parole IA.
 */

export type BrowserVoiceEntry = {
  isLocal: boolean;
  label: string;
  lang: string;
  name: string;
  voiceURI: string;
};

const NATURAL_HINTS = [
  "natural",
  "neural",
  "online",
  "premium",
  "enhanced",
  "google",
  "hortense",
  "denise",
  "henri",
  "julie",
  "thomas",
  "amelie",
  "amélie",
  "audrey",
  "aurelie",
  "aurélie",
  "marie",
  "siri",
];

function scoreFrenchVoice(voice: SpeechSynthesisVoice): number {
  const lang = voice.lang.toLowerCase();
  const name = voice.name.toLowerCase();
  let score = 0;

  if (lang === "fr-fr") {
    score += 50;
  } else if (lang.startsWith("fr")) {
    score += 30;
  } else {
    return -100;
  }

  for (const hint of NATURAL_HINTS) {
    if (name.includes(hint)) {
      score += 18;
    }
  }
  if (name.includes("natural") || name.includes("neural")) {
    score += 30;
  }
  if (name.includes("google") && lang === "fr-fr") {
    score += 22;
  }
  if (name.includes("microsoft") && name.includes("online")) {
    score += 26;
  }
  if (!voice.localService) {
    score += 6;
  }
  if (voice.default) {
    score += 4;
  }

  return score;
}

function getRawVoices(): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return [];
  }
  try {
    return window.speechSynthesis.getVoices();
  } catch {
    return [];
  }
}

/** Retourne les voix françaises disponibles, triées de la plus naturelle à la plus basique. */
export function listFrenchBrowserVoices(): BrowserVoiceEntry[] {
  const raw = getRawVoices();
  const french = raw
    .map((voice) => ({ score: scoreFrenchVoice(voice), voice }))
    .filter((entry) => entry.score > 0)
    .sort(
      (a, b) => b.score - a.score || a.voice.name.localeCompare(b.voice.name)
    );

  return french.map(({ voice }) => ({
    isLocal: voice.localService,
    label: `${voice.name} (${voice.lang})`,
    lang: voice.lang,
    name: voice.name,
    voiceURI: voice.voiceURI,
  }));
}

/** Résout la voix la plus adaptée selon la préférence `voiceURI` ou le meilleur choix FR. */
export function pickBestFrenchVoice(
  preferredVoiceURI?: string
): SpeechSynthesisVoice | null {
  const raw = getRawVoices();
  if (raw.length === 0) {
    return null;
  }
  if (preferredVoiceURI) {
    const exact = raw.find((voice) => voice.voiceURI === preferredVoiceURI);
    if (exact) {
      return exact;
    }
  }
  const ranked = raw
    .map((voice) => ({ score: scoreFrenchVoice(voice), voice }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  return ranked[0]?.voice ?? raw.find((v) => v.default) ?? raw[0] ?? null;
}

/** S'abonne au chargement asynchrone des voix navigateur. */
export function subscribeBrowserVoices(
  onChange: (voices: BrowserVoiceEntry[]) => void
): () => void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    onChange([]);
    return () => undefined;
  }

  const emit = () => onChange(listFrenchBrowserVoices());
  emit();

  const synth = window.speechSynthesis;
  const handleVoicesChanged = () => emit();
  synth.addEventListener?.("voiceschanged", handleVoicesChanged);

  // Certains navigateurs chargent les voix quelques centaines de ms après le mount.
  const timer = window.setTimeout(emit, 350);

  return () => {
    window.clearTimeout(timer);
    synth.removeEventListener?.("voiceschanged", handleVoicesChanged);
  };
}

/** Arrête proprement toute synthèse vocale en cours. */
export function stopBrowserSpeech(): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return;
  }
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore les erreurs d'annulation sur navigateurs anciens.
  }
}

export type SpeakBrowserOptions = {
  onEnd?: () => void;
  onEnergy?: (pulse: number) => void;
  onStart?: () => void;
  pitch?: number;
  speed: number;
  text: string;
  voiceURI?: string;
};

/**
 * Lit un segment court via `window.speechSynthesis` avec watchdog anti-gel
 * et impulsions d'énergie pour animer l'aura centrale.
 */
export function speakWithBrowserTts(params: SpeakBrowserOptions): () => void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    params.onEnd?.();
    return () => undefined;
  }

  const trimmed = params.text.trim();
  if (!trimmed) {
    params.onEnd?.();
    return () => undefined;
  }

  const synth = window.speechSynthesis;
  let finished = false;
  let watchdog: number | null = null;
  let resumePoke: number | null = null;

  const finalize = () => {
    if (finished) {
      return;
    }
    finished = true;
    if (watchdog !== null) {
      window.clearTimeout(watchdog);
      watchdog = null;
    }
    if (resumePoke !== null) {
      window.clearInterval(resumePoke);
      resumePoke = null;
    }
    params.onEnergy?.(0);
    params.onEnd?.();
  };

  try {
    if (synth.paused) {
      synth.resume();
    }
  } catch {
    // Ignore
  }

  const utterance = new SpeechSynthesisUtterance(trimmed);
  utterance.lang = "fr-FR";
  utterance.rate = Math.min(1.6, Math.max(0.6, params.speed));
  utterance.pitch = Math.min(1.3, Math.max(0.75, params.pitch ?? 1.0));

  const voice = pickBestFrenchVoice(params.voiceURI);
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang || "fr-FR";
  }

  utterance.onstart = () => {
    params.onEnergy?.(0.55);
    params.onStart?.();
  };
  utterance.onboundary = () => {
    // Impulsion légère à chaque mot/syllabe pour une aura vivante synchronisée.
    params.onEnergy?.(0.68 + Math.random() * 0.28);
  };
  utterance.onend = finalize;
  utterance.onerror = finalize;

  // Contourne le gel de Chrome sur les longues files SpeechSynthesis.
  resumePoke = window.setInterval(() => {
    if (finished) {
      return;
    }
    try {
      if (synth.speaking && !synth.paused) {
        synth.pause();
        synth.resume();
      }
    } catch {
      // Ignore
    }
  }, 11_000);

  // Watchdog borné en fonction de la longueur et de la vitesse.
  const estimatedMs = Math.max(
    4500,
    Math.min(
      45_000,
      Math.round((trimmed.length * 85) / Math.max(0.6, params.speed)) + 3000
    )
  );
  watchdog = window.setTimeout(finalize, estimatedMs);

  try {
    synth.speak(utterance);
  } catch {
    finalize();
  }

  return () => {
    finished = true;
    if (watchdog !== null) {
      window.clearTimeout(watchdog);
      watchdog = null;
    }
    if (resumePoke !== null) {
      window.clearInterval(resumePoke);
      resumePoke = null;
    }
    params.onEnergy?.(0);
    stopBrowserSpeech();
  };
}
