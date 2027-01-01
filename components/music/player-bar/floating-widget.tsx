"use client";

import {
  ChevronDownIcon,
  ChevronUpIcon,
  GripVerticalIcon,
  HeartIcon,
  ListMusicIcon,
  Loader2Icon,
  Maximize2Icon,
  PauseIcon,
  PlayIcon,
  Repeat1Icon,
  RepeatIcon,
  RotateCcwIcon,
  ShuffleIcon,
  SkipBackIcon,
  SkipForwardIcon,
  XIcon,
} from "@mdevs/icons";
import Link from "next/link";
import type {
  CSSProperties,
  HTMLAttributes,
  ReactNode,
  RefObject,
} from "react";
import { MusicArtwork } from "@/components/music/music-artwork";
import { MusicBrandLogo } from "@/components/music/music-brand-logo";
import { MusicPlayingBars } from "@/components/music/music-visualizer";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Slider } from "@/components/ui/slider";
import {
  formatMusicDuration,
  labelForMood,
  type MusicRepeatMode,
  type MusicTrackDTO,
} from "@/lib/music/types";
import { cn } from "@/lib/utils";

/**
 * Widget audio flottant déplaçable affiché hors de `/music*`, en mode pilule
 * réduite ou en carte compacte avec pochette, progression et commandes.
 */
export function FloatingMusicWidget({
  animatedCovers,
  closePlayer,
  currentTime,
  currentTrack,
  cycleRepeatMode,
  dragHandleProps,
  duration,
  floatingStyle,
  floatingWidgetRef,
  hasCustomPosition,
  isBuffering,
  isDragging,
  isFavorite,
  isMinimized,
  isPlaying,
  isShuffle,
  nextTrack,
  onOpenFullscreen,
  onSetMinimized,
  onToggleFavorite,
  onToggleQueue,
  previousTrack,
  progressPct,
  queueOpen,
  queuePopover,
  repeatLabel,
  repeatMode,
  resetPosition,
  seek,
  togglePlay,
  toggleShuffle,
}: {
  animatedCovers: boolean;
  closePlayer: () => void;
  currentTime: number;
  currentTrack: MusicTrackDTO;
  cycleRepeatMode: () => void;
  dragHandleProps: HTMLAttributes<HTMLButtonElement>;
  duration: number;
  floatingStyle: CSSProperties;
  floatingWidgetRef: RefObject<HTMLDivElement | null>;
  hasCustomPosition: boolean;
  isBuffering: boolean;
  isDragging: boolean;
  isFavorite: boolean;
  isMinimized: boolean;
  isPlaying: boolean;
  isShuffle: boolean;
  nextTrack: () => void;
  onOpenFullscreen: () => void;
  onSetMinimized: (value: boolean) => void;
  onToggleFavorite: () => void;
  onToggleQueue: () => void;
  previousTrack: () => void;
  progressPct: number;
  queueOpen: boolean;
  queuePopover: ReactNode;
  repeatLabel: string;
  repeatMode: MusicRepeatMode;
  resetPosition: () => void;
  seek: (seconds: number) => void;
  togglePlay: () => void;
  toggleShuffle: () => void;
}) {
  if (isMinimized) {
    return (
      <div
        aria-label="Mini-lecteur mAI Music"
        className={cn(
          "fixed right-4 bottom-[calc(env(safe-area-inset-bottom)+1rem)] z-50 flex items-center gap-1.5 rounded-full border border-border/70 bg-card/95 py-1.5 pr-2 pl-1.5 shadow-lg backdrop-blur-md",
          isDragging && "select-none ring-2 ring-ring/50"
        )}
        ref={floatingWidgetRef}
        style={floatingStyle}
      >
        <button
          aria-label="Déplacer le widget lecteur (double-clic pour réinitialiser)"
          className="flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-full text-muted-foreground hover:bg-muted/70 hover:text-foreground active:cursor-grabbing"
          onDoubleClick={resetPosition}
          title="Glisser pour déplacer · Double-clic pour réinitialiser"
          type="button"
          {...dragHandleProps}
        >
          <GripVerticalIcon className="size-3.5" />
        </button>
        <button
          aria-label={isPlaying ? "Mettre en pause" : "Reprendre la lecture"}
          className="relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform hover:scale-105"
          onClick={togglePlay}
          type="button"
        >
          {isBuffering ? (
            <Loader2Icon className="size-3.5 animate-spin" />
          ) : isPlaying ? (
            <PauseIcon className="size-3.5" />
          ) : (
            <PlayIcon className="size-3.5 translate-x-0.5" />
          )}
        </button>
        <button
          className="flex max-w-36 cursor-pointer flex-col text-left"
          onClick={() => onSetMinimized(false)}
          title="Déplier le lecteur"
          type="button"
        >
          <span className="truncate text-xs font-semibold text-foreground">
            {currentTrack.title}
          </span>
          <span className="truncate text-[10px] text-muted-foreground">
            {currentTrack.genre}
          </span>
        </button>
        <Button
          aria-label="Ouvrir en grand écran"
          onClick={onOpenFullscreen}
          size="icon-sm"
          title="Grand écran"
          type="button"
          variant="ghost"
        >
          <Maximize2Icon className="size-3.5" />
        </Button>
        <Button
          aria-label="Déplier le lecteur"
          onClick={() => onSetMinimized(false)}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <ChevronUpIcon className="size-3.5" />
        </Button>
      </div>
    );
  }

  return (
    <div
      aria-label="Lecteur mAI Music"
      className={cn(
        "fixed right-4 bottom-[calc(env(safe-area-inset-bottom)+1rem)] z-50 w-[330px] max-w-[calc(100vw-2rem)]",
        isDragging && "select-none"
      )}
      ref={floatingWidgetRef}
      style={floatingStyle}
    >
      {queuePopover}
      <div
        className={cn(
          "overflow-hidden rounded-2xl border border-border/70 bg-card/95 shadow-xl backdrop-blur-md",
          isDragging && "ring-2 ring-ring/50"
        )}
      >
        <Progress
          className="h-1 w-full rounded-none"
          label="Progression de lecture"
          max={100}
          value={progressPct}
        />
        <div className="space-y-2 p-3">
          <div className="flex items-center gap-2">
            <button
              aria-label="Déplacer le widget des pochettes (double-clic pour réinitialiser)"
              className="flex h-10 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted/70 hover:text-foreground active:cursor-grabbing"
              onDoubleClick={resetPosition}
              title="Glisser pour déplacer le widget · Double-clic pour réinitialiser"
              type="button"
              {...dragHandleProps}
            >
              <GripVerticalIcon className="size-4" />
            </button>
            <button
              aria-label="Ouvrir la musique en grand écran"
              className="shrink-0 cursor-pointer rounded-lg transition-transform hover:scale-105"
              onClick={onOpenFullscreen}
              title="Afficher en grand écran"
              type="button"
            >
              <MusicArtwork
                alt={currentTrack.title}
                animate={animatedCovers}
                className="size-10 shrink-0 rounded-lg"
                gifSrc={currentTrack.coverGifSrc}
                src={currentTrack.coverSrc}
              />
            </button>
            <div className="min-w-0 flex-1">
              <Link
                className="flex items-center gap-1.5 text-xs font-semibold text-foreground hover:underline"
                href="/music"
              >
                <span className="truncate">{currentTrack.title}</span>
                {isPlaying ? (
                  <MusicPlayingBars className="shrink-0" isPlaying />
                ) : null}
              </Link>
              <p className="truncate text-[11px] text-muted-foreground">
                {currentTrack.genre} · {labelForMood(currentTrack.mood)}
              </p>
            </div>
            {hasCustomPosition ? (
              <Button
                aria-label="Réinitialiser la position du widget"
                onClick={resetPosition}
                size="icon-sm"
                title="Replacer dans le coin"
                type="button"
                variant="ghost"
              >
                <RotateCcwIcon className="size-3.5" />
              </Button>
            ) : null}
            <Button
              aria-label="Afficher en grand écran"
              onClick={onOpenFullscreen}
              size="icon-sm"
              title="Grand écran"
              type="button"
              variant="ghost"
            >
              <Maximize2Icon className="size-3.5" />
            </Button>
            <Button
              aria-label="Réduire le lecteur"
              onClick={() => onSetMinimized(true)}
              size="icon-sm"
              title="Réduire en pilule"
              type="button"
              variant="ghost"
            >
              <ChevronDownIcon className="size-3.5" />
            </Button>
            <Button
              aria-label="Arrêter et fermer le lecteur"
              onClick={closePlayer}
              size="icon-sm"
              title="Fermer le lecteur"
              type="button"
              variant="ghost"
            >
              <XIcon className="size-3.5" />
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <span className="w-8 font-mono text-[10px] text-muted-foreground">
              {formatMusicDuration(currentTime)}
            </span>
            <div className="flex-1">
              <Slider
                aria-label="Position de lecture"
                className="w-full"
                max={duration || 1}
                min={0}
                onChange={(e) => seek(Number(e.target.value))}
                step={0.5}
                value={Math.min(currentTime, duration || 1)}
              />
            </div>
            <span className="w-8 text-right font-mono text-[10px] text-muted-foreground">
              {formatMusicDuration(duration)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-0.5">
              <Button
                aria-label="Lecture aléatoire"
                className={cn(isShuffle && "text-info")}
                onClick={toggleShuffle}
                size="icon-sm"
                title="Aléatoire"
                type="button"
                variant="ghost"
              >
                <ShuffleIcon className="size-3.5" />
              </Button>
              <Button
                aria-label={repeatLabel}
                className={cn(repeatMode !== "off" && "text-info")}
                onClick={cycleRepeatMode}
                size="icon-sm"
                title={repeatLabel}
                type="button"
                variant="ghost"
              >
                {repeatMode === "one" ? (
                  <Repeat1Icon className="size-3.5" />
                ) : (
                  <RepeatIcon className="size-3.5" />
                )}
              </Button>
            </div>

            <div className="flex items-center gap-1">
              <Button
                aria-label="Piste précédente"
                onClick={previousTrack}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <SkipBackIcon className="size-3.5" />
              </Button>
              <button
                aria-label={isPlaying ? "Pause" : "Lecture"}
                className="flex size-8 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform hover:scale-105"
                onClick={togglePlay}
                type="button"
              >
                {isBuffering ? (
                  <Loader2Icon className="size-4 animate-spin" />
                ) : isPlaying ? (
                  <PauseIcon className="size-4" />
                ) : (
                  <PlayIcon className="size-4 translate-x-0.5" />
                )}
              </button>
              <Button
                aria-label="Piste suivante"
                onClick={nextTrack}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <SkipForwardIcon className="size-3.5" />
              </Button>
            </div>

            <div className="flex items-center gap-0.5">
              <Button
                aria-label={
                  isFavorite ? "Retirer des favoris" : "Ajouter aux favoris"
                }
                className={cn(isFavorite && "text-destructive")}
                onClick={onToggleFavorite}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <HeartIcon
                  className={cn("size-3.5", isFavorite && "fill-current")}
                />
              </Button>
              <Button
                aria-label="Afficher la file d'attente"
                className={cn(queueOpen && "text-info")}
                onClick={onToggleQueue}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <ListMusicIcon className="size-3.5" />
              </Button>
              <Link
                aria-label="Ouvrir mAI Music"
                className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                href="/music"
                title="Ouvrir mAI Music"
              >
                <MusicBrandLogo
                  className="size-4 rounded-sm"
                  iconClassName="size-3"
                />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
