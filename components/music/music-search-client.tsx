"use client";

import { PlayIcon, SearchIcon, XIcon } from "@mdevs/icons";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { useMusicPlayer } from "@/components/music/music-player-provider";
import { MusicTrackRow } from "@/components/music/music-track-row";
import { Button } from "@/components/ui/button";
import {
  MUSIC_MOODS,
  type MusicMixDTO,
  type MusicPlaylistDTO,
  type MusicTrackDTO,
} from "@/lib/music/types";
import { fetcher } from "@/lib/utils";

export function MusicSearchClient() {
  const searchParams = useSearchParams();
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [mood, setMood] = useState(searchParams.get("mood") ?? "");
  const [genre, setGenre] = useState(searchParams.get("genre") ?? "");
  const [sort, setSort] = useState<"recent" | "popular" | "title" | "bpm">(
    (searchParams.get("sort") as "recent" | "popular" | "title" | "bpm") ||
      "recent"
  );

  const { playQueue, registerFavoriteStates } = useMusicPlayer();

  const qs = new URLSearchParams();
  if (query.trim()) qs.set("q", query.trim());
  if (mood) qs.set("mood", mood);
  if (genre) qs.set("genre", genre);
  qs.set("sort", sort);

  const { data, error, isLoading } = useSWR<{ tracks: MusicTrackDTO[] }>(
    `/api/music/tracks?${qs.toString()}`,
    fetcher,
    { keepPreviousData: true, revalidateOnFocus: false }
  );
  const { data: playlistsData } = useSWR<{ playlists: MusicPlaylistDTO[] }>(
    "/api/music/playlists",
    fetcher,
    { revalidateOnFocus: false }
  );

  const tracks = data?.tracks ?? [];
  const userPlaylists = (playlistsData?.playlists ?? []).filter(
    (p) => p.isOwner && !p.isOfficial
  );

  useEffect(() => {
    if (tracks.length > 0) {
      registerFavoriteStates(tracks);
    }
  }, [registerFavoriteStates, tracks]);

  async function handleRadio(track: MusicTrackDTO) {
    try {
      const res = await fetch(
        `/api/music/tracks/${encodeURIComponent(track.id)}`
      );
      const payload = (await res.json().catch(() => ({}))) as {
        similarMix?: MusicMixDTO;
      };
      if (payload.similarMix?.tracks.length) {
        playQueue(payload.similarMix.tracks, 0);
        toast.success(`Mix lancé autour de « ${track.title} ».`);
      }
    } catch {
      toast.error("Impossible de lancer la radio similaire.");
    }
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">Recherche</h1>
        <p className="text-sm text-muted-foreground">
          Parcourez les musiques mAI par titre, genre, ambiance, mot-clé ou BPM.
        </p>
      </header>

      <div className="surface-card space-y-4 p-4">
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-56 flex-1">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              aria-label="Rechercher une musique mAI"
              className="field-input w-full pl-9 text-sm"
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Titre, genre, ambiance, mot-clé…"
              type="search"
              value={query}
            />
          </div>
          <select
            aria-label="Ordre de tri"
            className="field-input text-xs"
            onChange={(e) =>
              setSort(e.target.value as "recent" | "popular" | "title" | "bpm")
            }
            value={sort}
          >
            <option value="recent">Ajouts récents</option>
            <option value="popular">Plus écoutés</option>
            <option value="title">Ordre alphabétique</option>
            <option value="bpm">Tempo (BPM)</option>
          </select>
          {(query || mood || genre) && (
            <Button
              onClick={() => {
                setQuery("");
                setMood("");
                setGenre("");
              }}
              size="sm"
              type="button"
              variant="outline"
            >
              <XIcon className="mr-1 size-3.5" />
              Réinitialiser
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            className="chip text-xs"
            data-active={!mood}
            onClick={() => setMood("")}
            type="button"
          >
            Toutes ambiances
          </button>
          {MUSIC_MOODS.map((m) => (
            <button
              className="chip text-xs"
              data-active={mood === m.id}
              key={m.id}
              onClick={() => setMood(mood === m.id ? "" : m.id)}
              type="button"
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <p className="surface-muted text-sm text-destructive">
          Erreur lors de la recherche dans le catalogue.
        </p>
      ) : isLoading && tracks.length === 0 ? (
        <div className="space-y-2">
          {[1, 2, 3, 4, 5].map((i) => (
            <div
              className="h-14 animate-pulse rounded-xl bg-muted/40"
              key={i}
            />
          ))}
        </div>
      ) : tracks.length === 0 ? (
        <div className="surface-card py-10 text-center text-sm text-muted-foreground">
          Aucune piste ne correspond à vos critères actuels.
        </div>
      ) : (
        <section className="surface-card space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              {tracks.length} résultat{tracks.length > 1 ? "s" : ""}
            </span>
            <Button
              onClick={() => playQueue(tracks, 0)}
              size="sm"
              type="button"
              variant="outline"
            >
              <PlayIcon className="mr-1.5 size-3.5" />
              Tout écouter
            </Button>
          </div>
          <div className="space-y-1">
            {tracks.map((track, idx) => (
              <MusicTrackRow
                index={idx}
                key={track.id}
                onStartRadio={handleRadio}
                playlistOptions={userPlaylists}
                queueContext={tracks}
                track={track}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
