"use client";

import type { CSSProperties, RefObject } from "react";
import { cn } from "@/lib/utils";

export type VoiceCallState =
  "connecting" | "listening" | "thinking" | "speaking" | "paused";

const STATE_LABELS: Record<VoiceCallState, string> = {
  connecting: "Connexion…",
  listening: "À l'écoute",
  paused: "En pause",
  speaking: "Appuyez pour interrompre",
  thinking: "Réflexion…",
};

/**
 * Orbe fluide Liquid Glass inspirée de la bulle irisée (halos bleu, corail,
 * or et émeraude).
 *
 * Performance : la pulsation et l'énergie audio sont pilotées par la variable
 * CSS `--voice-level` (0..1) mise à jour directement sur `orbRef.current` via
 * `requestAnimationFrame` — aucun re-rendu React à 60 FPS.
 */
export function VoiceOrb({
  orbRef,
  onClick,
  state,
}: {
  onClick: () => void;
  orbRef: RefObject<HTMLButtonElement | null>;
  state: VoiceCallState;
}) {
  const initialStyle = {
    "--voice-level": "0",
  } as CSSProperties;

  return (
    <div className="flex flex-col items-center gap-5 select-none">
      <button
        aria-label={
          state === "speaking"
            ? "Interrompre la voix de l'IA"
            : STATE_LABELS[state]
        }
        className={cn(
          "mai-voice-orb group relative flex size-52 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent outline-none transition-transform duration-300 focus-visible:ring-4 focus-visible:ring-info/30 active:scale-95 sm:size-64",
          state === "paused" && "opacity-65 grayscale-[0.25]"
        )}
        data-voice-state={state}
        onClick={onClick}
        ref={orbRef}
        style={initialStyle}
        type="button"
      >
        {/* Halos prismatiques fluides en arrière-plan */}
        <span
          aria-hidden="true"
          className="mai-voice-orb-halo mai-voice-orb-halo-1"
        />
        <span
          aria-hidden="true"
          className="mai-voice-orb-halo mai-voice-orb-halo-2"
        />
        <span
          aria-hidden="true"
          className="mai-voice-orb-halo mai-voice-orb-halo-3"
        />

        {/* Sphère principale Liquid Glass irisée */}
        <span aria-hidden="true" className="mai-voice-orb-core">
          <span className="mai-voice-orb-caustics" />
          <span className="mai-voice-orb-gloss" />
          <span className="mai-voice-orb-rim" />
        </span>
      </button>

      <div className="flex flex-col items-center gap-1 text-center">
        <span
          className={cn(
            "inline-flex items-center gap-2 rounded-full border border-white/60 bg-white/55 px-3.5 py-1 text-xs font-medium tracking-wide text-slate-800 shadow-xs backdrop-blur-xl",
            state === "thinking" && "animate-pulse"
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 rounded-full",
              state === "listening" && "bg-info",
              state === "speaking" && "bg-success",
              state === "thinking" && "bg-warning",
              state === "connecting" && "bg-slate-400 animate-pulse",
              state === "paused" && "bg-slate-400"
            )}
          />
          {STATE_LABELS[state]}
        </span>
      </div>
    </div>
  );
}
