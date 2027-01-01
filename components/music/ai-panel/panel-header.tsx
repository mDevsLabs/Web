"use client";

import {
  HistoryIcon,
  ListMusicIcon,
  MessageSquarePlusIcon,
  MusicIcon,
  PauseIcon,
  PlayIcon,
  RepeatIcon,
  ShuffleIcon,
  SkipForwardIcon,
  SparklesIcon,
  XIcon,
} from "@mdevs/icons";
import { Button } from "@/components/ui/button";
import type { MusicRepeatMode, MusicTrackDTO } from "@/lib/music/types";
import { cn } from "@/lib/utils";

/**
 * En-tête et bandeau de contexte actif (piste/playlist en cours et commandes rapides) du panneau mAI Music.
 */
export function MusicAiPanelHeader({
  activePlaylistId,
  currentTrack,
  cycleRepeatMode,
  historyOpen,
  isPlaying,
  isShuffle,
  nextTrack,
  onClose,
  onNewThread,
  onToggleHistory,
  repeatMode,
  togglePlay,
  toggleShuffle,
}: {
  activePlaylistId: string | null;
  currentTrack: MusicTrackDTO | null;
  cycleRepeatMode: () => void;
  historyOpen: boolean;
  isPlaying: boolean;
  isShuffle: boolean;
  nextTrack: () => void;
  onClose: () => void;
  onNewThread: () => void;
  onToggleHistory: () => void;
  repeatMode: MusicRepeatMode;
  togglePlay: () => void;
  toggleShuffle: () => void;
}) {
  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3.5 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <SparklesIcon className="size-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight">mAI</p>
            <p className="truncate text-[11px] text-muted-foreground">
              Playlists, mix &amp; lecteur
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            aria-label="Historique mAI"
            aria-pressed={historyOpen}
            onClick={onToggleHistory}
            size="icon-sm"
            title="Historique"
            type="button"
            variant={historyOpen ? "secondary" : "ghost"}
          >
            <HistoryIcon className="size-3.5" />
          </Button>
          <Button
            aria-label="Nouvelle discussion"
            onClick={onNewThread}
            size="icon-sm"
            title="Nouvelle discussion"
            type="button"
            variant="ghost"
          >
            <MessageSquarePlusIcon className="size-3.5" />
          </Button>
          <Button
            aria-label="Fermer mAI"
            onClick={onClose}
            size="icon-sm"
            title="Fermer"
            type="button"
            variant="ghost"
          >
            <XIcon className="size-4" />
          </Button>
        </div>
      </div>

      {currentTrack || activePlaylistId ? (
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-border/40 bg-background/40 px-3.5 py-2 text-[11px] text-muted-foreground">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {currentTrack ? (
              <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-border/50 bg-background/80 px-2 py-0.5">
                <MusicIcon className="size-3 shrink-0 text-info" />
                <span className="truncate">
                  <strong className="text-foreground">
                    {currentTrack.title}
                  </strong>
                </span>
              </span>
            ) : null}
            {activePlaylistId ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-border/50 bg-background/80 px-2 py-0.5">
                <ListMusicIcon className="size-3 shrink-0 text-info" />
                <span>Playlist ouverte</span>
              </span>
            ) : null}
          </div>

          {currentTrack ? (
            <div className="flex shrink-0 items-center gap-0.5">
              <Button
                aria-label={isPlaying ? "Mettre en pause" : "Lire"}
                onClick={togglePlay}
                size="icon-sm"
                title={isPlaying ? "Pause" : "Lire"}
                type="button"
                variant="ghost"
              >
                {isPlaying ? (
                  <PauseIcon className="size-3.5" />
                ) : (
                  <PlayIcon className="size-3.5" />
                )}
              </Button>
              <Button
                aria-label="Piste suivante"
                onClick={nextTrack}
                size="icon-sm"
                title="Suivant"
                type="button"
                variant="ghost"
              >
                <SkipForwardIcon className="size-3.5" />
              </Button>
              <Button
                aria-label="Lecture aléatoire"
                onClick={toggleShuffle}
                size="icon-sm"
                title={isShuffle ? "Aléatoire actif" : "Aléatoire désactivé"}
                type="button"
                variant="ghost"
              >
                <ShuffleIcon
                  className={cn("size-3.5", isShuffle ? "text-info" : "")}
                />
              </Button>
              <Button
                aria-label="Mode boucle"
                onClick={cycleRepeatMode}
                size="icon-sm"
                title={`Boucle : ${repeatMode === "one" ? "1 titre" : repeatMode === "all" ? "file" : "non"}`}
                type="button"
                variant="ghost"
              >
                <RepeatIcon
                  className={cn(
                    "size-3.5",
                    repeatMode === "off" ? "" : "text-info"
                  )}
                />
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
