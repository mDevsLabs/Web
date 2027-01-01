"use client";

import {
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
  useEffect,
} from "react";
import { toast } from "sonner";
import { MAI_MUSIC_SHORTCUTS_DIALOG_EVENT } from "@/components/music/music-shortcuts-dialog";
import {
  DEFAULT_MUSIC_COVER_SRC,
  MAI_MUSIC_PLAYER_EVENT,
  type MaiMusicPlayerCommandDetail,
  type MusicAudioEffectsConfig,
  type MusicPlaybackRate,
  type MusicRepeatMode,
  type MusicTrackDTO,
} from "@/lib/music/types";

/**
 * Branchements système du lecteur global : raccourcis clavier sur `/music*`,
 * contrôles matériels MediaSession API et bus d'événements `MAI_MUSIC_PLAYER_EVENT`.
 */
export function usePlayerSystemIntegrations({
  cancelSleepTimer,
  clearQueue,
  currentTrack,
  currentTrackRef,
  cycleRepeatMode,
  getActiveAudio,
  isPlaying,
  nextTrack,
  pausePlayback,
  playQueue,
  playTrack,
  previousTrack,
  resumePlayback,
  seek,
  setAudioEffects,
  setFullscreenOpen,
  setLoopPointA,
  setLoopPointB,
  setPlaybackRate,
  setQueue,
  setRepeatModeValue,
  setShuffleValue,
  setSleepEndOfTrack,
  setSleepTimerMinutes,
  toggleFavorite,
  toggleMute,
  togglePlay,
  toggleShuffle,
}: {
  cancelSleepTimer: () => void;
  clearQueue: () => void;
  currentTrack: MusicTrackDTO | null;
  currentTrackRef: MutableRefObject<MusicTrackDTO | null>;
  cycleRepeatMode: () => void;
  getActiveAudio: () => HTMLAudioElement | null;
  isPlaying: boolean;
  nextTrack: () => void;
  pausePlayback: () => void;
  playQueue: (tracks: MusicTrackDTO[], startIndex?: number) => void;
  playTrack: (track: MusicTrackDTO, queue?: MusicTrackDTO[]) => void;
  previousTrack: () => void;
  resumePlayback: () => void;
  seek: (seconds: number) => void;
  setAudioEffects: (patch: Partial<MusicAudioEffectsConfig>) => void;
  setFullscreenOpen: Dispatch<SetStateAction<boolean>>;
  setLoopPointA: () => void;
  setLoopPointB: () => void;
  setPlaybackRate: (rate: MusicPlaybackRate) => void;
  setQueue: Dispatch<SetStateAction<MusicTrackDTO[]>>;
  setRepeatModeValue: (mode: MusicRepeatMode) => void;
  setShuffleValue: (value: boolean) => void;
  setSleepEndOfTrack: () => void;
  setSleepTimerMinutes: (minutes: number) => void;
  toggleFavorite: (trackId: string) => Promise<void>;
  toggleMute: () => void;
  togglePlay: () => void;
  toggleShuffle: () => void;
}) {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!window.location.pathname.startsWith("/music")) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "?") {
        event.preventDefault();
        window.dispatchEvent(new CustomEvent(MAI_MUSIC_SHORTCUTS_DIALOG_EVENT));
        return;
      }
      if (!currentTrackRef.current) return;
      if (event.code === "Space") {
        event.preventDefault();
        togglePlay();
      } else if (event.key === "ArrowRight" && event.shiftKey) {
        event.preventDefault();
        nextTrack();
      } else if (event.key === "ArrowLeft" && event.shiftKey) {
        event.preventDefault();
        previousTrack();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        const audio = getActiveAudio();
        if (audio) seek(Math.min(audio.duration || 0, audio.currentTime + 10));
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        const audio = getActiveAudio();
        if (audio) seek(Math.max(0, audio.currentTime - 10));
      } else if (event.key.toLowerCase() === "l") {
        event.preventDefault();
        void toggleFavorite(currentTrackRef.current.id);
      } else if (event.key.toLowerCase() === "m") {
        event.preventDefault();
        toggleMute();
      } else if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        toggleShuffle();
      } else if (event.key.toLowerCase() === "r") {
        event.preventDefault();
        cycleRepeatMode();
      } else if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        setFullscreenOpen((prev) => !prev);
      } else if (event.key.toLowerCase() === "a") {
        event.preventDefault();
        setLoopPointA();
      } else if (event.key.toLowerCase() === "b") {
        event.preventDefault();
        setLoopPointB();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    currentTrackRef,
    cycleRepeatMode,
    getActiveAudio,
    nextTrack,
    previousTrack,
    seek,
    setFullscreenOpen,
    setLoopPointA,
    setLoopPointB,
    toggleFavorite,
    toggleMute,
    togglePlay,
    toggleShuffle,
  ]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) {
      return;
    }
    const ms = navigator.mediaSession;
    if (!currentTrack) {
      ms.metadata = null;
      return;
    }
    if (typeof MediaMetadata !== "undefined") {
      ms.metadata = new MediaMetadata({
        album: currentTrack.album ?? "mAI Music",
        artwork: [
          {
            sizes: "512x512",
            src: currentTrack.coverSrc || DEFAULT_MUSIC_COVER_SRC,
          },
        ],
        title: currentTrack.title,
      });
    }
    ms.playbackState = isPlaying ? "playing" : "paused";
    try {
      ms.setActionHandler("play", () => togglePlay());
      ms.setActionHandler("pause", () => togglePlay());
      ms.setActionHandler("previoustrack", () => previousTrack());
      ms.setActionHandler("nexttrack", () => nextTrack());
      ms.setActionHandler("seekto", (details) => {
        if (typeof details.seekTime === "number") {
          seek(details.seekTime);
        }
      });
    } catch {
      // Certains navigateurs limitent une partie des handlers MediaSession.
    }
  }, [currentTrack, isPlaying, nextTrack, previousTrack, seek, togglePlay]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onCommand = (ev: Event) => {
      const detail = (ev as CustomEvent<MaiMusicPlayerCommandDetail>).detail;
      if (!detail) return;
      switch (detail.action) {
        case "play_track":
          playTrack(detail.track, detail.queue);
          break;
        case "play_queue":
          playQueue(detail.tracks, detail.startIndex ?? 0);
          break;
        case "enqueue_tracks":
          if (detail.tracks.length > 0) {
            setQueue((prev) => [...prev, ...detail.tracks]);
            toast.success(
              `${detail.tracks.length} piste(s) ajoutée(s) à la file d'attente.`
            );
          }
          break;
        case "pause":
          pausePlayback();
          break;
        case "resume":
          resumePlayback();
          break;
        case "next":
          nextTrack();
          break;
        case "previous":
          previousTrack();
          break;
        case "set_repeat":
          setRepeatModeValue(detail.mode);
          break;
        case "set_shuffle":
          setShuffleValue(detail.enabled);
          break;
        case "set_playback_rate":
          setPlaybackRate(detail.rate);
          break;
        case "set_sleep_timer":
          if (detail.mode === "off") {
            cancelSleepTimer();
          } else if (detail.mode === "end_of_track") {
            setSleepEndOfTrack();
          } else if (typeof detail.minutes === "number") {
            setSleepTimerMinutes(detail.minutes);
          }
          break;
        case "set_audio_effects":
          setAudioEffects(detail.effects);
          break;
        case "clear_queue":
          clearQueue();
          break;
      }
    };
    window.addEventListener(MAI_MUSIC_PLAYER_EVENT, onCommand);
    return () => {
      window.removeEventListener(MAI_MUSIC_PLAYER_EVENT, onCommand);
    };
  }, [
    cancelSleepTimer,
    clearQueue,
    nextTrack,
    pausePlayback,
    playQueue,
    playTrack,
    previousTrack,
    resumePlayback,
    setAudioEffects,
    setPlaybackRate,
    setQueue,
    setRepeatModeValue,
    setShuffleValue,
    setSleepEndOfTrack,
    setSleepTimerMinutes,
  ]);
}
