"use client";

import { useEffect, useRef, useState } from "react";
import type { RgbTuple } from "@/lib/music/cover-color";
import type { MusicVisualizerMode } from "@/lib/music/types";
import { useEconomy } from "@/lib/resources/economy";
import { cn } from "@/lib/utils";

/**
 * Mini-barres d'égaliseur (3 barres) indiquant qu'un titre est en cours de
 * lecture. Respecte automatiquement `useEconomy()` et `prefers-reduced-motion`.
 */
export function MusicPlayingBars({
  className,
  isPlaying,
}: {
  className?: string;
  isPlaying: boolean;
}) {
  const { isEconomy } = useEconomy();
  const animate = isPlaying && !isEconomy;

  return (
    <span
      aria-hidden="true"
      className={cn("inline-flex h-3 items-end gap-[2px] text-info", className)}
    >
      <span
        className={cn(
          "h-full w-[2.5px] rounded-full bg-current transition-transform",
          animate ? "music-eq-bar" : "scale-y-[0.35]"
        )}
        style={animate ? { animationDelay: "0ms" } : undefined}
      />
      <span
        className={cn(
          "h-full w-[2.5px] rounded-full bg-current transition-transform",
          animate ? "music-eq-bar" : "scale-y-[0.7]"
        )}
        style={animate ? { animationDelay: "220ms" } : undefined}
      />
      <span
        className={cn(
          "h-full w-[2.5px] rounded-full bg-current transition-transform",
          animate ? "music-eq-bar" : "scale-y-[0.45]"
        )}
        style={animate ? { animationDelay: "440ms" } : undefined}
      />
    </span>
  );
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  return reduced;
}

/**
 * Visualiseur audio temps réel (barres spectrales, forme d'onde ou halo
 * circulaire) alimenté par l'AnalyserNode du graphe Web Audio.
 * Coupe la boucle `requestAnimationFrame` dès que la lecture est en pause,
 * en mode économie ou lorsque `prefers-reduced-motion` est actif.
 */
export function MusicAudioVisualizer({
  accentRgb,
  className,
  isPlaying,
  mode,
  readFrequencyData,
  readWaveformData,
}: {
  accentRgb: RgbTuple | null;
  className?: string;
  isPlaying: boolean;
  mode: MusicVisualizerMode;
  readFrequencyData: (target: Uint8Array<ArrayBuffer>) => boolean;
  readWaveformData: (target: Uint8Array<ArrayBuffer>) => boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { isEconomy } = useEconomy();
  const prefersReducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (mode === "off") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const freqBuffer = new Uint8Array(new ArrayBuffer(64));
    const waveBuffer = new Uint8Array(new ArrayBuffer(128));
    let rafId = 0;
    let phase = 0;

    const resolveStrokeColors = () => {
      const style = window.getComputedStyle(canvas);
      const fg = style.color || "rgb(148, 163, 184)";
      if (accentRgb) {
        const [r, g, b] = accentRgb;
        return {
          primary: `rgba(${r}, ${g}, ${b}, 0.88)`,
          soft: `rgba(${r}, ${g}, ${b}, 0.24)`,
        };
      }
      return {
        primary: fg,
        soft: "rgba(148, 163, 184, 0.25)",
      };
    };

    const drawFrame = (live: boolean) => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width <= 0 || height <= 0) return;

      const targetW = Math.floor(width * dpr);
      const targetH = Math.floor(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const { primary, soft } = resolveStrokeColors();
      const hasFreq = live && readFrequencyData(freqBuffer);
      const hasWave = live && readWaveformData(waveBuffer);

      let freqEnergy = 0;
      if (hasFreq) {
        for (let i = 0; i < 32; i += 1) {
          freqEnergy += freqBuffer[i];
        }
      }
      const useFallbackMotion = live && (!hasFreq || freqEnergy < 8);
      phase += live ? 0.065 : 0;

      if (mode === "bars") {
        const barCount = 28;
        const gap = 3;
        const barWidth = Math.max(2, (width - gap * (barCount - 1)) / barCount);

        for (let i = 0; i < barCount; i += 1) {
          let level = 0.14;
          if (live) {
            if (useFallbackMotion) {
              level =
                0.22 +
                0.48 *
                  Math.abs(Math.sin(phase + i * 0.34)) *
                  (0.65 + 0.35 * Math.cos(phase * 0.6 + i * 0.18));
            } else {
              const bin = Math.min(freqBuffer.length - 1, Math.floor(i * 1.4));
              level = Math.max(0.1, freqBuffer[bin] / 255);
            }
          } else {
            level = 0.12 + 0.08 * Math.sin(i * 0.55);
          }

          const barH = Math.max(3, level * (height - 4));
          const x = i * (barWidth + gap);
          const y = height - barH;
          ctx.fillStyle = live ? primary : soft;
          ctx.beginPath();
          ctx.roundRect(x, y, barWidth, barH, Math.min(3, barWidth / 2));
          ctx.fill();
        }
      } else if (mode === "wave") {
        ctx.lineWidth = 2;
        ctx.strokeStyle = live ? primary : soft;
        ctx.beginPath();
        const points = 64;
        for (let i = 0; i < points; i += 1) {
          const x = (i / (points - 1)) * width;
          let norm = 0;
          if (live) {
            if (hasWave && !useFallbackMotion) {
              const idx = Math.floor((i / points) * waveBuffer.length);
              norm = (waveBuffer[idx] - 128) / 128;
            } else {
              const env = Math.sin((i / (points - 1)) * Math.PI);
              norm =
                env *
                0.55 *
                Math.sin(phase * 1.6 + i * 0.25) *
                Math.cos(phase * 0.5 + i * 0.08);
            }
          }
          const y = height / 2 + norm * (height * 0.42);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else if (mode === "halo") {
        const cx = width / 2;
        const cy = height / 2;
        const baseRadius = Math.min(width, height) * 0.28;
        const avg = live
          ? useFallbackMotion
            ? 0.35 + 0.22 * Math.sin(phase)
            : freqEnergy / (32 * 255)
          : 0.08;

        for (let ring = 0; ring < 3; ring += 1) {
          const radius = baseRadius + ring * 7 + avg * (12 + ring * 5);
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(4, radius), 0, Math.PI * 2);
          ctx.strokeStyle = ring === 0 && live ? primary : soft;
          ctx.lineWidth = ring === 0 ? 2.2 : 1.3;
          ctx.stroke();
        }
      }

      ctx.restore();
    };

    const shouldAnimate = isPlaying && !isEconomy && !prefersReducedMotion;
    if (!shouldAnimate) {
      drawFrame(false);
      return;
    }

    const tick = () => {
      drawFrame(true);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [
    accentRgb,
    isEconomy,
    isPlaying,
    mode,
    prefersReducedMotion,
    readFrequencyData,
    readWaveformData,
  ]);

  if (mode === "off") {
    return null;
  }

  return (
    <canvas
      aria-hidden="true"
      className={cn(
        "block h-12 w-full rounded-xl border border-border/40 bg-background/40 text-foreground/80",
        className
      )}
      ref={canvasRef}
    />
  );
}
