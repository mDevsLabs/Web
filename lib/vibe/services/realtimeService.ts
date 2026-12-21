/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — REALTIME CLIENT (src/services/realtimeService.ts)
 * Connexion Server-Sent Events unique pour toute l'app : notifications,
 * messages privés, indicateur de frappe et compteurs de posts en direct.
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

const EVENT_TYPES = [
  "connected",
  "unread_counts",
  "notification",
  "dm_message",
  "dm_typing",
  "post_stats",
  "dm_pin_updated",
  "dm_message_edited",
  "dm_message_deleted",
  "group_updated",
  "stream_end",
];
const MAX_RECONNECT_DELAY = 30_000;
const STREAM_END_RECONNECT_BASE_MS = 3000;
const STREAM_END_RECONNECT_JITTER_MS = 2000;

class RealtimeClient {
  private es: EventSource | null = null;
  private readonly handlers = new Set<RealtimeHandler>();
  private readonly stateListeners = new Set<(connected: boolean) => void>();
  private reconnectDelay = 1000;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private currentToken: string | null = null;
  private manuallyStopped = false;
  private visibilityListenerAttached = false;

  private readonly handleVisibilityChange = () => {
    if (typeof document === "undefined") {
      return;
    }
    if (document.hidden) {
      // Onglet masqué : fermer le flux sans effacer le jeton afin de rouvrir
      // automatiquement lorsque l'utilisateur revient sur l'onglet.
      this.pause();
      return;
    }
    if (!this.manuallyStopped && this.currentToken && !this.es) {
      this.reconnectDelay = 1000;
      this.connect();
    }
  };

  /**
   * Ouvre (ou réutilise) la connexion SSE. Idempotent.
   */
  start(sessionKey = "cookie-session") {
    // `sessionKey` n'est PAS un secret : il ne sert qu'à identifier la session
    // locale pour éviter de rouvrir un flux déjà connecté. L'identité réelle
    // voyage dans le cookie httpOnly (`withCredentials`).
    if (
      !sessionKey ||
      typeof window === "undefined" ||
      typeof EventSource === "undefined"
    )
      return;
    if (this.es && this.currentToken === sessionKey) return;
    if (this.es || this.reconnectTimer) {
      this.pause();
    }
    this.currentToken = sessionKey;
    this.manuallyStopped = false;
    this.reconnectDelay = 1000;
    this.attachVisibilityListener();
    if (typeof document !== "undefined" && document.hidden) {
      return;
    }
    this.connect();
  }

  /** Ferme la connexion (déconnexion de l'utilisateur). */
  stop() {
    this.manuallyStopped = true;
    this.detachVisibilityListener();
    this.pause();
    this.currentToken = null;
    this.reconnectDelay = 1000;
  }

  /**
   * Reset complet de l'état de connexion sans désabonner les composants
   * montés. Utile au logout puis à une nouvelle session.
   */
  reset() {
    this.stop();
    this.reconnectDelay = 1000;
  }

  /** Abonnement programmatique — renvoie une fonction de désabonnement. */
  on(handler: RealtimeHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  /** Abonnement aux changements d'état de connexion SSE. */
  onStateChange(listener: (connected: boolean) => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  get isConnected(): boolean {
    return this.es !== null;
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

  private notifyStateChange() {
    const connected = this.isConnected;
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("vibe:realtime_state", { detail: { connected } })
      );
    }
    for (const listener of this.stateListeners) {
      try {
        listener(connected);
      } catch {}
    }
  }

  private pause() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.es) {
      this.es.close();
      this.es = null;
      this.notifyStateChange();
    }
  }

  private scheduleReconnect(delayMs: number) {
    if (this.manuallyStopped || !this.currentToken) {
      return;
    }
    if (typeof document !== "undefined" && document.hidden) {
      return;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delayMs);
  }

  private connect() {
    if (this.es || !this.currentToken) return;
    if (typeof document !== "undefined" && document.hidden) return;
    try {
      const url = `${API_BASE}/v1/realtime/stream`;
      const es = new EventSource(url, { withCredentials: true });
      this.es = es;
      this.notifyStateChange();

      for (const type of EVENT_TYPES) {
        es.addEventListener(type, (e: MessageEvent) => {
          this.reconnectDelay = 1000;
          if (type === "stream_end") {
            // Fin normale côté serveur : reconnexion différée avec gigue pour
            // éviter les rafales synchronisées et réduire la charge Fluid Compute.
            es.close();
            this.es = null;
            this.notifyStateChange();
            const jitter = Math.floor(
              Math.random() * STREAM_END_RECONNECT_JITTER_MS
            );
            this.scheduleReconnect(STREAM_END_RECONNECT_BASE_MS + jitter);
            return;
          }
          let payload: unknown = e.data;
          try {
            payload = JSON.parse(String(e.data));
          } catch {}
          this.dispatch(type, payload);
        });
      }

      es.onerror = () => {
        es.close();
        this.es = null;
        this.notifyStateChange();
        if (this.manuallyStopped) return;
        const delay = this.reconnectDelay;
        this.reconnectDelay = Math.min(
          this.reconnectDelay * 2,
          MAX_RECONNECT_DELAY
        );
        this.scheduleReconnect(delay);
      };
    } catch {
      if (this.manuallyStopped) return;
      const delay = this.reconnectDelay;
      this.reconnectDelay = Math.min(
        this.reconnectDelay * 2,
        MAX_RECONNECT_DELAY
      );
      this.scheduleReconnect(delay);
    }
  }

  private dispatch(type: string, payload: unknown) {
    if (type === "ping" || type === "connected") return;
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
