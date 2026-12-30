"use client";

import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  GlobeIcon,
  HeartIcon,
  ListPlusIcon,
  Loader2Icon,
  PlayIcon,
  SaveIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { MusicArtwork } from "@/components/music/music-artwork";
import { Button } from "@/components/ui/button";
import {
  formatMusicDuration,
  type MusicAssistantPlaylistActionDTO,
  type MusicTrackDTO,
} from "@/lib/music/types";
import { cn } from "@/lib/utils";

/**
 * Cartes interactives retournées par mAI Music (playlist créée/modifiée et
 * sélection de pistes enregistrable en playlist).
 */
export function PlaylistResultCard({
  item,
  onPlayPlaylist,
}: {
  item: MusicAssistantPlaylistActionDTO;
  onPlayPlaylist: (tracks: MusicTrackDTO[]) => void;
}) {
  const [copied, setCopied] = useState(false);
  const { kind, playlist } = item;

  const badgeLabel =
    kind === "created"
      ? "Playlist créée"
      : kind === "duplicated"
        ? "Playlist dupliquée"
        : "Playlist mise à jour";

  async function handleCopyShare() {
    if (!playlist.shareToken) return;
    const url = `${window.location.origin}/music/share/${playlist.shareToken}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Lien de partage copié.");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Copie impossible.");
    }
  }

  return (
    <div className="surface-card space-y-2.5 p-3 text-xs">
      <div className="flex items-start gap-2.5">
        <MusicArtwork
          alt={playlist.title}
          className="size-11 shrink-0 rounded-lg"
          iconClassName="size-4"
          src={playlist.coverSrc}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-success/15 px-1.5 py-0.5 text-[10px] font-medium text-success">
              {badgeLabel}
            </span>
            {playlist.isPublic ? (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-info/15 px-1.5 py-0.5 text-[10px] font-medium text-info">
                <GlobeIcon className="size-2.5" />
                Partagée
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-sm font-semibold text-foreground">
            {playlist.title}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {playlist.trackCount} titre{playlist.trackCount > 1 ? "s" : ""} ·{" "}
            {formatMusicDuration(playlist.totalDurationSeconds)}
          </p>
        </div>
      </div>

      {playlist.description ? (
        <p className="line-clamp-2 text-[11.5px] text-muted-foreground">
          {playlist.description}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-1.5">
        {playlist.tracks.length > 0 ? (
          <Button
            onClick={() => onPlayPlaylist(playlist.tracks)}
            size="sm"
            type="button"
          >
            <PlayIcon className="mr-1 size-3" />
            Écouter
          </Button>
        ) : null}
        <Button asChild size="sm" variant="outline">
          <Link href={`/music/playlists/${playlist.id}`}>
            <ExternalLinkIcon className="mr-1 size-3" />
            Ouvrir
          </Link>
        </Button>
        {playlist.isPublic && playlist.shareToken ? (
          <Button
            onClick={() => void handleCopyShare()}
            size="sm"
            type="button"
            variant="outline"
          >
            {copied ? (
              <CheckIcon className="mr-1 size-3 text-success" />
            ) : (
              <CopyIcon className="mr-1 size-3" />
            )}
            Lien
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function TrackSelectionCard({
  favoriteIds,
  messageId,
  onEnqueue,
  onPlayAll,
  onPlayTrack,
  onSaveAsPlaylist,
  onToggleFavorite,
  tracks,
}: {
  favoriteIds: ReadonlySet<string>;
  messageId: string;
  onEnqueue: (track: MusicTrackDTO) => void;
  onPlayAll: (tracks: MusicTrackDTO[]) => void;
  onPlayTrack: (track: MusicTrackDTO, queue: MusicTrackDTO[]) => void;
  onSaveAsPlaylist: (title: string, trackIds: string[]) => Promise<void>;
  onToggleFavorite: (trackId: string) => Promise<void>;
  tracks: MusicTrackDTO[];
}) {
  const [savingOpen, setSavingOpen] = useState(false);
  const [savingBusy, setSavingBusy] = useState(false);
  const [saveTitle, setSaveTitle] = useState("Sélection mAI");

  async function handleConfirmSave(event: React.FormEvent) {
    event.preventDefault();
    const title = saveTitle.trim();
    if (!title) return;
    setSavingBusy(true);
    try {
      await onSaveAsPlaylist(
        title,
        tracks.map((t) => t.id)
      );
      setSavingOpen(false);
    } finally {
      setSavingBusy(false);
    }
  }

  return (
    <div className="surface-card space-y-2 p-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-1.5 px-1">
        <span className="text-[11px] font-medium text-muted-foreground">
          {tracks.length} piste{tracks.length > 1 ? "s" : ""}
        </span>
        <div className="flex items-center gap-1">
          <Button
            onClick={() => setSavingOpen((v) => !v)}
            size="sm"
            title="Enregistrer cette sélection en playlist"
            type="button"
            variant="ghost"
          >
            <SaveIcon className="mr-1 size-3" />
            Enregistrer
          </Button>
          <Button
            onClick={() => onPlayAll(tracks)}
            size="sm"
            type="button"
            variant="ghost"
          >
            <PlayIcon className="mr-1 size-3" />
            Tout lire
          </Button>
        </div>
      </div>

      {savingOpen ? (
        <form
          className="flex items-center gap-1.5 px-1 pb-1"
          onSubmit={(e) => void handleConfirmSave(e)}
        >
          <input
            aria-label="Nom de la playlist à créer"
            className="field-input h-7 flex-1 text-xs"
            maxLength={120}
            onChange={(e) => setSaveTitle(e.target.value)}
            placeholder="Nom de la playlist…"
            type="text"
            value={saveTitle}
          />
          <Button
            disabled={savingBusy || !saveTitle.trim()}
            size="sm"
            type="submit"
          >
            {savingBusy ? (
              <Loader2Icon className="size-3 animate-spin" />
            ) : (
              "Créer"
            )}
          </Button>
        </form>
      ) : null}

      <ul className="divide-y divide-border/40">
        {tracks.slice(0, 8).map((track) => {
          const isFav = favoriteIds.has(track.id);
          return (
            <li
              className="flex items-center gap-2 py-1.5"
              key={`${messageId}-${track.id}`}
            >
              <MusicArtwork
                alt={track.title}
                className="size-8 shrink-0 rounded-md"
                iconClassName="size-3.5"
                src={track.coverSrc}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-foreground">
                  {track.title}
                </p>
                <p className="truncate text-[10.5px] text-muted-foreground">
                  {track.genre} · {formatMusicDuration(track.durationSeconds)}
                </p>
              </div>
              <Button
                aria-label={
                  isFav
                    ? `Retirer ${track.title} des favoris`
                    : `Ajouter ${track.title} aux favoris`
                }
                onClick={() => void onToggleFavorite(track.id)}
                size="icon-sm"
                title={isFav ? "Retirer des favoris" : "Ajouter aux favoris"}
                type="button"
                variant="ghost"
              >
                <HeartIcon
                  className={cn(
                    "size-3.5",
                    isFav ? "fill-destructive text-destructive" : ""
                  )}
                />
              </Button>
              <Button
                aria-label={`Écouter ${track.title}`}
                onClick={() => onPlayTrack(track, tracks)}
                size="icon-sm"
                title="Écouter"
                type="button"
                variant="ghost"
              >
                <PlayIcon className="size-3.5" />
              </Button>
              <Button
                aria-label={`Ajouter ${track.title} à la file`}
                onClick={() => {
                  onEnqueue(track);
                }}
                size="icon-sm"
                title="Ajouter à la file"
                type="button"
                variant="ghost"
              >
                <ListPlusIcon className="size-3.5" />
              </Button>
            </li>
          );
        })}
      </ul>

      {tracks.length > 8 ? (
        <p className="px-1 text-[10.5px] text-muted-foreground">
          + {tracks.length - 8} autre{tracks.length - 8 > 1 ? "s" : ""} piste
          {tracks.length - 8 > 1 ? "s" : ""} dans cette sélection.
        </p>
      ) : null}
    </div>
  );
}
