"use client";

import { useEffect, useRef } from "react";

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

/**
 * Synchronisation multi-appareils du fil May :
 * - Ouvre un flux SSE `/api/may/events` adossé à Redis Pub/Sub lorsque l'onglet
 *   est visible.
 * - Bascule automatiquement sur un repli polling adaptatif si le flux SSE
 *   tombe (reconnexion ou environnement sans Redis).
 */
export function useMaySync(params: {
  enabled: boolean;
  onEvent: (event: MaySyncEvent) => void;
  onFallbackPoll: () => void;
}) {
  const onEventRef = useRef(params.onEvent);
  onEventRef.current = params.onEvent;
  const onPollRef = useRef(params.onFallbackPoll);
  onPollRef.current = params.onFallbackPoll;

  useEffect(() => {
    if (!params.enabled || typeof window === "undefined") {
      return;
    }

    let closed = false;
    let source: EventSource | null = null;
    let fallbackTimer: ReturnType<typeof setInterval> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const startFallbackPoll = () => {
      if (fallbackTimer) return;
      fallbackTimer = setInterval(() => {
        if (!document.hidden) {
          onPollRef.current();
        }
      }, 15_000);
    };

    const stopFallbackPoll = () => {
      if (fallbackTimer) {
        clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
    };

    const connect = () => {
      if (closed || document.hidden) return;
      try {
        source = new EventSource("/api/may/events");
        source.addEventListener("connected", () => {
          stopFallbackPoll();
        });
        source.addEventListener("may", (rawEvent) => {
          try {
            const parsed = JSON.parse(
              (rawEvent as MessageEvent<string>).data
            ) as MaySyncEvent;
            if (parsed && typeof parsed.type === "string") {
              onEventRef.current(parsed);
            }
          } catch {
            // Événement ignoré
          }
        });
        source.onerror = () => {
          source?.close();
          source = null;
          startFallbackPoll();
          if (!closed && !reconnectTimer) {
            reconnectTimer = setTimeout(() => {
              reconnectTimer = null;
              connect();
            }, 8000);
          }
        };
      } catch {
        startFallbackPoll();
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        source?.close();
        source = null;
        stopFallbackPoll();
      } else {
        onPollRef.current();
        connect();
      }
    };

    connect();
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      source?.close();
      stopFallbackPoll();
      if (reconnectTimer) clearTimeout(reconnectTimer);
    };
  }, [params.enabled]);
}
