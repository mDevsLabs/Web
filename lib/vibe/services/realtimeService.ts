/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — REALTIME CLIENT (src/services/realtimeService.ts)
 * Polling adaptatif ultra-court (`GET /v1/realtime/poll`, 1 requête SQL) :
 * remplace la boucle SSE permanente de 55 s afin de libérer Vercel Fluid
 * Compute tout en conservant les mêmes événements et garanties côté interface.
 *
 * Les événements serveur sont rediffusés de deux façons découplées :
 *  - window CustomEvent 'vibe:realtime' (detail: { type, payload }) — générique
 *  - window CustomEvent 'vibe:realtime_unread' (badges) et
 *    'vibe:notification_received' (compat avec l'existant), ou via on(handler)
 * ============================================================================
 */
import { API_BASE } from "@/lib/vibe/services/api";

export type RealtimePayload = Record<string, unknown>;
export type RealtimeHandler = (
  type: string,
  payload: RealtimePayload | null
) => void;

type PollResponse = {
  events?: Array<{ id: number; payload: unknown; type: string }>;
  notifications?: Array<Record<string, unknown> & { id?: unknown }>;
  server_time?: string;
  unread_counts?: {
    unread_messages?: number;
    unread_notifications?: number;
  };
};

const ACTIVE_MESSAGES_POLL_MS = 6000;
const IDLE_MESSAGES_POLL_MS = 15_000;
const DEFAULT_POLL_MS = 30_000;
const IDLE_DEFAULT_POLL_MS = 60_000;
const IDLE_THRESHOLD_MS = 90_000;
const MAX_ERROR_BACKOFF_MS = 60_000;
const MAX_SEEN_NOTIFICATIONS = 200;

class RealtimeClient {
  private readonly handlers = new Set<RealtimeHandler>();
  private readonly stateListeners = new Set<(connected: boolean) => void>();
  private readonly seenNotificationIds = new Set<string>();
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private activeController: AbortController | null = null;
  private currentToken: string | null = null;
  private manuallyStopped = false;
  private connected = false;
  private visibilityListenerAttached = false;
  private lastEventId = 0;
  private notifSince: string | null = null;
  private lastActivityAt = Date.now();
  private errorBackoffMs = 4000;

  private readonly handleVisibilityChange = () => {
    if (typeof document === "undefined") {
      return;
    }
    if (document.hidden) {
      this.pause();
      return;
    }
    if (!this.manuallyStopped && this.currentToken) {
      this.errorBackoffMs = 4000;
      this.lastActivityAt = Date.now();
      this.scheduleNextPoll(150);
    }
  };

  /**
   * Démarre (ou réutilise) la synchronisation adaptative. Idempotent.
   */
  start(sessionKey = "cookie-session") {
    if (!sessionKey || typeof window === "undefined") {
      return;
    }
    if (this.currentToken === sessionKey && !this.manuallyStopped) {
      return;
    }
    this.pause();
    this.currentToken = sessionKey;
    this.manuallyStopped = false;
    this.errorBackoffMs = 4000;
    this.lastActivityAt = Date.now();
    this.attachVisibilityListener();
    if (typeof document !== "undefined" && document.hidden) {
      return;
    }
    this.scheduleNextPoll(0);
  }

  /** Arrête la synchronisation (déconnexion). */
  stop() {
    this.manuallyStopped = true;
    this.detachVisibilityListener();
    this.pause();
    this.currentToken = null;
    this.lastEventId = 0;
    this.notifSince = null;
    this.seenNotificationIds.clear();
    this.errorBackoffMs = 4000;
  }

  /** Reset complet sans désabonner les composants montés. */
  reset() {
    this.stop();
  }

  /** Abonnement programmatique — renvoie une fonction de désabonnement. */
  on(handler: RealtimeHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  /** Abonnement aux changements d'état de connexion temps réel. */
  onStateChange(listener: (connected: boolean) => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  get isConnected(): boolean {
    return this.connected;
  }

  private setConnected(next: boolean) {
    if (this.connected === next) {
      return;
    }
    this.connected = next;
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("vibe:realtime_state", { detail: { connected: next } })
      );
    }
    for (const listener of this.stateListeners) {
      try {
        listener(next);
      } catch {}
    }
  }

  private attachVisibilityListener() {
    if (this.visibilityListenerAttached || typeof document === "undefined") {
      return;
    }
    document.addEventListener("visibilitychange", this.handleVisibilityChange);
    this.visibilityListenerAttached = true;
  }

  private detachVisibilityListener() {
    if (!this.visibilityListenerAttached || typeof document === "undefined") {
      return;
    }
    document.removeEventListener(
      "visibilitychange",
      this.handleVisibilityChange
    );
    this.visibilityListenerAttached = false;
  }

  private pause() {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.activeController) {
      this.activeController.abort();
      this.activeController = null;
    }
    this.setConnected(false);
  }

  private computeNextDelayMs(): number {
    const isMessagesPage =
      typeof window !== "undefined" &&
      window.location.pathname.includes("/vibe/messages");
    const idleMs = Date.now() - this.lastActivityAt;
    if (isMessagesPage) {
      return idleMs < IDLE_THRESHOLD_MS
        ? ACTIVE_MESSAGES_POLL_MS
        : IDLE_MESSAGES_POLL_MS;
    }
    return idleMs < IDLE_THRESHOLD_MS ? DEFAULT_POLL_MS : IDLE_DEFAULT_POLL_MS;
  }

  private scheduleNextPoll(delayMs: number) {
    if (this.manuallyStopped || !this.currentToken) {
      return;
    }
    if (typeof document !== "undefined" && document.hidden) {
      return;
    }
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
    }
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      void this.pollOnce();
    }, delayMs);
  }

  private async pollOnce(): Promise<void> {
    if (this.manuallyStopped || !this.currentToken) {
      return;
    }
    if (typeof document !== "undefined" && document.hidden) {
      return;
    }

    const controller = new AbortController();
    this.activeController = controller;

    try {
      const params = new URLSearchParams();
      if (this.lastEventId > 0) {
        params.set("last_event_id", String(this.lastEventId));
      }
      if (this.notifSince) {
        params.set("notif_since", this.notifSince);
      }
      const queryString = params.toString();
      const url = `${API_BASE}/v1/realtime/poll${queryString ? `?${queryString}` : ""}`;
      const response = await fetch(url, {
        cache: "no-store",
        credentials: "include",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });

      if (response.status === 401) {
        this.setConnected(false);
        return;
      }
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = (await response.json()) as PollResponse;
      this.errorBackoffMs = 4000;
      this.setConnected(true);

      let hadNewActivity = false;

      if (Array.isArray(data.events)) {
        for (const ev of data.events) {
          const evId = Number(ev.id || 0);
          if (evId > this.lastEventId) {
            this.lastEventId = evId;
          }
          if (ev.type) {
            hadNewActivity = true;
            this.dispatch(ev.type, ev.payload ?? {});
          }
        }
      }

      if (Array.isArray(data.notifications)) {
        for (const notif of data.notifications) {
          const notifId = String(notif.id ?? "");
          if (notifId && this.seenNotificationIds.has(notifId)) {
            continue;
          }
          if (notifId) {
            this.seenNotificationIds.add(notifId);
            if (this.seenNotificationIds.size > MAX_SEEN_NOTIFICATIONS) {
              const oldest = this.seenNotificationIds.values().next().value;
              if (oldest !== undefined) {
                this.seenNotificationIds.delete(oldest);
              }
            }
          }
          hadNewActivity = true;
          this.dispatch("notification", notif);
        }
      }

      if (data.unread_counts) {
        this.dispatch("unread_counts", data.unread_counts);
      }

      if (typeof data.server_time === "string" && data.server_time) {
        this.notifSince = data.server_time;
      }

      if (hadNewActivity) {
        this.lastActivityAt = Date.now();
      }

      this.scheduleNextPoll(this.computeNextDelayMs());
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") {
        return;
      }
      this.setConnected(false);
      if (this.manuallyStopped) {
        return;
      }
      const delay = this.errorBackoffMs;
      this.errorBackoffMs = Math.min(
        this.errorBackoffMs * 2,
        MAX_ERROR_BACKOFF_MS
      );
      this.scheduleNextPoll(delay);
    } finally {
      if (this.activeController === controller) {
        this.activeController = null;
      }
    }
  }

  private dispatch(type: string, payload: unknown) {
    if (type === "ping" || type === "connected") return;
    if (typeof window !== "undefined") {
      if (type === "unread_counts") {
        window.dispatchEvent(
          new CustomEvent("vibe:realtime_unread", { detail: payload })
        );
      } else if (type === "notification") {
        window.dispatchEvent(
          new CustomEvent("vibe:notification_received", { detail: payload })
        );
      }
      window.dispatchEvent(
        new CustomEvent("vibe:realtime", { detail: { payload, type } })
      );
    }
    const record: RealtimePayload | null =
      typeof payload === "object" && payload !== null && !Array.isArray(payload)
        ? (payload as RealtimePayload)
        : null;
    this.handlers.forEach((h) => {
      try {
        h(type, record);
      } catch {}
    });
  }
}

export const RealtimeService = new RealtimeClient();
