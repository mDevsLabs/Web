"use client";

import {
  HeartIcon,
  ListMusicIcon,
  PlayIcon,
  PlusIcon,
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
  type MusicHomePayload,
  type MusicPlaylistDTO,
  type MusicTrackDTO,
} from "@/lib/music/types";
import { fetcher } from "@/lib/utils";

type LibraryTab = "playlists" | "favorites" | "history";

export function MusicLibraryClient() {
  const router = useRouter();
  const [tab, setTab] = useState<LibraryTab>("playlists");
  const [newTitle, setNewTitle] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [creating, setCreating] = useState(false);

  const { playQueue, registerFavoriteStates } = useMusicPlayer();

  const { data: playlistsData, mutate: mutatePlaylists } = useSWR<{
    playlists: MusicPlaylistDTO[];
  }>("/api/music/playlists", fetcher, { revalidateOnFocus: false });
  const { data: favData, isLoading: favLoading } = useSWR<{
    tracks: MusicTrackDTO[];
  }>("/api/music/favorites", fetcher, { revalidateOnFocus: false });
  const { data: homeData } = useSWR<MusicHomePayload>(
    "/api/music/home",
    fetcher,
    { revalidateOnFocus: false }
  );

  const allPlaylists = playlistsData?.playlists ?? [];
  const userPlaylists = allPlaylists.filter((p) => p.isOwner && !p.isOfficial);
  const officialPlaylists = allPlaylists.filter((p) => p.isOfficial);
  const favorites = favData?.tracks ?? [];
  const recentHistory = homeData?.recentlyPlayed ?? [];

  useEffect(() => {
    if (favorites.length > 0) {
      registerFavoriteStates(favorites);
    }
  }, [favorites, registerFavoriteStates]);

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
      toast.success(`Playlist « ${payload.playlist.title} » créée.`);
      router.push(`/music/playlists/${payload.playlist.id}`);
    } finally {
      setCreating(false);
    }
  }

  async function handleDeletePlaylist(playlist: MusicPlaylistDTO) {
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
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">Bibliothèque</h1>
        <p className="text-sm text-muted-foreground">
          Retrouvez vos playlists, vos coups de cœur et votre historique
          d&apos;écoute.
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
          Playlists ({userPlaylists.length + officialPlaylists.length})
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

          <section className="space-y-3">
            <h2 className="text-base font-semibold">Mes playlists</h2>
            {userPlaylists.length === 0 ? (
              <p className="surface-muted text-xs text-muted-foreground">
                Vous n&apos;avez pas encore créé de playlist personnelle.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {userPlaylists.map((pl) => (
                  <div
                    className="surface-card flex items-center gap-3 p-3"
                    key={pl.id}
                  >
                    <Link
                      className="flex min-w-0 flex-1 items-center gap-3"
                      href={`/music/playlists/${pl.id}`}
                    >
                      <MusicArtwork
                        alt={pl.title}
                        className="size-14 shrink-0 rounded-lg"
                        src={pl.coverSrc}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {pl.title}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {pl.trackCount} titre{pl.trackCount > 1 ? "s" : ""} ·{" "}
                          {formatMusicDuration(pl.totalDurationSeconds)}
                          {pl.isPublic ? " · Partagée" : ""}
                        </p>
                      </div>
                    </Link>
                    <Button
                      aria-label={`Supprimer ${pl.title}`}
                      onClick={() => void handleDeletePlaylist(pl)}
                      size="icon-sm"
                      type="button"
                      variant="ghost"
                    >
                      <Trash2Icon className="size-4 text-destructive" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {officialPlaylists.length > 0 ? (
            <section className="space-y-3">
              <h2 className="text-base font-semibold">
                Playlists officielles mAI
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {officialPlaylists.map((pl) => (
                  <Link
                    className="surface-card flex items-center gap-3 p-3 transition-colors hover:border-border"
                    href={`/music/playlists/${pl.id}`}
                    key={pl.id}
                  >
                    <MusicArtwork
                      alt={pl.title}
                      className="size-14 shrink-0 rounded-lg"
                      src={pl.coverSrc}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {pl.title}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {pl.trackCount} titre{pl.trackCount > 1 ? "s" : ""} ·{" "}
                        {formatMusicDuration(pl.totalDurationSeconds)}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {tab === "favorites" ? (
        <section className="surface-card space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Titres aimés</h2>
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
          {favLoading ? (
            <p className="text-xs text-muted-foreground">Chargement…</p>
          ) : favorites.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Cliquez sur l&apos;icône cœur d&apos;une musique pour la retrouver
              ici.
            </p>
          ) : (
            <div className="space-y-1">
              {favorites.map((track, idx) => (
                <MusicTrackRow
                  index={idx}
                  key={track.id}
                  playlistOptions={userPlaylists}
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
          <h2 className="text-base font-semibold">Écoutés récemment</h2>
          {recentHistory.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Votre historique d&apos;écoute apparaîtra ici dès votre première
              lecture.
            </p>
          ) : (
            <div className="space-y-1">
              {recentHistory.map((track, idx) => (
                <MusicTrackRow
                  index={idx}
                  key={track.id}
                  playlistOptions={userPlaylists}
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
