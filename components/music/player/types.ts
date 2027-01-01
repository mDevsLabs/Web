import {
  MUSIC_PLAYBACK_RATES,
  type MusicAbLoopState,
  type MusicAudioEffectsConfig,
  type MusicEqBands,
  type MusicEqPresetId,
  type MusicPlaybackRate,
  type MusicRepeatMode,
  type MusicTrackDTO,
  type MusicVisualizerMode,
  normalizeMusicAudioEffects,
} from "@/lib/music/types";

/**
 * Types et persistance locale de la session audio globale `MusicPlayerProvider`.
 */
export const PLAYER_STORAGE_KEY = "mai.music-player.v1";

export type PersistedPlayerState = {
  animatedCovers: boolean;
  audioEffects: MusicAudioEffectsConfig;
  currentTrack: MusicTrackDTO | null;
  isMuted: boolean;
  isShuffle: boolean;
  playbackRate: MusicPlaybackRate;
  queue: MusicTrackDTO[];
  queueIndex: number;
  repeatMode: MusicRepeatMode;
  volume: number;
};

export type SleepTimerMode = "off" | "timer" | "end_of_track";

export type MusicPlayerContextValue = {
  abLoop: MusicAbLoopState;
  animatedCovers: boolean;
  applyEqPreset: (preset: MusicEqPresetId) => void;
  applyFavoriteChanges: (
    changes: readonly { favorite: boolean; trackId: string }[]
  ) => void;
  audioEffects: MusicAudioEffectsConfig;
  cancelSleepTimer: () => void;
  clearAbLoop: () => void;
  clearQueue: () => void;
  closePlayer: () => void;
  currentTime: number;
  currentTrack: MusicTrackDTO | null;
  cycleRepeatMode: () => void;
  duration: number;
  enqueueNext: (track: MusicTrackDTO) => void;
  enqueueNextTracks: (tracks: readonly MusicTrackDTO[]) => void;
  enqueueTrack: (track: MusicTrackDTO) => void;
  enqueueTracks: (tracks: readonly MusicTrackDTO[]) => void;
  favoriteIds: ReadonlySet<string>;
  fullscreenOpen: boolean;
  isBuffering: boolean;
  isCrossfading: boolean;
  isMinimized: boolean;
  isMuted: boolean;
  isPlaying: boolean;
  isShuffle: boolean;
  nextTrack: () => void;
  nowPlayingOpen: boolean;
  pausePlayback: () => void;
  playbackRate: MusicPlaybackRate;
  playQueue: (tracks: MusicTrackDTO[], startIndex?: number) => void;
  playTrack: (track: MusicTrackDTO, queue?: MusicTrackDTO[]) => void;
  previousTrack: () => void;
  queue: MusicTrackDTO[];
  queueIndex: number;
  queueOpen: boolean;
  readFrequencyData: (target: Uint8Array<ArrayBuffer>) => boolean;
  readWaveformData: (target: Uint8Array<ArrayBuffer>) => boolean;
  registerFavoriteStates: (tracks: readonly MusicTrackDTO[]) => void;
  removeFromQueue: (index: number) => void;
  repeatMode: MusicRepeatMode;
  resetAudioEffects: () => void;
  resumePlayback: () => void;
  seek: (seconds: number) => void;
  setAnimatedCovers: (value: boolean) => void;
  setAudioEffects: (patch: Partial<MusicAudioEffectsConfig>) => void;
  setCrossfadeSeconds: (seconds: number) => void;
  setEqBand: (band: keyof MusicEqBands, db: number) => void;
  setFullscreenOpen: (value: boolean) => void;
  setIsMinimized: (value: boolean) => void;
  setLoopPointA: () => void;
  setLoopPointB: () => void;
  setNormalizeVolume: (enabled: boolean) => void;
  setNowPlayingOpen: (value: boolean) => void;
  setPlaybackRate: (rate: MusicPlaybackRate) => void;
  setQueueOpen: (value: boolean) => void;
  setRepeatMode: (mode: MusicRepeatMode) => void;
  setShuffle: (value: boolean) => void;
  setSleepEndOfTrack: () => void;
  setSleepTimerMinutes: (minutes: number) => void;
  setSoftFade: (enabled: boolean) => void;
  setSpatialMode: (enabled: boolean) => void;
  setVisualizerMode: (mode: MusicVisualizerMode) => void;
  setVolume: (value: number) => void;
  sleepTimerMode: SleepTimerMode;
  sleepTimerRemainingSec: number | null;
  toggleFavorite: (trackId: string) => Promise<void>;
  toggleMute: () => void;
  togglePlay: () => void;
  toggleShuffle: () => void;
  volume: number;
};

export function readPersistedPlayerState(): PersistedPlayerState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PLAYER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedPlayerState>;
    const validRate =
      typeof parsed.playbackRate === "number" &&
      (MUSIC_PLAYBACK_RATES as readonly number[]).includes(parsed.playbackRate)
        ? (parsed.playbackRate as MusicPlaybackRate)
        : 1;
    return {
      animatedCovers:
        typeof parsed.animatedCovers === "boolean"
          ? parsed.animatedCovers
          : true,
      audioEffects: normalizeMusicAudioEffects(parsed.audioEffects),
      currentTrack: parsed.currentTrack ?? null,
      isMuted: Boolean(parsed.isMuted),
      isShuffle: Boolean(parsed.isShuffle),
      playbackRate: validRate,
      queue: Array.isArray(parsed.queue) ? parsed.queue.slice(0, 100) : [],
      queueIndex: typeof parsed.queueIndex === "number" ? parsed.queueIndex : 0,
      repeatMode:
        parsed.repeatMode === "all" || parsed.repeatMode === "one"
          ? parsed.repeatMode
          : "off",
      volume:
        typeof parsed.volume === "number" &&
        parsed.volume >= 0 &&
        parsed.volume <= 1
          ? parsed.volume
          : 0.85,
    };
  } catch {
    return null;
  }
}

export function savePersistedPlayerState(snapshot: PersistedPlayerState) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PLAYER_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignorer quota localStorage éventuel.
  }
}
