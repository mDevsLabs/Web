"use client";

import { Trash2Icon, XIcon } from "@mdevs/icons";
import { MusicArtwork } from "@/components/music/music-artwork";
import { MusicPlayingBars } from "@/components/music/music-visualizer";
import { Button } from "@/components/ui/button";
import { formatMusicDuration, type MusicTrackDTO } from "@/lib/music/types";
import { cn } from "@/lib/utils";

/**
 * Panneau déroulant de la file d'attente partagé entre la barre dockée sur
 * `/music*` et le mini-lecteur flottant affiché dans le reste de mAI.
 */
export function MusicQueuePopover({
  isPlaying,
  onClear,
  onClose,
  onPlayIndex,
  onRemove,
  queue,
  queueIndex,
}: {
  isPlaying: boolean;
  onClear: () => void;
  onClose: () => void;
  onPlayIndex: (index: number) => void;
  onRemove: (index: number) => void;
  queue: MusicTrackDTO[];
  queueIndex: number;
}) {
  return (
    <div className="mb-2 max-h-72 overflow-hidden rounded-2xl border border-border/70 bg-card/95 shadow-xl backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-border/50 px-3 py-2 text-xs">
        <span className="font-semibold text-foreground">
          File d&apos;attente ({queue.length})
        </span>
        <div className="flex items-center gap-1.5">
          {queue.length > 1 ? (
            <button
              className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground"
              onClick={onClear}
              type="button"
            >
              Vider
            </button>
          ) : null}
          <Button
            aria-label="Fermer la file d'attente"
            onClick={onClose}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      </div>
      <ul className="max-h-56 divide-y divide-border/40 overflow-y-auto p-1.5 text-xs">
        {queue.map((item, idx) => {
          const isCurrent = idx === queueIndex;
          return (
            <li
              className={cn(
                "flex items-center justify-between gap-2 rounded-lg px-2 py-1.5",
                isCurrent ? "bg-muted/80 font-medium" : "hover:bg-muted/40"
              )}
              key={`${item.id}-${idx}`}
            >
              <button
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                onClick={() => onPlayIndex(idx)}
                type="button"
              >
                <MusicArtwork
                  alt={item.title}
                  className="size-7 shrink-0 rounded-md"
                  iconClassName="size-3.5"
                  src={item.coverSrc}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-foreground">{item.title}</p>
                    {isCurrent && isPlaying ? (
                      <MusicPlayingBars className="shrink-0" isPlaying />
                    ) : null}
                  </div>
                  <p className="truncate text-[10.5px] text-muted-foreground">
                    {item.genre}
                  </p>
                </div>
              </button>
              <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">
                {formatMusicDuration(item.durationSeconds)}
              </span>
              {isCurrent ? null : (
                <button
                  aria-label="Retirer de la file"
                  className="cursor-pointer p-1 text-muted-foreground hover:text-destructive"
                  onClick={() => onRemove(idx)}
                  type="button"
                >
                  <Trash2Icon className="size-3" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
