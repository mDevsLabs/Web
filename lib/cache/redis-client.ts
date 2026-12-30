import type { createClient as createRedisClient } from "redis";
import { sanitizeConnectionString } from "@/lib/db/connection-string";
import { isCloudflareRuntime } from "@/lib/runtime/platform";

const REDIS_CONNECT_TIMEOUT_MS = 2500;
const REDIS_FAILURE_COOLDOWN_MS = 30_000;

const TLS_REQUIRED_HOST_SUFFIXES = [".upstash.io", ".kv.vercel-storage.com"];

export type AppRedisClient = ReturnType<typeof createRedisClient>;

/**
 * Charge le pilote `redis` de façon paresseuse : `proxy.ts` importe ce module
 * via `maintenance-service.ts`, et charger `@redis/*` au niveau global coûtait
 * du temps CPU au démarrage à froid (et sur Cloudflare Workers, où Redis TCP
 * est désactivé).
 */
async function buildRedisClient(url: string): Promise<AppRedisClient> {
  const { createClient } = await import("redis");
  return createClient({
    socket: {
      connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
      reconnectStrategy: false,
    },
    url,
  });
}

let sharedClient: AppRedisClient | null = null;
let sharedUrl: string | null = null;
let connectPromise: Promise<AppRedisClient | null> | null = null;
let cooldownUntil = 0;
let cooldownUrl: string | null = null;
let lastErrorLogAt = 0;

function safeDestroyClient(client: AppRedisClient | null | undefined): void {
  if (!client) {
    return;
  }
  try {
    client.destroy();
  } catch {
    // Le client est déjà fermé ou en cours de démontage.
  }
}

function shouldSkipForCooldown(url: string): boolean {
  return cooldownUrl === url && Date.now() < cooldownUntil;
}

function markRedisFailure(url: string, prefix: string, error: unknown): void {
  const now = Date.now();
  const shouldLog = now - lastErrorLogAt >= REDIS_FAILURE_COOLDOWN_MS;
  cooldownUrl = url;
  cooldownUntil = now + REDIS_FAILURE_COOLDOWN_MS;
  if (shouldLog) {
    lastErrorLogAt = now;
    console.warn(
      prefix,
      error instanceof Error ? error.message : String(error)
    );
  }
}

function resetFailureCooldown(): void {
  cooldownUntil = 0;
  cooldownUrl = null;
}

/**
 * Nettoie l'URL Redis et bascule automatiquement `redis://` vers `rediss://`
 * pour les fournisseurs managés qui exigent TLS (sinon le serveur ferme
 * immédiatement la socket en clair avec `Socket closed unexpectedly`).
 */
export function resolveRedisUrl(
  rawInput = process.env.REDIS_URL
): string | null {
  if (!rawInput) {
    return null;
  }
  const clean = sanitizeConnectionString(rawInput);
  if (!clean) {
    return null;
  }
  try {
    const parsed = new URL(clean);
    if (
      parsed.protocol === "redis:" &&
      TLS_REQUIRED_HOST_SUFFIXES.some((suffix) =>
        parsed.hostname.toLowerCase().endsWith(suffix)
      )
    ) {
      parsed.protocol = "rediss:";
      return parsed.toString();
    }
    return clean;
  } catch {
    return clean;
  }
}

/**
 * Retourne un client Redis connecté (partagé par instance) ou `null` si
 * `REDIS_URL` est absent, injoignable ou en refroidissement après échec.
 * Ne rejette jamais.
 */
export async function getRedisClient(): Promise<AppRedisClient | null> {
  // Sur Cloudflare Workers, une connexion TCP globale ne peut pas survivre
  // entre requêtes isolées : on bascule sur les replis sans Redis.
  if (isCloudflareRuntime()) {
    return null;
  }
  const url = resolveRedisUrl();
  if (!url) {
    return null;
  }

  if (sharedClient && sharedUrl === url && sharedClient.isReady) {
    return sharedClient;
  }

  if (shouldSkipForCooldown(url)) {
    return null;
  }

  if (connectPromise && sharedUrl === url) {
    return connectPromise;
  }

  sharedUrl = url;
  connectPromise = (async () => {
    const client = await buildRedisClient(url);
    let connecting = true;
    client.on("error", (error) => {
      if (sharedClient === client) {
        sharedClient = null;
      }
      if (!connecting) {
        markRedisFailure(url, "[redis] Erreur client :", error);
      }
    });
    client.on("end", () => {
      if (sharedClient === client) {
        sharedClient = null;
      }
    });
    try {
      await client.connect();
      sharedClient = client;
      resetFailureCooldown();
      return client;
    } catch (error) {
      markRedisFailure(url, "[redis] Connexion impossible :", error);
      safeDestroyClient(client);
      sharedClient = null;
      return null;
    } finally {
      connecting = false;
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
  if (isCloudflareRuntime()) {
    return null;
  }
  const url = resolveRedisUrl();
  if (!url || shouldSkipForCooldown(url)) {
    return null;
  }
  const sub = await buildRedisClient(url);
  let connecting = true;
  sub.on("error", (error) => {
    if (!connecting) {
      markRedisFailure(url, "[redis-sub] Erreur subscriber :", error);
    }
  });
  try {
    await sub.connect();
    resetFailureCooldown();
    return sub;
  } catch (error) {
    markRedisFailure(url, "[redis-sub] Connexion impossible :", error);
    safeDestroyClient(sub);
    return null;
  } finally {
    connecting = false;
  }
}

export function resetRedisClientForTests(): void {
  safeDestroyClient(sharedClient);
  safeDestroyClient(sharedSubscriber);
  sharedClient = null;
  sharedUrl = null;
  connectPromise = null;
  sharedSubscriber = null;
  subscriberUrl = null;
  subscriberPromise = null;
  cooldownUntil = 0;
  cooldownUrl = null;
  lastErrorLogAt = 0;
  channelListeners.clear();
}

let sharedSubscriber: AppRedisClient | null = null;
let subscriberUrl: string | null = null;
let subscriberPromise: Promise<AppRedisClient | null> | null = null;
const channelListeners = new Map<string, Set<(message: string) => void>>();

export async function getSharedRedisSubscriber(): Promise<AppRedisClient | null> {
  if (isCloudflareRuntime()) {
    return null;
  }
  const url = resolveRedisUrl();
  if (!url || shouldSkipForCooldown(url)) {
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
    if (sub) {
      sub.on("error", () => {
        if (sharedSubscriber === sub) {
          sharedSubscriber = null;
        }
      });
      sub.on("end", () => {
        if (sharedSubscriber === sub) {
          sharedSubscriber = null;
        }
      });
    }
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
  const sub = await getSharedRedisSubscriber();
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
