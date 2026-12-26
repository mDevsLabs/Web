"use client";

import { RotateCcwIcon, Volume2Icon } from "@mdevs/icons";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  type BrowserVoiceEntry,
  speakWithBrowserTts,
  subscribeBrowserVoices,
} from "@/lib/voice/browser-tts";
import {
  useVoicePreferences,
  type VoiceBargeInSensitivity,
} from "@/lib/voice/preferences";

const BARGE_IN_OPTIONS: readonly {
  id: VoiceBargeInSensitivity;
  label: string;
}[] = [
  { id: "low", label: "Stricte" },
  { id: "normal", label: "Équilibrée" },
  { id: "high", label: "Sensible" },
];

const AUTO_PAUSE_OPTIONS: readonly { label: string; value: number }[] = [
  { label: "30 s", value: 30 },
  { label: "1 min", value: 60 },
  { label: "1 min 30", value: 90 },
  { label: "3 min", value: 180 },
  { label: "Désactivée", value: 0 },
];

/**
 * Panneau de réglages Voix partagé entre Paramètres, May et l'overlay d'appel.
 * Alimenté exclusivement par les voix françaises du navigateur (zéro WebGPU).
 */
export function VoiceSettingsPanel({
  compact = false,
  className,
}: {
  className?: string;
  compact?: boolean;
}) {
  const { preferences, reset, update } = useVoicePreferences();
  const [voices, setVoices] = useState<BrowserVoiceEntry[]>([]);

  useEffect(() => subscribeBrowserVoices(setVoices), []);

  const handleTestVoice = () => {
    speakWithBrowserTts({
      pitch: preferences.pitch,
      speed: preferences.speed,
      text: "Bonjour, je suis prête pour notre appel vocal en temps réel.",
      voiceURI: preferences.voiceURI || undefined,
    });
  };

  return (
    <div
      className={cn("flex flex-col", compact ? "gap-4" : "gap-5", className)}
    >
      <div className="space-y-1 rounded-xl border border-border/60 bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
        <p className="font-semibold text-foreground">
          Moteur audio haute qualité
        </p>
        <p>
          La voix et la transcription passent automatiquement par les modèles
          audio mAI avec bascule de secours automatique et repli navigateur pour
          la dictée si besoin.
        </p>
      </div>

      {/* Voix principale (navigateur FR) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label
            className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            htmlFor="voice-select"
          >
            Voix française
          </label>
          <button
            className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-background/80 px-2.5 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:bg-muted"
            onClick={handleTestVoice}
            type="button"
          >
            <Volume2Icon className="size-3" />
            <span>Tester</span>
          </button>
        </div>
        <select
          className="field-input w-full text-sm"
          id="voice-select"
          onChange={(event) => update({ voiceURI: event.target.value })}
          value={preferences.voiceURI}
        >
          <option value="">Automatique (meilleure voix française)</option>
          {voices.map((voice) => (
            <option key={voice.voiceURI} value={voice.voiceURI}>
              {voice.label}
            </option>
          ))}
        </select>
      </div>

      {/* Vitesse de parole */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-sm">
          <label
            className="font-medium text-foreground"
            htmlFor="voice-speed-range"
          >
            Vitesse de parole
          </label>
          <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums text-foreground">
            {preferences.speed.toFixed(2)}×
          </span>
        </div>
        <input
          className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-muted accent-foreground"
          id="voice-speed-range"
          max={1.5}
          min={0.6}
          onChange={(event) =>
            update({ speed: Number.parseFloat(event.target.value) })
          }
          step={0.05}
          type="range"
          value={preferences.speed}
        />
        <div className="flex justify-between text-[11px] text-muted-foreground">
          <span>Lent (0.60×)</span>
          <span>Fluide (1.05×)</span>
          <span>Rapide (1.50×)</span>
        </div>
      </div>

      {/* Intonation / hauteur */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-sm">
          <label
            className="font-medium text-foreground"
            htmlFor="voice-pitch-range"
          >
            Intonation
          </label>
          <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums text-foreground">
            {preferences.pitch.toFixed(2)}
          </span>
        </div>
        <input
          className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-muted accent-foreground"
          id="voice-pitch-range"
          max={1.2}
          min={0.8}
          onChange={(event) =>
            update({ pitch: Number.parseFloat(event.target.value) })
          }
          step={0.05}
          type="range"
          value={preferences.pitch}
        />
        <div className="flex justify-between text-[11px] text-muted-foreground">
          <span>Grave</span>
          <span>Naturelle</span>
          <span>Claire</span>
        </div>
      </div>

      {/* Interruption automatique (Barge-in) */}
      <div className="space-y-2">
        <span className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Sensibilité d&apos;interruption
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {BARGE_IN_OPTIONS.map((option) => (
            <button
              className="chip justify-center py-1.5 text-xs font-medium"
              data-active={
                preferences.bargeInSensitivity === option.id ? "true" : "false"
              }
              key={option.id}
              onClick={() => update({ bargeInSensitivity: option.id })}
              type="button"
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {/* Pause automatique après inactivité */}
      <div className="space-y-2">
        <span className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Pause automatique après inactivité
        </span>
        <div className="flex flex-wrap gap-1.5">
          {AUTO_PAUSE_OPTIONS.map((option) => (
            <button
              className="chip px-2.5 py-1 text-xs font-medium"
              data-active={
                preferences.autoPauseSeconds === option.value ? "true" : "false"
              }
              key={option.value}
              onClick={() => update({ autoPauseSeconds: option.value })}
              type="button"
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {/* Interrupteurs de comportement */}
      <div className="divide-y divide-border/50 rounded-xl border border-border/60 bg-background/60">
        {[
          {
            checked: preferences.echoCancellation,
            description: "Réduit l'écho des haut-parleurs et le bruit ambiant.",
            key: "echoCancellation" as const,
            label: "Annulation d'écho micro",
          },
          {
            checked: preferences.showSubtitles,
            description: "Affiche les bulles de conversation dès l'ouverture.",
            key: "showSubtitles" as const,
            label: "Afficher la conversation en bulles",
          },
          {
            checked: preferences.startAiMuted,
            description: "Lit uniquement les réponses dans les bulles.",
            key: "startAiMuted" as const,
            label: "Démarrer avec la voix IA coupée",
          },
          {
            checked: preferences.saveTranscript,
            description:
              "Enregistre l'échange dans une nouvelle conversation vocale dédiée, sans l'ajouter au chat actif.",
            key: "saveTranscript" as const,
            label: "Enregistrer en conversation vocale",
          },
        ].map((item) => (
          <label
            className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5"
            key={item.key}
          >
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">
                {item.label}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {item.description}
              </p>
            </div>
            <input
              checked={item.checked}
              className="size-4 shrink-0 cursor-pointer accent-foreground"
              onChange={(event) => update({ [item.key]: event.target.checked })}
              type="checkbox"
            />
          </label>
        ))}
      </div>

      <div className="flex justify-end">
        <Button
          className="gap-1.5 text-xs"
          onClick={reset}
          size="sm"
          type="button"
          variant="ghost"
        >
          <RotateCcwIcon className="size-3.5" />
          <span>Réinitialiser les réglages vocaux</span>
        </Button>
      </div>
    </div>
  );
}
