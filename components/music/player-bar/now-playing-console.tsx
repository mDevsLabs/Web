"use client";

import {
  AudioLinesIcon,
  AudioWaveformIcon,
  Maximize2Icon,
  RefreshCwIcon,
  SparklesIcon,
  XIcon,
} from "@mdevs/icons";
import type { CSSProperties } from "react";
import { MusicArtwork } from "@/components/music/music-artwork";
import {
  MusicAudioVisualizer,
  MusicPlayingBars,
} from "@/components/music/music-visualizer";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tabs } from "@/components/ui/tabs";
import type { RgbTuple } from "@/lib/music/cover-color";
import {
  formatMusicDuration,
  labelForMood,
  MUSIC_CROSSFADE_OPTIONS,
  MUSIC_EQ_PRESETS,
  type MusicAbLoopState,
  type MusicAudioEffectsConfig,
  type MusicEqBands,
  type MusicEqPresetId,
  type MusicTrackDTO,
  type MusicVisualizerMode,
} from "@/lib/music/types";

export type NowPlayingTabId = "visual" | "mix";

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
  { label: "Désactivé", value: "off" },
];

function formatDb(value: number): string {
  if (value > 0) return `+${value.toFixed(1)} dB`;
  return `${value.toFixed(1)} dB`;
}

/**
 * Console dépliable « Lecture & Visuel » et « Mix & Effets » du lecteur
 * principal mAI Music.
 */
export function MusicNowPlayingConsole({
  abLoop,
  accentRgb,
  ambientGlowStyle,
  animatedCovers,
  applyEqPreset,
  audioEffects,
  currentTrack,
  hasActiveMixEffects,
  isCrossfading,
  isPlaying,
  nowPlayingTab,
  onClearAbLoop,
  onClose,
  onOpenFullscreen,
  onResetAudioEffects,
  onSetCrossfadeSeconds,
  onSetEqBand,
  onSetLoopPointA,
  onSetLoopPointB,
  onSetNormalizeVolume,
  onSetSoftFade,
  onSetSpatialMode,
  onSetTab,
  onSetVisualizerMode,
  onToggleVinylMode,
  readFrequencyData,
  readWaveformData,
  vinylMode,
}: {
  abLoop: MusicAbLoopState;
  accentRgb: RgbTuple | null;
  ambientGlowStyle?: CSSProperties;
  animatedCovers: boolean;
  applyEqPreset: (preset: MusicEqPresetId) => void;
  audioEffects: MusicAudioEffectsConfig;
  currentTrack: MusicTrackDTO;
  hasActiveMixEffects: boolean;
  isCrossfading: boolean;
  isPlaying: boolean;
  nowPlayingTab: NowPlayingTabId;
  onClearAbLoop: () => void;
  onClose: () => void;
  onOpenFullscreen: () => void;
  onResetAudioEffects: () => void;
  onSetCrossfadeSeconds: (seconds: number) => void;
  onSetEqBand: (band: keyof MusicEqBands, db: number) => void;
  onSetLoopPointA: () => void;
  onSetLoopPointB: () => void;
  onSetNormalizeVolume: (enabled: boolean) => void;
  onSetSoftFade: (enabled: boolean) => void;
  onSetSpatialMode: (enabled: boolean) => void;
  onSetTab: (tab: NowPlayingTabId) => void;
  onSetVisualizerMode: (mode: MusicVisualizerMode) => void;
  onToggleVinylMode: () => void;
  readFrequencyData: (target: Uint8Array<ArrayBuffer>) => boolean;
  readWaveformData: (target: Uint8Array<ArrayBuffer>) => boolean;
  vinylMode: boolean;
}) {
  const visualTabContent = (
    <div className="flex flex-col gap-4 pt-3 sm:flex-row sm:items-center">
      <div className="flex flex-col items-center gap-2 self-center">
        <MusicArtwork
          alt={currentTrack.title}
          animate={animatedCovers}
          className="size-40 shrink-0 rounded-2xl shadow-lg sm:size-44"
          gifSrc={currentTrack.coverGifSrc}
          iconClassName="size-12"
          priority
          showGifBadge
          src={currentTrack.coverSrc}
          vinylSpin={vinylMode && isPlaying}
        />
        <button
          className="chip text-[11px]"
          data-active={vinylMode}
          onClick={onToggleVinylMode}
          type="button"
        >
          Mode vinyle
        </button>
      </div>

      <div className="min-w-0 flex-1 space-y-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              En cours de lecture
            </p>
            {isPlaying ? <MusicPlayingBars isPlaying /> : null}
            {isCrossfading ? (
              <span className="rounded-full bg-info/15 px-2 py-0.5 text-[10px] font-medium text-info">
                Fondu enchaîné
              </span>
            ) : null}
          </div>
          <h3 className="truncate text-lg font-bold text-foreground">
            {currentTrack.title}
          </h3>
          <p className="truncate text-xs text-muted-foreground">
            {currentTrack.album ?? labelForMood(currentTrack.mood)}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 text-[11px]">
          <span className="chip" data-static="true">
            {currentTrack.genre}
          </span>
          <span className="chip" data-static="true">
            {labelForMood(currentTrack.mood)}
          </span>
          {currentTrack.bpm ? (
            <span className="chip" data-static="true">
              {currentTrack.bpm} BPM
            </span>
          ) : null}
          {currentTrack.coverGifSrc ? (
            <span className="chip text-info" data-static="true">
              <SparklesIcon className="size-3" />
              Pochette GIF
            </span>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              <AudioWaveformIcon className="size-3.5" />
              Visualiseur audio
            </span>
            <SegmentedControl
              label="Mode de visualiseur audio"
              onValueChange={(val) =>
                onSetVisualizerMode(val as MusicVisualizerMode)
              }
              options={VISUALIZER_OPTIONS}
              value={audioEffects.visualizerMode}
            />
          </div>
          <MusicAudioVisualizer
            accentRgb={accentRgb}
            isPlaying={isPlaying}
            mode={audioEffects.visualizerMode}
            readFrequencyData={readFrequencyData}
            readWaveformData={readWaveformData}
          />
        </div>

        {currentTrack.description ? (
          <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
            {currentTrack.description}
          </p>
        ) : null}

        {currentTrack.tags.length > 0 ? (
          <div className="flex flex-wrap gap-1 text-[10.5px] text-muted-foreground">
            {currentTrack.tags.slice(0, 8).map((tag) => (
              <span className="rounded-md bg-muted/60 px-1.5 py-0.5" key={tag}>
                #{tag}
              </span>
            ))}
          </div>
        ) : null}

        <p className="text-[10.5px] text-muted-foreground">
          Raccourcis : Espace lecture/pause · ←/→ ±10 s · M muet · S aléatoire ·
          R boucle · F grand écran
        </p>
      </div>
    </div>
  );

  const mixTabContent = (
    <div className="space-y-4 pt-3 text-xs">
      <div className="space-y-2 rounded-xl border border-border/50 bg-background/50 p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-semibold text-foreground">
              Fondu enchaîné entre les pistes
            </p>
            <p className="text-[11px] text-muted-foreground">
              Transition progressive à puissance constante entre deux titres.
            </p>
          </div>
          <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground">
            {audioEffects.crossfadeSeconds === 0
              ? "Désactivé"
              : `${audioEffects.crossfadeSeconds} s`}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {MUSIC_CROSSFADE_OPTIONS.map((sec) => (
            <button
              className="chip text-[11px]"
              data-active={audioEffects.crossfadeSeconds === sec}
              key={sec}
              onClick={() => onSetCrossfadeSeconds(sec)}
              type="button"
            >
              {sec === 0 ? "Aucun" : `${sec} s`}
            </button>
          ))}
        </div>
        <Slider
          aria-label="Durée du fondu enchaîné en secondes"
          className="w-full"
          max={12}
          min={0}
          onChange={(e) => onSetCrossfadeSeconds(Number(e.target.value))}
          step={1}
          value={audioEffects.crossfadeSeconds}
        />
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border/50 bg-background/50 p-3">
          <div className="min-w-0">
            <p className="font-medium text-foreground">Fondus doux</p>
            <p className="text-[11px] text-muted-foreground">
              Atténuation douce au lancement et à la pause.
            </p>
          </div>
          <Switch
            aria-label="Activer les fondus doux"
            checked={audioEffects.softFade}
            onCheckedChange={onSetSoftFade}
          />
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border/50 bg-background/50 p-3">
          <div className="min-w-0">
            <p className="font-medium text-foreground">Normalisation</p>
            <p className="text-[11px] text-muted-foreground">
              Compresseur doux pour équilibrer le volume.
            </p>
          </div>
          <Switch
            aria-label="Activer la normalisation audio"
            checked={audioEffects.normalizeVolume}
            onCheckedChange={onSetNormalizeVolume}
          />
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border/50 bg-background/50 p-3">
          <div className="min-w-0">
            <p className="font-medium text-foreground">Spatialisation</p>
            <p className="text-[11px] text-muted-foreground">
              Élargissement stéréo doux sur scène sonore.
            </p>
          </div>
          <Switch
            aria-label="Activer la spatialisation stéréo"
            checked={audioEffects.spatialMode}
            onCheckedChange={onSetSpatialMode}
          />
        </div>
      </div>

      {/* Boucle A-B sur un passage */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/50 bg-background/50 p-3">
        <div className="min-w-0">
          <p className="font-medium text-foreground">Boucle A-B</p>
          <p className="text-[11px] text-muted-foreground">
            {abLoop.start !== null && abLoop.end !== null
              ? `Boucle active : ${formatMusicDuration(abLoop.start)} → ${formatMusicDuration(abLoop.end)}`
              : abLoop.start === null
                ? "Répétez en boucle un extrait précis (touches A et B)."
                : `Point A : ${formatMusicDuration(abLoop.start)} — définissez le point B`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            className="chip text-[11px]"
            data-active={abLoop.start === null ? undefined : "true"}
            onClick={onSetLoopPointA}
            type="button"
          >
            Point A
          </button>
          <button
            className="chip text-[11px]"
            data-active={abLoop.end === null ? undefined : "true"}
            onClick={onSetLoopPointB}
            type="button"
          >
            Point B
          </button>
          {abLoop.start !== null || abLoop.end !== null ? (
            <button
              className="chip text-[11px]"
              onClick={onClearAbLoop}
              type="button"
            >
              Effacer
            </button>
          ) : null}
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-border/50 bg-background/50 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-semibold text-foreground">Égaliseur 3 bandes</p>
            <p className="text-[11px] text-muted-foreground">
              {audioEffects.eqPreset === "custom"
                ? "Réglage personnalisé"
                : MUSIC_EQ_PRESETS[audioEffects.eqPreset].description}
            </p>
          </div>
          <Button
            onClick={onResetAudioEffects}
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
          {audioEffects.eqPreset === "custom" ? (
            <span className="chip text-[11px]" data-active="true">
              Personnalisé
            </span>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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
                  onChange={(e) =>
                    onSetEqBand(band.key, Number(e.target.value))
                  }
                  step={0.5}
                  value={val}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  return (
    <div
      className="mx-auto mb-3 max-h-[70dvh] max-w-2xl overflow-y-auto rounded-2xl border border-border/70 bg-card/98 p-4 shadow-2xl backdrop-blur-md"
      style={ambientGlowStyle}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <AudioLinesIcon className="size-3.5 text-info" />
          Console de lecture &amp; effets
        </span>
        <div className="flex items-center gap-1">
          <Button
            aria-label="Basculer en grand écran"
            onClick={onOpenFullscreen}
            size="icon-sm"
            title="Grand écran (F)"
            type="button"
            variant="ghost"
          >
            <Maximize2Icon className="size-4" />
          </Button>
          <Button
            aria-label="Fermer la vue en cours de lecture"
            onClick={onClose}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <XIcon className="size-4" />
          </Button>
        </div>
      </div>
      <Tabs
        items={[
          {
            content: visualTabContent,
            id: "visual",
            label: "Lecture & Visuel",
          },
          {
            content: mixTabContent,
            id: "mix",
            label: hasActiveMixEffects ? "Mix & Effets •" : "Mix & Effets",
          },
        ]}
        label="Panneau de lecture et mixage"
        onValueChange={(val) => onSetTab(val as NowPlayingTabId)}
        value={nowPlayingTab}
      />
    </div>
  );
}
