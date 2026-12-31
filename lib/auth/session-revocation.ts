import "server-only";

import { createHash } from "node:crypto";
import { getRedisClient } from "@/lib/cache/redis-client";
import { isCloudflareRuntime, isNetlifyPreview } from "@/lib/runtime/platform";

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
export function assertProductionRevocationConfigured(): void {
  if (process.env.NODE_ENV !== "production") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.VITEST) return;
  if (process.env.REDIS_URL?.trim()) return;
  // Sur Cloudflare Workers (Redis TCP désactivé) et sur les previews Netlify
  // (où Redis peut ne pas être provisionné), la révocation distribuée s'appuie
  // directement sur PostgreSQL (`token_blacklist`, `users.is_blocked` et
  // `users.token_version` via `getHttpSql()`).
  if (isCloudflareRuntime() || isNetlifyPreview()) return;
  throw new Error(
    "[auth] REDIS_URL est obligatoire en production : sans révocation distribuée, une session révoquée reste valide sur les autres instances."
  );
}

assertProductionRevocationConfigured();

const REVOKED_TOKEN_PREFIX = "auth:revoked:";
const REVOKED_JTI_PREFIX = "auth:revoked-jti:";
const REVOKED_USER_PREFIX = "auth:revoked-user:";
const ACCOUNT_STATE_PREFIX = "auth:account-state:";
const MIN_REVOCATION_TTL_SECONDS = 60;
const MAX_REVOCATION_TTL_SECONDS = 7 * 24 * 60 * 60;
const USER_REVOCATION_TTL_SECONDS = 30 * 24 * 60 * 60;
const MISSING_ACCOUNT_TTL_SECONDS = 300;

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
 * La liste noire ne conserve jamais le JWT brut : `revokeTokenInRedis` (qui
 * hache à nouveau son argument) produirait une clé sans rapport avec celle que
 * le chemin rapide consulte.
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

/** Révoque une session précise par son `jti`. */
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

export type RedisRevocationStatus = "revoked" | "active" | "unavailable";

/**
 * Vérifie dans Redis si un jeton ou l'utilisateur porteur a été révoqué.
 *
 * F-11 : distingue explicitement `"unavailable"` (Redis configuré mais muet
 * ou en erreur) de `"active"`, afin que les chemins sensibles ou lorsque
 * `REDIS_URL` est configuré échouent en fail-closed au lieu de passer en ouvert.
 */
export async function checkTokenRevocationInRedis(
  token: string,
  options?: {
    userId?: string | null;
    issuedAtSeconds?: number;
    jti?: string | null;
  }
): Promise<RedisRevocationStatus> {
  if (!token) return "active";
  // Sur Cloudflare Workers (ou preview Netlify sans Redis), ne jamais renvoyer
  // `"active"` afin que l'appelant consulte PostgreSQL (`token_blacklist`).
  if (
    isCloudflareRuntime() ||
    (isNetlifyPreview() && !process.env.REDIS_URL?.trim())
  ) {
    return "unavailable";
  }
  if (!process.env.REDIS_URL?.trim()) {
    return "active";
  }

  let redis: Awaited<ReturnType<typeof getRedisClient>>;
  try {
    redis = await getRedisClient();
  } catch {
    return "unavailable";
  }
  if (!redis || redis.isReady === false) {
    return "unavailable";
  }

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
      return "revoked";
    }
    // Un `jti` révoqué suffit : c'est une forme de révocation que le chemin
    // rapide consulte.
    if (jtiKey && values[1] !== null) {
      return "revoked";
    }
    const userRevokedAtRaw = userKey ? values[jtiKey ? 2 : 1] : null;
    if (userRevokedAtRaw) {
      const revokedAtMs = Number.parseInt(userRevokedAtRaw, 10);
      if (Number.isFinite(revokedAtMs)) {
        // Si le JWT ne porte pas `iat`, on considère par prudence qu'il a pu
        // être émis avant la révocation globale du compte.
        if (typeof options?.issuedAtSeconds !== "number") {
          return "revoked";
        }
        // `iat` est tronqué à la seconde entière : comparer à la seconde
        // (et non <= `revokedAtMs`) évite de rejeter une reconnexion légitime
        // effectuée dans la même seconde que la révocation globale. Les jetons
        // antérieurs de cette seconde sont révoqués via leurs clés token/jti.
        const revokedAtSeconds = Math.floor(revokedAtMs / 1000);
        return options.issuedAtSeconds < revokedAtSeconds
          ? "revoked"
          : "active";
      }
    }
    return "active";
  } catch {
    return "unavailable";
  }
}

export async function isTokenRevokedInRedis(
  token: string,
  options?: {
    userId?: string | null;
    issuedAtSeconds?: number;
    jti?: string | null;
  }
): Promise<boolean> {
  return (await checkTokenRevocationInRedis(token, options)) === "revoked";
}

export type CachedAccountStatePayload =
  | {
      blocked: boolean;
      missing?: false;
      tokenVersion: number;
      updatedAt: number;
    }
  | {
      missing: true;
      updatedAt: number;
    };

export type RedisAccountStateRead =
  | { status: "ok"; state: { blocked: boolean; tokenVersion: number } }
  | { status: "missing" }
  | { status: "miss" | "unavailable" };

/**
 * Publie dans Redis le verdict d'état du compte (`blocked` + `tokenVersion`, ou
 * `missing`) afin que `getMaiUser()` vérifie l'autorité de session sans
 * réveiller Neon sur les lectures ordinaires.
 */
export async function publishAccountStateInRedis(
  userId: string,
  state: { blocked: boolean; tokenVersion: number } | { missing: true }
): Promise<boolean> {
  const normalized = userId.trim().toLowerCase();
  if (!normalized || !process.env.REDIS_URL?.trim()) {
    return false;
  }

  let redis: Awaited<ReturnType<typeof getRedisClient>>;
  try {
    redis = await getRedisClient();
  } catch {
    return false;
  }
  if (!redis || redis.isReady === false) {
    return false;
  }

  const isMissing = "missing" in state;
  const payload: CachedAccountStatePayload =
    "missing" in state
      ? { missing: true, updatedAt: Date.now() }
      : {
          blocked: Boolean(state.blocked),
          tokenVersion: Math.max(0, Math.trunc(state.tokenVersion)),
          updatedAt: Date.now(),
        };

  try {
    await redis.set(
      `${ACCOUNT_STATE_PREFIX}${normalized}`,
      JSON.stringify(payload),
      {
        EX: isMissing
          ? MISSING_ACCOUNT_TTL_SECONDS
          : USER_REVOCATION_TTL_SECONDS,
      }
    );
    return true;
  } catch (err) {
    console.warn(
      "[auth/account-state] Publication Redis impossible :",
      err instanceof Error ? err.message : err
    );
    return false;
  }
}

/**
 * Lit l'état d'un compte (`blocked` + `tokenVersion`) depuis Redis.
 *
 * Retourne :
 * - `"ok"` / `"missing"` lorsque Redis fait autorité sans toucher Neon ;
 * - `"miss"` si l'entrée n'est pas encore amorcée ou Redis non configuré ;
 * - `"unavailable"` si `REDIS_URL` est configuré mais muet (repli SQL strict).
 */
export async function readAccountStateFromRedis(
  userId: string
): Promise<RedisAccountStateRead> {
  const normalized = userId.trim().toLowerCase();
  if (!normalized) {
    return { status: "missing" };
  }
  if (!process.env.REDIS_URL?.trim()) {
    return { status: "miss" };
  }

  let redis: Awaited<ReturnType<typeof getRedisClient>>;
  try {
    redis = await getRedisClient();
  } catch {
    return { status: "unavailable" };
  }
  if (!redis || redis.isReady === false) {
    return { status: "unavailable" };
  }

  try {
    const raw = await redis.get(`${ACCOUNT_STATE_PREFIX}${normalized}`);
    if (raw === null) {
      return { status: "miss" };
    }
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") {
      return { status: "miss" };
    }
    if (parsed.missing === true) {
      return { status: "missing" };
    }
    if (
      typeof parsed.blocked === "boolean" &&
      typeof parsed.tokenVersion === "number" &&
      Number.isInteger(parsed.tokenVersion) &&
      parsed.tokenVersion >= 0
    ) {
      return {
        status: "ok",
        state: {
          blocked: parsed.blocked,
          tokenVersion: parsed.tokenVersion,
        },
      };
    }
    return { status: "miss" };
  } catch {
    return { status: "unavailable" };
  }
}
