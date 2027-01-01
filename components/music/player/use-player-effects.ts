"use client";

import { useCallback, useRef, useState } from "react";
import {
  clampEqGainDb,
  DEFAULT_MUSIC_AUDIO_EFFECTS,
  type MusicAudioEffectsConfig,
  type MusicEqBands,
  type MusicEqPresetId,
  type MusicVisualizerMode,
  normalizeMusicAudioEffects,
  resolveEqBandsForPreset,
} from "@/lib/music/types";

/**
 * Paramètres DSP et effets audio (crossfade, fondus doux, égaliseur 3 bandes,
 * normalisation, visualiseur) du lecteur mAI Music.
 */
export function usePlayerAudioEffects() {
  const [audioEffects, setAudioEffectsState] =
    useState<MusicAudioEffectsConfig>(DEFAULT_MUSIC_AUDIO_EFFECTS);
  const audioEffectsRef = useRef<MusicAudioEffectsConfig>(audioEffects);
  audioEffectsRef.current = audioEffects;

  const setAudioEffects = useCallback(
    (patch: Partial<MusicAudioEffectsConfig>) => {
      setAudioEffectsState((prev) => {
        const mergedPreset = patch.eqPreset ?? prev.eqPreset;
        const mergedBands =
          patch.eqBands === undefined
            ? patch.eqPreset && patch.eqPreset !== "custom"
              ? resolveEqBandsForPreset(patch.eqPreset)
              : prev.eqBands
            : {
                bass: clampEqGainDb(patch.eqBands.bass),
                mid: clampEqGainDb(patch.eqBands.mid),
                treble: clampEqGainDb(patch.eqBands.treble),
              };
        return normalizeMusicAudioEffects({
          ...prev,
          ...patch,
          eqBands: mergedBands,
          eqPreset:
            patch.eqBands !== undefined && patch.eqPreset === undefined
              ? "custom"
              : mergedPreset,
        });
      });
    },
    []
  );

  const applyEqPreset = useCallback((preset: MusicEqPresetId) => {
    setAudioEffectsState((prev) => ({
      ...prev,
      eqBands: resolveEqBandsForPreset(preset, prev.eqBands),
      eqPreset: preset,
    }));
  }, []);

  const setEqBand = useCallback((band: keyof MusicEqBands, db: number) => {
    const clamped = clampEqGainDb(db);
    setAudioEffectsState((prev) => ({
      ...prev,
      eqBands: { ...prev.eqBands, [band]: clamped },
      eqPreset: "custom",
    }));
  }, []);

  const setCrossfadeSeconds = useCallback((seconds: number) => {
    const bounded = Math.max(0, Math.min(12, Math.round(seconds)));
    setAudioEffectsState((prev) => ({ ...prev, crossfadeSeconds: bounded }));
  }, []);

  const setSoftFade = useCallback((enabled: boolean) => {
    setAudioEffectsState((prev) => ({ ...prev, softFade: enabled }));
  }, []);

  const setNormalizeVolume = useCallback((enabled: boolean) => {
    setAudioEffectsState((prev) => ({ ...prev, normalizeVolume: enabled }));
  }, []);

  const setSpatialMode = useCallback((enabled: boolean) => {
    setAudioEffectsState((prev) => ({ ...prev, spatialMode: enabled }));
  }, []);

  const setVisualizerMode = useCallback((mode: MusicVisualizerMode) => {
    setAudioEffectsState((prev) => ({ ...prev, visualizerMode: mode }));
  }, []);

  const resetAudioEffects = useCallback(() => {
    setAudioEffectsState(DEFAULT_MUSIC_AUDIO_EFFECTS);
  }, []);

  return {
    applyEqPreset,
    audioEffects,
    audioEffectsRef,
    resetAudioEffects,
    setAudioEffects,
    setAudioEffectsState,
    setCrossfadeSeconds,
    setEqBand,
    setNormalizeVolume,
    setSoftFade,
    setSpatialMode,
    setVisualizerMode,
  };
}
