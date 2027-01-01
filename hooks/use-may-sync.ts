"use client";

import { useEffect, useRef } from "react";
import { useIdle, usePageVisible } from "@/hooks/use-idle";

export type MaySyncEvent = {
  payload?: Record<string, unknown>;
  timestamp?: string;
  type:
    | "message_created"
    | "message_updated"
    | "message_deleted"
    | "reaction_updated"
    | "pin_updated"
    | "approval_updated"
    | "status_updated"
    | "settings_updated"
    | "quota_updated"
    | "briefing_updated"
    | "briefing_ready"
    | "computer_step"
    | "computer_queue"
    | "computer_incident";
};

const ACTIVE_POLL_INTERVAL_MS = 120_000;
const BUSY_POLL_INTERVAL_MS = 15_000;

/**
 * Synchronisation adaptative du fil May optimisée pour Vercel Fluid Compute :
 * - Remplace le flux SSE permanent (`/api/may/events`, 55 s en boucle + Redis
 *   dupliqué par onglet) par un polling espacé et conditionnel.
 * - Pause totale quand l'onglet est masqué ou que l'utilisateur est inactif
 *   (> 10 min via `useIdle`).
 * - Intervalle de 60 s au repos, 15 s uniquement lorsqu'une tâche VM ou
 *   d'arrière-plan est en cours (`busy = true`).
 * - Rafraîchissement immédiat au retour sur l'onglet.
 */
export function useMaySync(params: {
  busy?: boolean;
  enabled: boolean;
  onEvent?: (event: MaySyncEvent) => void;
  onFallbackPoll: () => void;
}) {
  const isVisible = usePageVisible();
  const isIdle = useIdle();
  const onPollRef = useRef(params.onFallbackPoll);
  onPollRef.current = params.onFallbackPoll;
  const wasActiveRef = useRef(isVisible && !isIdle);

  useEffect(() => {
    if (!params.enabled || typeof window === "undefined") {
      return;
    }

    const active = isVisible && !isIdle;
    if (!wasActiveRef.current && active) {
      onPollRef.current();
    }
    wasActiveRef.current = active;

    if (!active) {
      return;
    }

    const intervalMs = params.busy
      ? BUSY_POLL_INTERVAL_MS
      : ACTIVE_POLL_INTERVAL_MS;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        onPollRef.current();
      }
    }, intervalMs);

    return () => {
      window.clearInterval(timer);
    };
  }, [isIdle, isVisible, params.busy, params.enabled]);
}
