import "server-only";

import {
  getRedisClient,
  subscribeRedisChannel,
} from "@/lib/cache/redis-client";

/**
 * Signal d'arrêt explicite pour les flux Chat résumables (A1).
 *
 * Les flux Chat ne branchent PAS `request.signal` sur `streamText`, car un
 * rafraîchissement de page coupe la connexion HTTP alors que la génération doit
 * continuer dans Redis pour `useAutoResume`. Cette coordination par compte et
 * conversation (Redis pub/sub + drapeau horodaté, avec repli mémoire local)
 * permet au bouton Stop d'interrompre proprement le modèle et ses outils sans
 * casser la reprise de flux.
 */

const STOP_FLAG_TTL_SECONDS = 30;
const STOP_FLAG_TTL_MS = STOP_FLAG_TTL_SECONDS * 1000;
const LOCAL_STOP_MAX_ENTRIES = 500;

type ActiveControllerEntry = {
  controller: AbortController;
  startedAt: number;
};

const activeControllers = new Map<string, Set<ActiveControllerEntry>>();
const localStopRequests = new Map<string, number>();

function stopScopeKey(userId: string, chatId: string): string {
  return `${userId}:${chatId}`;
}

function redisStopChannel(userId: string, chatId: string): string {
  return `chat:stop:${userId}:${chatId}`;
}

function redisStopFlagKey(userId: string, chatId: string): string {
  return `chat:stop:req:${userId}:${chatId}`;
}

function pruneLocalStopRequests(now: number): void {
  for (const [key, requestedAt] of localStopRequests.entries()) {
    if (now - requestedAt > STOP_FLAG_TTL_MS) {
      localStopRequests.delete(key);
    }
  }
  while (localStopRequests.size > LOCAL_STOP_MAX_ENTRIES) {
    const oldest = localStopRequests.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    localStopRequests.delete(oldest);
  }
}

function abortMatchingEntries(key: string, requestedAt: number): number {
  const entries = activeControllers.get(key);
  if (!entries) {
    return 0;
  }
  let abortedCount = 0;
  for (const entry of entries) {
    if (entry.startedAt <= requestedAt && !entry.controller.signal.aborted) {
      entry.controller.abort("user_stopped");
      abortedCount += 1;
    }
  }
  return abortedCount;
}

export async function requestChatStreamStop(params: {
  chatId: string;
  userId: string;
}): Promise<void> {
  const now = Date.now();
  const key = stopScopeKey(params.userId, params.chatId);

  pruneLocalStopRequests(now);
  localStopRequests.set(key, now);
  abortMatchingEntries(key, now);

  const client = await getRedisClient().catch(() => null);
  if (!client?.isReady) {
    return;
  }
  await Promise.all([
    client
      .set(redisStopFlagKey(params.userId, params.chatId), String(now), {
        EX: STOP_FLAG_TTL_SECONDS,
      })
      .catch(() => undefined),
    client
      .publish(redisStopChannel(params.userId, params.chatId), String(now))
      .catch(() => undefined),
  ]);
}

export async function registerChatStreamAbort(params: {
  chatId: string;
  controller: AbortController;
  startedAt: number;
  userId: string;
}): Promise<{ cleanup: () => Promise<void> }> {
  const key = stopScopeKey(params.userId, params.chatId);
  const entry: ActiveControllerEntry = {
    controller: params.controller,
    startedAt: params.startedAt,
  };

  let entries = activeControllers.get(key);
  if (!entries) {
    entries = new Set();
    activeControllers.set(key, entries);
  }
  entries.add(entry);

  const localRequestedAt = localStopRequests.get(key);
  if (localRequestedAt !== undefined && localRequestedAt >= params.startedAt) {
    params.controller.abort("user_stopped");
  }

  let unsubscribe: () => Promise<void> = async () => undefined;
  let cleaned = false;

  if (!params.controller.signal.aborted) {
    unsubscribe = await subscribeRedisChannel(
      redisStopChannel(params.userId, params.chatId),
      (rawMessage) => {
        const requestedAt = Number(rawMessage);
        if (
          Number.isFinite(requestedAt) &&
          requestedAt >= params.startedAt &&
          !params.controller.signal.aborted
        ) {
          params.controller.abort("user_stopped");
        }
      }
    ).catch(() => async () => undefined);

    // Contrôle immédiat d'un arrêt émis juste avant la souscription pub/sub.
    const client = await getRedisClient().catch(() => null);
    if (client?.isReady && !params.controller.signal.aborted) {
      const rawFlag = await client
        .get(redisStopFlagKey(params.userId, params.chatId))
        .catch(() => null);
      const requestedAt = rawFlag ? Number(rawFlag) : Number.NaN;
      if (Number.isFinite(requestedAt) && requestedAt >= params.startedAt) {
        params.controller.abort("user_stopped");
      }
    }
  }

  const cleanup = async () => {
    if (cleaned) {
      return;
    }
    cleaned = true;
    const current = activeControllers.get(key);
    if (current) {
      current.delete(entry);
      if (current.size === 0) {
        activeControllers.delete(key);
      }
    }
    await unsubscribe().catch(() => undefined);
  };

  return { cleanup };
}

export function resetChatStopSignalForTests(): void {
  activeControllers.clear();
  localStopRequests.clear();
}
