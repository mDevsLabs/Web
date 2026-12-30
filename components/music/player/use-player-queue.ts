"use client";

import type React from "react";
import { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { MusicRepeatMode, MusicTrackDTO } from "@/lib/music/types";

/**
 * État et opérations de la file d'attente, de la répétition et du mode
 * aléatoire du lecteur mAI Music.
 */
export function usePlayerQueue({
  currentTrack,
  currentTrackRef,
}: {
  currentTrack: MusicTrackDTO | null;
  currentTrackRef: React.RefObject<MusicTrackDTO | null>;
}) {
  const [queue, setQueue] = useState<MusicTrackDTO[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [repeatMode, setRepeatMode] = useState<MusicRepeatMode>("off");
  const [isShuffle, setIsShuffle] = useState(false);

  const repeatModeRef = useRef<MusicRepeatMode>(repeatMode);
  repeatModeRef.current = repeatMode;
  const isShuffleRef = useRef<boolean>(isShuffle);
  isShuffleRef.current = isShuffle;
  const queueRef = useRef<MusicTrackDTO[]>(queue);
  queueRef.current = queue;
  const queueIndexRef = useRef<number>(queueIndex);
  queueIndexRef.current = queueIndex;

  const resolveNextCandidate = useCallback((): {
    index: number;
    track: MusicTrackDTO;
  } | null => {
    const list = queueRef.current;
    if (list.length === 0) return null;
    if (repeatModeRef.current === "one" && currentTrackRef.current) {
      return { index: queueIndexRef.current, track: currentTrackRef.current };
    }
    if (isShuffleRef.current && list.length > 1) {
      let nextIdx = queueIndexRef.current;
      let attempts = 0;
      while (nextIdx === queueIndexRef.current && attempts < 8) {
        nextIdx = Math.floor(Math.random() * list.length);
        attempts += 1;
      }
      return { index: nextIdx, track: list[nextIdx] };
    }
    const nextIdx = queueIndexRef.current + 1;
    if (nextIdx < list.length) {
      return { index: nextIdx, track: list[nextIdx] };
    }
    if (repeatModeRef.current === "all" && list[0]) {
      return { index: 0, track: list[0] };
    }
    return null;
  }, [currentTrackRef]);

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
    setQueue((prev) => (prev.length === 0 ? [track] : [...prev, track]));
    toast.success(`« ${track.title} » ajouté à la file d'attente.`);
  }, []);

  const enqueueTracks = useCallback((tracks: readonly MusicTrackDTO[]) => {
    if (tracks.length === 0) return;
    setQueue((prev) => [...prev, ...tracks]);
    toast.success(
      `${tracks.length} titre${tracks.length > 1 ? "s" : ""} ajouté${tracks.length > 1 ? "s" : ""} à la file d'attente.`
    );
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

  const enqueueNextTracks = useCallback((tracks: readonly MusicTrackDTO[]) => {
    if (tracks.length === 0) return;
    setQueue((prev) => {
      if (prev.length === 0) return [...tracks];
      const copy = [...prev];
      copy.splice(queueIndexRef.current + 1, 0, ...tracks);
      return copy;
    });
    toast.success(
      `${tracks.length} titre${tracks.length > 1 ? "s" : ""} inséré${tracks.length > 1 ? "s" : ""} juste après la piste en cours.`
    );
  }, []);

  const removeFromQueue = useCallback((index: number) => {
    setQueue((prev) => {
      if (index < 0 || index >= prev.length) return prev;
      const next = prev.filter((_, idx) => idx !== index);
      // BUG-33 : gérer le retrait de la piste en cours (et éviter de sauter la suivante).
      if (index < queueIndexRef.current) {
        setQueueIndex((i) => Math.max(0, i - 1));
      } else if (index === queueIndexRef.current) {
        setQueueIndex((i) =>
          next.length === 0 ? 0 : Math.min(Math.max(0, i - 1), next.length - 1)
        );
      }
      return next;
    });
  }, []);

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

  return {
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
  };
}
