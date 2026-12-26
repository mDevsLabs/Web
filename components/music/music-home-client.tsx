"use client";

import {
  CompassIcon,
  ListMusicIcon,
  Loader2Icon,
  PlayIcon,
  PlusIcon,
  RepeatIcon,
  SparklesIcon,
  TrendingUpIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { MusicArtwork } from "@/components/music/music-artwork";
import { MusicBrandLogo } from "@/components/music/music-brand-logo";
import { useMusicPlayer } from "@/components/music/music-player-provider";
import { MusicTrackRow } from "@/components/music/music-track-row";
import { Button } from "@/components/ui/button";
import {
  formatMusicDuration,
  labelForMood,
  MAI_MUSIC_AI_PANEL_EVENT,
  type MaiMusicAiPanelEventDetail,
  type MusicHomePayload,
  type MusicMixDTO,
  type MusicTrackDTO,
} from "@/lib/music/types";
import { fetcher } from "@/lib/utils";

export function MusicHomeClient({
  initialData,
}: {
  initialData?: MusicHomePayload;
} = {}) {
  const router = useRouter();
  const { animatedCovers, playQueue, playTrack, registerFavoriteStates } =
    useMusicPlayer();
  const { data, error, isLoading, mutate } = useSWR<MusicHomePayload>(
    "/api/music/home",
    fetcher,
    {
      fallbackData: initialData,
      revalidateOnFocus: false,
      revalidateOnMount: !initialData,
    }
  );
  const [creatingFromMix, setCreatingFromMix] = useState<string | null>(null);
  const [catalogSort, setCatalogSort] = useState<
    "recent" | "popular" | "duration" | "bpm"
  >("recent");

  function openMusicAiPanel(detail?: MaiMusicAiPanelEventDetail) {
    window.dispatchEvent(
      new CustomEvent<MaiMusicAiPanelEventDetail>(MAI_MUSIC_AI_PANEL_EVENT, {
        detail: { open: true, ...detail },
      })
    );
  }

  useEffect(() => {
    if (!data) return;
    registerFavoriteStates([
      ...data.featured,
      ...data.recentAdditions,
      ...data.recentlyPlayed,
      ...data.topTracks,
    ]);
  }, [data, registerFavoriteStates]);

  async function handleSaveMixAsPlaylist(mix: MusicMixDTO) {
    setCreatingFromMix(mix.id);
    try {
      const res = await fetch("/api/music/playlists", {
        body: JSON.stringify({
          description: mix.subtitle,
          title: mix.title,
          trackIds: mix.tracks.map((t) => t.id),
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = (await res.json().catch(() => ({}))) as {
        playlist?: { id: string; title: string };
      };
      if (!res.ok || !payload.playlist) {
        toast.error("Impossible d'enregistrer ce mix en playlist.");
        return;
      }
      toast.success(`Mix enregistré dans « ${payload.playlist.title} ».`);
      await mutate();
      router.push(`/music/playlists/${payload.playlist.id}`);
    } finally {
      setCreatingFromMix(null);
    }
  }

  async function handleStartSimilarRadio(track: MusicTrackDTO) {
    try {
      const res = await fetch(
        `/api/music/tracks/${encodeURIComponent(track.id)}`
      );
      const payload = (await res.json().catch(() => ({}))) as {
        similarMix?: MusicMixDTO;
      };
      if (payload.similarMix?.tracks.length) {
        playQueue(payload.similarMix.tracks, 0);
        toast.success(`Radio lancée à partir de « ${track.title} ».`);
      }
    } catch {
      toast.error("Impossible de créer un mix similaire.");
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-44 animate-pulse rounded-2xl bg-muted/50" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              className="h-48 animate-pulse rounded-2xl bg-muted/40"
              key={n}
            />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="surface-card space-y-3 text-center">
        <p className="text-sm font-medium text-destructive">
          Impossible de charger l&apos;accueil mAI Music.
        </p>
        <Button onClick={() => void mutate()} size="sm" variant="outline">
          Réessayer
        </Button>
      </div>
    );
  }

  const allUserOwnedPlaylists = data.userPlaylists;
  const heroTrack = data.featured[0] ?? data.recentAdditions[0] ?? null;

  if (data.totalTracks === 0) {
    return (
      <div className="space-y-6">
        <section className="surface-card space-y-4 py-10 text-center">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl border border-border/60 bg-muted/50">
            <MusicBrandLogo
              className="size-10 rounded-xl"
              iconClassName="size-6"
            />
          </div>
          <div className="mx-auto max-w-md space-y-1.5">
            <h1 className="text-xl font-semibold tracking-tight">
              Bienvenue sur mAI Music
            </h1>
            <p className="text-sm text-muted-foreground">
              Aucune musique n&apos;est encore publiée dans le catalogue. Les
              pistes créées par mAI sont ajoutées directement en base de données
              ou via le script d&apos;administration{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                bun admin music
              </code>
              .
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href="/music/library">Ouvrir ma bibliothèque</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/">Retourner sur mAI Chat</Link>
            </Button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Bannière À la une */}
      {heroTrack ? (
        <section className="surface-card relative overflow-hidden">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <MusicArtwork
              alt={heroTrack.title}
              animate={animatedCovers}
              className="size-32 shrink-0 rounded-2xl shadow-md sm:size-40"
              gifSrc={heroTrack.coverGifSrc}
              iconClassName="size-10"
              priority
              showGifBadge
              src={heroTrack.coverSrc}
            />
            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/60 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                <SparklesIcon className="size-3" />À la une · Créations mAI
              </div>
              <h1 className="truncate text-2xl font-bold tracking-tight sm:text-3xl">
                {heroTrack.title}
              </h1>
              <p className="text-sm text-muted-foreground">
                {heroTrack.artist} · {heroTrack.genre} ·{" "}
                {labelForMood(heroTrack.mood)}
                {heroTrack.bpm ? ` · ${heroTrack.bpm} BPM` : ""} ·{" "}
                {formatMusicDuration(heroTrack.durationSeconds)}
              </p>
              {heroTrack.description ? (
                <p className="line-clamp-2 max-w-2xl text-xs text-muted-foreground">
                  {heroTrack.description}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  onClick={() => playTrack(heroTrack, data.recentAdditions)}
                  size="sm"
                  type="button"
                >
                  <PlayIcon className="mr-1.5 size-3.5" />
                  Écouter maintenant
                </Button>
                <Button
                  onClick={() => playQueue(data.recentAdditions, 0)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <RepeatIcon className="mr-1.5 size-3.5" />
                  Lancer les nouveautés
                </Button>
                <Button
                  onClick={() => openMusicAiPanel()}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <SparklesIcon className="mr-1.5 size-3.5" />
                  Créer une playlist avec mAI
                </Button>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {/* Filtres rapides par ambiance & genres */}
      {(data.moods.length > 0 || data.genres.length > 0) && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Explorer par ambiance &amp; genre
            </h2>
            <Link
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
              href="/music/search"
            >
              Recherche avancée →
            </Link>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {data.moods.map((mood) => (
              <Link
                className="chip text-xs"
                href={`/music/search?mood=${encodeURIComponent(mood.id)}`}
                key={mood.id}
              >
                {mood.label} ({mood.count})
              </Link>
            ))}
            {data.genres.slice(0, 8).map((genre) => (
              <Link
                className="chip text-xs"
                href={`/music/search?genre=${encodeURIComponent(genre)}`}
                key={genre}
              >
                {genre}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Widget 1 : Catalogue triable */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight">
              Découvrir le catalogue
            </h2>
            <div className="flex items-center gap-1">
              {(
                [
                  { id: "recent", label: "Nouveautés" },
                  { id: "popular", label: "Populaires" },
                  { id: "duration", label: "Durée" },
                  { id: "bpm", label: "BPM" },
                ] as const
              ).map((opt) => (
                <button
                  className="chip text-[11px]"
                  data-active={catalogSort === opt.id ? "true" : undefined}
                  key={opt.id}
                  onClick={() => setCatalogSort(opt.id)}
                  type="button"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <Link
            className="text-xs font-medium text-muted-foreground hover:text-foreground"
            href="/music/search?sort=recent"
          >
            Tout voir →
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {[...data.recentAdditions]
            .sort((a, b) => {
              if (catalogSort === "popular") return b.playCount - a.playCount;
              if (catalogSort === "duration")
                return b.durationSeconds - a.durationSeconds;
              if (catalogSort === "bpm") return (b.bpm ?? 0) - (a.bpm ?? 0);
              return 0;
            })
            .slice(0, 8)
            .map((track) => (
              <div
                className="surface-card group flex flex-col gap-2.5 p-3 transition-colors hover:border-border"
                key={track.id}
              >
                <button
                  className="relative aspect-square w-full cursor-pointer overflow-hidden rounded-xl"
                  onClick={() => playTrack(track, data.recentAdditions)}
                  type="button"
                >
                  <MusicArtwork
                    alt={track.title}
                    animate={animatedCovers}
                    className="size-full rounded-xl"
                    gifSrc={track.coverGifSrc}
                    iconClassName="size-8"
                    showGifBadge
                    src={track.coverSrc}
                  />
                  <span className="absolute right-2 bottom-2 flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground opacity-90 shadow-md transition-transform group-hover:scale-105">
                    <PlayIcon className="size-4 translate-x-0.5" />
                  </span>
                </button>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {track.title}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {track.artist} · {track.genre}
                    {track.bpm ? ` · ${track.bpm} BPM` : ""}
                  </p>
                </div>
              </div>
            ))}
        </div>
      </section>

      {/* Widget 2 : Mix automatiques mAI */}
      {data.mixes.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CompassIcon className="size-4 text-muted-foreground" />
              <h2 className="text-lg font-semibold tracking-tight">
                Mix mAI pour vous
              </h2>
            </div>
            <Link
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
              href="/music/mixes"
            >
              Tous les mix →
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.mixes.slice(0, 6).map((mix) => (
              <div
                className="surface-card flex flex-col justify-between gap-3 p-4"
                key={mix.id}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {mix.title}
                    </span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10.5px] text-muted-foreground">
                      {mix.tracks.length} titres
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {mix.subtitle}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    className="flex-1"
                    onClick={() => playQueue(mix.tracks, 0)}
                    size="sm"
                    type="button"
                  >
                    <PlayIcon className="mr-1.5 size-3.5" />
                    Écouter le mix
                  </Button>
                  <Button
                    disabled={creatingFromMix === mix.id}
                    onClick={() => void handleSaveMixAsPlaylist(mix)}
                    size="sm"
                    title="Enregistrer ce mix en playlist"
                    type="button"
                    variant="outline"
                  >
                    {creatingFromMix === mix.id ? (
                      <Loader2Icon className="size-3.5 animate-spin" />
                    ) : (
                      <PlusIcon className="size-3.5" />
                    )}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Widget 3 : Playlists (Officielles + Personnelles) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ListMusicIcon className="size-4 text-muted-foreground" />
            <h2 className="text-lg font-semibold tracking-tight">Playlists</h2>
          </div>
          <Link
            className="text-xs font-medium text-muted-foreground hover:text-foreground"
            href="/music/library"
          >
            Gérer ma bibliothèque →
          </Link>
        </div>

        {data.officialPlaylists.length === 0 &&
        data.userPlaylists.length === 0 ? (
          <div className="surface-muted flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
            <span>
              Créez votre première playlist manuellement ou demandez à mAI de la
              composer selon votre ambiance.
            </span>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() =>
                  openMusicAiPanel({
                    prompt:
                      "Crée-moi ma première playlist à partir du catalogue",
                  })
                }
                size="sm"
                type="button"
              >
                <SparklesIcon className="mr-1.5 size-3.5" />
                Créer avec mAI
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/music/library">Créer manuellement</Link>
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[...data.officialPlaylists, ...data.userPlaylists]
              .slice(0, 8)
              .map((pl) => (
                <Link
                  className="surface-card flex flex-col gap-2.5 p-3 transition-colors hover:border-border"
                  href={`/music/playlists/${pl.id}`}
                  key={pl.id}
                >
                  <MusicArtwork
                    alt={pl.title}
                    className="aspect-square w-full rounded-xl"
                    iconClassName="size-8"
                    src={pl.coverSrc}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {pl.title}
                      </p>
                      {pl.isOfficial ? (
                        <span className="shrink-0 rounded-full bg-info/15 px-1.5 py-0.5 text-[10px] font-medium text-info">
                          mAI
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {pl.trackCount} titre{pl.trackCount > 1 ? "s" : ""} ·{" "}
                      {formatMusicDuration(pl.totalDurationSeconds)}
                    </p>
                  </div>
                </Link>
              ))}
          </div>
        )}
      </section>

      {/* Widget 4 : Écoutés récemment & Tendances */}
      <div className="grid gap-6 lg:grid-cols-2">
        {data.recentlyPlayed.length > 0 ? (
          <section className="surface-card space-y-3 p-4">
            <h2 className="text-base font-semibold tracking-tight">
              Écoutés récemment
            </h2>
            <div className="space-y-1">
              {data.recentlyPlayed.slice(0, 6).map((track, idx) => (
                <MusicTrackRow
                  index={idx}
                  key={track.id}
                  onStartRadio={handleStartSimilarRadio}
                  playlistOptions={allUserOwnedPlaylists}
                  queueContext={data.recentlyPlayed}
                  track={track}
                />
              ))}
            </div>
          </section>
        ) : null}

        <section className="surface-card space-y-3 p-4">
          <div className="flex items-center gap-2">
            <TrendingUpIcon className="size-4 text-muted-foreground" />
            <h2 className="text-base font-semibold tracking-tight">
              Les plus écoutés
            </h2>
          </div>
          <div className="space-y-1">
            {data.topTracks.slice(0, 6).map((track, idx) => (
              <MusicTrackRow
                index={idx}
                key={track.id}
                onStartRadio={handleStartSimilarRadio}
                playlistOptions={allUserOwnedPlaylists}
                queueContext={data.topTracks}
                track={track}
              />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
