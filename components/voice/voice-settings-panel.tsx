"use client";

import { RotateCcwIcon, Volume2Icon } from "@mdevs/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  KOKORO_VOICES,
  useVoicePreferences,
  type VoiceBargeInSensitivity,
  type VoiceEnginePreference,
} from "@/lib/voice/preferences";
import { speakWithBrowserSynthesis } from "@/lib/voice/tts-client";

const ENGINE_OPTIONS: readonly {
  id: VoiceEnginePreference;
  label: string;
  hint: string;
}[] = [
  { hint: "WebGPU si dispo, sinon WASM", id: "auto", label: "Automatique" },
  { hint: "Plus rapide (GPU navigateur)", id: "webgpu", label: "WebGPU" },
  { hint: "Compatible partout (CPU)", id: "wasm", label: "WASM" },
  { hint: "0 Mo téléchargés (instantané)", id: "browser", label: "Système" },
];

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
 * Panneau de réglages Voix partagé entre :
 * - Paramètres → Voix (`components/settings/voice-tab.tsx`),
 * - May (panneau latéral / tiroir Voix),
 * - L'écran d'appel vocal (au lancement et pendant l'appel).
 */
export function VoiceSettingsPanel({
  compact = false,
  className,
}: {
  className?: string;
  compact?: boolean;
}) {
  const { preferences, reset, update } = useVoicePreferences();

  const handleTestVoice = () => {
    speakWithBrowserSynthesis({
      speed: preferences.speed,
      text: "Bonjour, je suis prête pour notre appel vocal en temps réel.",
    });
  };

  return (
    <div
      className={cn("flex flex-col", compact ? "gap-4" : "gap-5", className)}
    >
      {/* Voix principale */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label
            className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            htmlFor="voice-select"
          >
            Voix de synthèse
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
          onChange={(event) => update({ voiceId: event.target.value })}
          value={preferences.voiceId}
        >
          {KOKORO_VOICES.map((voice) => (
            <option key={voice.id} value={voice.id}>
              {voice.label} — {voice.description}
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
          min={0.75}
          onChange={(event) =>
            update({ speed: Number.parseFloat(event.target.value) })
          }
          step={0.05}
          type="range"
          value={preferences.speed}
        />
        <div className="flex justify-between text-[11px] text-muted-foreground">
          <span>Lent (0.75×)</span>
          <span>Normal (1.00×)</span>
          <span>Rapide (1.50×)</span>
        </div>
      </div>

      {/* Moteur audio local */}
      <div className="space-y-2">
        <span className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Moteur vocal (local 0 €)
        </span>
        <div
          className={cn(
            "grid gap-1.5",
            compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"
          )}
        >
          {ENGINE_OPTIONS.map((option) => (
            <button
              className="chip flex flex-col items-start gap-0.5 px-3 py-2 text-left"
              data-active={preferences.engine === option.id ? "true" : "false"}
              key={option.id}
              onClick={() => update({ engine: option.id })}
              type="button"
            >
              <span className="text-xs font-semibold">{option.label}</span>
              <span className="text-[10px] opacity-75">{option.hint}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Interruption automatique (Barge-in) */}
      <div className="space-y-2">
        <span className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Sensibilité d'interruption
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
            description: "Affiche les sous-titres double sens dès l'appel.",
            key: "showSubtitles" as const,
            label: "Sous-titres affichés au lancement",
          },
          {
            checked: preferences.startAiMuted,
            description: "Lit uniquement les sous-titres (économise CPU/GPU).",
            key: "startAiMuted" as const,
            label: "Démarrer avec la voix IA coupée",
          },
          {
            checked: preferences.saveTranscript,
            description:
              "Ajoute automatiquement l'échange au fil écrit au raccrocher.",
            key: "saveTranscript" as const,
            label: "Enregistrer la transcription",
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
