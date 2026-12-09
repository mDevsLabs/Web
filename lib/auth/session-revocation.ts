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

/**
 * En production, la révocation distribuée est OBLIGATOIRE.
 *
 * Sans `REDIS_URL`, le chemin rapide HS256 de `resolveMaiSession` n'a aucune
 * liste de révocation partagée : un jeton déconnecté reste accepté par les
 * autres instances jusqu'à son expiration (7 jours). C'est un défaut de
 * déploiement, pas un mode dégradé — on refuse donc de servir.
 * Le build est exempté : il n'exécute aucune requête de session et n'a pas à
 * connaître le secret d'exécution.
 */
function assertProductionRevocationConfigured(): void {
  if (process.env.NODE_ENV !== "production") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.VITEST) return;
  if (process.env.REDIS_URL?.trim()) return;
  throw new Error(
    "[auth] REDIS_URL est obligatoire en production : sans révocation distribuée, une session révoquée reste valide sur les autres instances."
  );
}

assertProductionRevocationConfigured();

const REVOKED_TOKEN_PREFIX = "auth:revoked:";
const REVOKED_JTI_PREFIX = "auth:revoked-jti:";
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
 * Révoque une session par l'EMPREINTE de son jeton (et non le jeton lui-même).
 *
 * C'est la forme que porte `connected_devices.token_hash` : supprimer un
 * appareil ne fournit jamais le JWT brut, donc `revokeTokenInRedis` (qui hache
 * à nouveau son argument) produirait une clé sans rapport avec celle que le
 * chemin rapide consulte.
 */
export async function revokeTokenHashInRedis(
  tokenHash: string,
  options?: { ttlSeconds?: number }
): Promise<boolean> {
  const hex = String(tokenHash || "")
    .trim()
    .toLowerCase()
    .replace(/^sha256:/, "");
  if (!/^[a-f0-9]{64}$/.test(hex)) {
    return false;
  }
  const redis = await getRedisClient();
  if (!redis) return false;
  try {
    await redis.set(`${REVOKED_TOKEN_PREFIX}${hex}`, "1", {
      EX: clampTtlSeconds(options?.ttlSeconds),
    });
    return true;
  } catch (err) {
    console.warn(
      "[auth/revocation] Écriture Redis (empreinte) impossible:",
      err instanceof Error ? err.message : err
    );
    return false;
  }
}

/** Révoque une session précise par son `jti` (suppression d'appareil). */
export async function revokeJtiInRedis(
  jti: string,
  options?: { ttlSeconds?: number }
): Promise<boolean> {
  const clean = String(jti || "")
    .trim()
    .replace(/^jti:/, "");
  if (!clean) return false;
  const redis = await getRedisClient();
  if (!redis) return false;
  try {
    await redis.set(`${REVOKED_JTI_PREFIX}${clean}`, "1", {
      EX: clampTtlSeconds(options?.ttlSeconds),
    });
    return true;
  } catch (err) {
    console.warn(
      "[auth/revocation] Écriture Redis (jti) impossible:",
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
  options?: {
    userId?: string | null;
    issuedAtSeconds?: number;
    jti?: string | null;
  }
): Promise<boolean> {
  if (!token) return false;
  const redis = await getRedisClient();
  if (!redis) return false;

  const tokenKey = `${REVOKED_TOKEN_PREFIX}${hashSessionToken(token)}`;
  const cleanJti = options?.jti?.trim().replace(/^jti:/, "");
  const jtiKey = cleanJti ? `${REVOKED_JTI_PREFIX}${cleanJti}` : null;
  const cleanUserId = options?.userId?.trim().toLowerCase();
  const userKey = cleanUserId ? `${REVOKED_USER_PREFIX}${cleanUserId}` : null;

  try {
    // Un seul aller-retour : les clés sont lues dans un ordre fixe, donc les
    // index restent lisibles et le coût réseau ne dépend pas du nombre de
    // formes révoquées.
    const keys = [tokenKey];
    if (jtiKey) keys.push(jtiKey);
    if (userKey) keys.push(userKey);
    const values = await redis.mGet(keys);

    if (values[0] !== null) {
      return true;
    }
    // Un `jti` révoqué suffit : c'est la forme écrite par la suppression d'un
    // appareil (`blacklistDeviceRecord`), que le chemin rapide ne lisait pas.
    if (jtiKey && values[1] !== null) {
      return true;
    }
    const userRevokedAtRaw = userKey ? values[jtiKey ? 2 : 1] : null;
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
