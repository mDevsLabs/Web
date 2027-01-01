"use client";

import {
  CopyIcon,
  HeartIcon,
  LayoutGridIcon,
  ListIcon,
  ListMusicIcon,
  PinIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  ShuffleIcon,
  SparklesIcon,
  Trash2Icon,
} from "@mdevs/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import useSWR, { useSWRConfig } from "swr";
import { MusicArtwork } from "@/components/music/music-artwork";
import { useMusicPlayer } from "@/components/music/music-player-provider";
import { MusicTrackCard } from "@/components/music/music-track-card";
import { MusicTrackRow } from "@/components/music/music-track-row";
import { Button } from "@/components/ui/button";
import {
  formatMusicDuration,
  MAI_MUSIC_AI_PANEL_EVENT,
  type MaiMusicAiPanelEventDetail,
  type MusicHomePayload,
  type MusicPlaylistDetailDTO,
  type MusicPlaylistDTO,
  type MusicTrackDTO,
} from "@/lib/music/types";
import { cn, fetcher } from "@/lib/utils";

type LibraryTab = "playlists" | "favorites" | "history";
type PlaylistLibrarySort =
  "pinned" | "recent" | "title" | "tracks" | "duration";

export function MusicLibraryClient() {
  const router = useRouter();
  const { mutate: globalMutate } = useSWRConfig();
  const [tab, setTab] = useState<LibraryTab>("playlists");
  const [newTitle, setNewTitle] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [playlistSearch, setPlaylistSearch] = useState("");
  const [playlistSort, setPlaylistSort] =
    useState<PlaylistLibrarySort>("pinned");
  const [tracksViewMode, setTracksViewMode] = useState<"grid" | "list">("list");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("mai.music-library-view.v1");
      if (saved === "grid" || saved === "list") {
        setTracksViewMode(saved);
      }
    } catch {
      // Stockage local indisponible
    }
  }, []);

  function handleTracksViewModeChange(next: "grid" | "list") {
    setTracksViewMode(next);
    try {
      window.localStorage.setItem("mai.music-library-view.v1", next);
    } catch {
      // Stockage local indisponible
    }
  }

  const { playQueue, registerFavoriteStates } = useMusicPlayer();

  const { data: playlistsData, mutate: mutatePlaylists } = useSWR<{
    playlists: MusicPlaylistDTO[];
  }>("/api/music/playlists", fetcher, { revalidateOnFocus: false });
  const { data: prefsData, mutate: mutatePrefs } = useSWR<{
    pinnedPlaylistIds?: string[];
  }>("/api/music/preferences", fetcher, { revalidateOnFocus: false });
  const { data: favData, isLoading: favLoading } = useSWR<{
    tracks: MusicTrackDTO[];
  }>("/api/music/favorites", fetcher, { revalidateOnFocus: false });
  const { data: homeData } = useSWR<MusicHomePayload>(
    "/api/music/home",
    fetcher,
    { revalidateOnFocus: false }
  );

  const pinnedIds = prefsData?.pinnedPlaylistIds ?? [];
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);

  const allPlaylists = playlistsData?.playlists ?? [];
  const rawUserPlaylists = allPlaylists.filter(
    (p) => p.isOwner && !p.isOfficial
  );
  const rawOfficialPlaylists = allPlaylists.filter((p) => p.isOfficial);

  const filterAndSort = (list: MusicPlaylistDTO[]) => {
    const q = playlistSearch
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "");
    const filtered = q
      ? list.filter((p) =>
          `${p.title} ${p.description ?? ""}`
            .toLowerCase()
            .normalize("NFD")
            .replace(/\p{M}/gu, "")
            .includes(q)
        )
      : [...list];

    return filtered.sort((a, b) => {
      if (playlistSort === "pinned") {
        const pinDiff =
          Number(pinnedSet.has(b.id)) - Number(pinnedSet.has(a.id));
        if (pinDiff !== 0) return pinDiff;
        return (
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );
      }
      if (playlistSort === "title") {
        return a.title.localeCompare(b.title, "fr");
      }
      if (playlistSort === "tracks") {
        return b.trackCount - a.trackCount;
      }
      if (playlistSort === "duration") {
        return b.totalDurationSeconds - a.totalDurationSeconds;
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  };

  const userPlaylists = filterAndSort(rawUserPlaylists);
  const officialPlaylists = filterAndSort(rawOfficialPlaylists);
  const favorites = favData?.tracks ?? [];
  const recentHistory = homeData?.recentlyPlayed ?? [];

  useEffect(() => {
    if (favorites.length > 0) {
      registerFavoriteStates(favorites);
    }
  }, [favorites, registerFavoriteStates]);

  async function handlePlayPlaylist(
    playlist: MusicPlaylistDTO,
    shuffle = false
  ) {
    try {
      const res = await fetch(
        `/api/music/playlists/${encodeURIComponent(playlist.id)}`
      );
      const payload = (await res.json().catch(() => ({}))) as {
        playlist?: MusicPlaylistDetailDTO;
      };
      const tracks = payload.playlist?.tracks ?? [];
      if (tracks.length === 0) {
        toast.info("Cette playlist ne contient pas encore de piste.");
        return;
      }
      const list = shuffle
        ? [...tracks].sort(() => Math.random() - 0.5)
        : tracks;
      playQueue(list, 0);
    } catch {
      toast.error("Impossible de lancer cette playlist.");
    }
  }

  async function handleTogglePin(playlistId: string) {
    const isPinned = pinnedSet.has(playlistId);
    const nextPinned = isPinned
      ? pinnedIds.filter((id) => id !== playlistId)
      : [playlistId, ...pinnedIds.filter((id) => id !== playlistId)];
    try {
      const res = await fetch("/api/music/preferences", {
        body: JSON.stringify({ pinnedPlaylistIds: nextPinned }),
        headers: { "Content-Type": "application/json" },
        method: "PUT",
      });
      if (!res.ok) {
        toast.error("Impossible de modifier l'épinglage.");
        return;
      }
      await mutatePrefs({ pinnedPlaylistIds: nextPinned }, false);
      void globalMutate("/api/music/home");
      toast.success(
        isPinned ? "Playlist désépinglée." : "Playlist épinglée sur l'accueil."
      );
    } catch {
      toast.error("Impossible de modifier l'épinglage.");
    }
  }

  async function handleDuplicatePlaylist(playlist: MusicPlaylistDTO) {
    const res = await fetch(
      `/api/music/playlists/${encodeURIComponent(playlist.id)}/duplicate`,
      {
        body: JSON.stringify({}),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      }
    );
    const payload = (await res.json().catch(() => ({}))) as {
      playlist?: { id: string; title: string };
    };
    if (!res.ok || !payload.playlist) {
      toast.error("Impossible de dupliquer cette playlist.");
      return;
    }
    await mutatePlaylists();
    void globalMutate("/api/music/home");
    toast.success(`« ${payload.playlist.title} » ajoutée à vos playlists.`);
  }

  async function handleCreatePlaylist(event: React.FormEvent) {
    event.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    setCreating(true);
    try {
      const res = await fetch("/api/music/playlists", {
        body: JSON.stringify({
          description: newDescription.trim() || null,
          title,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = (await res.json().catch(() => ({}))) as {
        message?: string;
        playlist?: { id: string; title: string };
      };
      if (!res.ok || !payload.playlist) {
        toast.error(payload.message ?? "Création de playlist impossible.");
        return;
      }
      setNewTitle("");
      setNewDescription("");
      await mutatePlaylists();
      void globalMutate("/api/music/home");
      toast.success(`Playlist « ${payload.playlist.title} » créée.`);
      router.push(`/music/playlists/${payload.playlist.id}`);
    } finally {
      setCreating(false);
    }
  }

  async function handleDeletePlaylist(playlist: MusicPlaylistDTO) {
    const confirmed = window.confirm(
      `Supprimer la playlist « ${playlist.title} » ?`
    );
    if (!confirmed) return;
    const res = await fetch(
      `/api/music/playlists/${encodeURIComponent(playlist.id)}`,
      { method: "DELETE" }
    );
    if (!res.ok) {
      toast.error("Impossible de supprimer cette playlist.");
      return;
    }
    toast.success(`Playlist « ${playlist.title} » supprimée.`);
    await mutatePlaylists();
    void globalMutate("/api/music/home");
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">Bibliothèque</h1>
        <p className="text-sm text-muted-foreground">
          Retrouvez, organisez et lancez vos playlists, vos coups de cœur et
          votre historique d&apos;écoute.
        </p>
      </header>

      <div className="flex flex-wrap gap-2">
        <button
          className="chip text-xs"
          data-active={tab === "playlists"}
          onClick={() => setTab("playlists")}
          type="button"
        >
          <ListMusicIcon className="mr-1.5 size-3.5" />
          Playlists ({rawUserPlaylists.length + rawOfficialPlaylists.length})
        </button>
        <button
          className="chip text-xs"
          data-active={tab === "favorites"}
          onClick={() => setTab("favorites")}
          type="button"
        >
          <HeartIcon className="mr-1.5 size-3.5" />
          Titres aimés ({favorites.length})
        </button>
        <button
          className="chip text-xs"
          data-active={tab === "history"}
          onClick={() => setTab("history")}
          type="button"
        >
          Historique ({recentHistory.length})
        </button>
      </div>

      {tab === "playlists" ? (
        <div className="space-y-6">
          <form
            className="surface-card space-y-3 p-4"
            onSubmit={(e) => void handleCreatePlaylist(e)}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Nouvelle playlist</h2>
              <Button
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent<MaiMusicAiPanelEventDetail>(
                      MAI_MUSIC_AI_PANEL_EVENT,
                      { detail: { open: true } }
                    )
                  )
                }
                size="sm"
                type="button"
                variant="outline"
              >
                <SparklesIcon className="mr-1.5 size-3.5" />
                Composer avec mAI
              </Button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                aria-label="Titre de la playlist"
                className="field-input text-sm"
                maxLength={120}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Ex. Deep Focus Coding"
                type="text"
                value={newTitle}
              />
              <input
                aria-label="Description facultative"
                className="field-input text-sm"
                maxLength={300}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="Description (facultatif)"
                type="text"
                value={newDescription}
              />
            </div>
            <Button
              disabled={creating || !newTitle.trim()}
              size="sm"
              type="submit"
            >
              <PlusIcon className="mr-1.5 size-3.5" />
              Créer la playlist
            </Button>
          </form>

          {/* Filtre et tri des playlists */}
          {rawUserPlaylists.length + rawOfficialPlaylists.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-52 flex-1 sm:max-w-xs">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  aria-label="Rechercher une playlist"
                  className="field-input h-8 w-full pl-8 text-xs"
                  onChange={(e) => setPlaylistSearch(e.target.value)}
                  placeholder="Filtrer mes playlists…"
                  type="search"
                  value={playlistSearch}
                />
              </div>
              <select
                aria-label="Trier les playlists"
                className="field-input h-8 text-xs"
                onChange={(e) =>
                  setPlaylistSort(e.target.value as PlaylistLibrarySort)
                }
                value={playlistSort}
              >
                <option value="pinned">Épinglées d&apos;abord</option>
                <option value="recent">Récemment modifiées</option>
                <option value="title">Ordre alphabétique (A → Z)</option>
                <option value="tracks">Nombre de titres</option>
                <option value="duration">Durée totale</option>
              </select>
            </div>
          ) : null}

          <section className="space-y-3">
            <h2 className="text-base font-semibold">Mes playlists</h2>
            {userPlaylists.length === 0 ? (
              <p className="surface-muted text-xs text-muted-foreground">
                {playlistSearch
                  ? "Aucune playlist personnelle ne correspond à votre recherche."
                  : "Vous n'avez pas encore créé de playlist personnelle."}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {userPlaylists.map((pl) => {
                  const isPinned = pinnedSet.has(pl.id);
                  return (
                    <div
                      className="surface-card flex flex-col gap-2.5 p-3 transition-all duration-200 hover:-translate-y-0.5 hover:border-border hover:shadow-xs"
                      key={pl.id}
                    >
                      <div className="flex items-center gap-3">
                        <Link
                          className="flex min-w-0 flex-1 items-center gap-3"
                          href={`/music/playlists/${pl.id}`}
                        >
                          <MusicArtwork
                            alt={pl.title}
                            className="size-14 shrink-0 rounded-lg"
                            mosaicCovers={pl.previewCovers}
                            src={pl.coverSrc}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-sm font-semibold text-foreground">
                                {pl.title}
                              </p>
                              {isPinned ? (
                                <PinIcon className="size-3 shrink-0 text-warning" />
                              ) : null}
                            </div>
                            <p className="truncate text-xs text-muted-foreground">
                              {pl.trackCount} titre
                              {pl.trackCount > 1 ? "s" : ""} ·{" "}
                              {formatMusicDuration(pl.totalDurationSeconds)}
                              {pl.isPublic ? " · Partagée" : ""}
                            </p>
                          </div>
                        </Link>
                      </div>
                      <div className="flex flex-wrap items-center gap-1 border-t border-border/40 pt-2">
                        <Button
                          disabled={pl.trackCount === 0}
                          onClick={() => void handlePlayPlaylist(pl, false)}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          <PlayIcon className="mr-1 size-3" />
                          Lire
                        </Button>
                        <Button
                          disabled={pl.trackCount < 2}
                          onClick={() => void handlePlayPlaylist(pl, true)}
                          size="icon-sm"
                          title="Lecture aléatoire"
                          type="button"
                          variant="ghost"
                        >
                          <ShuffleIcon className="size-3.5" />
                        </Button>
                        <Button
                          aria-label={
                            isPinned ? "Désépingler" : "Épingler sur l'accueil"
                          }
                          onClick={() => void handleTogglePin(pl.id)}
                          size="icon-sm"
                          title={
                            isPinned ? "Désépingler" : "Épingler sur l'accueil"
                          }
                          type="button"
                          variant="ghost"
                        >
                          <PinIcon
                            className={cn(
                              "size-3.5",
                              isPinned && "text-warning"
                            )}
                          />
                        </Button>
                        <Button
                          aria-label={`Dupliquer ${pl.title}`}
                          onClick={() => void handleDuplicatePlaylist(pl)}
                          size="icon-sm"
                          title="Dupliquer"
                          type="button"
                          variant="ghost"
                        >
                          <CopyIcon className="size-3.5" />
                        </Button>
                        <Button
                          aria-label={`Supprimer ${pl.title}`}
                          className="ml-auto"
                          onClick={() => void handleDeletePlaylist(pl)}
                          size="icon-sm"
                          title="Supprimer"
                          type="button"
                          variant="ghost"
                        >
                          <Trash2Icon className="size-3.5 text-destructive" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {officialPlaylists.length > 0 ? (
            <section className="space-y-3">
              <h2 className="text-base font-semibold">
                Playlists officielles mAI
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {officialPlaylists.map((pl) => {
                  const isPinned = pinnedSet.has(pl.id);
                  return (
                    <div
                      className="surface-card flex flex-col gap-2.5 p-3 transition-all duration-200 hover:-translate-y-0.5 hover:border-border hover:shadow-xs"
                      key={pl.id}
                    >
                      <Link
                        className="flex min-w-0 items-center gap-3"
                        href={`/music/playlists/${pl.id}`}
                      >
                        <MusicArtwork
                          alt={pl.title}
                          className="size-14 shrink-0 rounded-lg"
                          mosaicCovers={pl.previewCovers}
                          src={pl.coverSrc}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {pl.title}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {pl.trackCount} titre{pl.trackCount > 1 ? "s" : ""}{" "}
                            · {formatMusicDuration(pl.totalDurationSeconds)}
                          </p>
                        </div>
                      </Link>
                      <div className="flex items-center gap-1 border-t border-border/40 pt-2">
                        <Button
                          disabled={pl.trackCount === 0}
                          onClick={() => void handlePlayPlaylist(pl, false)}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          <PlayIcon className="mr-1 size-3" />
                          Lire
                        </Button>
                        <Button
                          onClick={() => void handleTogglePin(pl.id)}
                          size="icon-sm"
                          title={isPinned ? "Désépingler" : "Épingler"}
                          type="button"
                          variant="ghost"
                        >
                          <PinIcon
                            className={cn(
                              "size-3.5",
                              isPinned && "text-warning"
                            )}
                          />
                        </Button>
                        <Button
                          onClick={() => void handleDuplicatePlaylist(pl)}
                          size="icon-sm"
                          title="Copier dans mes playlists"
                          type="button"
                          variant="ghost"
                        >
                          <CopyIcon className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {tab === "favorites" ? (
        <section className="surface-card space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Titres aimés</h2>
            <div className="flex items-center gap-1.5">
              <fieldset
                aria-label="Mode d'affichage"
                className="inline-flex items-center rounded-lg border border-border/60 bg-muted/40 p-0.5"
              >
                <button
                  aria-label="Vue liste"
                  className="chip rounded-md px-2 py-1 text-xs"
                  data-active={tracksViewMode === "list" ? "true" : undefined}
                  onClick={() => handleTracksViewModeChange("list")}
                  type="button"
                >
                  <ListIcon className="size-3.5" />
                </button>
                <button
                  aria-label="Vue grille"
                  className="chip rounded-md px-2 py-1 text-xs"
                  data-active={tracksViewMode === "grid" ? "true" : undefined}
                  onClick={() => handleTracksViewModeChange("grid")}
                  type="button"
                >
                  <LayoutGridIcon className="size-3.5" />
                </button>
              </fieldset>
              {favorites.length > 0 ? (
                <Button
                  onClick={() => playQueue(favorites, 0)}
                  size="sm"
                  type="button"
                >
                  <PlayIcon className="mr-1.5 size-3.5" />
                  Lire mes favoris
                </Button>
              ) : null}
            </div>
          </div>
          {favLoading ? (
            <p className="text-xs text-muted-foreground">Chargement…</p>
          ) : favorites.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Cliquez sur l&apos;icône cœur d&apos;une musique pour la retrouver
              ici.
            </p>
          ) : tracksViewMode === "grid" ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
              {favorites.map((track, idx) => (
                <MusicTrackCard
                  index={idx}
                  key={track.id}
                  playlistOptions={rawUserPlaylists}
                  queueContext={favorites}
                  track={track}
                />
              ))}
            </div>
          ) : (
            <div className="space-y-1">
              {favorites.map((track, idx) => (
                <MusicTrackRow
                  index={idx}
                  key={track.id}
                  playlistOptions={rawUserPlaylists}
                  queueContext={favorites}
                  track={track}
                />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {tab === "history" ? (
        <section className="surface-card space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Écoutés récemment</h2>
            <fieldset
              aria-label="Mode d'affichage"
              className="inline-flex items-center rounded-lg border border-border/60 bg-muted/40 p-0.5"
            >
              <button
                aria-label="Vue liste"
                className="chip rounded-md px-2 py-1 text-xs"
                data-active={tracksViewMode === "list" ? "true" : undefined}
                onClick={() => handleTracksViewModeChange("list")}
                type="button"
              >
                <ListIcon className="size-3.5" />
              </button>
              <button
                aria-label="Vue grille"
                className="chip rounded-md px-2 py-1 text-xs"
                data-active={tracksViewMode === "grid" ? "true" : undefined}
                onClick={() => handleTracksViewModeChange("grid")}
                type="button"
              >
                <LayoutGridIcon className="size-3.5" />
              </button>
            </fieldset>
          </div>
          {recentHistory.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Votre historique d&apos;écoute apparaîtra ici dès votre première
              lecture.
            </p>
          ) : tracksViewMode === "grid" ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
              {recentHistory.map((track, idx) => (
                <MusicTrackCard
                  index={idx}
                  key={track.id}
                  playlistOptions={rawUserPlaylists}
                  queueContext={recentHistory}
                  track={track}
                />
              ))}
            </div>
          ) : (
            <div className="space-y-1">
              {recentHistory.map((track, idx) => (
                <MusicTrackRow
                  index={idx}
                  key={track.id}
                  playlistOptions={rawUserPlaylists}
                  queueContext={recentHistory}
                  track={track}
                />
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
