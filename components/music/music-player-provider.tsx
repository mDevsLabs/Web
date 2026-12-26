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
  MAI_MUSIC_PLAYER_EVENT,
  type MaiMusicPlayerCommandDetail,
  MUSIC_PLAYBACK_RATES,
  type MusicPlaybackRate,
  type MusicRepeatMode,
  type MusicTrackDTO,
} from "@/lib/music/types";

const STORAGE_KEY = "mai.music-player.v1";

type PersistedPlayerState = {
  animatedCovers: boolean;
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
  animatedCovers: boolean;
  applyFavoriteChanges: (
    changes: readonly { favorite: boolean; trackId: string }[]
  ) => void;
  cancelSleepTimer: () => void;
  clearQueue: () => void;
  closePlayer: () => void;
  currentTime: number;
  currentTrack: MusicTrackDTO | null;
  cycleRepeatMode: () => void;
  duration: number;
  enqueueNext: (track: MusicTrackDTO) => void;
  enqueueTrack: (track: MusicTrackDTO) => void;
  favoriteIds: ReadonlySet<string>;
  isBuffering: boolean;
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
  registerFavoriteStates: (tracks: readonly MusicTrackDTO[]) => void;
  removeFromQueue: (index: number) => void;
  repeatMode: MusicRepeatMode;
  resumePlayback: () => void;
  seek: (seconds: number) => void;
  setAnimatedCovers: (value: boolean) => void;
  setIsMinimized: (value: boolean) => void;
  setNowPlayingOpen: (value: boolean) => void;
  setPlaybackRate: (rate: MusicPlaybackRate) => void;
  setQueueOpen: (value: boolean) => void;
  setRepeatMode: (mode: MusicRepeatMode) => void;
  setShuffle: (value: boolean) => void;
  setSleepEndOfTrack: () => void;
  setSleepTimerMinutes: (minutes: number) => void;
  setVolume: (value: number) => void;
  sleepTimerMode: SleepTimerMode;
  sleepTimerRemainingSec: number | null;
  toggleFavorite: (trackId: string) => Promise<void>;
  toggleMute: () => void;
  togglePlay: () => void;
  toggleShuffle: () => void;
  volume: number;
};

const MusicPlayerContext = createContext<MusicPlayerContextValue | null>(null);

function readPersistedState(): PersistedPlayerState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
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

/**
 * Fournisseur audio global de mAI Music, monté dans `app/layout.tsx` afin que
 * la lecture se poursuive sans interruption pendant la navigation dans mAI
 * Chat, Agent, Plan, Vibe, Quizzly ou le Site officiel.
 */
export function MusicPlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [queue, setQueue] = useState<MusicTrackDTO[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [currentTrack, setCurrentTrack] = useState<MusicTrackDTO | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [repeatMode, setRepeatMode] = useState<MusicRepeatMode>("off");
  const [isShuffle, setIsShuffle] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState<MusicPlaybackRate>(1);
  const [animatedCovers, setAnimatedCovers] = useState(true);
  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>("off");
  const [sleepTimerEndsAt, setSleepTimerEndsAt] = useState<number | null>(null);
  const [sleepTimerRemainingSec, setSleepTimerRemainingSec] = useState<
    number | null
  >(null);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());

  const sleepTimerModeRef = useRef<SleepTimerMode>(sleepTimerMode);
  sleepTimerModeRef.current = sleepTimerMode;

  const hydratedRef = useRef(false);
  const reportedPlayRef = useRef<string | null>(null);
  const repeatModeRef = useRef<MusicRepeatMode>(repeatMode);
  repeatModeRef.current = repeatMode;
  const isShuffleRef = useRef<boolean>(isShuffle);
  isShuffleRef.current = isShuffle;
  const queueRef = useRef<MusicTrackDTO[]>(queue);
  queueRef.current = queue;
  const queueIndexRef = useRef<number>(queueIndex);
  queueIndexRef.current = queueIndex;
  const currentTrackRef = useRef<MusicTrackDTO | null>(currentTrack);
  currentTrackRef.current = currentTrack;

  // Hydratation silencieuse de la dernière session sans autoplay forcé.
  useEffect(() => {
    const restored = readPersistedState();
    hydratedRef.current = true;
    if (!restored) return;
    setQueue(restored.queue);
    setQueueIndex(restored.queueIndex);
    setCurrentTrack(restored.currentTrack);
    setVolumeState(restored.volume);
    setIsMuted(restored.isMuted);
    setRepeatMode(restored.repeatMode);
    setIsShuffle(restored.isShuffle);
    setPlaybackRateState(restored.playbackRate);
    setAnimatedCovers(restored.animatedCovers);
    if (restored.currentTrack) {
      setDuration(restored.currentTrack.durationSeconds || 0);
    }
  }, []);

  // Persistance légère de l'état lecteur
  useEffect(() => {
    if (!hydratedRef.current || typeof window === "undefined") return;
    try {
      const snapshot: PersistedPlayerState = {
        animatedCovers,
        currentTrack,
        isMuted,
        isShuffle,
        playbackRate,
        queue: queue.slice(0, 100),
        queueIndex,
        repeatMode,
        volume,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignorer quota localStorage éventuel.
    }
  }, [
    animatedCovers,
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
      const audio = audioRef.current;
      setCurrentTrack(track);
      setCurrentTime(0);
      setDuration(track.durationSeconds || 0);
      reportedPlayRef.current = null;
      if (!audio) return;
      if (audio.src !== new URL(track.audioSrc, window.location.origin).href) {
        audio.src = track.audioSrc;
      }
      audio.currentTime = 0;
      setIsBuffering(true);
      void audio
        .play()
        .then(() => {
          setIsPlaying(true);
          setIsBuffering(false);
          if (reportedPlayRef.current !== track.id) {
            reportedPlayRef.current = track.id;
            recordPlay(track.id, false);
          }
        })
        .catch(() => {
          setIsPlaying(false);
          setIsBuffering(false);
          toast.error("Impossible de lire cette piste audio.");
        });
    },
    [recordPlay]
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
    [startPlayback]
  );

  const playTrack = useCallback(
    (track: MusicTrackDTO, explicitQueue?: MusicTrackDTO[]) => {
      if (currentTrackRef.current?.id === track.id && audioRef.current?.src) {
        const audio = audioRef.current;
        if (audio.paused) {
          void audio.play().then(() => setIsPlaying(true));
        } else {
          audio.pause();
          setIsPlaying(false);
        }
        return;
      }
      const nextQueue =
        explicitQueue && explicitQueue.length > 0 ? explicitQueue : [track];
      const idx = nextQueue.findIndex((t) => t.id === track.id);
      playQueue(nextQueue, idx >= 0 ? idx : 0);
    },
    [playQueue]
  );

  const nextTrack = useCallback(() => {
    const list = queueRef.current;
    if (list.length === 0) return;
    if (repeatModeRef.current === "one" && currentTrackRef.current) {
      startPlayback(currentTrackRef.current);
      return;
    }
    let nextIdx: number;
    if (isShuffleRef.current && list.length > 1) {
      do {
        nextIdx = Math.floor(Math.random() * list.length);
      } while (nextIdx === queueIndexRef.current);
    } else {
      nextIdx = queueIndexRef.current + 1;
      if (nextIdx >= list.length) {
        if (repeatModeRef.current === "all") {
          nextIdx = 0;
        } else {
          setIsPlaying(false);
          return;
        }
      }
    }
    setQueueIndex(nextIdx);
    startPlayback(list[nextIdx]);
  }, [startPlayback]);

  const previousTrack = useCallback(() => {
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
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
  }, [startPlayback]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    const track = currentTrackRef.current;
    if (!audio || !track) return;
    if (!audio.src) {
      startPlayback(track);
      return;
    }
    if (audio.paused) {
      void audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {
          toast.error("Lecture audio refusée par le navigateur.");
        });
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [startPlayback]);

  const pausePlayback = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.paused) {
      audio.pause();
    }
    setIsPlaying(false);
  }, []);

  const resumePlayback = useCallback(() => {
    const audio = audioRef.current;
    const track = currentTrackRef.current;
    if (!audio || !track) return;
    if (!audio.src) {
      startPlayback(track);
      return;
    }
    if (audio.paused) {
      void audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {
          toast.error("Lecture audio refusée par le navigateur.");
        });
    }
  }, [startPlayback]);

  const seek = useCallback(
    (seconds: number) => {
      const audio = audioRef.current;
      if (!audio || !Number.isFinite(seconds)) return;
      const bounded = Math.max(
        0,
        Math.min(audio.duration || duration || seconds, seconds)
      );
      audio.currentTime = bounded;
      setCurrentTime(bounded);
    },
    [duration]
  );

  const setVolume = useCallback((val: number) => {
    const bounded = Math.max(0, Math.min(1, val));
    setVolumeState(bounded);
    setIsMuted(bounded === 0);
    if (audioRef.current) {
      audioRef.current.volume = bounded;
      audioRef.current.muted = bounded === 0;
    }
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (audioRef.current) {
        audioRef.current.muted = next;
      }
      return next;
    });
  }, []);

  const cycleRepeatMode = useCallback(() => {
    setRepeatMode((prev) =>
      prev === "off" ? "all" : prev === "all" ? "one" : "off"
    );
  }, []);

  const setRepeatModeValue = useCallback((mode: MusicRepeatMode) => {
    setRepeatMode(mode);
  }, []);

  const toggleShuffle = useCallback(() => {
    setIsShuffle((prev) => !prev);
  }, []);

  const setShuffleValue = useCallback((value: boolean) => {
    setIsShuffle(value);
  }, []);

  const enqueueTrack = useCallback((track: MusicTrackDTO) => {
    setQueue((prev) => {
      if (prev.length === 0) {
        return [track];
      }
      return [...prev, track];
    });
    toast.success(`« ${track.title} » ajouté à la file d'attente.`);
  }, []);

  const enqueueNext = useCallback((track: MusicTrackDTO) => {
    setQueue((prev) => {
      if (prev.length === 0) return [track];
      const copy = [...prev];
      copy.splice(queueIndexRef.current + 1, 0, track);
      return copy;
    });
    toast.success(`« ${track.title} » jouera ensuite.`);
  }, []);

  const removeFromQueue = useCallback((index: number) => {
    setQueue((prev) => {
      if (index < 0 || index >= prev.length) return prev;
      const next = prev.filter((_, idx) => idx !== index);
      if (index < queueIndexRef.current) {
        setQueueIndex((i) => Math.max(0, i - 1));
      }
      return next;
    });
  }, []);

  const clearQueue = useCallback(() => {
    const active = currentTrackRef.current;
    if (active) {
      setQueue([active]);
      setQueueIndex(0);
    } else {
      setQueue([]);
      setQueueIndex(0);
    }
  }, []);

  const closePlayer = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    setIsPlaying(false);
    setCurrentTrack(null);
    setQueue([]);
    setQueueIndex(0);
    setCurrentTime(0);
    setDuration(0);
    setQueueOpen(false);
  }, []);

  const applyFavoriteChanges = useCallback(
    (changes: readonly { favorite: boolean; trackId: string }[]) => {
      if (changes.length === 0) return;
      setFavoriteIds((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (const item of changes) {
          if (item.favorite && !next.has(item.trackId)) {
            next.add(item.trackId);
            changed = true;
          } else if (!item.favorite && next.has(item.trackId)) {
            next.delete(item.trackId);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
    []
  );

  const registerFavoriteStates = useCallback(
    (tracks: readonly MusicTrackDTO[]) => {
      setFavoriteIds((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (const t of tracks) {
          if (t.isFavorite === true && !next.has(t.id)) {
            next.add(t.id);
            changed = true;
          } else if (t.isFavorite === false && next.has(t.id)) {
            next.delete(t.id);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
    []
  );

  const toggleFavorite = useCallback(async (trackId: string) => {
    let nextState = true;
    setFavoriteIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) {
        next.delete(trackId);
        nextState = false;
      } else {
        next.add(trackId);
        nextState = true;
      }
      return next;
    });
    try {
      const res = await fetch("/api/music/favorites", {
        body: JSON.stringify({ favorite: nextState, trackId }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!res.ok) {
        throw new Error("favorite_failed");
      }
    } catch {
      setFavoriteIds((prev) => {
        const reverted = new Set(prev);
        if (nextState) reverted.delete(trackId);
        else reverted.add(trackId);
        return reverted;
      });
      toast.error("Impossible de mettre à jour ce favori.");
    }
  }, []);

  const setPlaybackRate = useCallback((rate: MusicPlaybackRate) => {
    setPlaybackRateState(rate);
  }, []);

  const cancelSleepTimer = useCallback(() => {
    setSleepTimerMode("off");
    setSleepTimerEndsAt(null);
    setSleepTimerRemainingSec(null);
  }, []);

  const setSleepTimerMinutes = useCallback((minutes: number) => {
    const safeMin = Math.max(1, Math.min(240, Math.round(minutes)));
    const endsAt = Date.now() + safeMin * 60_000;
    setSleepTimerMode("timer");
    setSleepTimerEndsAt(endsAt);
    setSleepTimerRemainingSec(safeMin * 60);
    toast.success(`Minuterie de veille réglée sur ${safeMin} min.`);
  }, []);

  const setSleepEndOfTrack = useCallback(() => {
    setSleepTimerMode("end_of_track");
    setSleepTimerEndsAt(null);
    setSleepTimerRemainingSec(null);
    toast.success("La lecture s'arrêtera à la fin de cette piste.");
  }, []);

  // Décompte de la minuterie de veille
  useEffect(() => {
    if (sleepTimerMode !== "timer" || sleepTimerEndsAt === null) {
      return;
    }
    const tick = () => {
      const remaining = Math.max(
        0,
        Math.ceil((sleepTimerEndsAt - Date.now()) / 1000)
      );
      setSleepTimerRemainingSec(remaining);
      if (remaining <= 0) {
        const audio = audioRef.current;
        if (audio && !audio.paused) {
          audio.pause();
        }
        setIsPlaying(false);
        setSleepTimerMode("off");
        setSleepTimerEndsAt(null);
        setSleepTimerRemainingSec(null);
        toast.info("Minuterie de veille écoulée — lecture mise en pause.");
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [sleepTimerEndsAt, sleepTimerMode]);

  // Synchronisation volume et vitesse de lecture sur l'élément <audio>
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
    audio.muted = isMuted;
    audio.playbackRate = playbackRate;
  }, [isMuted, playbackRate, volume]);

  // Raccourcis clavier globaux uniquement sur `/music*` (hors champs de saisie)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!window.location.pathname.startsWith("/music")) return;
      if (!currentTrackRef.current) return;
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
      if (event.code === "Space") {
        event.preventDefault();
        togglePlay();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        const audio = audioRef.current;
        if (audio) seek(Math.min(audio.duration || 0, audio.currentTime + 10));
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        const audio = audioRef.current;
        if (audio) seek(Math.max(0, audio.currentTime - 10));
      } else if (event.key.toLowerCase() === "m") {
        event.preventDefault();
        toggleMute();
      } else if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        toggleShuffle();
      } else if (event.key.toLowerCase() === "r") {
        event.preventDefault();
        cycleRepeatMode();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cycleRepeatMode, seek, toggleMute, togglePlay, toggleShuffle]);

  // Intégration MediaSession API (touches multimédia clavier / écran verrouillé)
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
        artist: currentTrack.artist,
        artwork: currentTrack.coverSrc
          ? [{ sizes: "512x512", src: currentTrack.coverSrc }]
          : [],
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

  // Écoute des commandes issues de l'outil IA `maiMusic` dans le Chat et du panneau mAI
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
    clearQueue,
    nextTrack,
    pausePlayback,
    playQueue,
    playTrack,
    previousTrack,
    resumePlayback,
    setRepeatModeValue,
    setShuffleValue,
  ]);

  const nextPreloadSrc = useMemo(() => {
    if (queue.length <= 1 || isShuffle) return null;
    const nextIdx = queueIndex + 1;
    const candidate =
      nextIdx < queue.length
        ? queue[nextIdx]
        : repeatMode === "all"
          ? queue[0]
          : null;
    return candidate && candidate.id !== currentTrack?.id
      ? candidate.audioSrc
      : null;
  }, [currentTrack?.id, isShuffle, queue, queueIndex, repeatMode]);

  const value = useMemo<MusicPlayerContextValue>(
    () => ({
      animatedCovers,
      applyFavoriteChanges,
      cancelSleepTimer,
      clearQueue,
      closePlayer,
      currentTime,
      currentTrack,
      cycleRepeatMode,
      duration,
      enqueueNext,
      enqueueTrack,
      favoriteIds,
      isBuffering,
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
      registerFavoriteStates,
      removeFromQueue,
      repeatMode,
      resumePlayback,
      seek,
      setAnimatedCovers,
      setIsMinimized,
      setNowPlayingOpen,
      setPlaybackRate,
      setQueueOpen,
      setRepeatMode: setRepeatModeValue,
      setShuffle: setShuffleValue,
      setSleepEndOfTrack,
      setSleepTimerMinutes,
      setVolume,
      sleepTimerMode,
      sleepTimerRemainingSec,
      toggleFavorite,
      toggleMute,
      togglePlay,
      toggleShuffle,
      volume,
    }),
    [
      animatedCovers,
      applyFavoriteChanges,
      cancelSleepTimer,
      clearQueue,
      closePlayer,
      currentTime,
      currentTrack,
      cycleRepeatMode,
      duration,
      enqueueNext,
      enqueueTrack,
      favoriteIds,
      isBuffering,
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
      registerFavoriteStates,
      removeFromQueue,
      repeatMode,
      resumePlayback,
      seek,
      setPlaybackRate,
      setRepeatModeValue,
      setShuffleValue,
      setSleepEndOfTrack,
      setSleepTimerMinutes,
      setVolume,
      sleepTimerMode,
      sleepTimerRemainingSec,
      toggleFavorite,
      toggleMute,
      togglePlay,
      toggleShuffle,
      volume,
    ]
  );

  return (
    <MusicPlayerContext.Provider value={value}>
      {/* Élément audio unique et persistant à travers toute l'application mAI */}
      <audio
        aria-hidden="true"
        className="hidden"
        onEnded={() => {
          if (currentTrackRef.current) {
            recordPlay(currentTrackRef.current.id, true);
          }
          if (sleepTimerModeRef.current === "end_of_track") {
            setIsPlaying(false);
            setSleepTimerMode("off");
            setSleepTimerEndsAt(null);
            setSleepTimerRemainingSec(null);
            toast.info("Fin de la piste — minuterie de veille appliquée.");
            return;
          }
          nextTrack();
        }}
        onError={() => {
          setIsPlaying(false);
          setIsBuffering(false);
        }}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          el.playbackRate = playbackRate;
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setDuration(el.duration);
          }
        }}
        onPause={() => setIsPlaying(false)}
        onPlay={() => {
          setIsPlaying(true);
          setIsBuffering(false);
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
        }}
        onWaiting={() => setIsBuffering(true)}
        preload="metadata"
        ref={audioRef}
      />
      {/* Préchargement discret des métadonnées de la piste suivante */}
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
