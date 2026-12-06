import "server-only";

import { createHash } from "node:crypto";
import { getRedisClient } from "@/lib/cache/redis-client";

/**
 * Liste de révocation distribuée dans Redis pour éviter d'interroger Neon
 * (`token_blacklist`) à chaque requête authentifiée lorsque le JWT HS256 est
 * déjà validé cryptographiquement.
 *
 * En l'absence de `REDIS_URL` ou en cas d'indisponibilité réseau de Redis, les
 * lectures ordinaires restent tolérantes (cache local + expiration JWT) et les
 * routes sensibles basculent sur une vérification stricte Neon (`resolveMaiSessionStrict`).
 */

const REVOKED_TOKEN_PREFIX = "auth:revoked:";
const REVOKED_USER_PREFIX = "auth:revoked-user:";
const MIN_REVOCATION_TTL_SECONDS = 60;
const MAX_REVOCATION_TTL_SECONDS = 7 * 24 * 60 * 60;
const USER_REVOCATION_TTL_SECONDS = 30 * 24 * 60 * 60;

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function clampTtlSeconds(ttlSeconds?: number): number {
  if (typeof ttlSeconds !== "number" || !Number.isFinite(ttlSeconds)) {
    return MAX_REVOCATION_TTL_SECONDS;
  }
  return Math.min(
    Math.max(Math.ceil(ttlSeconds), MIN_REVOCATION_TTL_SECONDS),
    MAX_REVOCATION_TTL_SECONDS
  );
}

/**
 * Enregistre un jeton révoqué dans Redis (déconnexion, révocation manuelle).
 */
export async function revokeTokenInRedis(
  token: string,
  options?: { ttlSeconds?: number; userId?: string }
): Promise<boolean> {
  if (!token) return false;
  const redis = await getRedisClient();
  if (!redis) return false;

  const key = `${REVOKED_TOKEN_PREFIX}${hashSessionToken(token)}`;
  const ttl = clampTtlSeconds(options?.ttlSeconds);
  try {
    await redis.set(key, "1", { EX: ttl });
    if (options?.userId?.trim()) {
      await revokeUserSessionsInRedis(options.userId);
    }
    return true;
  } catch (err) {
    console.warn(
      "[auth/revocation] Écriture Redis impossible:",
      err instanceof Error ? err.message : err
    );
    return false;
  }
}

/**
 * Révoque l'ensemble des jetons d'un compte émis avant l'instant courant
 * (suppression de compte, changement de mot de passe, blocage admin).
 */
export async function revokeUserSessionsInRedis(
  userId: string
): Promise<boolean> {
  const normalized = userId.trim().toLowerCase();
  if (!normalized) return false;
  const redis = await getRedisClient();
  if (!redis) return false;

  try {
    await redis.set(`${REVOKED_USER_PREFIX}${normalized}`, String(Date.now()), {
      EX: USER_REVOCATION_TTL_SECONDS,
    });
    return true;
  } catch (err) {
    console.warn(
      "[auth/revocation] Révocation utilisateur Redis impossible:",
      err instanceof Error ? err.message : err
    );
    return false;
  }
}

/**
 * Vérifie dans Redis si un jeton ou l'utilisateur porteur a été révoqué.
 */
export async function isTokenRevokedInRedis(
  token: string,
  options?: { userId?: string | null; issuedAtSeconds?: number }
): Promise<boolean> {
  if (!token) return false;
  const redis = await getRedisClient();
  if (!redis) return false;

  const tokenKey = `${REVOKED_TOKEN_PREFIX}${hashSessionToken(token)}`;
  const cleanUserId = options?.userId?.trim().toLowerCase();
  const userKey = cleanUserId ? `${REVOKED_USER_PREFIX}${cleanUserId}` : null;

  try {
    const keys = userKey ? [tokenKey, userKey] : [tokenKey];
    const [tokenFlag, userRevokedAtRaw] = await redis.mGet(keys);
    if (tokenFlag !== null) {
      return true;
    }
    if (userRevokedAtRaw) {
      const revokedAtMs = Number.parseInt(userRevokedAtRaw, 10);
      if (Number.isFinite(revokedAtMs)) {
        // Si le JWT ne porte pas `iat`, on considère par prudence qu'il a pu
        // être émis avant la révocation globale du compte.
        if (typeof options?.issuedAtSeconds !== "number") {
          return true;
        }
        return options.issuedAtSeconds * 1000 <= revokedAtMs;
      }
    }
    return false;
  } catch {
    return false;
  }
}
