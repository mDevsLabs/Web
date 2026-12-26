import "server-only";

import { getRedisClient } from "@/lib/cache/redis-client";

/**
 * Bus d'événements temps réel May (Redis Pub/Sub + repli mémoire par instance).
 *
 * Permet à `GET /api/may/events` (SSE) de propager instantanément les messages
 * proactifs, éditions, suppressions, réactions emoji, épingles, approbations
 * et changements d'état entre plusieurs appareils ouverts simultanément.
 */

export type MayRealtimeEvent = {
  payload?: Record<string, unknown>;
  timestamp: string;
  type:
    | "message_created"
    | "message_updated"
    | "message_deleted"
    | "reaction_updated"
    | "feedback_updated"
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

type LocalListener = (event: MayRealtimeEvent) => void;

const localSubscribers = new Map<string, Set<LocalListener>>();

export function mayEventsChannel(userId: string): string {
  return `may:events:${userId}`;
}

export async function publishMayRealtimeEvent(
  userId: string,
  event: Omit<MayRealtimeEvent, "timestamp">
): Promise<void> {
  const fullEvent: MayRealtimeEvent = {
    ...event,
    timestamp: new Date().toISOString(),
  };

  // Notification immédiate des abonnés de la même instance
  const listeners = localSubscribers.get(userId);
  if (listeners) {
    for (const listener of listeners) {
      try {
        listener(fullEvent);
      } catch {
        // Ignorer une erreur isolée d'un consommateur SSE fermé.
      }
    }
  }

  // Propagation inter-instances via Redis Pub/Sub si configuré
  if (!process.env.REDIS_URL?.trim()) {
    return;
  }
  try {
    const redis = await getRedisClient();
    if (redis?.isReady) {
      await redis.publish(mayEventsChannel(userId), JSON.stringify(fullEvent));
    }
  } catch {
    // Non bloquant : le client dispose du repli polling SWR adaptatif.
  }
}

export async function subscribeMayRealtimeEvents(
  userId: string,
  onEvent: LocalListener
): Promise<() => Promise<void>> {
  let set = localSubscribers.get(userId);
  if (!set) {
    set = new Set();
    localSubscribers.set(userId, set);
  }
  set.add(onEvent);

  let dupClient: {
    disconnect?: () => Promise<void>;
    quit?: () => Promise<void>;
    subscribe?: (
      channel: string,
      handler: (msg: string) => void
    ) => Promise<void>;
    unsubscribe?: (channel: string) => Promise<void>;
  } | null = null;

  if (process.env.REDIS_URL?.trim()) {
    try {
      const base = await getRedisClient();
      if (
        base &&
        typeof (base as { duplicate?: unknown }).duplicate === "function"
      ) {
        const sub = (
          base as unknown as {
            duplicate: () => {
              connect: () => Promise<void>;
              disconnect?: () => Promise<void>;
              on?: (event: string, fn: () => void) => void;
              quit?: () => Promise<void>;
              subscribe: (
                channel: string,
                handler: (msg: string) => void
              ) => Promise<void>;
              unsubscribe: (channel: string) => Promise<void>;
            };
          }
        ).duplicate();
        sub.on?.("error", () => {});
        await sub.connect();
        await sub.subscribe(mayEventsChannel(userId), (raw) => {
          try {
            const parsed = JSON.parse(raw) as MayRealtimeEvent;
            if (parsed && typeof parsed.type === "string") {
              onEvent(parsed);
            }
          } catch {
            // Message mal formé ignoré.
          }
        });
        dupClient = sub;
      }
    } catch {
      dupClient = null;
    }
  }

  return async () => {
    const currentSet = localSubscribers.get(userId);
    if (currentSet) {
      currentSet.delete(onEvent);
      if (currentSet.size === 0) {
        localSubscribers.delete(userId);
      }
    }
    if (dupClient) {
      try {
        await dupClient.unsubscribe?.(mayEventsChannel(userId));
        await (dupClient.quit?.() ?? dupClient.disconnect?.());
      } catch {
        // Nettoyage silencieux.
      }
    }
  };
}
