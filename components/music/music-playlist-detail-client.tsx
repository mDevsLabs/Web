"use client";

import {
  ArrowDownIcon,
  ArrowUpIcon,
  GripVerticalIcon,
  SearchIcon,
  Trash2Icon,
  XIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import useSWR, { useSWRConfig } from "swr";
import { useMusicPlayer } from "@/components/music/music-player-provider";
import { MusicTrackRow } from "@/components/music/music-track-row";
import { Button } from "@/components/ui/button";
import type {
  MusicPlaylistDetailDTO,
  MusicPlaylistDTO,
  MusicTrackDTO,
} from "@/lib/music/types";
import { cn, fetcher } from "@/lib/utils";
import { PlaylistBulkActionsBar } from "./playlist-detail/playlist-bulk-bar";
import {
  PlaylistDetailHeader,
  type PlaylistSortStrategy,
} from "./playlist-detail/playlist-header";
import { PlaylistTrackPicker } from "./playlist-detail/playlist-track-picker";

/**
 * Vue détaillée d'une playlist mAI Music : orchestre le chargement SWR, les
 * mutations REST, le glisser-déposer et délègue l'affichage à
 * `./playlist-detail/*`.
 */
export function MusicPlaylistDetailClient({
  playlistId,
}: {
  playlistId: string;
}) {
  const router = useRouter();
  const { mutate: globalMutate } = useSWRConfig();
  const {
    cycleRepeatMode,
    enqueueNextTracks,
    enqueueTracks,
    playQueue,
    registerFavoriteStates,
    repeatMode,
  } = useMusicPlayer();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerSelectedIds, setPickerSelectedIds] = useState<string[]>([]);
  const [trackFilter, setTrackFilter] = useState("");
  const [selectedTrackIds, setSelectedTrackIds] = useState<string[]>([]);
  const [editingMeta, setEditingMeta] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const { data, error, isLoading, mutate } = useSWR<{
    playlist: MusicPlaylistDetailDTO;
  }>(`/api/music/playlists/${encodeURIComponent(playlistId)}`, fetcher, {
    revalidateOnFocus: false,
  });

  const { data: allPlaylistsData } = useSWR<{
    playlists: MusicPlaylistDTO[];
  }>("/api/music/playlists", fetcher, { revalidateOnFocus: false });

  const { data: prefsData, mutate: mutatePrefs } = useSWR<{
    pinnedPlaylistIds?: string[];
  }>("/api/music/preferences", fetcher, { revalidateOnFocus: false });

  const { data: catalogData } = useSWR<{ tracks: MusicTrackDTO[] }>(
    showPicker
      ? `/api/music/tracks?limit=50&q=${encodeURIComponent(pickerQuery.trim())}`
      : null,
    fetcher,
    { keepPreviousData: true, revalidateOnFocus: false }
  );

  const playlist = data?.playlist;
  const pinnedIds = prefsData?.pinnedPlaylistIds ?? [];
  const isPinned = Boolean(playlist && pinnedIds.includes(playlist.id));

  const otherOwnedPlaylists = useMemo(
    () =>
      (allPlaylistsData?.playlists ?? []).filter(
        (p) => p.isOwner && !p.isOfficial && p.id !== playlistId
      ),
    [allPlaylistsData?.playlists, playlistId]
  );

  useEffect(() => {
    if (playlist?.tracks.length) {
      registerFavoriteStates(playlist.tracks);
    }
  }, [playlist?.tracks, registerFavoriteStates]);

  function refreshRelatedCaches() {
    void globalMutate("/api/music/playlists");
    void globalMutate("/api/music/home");
  }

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
        return false;
      }
      await mutate();
      refreshRelatedCaches();
      if (okMsg) toast.success(okMsg);
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveMeta(event: React.FormEvent) {
    event.preventDefault();
    const cleanedTitle = editTitle.trim();
    if (!cleanedTitle) return;
    const ok = await patchPlaylist(
      {
        description: editDescription.trim() || null,
        title: cleanedTitle,
      },
      "Informations de la playlist enregistrées."
    );
    if (ok) {
      setEditingMeta(false);
    }
  }

  async function handleTogglePin() {
    if (!playlist) return;
    const nextPinned = isPinned
      ? pinnedIds.filter((id) => id !== playlist.id)
      : [playlist.id, ...pinnedIds.filter((id) => id !== playlist.id)];
    try {
      const res = await fetch("/api/music/preferences", {
        body: JSON.stringify({ pinnedPlaylistIds: nextPinned }),
        headers: { "Content-Type": "application/json" },
        method: "PUT",
      });
      if (!res.ok) {
        toast.error("Impossible de mettre à jour l'épinglage.");
        return;
      }
      await mutatePrefs({ pinnedPlaylistIds: nextPinned }, false);
      refreshRelatedCaches();
      toast.success(
        isPinned
          ? "Playlist retirée des épinglées."
          : "Playlist épinglée sur l'accueil et dans la barre latérale."
      );
    } catch {
      toast.error("Impossible de mettre à jour l'épinglage.");
    }
  }

  async function handleDuplicatePlaylist() {
    if (!playlist) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/music/playlists/${encodeURIComponent(playlist.id)}/duplicate`,
        {
          body: JSON.stringify({}),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }
      );
      const payload = (await res.json().catch(() => ({}))) as {
        message?: string;
        playlist?: { id: string; title: string };
      };
      if (!res.ok || !payload.playlist) {
        toast.error(payload.message ?? "Duplication impossible.");
        return;
      }
      refreshRelatedCaches();
      toast.success(`Playlist dupliquée en « ${payload.playlist.title} ».`);
      router.push(`/music/playlists/${payload.playlist.id}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleTransferTracks(
    trackIds: string[],
    target: MusicPlaylistDTO,
    mode: "copy" | "move"
  ) {
    if (trackIds.length === 0) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/music/playlists/${encodeURIComponent(playlistId)}/transfer`,
        {
          body: JSON.stringify({
            mode,
            targetPlaylistId: target.id,
            trackIds,
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }
      );
      if (!res.ok) {
        toast.error(
          mode === "move"
            ? "Déplacement vers cette playlist impossible."
            : "Copie vers cette playlist impossible."
        );
        return;
      }
      await mutate();
      void globalMutate(
        `/api/music/playlists/${encodeURIComponent(target.id)}`
      );
      refreshRelatedCaches();
      setSelectedTrackIds((prev) =>
        prev.filter((id) => !trackIds.includes(id))
      );
      toast.success(
        mode === "move"
          ? `${trackIds.length} titre${trackIds.length > 1 ? "s" : ""} déplacé${trackIds.length > 1 ? "s" : ""} vers « ${target.title} ».`
          : `${trackIds.length} titre${trackIds.length > 1 ? "s" : ""} copié${trackIds.length > 1 ? "s" : ""} vers « ${target.title} ».`
      );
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

  async function handleReorderIndices(fromIdx: number, toIdx: number) {
    if (!playlist || fromIdx === toIdx) return;
    if (
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= playlist.tracks.length ||
      toIdx >= playlist.tracks.length
    ) {
      return;
    }
    const ids = playlist.tracks.map((t) => t.id);
    const [moved] = ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, moved);
    await patchPlaylist({ orderedTrackIds: ids });
  }

  async function handleSortPlaylist(strategy: PlaylistSortStrategy) {
    if (!playlist || playlist.tracks.length < 2) return;
    const sorted = [...playlist.tracks];
    switch (strategy) {
      case "title_asc":
        sorted.sort((a, b) => a.title.localeCompare(b.title, "fr"));
        break;
      case "title_desc":
        sorted.sort((a, b) => b.title.localeCompare(a.title, "fr"));
        break;
      case "bpm_asc":
        sorted.sort((a, b) => (a.bpm ?? 999) - (b.bpm ?? 999));
        break;
      case "bpm_desc":
        sorted.sort((a, b) => (b.bpm ?? 0) - (a.bpm ?? 0));
        break;
      case "duration_asc":
        sorted.sort((a, b) => a.durationSeconds - b.durationSeconds);
        break;
      case "duration_desc":
        sorted.sort((a, b) => b.durationSeconds - a.durationSeconds);
        break;
      case "genre":
        sorted.sort(
          (a, b) =>
            a.genre.localeCompare(b.genre, "fr") ||
            a.title.localeCompare(b.title, "fr")
        );
        break;
      case "reverse":
        sorted.reverse();
        break;
      case "shuffle":
        for (let i = sorted.length - 1; i > 0; i -= 1) {
          const j = Math.floor(Math.random() * (i + 1));
          [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
        }
        break;
    }
    await patchPlaylist(
      { orderedTrackIds: sorted.map((t) => t.id) },
      "Ordre de la playlist mis à jour."
    );
  }

  async function handleBulkAddFromPicker() {
    if (pickerSelectedIds.length === 0) return;
    const count = pickerSelectedIds.length;
    const ok = await patchPlaylist(
      { addTrackIds: pickerSelectedIds },
      `${count} titre${count > 1 ? "s" : ""} ajouté${count > 1 ? "s" : ""} à la playlist.`
    );
    if (ok) {
      setPickerSelectedIds([]);
    }
  }

  async function handleBulkRemoveSelected() {
    if (selectedTrackIds.length === 0) return;
    const count = selectedTrackIds.length;
    const ok = await patchPlaylist(
      { removeTrackIds: selectedTrackIds },
      `${count} titre${count > 1 ? "s" : ""} retiré${count > 1 ? "s" : ""}.`
    );
    if (ok) {
      setSelectedTrackIds([]);
    }
  }

  async function handleDeletePlaylist() {
    if (!playlist) return;
    const confirmed = window.confirm(
      `Supprimer définitivement la playlist « ${playlist.title} » ?`
    );
    if (!confirmed) return;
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
      refreshRelatedCaches();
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
  const normalizedFilter = trackFilter
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
  const filteredTracks = normalizedFilter
    ? playlist.tracks.filter((track) => {
        const hay =
          `${track.title} ${track.genre} ${track.mood} ${track.album ?? ""}`
            .toLowerCase()
            .normalize("NFD")
            .replace(/\p{M}/gu, "");
        return hay.includes(normalizedFilter);
      })
    : playlist.tracks;
  const canDragReorder = playlist.isOwner && !normalizedFilter;
  const selectedTrackObjects = playlist.tracks.filter((t) =>
    selectedTrackIds.includes(t.id)
  );

  return (
    <div className="space-y-6">
      <PlaylistDetailHeader
        busy={busy}
        copied={copied}
        editDescription={editDescription}
        editingMeta={editingMeta}
        editTitle={editTitle}
        isPinned={isPinned}
        onCancelEditMeta={() => setEditingMeta(false)}
        onCopyShareLink={() => void handleCopyShareLink()}
        onCycleRepeatMode={cycleRepeatMode}
        onDeletePlaylist={() => void handleDeletePlaylist()}
        onDuplicatePlaylist={() => void handleDuplicatePlaylist()}
        onEditDescriptionChange={setEditDescription}
        onEditTitleChange={setEditTitle}
        onEnqueueNextTracks={enqueueNextTracks}
        onEnqueueTracks={enqueueTracks}
        onPatchPlaylist={(body, msg) => void patchPlaylist(body, msg)}
        onPlayQueue={playQueue}
        onSaveMeta={(e) => void handleSaveMeta(e)}
        onSortPlaylist={(strategy) => void handleSortPlaylist(strategy)}
        onStartEditMeta={() => {
          setEditTitle(playlist.title);
          setEditDescription(playlist.description ?? "");
          setEditingMeta(true);
        }}
        onTogglePicker={() => setShowPicker((v) => !v)}
        onTogglePin={() => void handleTogglePin()}
        playlist={playlist}
        repeatMode={repeatMode}
      />

      {showPicker && playlist.isOwner ? (
        <PlaylistTrackPicker
          busy={busy}
          catalogTracks={catalogTracks}
          onAddSingle={(track) =>
            void patchPlaylist(
              { addTrackId: track.id },
              `« ${track.title} » ajouté.`
            )
          }
          onBulkAdd={() => void handleBulkAddFromPicker()}
          onClose={() => {
            setShowPicker(false);
            setPickerSelectedIds([]);
          }}
          onQueryChange={setPickerQuery}
          onToggleTrackId={(trackId, checked) =>
            setPickerSelectedIds((prev) =>
              checked ? [...prev, trackId] : prev.filter((id) => id !== trackId)
            )
          }
          pickerQuery={pickerQuery}
          pickerSelectedIds={pickerSelectedIds}
        />
      ) : null}

      {playlist.tracks.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative min-w-52 flex-1 sm:max-w-xs">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              aria-label="Filtrer dans cette playlist"
              className="field-input h-8 w-full pr-7 pl-8 text-xs"
              onChange={(e) => setTrackFilter(e.target.value)}
              placeholder="Filtrer les titres de la playlist…"
              type="search"
              value={trackFilter}
            />
            {trackFilter ? (
              <button
                aria-label="Effacer le filtre"
                className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
                onClick={() => setTrackFilter("")}
                type="button"
              >
                <XIcon className="size-3.5" />
              </button>
            ) : null}
          </div>

          {canDragReorder && playlist.tracks.length > 1 ? (
            <span className="text-[11px] text-muted-foreground">
              Glissez-déposez les pistes ou utilisez les flèches pour organiser
            </span>
          ) : null}
        </div>
      ) : null}

      {selectedTrackIds.length > 0 ? (
        <PlaylistBulkActionsBar
          busy={busy}
          isOwner={playlist.isOwner}
          onBulkRemove={() => void handleBulkRemoveSelected()}
          onClearSelection={() => setSelectedTrackIds([])}
          onEnqueue={enqueueTracks}
          onPlay={(tracks) => playQueue(tracks, 0)}
          onTransfer={(target, mode) =>
            void handleTransferTracks(selectedTrackIds, target, mode)
          }
          otherOwnedPlaylists={otherOwnedPlaylists}
          selectedCount={selectedTrackIds.length}
          selectedTrackObjects={selectedTrackObjects}
        />
      ) : null}

      <section className="surface-card space-y-1 p-3 sm:p-4">
        {playlist.tracks.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Cette playlist est vide. Ajoutez des titres mAI pour commencer
            l&apos;écoute.
          </p>
        ) : filteredTracks.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Aucun titre ne correspond à « {trackFilter} ».
          </p>
        ) : (
          filteredTracks.map((track, idx) => {
            const realIndex = playlist.tracks.findIndex(
              (t) => t.id === track.id
            );
            const isChecked = selectedTrackIds.includes(track.id);
            const isDropTarget = dragOverIndex === realIndex;
            return (
              <div
                className={cn(
                  "rounded-xl transition-colors",
                  isDropTarget && "ring-2 ring-info/50"
                )}
                draggable={canDragReorder}
                key={track.id}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                onDragOver={(e) => {
                  if (!canDragReorder || dragIndex === null) return;
                  e.preventDefault();
                  if (dragOverIndex !== realIndex) {
                    setDragOverIndex(realIndex);
                  }
                }}
                onDragStart={() => {
                  if (!canDragReorder) return;
                  setDragIndex(realIndex);
                }}
                onDrop={(e) => {
                  if (!canDragReorder || dragIndex === null) return;
                  e.preventDefault();
                  const from = dragIndex;
                  setDragIndex(null);
                  setDragOverIndex(null);
                  void handleReorderIndices(from, realIndex);
                }}
              >
                <MusicTrackRow
                  index={idx}
                  leftSlot={
                    <div className="flex shrink-0 items-center gap-1.5">
                      <input
                        aria-label={`Sélectionner ${track.title}`}
                        checked={isChecked}
                        className="size-3.5 cursor-pointer accent-primary"
                        onChange={(e) =>
                          setSelectedTrackIds((prev) =>
                            e.target.checked
                              ? [...prev, track.id]
                              : prev.filter((id) => id !== track.id)
                          )
                        }
                        type="checkbox"
                      />
                      {canDragReorder ? (
                        <span
                          className="hidden cursor-grab text-muted-foreground/60 hover:text-foreground active:cursor-grabbing sm:inline-flex"
                          title="Glisser pour déplacer"
                        >
                          <GripVerticalIcon className="size-4" />
                        </span>
                      ) : null}
                    </div>
                  }
                  movePlaylistOptions={
                    playlist.isOwner ? otherOwnedPlaylists : []
                  }
                  onMoveToPlaylist={
                    playlist.isOwner
                      ? (tr, target) =>
                          void handleTransferTracks([tr.id], target, "move")
                      : undefined
                  }
                  playlistOptions={otherOwnedPlaylists}
                  queueContext={playlist.tracks}
                  rightSlot={
                    playlist.isOwner ? (
                      <div className="flex items-center gap-0.5">
                        <Button
                          aria-label="Monter"
                          disabled={busy || realIndex <= 0}
                          onClick={() =>
                            void handleReorderIndices(realIndex, realIndex - 1)
                          }
                          size="icon-sm"
                          title="Monter d'un rang"
                          type="button"
                          variant="ghost"
                        >
                          <ArrowUpIcon className="size-3.5" />
                        </Button>
                        <Button
                          aria-label="Descendre"
                          disabled={
                            busy || realIndex >= playlist.tracks.length - 1
                          }
                          onClick={() =>
                            void handleReorderIndices(realIndex, realIndex + 1)
                          }
                          size="icon-sm"
                          title="Descendre d'un rang"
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
                          title="Retirer de la playlist"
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
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
