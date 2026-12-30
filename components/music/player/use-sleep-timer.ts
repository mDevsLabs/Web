"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { SleepTimerMode } from "./types";

/**
 * Minuterie de veille du lecteur mAI Music (compte à rebours en minutes ou
 * arrêt automatique en fin de piste).
 */
export function useSleepTimer({
  pausePlayback,
}: {
  pausePlayback: () => void;
}) {
  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>("off");
  const [sleepTimerEndsAt, setSleepTimerEndsAt] = useState<number | null>(null);
  const [sleepTimerRemainingSec, setSleepTimerRemainingSec] = useState<
    number | null
  >(null);

  const sleepTimerModeRef = useRef<SleepTimerMode>(sleepTimerMode);
  sleepTimerModeRef.current = sleepTimerMode;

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
        pausePlayback();
        setSleepTimerMode("off");
        setSleepTimerEndsAt(null);
        setSleepTimerRemainingSec(null);
        toast.info("Minuterie de veille écoulée — lecture mise en pause.");
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [pausePlayback, sleepTimerEndsAt, sleepTimerMode]);

  return {
    cancelSleepTimer,
    setSleepEndOfTrack,
    setSleepTimerMinutes,
    sleepTimerMode,
    sleepTimerModeRef,
    sleepTimerRemainingSec,
  };
}
