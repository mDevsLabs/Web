"use client";

import { PlusIcon } from "@mdevs/icons";
import { MusicArtwork } from "@/components/music/music-artwork";
import { Button } from "@/components/ui/button";
import { formatMusicDuration, type MusicTrackDTO } from "@/lib/music/types";

/**
 * Sélecteur d'ajout unitaire ou multiple de pistes depuis le catalogue mAI
 * Music vers la playlist courante.
 */
export function PlaylistTrackPicker({
  busy,
  catalogTracks,
  onAddSingle,
  onBulkAdd,
  onClose,
  onQueryChange,
  onToggleTrackId,
  pickerQuery,
  pickerSelectedIds,
}: {
  busy: boolean;
  catalogTracks: MusicTrackDTO[];
  onAddSingle: (track: MusicTrackDTO) => void;
  onBulkAdd: () => void;
  onClose: () => void;
  onQueryChange: (value: string) => void;
  onToggleTrackId: (trackId: string, checked: boolean) => void;
  pickerQuery: string;
  pickerSelectedIds: string[];
}) {
  return (
    <section className="surface-card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">
          Ajouter depuis le catalogue mAI Music
        </h2>
        <div className="flex items-center gap-2">
          {pickerSelectedIds.length > 0 ? (
            <Button disabled={busy} onClick={onBulkAdd} size="sm" type="button">
              <PlusIcon className="mr-1 size-3.5" />
              Ajouter la sélection ({pickerSelectedIds.length})
            </Button>
          ) : null}
          <button
            className="cursor-pointer text-xs text-muted-foreground hover:text-foreground"
            onClick={onClose}
            type="button"
          >
            Fermer
          </button>
        </div>
      </div>
      <input
        aria-label="Filtrer les pistes à ajouter"
        className="field-input w-full text-xs"
        onChange={(e) => onQueryChange(e.target.value)}
        placeholder="Rechercher un titre, genre ou ambiance…"
        type="search"
        value={pickerQuery}
      />
      {catalogTracks.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Aucune nouvelle piste disponible pour cette recherche.
        </p>
      ) : (
        <ul className="max-h-64 divide-y divide-border/40 overflow-y-auto text-xs">
          {catalogTracks.map((track) => {
            const checked = pickerSelectedIds.includes(track.id);
            return (
              <li
                className="flex items-center justify-between gap-2 py-2"
                key={track.id}
              >
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                  <input
                    checked={checked}
                    className="size-3.5 accent-primary"
                    onChange={(e) =>
                      onToggleTrackId(track.id, e.target.checked)
                    }
                    type="checkbox"
                  />
                  <MusicArtwork
                    alt={track.title}
                    className="size-8 shrink-0 rounded-md"
                    iconClassName="size-3.5"
                    src={track.coverSrc}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-foreground">
                      {track.title}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {track.genre} ·{" "}
                      {formatMusicDuration(track.durationSeconds)}
                    </p>
                  </div>
                </label>
                <Button
                  disabled={busy}
                  onClick={() => onAddSingle(track)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <PlusIcon className="mr-1 size-3" />
                  Ajouter
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
