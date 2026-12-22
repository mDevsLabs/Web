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
import { type FormEvent, useState } from "react";
import { createPortal } from "react-dom";
import { VoiceConversationPanel } from "@/components/voice/voice-conversation-panel";
import { VoiceOrb } from "@/components/voice/voice-orb";
import { VoiceSettingsPanel } from "@/components/voice/voice-settings-panel";
import { cn } from "@/lib/utils";
import { useVoicePreferences } from "@/lib/voice/preferences";
import {
  useVoiceCall,
  type VoiceStreamParams,
  type VoiceTurnEntry,
} from "@/lib/voice/use-voice-call";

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

function KeyboardSvg({ className }: { className?: string }) {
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
      <rect height="14" rx="2.5" width="20" x="2" y="5" />
      <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M7 13h.01M11 13h.01M15 13h.01M8 16h8" />
    </svg>
  );
}

function SendSvg({ className }: { className?: string }) {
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
      <path d="m22 2-7 20-4-9-9-4Z" />
      <path d="M22 2 11 13" />
    </svg>
  );
}

export type VoiceCallOverlayProps = {
  brandLabel?: string;
  onCallEnd?: (transcript: VoiceTurnEntry[]) => Promise<void> | void;
  onClose: () => void;
  open: boolean;
  streamReply: (params: VoiceStreamParams) => Promise<string>;
  title?: string;
};

/**
 * Interface plein écran d'appel vocal temps réel (zéro WebGPU).
 * Affiche l'aura centrale réactive et la conversation intégrale en bulles
 * scrollables, isolée du fil écrit actif.
 */
export function VoiceCallOverlay({
  brandLabel = "mAI Voice",
  open,
  title = "mAI",
  streamReply,
  onCallEnd,
  onClose,
}: VoiceCallOverlayProps) {
  const { preferences } = useVoicePreferences();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [textOpen, setTextOpen] = useState(false);
  const [textDraft, setTextDraft] = useState("");

  const voice = useVoiceCall({
    onCallEnd,
    open,
    preferences,
    streamReply,
  });

  if (!open || typeof document === "undefined") {
    return null;
  }

  const handleHangUp = async () => {
    await voice.hangUp();
    onClose();
  };

  const handleSendText = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const cleaned = textDraft.trim();
    if (!cleaned) {
      return;
    }
    voice.sendTextMessage(cleaned);
    setTextDraft("");
  };

  const overlay = (
    <div
      aria-label={`Appel vocal avec ${title}`}
      aria-modal="true"
      className="fixed inset-0 z-50 flex flex-col justify-between overflow-hidden bg-gradient-to-br from-white/95 via-slate-50/92 to-info/10 text-slate-900 backdrop-blur-2xl"
      onKeyDown={(event) => {
        // Évite que Enter/Escape fuitent vers le compositeur parent.
        event.stopPropagation();
      }}
      onSubmit={(event) => {
        // Évite qu'un submit interne ne remonte vers `<PromptInput>`.
        event.stopPropagation();
      }}
      role="dialog"
    >
      {/* En-tête translucide */}
      <header className="flex items-center justify-between px-5 py-4 sm:px-8">
        <div className="flex flex-col">
          <span className="text-sm font-semibold tracking-tight text-slate-900">
            Appel vocal · {title}
          </span>
          <span className="text-[11px] font-medium text-slate-500">
            {brandLabel} · {voice.activeVoiceLabel}
          </span>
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

      {/* Centre : Aura liquide + conversation scrollable en bulles */}
      <main className="relative flex flex-1 flex-col items-center justify-center gap-6 overflow-hidden px-4 sm:px-6">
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
          <div className="max-w-md rounded-2xl border border-warning/40 bg-white/80 px-4 py-2.5 text-center text-xs font-medium text-slate-700 shadow-xs backdrop-blur-xl">
            {voice.errorMessage}
          </div>
        ) : null}

        {voice.showSubtitles ? (
          <VoiceConversationPanel
            isThinking={voice.callState === "thinking"}
            liveUserText={voice.liveUserText}
            messages={voice.transcript}
          />
        ) : null}

        {/* Tiroir rapide Paramètres mAI Voice */}
        {settingsOpen ? (
          <aside className="absolute right-4 top-2 z-20 max-h-[68vh] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-3xl border border-white/80 bg-white/88 p-5 shadow-xl backdrop-blur-2xl sm:right-8">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Paramètres {brandLabel}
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

      {/* Barre flottante de saisie texte + contrôles */}
      <footer className="flex flex-col items-center gap-3 px-4 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-3">
        {textOpen ? (
          <form
            aria-label="Envoyer un message texte en mode vocal"
            className="flex w-full max-w-lg items-center gap-2 rounded-full border border-white/80 bg-white/85 p-1.5 pl-4 shadow-lg backdrop-blur-2xl focus-within:ring-2 focus-within:ring-slate-300/60"
            onSubmit={handleSendText}
          >
            <input
              aria-label="Message texte pour réponse vocale"
              autoFocus
              className="min-w-0 flex-1 border-0 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-500 focus:outline-none focus-visible:outline-none focus-visible:ring-0"
              onChange={(event) => setTextDraft(event.target.value)}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === "Escape") {
                  event.preventDefault();
                  setTextOpen(false);
                }
              }}
              placeholder="Écrivez un message… l'IA vous répondra à voix haute"
              type="text"
              value={textDraft}
            />
            <button
              aria-label="Envoyer le message texte"
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white transition-all hover:bg-slate-800 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
              disabled={!textDraft.trim()}
              title="Envoyer"
              type="submit"
            >
              <SendSvg className="size-4" />
            </button>
          </form>
        ) : null}

        <div className="flex items-center gap-2 rounded-full border border-white/80 bg-white/75 p-2 shadow-lg backdrop-blur-2xl sm:gap-3">
          <button
            aria-expanded={textOpen}
            aria-label={
              textOpen ? "Masquer la saisie texte" : "Envoyer un message texte"
            }
            className={cn(
              "flex size-12 items-center justify-center rounded-full transition-all active:scale-95",
              textOpen
                ? "bg-slate-900 text-white"
                : "bg-white/85 text-slate-800 hover:bg-white"
            )}
            onClick={() => setTextOpen((prev) => !prev)}
            title={
              textOpen
                ? "Masquer la saisie texte"
                : "Écrire un message (réponse vocale)"
            }
            type="button"
          >
            <KeyboardSvg className="size-5" />
          </button>

          <button
            aria-label={voice.micMuted ? "Activer le micro" : "Couper le micro"}
            className={cn(
              "flex size-12 items-center justify-center rounded-full transition-all active:scale-95",
              voice.micMuted
                ? "bg-slate-900 text-white"
                : "bg-white/85 text-slate-800 hover:bg-white"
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
                : "bg-white/85 text-slate-800 hover:bg-white"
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
                : "Couper la voix de l'IA (bulles seules)"
            }
            className={cn(
              "flex size-12 items-center justify-center rounded-full transition-all active:scale-95",
              voice.aiMuted
                ? "bg-slate-900 text-white"
                : "bg-white/85 text-slate-800 hover:bg-white"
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
                ? "Masquer la conversation"
                : "Afficher la conversation"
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
                ? "Masquer la conversation"
                : "Afficher la conversation"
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

  return createPortal(overlay, document.body);
}
