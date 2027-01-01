"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import {
  computeCrossfadeGains,
  type MusicDeckId,
  MusicWebAudioGraph,
} from "@/lib/music/audio-engine";
import type {
  MusicAbLoopState,
  MusicPlaybackRate,
  MusicTrackDTO,
} from "@/lib/music/types";
import {
  type MusicPlayerContextValue,
  readPersistedPlayerState,
  savePersistedPlayerState,
} from "./player/types";
import { usePlayerAudioEffects } from "./player/use-player-effects";
import { usePlayerFavorites } from "./player/use-player-favorites";
import { usePlayerSystemIntegrations } from "./player/use-player-integrations";
import { usePlayerQueue } from "./player/use-player-queue";
import { useSleepTimer } from "./player/use-sleep-timer";

export type { MusicPlayerContextValue, SleepTimerMode } from "./player/types";

const MusicPlayerContext = createContext<MusicPlayerContextValue | null>(null);

/**
 * Fournisseur audio global de mAI Music, monté dans `app/layout.tsx` afin que
 * la lecture se poursuive sans interruption pendant la navigation.
 *
 * Gère les deux platines `<audio>` (A/B) et le graphe Web Audio API
 * (fondu enchaîné, fondus doux, DSP) tout en déléguant les effets, favoris,
 * minuterie de veille et intégrations système à `./player/*`.
 */
export function MusicPlayerProvider({ children }: { children: ReactNode }) {
  const audioARef = useRef<HTMLAudioElement | null>(null);
  const audioBRef = useRef<HTMLAudioElement | null>(null);
  const activeDeckRef = useRef<MusicDeckId>("A");
  const graphRef = useRef<MusicWebAudioGraph | null>(null);

  const [currentTrack, setCurrentTrack] = useState<MusicTrackDTO | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isCrossfading, setIsCrossfading] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState<MusicPlaybackRate>(1);
  const [animatedCovers, setAnimatedCovers] = useState(true);
  const [abLoop, setAbLoop] = useState<MusicAbLoopState>({
    end: null,
    start: null,
  });
  const abLoopRef = useRef<MusicAbLoopState>(abLoop);
  abLoopRef.current = abLoop;

  // Réinitialise la boucle A-B à chaque changement de piste.
  const currentTrackId = currentTrack?.id ?? null;
  useEffect(() => {
    void currentTrackId;
    setAbLoop({ end: null, start: null });
  }, [currentTrackId]);

  const effects = usePlayerAudioEffects();
  const favorites = usePlayerFavorites();

  const hydratedRef = useRef(false);
  const reportedPlayRef = useRef<string | null>(null);
  const currentTrackRef = useRef<MusicTrackDTO | null>(currentTrack);
  currentTrackRef.current = currentTrack;
  const volumeRef = useRef<number>(volume);
  volumeRef.current = volume;
  const isMutedRef = useRef<boolean>(isMuted);
  isMutedRef.current = isMuted;
  const playbackRateRef = useRef<MusicPlaybackRate>(playbackRate);
  playbackRateRef.current = playbackRate;

  const {
    cycleRepeatMode,
    enqueueNext,
    enqueueNextTracks,
    enqueueTrack,
    enqueueTracks,
    isShuffle,
    nextPreloadSrc,
    queue,
    queueIndex,
    queueIndexRef,
    queueRef,
    removeFromQueue,
    repeatMode,
    repeatModeRef,
    resolveNextCandidate,
    setIsShuffle,
    setQueue,
    setQueueIndex,
    setRepeatMode,
    setRepeatModeValue,
    setShuffleValue,
    toggleShuffle,
  } = usePlayerQueue({ currentTrack, currentTrackRef });

  const crossfadeIntervalRef = useRef<number | null>(null);
  const finishCrossfadeRef = useRef<(() => void) | null>(null);
  const softPauseTimeoutRef = useRef<number | null>(null);

  const getDeckAudio = useCallback(
    (deck: MusicDeckId) =>
      deck === "A" ? audioARef.current : audioBRef.current,
    []
  );

  const getActiveAudio = useCallback(
    () => getDeckAudio(activeDeckRef.current),
    [getDeckAudio]
  );

  const getInactiveDeck = useCallback(
    (): MusicDeckId => (activeDeckRef.current === "A" ? "B" : "A"),
    []
  );

  const ensureAudioGraph = useCallback(() => {
    const audioA = audioARef.current;
    const audioB = audioBRef.current;
    if (!audioA || !audioB) return null;
    if (!graphRef.current) {
      graphRef.current = new MusicWebAudioGraph();
    }
    const graph = graphRef.current;
    if (!graph.isAttached) {
      const ok = graph.attachDecks(audioA, audioB);
      if (!ok) return null;
      graph.applyEffects(effects.audioEffectsRef.current);
      graph.setMasterVolume(volumeRef.current, isMutedRef.current);
      graph.setDeckGain(activeDeckRef.current, 1, 0);
      graph.setDeckGain(activeDeckRef.current === "A" ? "B" : "A", 0, 0);
    }
    void graph.ensureResumed();
    return graph;
  }, [effects.audioEffectsRef]);

  const cancelPendingSoftPause = useCallback(() => {
    if (softPauseTimeoutRef.current !== null) {
      window.clearTimeout(softPauseTimeoutRef.current);
      softPauseTimeoutRef.current = null;
    }
  }, []);

  const cancelCrossfade = useCallback(() => {
    if (crossfadeIntervalRef.current !== null) {
      window.clearInterval(crossfadeIntervalRef.current);
      crossfadeIntervalRef.current = null;
    }
    finishCrossfadeRef.current = null;
    const inactiveDeck = activeDeckRef.current === "A" ? "B" : "A";
    const inactiveAudio = getDeckAudio(inactiveDeck);
    if (inactiveAudio && !inactiveAudio.paused) {
      inactiveAudio.pause();
    }
    const graph = graphRef.current;
    if (graph?.isAttached) {
      graph.setDeckGain(activeDeckRef.current, 1, 0);
      graph.setDeckGain(inactiveDeck, 0, 0);
    } else {
      const activeAudio = getActiveAudio();
      if (activeAudio) {
        activeAudio.volume = volumeRef.current;
        activeAudio.muted = isMutedRef.current;
      }
    }
    setIsCrossfading(false);
  }, [getActiveAudio, getDeckAudio]);

  useEffect(
    () => () => {
      if (crossfadeIntervalRef.current !== null) {
        window.clearInterval(crossfadeIntervalRef.current);
      }
      if (softPauseTimeoutRef.current !== null) {
        window.clearTimeout(softPauseTimeoutRef.current);
      }
      graphRef.current?.dispose();
      graphRef.current = null;
    },
    []
  );

  const playbackTokenRef = useRef(0);
  const restoreCompletedRef = useRef(false);

  useEffect(() => {
    const restored = readPersistedPlayerState();
    hydratedRef.current = true;
    restoreCompletedRef.current = false;
    if (!restored) {
      restoreCompletedRef.current = true;
      return;
    }
    setQueue(restored.queue);
    setQueueIndex(restored.queueIndex);
    setCurrentTrack(restored.currentTrack);
    setVolumeState(restored.volume);
    setIsMuted(restored.isMuted);
    setRepeatMode(restored.repeatMode);
    setIsShuffle(restored.isShuffle);
    setPlaybackRateState(restored.playbackRate);
    setAnimatedCovers(restored.animatedCovers);
    effects.setAudioEffectsState(restored.audioEffects);
    if (restored.currentTrack) {
      setDuration(restored.currentTrack.durationSeconds || 0);
    }
  }, [
    effects.setAudioEffectsState,
    setIsShuffle,
    setQueue,
    setQueueIndex,
    setRepeatMode,
  ]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    // BUG-33 : évite d'écraser localStorage avec le snapshot vide initial
    // avant le rendu portant l'état restauré.
    if (!restoreCompletedRef.current) {
      restoreCompletedRef.current = true;
      return;
    }
    savePersistedPlayerState({
      animatedCovers,
      audioEffects: effects.audioEffects,
      currentTrack,
      isMuted,
      isShuffle,
      playbackRate,
      queue: queue.slice(0, 100),
      queueIndex,
      repeatMode,
      volume,
    });
  }, [
    animatedCovers,
    effects.audioEffects,
    currentTrack,
    isMuted,
    isShuffle,
    playbackRate,
    queue,
    queueIndex,
    repeatMode,
    volume,
  ]);

  const recordPlay = useCallback((trackId: string, completed = false) => {
    void fetch(`/api/music/tracks/${encodeURIComponent(trackId)}/play`, {
      body: JSON.stringify({ completed }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    }).catch(() => undefined);
  }, []);

  const startPlayback = useCallback(
    (track: MusicTrackDTO) => {
      cancelPendingSoftPause();
      cancelCrossfade();
      const deck = activeDeckRef.current;
      const audio = getDeckAudio(deck);
      setCurrentTrack(track);
      setCurrentTime(0);
      setDuration(track.durationSeconds || 0);
      reportedPlayRef.current = null;
      if (!audio) return;

      const graph = ensureAudioGraph();
      const resolvedUrl = new URL(track.audioSrc, window.location.origin).href;
      if (audio.src !== resolvedUrl) {
        audio.src = track.audioSrc;
      }
      audio.currentTime = 0;
      audio.playbackRate = playbackRateRef.current;

      if (graph?.isAttached) {
        if (effects.audioEffectsRef.current.softFade) {
          graph.setDeckGain(deck, 0.01, 0);
          graph.setDeckGain(deck, 1, 0.18);
        } else {
          graph.setDeckGain(deck, 1, 0);
        }
      } else {
        audio.volume = volumeRef.current;
        audio.muted = isMutedRef.current;
      }

      setIsBuffering(true);
      // BUG-33 : jeton de lecture unique pour ignorer les promesses play()
      // périmées et les AbortError lors d'un enchaînement rapide de pistes.
      const playToken = ++playbackTokenRef.current;
      void audio
        .play()
        .then(() => {
          if (
            playToken !== playbackTokenRef.current ||
            currentTrackRef.current?.id !== track.id
          ) {
            return;
          }
          setIsPlaying(true);
          setIsBuffering(false);
          if (reportedPlayRef.current !== track.id) {
            reportedPlayRef.current = track.id;
            recordPlay(track.id, false);
          }
        })
        .catch((err: unknown) => {
          if (
            playToken !== playbackTokenRef.current ||
            (err instanceof DOMException && err.name === "AbortError") ||
            (err as { name?: string })?.name === "AbortError"
          ) {
            return;
          }
          setIsPlaying(false);
          setIsBuffering(false);
          toast.error("Impossible de lire cette piste audio.");
        });
    },
    [
      cancelCrossfade,
      cancelPendingSoftPause,
      effects.audioEffectsRef,
      ensureAudioGraph,
      getDeckAudio,
      recordPlay,
    ]
  );

  const beginCrossfadeTo = useCallback(
    (candidate: { index: number; track: MusicTrackDTO }, fadeSec: number) => {
      if (crossfadeIntervalRef.current !== null) return;
      const outgoingDeck = activeDeckRef.current;
      const incomingDeck = getInactiveDeck();
      const outgoingAudio = getDeckAudio(outgoingDeck);
      const incomingAudio = getDeckAudio(incomingDeck);
      if (!outgoingAudio || !incomingAudio) return;

      const graph = ensureAudioGraph();
      const incomingUrl = new URL(
        candidate.track.audioSrc,
        window.location.origin
      ).href;
      if (incomingAudio.src !== incomingUrl) {
        incomingAudio.src = candidate.track.audioSrc;
      }
      incomingAudio.currentTime = 0;
      incomingAudio.playbackRate = playbackRateRef.current;

      if (graph?.isAttached) {
        graph.setDeckGain(incomingDeck, 0, 0);
      } else {
        incomingAudio.muted = isMutedRef.current;
        incomingAudio.volume = 0;
      }

      const previousTrack = currentTrackRef.current;
      const effectiveDurationMs = Math.max(500, Math.round(fadeSec * 1000));
      const startedAt = performance.now();
      setIsCrossfading(true);

      const finish = () => {
        if (crossfadeIntervalRef.current !== null) {
          window.clearInterval(crossfadeIntervalRef.current);
          crossfadeIntervalRef.current = null;
        }
        finishCrossfadeRef.current = null;
        activeDeckRef.current = incomingDeck;
        if (!outgoingAudio.paused) {
          outgoingAudio.pause();
        }
        if (graph?.isAttached) {
          graph.setDeckGain(incomingDeck, 1, 0);
          graph.setDeckGain(outgoingDeck, 0, 0);
        } else {
          incomingAudio.volume = volumeRef.current;
          incomingAudio.muted = isMutedRef.current;
          outgoingAudio.volume = volumeRef.current;
        }
        if (previousTrack) {
          recordPlay(previousTrack.id, true);
        }
        setQueueIndex(candidate.index);
        setCurrentTrack(candidate.track);
        setCurrentTime(incomingAudio.currentTime || 0);
        setDuration(
          Number.isFinite(incomingAudio.duration) && incomingAudio.duration > 0
            ? incomingAudio.duration
            : candidate.track.durationSeconds || 0
        );
        reportedPlayRef.current = candidate.track.id;
        recordPlay(candidate.track.id, false);
        setIsCrossfading(false);
        setIsPlaying(!incomingAudio.paused);
      };

      finishCrossfadeRef.current = finish;

      void incomingAudio
        .play()
        .then(() => {
          crossfadeIntervalRef.current = window.setInterval(() => {
            const elapsed = performance.now() - startedAt;
            const progress = Math.min(1, elapsed / effectiveDurationMs);
            const { incoming, outgoing } = computeCrossfadeGains(progress);
            if (graph?.isAttached) {
              graph.setDeckGain(outgoingDeck, outgoing, 0.04);
              graph.setDeckGain(incomingDeck, incoming, 0.04);
            } else {
              const effVol = isMutedRef.current ? 0 : volumeRef.current;
              outgoingAudio.volume = Math.max(
                0,
                Math.min(1, outgoing * effVol)
              );
              incomingAudio.volume = Math.max(
                0,
                Math.min(1, incoming * effVol)
              );
            }
            if (progress >= 1) {
              finish();
            }
          }, 50);
        })
        .catch(() => {
          finishCrossfadeRef.current = null;
          setIsCrossfading(false);
        });
    },
    [ensureAudioGraph, getDeckAudio, getInactiveDeck, recordPlay, setQueueIndex]
  );

  const playQueue = useCallback(
    (tracks: MusicTrackDTO[], startIndex = 0) => {
      if (tracks.length === 0) return;
      const safeIndex = Math.max(0, Math.min(tracks.length - 1, startIndex));
      setQueue(tracks);
      setQueueIndex(safeIndex);
      setIsMinimized(false);
      startPlayback(tracks[safeIndex]);
    },
    [setQueue, setQueueIndex, startPlayback]
  );

  const pausePlayback = useCallback(() => {
    cancelCrossfade();
    cancelPendingSoftPause();
    const deck = activeDeckRef.current;
    const audio = getDeckAudio(deck);
    if (!audio) return;
    if (audio.paused) {
      setIsPlaying(false);
      return;
    }
    const graph = graphRef.current;
    if (effects.audioEffectsRef.current.softFade && graph?.isAttached) {
      graph.setDeckGain(deck, 0.001, 0.16);
      setIsPlaying(false);
      softPauseTimeoutRef.current = window.setTimeout(() => {
        softPauseTimeoutRef.current = null;
        if (!audio.paused) {
          audio.pause();
        }
        graph.setDeckGain(deck, 1, 0);
      }, 170);
      return;
    }
    audio.pause();
    setIsPlaying(false);
  }, [
    cancelCrossfade,
    cancelPendingSoftPause,
    effects.audioEffectsRef,
    getDeckAudio,
  ]);

  const resumePlayback = useCallback(() => {
    cancelPendingSoftPause();
    const deck = activeDeckRef.current;
    const audio = getDeckAudio(deck);
    const track = currentTrackRef.current;
    if (!audio || !track) return;
    if (!audio.src) {
      startPlayback(track);
      return;
    }
    const graph = ensureAudioGraph();
    if (graph?.isAttached) {
      if (effects.audioEffectsRef.current.softFade) {
        graph.setDeckGain(deck, 0.01, 0);
        graph.setDeckGain(deck, 1, 0.18);
      } else {
        graph.setDeckGain(deck, 1, 0);
      }
    }
    if (audio.paused) {
      void audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {
          toast.error("Lecture audio refusée par le navigateur.");
        });
    } else {
      setIsPlaying(true);
    }
  }, [
    cancelPendingSoftPause,
    effects.audioEffectsRef,
    ensureAudioGraph,
    getDeckAudio,
    startPlayback,
  ]);

  const playTrack = useCallback(
    (track: MusicTrackDTO, explicitQueue?: MusicTrackDTO[]) => {
      const activeAudio = getActiveAudio();
      if (currentTrackRef.current?.id === track.id && activeAudio?.src) {
        if (activeAudio.paused || softPauseTimeoutRef.current !== null) {
          resumePlayback();
        } else {
          pausePlayback();
        }
        return;
      }
      const nextQueue =
        explicitQueue && explicitQueue.length > 0 ? explicitQueue : [track];
      const idx = nextQueue.findIndex((t) => t.id === track.id);
      playQueue(nextQueue, idx >= 0 ? idx : 0);
    },
    [getActiveAudio, pausePlayback, playQueue, resumePlayback]
  );

  const nextTrack = useCallback(() => {
    const candidate = resolveNextCandidate();
    if (!candidate) {
      setIsPlaying(false);
      return;
    }
    setQueueIndex(candidate.index);
    startPlayback(candidate.track);
  }, [resolveNextCandidate, setQueueIndex, startPlayback]);

  const previousTrack = useCallback(() => {
    const audio = getActiveAudio();
    if (audio && audio.currentTime > 3) {
      cancelCrossfade();
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    const list = queueRef.current;
    if (list.length === 0) return;
    let prevIdx = queueIndexRef.current - 1;
    if (prevIdx < 0) {
      prevIdx = repeatModeRef.current === "all" ? list.length - 1 : 0;
    }
    setQueueIndex(prevIdx);
    startPlayback(list[prevIdx]);
  }, [
    cancelCrossfade,
    getActiveAudio,
    queueIndexRef,
    queueRef,
    repeatModeRef,
    setQueueIndex,
    startPlayback,
  ]);

  const togglePlay = useCallback(() => {
    const audio = getActiveAudio();
    const track = currentTrackRef.current;
    if (!audio || !track) return;
    if (!audio.src) {
      startPlayback(track);
      return;
    }
    if (audio.paused || softPauseTimeoutRef.current !== null) {
      resumePlayback();
    } else {
      pausePlayback();
    }
  }, [getActiveAudio, pausePlayback, resumePlayback, startPlayback]);

  const seek = useCallback(
    (seconds: number) => {
      cancelCrossfade();
      const audio = getActiveAudio();
      if (!audio || !Number.isFinite(seconds)) return;
      const bounded = Math.max(
        0,
        Math.min(audio.duration || duration || seconds, seconds)
      );
      audio.currentTime = bounded;
      setCurrentTime(bounded);
    },
    [cancelCrossfade, duration, getActiveAudio]
  );

  const setVolume = useCallback((val: number) => {
    const bounded = Math.max(0, Math.min(1, val));
    setVolumeState(bounded);
    setIsMuted(bounded === 0);
    const graph = graphRef.current;
    if (graph?.isAttached) {
      graph.setMasterVolume(bounded, bounded === 0);
    } else {
      for (const el of [audioARef.current, audioBRef.current]) {
        if (el) {
          el.volume = bounded;
          el.muted = bounded === 0;
        }
      }
    }
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      const graph = graphRef.current;
      if (graph?.isAttached) {
        graph.setMasterVolume(volumeRef.current, next);
      } else {
        for (const el of [audioARef.current, audioBRef.current]) {
          if (el) el.muted = next;
        }
      }
      return next;
    });
  }, []);

  const readFrequencyData = useCallback(
    (target: Uint8Array<ArrayBuffer>) =>
      graphRef.current?.readFrequencyData(target) ?? false,
    []
  );

  const readWaveformData = useCallback(
    (target: Uint8Array<ArrayBuffer>) =>
      graphRef.current?.readWaveformData(target) ?? false,
    []
  );

  const clearQueue = useCallback(() => {
    cancelCrossfade();
    const active = currentTrackRef.current;
    if (active) {
      setQueue([active]);
      setQueueIndex(0);
    } else {
      setQueue([]);
      setQueueIndex(0);
    }
  }, [cancelCrossfade, setQueue, setQueueIndex]);

  const closePlayer = useCallback(() => {
    cancelPendingSoftPause();
    cancelCrossfade();
    for (const audio of [audioARef.current, audioBRef.current]) {
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
    }
    setIsPlaying(false);
    setCurrentTrack(null);
    setQueue([]);
    setQueueIndex(0);
    setCurrentTime(0);
    setDuration(0);
    setQueueOpen(false);
    setNowPlayingOpen(false);
  }, [cancelCrossfade, cancelPendingSoftPause, setQueue, setQueueIndex]);

  const setPlaybackRate = useCallback((rate: MusicPlaybackRate) => {
    setPlaybackRateState(rate);
  }, []);

  const sleepTimer = useSleepTimer({ pausePlayback });

  useEffect(() => {
    const graph = graphRef.current;
    if (graph?.isAttached) {
      graph.setMasterVolume(volume, isMuted);
      graph.applyEffects(effects.audioEffects);
    } else {
      for (const audio of [audioARef.current, audioBRef.current]) {
        if (!audio) continue;
        audio.volume = volume;
        audio.muted = isMuted;
      }
    }
    for (const audio of [audioARef.current, audioBRef.current]) {
      if (audio) {
        audio.playbackRate = playbackRate;
      }
    }
  }, [effects.audioEffects, isMuted, playbackRate, volume]);

  const clearAbLoop = useCallback(() => {
    setAbLoop({ end: null, start: null });
  }, []);

  const setLoopPointA = useCallback(() => {
    const audio = getActiveAudio();
    if (!audio) return;
    const t = Math.max(0, audio.currentTime);
    setAbLoop((prev) => ({
      end: prev.end !== null && prev.end > t + 0.5 ? prev.end : null,
      start: t,
    }));
    toast.info(`Point A défini à ${Math.floor(t)} s.`);
  }, [getActiveAudio]);

  const setLoopPointB = useCallback(() => {
    const audio = getActiveAudio();
    if (!audio) return;
    const t = Math.max(0, audio.currentTime);
    const current = abLoopRef.current;
    if (current.start !== null && current.end !== null) {
      setAbLoop({ end: null, start: null });
      toast.info("Boucle A-B désactivée.");
      return;
    }
    if (current.start === null) {
      setAbLoop({ end: null, start: t });
      toast.info(`Point A défini à ${Math.floor(t)} s.`);
      return;
    }
    if (t <= current.start + 0.5) {
      toast.info("Le point B doit être après le point A.");
      return;
    }
    setAbLoop({ end: t, start: current.start });
    toast.success("Boucle A-B activée.");
  }, [getActiveAudio]);

  usePlayerSystemIntegrations({
    cancelSleepTimer: sleepTimer.cancelSleepTimer,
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
    setAudioEffects: effects.setAudioEffects,
    setFullscreenOpen,
    setLoopPointA,
    setLoopPointB,
    setPlaybackRate,
    setQueue,
    setRepeatModeValue,
    setShuffleValue,
    setSleepEndOfTrack: sleepTimer.setSleepEndOfTrack,
    setSleepTimerMinutes: sleepTimer.setSleepTimerMinutes,
    toggleFavorite: favorites.toggleFavorite,
    toggleMute,
    togglePlay,
    toggleShuffle,
  });

  const handleDeckTimeUpdate = useCallback(
    (deck: MusicDeckId, el: HTMLAudioElement) => {
      if (deck !== activeDeckRef.current) return;
      const loop = abLoopRef.current;
      if (
        loop.start !== null &&
        loop.end !== null &&
        el.currentTime >= loop.end
      ) {
        el.currentTime = loop.start;
        setCurrentTime(loop.start);
        return;
      }
      setCurrentTime(el.currentTime);

      const cfSec = effects.audioEffectsRef.current.crossfadeSeconds;
      if (
        cfSec <= 0 ||
        crossfadeIntervalRef.current !== null ||
        sleepTimer.sleepTimerModeRef.current === "end_of_track"
      ) {
        return;
      }
      const total = el.duration;
      if (!Number.isFinite(total) || total <= cfSec + 2) {
        return;
      }
      const remaining = total - el.currentTime;
      if (remaining > 0.25 && remaining <= cfSec) {
        const candidate = resolveNextCandidate();
        if (candidate) {
          beginCrossfadeTo(candidate, remaining);
        }
      }
    },
    [
      beginCrossfadeTo,
      effects.audioEffectsRef,
      resolveNextCandidate,
      sleepTimer.sleepTimerModeRef,
    ]
  );

  const handleDeckEnded = useCallback(
    (deck: MusicDeckId) => {
      if (deck !== activeDeckRef.current) return;
      if (finishCrossfadeRef.current) {
        finishCrossfadeRef.current();
        return;
      }
      if (currentTrackRef.current) {
        recordPlay(currentTrackRef.current.id, true);
      }
      if (sleepTimer.sleepTimerModeRef.current === "end_of_track") {
        setIsPlaying(false);
        sleepTimer.cancelSleepTimer();
        toast.info("Fin de la piste — minuterie de veille appliquée.");
        return;
      }
      nextTrack();
    },
    [
      nextTrack,
      recordPlay,
      sleepTimer.cancelSleepTimer,
      sleepTimer.sleepTimerModeRef,
    ]
  );

  const value = useMemo<MusicPlayerContextValue>(
    () => ({
      abLoop,
      animatedCovers,
      applyEqPreset: effects.applyEqPreset,
      applyFavoriteChanges: favorites.applyFavoriteChanges,
      audioEffects: effects.audioEffects,
      cancelSleepTimer: sleepTimer.cancelSleepTimer,
      clearAbLoop,
      clearQueue,
      closePlayer,
      currentTime,
      currentTrack,
      cycleRepeatMode,
      duration,
      enqueueNext,
      enqueueNextTracks,
      enqueueTrack,
      enqueueTracks,
      favoriteIds: favorites.favoriteIds,
      fullscreenOpen,
      isBuffering,
      isCrossfading,
      isMinimized,
      isMuted,
      isPlaying,
      isShuffle,
      nextTrack,
      nowPlayingOpen,
      pausePlayback,
      playbackRate,
      playQueue,
      playTrack,
      previousTrack,
      queue,
      queueIndex,
      queueOpen,
      readFrequencyData,
      readWaveformData,
      registerFavoriteStates: favorites.registerFavoriteStates,
      removeFromQueue,
      repeatMode,
      resetAudioEffects: effects.resetAudioEffects,
      resumePlayback,
      seek,
      setAnimatedCovers,
      setAudioEffects: effects.setAudioEffects,
      setCrossfadeSeconds: effects.setCrossfadeSeconds,
      setEqBand: effects.setEqBand,
      setFullscreenOpen,
      setIsMinimized,
      setLoopPointA,
      setLoopPointB,
      setNormalizeVolume: effects.setNormalizeVolume,
      setNowPlayingOpen,
      setPlaybackRate,
      setQueueOpen,
      setRepeatMode: setRepeatModeValue,
      setShuffle: setShuffleValue,
      setSleepEndOfTrack: sleepTimer.setSleepEndOfTrack,
      setSleepTimerMinutes: sleepTimer.setSleepTimerMinutes,
      setSoftFade: effects.setSoftFade,
      setSpatialMode: effects.setSpatialMode,
      setVisualizerMode: effects.setVisualizerMode,
      setVolume,
      sleepTimerMode: sleepTimer.sleepTimerMode,
      sleepTimerRemainingSec: sleepTimer.sleepTimerRemainingSec,
      toggleFavorite: favorites.toggleFavorite,
      toggleMute,
      togglePlay,
      toggleShuffle,
      volume,
    }),
    [
      abLoop,
      animatedCovers,
      clearAbLoop,
      clearQueue,
      closePlayer,
      currentTime,
      currentTrack,
      cycleRepeatMode,
      duration,
      effects,
      enqueueNext,
      enqueueNextTracks,
      enqueueTrack,
      enqueueTracks,
      favorites,
      fullscreenOpen,
      isBuffering,
      isCrossfading,
      isMinimized,
      isMuted,
      isPlaying,
      isShuffle,
      nextTrack,
      nowPlayingOpen,
      pausePlayback,
      playbackRate,
      playQueue,
      playTrack,
      previousTrack,
      queue,
      queueIndex,
      queueOpen,
      readFrequencyData,
      readWaveformData,
      removeFromQueue,
      repeatMode,
      resumePlayback,
      seek,
      setLoopPointA,
      setLoopPointB,
      setPlaybackRate,
      setRepeatModeValue,
      setShuffleValue,
      setVolume,
      sleepTimer,
      toggleMute,
      togglePlay,
      toggleShuffle,
      volume,
    ]
  );

  return (
    <MusicPlayerContext.Provider value={value}>
      {(["A", "B"] as const).map((deck) => (
        <audio
          aria-hidden="true"
          className="hidden"
          crossOrigin="anonymous"
          key={deck}
          onEnded={() => handleDeckEnded(deck)}
          onError={() => {
            if (deck !== activeDeckRef.current) return;
            setIsPlaying(false);
            setIsBuffering(false);
          }}
          onLoadedMetadata={(e) => {
            if (deck !== activeDeckRef.current) return;
            const el = e.currentTarget;
            el.playbackRate = playbackRateRef.current;
            if (Number.isFinite(el.duration) && el.duration > 0) {
              setDuration(el.duration);
            }
          }}
          onPause={() => {
            if (deck !== activeDeckRef.current) return;
            if (softPauseTimeoutRef.current !== null) return;
            setIsPlaying(false);
          }}
          onPlay={() => {
            if (deck !== activeDeckRef.current) return;
            setIsPlaying(true);
            setIsBuffering(false);
          }}
          onTimeUpdate={(e) => handleDeckTimeUpdate(deck, e.currentTarget)}
          onWaiting={() => {
            if (deck !== activeDeckRef.current) return;
            setIsBuffering(true);
          }}
          preload="metadata"
          ref={deck === "A" ? audioARef : audioBRef}
        />
      ))}
      {nextPreloadSrc ? (
        <audio
          aria-hidden="true"
          className="hidden"
          preload="metadata"
          src={nextPreloadSrc}
        />
      ) : null}
      {children}
    </MusicPlayerContext.Provider>
  );
}

export function useMusicPlayer(): MusicPlayerContextValue {
  const ctx = useContext(MusicPlayerContext);
  if (!ctx) {
    throw new Error(
      "useMusicPlayer doit être utilisé à l'intérieur de MusicPlayerProvider."
    );
  }
  return ctx;
}
