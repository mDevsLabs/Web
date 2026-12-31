import "server-only";

import { getCache } from "@vercel/functions";
import { isVercelRuntime } from "@/lib/runtime/platform";

/**
 * Enveloppe sûre autour du Vercel Runtime Cache (`@vercel/functions`).
 *
 * Pourquoi un espace de noms dédié (`mai-web`) : sur le plan Hobby, le Runtime
 * Cache est partagé au niveau de l'équipe Vercel. Préfixer toutes les clés via
 * `namespace: "mai-web"` garantit l'étanchéité inter-projets.
 *
 * Hors environnement Vercel (dev local, tests Vitest, Cloudflare Workers), tous
 * les appels sont des no-op silencieux pour préserver la portabilité multi-cibles.
 */
const RUNTIME_CACHE_NAMESPACE = "mai-web";

type RuntimeCacheHandle = ReturnType<typeof getCache>;

let cachedHandle: RuntimeCacheHandle | null = null;

function resolveRuntimeCache(): RuntimeCacheHandle | null {
  if (process.env.VITEST || !isVercelRuntime()) {
    return null;
  }
  if (!cachedHandle) {
    try {
      cachedHandle = getCache({ namespace: RUNTIME_CACHE_NAMESPACE });
    } catch {
      return null;
    }
  }
  return cachedHandle;
}

export async function runtimeCacheGet<T>(key: string): Promise<T | null> {
  const cache = resolveRuntimeCache();
  if (!cache) {
    return null;
  }
  try {
    const value = await cache.get(key);
    return value === null || value === undefined ? null : (value as T);
  } catch {
    return null;
  }
}

export async function runtimeCacheSet(
  key: string,
  value: unknown,
  options: { name?: string; tags?: string[]; ttl: number }
): Promise<boolean> {
  const cache = resolveRuntimeCache();
  if (!cache) {
    return false;
  }
  try {
    await cache.set(key, value, options);
    return true;
  } catch {
    return false;
  }
}

export async function runtimeCacheDelete(key: string): Promise<void> {
  const cache = resolveRuntimeCache();
  if (!cache) {
    return;
  }
  try {
    await cache.delete(key);
  } catch {
    // Échec non bloquant : le cache local et le TTL restent bornés.
  }
}

export async function runtimeCacheExpireTag(
  tags: string | string[]
): Promise<void> {
  const cache = resolveRuntimeCache();
  if (!cache) {
    return;
  }
  try {
    await cache.expireTag(tags);
  } catch {
    // Échec non bloquant.
  }
}
