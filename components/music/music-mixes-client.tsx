"use client";

import {
  CompassIcon,
  Loader2Icon,
  PlayIcon,
  PlusIcon,
  ShuffleIcon,
} from "@mdevs/icons";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { useMusicPlayer } from "@/components/music/music-player-provider";
import { MusicTrackRow } from "@/components/music/music-track-row";
import { Button } from "@/components/ui/button";
import {
  MUSIC_MOODS,
  type MusicHomePayload,
  type MusicMixDTO,
  type MusicTrackDTO,
} from "@/lib/music/types";
import { fetcher } from "@/lib/utils";

export function MusicMixesClient() {
  const router = useRouter();
  const { playQueue } = useMusicPlayer();
  const { data, isLoading } = useSWR<MusicHomePayload>(
    "/api/music/home",
    fetcher,
    { revalidateOnFocus: false }
  );

  const [selectedMood, setSelectedMood] = useState<string>("");
  const [selectedGenre, setSelectedGenre] = useState<string>("");
  const [customTracks, setCustomTracks] = useState<MusicTrackDTO[] | null>(
    null
  );
  const [buildingCustom, setBuildingCustom] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);

  async function handleBuildCustomMix() {
    setBuildingCustom(true);
    try {
      const qs = new URLSearchParams({ limit: "25", sort: "popular" });
      if (selectedMood) qs.set("mood", selectedMood);
      if (selectedGenre) qs.set("genre", selectedGenre);
      const res = await fetch(`/api/music/tracks?${qs.toString()}`);
      const payload = (await res.json().catch(() => ({}))) as {
        tracks?: MusicTrackDTO[];
      };
      const list = payload.tracks ?? [];
      // Mélange léger pour varier le mix personnalisé
      const shuffled = [...list].sort(() => Math.random() - 0.5);
      setCustomTracks(shuffled);
      if (shuffled.length > 0) {
        playQueue(shuffled, 0);
        toast.success(`Mix personnalisé lancé (${shuffled.length} titre(s)).`);
      } else {
        toast.info("Aucune piste trouvée pour cette combinaison.");
      }
    } finally {
      setBuildingCustom(false);
    }
  }

  async function handleSaveAsPlaylist(
    title: string,
    subtitle: string,
    tracks: MusicTrackDTO[],
    key: string
  ) {
    if (tracks.length === 0) return;
    setSavingId(key);
    try {
      const res = await fetch("/api/music/playlists", {
        body: JSON.stringify({
          description: subtitle,
          title,
          trackIds: tracks.map((t) => t.id),
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = (await res.json().catch(() => ({}))) as {
        playlist?: { id: string; title: string };
      };
      if (!res.ok || !payload.playlist) {
        toast.error("Impossible d'enregistrer ce mix.");
        return;
      }
      toast.success(`Playlist « ${payload.playlist.title} » enregistrée.`);
      router.push(`/music/playlists/${payload.playlist.id}`);
    } finally {
      setSavingId(null);
    }
  }

  const mixes: MusicMixDTO[] = data?.mixes ?? [];
  const genres = data?.genres ?? [];

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">Mix &amp; Radio</h1>
        <p className="text-sm text-muted-foreground">
          Lancez un mix automatique mAI ou composez une sélection sur mesure par
          ambiance et par genre.
        </p>
      </header>

      {/* Studio de mix personnalisé */}
      <section className="surface-card space-y-4 p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <CompassIcon className="size-4 text-muted-foreground" />
          <h2 className="text-base font-semibold">Composer un mix rapide</h2>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Ambiance</p>
          <div className="flex flex-wrap gap-1.5">
            <button
              className="chip text-xs"
              data-active={!selectedMood}
              onClick={() => setSelectedMood("")}
              type="button"
            >
              Toutes
            </button>
            {MUSIC_MOODS.map((m) => (
              <button
                className="chip text-xs"
                data-active={selectedMood === m.id}
                key={m.id}
                onClick={() =>
                  setSelectedMood(selectedMood === m.id ? "" : m.id)
                }
                type="button"
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {genres.length > 0 ? (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Genre</p>
            <div className="flex flex-wrap gap-1.5">
              <button
                className="chip text-xs"
                data-active={!selectedGenre}
                onClick={() => setSelectedGenre("")}
                type="button"
              >
                Tous
              </button>
              {genres.map((g) => (
                <button
                  className="chip text-xs"
                  data-active={selectedGenre === g}
                  key={g}
                  onClick={() => setSelectedGenre(selectedGenre === g ? "" : g)}
                  type="button"
                >
                  {g}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            disabled={buildingCustom}
            onClick={() => void handleBuildCustomMix()}
            size="sm"
            type="button"
          >
            {buildingCustom ? (
              <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
            ) : (
              <ShuffleIcon className="mr-1.5 size-3.5" />
            )}
            Générer et lancer le mix
          </Button>
          {customTracks && customTracks.length > 0 ? (
            <Button
              disabled={savingId === "custom"}
              onClick={() =>
                void handleSaveAsPlaylist(
                  `Mix ${selectedMood || selectedGenre || "mAI"}`,
                  "Mix personnalisé créé depuis mAI Music",
                  customTracks,
                  "custom"
                )
              }
              size="sm"
              type="button"
              variant="outline"
            >
              <PlusIcon className="mr-1.5 size-3.5" />
              Enregistrer en playlist
            </Button>
          ) : null}
        </div>

        {customTracks && customTracks.length > 0 ? (
          <div className="space-y-1 border-t border-border/50 pt-3">
            {customTracks.map((track, idx) => (
              <MusicTrackRow
                index={idx}
                key={track.id}
                queueContext={customTracks}
                track={track}
              />
            ))}
          </div>
        ) : null}
      </section>

      {/* Mix automatiques */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Mix automatiques mAI
        </h2>
        {isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {[1, 2, 3, 4].map((i) => (
              <div
                className="h-36 animate-pulse rounded-2xl bg-muted/40"
                key={i}
              />
            ))}
          </div>
        ) : mixes.length === 0 ? (
          <p className="surface-muted text-sm text-muted-foreground">
            Les mix apparaîtront dès que des pistes seront disponibles dans le
            catalogue.
          </p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {mixes.map((mix) => (
              <div
                className="surface-card space-y-3 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-border hover:shadow-xs"
                key={mix.id}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold">{mix.title}</h3>
                    <p className="text-xs text-muted-foreground">
                      {mix.subtitle}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <Button
                      onClick={() => playQueue(mix.tracks, 0)}
                      size="sm"
                      type="button"
                    >
                      <PlayIcon className="mr-1 size-3.5" />
                      Lire
                    </Button>
                    <Button
                      disabled={savingId === mix.id}
                      onClick={() =>
                        void handleSaveAsPlaylist(
                          mix.title,
                          mix.subtitle,
                          mix.tracks,
                          mix.id
                        )
                      }
                      size="sm"
                      title="Transformer en playlist"
                      type="button"
                      variant="outline"
                    >
                      <PlusIcon className="size-3.5" />
                    </Button>
                  </div>
                </div>
                <div className="space-y-0.5">
                  {mix.tracks.slice(0, 4).map((track, idx) => (
                    <MusicTrackRow
                      index={idx}
                      key={track.id}
                      queueContext={mix.tracks}
                      track={track}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
