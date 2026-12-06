import { createClient } from "redis";
import { sanitizeConnectionString } from "@/lib/db/connection-string";

function buildRedisClient(url: string) {
  return createClient({
    socket: {
      connectTimeout: 2500,
      reconnectStrategy: false,
    },
    url,
  });
}

export type AppRedisClient = ReturnType<typeof buildRedisClient>;

let sharedClient: AppRedisClient | null = null;
let sharedUrl: string | null = null;
let connectPromise: Promise<AppRedisClient | null> | null = null;

function resolveRedisUrl(): string | null {
  const raw = process.env.REDIS_URL;
  if (!raw) {
    return null;
  }
  const clean = sanitizeConnectionString(raw);
  return clean || null;
}

/**
 * Retourne un client Redis connecté (partagé par instance) ou `null` si
 * `REDIS_URL` est absent ou injoignable. Ne rejette jamais.
 */
export async function getRedisClient(): Promise<AppRedisClient | null> {
  const url = resolveRedisUrl();
  if (!url) {
    return null;
  }

  if (sharedClient && sharedUrl === url && sharedClient.isReady) {
    return sharedClient;
  }

  if (connectPromise && sharedUrl === url) {
    return connectPromise;
  }

  sharedUrl = url;
  connectPromise = (async () => {
    try {
      const client = buildRedisClient(url);
      client.on("error", (error) => {
        console.warn(
          "[redis] Erreur client :",
          error instanceof Error ? error.message : String(error)
        );
      });
      await client.connect();
      sharedClient = client;
      return client;
    } catch (error) {
      console.warn(
        "[redis] Connexion impossible :",
        error instanceof Error ? error.message : String(error)
      );
      sharedClient = null;
      return null;
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
}

/**
 * Crée un client Redis dédié (ex. pour `SUBSCRIBE` pub/sub).
 * L'appelant est responsable de sa fermeture (`quit()`/`disconnect()`).
 */
export async function createRedisSubscriberClient(): Promise<AppRedisClient | null> {
  const url = resolveRedisUrl();
  if (!url) {
    return null;
  }
  try {
    const sub = buildRedisClient(url);
    sub.on("error", (error) => {
      console.warn(
        "[redis-sub] Erreur subscriber :",
        error instanceof Error ? error.message : String(error)
      );
    });
    await sub.connect();
    return sub;
  } catch (error) {
    console.warn(
      "[redis-sub] Connexion impossible :",
      error instanceof Error ? error.message : String(error)
    );
    return null;
  }
}

export function resetRedisClientForTests(): void {
  sharedClient = null;
  sharedUrl = null;
  connectPromise = null;
  sharedSubscriber = null;
  subscriberUrl = null;
  subscriberPromise = null;
  channelListeners.clear();
}

let sharedSubscriber: AppRedisClient | null = null;
let subscriberUrl: string | null = null;
let subscriberPromise: Promise<AppRedisClient | null> | null = null;
const channelListeners = new Map<string, Set<(message: string) => void>>();

async function getSharedSubscriber(): Promise<AppRedisClient | null> {
  const url = resolveRedisUrl();
  if (!url) {
    return null;
  }
  if (sharedSubscriber && subscriberUrl === url && sharedSubscriber.isReady) {
    return sharedSubscriber;
  }
  if (subscriberPromise && subscriberUrl === url) {
    return subscriberPromise;
  }

  subscriberUrl = url;
  subscriberPromise = (async () => {
    const sub = await createRedisSubscriberClient();
    sharedSubscriber = sub;
    return sub;
  })();

  try {
    return await subscriberPromise;
  } finally {
    subscriberPromise = null;
  }
}

/**
 * Abonne un callback à un canal Redis pub/sub via un client subscriber partagé.
 * Retourne une fonction de désabonnement idempotente (nettoie la souscription
 * Redis lorsque le dernier auditeur du canal se retire).
 */
export async function subscribeRedisChannel(
  channel: string,
  handler: (message: string) => void
): Promise<() => Promise<void>> {
  const sub = await getSharedSubscriber();
  if (!sub) {
    return async () => {};
  }

  let listeners = channelListeners.get(channel);
  if (!listeners) {
    listeners = new Set();
    channelListeners.set(channel, listeners);
    await sub
      .subscribe(channel, (rawMessage: string) => {
        const current = channelListeners.get(channel);
        if (!current) {
          return;
        }
        for (const cb of current) {
          try {
            cb(rawMessage);
          } catch {
            // Un auditeur en erreur ne doit pas bloquer les autres
          }
        }
      })
      .catch(() => {});
  }
  listeners.add(handler);

  let closed = false;
  return async () => {
    if (closed) {
      return;
    }
    closed = true;
    const current = channelListeners.get(channel);
    if (!current) {
      return;
    }
    current.delete(handler);
    if (current.size === 0) {
      channelListeners.delete(channel);
      await sub.unsubscribe(channel).catch(() => {});
    }
  };
}
