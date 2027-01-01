"use client";

import {
  HeartIcon,
  ListPlusIcon,
  MoreHorizontalIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RadioIcon,
  SparklesIcon,
} from "@mdevs/icons";
import { motion, useReducedMotion } from "framer-motion";
import { useState } from "react";
import { toast } from "sonner";
import { MusicArtwork } from "@/components/music/music-artwork";
import { useMusicPlayer } from "@/components/music/music-player-provider";
import { MusicPlayingBars } from "@/components/music/music-visualizer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  formatMusicDuration,
  MAI_MUSIC_AI_PANEL_EVENT,
  type MaiMusicAiPanelEventDetail,
  type MusicPlaylistDTO,
  type MusicTrackDTO,
} from "@/lib/music/types";
import { cn } from "@/lib/utils";

/**
 * Carte musicale animée réutilisable (Accueil, Recherche et Bibliothèque en mode
 * Grille) avec indicateur temps réel sur le titre en cours et actions rapides
 * (favori, lire ensuite, ajout à une playlist, radio similaire et mAI).
 */
export function MusicTrackCard({
  index = 0,
  onStartRadio,
  playlistOptions = [],
  queueContext,
  track,
}: {
  index?: number;
  onStartRadio?: (track: MusicTrackDTO) => void;
  playlistOptions?: readonly MusicPlaylistDTO[];
  queueContext?: MusicTrackDTO[];
  track: MusicTrackDTO;
}) {
  const prefersReducedMotion = useReducedMotion();
  const {
    animatedCovers,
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
    <motion.div
      animate={prefersReducedMotion ? undefined : { opacity: 1, y: 0 }}
      className={cn(
        "surface-card group relative flex flex-col gap-2.5 p-3 transition-all duration-200 hover:-translate-y-0.5 hover:border-border hover:shadow-md",
        isActive && "border-foreground/30 bg-muted/60 ring-1 ring-foreground/15"
      )}
      initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
      layout={!prefersReducedMotion}
      transition={
        prefersReducedMotion
          ? undefined
          : {
              delay: Math.min(index * 0.025, 0.25),
              duration: 0.22,
              ease: "easeOut",
            }
      }
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-xl">
        <button
          aria-label={
            isActive && isPlaying
              ? `Mettre en pause ${track.title}`
              : `Écouter ${track.title}`
          }
          className="relative size-full cursor-pointer"
          onClick={() => playTrack(track, queueContext)}
          type="button"
        >
          <MusicArtwork
            alt={track.title}
            animate={animatedCovers}
            className="size-full rounded-xl transition-transform duration-300 group-hover:scale-[1.03]"
            gifSrc={track.coverGifSrc}
            iconClassName="size-8"
            showGifBadge
            src={track.coverSrc}
          />
          <span
            className={cn(
              "absolute inset-0 bg-gradient-to-t from-background/55 via-transparent to-transparent transition-opacity duration-200",
              isActive ? "opacity-100" : "opacity-0 group-hover:opacity-100"
            )}
          />
          <span
            className={cn(
              "absolute right-2 bottom-2 flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md transition-all duration-200 group-hover:scale-105",
              isActive
                ? "translate-y-0 opacity-100"
                : "translate-y-1 opacity-90 group-hover:translate-y-0 group-hover:opacity-100"
            )}
          >
            {isActive && isPlaying ? (
              <PauseIcon className="size-4" />
            ) : (
              <PlayIcon className="size-4 translate-x-0.5" />
            )}
          </span>
        </button>

        {/* Badge temps réel lorsque cette carte est en lecture */}
        {isActive && isPlaying ? (
          <span className="pointer-events-none absolute top-2 left-2 inline-flex items-center gap-1 rounded-full border border-border/60 bg-background/85 px-2 py-0.5 text-[10px] font-medium text-foreground backdrop-blur-xs">
            <MusicPlayingBars isPlaying />
            <span>En cours</span>
          </span>
        ) : null}

        {/* Actions rapides Favori & Menu au survol / focus */}
        <div
          className={cn(
            "absolute top-2 right-2 flex items-center gap-1 transition-opacity duration-150",
            isFavorite
              ? "opacity-100"
              : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
          )}
        >
          <button
            aria-label={isFavorite ? "Retirer des favoris" : "Aimer ce titre"}
            className={cn(
              "inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-border/60 bg-background/85 text-foreground backdrop-blur-xs transition-transform hover:scale-105",
              isFavorite && "text-destructive"
            )}
            onClick={(e) => {
              e.stopPropagation();
              void toggleFavorite(track.id);
            }}
            title={isFavorite ? "Retirer des favoris" : "Aimer ce titre"}
            type="button"
          >
            <HeartIcon
              className={cn("size-3.5", isFavorite && "fill-current")}
            />
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                aria-label={`Plus d'actions pour ${track.title}`}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-border/60 bg-background/85 text-foreground backdrop-blur-xs transition-transform hover:scale-105"
                onClick={(e) => e.stopPropagation()}
                title="Plus d'actions"
                type="button"
              >
                <MoreHorizontalIcon className="size-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem
                onClick={() => {
                  enqueueNext(track);
                  toast.success(`« ${track.title} » passera juste après.`);
                }}
              >
                <ListPlusIcon className="mr-2 size-3.5" />
                Lire ensuite
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  enqueueTrack(track);
                  toast.success(`« ${track.title} » ajouté à la file.`);
                }}
              >
                <PlusIcon className="mr-2 size-3.5" />
                Ajouter à la file
              </DropdownMenuItem>
              {onStartRadio ? (
                <DropdownMenuItem onClick={() => onStartRadio(track)}>
                  <RadioIcon className="mr-2 size-3.5" />
                  Radio similaire
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem
                onClick={() => {
                  window.dispatchEvent(
                    new CustomEvent<MaiMusicAiPanelEventDetail>(
                      MAI_MUSIC_AI_PANEL_EVENT,
                      {
                        detail: {
                          autoSend: false,
                          mentionTrack: track,
                          open: true,
                          prompt: `Crée un mix autour de @${track.title}`,
                        },
                      }
                    )
                  );
                }}
              >
                <SparklesIcon className="mr-2 size-3.5" />
                Demander à mAI
              </DropdownMenuItem>
              {playlistOptions.length > 0 ? (
                <>
                  <DropdownMenuSeparator />
                  {playlistOptions.slice(0, 8).map((pl) => (
                    <DropdownMenuItem
                      disabled={addingTo === pl.id}
                      key={pl.id}
                      onClick={() => void handleAddToPlaylist(pl)}
                    >
                      <PlusIcon className="mr-2 size-3.5" />
                      <span className="truncate">Ajouter à « {pl.title} »</span>
                    </DropdownMenuItem>
                  ))}
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="min-w-0">
        <button
          className="block max-w-full cursor-pointer truncate text-left text-sm font-semibold text-foreground hover:underline"
          onClick={() => playTrack(track, queueContext)}
          type="button"
        >
          {track.title}
        </button>
        <p className="truncate text-xs text-muted-foreground">
          {track.genre} · {formatMusicDuration(track.durationSeconds)}
          {track.bpm ? ` · ${track.bpm} BPM` : ""}
        </p>
      </div>
    </motion.div>
  );
}
