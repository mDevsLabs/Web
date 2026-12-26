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
 * Aura centrale liquide et réactive pour mAI Voice (100 % CSS GPU, zéro WebGPU).
 *
 * Pilotée directement à 60 FPS via quatre variables CSS mises à jour sur
 * `orbRef.current` : `--voice-level`, `--voice-low`, `--voice-mid`, `--voice-high`.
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
    "--voice-high": "0",
    "--voice-level": "0",
    "--voice-low": "0",
    "--voice-mid": "0",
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
          "mai-voice-orb group relative flex size-48 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent outline-none transition-transform duration-300 focus-visible:ring-4 focus-visible:ring-info/30 active:scale-95 sm:size-60",
          state === "paused" && "opacity-65 grayscale-[0.28]"
        )}
        data-voice-state={state}
        onClick={onClick}
        ref={orbRef}
        style={initialStyle}
        type="button"
      >
        {/* Ondes concentriques de parole (visibles et rythmées quand l'IA parle ou écoute fort) */}
        <span
          aria-hidden="true"
          className="mai-voice-ripple mai-voice-ripple-1"
        />
        <span
          aria-hidden="true"
          className="mai-voice-ripple mai-voice-ripple-2"
        />

        {/* Halos organiques multi-bandes */}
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

        {/* Sphère principale liquide irisée */}
        <span aria-hidden="true" className="mai-voice-orb-core">
          <span className="mai-voice-orb-wave mai-voice-orb-wave-a" />
          <span className="mai-voice-orb-wave mai-voice-orb-wave-b" />
          <span className="mai-voice-orb-caustics" />
          <span className="mai-voice-orb-gloss" />
          <span className="mai-voice-orb-rim" />
        </span>

        {/* Barres vocales discrètes au centre pendant la parole */}
        <span aria-hidden="true" className="mai-voice-bars">
          <span className="mai-voice-bar mai-voice-bar-1" />
          <span className="mai-voice-bar mai-voice-bar-2" />
          <span className="mai-voice-bar mai-voice-bar-3" />
          <span className="mai-voice-bar mai-voice-bar-4" />
        </span>
      </button>

      <div className="flex flex-col items-center gap-1 text-center">
        <span
          className={cn(
            "inline-flex items-center gap-2 rounded-full border border-white/70 bg-white/65 px-3.5 py-1 text-xs font-medium tracking-wide text-slate-800 shadow-xs backdrop-blur-xl",
            state === "thinking" && "animate-pulse"
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 rounded-full transition-colors",
              state === "listening" && "bg-info",
              state === "speaking" && "bg-success",
              state === "thinking" && "bg-warning",
              state === "connecting" && "animate-pulse bg-slate-400",
              state === "paused" && "bg-slate-400"
            )}
          />
          {STATE_LABELS[state]}
        </span>
      </div>
    </div>
  );
}
