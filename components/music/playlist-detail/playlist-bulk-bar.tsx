"use client";

import {
  ArrowRightIcon,
  CopyIcon,
  ListPlusIcon,
  PlayIcon,
  Trash2Icon,
} from "@mdevs/icons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { MusicPlaylistDTO, MusicTrackDTO } from "@/lib/music/types";

/**
 * Barre d'actions par lot affichée lorsque plusieurs pistes d'une playlist
 * sont cochées.
 */
export function PlaylistBulkActionsBar({
  busy,
  isOwner,
  onBulkRemove,
  onClearSelection,
  onEnqueue,
  onPlay,
  onTransfer,
  otherOwnedPlaylists,
  selectedCount,
  selectedTrackObjects,
}: {
  busy: boolean;
  isOwner: boolean;
  onBulkRemove: () => void;
  onClearSelection: () => void;
  onEnqueue: (tracks: MusicTrackDTO[]) => void;
  onPlay: (tracks: MusicTrackDTO[]) => void;
  onTransfer: (target: MusicPlaylistDTO, mode: "copy" | "move") => void;
  otherOwnedPlaylists: MusicPlaylistDTO[];
  selectedCount: number;
  selectedTrackObjects: MusicTrackDTO[];
}) {
  return (
    <div className="surface-card flex flex-wrap items-center justify-between gap-2 border-info/40 p-3 text-xs">
      <span className="font-medium text-foreground">
        {selectedCount} titre{selectedCount > 1 ? "s" : ""} sélectionné
        {selectedCount > 1 ? "s" : ""}
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          onClick={() => onPlay(selectedTrackObjects)}
          size="sm"
          type="button"
        >
          <PlayIcon className="mr-1 size-3" />
          Lire
        </Button>
        <Button
          onClick={() => onEnqueue(selectedTrackObjects)}
          size="sm"
          type="button"
          variant="outline"
        >
          <ListPlusIcon className="mr-1 size-3" />
          File
        </Button>
        {otherOwnedPlaylists.length > 0 ? (
          <>
            {isOwner ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    disabled={busy}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <ArrowRightIcon className="mr-1 size-3" />
                    Déplacer vers…
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  {otherOwnedPlaylists.map((target) => (
                    <DropdownMenuItem
                      key={`bulk-move-${target.id}`}
                      onSelect={() => onTransfer(target, "move")}
                    >
                      <ArrowRightIcon className="mr-2 size-3.5" />
                      <span className="truncate">{target.title}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  disabled={busy}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <CopyIcon className="mr-1 size-3" />
                  Copier vers…
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {otherOwnedPlaylists.map((target) => (
                  <DropdownMenuItem
                    key={`bulk-copy-${target.id}`}
                    onSelect={() => onTransfer(target, "copy")}
                  >
                    <CopyIcon className="mr-2 size-3.5" />
                    <span className="truncate">{target.title}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        ) : null}
        {isOwner ? (
          <Button
            disabled={busy}
            onClick={onBulkRemove}
            size="sm"
            type="button"
            variant="outline"
          >
            <Trash2Icon className="mr-1 size-3 text-destructive" />
            Retirer
          </Button>
        ) : null}
        <Button
          onClick={onClearSelection}
          size="sm"
          type="button"
          variant="ghost"
        >
          Annuler
        </Button>
      </div>
    </div>
  );
}
