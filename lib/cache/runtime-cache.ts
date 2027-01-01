import type { getCache as getVercelCache } from "@vercel/functions";
import { isVercelRuntime } from "@/lib/runtime/platform";

/**
 * Enveloppe sûre autour du Vercel Runtime Cache (`@vercel/functions`).
 *
 * Pourquoi un espace de noms dédié (`mai-web`) : sur le plan Hobby, le Runtime
 * Cache est partagé au niveau de l'équipe Vercel. Préfixer toutes les clés via
 * `namespace: "mai-web"` garantit l'étanchéité inter-projets.
 *
 * Pourquoi sans `server-only` : ce module ne touche ni la base ni les secrets,
 * et il est importé transitivement par `scripts/admin.ts` via
 * `lib/maintenance/maintenance-service.ts` (exécuté par Bun/Node hors React
 * Server Components, où `server-only` lève une erreur dès le chargement).
 *
 * Pourquoi un import dynamique paresseux : `proxy.ts` importe ce module via
 * `maintenance-service.ts`. Un import statique de `@vercel/functions` évalue
 * `@vercel/oidc/dist/oauth.js` au chargement du module, qui appelle
 * `os.hostname()` au top-level et fait échouer le bundling Edge Function Deno
 * de Netlify (`NotCapable: Requires sys access to "hostname"`).
 *
 * Hors environnement Vercel (dev local, tests Vitest, Netlify, Cloudflare
 * Workers), tous les appels sont des no-op silencieux pour préserver la
 * portabilité multi-cibles.
 */
const RUNTIME_CACHE_NAMESPACE = "mai-web";

type RuntimeCacheHandle = ReturnType<typeof getVercelCache>;

let cachedHandle: RuntimeCacheHandle | null = null;
let loadingHandle: Promise<RuntimeCacheHandle | null> | null = null;

async function resolveRuntimeCache(): Promise<RuntimeCacheHandle | null> {
  if (
    process.env.VITEST ||
    process.env.NEXT_PUBLIC_DEPLOY_TARGET === "netlify" ||
    process.env.NEXT_PUBLIC_DEPLOY_TARGET === "cloudflare" ||
    !isVercelRuntime()
  ) {
    return null;
  }
  if (cachedHandle) {
    return cachedHandle;
  }
  if (!loadingHandle) {
    loadingHandle = import("@vercel/functions")
      .then(({ getCache }) => {
        cachedHandle = getCache({ namespace: RUNTIME_CACHE_NAMESPACE });
        return cachedHandle;
      })
      .catch(() => null)
      .finally(() => {
        loadingHandle = null;
      });
  }
  return loadingHandle;
}

export async function runtimeCacheGet<T>(key: string): Promise<T | null> {
  const cache = await resolveRuntimeCache();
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
  const cache = await resolveRuntimeCache();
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
  const cache = await resolveRuntimeCache();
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
  const cache = await resolveRuntimeCache();
  if (!cache) {
    return;
  }
  try {
    await cache.expireTag(tags);
  } catch {
    // Échec non bloquant.
  }
}
