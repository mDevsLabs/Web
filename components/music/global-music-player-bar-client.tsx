"use client";

import {
  AudioLinesIcon,
  ClockIcon,
  HeartIcon,
  ListMusicIcon,
  Loader2Icon,
  Maximize2Icon,
  PauseIcon,
  PlayIcon,
  Repeat1Icon,
  RepeatIcon,
  ShuffleIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  Volume2Icon,
  VolumeXIcon,
  XIcon,
} from "@mdevs/icons";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { MusicArtwork } from "@/components/music/music-artwork";
import { useMusicPlayer } from "@/components/music/music-player-provider";
import { MusicPlayingBars } from "@/components/music/music-visualizer";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Slider } from "@/components/ui/slider";
import { useDraggableFloatingWidget } from "@/hooks/use-draggable-floating-widget";
import { extractCoverAccentRgb, type RgbTuple } from "@/lib/music/cover-color";
import {
  DEFAULT_MUSIC_COVER_SRC,
  formatMusicDuration,
  labelForMood,
  MUSIC_PLAYBACK_RATES,
} from "@/lib/music/types";
import { cn } from "@/lib/utils";
import { FloatingMusicWidget } from "./player-bar/floating-widget";
import {
  MusicNowPlayingConsole,
  type NowPlayingTabId,
} from "./player-bar/now-playing-console";
import { MusicQueuePopover } from "./player-bar/queue-popover";

const MusicFullscreenOverlay = dynamic(
  () =>
    import("@/components/music/music-fullscreen-overlay").then(
      (mod) => mod.MusicFullscreenOverlay
    ),
  { ssr: false }
);

const WIDGET_POSITION_STORAGE_KEY = "mai.music-widget-pos.v1";

/**
 * Lecteur audio global persistant : barre complète dockée sur `/music*` et
 * widget flottant déplaçable partout ailleurs dans la suite mAI.
 */
export function GlobalMusicPlayerBarClient() {
  const pathname = usePathname();
  const {
    abLoop,
    animatedCovers,
    applyEqPreset,
    audioEffects,
    cancelSleepTimer,
    clearAbLoop,
    clearQueue,
    closePlayer,
    currentTime,
    currentTrack,
    cycleRepeatMode,
    duration,
    favoriteIds,
    fullscreenOpen,
    isBuffering,
    isCrossfading,
    isMinimized,
    isMuted,
    isPlaying,
    isShuffle,
    nextTrack,
    nowPlayingOpen,
    playbackRate,
    playQueue,
    previousTrack,
    queue,
    queueIndex,
    queueOpen,
    readFrequencyData,
    readWaveformData,
    removeFromQueue,
    repeatMode,
    resetAudioEffects,
    seek,
    setAnimatedCovers,
    setCrossfadeSeconds,
    setEqBand,
    setFullscreenOpen,
    setIsMinimized,
    setLoopPointA,
    setLoopPointB,
    setNormalizeVolume,
    setNowPlayingOpen,
    setPlaybackRate,
    setQueueOpen,
    setSleepEndOfTrack,
    setSleepTimerMinutes,
    setSoftFade,
    setSpatialMode,
    setVisualizerMode,
    setVolume,
    sleepTimerMode,
    sleepTimerRemainingSec,
    toggleFavorite,
    toggleMute,
    togglePlay,
    toggleShuffle,
    volume,
  } = useMusicPlayer();

  const [nowPlayingTab, setNowPlayingTab] = useState<NowPlayingTabId>("visual");
  const [vinylMode, setVinylMode] = useState(false);
  const [accentRgb, setAccentRgb] = useState<RgbTuple | null>(null);

  const {
    containerRef: floatingWidgetRef,
    dragHandleProps,
    floatingStyle,
    hasCustomPosition,
    isDragging,
    resetPosition,
  } = useDraggableFloatingWidget({
    fallbackHeight: isMinimized ? 48 : 168,
    fallbackWidth: isMinimized ? 230 : 330,
    storageKey: WIDGET_POSITION_STORAGE_KEY,
  });

  const coverUrlForAccent = currentTrack?.coverSrc || DEFAULT_MUSIC_COVER_SRC;

  useEffect(() => {
    if (!currentTrack) {
      setAccentRgb(null);
      return;
    }
    let cancelled = false;
    void extractCoverAccentRgb(coverUrlForAccent).then((rgb) => {
      if (!cancelled) {
        setAccentRgb(rgb);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [coverUrlForAccent, currentTrack]);

  const ambientGlowStyle = useMemo(() => {
    if (!accentRgb) return;
    const [r, g, b] = accentRgb;
    return {
      backgroundImage: `radial-gradient(circle at 18% 18%, rgba(${r}, ${g}, ${b}, 0.16), transparent 62%)`,
    };
  }, [accentRgb]);

  if (!currentTrack) {
    return null;
  }

  const isMusicRoute = Boolean(pathname?.startsWith("/music"));
  const isFavorite = favoriteIds.has(currentTrack.id);
  const progressPct =
    duration > 0
      ? Math.min(100, Math.max(0, (currentTime / duration) * 100))
      : 0;

  const hasActiveMixEffects =
    audioEffects.crossfadeSeconds > 0 ||
    audioEffects.eqPreset !== "flat" ||
    audioEffects.normalizeVolume ||
    audioEffects.spatialMode ||
    (abLoop.start !== null && abLoop.end !== null);

  const repeatLabel =
    repeatMode === "one"
      ? "Boucle sur la piste active"
      : repeatMode === "all"
        ? "Boucle sur la file active"
        : "Boucle désactivée";

  function openMixConsole() {
    setNowPlayingTab("mix");
    setNowPlayingOpen(true);
  }

  const fullscreenOverlay = fullscreenOpen ? (
    <MusicFullscreenOverlay
      accentRgb={accentRgb}
      onClose={() => setFullscreenOpen(false)}
    />
  ) : null;

  const queuePopover = queueOpen ? (
    <MusicQueuePopover
      isPlaying={isPlaying}
      onClear={clearQueue}
      onClose={() => setQueueOpen(false)}
      onPlayIndex={(idx) => playQueue(queue, idx)}
      onRemove={removeFromQueue}
      queue={queue}
      queueIndex={queueIndex}
    />
  ) : null;

  if (!isMusicRoute) {
    return (
      <>
        {fullscreenOverlay}
        <FloatingMusicWidget
          animatedCovers={animatedCovers}
          closePlayer={closePlayer}
          currentTime={currentTime}
          currentTrack={currentTrack}
          cycleRepeatMode={cycleRepeatMode}
          dragHandleProps={dragHandleProps}
          duration={duration}
          floatingStyle={floatingStyle ?? {}}
          floatingWidgetRef={floatingWidgetRef}
          hasCustomPosition={hasCustomPosition}
          isBuffering={isBuffering}
          isDragging={isDragging}
          isFavorite={isFavorite}
          isMinimized={isMinimized}
          isPlaying={isPlaying}
          isShuffle={isShuffle}
          nextTrack={nextTrack}
          onOpenFullscreen={() => setFullscreenOpen(true)}
          onSetMinimized={setIsMinimized}
          onToggleFavorite={() => void toggleFavorite(currentTrack.id)}
          onToggleQueue={() => setQueueOpen(!queueOpen)}
          previousTrack={previousTrack}
          progressPct={progressPct}
          queueOpen={queueOpen}
          queuePopover={queuePopover}
          repeatLabel={repeatLabel}
          repeatMode={repeatMode}
          resetPosition={resetPosition}
          seek={seek}
          togglePlay={togglePlay}
          toggleShuffle={toggleShuffle}
        />
      </>
    );
  }

  return (
    <>
      {fullscreenOverlay}
      <div
        aria-label="Lecteur principal mAI Music"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border/60 bg-card/95 px-3 py-2.5 pb-[calc(env(safe-area-inset-bottom)+0.625rem)] shadow-lg backdrop-blur-md md:px-6"
      >
        {nowPlayingOpen ? (
          <MusicNowPlayingConsole
            abLoop={abLoop}
            accentRgb={accentRgb}
            ambientGlowStyle={ambientGlowStyle}
            animatedCovers={animatedCovers}
            applyEqPreset={applyEqPreset}
            audioEffects={audioEffects}
            currentTrack={currentTrack}
            hasActiveMixEffects={hasActiveMixEffects}
            isCrossfading={isCrossfading}
            isPlaying={isPlaying}
            nowPlayingTab={nowPlayingTab}
            onClearAbLoop={clearAbLoop}
            onClose={() => setNowPlayingOpen(false)}
            onOpenFullscreen={() => {
              setNowPlayingOpen(false);
              setFullscreenOpen(true);
            }}
            onResetAudioEffects={resetAudioEffects}
            onSetCrossfadeSeconds={setCrossfadeSeconds}
            onSetEqBand={setEqBand}
            onSetLoopPointA={setLoopPointA}
            onSetLoopPointB={setLoopPointB}
            onSetNormalizeVolume={setNormalizeVolume}
            onSetSoftFade={setSoftFade}
            onSetSpatialMode={setSpatialMode}
            onSetTab={setNowPlayingTab}
            onSetVisualizerMode={setVisualizerMode}
            onToggleVinylMode={() => setVinylMode((v) => !v)}
            readFrequencyData={readFrequencyData}
            readWaveformData={readWaveformData}
            vinylMode={vinylMode}
          />
        ) : null}

        {queueOpen ? (
          <div className="mx-auto mb-2 max-w-md md:mr-0">{queuePopover}</div>
        ) : null}

        <div className="grid w-full grid-cols-1 items-center gap-3 md:grid-cols-[1fr_1.5fr_1fr]">
          <div className="flex min-w-0 items-center gap-3">
            <button
              aria-label="Afficher la pochette, le visualiseur et les effets"
              className="shrink-0 cursor-pointer rounded-lg transition-transform hover:scale-105"
              onClick={() => {
                setNowPlayingTab("visual");
                setNowPlayingOpen(!nowPlayingOpen);
              }}
              title="Vue détaillée (pochette, visualiseur & mix)"
              type="button"
            >
              <MusicArtwork
                alt={currentTrack.title}
                animate={animatedCovers}
                className="size-11 rounded-lg"
                gifSrc={currentTrack.coverGifSrc}
                src={currentTrack.coverSrc}
              />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-sm font-semibold text-foreground">
                  {currentTrack.title}
                </p>
                {isPlaying ? (
                  <MusicPlayingBars className="shrink-0" isPlaying />
                ) : null}
              </div>
              <p className="truncate text-xs text-muted-foreground">
                {currentTrack.genre} · {labelForMood(currentTrack.mood)}
                {isCrossfading ? " · Fondu…" : ""}
              </p>
            </div>
            <Button
              aria-label={
                isFavorite ? "Retirer des favoris" : "Ajouter aux favoris"
              }
              className={cn(isFavorite && "text-destructive")}
              onClick={() => void toggleFavorite(currentTrack.id)}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <HeartIcon
                className={cn("size-4", isFavorite && "fill-current")}
              />
            </Button>
            <div className="flex items-center gap-0.5 md:hidden">
              <Button
                aria-label="Mix & Effets"
                className={cn(
                  "min-h-10 min-w-10 touch-manipulation",
                  (hasActiveMixEffects ||
                    (nowPlayingOpen && nowPlayingTab === "mix")) &&
                    "text-info"
                )}
                onClick={() => {
                  if (nowPlayingOpen && nowPlayingTab === "mix") {
                    setNowPlayingOpen(false);
                  } else {
                    openMixConsole();
                  }
                }}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <AudioLinesIcon className="size-4" />
              </Button>
              <Button
                aria-label="Afficher la file d'attente"
                className={cn(
                  "min-h-10 min-w-10 touch-manipulation",
                  queueOpen && "text-info"
                )}
                onClick={() => setQueueOpen(!queueOpen)}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <ListMusicIcon className="size-4" />
              </Button>
              <Button
                aria-label="Afficher en grand écran"
                className={cn(
                  "min-h-10 min-w-10 touch-manipulation",
                  fullscreenOpen && "text-info"
                )}
                onClick={() => setFullscreenOpen(true)}
                size="icon-sm"
                title="Grand écran"
                type="button"
                variant="ghost"
              >
                <Maximize2Icon className="size-4" />
              </Button>
            </div>
          </div>

          <div className="flex flex-col items-center gap-1.5">
            <div className="flex items-center gap-2">
              <Button
                aria-label="Lecture aléatoire"
                className={cn(isShuffle && "text-info")}
                onClick={toggleShuffle}
                size="icon-sm"
                title="Aléatoire"
                type="button"
                variant="ghost"
              >
                <ShuffleIcon className="size-4" />
              </Button>
              <Button
                aria-label="Piste précédente"
                onClick={previousTrack}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <SkipBackIcon className="size-4" />
              </Button>
              <button
                aria-label={isPlaying ? "Pause" : "Lecture"}
                className="flex size-9 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform hover:scale-105"
                onClick={togglePlay}
                type="button"
              >
                {isBuffering ? (
                  <Loader2Icon className="size-4 animate-spin" />
                ) : isPlaying ? (
                  <PauseIcon className="size-4" />
                ) : (
                  <PlayIcon className="size-4 translate-x-0.5" />
                )}
              </button>
              <Button
                aria-label="Piste suivante"
                onClick={nextTrack}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <SkipForwardIcon className="size-4" />
              </Button>
              <Button
                aria-label={repeatLabel}
                className={cn(repeatMode !== "off" && "text-info")}
                onClick={cycleRepeatMode}
                size="icon-sm"
                title={repeatLabel}
                type="button"
                variant="ghost"
              >
                {repeatMode === "one" ? (
                  <Repeat1Icon className="size-4" />
                ) : (
                  <RepeatIcon className="size-4" />
                )}
              </Button>
            </div>
            <div className="flex w-full max-w-lg items-center gap-2">
              <span className="w-10 text-right font-mono text-[11px] text-muted-foreground">
                {formatMusicDuration(currentTime)}
              </span>
              <div className="flex-1">
                <Slider
                  aria-label="Progression de la piste"
                  className="w-full"
                  max={duration || 1}
                  min={0}
                  onChange={(e) => seek(Number(e.target.value))}
                  step={0.5}
                  value={Math.min(currentTime, duration || 1)}
                />
              </div>
              <span className="w-10 font-mono text-[11px] text-muted-foreground">
                {formatMusicDuration(duration)}
              </span>
            </div>
          </div>

          <div className="hidden items-center justify-end gap-1.5 md:flex">
            {sleepTimerMode === "off" ? null : (
              <button
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-info/15 px-2 py-0.5 font-mono text-[10.5px] font-medium text-info hover:bg-info/25"
                onClick={cancelSleepTimer}
                title="Cliquer pour annuler la minuterie de veille"
                type="button"
              >
                <ClockIcon className="size-3" />
                {sleepTimerMode === "end_of_track"
                  ? "Fin piste"
                  : formatMusicDuration(sleepTimerRemainingSec)}
              </button>
            )}

            <Button
              aria-label="Mix audio, fondus et égaliseur"
              className={cn(
                (hasActiveMixEffects ||
                  (nowPlayingOpen && nowPlayingTab === "mix")) &&
                  "text-info"
              )}
              onClick={() => {
                if (nowPlayingOpen && nowPlayingTab === "mix") {
                  setNowPlayingOpen(false);
                } else {
                  openMixConsole();
                }
              }}
              size="icon-sm"
              title={
                hasActiveMixEffects
                  ? "Mix & Effets (actifs)"
                  : "Mix & Effets (fondu enchaîné, égaliseur)"
              }
              type="button"
              variant="ghost"
            >
              <AudioLinesIcon className="size-4" />
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  aria-label="Options de lecture (vitesse, veille, GIF)"
                  className={cn(
                    (playbackRate !== 1 || sleepTimerMode !== "off") &&
                      "text-info"
                  )}
                  size="icon-sm"
                  title="Options de lecture"
                  type="button"
                  variant="ghost"
                >
                  <SlidersHorizontalIcon className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Vitesse de lecture ({playbackRate}×)
                </DropdownMenuLabel>
                <div className="grid grid-cols-4 gap-1 px-2 pb-1.5">
                  {MUSIC_PLAYBACK_RATES.map((rate) => (
                    <button
                      className={cn(
                        "cursor-pointer rounded-md py-1 text-center font-mono text-xs transition-colors",
                        playbackRate === rate
                          ? "bg-primary font-semibold text-primary-foreground"
                          : "bg-muted/60 text-foreground hover:bg-muted"
                      )}
                      key={rate}
                      onClick={() => setPlaybackRate(rate)}
                      type="button"
                    >
                      {rate}×
                    </button>
                  ))}
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Minuterie de veille
                </DropdownMenuLabel>
                {[15, 30, 45, 60].map((min) => (
                  <DropdownMenuItem
                    key={min}
                    onSelect={() => setSleepTimerMinutes(min)}
                  >
                    <ClockIcon className="mr-2 size-3.5" />
                    Arrêter dans {min} min
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem onSelect={setSleepEndOfTrack}>
                  <ClockIcon className="mr-2 size-3.5" />
                  Arrêter à la fin de la piste
                </DropdownMenuItem>
                {sleepTimerMode === "off" ? null : (
                  <DropdownMenuItem
                    className="text-destructive"
                    onSelect={cancelSleepTimer}
                  >
                    <XIcon className="mr-2 size-3.5" />
                    Annuler la minuterie
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={openMixConsole}>
                  <AudioLinesIcon className="mr-2 size-3.5" />
                  Ouvrir Mix &amp; Égaliseur
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => setAnimatedCovers(!animatedCovers)}
                >
                  <SparklesIcon className="mr-2 size-3.5" />
                  Pochettes GIF : {animatedCovers ? "Activées" : "Désactivées"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button
              aria-label="Afficher en grand écran"
              className={cn(fullscreenOpen && "text-info")}
              onClick={() => setFullscreenOpen(!fullscreenOpen)}
              size="icon-sm"
              title="Grand écran (F)"
              type="button"
              variant="ghost"
            >
              <Maximize2Icon className="size-4" />
            </Button>
            <Button
              aria-label="Afficher la file d'attente"
              className={cn(queueOpen && "text-info")}
              onClick={() => setQueueOpen(!queueOpen)}
              size="icon-sm"
              title="File d'attente"
              type="button"
              variant="ghost"
            >
              <ListMusicIcon className="size-4" />
            </Button>
            <Button
              aria-label={isMuted ? "Réactiver le son" : "Couper le son"}
              onClick={toggleMute}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              {isMuted || volume === 0 ? (
                <VolumeXIcon className="size-4" />
              ) : (
                <Volume2Icon className="size-4" />
              )}
            </Button>
            <div className="w-24">
              <Slider
                aria-label="Volume"
                className="w-full"
                max={1}
                min={0}
                onChange={(e) => setVolume(Number(e.target.value))}
                step={0.02}
                value={isMuted ? 0 : volume}
              />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
