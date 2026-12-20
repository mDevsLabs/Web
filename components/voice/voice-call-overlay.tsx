"use client";

import {
  MicIcon,
  MicOffIcon,
  PauseIcon,
  PlayIcon,
  SettingsIcon,
  Volume2Icon,
  VolumeXIcon,
  XIcon,
} from "@mdevs/icons";

function SubtitlesSvg({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.85}
      viewBox="0 0 24 24"
    >
      <rect height="14" rx="3" width="18" x="3" y="5" />
      <path d="M7 12h4M13 12h4M7 16h6" />
    </svg>
  );
}

function HangUpSvg({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.9}
      viewBox="0 0 24 24"
    >
      <path d="M3 14.5c5.2-4.7 12.8-4.7 18 0" />
      <path d="M3 14.5v2.2c0 .7.5 1.3 1.2 1.4l2.8.4c.7.1 1.4-.4 1.6-1.1l.4-1.7M21 14.5v2.2c0 .7-.5 1.3-1.2 1.4l-2.8.4c-.7.1-1.4-.4-1.6-1.1l-.4-1.7" />
    </svg>
  );
}

import { useState } from "react";
import { VoiceOrb } from "@/components/voice/voice-orb";
import { VoiceSettingsPanel } from "@/components/voice/voice-settings-panel";
import { cn } from "@/lib/utils";
import { useVoicePreferences } from "@/lib/voice/preferences";
import {
  useVoiceCall,
  type VoiceStreamParams,
  type VoiceTurnEntry,
} from "@/lib/voice/use-voice-call";

export type VoiceCallOverlayProps = {
  onCallEnd?: (transcript: VoiceTurnEntry[]) => Promise<void> | void;
  onClose: () => void;
  open: boolean;
  streamReply: (params: VoiceStreamParams) => Promise<string>;
  title?: string;
};

/**
 * Interface plein écran d'appel vocal temps réel (Liquid Glass thème clair).
 * Conçue pour être chargée dynamiquement avec `ssr: false` depuis mAI Chat et May.
 */
export function VoiceCallOverlay({
  open,
  title = "mAI",
  streamReply,
  onCallEnd,
  onClose,
}: VoiceCallOverlayProps) {
  const { preferences } = useVoicePreferences();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const voice = useVoiceCall({
    onCallEnd,
    open,
    preferences,
    streamReply,
  });

  if (!open) {
    return null;
  }

  const handleHangUp = async () => {
    await voice.hangUp();
    onClose();
  };

  const engineBadge = (() => {
    if (
      preferences.engine === "browser" ||
      voice.ttsStatus.status === "browser"
    ) {
      return "Voix système";
    }
    if (voice.ttsStatus.status === "loading") {
      return voice.ttsStatus.progress
        ? `Chargement voix ${voice.ttsStatus.progress}%`
        : "Chargement voix locale…";
    }
    if (voice.ttsStatus.status === "ready") {
      return voice.ttsStatus.device === "webgpu"
        ? "Kokoro · WebGPU"
        : "Kokoro · WASM";
    }
    if (voice.ttsStatus.status === "error") {
      return "Secours système";
    }
    return "Voix locale";
  })();

  return (
    <div
      aria-label={`Appel vocal avec ${title}`}
      aria-modal="true"
      className="fixed inset-0 z-50 flex flex-col justify-between overflow-hidden bg-gradient-to-br from-white/95 via-slate-50/92 to-info/10 text-slate-900 backdrop-blur-2xl"
      role="dialog"
    >
      {/* En-tête translucide */}
      <header className="flex items-center justify-between px-5 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <div className="flex flex-col">
            <span className="text-sm font-semibold tracking-tight text-slate-900">
              Appel vocal · {title}
            </span>
            <span className="text-[11px] font-medium text-slate-500">
              {engineBadge}
            </span>
          </div>
        </div>

        <button
          aria-label="Réglages vocaux"
          className={cn(
            "inline-flex h-9 items-center gap-1.5 rounded-full border border-white/70 bg-white/65 px-3.5 text-xs font-medium text-slate-700 shadow-xs backdrop-blur-xl transition-colors hover:bg-white/90",
            settingsOpen && "bg-slate-900 text-white hover:bg-slate-800"
          )}
          onClick={() => setSettingsOpen((prev) => !prev)}
          type="button"
        >
          <SettingsIcon className="size-3.5" />
          <span className="hidden sm:inline">Voix</span>
        </button>
      </header>

      {/* Centre : Orbe fluide + sous-titres 3 lignes */}
      <main className="relative flex flex-1 flex-col items-center justify-center gap-8 px-6">
        <VoiceOrb
          onClick={() => {
            if (
              voice.callState === "speaking" ||
              voice.callState === "thinking"
            ) {
              voice.interrupt("listening");
            } else if (voice.paused) {
              voice.togglePause();
            }
          }}
          orbRef={voice.orbRef}
          state={voice.callState}
        />

        {voice.errorMessage ? (
          <div className="max-w-md rounded-2xl border border-warning/40 bg-white/75 px-4 py-2.5 text-center text-xs font-medium text-slate-700 shadow-xs backdrop-blur-xl">
            {voice.errorMessage}
          </div>
        ) : null}

        {voice.showSubtitles ? (
          <div className="w-full max-w-xl rounded-2xl border border-white/70 bg-white/60 px-5 py-3.5 text-center shadow-sm backdrop-blur-xl">
            <p className="line-clamp-1 min-h-[1.25rem] text-xs font-medium text-slate-500">
              {voice.userSubtitle || "Parlez naturellement…"}
            </p>
            <p className="mt-1.5 line-clamp-3 min-h-[1.5rem] text-sm font-medium leading-relaxed text-slate-900">
              {voice.aiSubtitle ||
                (voice.callState === "thinking" ? "Réflexion en cours…" : "")}
            </p>
          </div>
        ) : null}

        {/* Tiroir rapide Paramètres Voix pendant le lancement ou l'appel */}
        {settingsOpen ? (
          <aside className="absolute right-4 top-2 z-20 max-h-[68vh] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-3xl border border-white/80 bg-white/85 p-5 shadow-xl backdrop-blur-2xl sm:right-8">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Paramètres Voix
              </h2>
              <button
                aria-label="Fermer les réglages vocaux"
                className="rounded-full p-1 text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900"
                onClick={() => setSettingsOpen(false)}
                type="button"
              >
                <XIcon className="size-4" />
              </button>
            </div>
            <VoiceSettingsPanel compact />
          </aside>
        ) : null}
      </main>

      {/* Barre flottante de contrôles essentiels */}
      <footer className="flex justify-center px-4 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-4">
        <div className="flex items-center gap-2 rounded-full border border-white/80 bg-white/70 p-2 shadow-lg backdrop-blur-2xl sm:gap-3">
          <button
            aria-label={voice.micMuted ? "Activer le micro" : "Couper le micro"}
            className={cn(
              "flex size-12 items-center justify-center rounded-full transition-all active:scale-95",
              voice.micMuted
                ? "bg-slate-900 text-white"
                : "bg-white/80 text-slate-800 hover:bg-white"
            )}
            onClick={voice.toggleMicMute}
            title={voice.micMuted ? "Activer le micro" : "Couper le micro"}
            type="button"
          >
            {voice.micMuted ? (
              <MicOffIcon className="size-5" />
            ) : (
              <MicIcon className="size-5" />
            )}
          </button>

          <button
            aria-label={voice.paused ? "Reprendre l'appel" : "Mettre en pause"}
            className={cn(
              "flex size-12 items-center justify-center rounded-full transition-all active:scale-95",
              voice.paused
                ? "bg-warning text-white"
                : "bg-white/80 text-slate-800 hover:bg-white"
            )}
            onClick={voice.togglePause}
            title={voice.paused ? "Reprendre l'appel" : "Mettre en pause"}
            type="button"
          >
            {voice.paused ? (
              <PlayIcon className="size-5" />
            ) : (
              <PauseIcon className="size-5" />
            )}
          </button>

          <button
            aria-label={
              voice.aiMuted
                ? "Activer la voix de l'IA"
                : "Couper la voix de l'IA (sous-titres seuls)"
            }
            className={cn(
              "flex size-12 items-center justify-center rounded-full transition-all active:scale-95",
              voice.aiMuted
                ? "bg-slate-900 text-white"
                : "bg-white/80 text-slate-800 hover:bg-white"
            )}
            onClick={voice.toggleAiMute}
            title={
              voice.aiMuted
                ? "Activer la voix de l'IA"
                : "Couper la voix de l'IA"
            }
            type="button"
          >
            {voice.aiMuted ? (
              <VolumeXIcon className="size-5" />
            ) : (
              <Volume2Icon className="size-5" />
            )}
          </button>

          <button
            aria-label={
              voice.showSubtitles
                ? "Masquer les sous-titres"
                : "Afficher les sous-titres"
            }
            className={cn(
              "flex size-12 items-center justify-center rounded-full transition-all active:scale-95",
              voice.showSubtitles
                ? "bg-white text-slate-900 ring-1 ring-slate-200"
                : "bg-white/50 text-slate-500 hover:bg-white/80"
            )}
            onClick={() => voice.setShowSubtitles((prev) => !prev)}
            title={
              voice.showSubtitles
                ? "Masquer les sous-titres"
                : "Afficher les sous-titres"
            }
            type="button"
          >
            <SubtitlesSvg className="size-5" />
          </button>

          <button
            aria-label="Raccrocher"
            className="flex size-12 items-center justify-center rounded-full bg-destructive text-white shadow-md transition-all hover:opacity-90 active:scale-95"
            onClick={() => void handleHangUp()}
            title="Raccrocher"
            type="button"
          >
            <HangUpSvg className="size-5" />
          </button>
        </div>
      </footer>
    </div>
  );
}
