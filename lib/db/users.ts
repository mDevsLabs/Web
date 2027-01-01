import "server-only";

import { type CanonicalTier, parseCanonicalTier } from "@/lib/auth/plan";
import { isDevPreviewEnabled, isDevPreviewUserId } from "@/lib/dev/preview";

// Lecture du forfait persisté : la table users est la SOURCE DE VÉRITÉ de
// l'abonnement. Aucune décision d'accès (Agent, quotas, limites de durée) ne
// doit reposer sur un tier déduit du JWT, d'un cookie ou d'une valeur client.
//
// users.id est l'identifiant canonique (uuid). Le forfait se résout
// EXCLUSIVEMENT par `id::text` : accepter un e-mail ou un pseudonyme permettait
// à qui recevait une adresse libérée d'hériter du forfait de l'ancien titulaire.

export type PersistedTierResult =
  | { ok: true; tier: CanonicalTier }
  | { ok: false; reason: "missing" | "invalid" | "unavailable" };

// users.id (texte tel que porté par la session) -> tier canonique persisté.
type TierCacheEntry = {
  cachedAt: number;
  expiresAt: number;
  tier: CanonicalTier;
};

const tierCache = new Map<string, TierCacheEntry>();
// Borne résiduelle maximale en cas de panne Redis : 60 s. En fonctionnement
// nominal, toute mutation de forfait publie un marqueur d'invalidation dans
// Redis et prend donc effet immédiatement sur toutes les instances.
export const TIER_CACHE_TTL_MS = 60_000;
const TIER_CACHE_MAX_ENTRIES = 10_000; // garde-fou mémoire par instance
const TIER_INVALIDATION_PREFIX = "tier:invalidated:";
const TIER_INVALIDATION_TTL_SECONDS = Math.ceil(TIER_CACHE_TTL_MS / 1000) + 5;

const UUID_KEY_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cacheKey(userId: string): string {
  const trimmed = userId.trim();
  // BUG-52 : ne normaliser la casse que pour les UUID afin d'éviter toute
  // collision entre identifiants texte sensibles à la casse.
  return UUID_KEY_RE.test(trimmed) ? trimmed.toLowerCase() : trimmed;
}

async function publishTierInvalidationInRedis(key: string): Promise<void> {
  if (!process.env.REDIS_URL?.trim()) {
    return;
  }
  try {
    const { getRedisClient } = await import("@/lib/cache/redis-client");
    const redis = await getRedisClient();
    if (!redis?.isReady) {
      return;
    }
    await redis.set(`${TIER_INVALIDATION_PREFIX}${key}`, String(Date.now()), {
      EX: TIER_INVALIDATION_TTL_SECONDS,
    });
  } catch {
    // Non bloquant : l'instance courante est déjà purgée et la borne résiduelle
    // sur les autres instances reste limitée à TIER_CACHE_TTL_MS (60 s).
  }
}

async function isTierCacheInvalidatedInRedis(
  key: string,
  cachedAt: number
): Promise<boolean> {
  if (!process.env.REDIS_URL?.trim()) {
    return false;
  }
  try {
    const { getRedisClient } = await import("@/lib/cache/redis-client");
    const redis = await getRedisClient();
    if (!redis?.isReady) {
      return false;
    }
    const raw = await redis.get(`${TIER_INVALIDATION_PREFIX}${key}`);
    if (!raw) {
      return false;
    }
    const invalidatedAt = Number.parseInt(raw, 10);
    return Number.isFinite(invalidatedAt) && invalidatedAt >= cachedAt;
  } catch {
    return false;
  }
}

export function invalidatePersistedTier(userId: string): void {
  const key = cacheKey(userId);
  if (!key) {
    return;
  }
  tierCache.delete(key);
  void publishTierInvalidationInRedis(key);
}

/**
 * Variante asynchrone à utiliser après une mutation de `users.tier` afin que
 * l'invalidation Redis soit écrite avant de répondre au client.
 */
export async function invalidatePersistedTierAsync(
  userId: string
): Promise<void> {
  const key = cacheKey(userId);
  if (!key) {
    return;
  }
  tierCache.delete(key);
  await publishTierInvalidationInRedis(key);
}

// Invalidation globale : mutation de forfait échappant au cache (admin, script).
export function clearPersistedTierCache(): void {
  tierCache.clear();
}

type TierRow = { id: string | null; tier: string | null };

// Une seule lecture SQL, par ID CANONIQUE uniquement. Le forfait ne doit
// jamais se résoudre par e-mail ou pseudonyme : une adresse réattribuée
// accordait le forfait (et donc les quotas) de l'ancien titulaire. Les jetons
// dont le `sub` n'est pas un `users.id` sont refusés — fail-closed.
const TIER_LOOKUP_SQL = `
  SELECT id::text AS id, tier
  FROM users
  WHERE id::text = $1::text
  LIMIT 1
`;

async function queryPersistedTier(userId: string): Promise<TierRow | null> {
  // Import paresseux : réutilise l'init paresseux et l'attente de migrations du
  // module de requêtes existant (même pattern que lib/db/agent-queries.ts).
  // Lecture pure sans transaction (I-06) : préfère le driver HTTP serverless
  // `getHttpSql()` dès qu'une URL Postgres est configurée, tout en conservant
  // `getRawClient()` pour les tests hermétiques qui mockent `getRawClient`.
  const queriesMod = (await import("./queries")) as unknown as {
    dbReady: () => Promise<unknown>;
    getHttpSql?: () => ReturnType<
      typeof import("./queries/connection").getHttpSql
    >;
    getRawClient: () => ReturnType<
      typeof import("./queries/connection").getRawClient
    >;
  };
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (
    hasDbUrl &&
    Object.hasOwn(queriesMod, "getHttpSql") &&
    typeof queriesMod.getHttpSql === "function"
  ) {
    const httpClient = queriesMod.getHttpSql();
    const rows = (await httpClient.query(TIER_LOOKUP_SQL, [
      userId,
    ])) as TierRow[];
    return rows[0] ?? null;
  }
  await queriesMod.dbReady();
  const client = queriesMod.getRawClient();
  if (!client) {
    throw new Error("Postgres client indisponible.");
  }
  // unsafe() : SQL paramétré natif — le paramètre $1 ne peut pas altérer la
  // requête (injection impossible, mêmes garanties que les tags template).
  const rows = (await client.unsafe(TIER_LOOKUP_SQL, [userId])) as TierRow[];
  return rows[0] ?? null;
}

/**
 * Résout l'identifiant CANONIQUE d'un compte à partir de son email.
 *
 * Délègue à `lib/auth/identity-scope.ts` (`resolveCanonicalUserIdByEmail`) :
 * la recherche est strictement bornée à `LOWER(email)`, sans polymorphisme
 * sur `id::text` ou `username`.
 */
export async function resolveUserIdByEmail(
  email: string | null | undefined
): Promise<string | null> {
  try {
    const { resolveCanonicalUserIdByEmail } = await import(
      "@/lib/auth/identity-scope"
    );
    return await resolveCanonicalUserIdByEmail(email);
  } catch (error) {
    console.error(
      "[resolve-user-id] résolution par email impossible :",
      error instanceof Error ? error.message : error
    );
    return null;
  }
}

export async function getPersistedTier(params: {
  userId: string | null | undefined;
}): Promise<PersistedTierResult> {
  const userId = params.userId?.trim();
  if (!userId) {
    return { ok: false, reason: "missing" };
  }

  // En mode Aperçu Dev local, l'utilisateur synthétique dispose du forfait Max
  // sans nécessiter de ligne en base Neon.
  if (isDevPreviewEnabled() && isDevPreviewUserId(userId)) {
    return { ok: true, tier: "max" };
  }

  const key = cacheKey(userId);
  const cached = tierCache.get(key);
  const now = Date.now();
  if (
    cached &&
    now < cached.expiresAt &&
    !(await isTierCacheInvalidatedInRedis(key, cached.cachedAt))
  ) {
    return { ok: true, tier: cached.tier };
  }

  const readStartedAt = Date.now();
  let row: TierRow | null;
  try {
    row = await queryPersistedTier(userId);
  } catch (error) {
    // Base injoignable : échec ferme, pas de repli sur une autre source (le
    // JWT pourrait contenir un tier obsolète). Log serveur uniquement.
    console.error(
      "[persisted-tier] Lecture users.tier impossible, accès refusé :",
      error instanceof Error ? error.message : error
    );
    return { ok: false, reason: "unavailable" };
  }

  if (!row) {
    return { ok: false, reason: "missing" };
  }

  const tier = parseCanonicalTier(row.tier);
  if (!tier) {
    // Tier absent ou valeur inconnue : refus explicite, jamais de privilège.
    return { ok: false, reason: "invalid" };
  }

  // BUG-52 : ne pas re-cacher un tier lu avant une invalidation concurrente.
  if (await isTierCacheInvalidatedInRedis(key, readStartedAt)) {
    return { ok: true, tier };
  }

  if (tierCache.size >= TIER_CACHE_MAX_ENTRIES) {
    tierCache.clear();
  }
  const cachedAt = readStartedAt;
  tierCache.set(key, {
    cachedAt,
    expiresAt: Date.now() + TIER_CACHE_TTL_MS,
    tier,
  });
  return { ok: true, tier };
}
