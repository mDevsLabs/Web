"use client";

import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  CompassIcon,
  EyeIcon,
  EyeOffIcon,
  GripVerticalIcon,
  ListMusicIcon,
  Loader2Icon,
  PinIcon,
  PlayIcon,
  PlusIcon,
  RepeatIcon,
  RotateCcwIcon,
  ShuffleIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  TrendingUpIcon,
} from "@mdevs/icons";
import { motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { MusicArtwork } from "@/components/music/music-artwork";
import { MusicBrandLogo } from "@/components/music/music-brand-logo";
import { useMusicPlayer } from "@/components/music/music-player-provider";
import { MusicTrackCard } from "@/components/music/music-track-card";
import { MusicTrackRow } from "@/components/music/music-track-row";
import { Button } from "@/components/ui/button";
import { extractCoverAccentRgb, type RgbTuple } from "@/lib/music/cover-color";
import {
  DEFAULT_MUSIC_COVER_SRC,
  DEFAULT_MUSIC_HOME_LAYOUT,
  formatMusicDuration,
  labelForMood,
  MAI_MUSIC_AI_PANEL_EVENT,
  type MaiMusicAiPanelEventDetail,
  MUSIC_HOME_SECTION_LABELS,
  type MusicHomeCatalogSort,
  type MusicHomeLayoutConfig,
  type MusicHomePayload,
  type MusicHomeSectionId,
  type MusicMixDTO,
  type MusicTrackDTO,
  normalizeMusicHomeLayout,
} from "@/lib/music/types";
import { cn, fetcher } from "@/lib/utils";

export function MusicHomeClient({
  initialData,
}: {
  initialData?: MusicHomePayload;
} = {}) {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();
  const {
    animatedCovers,
    currentTrack,
    playQueue,
    playTrack,
    registerFavoriteStates,
  } = useMusicPlayer();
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
  const [editingLayout, setEditingLayout] = useState(false);
  const [savingLayout, setSavingLayout] = useState(false);
  const [showAllCatalog, setShowAllCatalog] = useState(false);
  const [heroAccentRgb, setHeroAccentRgb] = useState<RgbTuple | null>(null);
  const [layout, setLayout] = useState<MusicHomeLayoutConfig>(() =>
    normalizeMusicHomeLayout(initialData?.homeLayout)
  );
  const [dragSectionId, setDragSectionId] = useState<MusicHomeSectionId | null>(
    null
  );
  const [dragOverSectionId, setDragOverSectionId] =
    useState<MusicHomeSectionId | null>(null);

  const layoutSyncedFromServer = useMemo(
    () => (data?.homeLayout ? normalizeMusicHomeLayout(data.homeLayout) : null),
    [data?.homeLayout]
  );

  useEffect(() => {
    if (layoutSyncedFromServer && !editingLayout) {
      setLayout(layoutSyncedFromServer);
    }
  }, [editingLayout, layoutSyncedFromServer]);

  const catalogSort = layout.defaultCatalogSort;

  function openMusicAiPanel(detail?: MaiMusicAiPanelEventDetail) {
    window.dispatchEvent(
      new CustomEvent<MaiMusicAiPanelEventDetail>(MAI_MUSIC_AI_PANEL_EVENT, {
        detail: { open: true, ...detail },
      })
    );
  }

  async function persistHomeLayout(
    nextLayout: MusicHomeLayoutConfig,
    toastMessage?: string
  ) {
    setLayout(nextLayout);
    setSavingLayout(true);
    try {
      const res = await fetch("/api/music/preferences", {
        body: JSON.stringify({ homeLayout: nextLayout }),
        headers: { "Content-Type": "application/json" },
        method: "PUT",
      });
      if (!res.ok) {
        toast.error("Impossible d'enregistrer votre organisation d'accueil.");
        return;
      }
      void mutate(
        (current) =>
          current ? { ...current, homeLayout: nextLayout } : current,
        false
      );
      if (toastMessage) {
        toast.success(toastMessage);
      }
    } catch {
      toast.error("Impossible d'enregistrer votre organisation d'accueil.");
    } finally {
      setSavingLayout(false);
    }
  }

  function handleMoveSection(id: MusicHomeSectionId, delta: -1 | 1) {
    const idx = layout.sections.findIndex((s) => s.id === id);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= layout.sections.length) return;
    const nextSections = [...layout.sections];
    const [moved] = nextSections.splice(idx, 1);
    nextSections.splice(targetIdx, 0, moved);
    void persistHomeLayout({ ...layout, sections: nextSections });
  }

  function handleReorderSection(
    fromId: MusicHomeSectionId,
    toId: MusicHomeSectionId
  ) {
    if (fromId === toId) return;
    const fromIdx = layout.sections.findIndex((s) => s.id === fromId);
    const toIdx = layout.sections.findIndex((s) => s.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const nextSections = [...layout.sections];
    const [moved] = nextSections.splice(fromIdx, 1);
    nextSections.splice(toIdx, 0, moved);
    void persistHomeLayout({ ...layout, sections: nextSections });
  }

  function handleToggleSectionVisibility(id: MusicHomeSectionId) {
    const nextSections = layout.sections.map((section) =>
      section.id === id ? { ...section, visible: !section.visible } : section
    );
    void persistHomeLayout({ ...layout, sections: nextSections });
  }

  function handleCatalogSortChange(nextSort: MusicHomeCatalogSort) {
    const nextLayout: MusicHomeLayoutConfig = {
      ...layout,
      defaultCatalogSort: nextSort,
    };
    void persistHomeLayout(nextLayout);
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

  const heroTrack = data?.featured[0] ?? data?.recentAdditions[0] ?? null;
  const ambientCoverSrc =
    currentTrack?.coverSrc || heroTrack?.coverSrc || DEFAULT_MUSIC_COVER_SRC;

  useEffect(() => {
    let cancelled = false;
    void extractCoverAccentRgb(ambientCoverSrc).then((rgb) => {
      if (!cancelled) {
        setHeroAccentRgb(rgb);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [ambientCoverSrc]);

  const heroAmbientStyle = useMemo(() => {
    if (!heroAccentRgb) return;
    const [r, g, b] = heroAccentRgb;
    return {
      backgroundImage: `radial-gradient(circle at 14% 22%, rgba(${r}, ${g}, ${b}, 0.2), transparent 52%), radial-gradient(circle at 86% 80%, rgba(${r}, ${g}, ${b}, 0.1), transparent 55%)`,
    };
  }, [heroAccentRgb]);

  async function handleSurprisePlay() {
    if (!data) return;
    try {
      const res = await fetch("/api/music/tracks?limit=50&sort=recent");
      const payload = (await res.json().catch(() => ({}))) as {
        tracks?: MusicTrackDTO[];
      };
      const pool =
        payload.tracks && payload.tracks.length > 0
          ? payload.tracks
          : data.recentAdditions;
      if (pool.length === 0) return;
      const shuffled = [...pool].sort(() => Math.random() - 0.5);
      playQueue(shuffled, 0);
      toast.success(`Lecture surprise lancée (${shuffled.length} titres).`);
    } catch {
      const fallback = [...data.recentAdditions].sort(
        () => Math.random() - 0.5
      );
      if (fallback.length > 0) {
        playQueue(fallback, 0);
      }
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-44 animate-pulse rounded-2xl bg-muted/50" />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
          {[1, 2, 3, 4, 5, 6].map((n) => (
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
  const allVisiblePlaylists = [
    ...data.officialPlaylists,
    ...data.userPlaylists,
  ];
  const pinnedIdSet = new Set(data.pinnedPlaylistIds ?? []);
  const pinnedPlaylists = (data.pinnedPlaylistIds ?? [])
    .map((id) => allVisiblePlaylists.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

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

  const renderSectionContent = (sectionId: MusicHomeSectionId): ReactNode => {
    switch (sectionId) {
      case "hero":
        if (!heroTrack) return null;
        return (
          <motion.section
            animate={prefersReducedMotion ? undefined : { opacity: 1, y: 0 }}
            className="surface-card relative overflow-hidden transition-shadow duration-300 hover:shadow-md"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
            style={heroAmbientStyle}
            transition={{ duration: 0.28, ease: "easeOut" }}
          >
            <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
              <MusicArtwork
                alt={heroTrack.title}
                animate={animatedCovers}
                className="size-32 shrink-0 rounded-2xl shadow-lg sm:size-44"
                gifSrc={heroTrack.coverGifSrc}
                iconClassName="size-10"
                priority
                showGifBadge
                src={heroTrack.coverSrc}
              />
              <div className="min-w-0 flex-1 space-y-2.5">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-background/70 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground backdrop-blur-xs">
                  <SparklesIcon className="size-3" />À la une · Créations mAI
                </div>
                <h1 className="truncate text-2xl font-bold tracking-tight sm:text-3xl">
                  {heroTrack.title}
                </h1>
                <p className="text-sm text-muted-foreground">
                  {heroTrack.genre} · {labelForMood(heroTrack.mood)}
                  {heroTrack.bpm ? ` · ${heroTrack.bpm} BPM` : ""} ·{" "}
                  {formatMusicDuration(heroTrack.durationSeconds)}
                </p>
                {heroTrack.description ? (
                  <p className="line-clamp-2 max-w-3xl text-xs text-muted-foreground">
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
                    onClick={() => void handleSurprisePlay()}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <ShuffleIcon className="mr-1.5 size-3.5" />
                    Lecture surprise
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
          </motion.section>
        );

      case "moods_genres":
        if (data.moods.length === 0 && data.genres.length === 0) return null;
        return (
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
        );

      case "pinned_playlists":
        if (pinnedPlaylists.length === 0) {
          if (!editingLayout) return null;
          return (
            <section className="surface-muted text-xs text-muted-foreground">
              Aucune playlist épinglée pour le moment. Épinglez vos playlists
              préférées depuis leur page ou la bibliothèque pour les afficher
              ici.
            </section>
          );
        }
        return (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <PinIcon className="size-4 text-warning" />
                <h2 className="text-lg font-semibold tracking-tight">
                  Playlists épinglées
                </h2>
              </div>
              <Link
                className="text-xs font-medium text-muted-foreground hover:text-foreground"
                href="/music/library"
              >
                Gérer →
              </Link>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {pinnedPlaylists.slice(0, 10).map((pl) => (
                <Link
                  className="surface-card flex items-center gap-3 p-3 transition-all duration-200 hover:-translate-y-0.5 hover:border-border hover:shadow-xs"
                  href={`/music/playlists/${pl.id}`}
                  key={pl.id}
                >
                  <MusicArtwork
                    alt={pl.title}
                    className="size-12 shrink-0 rounded-lg"
                    iconClassName="size-5"
                    mosaicCovers={pl.previewCovers}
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
        );

      case "catalog": {
        const sortedCatalog = [...data.recentAdditions].sort((a, b) => {
          if (catalogSort === "popular") return b.playCount - a.playCount;
          if (catalogSort === "duration")
            return b.durationSeconds - a.durationSeconds;
          if (catalogSort === "bpm") return (b.bpm ?? 0) - (a.bpm ?? 0);
          return 0;
        });
        const visibleCatalog = showAllCatalog
          ? sortedCatalog
          : sortedCatalog.slice(0, 12);
        return (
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
                      onClick={() => handleCatalogSortChange(opt.id)}
                      type="button"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-3">
                {sortedCatalog.length > 12 ? (
                  <button
                    className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground"
                    onClick={() => setShowAllCatalog((prev) => !prev)}
                    type="button"
                  >
                    {showAllCatalog
                      ? "Réduire"
                      : `Afficher plus (${sortedCatalog.length})`}
                  </button>
                ) : null}
                <Link
                  className="text-xs font-medium text-muted-foreground hover:text-foreground"
                  href="/music/search?sort=recent"
                >
                  Tout voir ({data.totalTracks}) →
                </Link>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
              {visibleCatalog.map((track, idx) => (
                <MusicTrackCard
                  index={idx}
                  key={track.id}
                  onStartRadio={handleStartSimilarRadio}
                  playlistOptions={allUserOwnedPlaylists}
                  queueContext={sortedCatalog}
                  track={track}
                />
              ))}
            </div>
          </section>
        );
      }

      case "mixes":
        if (data.mixes.length === 0) return null;
        return (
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
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {data.mixes.slice(0, 8).map((mix) => (
                <div
                  className="surface-card flex flex-col justify-between gap-3 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-border hover:shadow-xs"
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
        );

      case "playlists":
        return (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ListMusicIcon className="size-4 text-muted-foreground" />
                <h2 className="text-lg font-semibold tracking-tight">
                  Playlists
                </h2>
              </div>
              <Link
                className="text-xs font-medium text-muted-foreground hover:text-foreground"
                href="/music/library"
              >
                Gérer ma bibliothèque →
              </Link>
            </div>

            {allVisiblePlaylists.length === 0 ? (
              <div className="surface-muted flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
                <span>
                  Créez votre première playlist manuellement ou demandez à mAI
                  de la composer selon votre ambiance.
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
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                {allVisiblePlaylists
                  .sort(
                    (a, b) =>
                      Number(pinnedIdSet.has(b.id)) -
                      Number(pinnedIdSet.has(a.id))
                  )
                  .slice(0, 12)
                  .map((pl) => (
                    <Link
                      className="surface-card flex flex-col gap-2.5 p-3 transition-all duration-200 hover:-translate-y-0.5 hover:border-border hover:shadow-xs"
                      href={`/music/playlists/${pl.id}`}
                      key={pl.id}
                    >
                      <MusicArtwork
                        alt={pl.title}
                        className="aspect-square w-full rounded-xl"
                        iconClassName="size-8"
                        mosaicCovers={pl.previewCovers}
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
        );

      case "recently_played":
        if (data.recentlyPlayed.length === 0) {
          if (!editingLayout) return null;
          return (
            <section className="surface-muted text-xs text-muted-foreground">
              Aucune écoute récente enregistrée pour le moment.
            </section>
          );
        }
        return (
          <section className="surface-card space-y-3 p-4">
            <h2 className="text-base font-semibold tracking-tight">
              Écoutés récemment
            </h2>
            <div className="grid grid-cols-1 gap-1 xl:grid-cols-2 xl:gap-x-4">
              {data.recentlyPlayed.slice(0, 8).map((track, idx) => (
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
        );

      case "top_tracks":
        return (
          <section className="surface-card space-y-3 p-4">
            <div className="flex items-center gap-2">
              <TrendingUpIcon className="size-4 text-muted-foreground" />
              <h2 className="text-base font-semibold tracking-tight">
                Les plus écoutés
              </h2>
            </div>
            <div className="grid grid-cols-1 gap-1 xl:grid-cols-2 xl:gap-x-4">
              {data.topTracks.slice(0, 10).map((track, idx) => (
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
        );
    }
  };

  const hiddenSections = layout.sections.filter((s) => !s.visible);
  const visibleSections = layout.sections.filter((s) => s.visible);

  return (
    <div className="space-y-6">
      {/* Barre discrète de personnalisation de l'accueil */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-muted-foreground">
          {editingLayout
            ? "Réorganisez librement vos sections par glisser-déposer ou via les flèches, puis masquez celles que vous ne souhaitez pas voir."
            : `${data.totalTracks} titres mAI Music disponibles`}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {editingLayout ? (
            <>
              <Button
                disabled={savingLayout}
                onClick={() =>
                  void persistHomeLayout(
                    DEFAULT_MUSIC_HOME_LAYOUT,
                    "Disposition par défaut restaurée."
                  )
                }
                size="sm"
                type="button"
                variant="outline"
              >
                <RotateCcwIcon className="mr-1.5 size-3.5" />
                Réinitialiser
              </Button>
              <Button
                disabled={savingLayout}
                onClick={() => setEditingLayout(false)}
                size="sm"
                type="button"
              >
                {savingLayout ? (
                  <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                ) : (
                  <CheckIcon className="mr-1.5 size-3.5" />
                )}
                Terminer
              </Button>
            </>
          ) : (
            <Button
              onClick={() => setEditingLayout(true)}
              size="sm"
              type="button"
              variant="outline"
            >
              <SlidersHorizontalIcon className="mr-1.5 size-3.5" />
              Organiser l&apos;accueil
            </Button>
          )}
        </div>
      </div>

      {/* Panneau de réactivation des sections masquées (en mode édition) */}
      {editingLayout && hiddenSections.length > 0 ? (
        <div className="surface-card space-y-2 border-info/30 p-3.5 text-xs">
          <p className="font-semibold text-foreground">
            Sections masquées ({hiddenSections.length})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {hiddenSections.map((section) => (
              <button
                className="chip text-xs"
                key={`hidden-${section.id}`}
                onClick={() => handleToggleSectionVisibility(section.id)}
                type="button"
              >
                <EyeIcon className="mr-1 size-3" />
                Afficher « {MUSIC_HOME_SECTION_LABELS[section.id].label} »
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Rendu ordonné des sections personnalisées */}
      {visibleSections.length === 0 ? (
        <div className="surface-card space-y-3 py-8 text-center text-sm text-muted-foreground">
          <p>Toutes les sections de l&apos;accueil sont masquées.</p>
          <Button
            onClick={() =>
              void persistHomeLayout(
                DEFAULT_MUSIC_HOME_LAYOUT,
                "Disposition par défaut restaurée."
              )
            }
            size="sm"
            type="button"
          >
            Restaurer l&apos;accueil par défaut
          </Button>
        </div>
      ) : (
        <div className="space-y-8">
          {visibleSections.map((section) => {
            const content = renderSectionContent(section.id);
            if (!content) return null;
            const globalIndex = layout.sections.findIndex(
              (s) => s.id === section.id
            );
            const meta = MUSIC_HOME_SECTION_LABELS[section.id];

            if (!editingLayout) {
              return <div key={section.id}>{content}</div>;
            }

            return (
              <div
                className={cn(
                  "space-y-2 rounded-2xl border border-dashed border-border/80 bg-muted/15 p-3 transition-all",
                  dragOverSectionId === section.id &&
                    "border-info bg-info/5 ring-2 ring-info/30"
                )}
                draggable
                key={section.id}
                onDragEnd={() => {
                  setDragSectionId(null);
                  setDragOverSectionId(null);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverSectionId !== section.id) {
                    setDragOverSectionId(section.id);
                  }
                }}
                onDragStart={() => setDragSectionId(section.id)}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragSectionId) {
                    handleReorderSection(dragSectionId, section.id);
                  }
                  setDragSectionId(null);
                  setDragOverSectionId(null);
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 pb-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <GripVerticalIcon className="size-4 shrink-0 cursor-grab text-muted-foreground active:cursor-grabbing" />
                    <span className="font-semibold text-foreground">
                      {meta.label}
                    </span>
                    <span className="hidden truncate text-[11px] text-muted-foreground sm:inline">
                      — {meta.description}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      aria-label={`Monter ${meta.label}`}
                      disabled={savingLayout || globalIndex <= 0}
                      onClick={() => handleMoveSection(section.id, -1)}
                      size="icon-sm"
                      title="Monter"
                      type="button"
                      variant="outline"
                    >
                      <ArrowUpIcon className="size-3.5" />
                    </Button>
                    <Button
                      aria-label={`Descendre ${meta.label}`}
                      disabled={
                        savingLayout ||
                        globalIndex >= layout.sections.length - 1
                      }
                      onClick={() => handleMoveSection(section.id, 1)}
                      size="icon-sm"
                      title="Descendre"
                      type="button"
                      variant="outline"
                    >
                      <ArrowDownIcon className="size-3.5" />
                    </Button>
                    <Button
                      aria-label={`Masquer ${meta.label}`}
                      disabled={savingLayout}
                      onClick={() => handleToggleSectionVisibility(section.id)}
                      size="sm"
                      title="Masquer cette section"
                      type="button"
                      variant="outline"
                    >
                      <EyeOffIcon className="mr-1 size-3.5" />
                      Masquer
                    </Button>
                  </div>
                </div>
                <div className="pointer-events-none opacity-85">{content}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
