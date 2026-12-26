"use client";

import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  CopyIcon,
  GlobeIcon,
  LockIcon,
  PlayIcon,
  PlusIcon,
  RepeatIcon,
  Share2Icon,
  ShuffleIcon,
  SparklesIcon,
  Trash2Icon,
} from "@mdevs/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { MusicArtwork } from "@/components/music/music-artwork";
import { useMusicPlayer } from "@/components/music/music-player-provider";
import { MusicTrackRow } from "@/components/music/music-track-row";
import { Button } from "@/components/ui/button";
import {
  formatMusicDuration,
  MAI_MUSIC_AI_PANEL_EVENT,
  type MaiMusicAiPanelEventDetail,
  type MusicPlaylistDetailDTO,
  type MusicTrackDTO,
} from "@/lib/music/types";
import { fetcher } from "@/lib/utils";

export function MusicPlaylistDetailClient({
  playlistId,
}: {
  playlistId: string;
}) {
  const router = useRouter();
  const { cycleRepeatMode, playQueue, registerFavoriteStates, repeatMode } =
    useMusicPlayer();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");

  const { data, error, isLoading, mutate } = useSWR<{
    playlist: MusicPlaylistDetailDTO;
  }>(`/api/music/playlists/${encodeURIComponent(playlistId)}`, fetcher, {
    revalidateOnFocus: false,
  });

  const { data: catalogData } = useSWR<{ tracks: MusicTrackDTO[] }>(
    showPicker
      ? `/api/music/tracks?limit=30&q=${encodeURIComponent(pickerQuery.trim())}`
      : null,
    fetcher,
    { keepPreviousData: true, revalidateOnFocus: false }
  );

  const playlist = data?.playlist;

  useEffect(() => {
    if (playlist?.tracks.length) {
      registerFavoriteStates(playlist.tracks);
    }
  }, [playlist?.tracks, registerFavoriteStates]);

  async function patchPlaylist(body: Record<string, unknown>, okMsg?: string) {
    setBusy(true);
    try {
      const res = await fetch(
        `/api/music/playlists/${encodeURIComponent(playlistId)}`,
        {
          body: JSON.stringify(body),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }
      );
      if (!res.ok) {
        toast.error("Mise à jour de la playlist impossible.");
        return;
      }
      await mutate();
      if (okMsg) toast.success(okMsg);
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyShareLink() {
    if (!playlist?.shareToken || typeof window === "undefined") return;
    const url = `${window.location.origin}/music/share/${playlist.shareToken}`;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    toast.success("Lien de partage copié dans le presse-papiers.");
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleMoveTrack(index: number, delta: -1 | 1) {
    if (!playlist) return;
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= playlist.tracks.length) return;
    const ids = playlist.tracks.map((t) => t.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(nextIdx, 0, moved);
    await patchPlaylist({ orderedTrackIds: ids });
  }

  async function handleDeletePlaylist() {
    setBusy(true);
    try {
      const res = await fetch(
        `/api/music/playlists/${encodeURIComponent(playlistId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        toast.error("Impossible de supprimer cette playlist.");
        return;
      }
      toast.success("Playlist supprimée.");
      router.push("/music/library");
    } finally {
      setBusy(false);
    }
  }

  if (isLoading) {
    return <div className="h-64 animate-pulse rounded-2xl bg-muted/40" />;
  }

  if (error || !playlist) {
    return (
      <div className="surface-card space-y-3 text-center">
        <p className="text-sm text-destructive">Playlist introuvable.</p>
        <Button asChild size="sm" variant="outline">
          <Link href="/music/library">Retour à la bibliothèque</Link>
        </Button>
      </div>
    );
  }

  const existingIds = new Set(playlist.tracks.map((t) => t.id));
  const catalogTracks = (catalogData?.tracks ?? []).filter(
    (t) => !existingIds.has(t.id)
  );

  return (
    <div className="space-y-6">
      {/* En-tête de la playlist */}
      <section className="surface-card flex flex-col gap-5 sm:flex-row sm:items-center">
        <MusicArtwork
          alt={playlist.title}
          className="size-32 shrink-0 rounded-2xl sm:size-40"
          iconClassName="size-10"
          src={playlist.coverSrc}
        />
        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-border/60 bg-muted/60 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              {playlist.isOfficial ? "Playlist officielle mAI" : "Playlist"}
            </span>
            {playlist.isPublic ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-medium text-success">
                <GlobeIcon className="size-3" />
                Partagée publiquement
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                <LockIcon className="size-3" />
                Privée
              </span>
            )}
          </div>

          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {playlist.title}
          </h1>
          {playlist.description ? (
            <p className="text-sm text-muted-foreground">
              {playlist.description}
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {playlist.trackCount} titre{playlist.trackCount > 1 ? "s" : ""} ·{" "}
            {formatMusicDuration(playlist.totalDurationSeconds)}
          </p>

          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              disabled={playlist.tracks.length === 0}
              onClick={() => playQueue(playlist.tracks, 0)}
              size="sm"
              type="button"
            >
              <PlayIcon className="mr-1.5 size-3.5" />
              Lire
            </Button>
            <Button
              disabled={playlist.tracks.length < 2}
              onClick={() => {
                const shuffled = [...playlist.tracks].sort(
                  () => Math.random() - 0.5
                );
                playQueue(shuffled, 0);
              }}
              size="sm"
              type="button"
              variant="outline"
            >
              <ShuffleIcon className="mr-1.5 size-3.5" />
              Lecture aléatoire
            </Button>
            <Button
              onClick={cycleRepeatMode}
              size="sm"
              type="button"
              variant="outline"
            >
              <RepeatIcon className="mr-1.5 size-3.5" />
              Boucle :{" "}
              {repeatMode === "one"
                ? "1 titre"
                : repeatMode === "all"
                  ? "Playlist"
                  : "Non"}
            </Button>
            {playlist.isOwner ? (
              <>
                <Button
                  disabled={busy}
                  onClick={() =>
                    void patchPlaylist(
                      { isPublic: !playlist.isPublic },
                      playlist.isPublic
                        ? "Partage public désactivé."
                        : "Lien de partage public activé."
                    )
                  }
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <Share2Icon className="mr-1.5 size-3.5" />
                  {playlist.isPublic ? "Rendre privée" : "Partager"}
                </Button>
                {playlist.isPublic && playlist.shareToken ? (
                  <Button
                    onClick={() => void handleCopyShareLink()}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {copied ? (
                      <CheckIcon className="mr-1.5 size-3.5 text-success" />
                    ) : (
                      <CopyIcon className="mr-1.5 size-3.5" />
                    )}
                    Copier le lien
                  </Button>
                ) : null}
                <Button
                  onClick={() => setShowPicker((v) => !v)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <PlusIcon className="mr-1.5 size-3.5" />
                  Ajouter des pistes
                </Button>
                <Button
                  onClick={() =>
                    window.dispatchEvent(
                      new CustomEvent<MaiMusicAiPanelEventDetail>(
                        MAI_MUSIC_AI_PANEL_EVENT,
                        {
                          detail: {
                            open: true,
                            prompt: `Ajoute 4 pistes adaptées à ma playlist « ${playlist.title} »`,
                          },
                        }
                      )
                    )
                  }
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <SparklesIcon className="mr-1.5 size-3.5" />
                  Compléter avec mAI
                </Button>
                {playlist.isOfficial ? null : (
                  <Button
                    disabled={busy}
                    onClick={() => void handleDeletePlaylist()}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <Trash2Icon className="mr-1.5 size-3.5 text-destructive" />
                    Supprimer
                  </Button>
                )}
              </>
            ) : null}
          </div>
        </div>
      </section>

      {/* Sélecteur d'ajout de pistes */}
      {showPicker && playlist.isOwner ? (
        <section className="surface-card space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">
              Ajouter depuis le catalogue mAI Music
            </h2>
            <button
              className="cursor-pointer text-xs text-muted-foreground hover:text-foreground"
              onClick={() => setShowPicker(false)}
              type="button"
            >
              Fermer
            </button>
          </div>
          <input
            aria-label="Filtrer les pistes à ajouter"
            className="field-input w-full text-xs"
            onChange={(e) => setPickerQuery(e.target.value)}
            placeholder="Rechercher un titre, genre ou ambiance…"
            type="search"
            value={pickerQuery}
          />
          {catalogTracks.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Aucune nouvelle piste disponible pour cette recherche.
            </p>
          ) : (
            <ul className="max-h-60 divide-y divide-border/40 overflow-y-auto text-xs">
              {catalogTracks.map((track) => (
                <li
                  className="flex items-center justify-between gap-2 py-2"
                  key={track.id}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-foreground">
                      {track.title}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {track.genre} ·{" "}
                      {formatMusicDuration(track.durationSeconds)}
                    </p>
                  </div>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      void patchPlaylist(
                        { addTrackId: track.id },
                        `« ${track.title} » ajouté.`
                      )
                    }
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <PlusIcon className="mr-1 size-3" />
                    Ajouter
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {/* Liste des pistes de la playlist */}
      <section className="surface-card space-y-2 p-4">
        {playlist.tracks.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Cette playlist est vide. Ajoutez des titres mAI pour commencer
            l&apos;écoute.
          </p>
        ) : (
          playlist.tracks.map((track, idx) => (
            <MusicTrackRow
              index={idx}
              key={track.id}
              queueContext={playlist.tracks}
              rightSlot={
                playlist.isOwner ? (
                  <div className="flex items-center gap-0.5">
                    <Button
                      aria-label="Monter"
                      disabled={busy || idx === 0}
                      onClick={() => void handleMoveTrack(idx, -1)}
                      size="icon-sm"
                      type="button"
                      variant="ghost"
                    >
                      <ArrowUpIcon className="size-3.5" />
                    </Button>
                    <Button
                      aria-label="Descendre"
                      disabled={busy || idx === playlist.tracks.length - 1}
                      onClick={() => void handleMoveTrack(idx, 1)}
                      size="icon-sm"
                      type="button"
                      variant="ghost"
                    >
                      <ArrowDownIcon className="size-3.5" />
                    </Button>
                    <Button
                      aria-label="Retirer de la playlist"
                      disabled={busy}
                      onClick={() =>
                        void patchPlaylist(
                          { removeTrackId: track.id },
                          "Piste retirée."
                        )
                      }
                      size="icon-sm"
                      type="button"
                      variant="ghost"
                    >
                      <Trash2Icon className="size-3.5 text-destructive" />
                    </Button>
                  </div>
                ) : null
              }
              track={track}
            />
          ))
        )}
      </section>
    </div>
  );
}
