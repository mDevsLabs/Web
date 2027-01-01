"use client";

import {
  ArrowRightIcon,
  HeartIcon,
  ListPlusIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RadioIcon,
  SparklesIcon,
} from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import { MusicArtwork } from "@/components/music/music-artwork";
import { useMusicPlayer } from "@/components/music/music-player-provider";
import { MusicPlayingBars } from "@/components/music/music-visualizer";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  formatMusicDuration,
  labelForMood,
  MAI_MUSIC_AI_PANEL_EVENT,
  type MaiMusicAiPanelEventDetail,
  type MusicPlaylistDTO,
  type MusicTrackDTO,
} from "@/lib/music/types";
import { cn } from "@/lib/utils";

/**
 * Ligne de piste réutilisable dans l'accueil, la recherche, la bibliothèque,
 * les mix et le détail de playlist.
 */
export function MusicTrackRow({
  index,
  leftSlot,
  movePlaylistOptions = [],
  onMoveToPlaylist,
  onStartRadio,
  playlistOptions = [],
  queueContext,
  rightSlot,
  track,
}: {
  index?: number;
  leftSlot?: React.ReactNode;
  movePlaylistOptions?: readonly MusicPlaylistDTO[];
  onMoveToPlaylist?: (track: MusicTrackDTO, target: MusicPlaylistDTO) => void;
  onStartRadio?: (track: MusicTrackDTO) => void;
  playlistOptions?: readonly MusicPlaylistDTO[];
  queueContext?: MusicTrackDTO[];
  rightSlot?: React.ReactNode;
  track: MusicTrackDTO;
}) {
  const {
    currentTrack,
    enqueueNext,
    enqueueTrack,
    favoriteIds,
    isPlaying,
    playTrack,
    toggleFavorite,
  } = useMusicPlayer();
  const [addingTo, setAddingTo] = useState<string | null>(null);

  const isActive = currentTrack?.id === track.id;
  const isFavorite = favoriteIds.has(track.id);

  async function handleAddToPlaylist(playlist: MusicPlaylistDTO) {
    setAddingTo(playlist.id);
    try {
      const res = await fetch(
        `/api/music/playlists/${encodeURIComponent(playlist.id)}`,
        {
          body: JSON.stringify({ addTrackId: track.id }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }
      );
      if (!res.ok) {
        toast.error("Impossible d'ajouter cette piste à la playlist.");
        return;
      }
      toast.success(`« ${track.title} » ajouté à « ${playlist.title} ».`);
    } finally {
      setAddingTo(null);
    }
  }

  return (
    <div
      className={cn(
        "group flex items-center gap-3 rounded-xl border border-transparent px-2.5 py-2 transition-colors hover:border-border/60 hover:bg-muted/40",
        isActive && "border-border/70 bg-muted/60"
      )}
    >
      {leftSlot}
      {index === undefined ? null : (
        <span className="hidden w-5 items-center justify-end font-mono text-xs text-muted-foreground sm:inline-flex">
          {isActive && isPlaying ? <MusicPlayingBars isPlaying /> : index + 1}
        </span>
      )}

      <button
        aria-label={
          isActive && isPlaying
            ? `Mettre en pause ${track.title}`
            : `Écouter ${track.title}`
        }
        className="relative shrink-0 cursor-pointer"
        onClick={() => playTrack(track, queueContext)}
        type="button"
      >
        <MusicArtwork
          alt={track.title}
          className="size-11 rounded-lg"
          gifSrc={track.coverGifSrc}
          src={track.coverSrc}
        />
        <span
          className={cn(
            "absolute inset-0 flex items-center justify-center rounded-lg bg-background/70 text-foreground transition-opacity",
            isActive ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          )}
        >
          {isActive && isPlaying ? (
            <PauseIcon className="size-4" />
          ) : (
            <PlayIcon className="size-4 translate-x-0.5" />
          )}
        </span>
      </button>

      <div className="min-w-0 flex-1">
        <button
          className="flex max-w-full cursor-pointer items-center gap-1.5 text-left text-sm font-medium text-foreground hover:underline"
          onClick={() => playTrack(track, queueContext)}
          type="button"
        >
          <span className="truncate">{track.title}</span>
          {isActive && isPlaying && index === undefined ? (
            <MusicPlayingBars className="shrink-0" isPlaying />
          ) : null}
        </button>
        <p className="truncate text-xs text-muted-foreground">
          {track.album ? `${track.album} · ` : ""}
          {track.genre}
          {" · "}
          {labelForMood(track.mood)}
          {track.bpm ? ` · ${track.bpm} BPM` : ""}
        </p>
      </div>

      <span className="hidden shrink-0 font-mono text-xs text-muted-foreground md:inline-block">
        {formatMusicDuration(track.durationSeconds)}
      </span>

      <div className="flex shrink-0 items-center gap-1">
        <Button
          aria-label={isFavorite ? "Retirer des favoris" : "Aimer ce titre"}
          className={cn(isFavorite && "text-destructive")}
          onClick={() => void toggleFavorite(track.id)}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <HeartIcon className={cn("size-4", isFavorite && "fill-current")} />
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              aria-label="Plus d'actions sur cette piste"
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <ListPlusIcon className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem onSelect={() => enqueueNext(track)}>
              <PlayIcon className="mr-2 size-3.5" />
              Lire ensuite
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => enqueueTrack(track)}>
              <ListPlusIcon className="mr-2 size-3.5" />
              Ajouter à la file d&apos;attente
            </DropdownMenuItem>
            {onStartRadio ? (
              <DropdownMenuItem onSelect={() => onStartRadio(track)}>
                <RadioIcon className="mr-2 size-3.5" />
                Lancer un mix similaire
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              onSelect={() => {
                window.dispatchEvent(
                  new CustomEvent<MaiMusicAiPanelEventDetail>(
                    MAI_MUSIC_AI_PANEL_EVENT,
                    { detail: { mentionTrack: track, open: true } }
                  )
                );
              }}
            >
              <SparklesIcon className="mr-2 size-3.5" />
              Mentionner dans mAI (@)
            </DropdownMenuItem>
            {onMoveToPlaylist && movePlaylistOptions.length > 0 ? (
              <>
                <DropdownMenuSeparator />
                <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Déplacer vers une playlist
                </div>
                {movePlaylistOptions.map((pl) => (
                  <DropdownMenuItem
                    key={`move-${pl.id}`}
                    onSelect={() => onMoveToPlaylist(track, pl)}
                  >
                    <ArrowRightIcon className="mr-2 size-3.5" />
                    <span className="truncate">{pl.title}</span>
                  </DropdownMenuItem>
                ))}
              </>
            ) : null}
            {playlistOptions.length > 0 ? (
              <>
                <DropdownMenuSeparator />
                <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Ajouter à une playlist
                </div>
                {playlistOptions.map((pl) => (
                  <DropdownMenuItem
                    disabled={addingTo === pl.id}
                    key={pl.id}
                    onSelect={() => void handleAddToPlaylist(pl)}
                  >
                    <PlusIcon className="mr-2 size-3.5" />
                    <span className="truncate">{pl.title}</span>
                  </DropdownMenuItem>
                ))}
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>

        {rightSlot}
      </div>
    </div>
  );
}
