"use client";

import { useEffect, useRef, useState } from "react";

export const DEFAULT_IDLE_DELAY_MS = 600_000; // 10 minutes
const ACTIVITY_THROTTLE_MS = 1000;
const ACTIVITY_EVENTS = [
  "mousemove",
  "keydown",
  "scroll",
  "touchstart",
] as const;

/**
 * Indique si l'onglet est actuellement visible (`document.visibilityState === "visible"`).
 */
export function usePageVisible(): boolean {
  const [isVisible, setIsVisible] = useState<boolean>(() =>
    typeof document === "undefined"
      ? true
      : document.visibilityState === "visible"
  );

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    const sync = () => {
      setIsVisible(document.visibilityState === "visible");
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  return isVisible;
}

/**
 * Renvoie `true` lorsqu'aucune interaction utilisateur (souris, clavier,
 * défilement, tactile) n'a eu lieu depuis `delaiMs` millisecondes.
 * Limité en fréquence (throttle) et nettoie ses écouteurs au démontage.
 */
export function useIdle(delaiMs: number = DEFAULT_IDLE_DELAY_MS): boolean {
  const [isIdle, setIsIdle] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastActivityAtRef = useRef<number>(Date.now());
  const isIdleRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const delay = Math.max(0, delaiMs);
    const scheduleTimer = () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        isIdleRef.current = true;
        setIsIdle(true);
      }, delay);
    };

    const handleActivity = () => {
      const now = Date.now();
      if (
        !isIdleRef.current &&
        now - lastActivityAtRef.current < ACTIVITY_THROTTLE_MS
      ) {
        return;
      }
      lastActivityAtRef.current = now;
      if (isIdleRef.current) {
        isIdleRef.current = false;
        setIsIdle(false);
      }
      scheduleTimer();
    };

    lastActivityAtRef.current = Date.now();
    isIdleRef.current = false;
    setIsIdle(false);
    scheduleTimer();

    for (const eventName of ACTIVITY_EVENTS) {
      window.addEventListener(eventName, handleActivity, { passive: true });
    }

    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      for (const eventName of ACTIVITY_EVENTS) {
        window.removeEventListener(eventName, handleActivity);
      }
    };
  }, [delaiMs]);

  return isIdle;
}
