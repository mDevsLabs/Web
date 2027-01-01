import "server-only";

import {
  runtimeCacheDelete,
  runtimeCacheGet,
  runtimeCacheSet,
} from "@/lib/cache/runtime-cache";
import * as connection from "@/lib/db/queries/connection";
import { legacyIdentityMatchEnabled } from "./legacy-identity";
import * as sessionRevocation from "./session-revocation";

/**
 * Autorité unique de l'état d'un compte pour une session : `is_blocked` et
 * `users.token_version`.
 *
 * Pourquoi un module à part : plusieurs magasins d'état de session coexistaient
 * (`token_blacklist` Postgres, Redis, mémoire locale Next, cache de
 * `settings-cache.ts`) et aucun ne portait la décision « ce compte est-il
 * encore autorisé ? ». Résultat : un compte banni ou supprimé continuait à
 * consommer du quota jusqu'à l'expiration de son JWT, et un mot de passe
 * changé ne révoquait rien.
 *
 * Optimisation CU Neon (I-01) : chaque mutation de compte (`bumpAccountTokenVersion`,
 * blocage, connexion, inscription) publie `{ blocked, tokenVersion }` dans Redis
 * (`auth:account-state:<id>`). Les lectures ordinaires (`getMaiUser`) lisent ce
 * verdict depuis Redis avec un cache mémoire local de **60 secondes** (`ACCOUNT_STATE_TTL_MS`),
 * sans réveiller Neon tant que Redis répond. L'interrogation SQL directe (via
 * `getHttpSql()` serverless sans connexion TCP persistante) est réservée aux
 * fonctions strictes (`getMaiUserStrict`, `requireSensitiveUser`), à l'amorçage
 * initial lors d'un miss Redis et au repli en cas d'indisponibilité Redis.
 */
export const ACCOUNT_STATE_TTL_MS = 60_000;

// Durée de vie maximale d'un JWT de session. Le backend historique signait 7 j
// et le signataire Next 30 j : un jeton pouvait survivre 23 jours à une
// révocation « définitive ». Une seule borne, vérifiée à l'émission ET à la
// lecture (`exp - iat`).
export const SESSION_TOKEN_MAX_LIFETIME_SECONDS = 7 * 24 * 60 * 60;

const ACCOUNT_STATE_MAX_ENTRIES = 5000;
const RUNTIME_CACHE_ACCOUNT_PREFIX = "auth:account-state:";
const RUNTIME_CACHE_ACCOUNT_TTL_SECONDS = Math.ceil(
  ACCOUNT_STATE_TTL_MS / 1000
);

export type AccountState = { blocked: boolean; tokenVersion: number };

export type AccountStateLoad =
  | { status: "ok"; state: AccountState }
  | { status: "missing" }
  | { status: "unavailable" };

type CacheEntry = { expiresAt: number; load: AccountStateLoad };
const stateCache = new Map<string, CacheEntry>();

function normalizeUserId(userId: string): string {
  return userId.trim().toLowerCase();
}

/** Jette l'entrée mémoire et Runtime Cache d'un compte (blocage, révocation, suppression). */
export function invalidateAccountState(userId: string): void {
  if (!userId) return;
  const clean = normalizeUserId(userId);
  stateCache.delete(clean);
  void runtimeCacheDelete(`${RUNTIME_CACHE_ACCOUNT_PREFIX}${clean}`);
}

function writeLocalAccountStateCache(
  cleanKey: string,
  load: AccountStateLoad
): void {
  if (load.status === "unavailable") {
    return;
  }
  if (stateCache.size >= ACCOUNT_STATE_MAX_ENTRIES) {
    const oldest = stateCache.keys().next().value as string | undefined;
    if (oldest) stateCache.delete(oldest);
  }
  stateCache.set(cleanKey, {
    expiresAt: Date.now() + ACCOUNT_STATE_TTL_MS,
    load,
  });
}

/**
 * Synchronise immédiatement l'état du compte dans le cache local (60 s) et
 * dans Redis (`auth:account-state:<userId>`) après connexion ou mutation.
 */
export async function syncAccountState(
  userId: string,
  state: AccountState
): Promise<void> {
  const clean = normalizeUserId(userId || "");
  if (!clean) return;
  writeLocalAccountStateCache(clean, { state, status: "ok" });
  void runtimeCacheSet(
    `${RUNTIME_CACHE_ACCOUNT_PREFIX}${clean}`,
    { state, status: "ok" },
    {
      name: "auth-account-state",
      tags: ["auth-account-state"],
      ttl: RUNTIME_CACHE_ACCOUNT_TTL_SECONDS,
    }
  );
  if (typeof sessionRevocation.publishAccountStateInRedis === "function") {
    await sessionRevocation.publishAccountStateInRedis(clean, state);
  }
}

async function resolveReadSqlClient() {
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (hasDbUrl && typeof connection.getHttpSql === "function") {
    return connection.getHttpSql();
  }
  await connection.dbReady();
  return connection.getRawClient();
}

async function readAccountStateFromSql(
  userId: string
): Promise<AccountStateLoad> {
  // Tests hermétiques : `fetch` est stubbé pour simuler l'API distante, et le
  // driver Neon serverless passe aussi par `fetch`.
  if (process.env.VITEST && !process.env.TEST_WITH_REAL_DB) {
    return { status: "unavailable" };
  }
  try {
    const sql = await resolveReadSqlClient();
    if (!sql) return { status: "unavailable" };

    // L'ID canonique gagne TOUJOURS. La tolérance e-mail / pseudonyme n'est
    // active que sous `CHAT_OWNER_LEGACY_MATCH` : sans elle, une identité
    // héritée ne peut pas désigner le compte d'un autre titulaire.
    const legacy = legacyIdentityMatchEnabled();
    const rows = (await sql`
      SELECT is_blocked, COALESCE(token_version, 0) AS token_version
      FROM users
      WHERE id::text = ${userId}::text
         OR (
           ${legacy}::boolean
           AND (LOWER(username) = LOWER(${userId}) OR LOWER(email) = LOWER(${userId}))
         )
      ORDER BY (id::text = ${userId}::text) DESC, id
      LIMIT 1
    `) as {
      is_blocked: boolean | null;
      token_version: number | string | null;
    }[];
    if (rows.length === 0) {
      // Compte supprimé : son jeton n'a plus aucun porteur. C'est un refus
      // définitif, pas une indisponibilité.
      if (typeof sessionRevocation.publishAccountStateInRedis === "function") {
        void sessionRevocation.publishAccountStateInRedis(userId, {
          missing: true,
        });
      }
      return { status: "missing" };
    }
    const state: AccountState = {
      blocked: rows[0].is_blocked === true,
      tokenVersion: Number(rows[0].token_version || 0),
    };
    if (typeof sessionRevocation.publishAccountStateInRedis === "function") {
      // Amorçage Redis (write-through) : les lectures suivantes n'éveillent
      // plus Neon tant que l'entrée Redis reste fraîche.
      void sessionRevocation.publishAccountStateInRedis(userId, state);
    }
    return {
      state,
      status: "ok",
    };
  } catch {
    return { status: "unavailable" };
  }
}

async function readAccountState(
  userId: string,
  options?: { sqlOnly?: boolean }
): Promise<AccountStateLoad> {
  if (!options?.sqlOnly) {
    if (typeof sessionRevocation.readAccountStateFromRedis === "function") {
      const redisLoad =
        await sessionRevocation.readAccountStateFromRedis(userId);
      if (redisLoad.status === "ok") {
        return { state: redisLoad.state, status: "ok" };
      }
      if (redisLoad.status === "missing") {
        return { status: "missing" };
      }
    }
    const runtimeLoad = await runtimeCacheGet<AccountStateLoad>(
      `${RUNTIME_CACHE_ACCOUNT_PREFIX}${userId}`
    );
    if (
      runtimeLoad &&
      (runtimeLoad.status === "ok" || runtimeLoad.status === "missing")
    ) {
      return runtimeLoad;
    }
  }
  const sqlLoad = await readAccountStateFromSql(userId);
  if (
    !options?.sqlOnly &&
    (sqlLoad.status === "ok" || sqlLoad.status === "missing")
  ) {
    void runtimeCacheSet(`${RUNTIME_CACHE_ACCOUNT_PREFIX}${userId}`, sqlLoad, {
      name: "auth-account-state",
      tags: ["auth-account-state"],
      ttl: RUNTIME_CACHE_ACCOUNT_TTL_SECONDS,
    });
  }
  return sqlLoad;
}

/** Lit l'état du compte (Redis puis cache mémoire local 60 s au plus). */
export async function loadAccountState(
  userId: string,
  options?: { bypassCache?: boolean; sqlOnly?: boolean }
): Promise<AccountStateLoad> {
  const clean = normalizeUserId(userId || "");
  if (!clean) return { status: "missing" };

  if (!options?.bypassCache && !options?.sqlOnly) {
    const cached = stateCache.get(clean);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.load;
    }
  }

  const load = await readAccountState(clean, { sqlOnly: options?.sqlOnly });
  // Une indisponibilité n'est JAMAIS mise en cache : la mémoriser, même
  // quelques secondes, faisait accepter une session (ou refuser un compte
  // bloqué) sur un verdict qu'on savait faux.
  writeLocalAccountStateCache(clean, load);
  return load;
}

export type SessionAuthorityVerdict = "ok" | "refused" | "unavailable";

/**
 * Décide si la session portée par un jeton est encore valide côté compte.
 *
 * `tokenVersion` vient du JWT vérifié (`ver`). Un jeton émis avant un changement
 * de mot de passe, un blocage ou une déconnexion globale porte une version
 * périmée : refus immédiat, sans attendre `exp`.
 *
 * Une base indisponible rend `unavailable` : l'appelant ne peut PAS accepter
 * la session (fail-closed), mais le verdict n'est ni mémorisé ni transformé en
 * révocation — une panne passagère ne doit pas déconnecter 7 jours. Le mode
 * strict n'a donc plus de traitement privilégié pour ce cas.
 */
export async function evaluateSessionAuthority(params: {
  bypassCache?: boolean;
  sqlOnly?: boolean;
  tokenVersion?: number | null;
  userId: string;
}): Promise<SessionAuthorityVerdict> {
  const load = await loadAccountState(params.userId, {
    bypassCache: params.bypassCache,
    sqlOnly: params.sqlOnly,
  });
  if (load.status === "unavailable") {
    return "unavailable";
  }
  if (load.status === "missing" || load.state.blocked) {
    return "refused";
  }
  // L'ABSENCE de `ver` vaut 0, comme pour le mode strict. En revanche, une
  // valeur présente non numérique, non entière ou négative est refusée
  // explicitement (fail-closed) au lieu d'être ignorée par `Number.isFinite`.
  const rawVersion: unknown = params.tokenVersion;
  if (
    rawVersion !== undefined &&
    (typeof rawVersion !== "number" ||
      !Number.isInteger(rawVersion) ||
      rawVersion < 0)
  ) {
    return "refused";
  }
  const payloadVersion = rawVersion ?? 0;
  if (payloadVersion !== load.state.tokenVersion) {
    return "refused";
  }
  return "ok";
}

/**
 * Incrémente `users.token_version` : toutes les sessions du compte sont
 * invalidées, y compris celles déjà en cache sur d'autres instances (la
 * révocation Redis compare `iat`).
 *
 * Retourne la nouvelle version, ou `null` si l'écriture a échoué (la révocation
 * Redis n'est alors pas publiée : mieux vaut ne rien promettre).
 */
export async function bumpAccountTokenVersion(
  userId: string
): Promise<number | null> {
  if (!userId) return null;
  invalidateAccountState(userId);

  let nextVersion: number | null = null;
  let blockedState = false;
  let updatedFromDb = false;
  try {
    await connection.dbReady();
    const sql = connection.getRawClient();
    if (sql) {
      const rows = await sql<
        { is_blocked: boolean | null; token_version: number | string }[]
      >`
        UPDATE users
        SET token_version = COALESCE(token_version, 0) + 1
        WHERE id::text = ${userId}::text
        RETURNING is_blocked, token_version
      `;
      if (rows.length > 0) {
        nextVersion = Number(rows[0].token_version || 0);
        blockedState = rows[0].is_blocked === true;
        updatedFromDb = true;
      }
    }
  } catch (err) {
    console.warn(
      "[auth] Incrément de token_version impossible:",
      err instanceof Error ? err.message : err
    );
  }

  if (
    updatedFromDb &&
    nextVersion !== null &&
    typeof sessionRevocation.publishAccountStateInRedis === "function"
  ) {
    await sessionRevocation.publishAccountStateInRedis(userId, {
      blocked: blockedState,
      tokenVersion: nextVersion,
    });
  }

  // Révocation immédiate pour les instances qui ne liraient pas encore la
  // nouvelle version (cache mémoire ≤ 60 s, Redis lu à chaque requête).
  await sessionRevocation.revokeUserSessionsInRedis(userId);
  return nextVersion;
}
