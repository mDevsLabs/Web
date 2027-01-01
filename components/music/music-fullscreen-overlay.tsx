"use client";

import {
  AudioLinesIcon,
  AudioWaveformIcon,
  ClockIcon,
  HeartIcon,
  ListMusicIcon,
  Loader2Icon,
  Maximize2Icon,
  Minimize2Icon,
  PauseIcon,
  PlayIcon,
  RefreshCwIcon,
  Repeat1Icon,
  RepeatIcon,
  ShuffleIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SparklesIcon,
  Trash2Icon,
  Volume2Icon,
  VolumeXIcon,
  XIcon,
} from "@mdevs/icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MusicArtwork } from "@/components/music/music-artwork";
import { MusicBrandLogo } from "@/components/music/music-brand-logo";
import { useMusicPlayer } from "@/components/music/music-player-provider";
import {
  MusicAudioVisualizer,
  MusicPlayingBars,
} from "@/components/music/music-visualizer";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { RgbTuple } from "@/lib/music/cover-color";
import {
  formatMusicDuration,
  labelForMood,
  MUSIC_CROSSFADE_OPTIONS,
  MUSIC_EQ_PRESETS,
  MUSIC_PLAYBACK_RATES,
  type MusicEqPresetId,
  type MusicVisualizerMode,
} from "@/lib/music/types";
import { cn } from "@/lib/utils";

type FullscreenSideTab = "queue" | "mix";
type FullscreenMobileTab = "player" | "queue" | "mix";

const EQ_PRESET_ENTRIES = Object.entries(MUSIC_EQ_PRESETS) as [
  Exclude<MusicEqPresetId, "custom">,
  (typeof MUSIC_EQ_PRESETS)[Exclude<MusicEqPresetId, "custom">],
][];

const VISUALIZER_OPTIONS: readonly {
  label: string;
  value: MusicVisualizerMode;
}[] = [
  { label: "Barres", value: "bars" },
  { label: "Onde", value: "wave" },
  { label: "Halo", value: "halo" },
  { label: "Off", value: "off" },
];

function formatDb(value: number): string {
  return value > 0 ? `+${value.toFixed(1)} dB` : `${value.toFixed(1)} dB`;
}

/**
 * Vue Grand Écran immersive de mAI Music :
 * - Overlay plein écran responsive (mobile & desktop) avec prise en charge
 *   optionnelle de l'API navigateur `requestFullscreen()` ;
 * - Grande pochette (avec mode vinyle), halo teinté adapté aux thèmes clair et
 *   sombre, visualiseur Web Audio temps réel, contrôles complets, file
 *   d'attente et console Mix & Égaliseur 3 bandes.
 */
export function MusicFullscreenOverlay({
  accentRgb,
  onClose,
}: {
  accentRgb: RgbTuple | null;
  onClose: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const {
    abLoop,
    animatedCovers,
    applyEqPreset,
    audioEffects,
    cancelSleepTimer,
    clearAbLoop,
    clearQueue,
    currentTime,
    currentTrack,
    cycleRepeatMode,
    duration,
    favoriteIds,
    isBuffering,
    isCrossfading,
    isMuted,
    isPlaying,
    isShuffle,
    nextTrack,
    playbackRate,
    playQueue,
    previousTrack,
    queue,
    queueIndex,
    readFrequencyData,
    readWaveformData,
    removeFromQueue,
    repeatMode,
    resetAudioEffects,
    seek,
    setAnimatedCovers,
    setCrossfadeSeconds,
    setEqBand,
    setLoopPointA,
    setLoopPointB,
    setNormalizeVolume,
    setPlaybackRate,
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

  const [vinylMode, setVinylMode] = useState(false);
  const [sideTab, setSideTab] = useState<FullscreenSideTab>("queue");
  const [mobileTab, setMobileTab] = useState<FullscreenMobileTab>("player");
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [canUseNativeFullscreen, setCanUseNativeFullscreen] = useState(false);

  useEffect(() => {
    if (typeof document === "undefined") return;
    setCanUseNativeFullscreen(Boolean(document.fullscreenEnabled));

    const handleFullscreenChange = () => {
      setIsNativeFullscreen(
        Boolean(
          document.fullscreenElement &&
            document.fullscreenElement === containerRef.current
        )
      );
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.fullscreenElement) {
        onClose();
      }
    };

    // Bloque le scroll de fond pendant l'ouverture plein écran
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      window.removeEventListener("keydown", handleKeyDown);
      if (
        document.fullscreenElement &&
        document.fullscreenElement === containerRef.current
      ) {
        void document.exitFullscreen().catch(() => {
          // Sortie déjà effectuée par le navigateur.
        });
      }
    };
  }, [onClose]);

  const toggleNativeFullscreen = useCallback(async () => {
    if (typeof document === "undefined") return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (containerRef.current?.requestFullscreen) {
        await containerRef.current.requestFullscreen();
      }
    } catch {
      // Certains navigateurs mobiles refusent Fullscreen API : l'overlay reste actif.
    }
  }, []);

  const backdropStyle = useMemo(() => {
    if (!accentRgb) return;
    const [r, g, b] = accentRgb;
    return {
      backgroundImage: `radial-gradient(circle at 22% 18%, rgba(${r}, ${g}, ${b}, 0.22), transparent 56%), radial-gradient(circle at 80% 82%, rgba(${r}, ${g}, ${b}, 0.14), transparent 52%)`,
    };
  }, [accentRgb]);

  if (!currentTrack) {
    return null;
  }

  const isFavorite = favoriteIds.has(currentTrack.id);
  const repeatLabel =
    repeatMode === "one"
      ? "Boucle sur la piste active"
      : repeatMode === "all"
        ? "Boucle sur la file active"
        : "Boucle désactivée";

  const queueSection = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          File d&apos;attente ({queue.length})
        </span>
        {queue.length > 1 ? (
          <Button onClick={clearQueue} size="sm" type="button" variant="ghost">
            Vider
          </Button>
        ) : null}
      </div>
      <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1 text-xs">
        {queue.map((item, idx) => {
          const isCurrent = idx === queueIndex;
          return (
            <li
              className={cn(
                "flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 transition-colors",
                isCurrent
                  ? "border-border bg-muted/80 font-medium"
                  : "border-transparent hover:border-border/50 hover:bg-muted/40"
              )}
              key={`${item.id}-${idx}`}
            >
              <button
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                onClick={() => playQueue(queue, idx)}
                type="button"
              >
                <MusicArtwork
                  alt={item.title}
                  className="size-9 shrink-0 rounded-lg"
                  iconClassName="size-4"
                  src={item.coverSrc}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-foreground">{item.title}</p>
                    {isCurrent && isPlaying ? (
                      <MusicPlayingBars className="shrink-0" isPlaying />
                    ) : null}
                  </div>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {item.genre} · {labelForMood(item.mood)}
                  </p>
                </div>
              </button>
              <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                {formatMusicDuration(item.durationSeconds)}
              </span>
              {isCurrent ? null : (
                <button
                  aria-label="Retirer de la file"
                  className="flex size-8 cursor-pointer touch-manipulation items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-destructive"
                  onClick={() => removeFromQueue(idx)}
                  type="button"
                >
                  <Trash2Icon className="size-3.5" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );

  const mixSection = (
    <div className="h-full space-y-4 overflow-y-auto pr-1 text-xs">
      {/* Vitesse & minuterie */}
      <div className="space-y-2 rounded-2xl border border-border/60 bg-card/60 p-3.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-foreground">
            Vitesse de lecture
          </span>
          <span className="font-mono text-muted-foreground">
            {playbackRate}×
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {MUSIC_PLAYBACK_RATES.map((rate) => (
            <button
              className="chip justify-center font-mono text-xs"
              data-active={playbackRate === rate}
              key={rate}
              onClick={() => setPlaybackRate(rate)}
              type="button"
            >
              {rate}×
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <ClockIcon className="size-3" />
            Veille :
          </span>
          {[15, 30, 60].map((min) => (
            <button
              className="chip text-[11px]"
              data-active={false}
              key={min}
              onClick={() => setSleepTimerMinutes(min)}
              type="button"
            >
              {min} min
            </button>
          ))}
          <button
            className="chip text-[11px]"
            data-active={sleepTimerMode === "end_of_track"}
            onClick={setSleepEndOfTrack}
            type="button"
          >
            Fin piste
          </button>
          {sleepTimerMode === "off" ? null : (
            <button
              className="chip text-[11px] text-destructive"
              onClick={cancelSleepTimer}
              type="button"
            >
              Annuler (
              {sleepTimerMode === "end_of_track"
                ? "fin"
                : formatMusicDuration(sleepTimerRemainingSec)}
              )
            </button>
          )}
        </div>
      </div>

      {/* Fondu enchaîné */}
      <div className="space-y-2 rounded-2xl border border-border/60 bg-card/60 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <p className="font-semibold text-foreground">Fondu enchaîné</p>
          <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold">
            {audioEffects.crossfadeSeconds === 0
              ? "Off"
              : `${audioEffects.crossfadeSeconds} s`}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {MUSIC_CROSSFADE_OPTIONS.map((sec) => (
            <button
              className="chip text-[11px]"
              data-active={audioEffects.crossfadeSeconds === sec}
              key={sec}
              onClick={() => setCrossfadeSeconds(sec)}
              type="button"
            >
              {sec === 0 ? "Aucun" : `${sec} s`}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border/40 bg-background/50 px-3 py-2">
            <span>Fondus doux</span>
            <Switch
              aria-label="Activer les fondus doux"
              checked={audioEffects.softFade}
              onCheckedChange={setSoftFade}
            />
          </div>
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border/40 bg-background/50 px-3 py-2">
            <span>Normalisation</span>
            <Switch
              aria-label="Activer la normalisation audio"
              checked={audioEffects.normalizeVolume}
              onCheckedChange={setNormalizeVolume}
            />
          </div>
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border/40 bg-background/50 px-3 py-2 sm:col-span-2">
            <span>Spatialisation stéréo</span>
            <Switch
              aria-label="Activer la spatialisation stéréo"
              checked={audioEffects.spatialMode}
              onCheckedChange={setSpatialMode}
            />
          </div>
        </div>
      </div>

      {/* Boucle A-B */}
      <div className="space-y-2 rounded-2xl border border-border/60 bg-card/60 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <p className="font-semibold text-foreground">Boucle A-B</p>
          <span className="font-mono text-[11px] text-muted-foreground">
            {abLoop.start !== null && abLoop.end !== null
              ? `${formatMusicDuration(abLoop.start)} → ${formatMusicDuration(abLoop.end)}`
              : abLoop.start === null
                ? "Inactive"
                : `A : ${formatMusicDuration(abLoop.start)}`}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            className="chip text-[11px]"
            data-active={abLoop.start === null ? undefined : "true"}
            onClick={setLoopPointA}
            type="button"
          >
            Définir A
          </button>
          <button
            className="chip text-[11px]"
            data-active={abLoop.end === null ? undefined : "true"}
            onClick={setLoopPointB}
            type="button"
          >
            Définir B
          </button>
          {abLoop.start !== null || abLoop.end !== null ? (
            <button
              className="chip text-[11px]"
              onClick={clearAbLoop}
              type="button"
            >
              Effacer
            </button>
          ) : null}
        </div>
      </div>

      {/* Égaliseur 3 bandes */}
      <div className="space-y-3 rounded-2xl border border-border/60 bg-card/60 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <p className="font-semibold text-foreground">Égaliseur 3 bandes</p>
          <Button
            onClick={resetAudioEffects}
            size="sm"
            type="button"
            variant="ghost"
          >
            <RefreshCwIcon className="mr-1 size-3" />
            Réinitialiser
          </Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {EQ_PRESET_ENTRIES.map(([presetId, preset]) => (
            <button
              className="chip text-[11px]"
              data-active={audioEffects.eqPreset === presetId}
              key={presetId}
              onClick={() => applyEqPreset(presetId)}
              type="button"
            >
              {preset.label}
            </button>
          ))}
        </div>
        <div className="space-y-2.5">
          {(
            [
              { key: "bass", label: "Graves (100 Hz)" },
              { key: "mid", label: "Médiums (1 kHz)" },
              { key: "treble", label: "Aigus (8 kHz)" },
            ] as const
          ).map((band) => {
            const val = audioEffects.eqBands[band.key];
            return (
              <div className="space-y-1" key={band.key}>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-foreground">
                    {band.label}
                  </span>
                  <span className="font-mono text-muted-foreground">
                    {formatDb(val)}
                  </span>
                </div>
                <Slider
                  aria-label={band.label}
                  className="w-full"
                  max={12}
                  min={-12}
                  onChange={(e) => setEqBand(band.key, Number(e.target.value))}
                  step={0.5}
                  value={val}
                />
              </div>
            );
          })}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border/40 pt-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <SparklesIcon className="size-3.5" />
            Pochettes GIF animées
          </span>
          <Switch
            aria-label="Activer les pochettes GIF animées"
            checked={animatedCovers}
            onCheckedChange={setAnimatedCovers}
          />
        </div>
      </div>
    </div>
  );

  return (
    <div
      aria-label={`Lecture plein écran — ${currentTrack.title}`}
      aria-modal="true"
      className="fixed inset-0 z-[70] flex flex-col overflow-hidden bg-background text-foreground"
      ref={containerRef}
      role="dialog"
      style={backdropStyle}
    >
      {/* En-tête grand écran */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border/50 bg-background/70 px-4 py-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] backdrop-blur-md sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <MusicBrandLogo className="size-7 shrink-0" />
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              mAI Music · Grand écran
            </p>
            <p className="truncate text-sm font-semibold text-foreground">
              {currentTrack.title}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            className="chip hidden text-xs sm:inline-flex"
            data-active={vinylMode}
            onClick={() => setVinylMode((v) => !v)}
            type="button"
          >
            Vinyle
          </button>
          {canUseNativeFullscreen ? (
            <Button
              aria-label={
                isNativeFullscreen
                  ? "Quitter le plein écran navigateur"
                  : "Passer en plein écran navigateur"
              }
              className="min-h-10 min-w-10 touch-manipulation sm:min-h-8 sm:min-w-8"
              onClick={() => void toggleNativeFullscreen()}
              size="icon-sm"
              title={
                isNativeFullscreen
                  ? "Quitter le plein écran navigateur"
                  : "Plein écran navigateur"
              }
              type="button"
              variant="ghost"
            >
              {isNativeFullscreen ? (
                <Minimize2Icon className="size-4" />
              ) : (
                <Maximize2Icon className="size-4" />
              )}
            </Button>
          ) : null}
          <Button
            aria-label="Fermer le mode grand écran"
            className="min-h-10 min-w-10 touch-manipulation sm:min-h-8 sm:min-w-8"
            onClick={onClose}
            size="icon-sm"
            title="Fermer (Échap)"
            type="button"
            variant="ghost"
          >
            <XIcon className="size-5" />
          </Button>
        </div>
      </header>

      {/* Sélecteur d'onglets sur mobile uniquement */}
      <div className="flex shrink-0 items-center justify-center border-b border-border/40 bg-background/60 px-4 py-2 lg:hidden">
        <SegmentedControl
          label="Section du lecteur grand écran"
          onValueChange={(val) => setMobileTab(val as FullscreenMobileTab)}
          options={[
            { label: "Lecture", value: "player" },
            { label: `File (${queue.length})`, value: "queue" },
            { label: "Mix & EQ", value: "mix" },
          ]}
          value={mobileTab}
        />
      </div>

      {/* Corps principal */}
      <div className="mx-auto grid min-h-0 w-full max-w-6xl flex-1 grid-cols-1 gap-6 overflow-y-auto px-4 py-5 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] sm:px-8 lg:grid-cols-[1.25fr_0.95fr] lg:overflow-hidden lg:py-8">
        {/* Colonne Lecture & Pochette */}
        <section
          className={cn(
            "flex min-h-0 flex-col items-center justify-between gap-5 lg:items-stretch",
            mobileTab !== "player" && "hidden lg:flex"
          )}
        >
          <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
            <div className="relative">
              <MusicArtwork
                alt={currentTrack.title}
                animate={animatedCovers}
                className="size-56 rounded-3xl shadow-2xl ring-1 ring-border/60 sm:size-72 lg:size-80"
                gifSrc={currentTrack.coverGifSrc}
                iconClassName="size-16"
                priority
                showGifBadge
                src={currentTrack.coverSrc}
                vinylSpin={vinylMode && isPlaying}
              />
            </div>

            <div className="w-full max-w-xl space-y-2">
              <div className="flex flex-wrap items-center justify-center gap-2">
                <span className="chip text-[11px]" data-static="true">
                  {currentTrack.genre}
                </span>
                <span className="chip text-[11px]" data-static="true">
                  {labelForMood(currentTrack.mood)}
                </span>
                {currentTrack.bpm ? (
                  <span className="chip text-[11px]" data-static="true">
                    {currentTrack.bpm} BPM
                  </span>
                ) : null}
                {isCrossfading ? (
                  <span className="rounded-full bg-info/15 px-2 py-0.5 text-[11px] font-medium text-info">
                    Fondu enchaîné
                  </span>
                ) : null}
              </div>

              <h2 className="truncate text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                {currentTrack.title}
              </h2>

              {currentTrack.description ? (
                <p className="line-clamp-2 text-sm text-muted-foreground">
                  {currentTrack.description}
                </p>
              ) : null}
            </div>

            {/* Visualiseur audio temps réel */}
            <div className="w-full max-w-xl space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <AudioWaveformIcon className="size-3.5" />
                  Visualiseur
                </span>
                <div className="flex items-center gap-2">
                  <button
                    className="chip text-[11px] sm:hidden"
                    data-active={vinylMode}
                    onClick={() => setVinylMode((v) => !v)}
                    type="button"
                  >
                    Vinyle
                  </button>
                  <SegmentedControl
                    label="Mode de visualiseur"
                    onValueChange={(val) =>
                      setVisualizerMode(val as MusicVisualizerMode)
                    }
                    options={VISUALIZER_OPTIONS}
                    value={audioEffects.visualizerMode}
                  />
                </div>
              </div>
              <MusicAudioVisualizer
                accentRgb={accentRgb}
                isPlaying={isPlaying}
                mode={audioEffects.visualizerMode}
                readFrequencyData={readFrequencyData}
                readWaveformData={readWaveformData}
              />
            </div>
          </div>

          {/* Barre de progression & contrôles de transport */}
          <div className="mx-auto w-full max-w-xl space-y-4 rounded-2xl border border-border/60 bg-card/75 p-4 backdrop-blur-md">
            <div className="flex items-center gap-3">
              <span className="w-10 text-right font-mono text-xs text-muted-foreground">
                {formatMusicDuration(currentTime)}
              </span>
              <div className="flex-1">
                <Slider
                  aria-label="Position de lecture"
                  className="w-full"
                  max={duration || 1}
                  min={0}
                  onChange={(e) => seek(Number(e.target.value))}
                  step={0.5}
                  value={Math.min(currentTime, duration || 1)}
                />
              </div>
              <span className="w-10 font-mono text-xs text-muted-foreground">
                {formatMusicDuration(duration)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <Button
                aria-label="Lecture aléatoire"
                className={cn(
                  "min-h-11 min-w-11 touch-manipulation sm:min-h-9 sm:min-w-9",
                  isShuffle && "text-info"
                )}
                onClick={toggleShuffle}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <ShuffleIcon className="size-4" />
              </Button>

              <div className="flex items-center gap-2 sm:gap-3">
                <Button
                  aria-label="Piste précédente"
                  className="min-h-11 min-w-11 touch-manipulation sm:min-h-10 sm:min-w-10"
                  onClick={previousTrack}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <SkipBackIcon className="size-5" />
                </Button>
                <button
                  aria-label={isPlaying ? "Mettre en pause" : "Lire"}
                  className="flex size-13 cursor-pointer touch-manipulation items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105 active:scale-95"
                  onClick={togglePlay}
                  type="button"
                >
                  {isBuffering ? (
                    <Loader2Icon className="size-6 animate-spin" />
                  ) : isPlaying ? (
                    <PauseIcon className="size-6" />
                  ) : (
                    <PlayIcon className="size-6 translate-x-0.5" />
                  )}
                </button>
                <Button
                  aria-label="Piste suivante"
                  className="min-h-11 min-w-11 touch-manipulation sm:min-h-10 sm:min-w-10"
                  onClick={nextTrack}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <SkipForwardIcon className="size-5" />
                </Button>
              </div>

              <div className="flex items-center gap-1">
                <Button
                  aria-label={repeatLabel}
                  className={cn(
                    "min-h-11 min-w-11 touch-manipulation sm:min-h-9 sm:min-w-9",
                    repeatMode !== "off" && "text-info"
                  )}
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
                <Button
                  aria-label={
                    isFavorite ? "Retirer des favoris" : "Ajouter aux favoris"
                  }
                  className={cn(
                    "min-h-11 min-w-11 touch-manipulation sm:min-h-9 sm:min-w-9",
                    isFavorite && "text-destructive"
                  )}
                  onClick={() => void toggleFavorite(currentTrack.id)}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <HeartIcon
                    className={cn("size-4", isFavorite && "fill-current")}
                  />
                </Button>
              </div>
            </div>

            {/* Volume */}
            <div className="flex items-center gap-2.5 border-t border-border/40 pt-3">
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
              <div className="flex-1">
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
              <span className="w-9 text-right font-mono text-[11px] text-muted-foreground">
                {Math.round((isMuted ? 0 : volume) * 100)}%
              </span>
            </div>
          </div>
        </section>

        {/* Colonne latérale Desktop (File / Mix) ou onglets Mobile */}
        <aside
          className={cn(
            "flex min-h-0 flex-col rounded-2xl border border-border/60 bg-card/70 p-4 backdrop-blur-md",
            mobileTab === "player" && "hidden lg:flex"
          )}
        >
          <div className="mb-3 hidden items-center justify-between gap-2 border-b border-border/50 pb-3 lg:flex">
            <div className="flex items-center gap-1.5">
              <button
                className="chip text-xs"
                data-active={sideTab === "queue"}
                onClick={() => setSideTab("queue")}
                type="button"
              >
                <ListMusicIcon className="size-3.5" />
                File d&apos;attente ({queue.length})
              </button>
              <button
                className="chip text-xs"
                data-active={sideTab === "mix"}
                onClick={() => setSideTab("mix")}
                type="button"
              >
                <AudioLinesIcon className="size-3.5" />
                Mix &amp; Effets
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1">
            {/* Desktop : suit sideTab ; Mobile : suit mobileTab */}
            <div className="hidden h-full lg:block">
              {sideTab === "queue" ? queueSection : mixSection}
            </div>
            <div className="h-full lg:hidden">
              {mobileTab === "queue" ? queueSection : mixSection}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
