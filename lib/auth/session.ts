import { jwtVerify } from "jose";
import { cookies } from "next/headers";
import {
  evaluateSessionAuthority,
  invalidateAccountState,
  SESSION_TOKEN_MAX_LIFETIME_SECONDS,
  syncAccountState,
} from "@/lib/auth/account-state";
import { readMaiJwtSecret } from "@/lib/auth/jwt-secret";
import { legacyIdentityMatchEnabled } from "@/lib/auth/legacy-identity";
import {
  MAI_SESSION_AUDIENCES,
  MAI_SESSION_ISSUER,
  MAI_SESSION_REQUIRED_CLAIMS,
  MAI_SESSION_TOKEN_TYPE,
} from "@/lib/auth/session-claims";
import {
  hashSessionToken,
  type RedisRevocationStatus,
  revokeUserSessionsInRedis,
} from "@/lib/auth/session-revocation";
import {
  isProductionEnvironment,
  MAI_API_URL,
  MAI_SESSION_COOKIE,
  MAI_SESSION_COOKIE_LEGACY,
  MAI_SESSION_COOKIE_NAMES,
} from "@/lib/constants";
import {
  DEV_PREVIEW_SESSION_TOKEN,
  getDevPreviewUser,
  isDevPreviewEnabled,
  isDevPreviewToken,
} from "@/lib/dev/preview";
import { isDevPreviewRequestAllowed } from "@/lib/dev/preview-request";
import { getTierChatWeeklyLimit } from "@/lib/plans/tier-limits";

export { MAI_SESSION_COOKIE } from "@/lib/constants";

export type MaiUser = {
  id?: string;
  username: string;
  email: string;
  phone?: string;
  tier: "Free" | "Plus" | "Pro" | "Max" | string;
  avatarUrl?: string | null;
  tokensUsed: number;
  limit: number;
  resetAt?: string;
  weekStart?: string;
  /**
   * Version de session portée par le JWT (`ver`). Sert uniquement à comparer à
   * `users.token_version` : elle n'accorde aucun privilège.
   */
  tokenVersion?: number;
};

// Une seule durée de vie de session pour tout le produit. Le backend
// historique signait 7 j et le signataire Next 30 j : un jeton émis par le
// second survivait 23 jours à une révocation « définitive ». Le cookie suit.
export const MAI_SESSION_MAX_AGE_SECONDS = SESSION_TOKEN_MAX_LIFETIME_SECONDS;

/** Lit le jeton sous le nom courant, puis sous l'ancien nom (transition). */
export function readMaiSessionCookie(cookieStore: {
  get: (name: string) => { value: string } | undefined;
}): string | null {
  for (const name of MAI_SESSION_COOKIE_NAMES) {
    const value = cookieStore.get(name)?.value;
    if (value) {
      return value;
    }
  }
  return null;
}

export async function getMaiSessionToken(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    const token = readMaiSessionCookie(cookieStore);
    if (token) {
      return token;
    }
    return isDevPreviewEnabled() ? DEV_PREVIEW_SESSION_TOKEN : null;
  } catch {
    return isDevPreviewEnabled() ? DEV_PREVIEW_SESSION_TOKEN : null;
  }
}

export async function setMaiSessionToken(token: string) {
  const cookieStore = await cookies();
  cookieStore.set(MAI_SESSION_COOKIE, token, {
    httpOnly: true,
    maxAge: MAI_SESSION_MAX_AGE_SECONDS, // 7 jours, comme le JWT
    path: "/",
    sameSite: "lax",
    // `__Host-` EXIGE `Secure` : un cookie non sécurisé portant ce préfixe est
    // rejeté par le navigateur. En dev HTTP, le nom sans préfixe est utilisé.
    secure: isProductionEnvironment,
  });
  // Ancien nom : supprimé dès qu'une session neuve est posée, pour que le
  // cookie résiduel ne soit pas relu après une déconnexion ou une rotation.
  if (MAI_SESSION_COOKIE !== MAI_SESSION_COOKIE_LEGACY) {
    cookieStore.delete(MAI_SESSION_COOKIE_LEGACY);
  }
}

// Cache de sessions indexé par JETON. Trois garanties :
//  • taille BORNÉE (LRU) : un cache non borné indexé par jeton est un vecteur
//    d'épuisement mémoire — il suffisait d'accumuler des jetons distincts ;
//  • purge des entrées expirées : elles ne restent jamais indéfiniment ;
//  • entrée NÉGATIVE pour un refus DÉFINITIF de l'API distante : sans elle, un
//    client porteur d'un jeton mort ferait interroger le backend à chaque
//    requête. Un simple échec réseau, lui, n'est jamais mis en cache : il ne
//    doit pas faire croire à une déconnexion.
// Le jeton complet n'est jamais journalisé (aucun log ne le contient).
type SessionCacheEntry = {
  user: MaiUser | null;
  expiresAt: number;
  iat?: number;
  jti?: string;
  tokenExp?: number;
  userId?: string;
  tokenVersion?: number;
};

const userCache = new Map<string, SessionCacheEntry>();
// Cache local 60 s aligné sur `ACCOUNT_STATE_TTL_MS` (`lib/auth/account-state.ts`).
// Le cache était à 15 min pour épargner le compute Neon : c'était 15 min
// pendant lesquelles un blocage, une suppression de compte ou un changement de
// mot de passe restaient sans effet côté Next. L'état du compte est désormais
// publié dans Redis (`auth:account-state:*`) et vérifié par `account-state.ts`
// (cache local ≤ 60 s, sans requête Neon sur les lectures ordinaires) : le
// fast-path local ne prolonge jamais une session révoquée au-delà d'une minute.
const CACHE_TTL_MS = 60_000; // 60 secondes de cache en mémoire
const CACHE_DENIED_TTL_MS = 30_000; // refus : fenêtre courte, le temps qu'une
//                                    reconnexion (cookie neuf) prenne effet
const CACHE_MAX_ENTRIES = 500;
const REVOKED_MAX_ENTRIES = 5000;
const REVOKED_MAX_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Jetons valides explicitement révoqués. Cette liste survit à l'expiration
// du cache négatif : une signature locale valide ne doit JAMAIS ressusciter un
// jeton que l'autorité a refusé. Plafonnée en RAM (éviction des plus anciens
// uniquement au-delà du plafond dur ; Redis/token_blacklist restent autoritaires).
// Les jetons à signature HS256 invalide n'entrent JAMAIS dans cette Map (S-06).
const revokedTokens = new Map<string, number>();

function pruneRevoked() {
  const now = Date.now();
  for (const [token, expiresAt] of revokedTokens) {
    if (expiresAt <= now) {
      revokedTokens.delete(token);
    }
  }
}

export function markMaiSessionRevoked(token: string, ttlMs?: number): void {
  const ttl = Math.min(
    Math.max(ttlMs ?? CACHE_DENIED_TTL_MS, CACHE_DENIED_TTL_MS),
    REVOKED_MAX_TTL_MS
  );
  pruneRevoked();
  if (revokedTokens.has(token)) {
    revokedTokens.delete(token);
  } else {
    while (revokedTokens.size >= REVOKED_MAX_ENTRIES) {
      const oldest = revokedTokens.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      revokedTokens.delete(oldest);
    }
  }
  revokedTokens.set(token, Date.now() + ttl);
}

export function getRevokedTokensCacheSize(): number {
  pruneRevoked();
  return revokedTokens.size;
}

export function isMaiSessionRevoked(token: string): boolean {
  const expiresAt = revokedTokens.get(token);
  if (!expiresAt) {
    return false;
  }
  if (Date.now() >= expiresAt) {
    revokedTokens.delete(token);
    return false;
  }
  return true;
}

function readCachedEntry(token: string) {
  const cached = userCache.get(token);
  if (!cached) {
    return null;
  }
  if (Date.now() >= cached.expiresAt) {
    userCache.delete(token);
    return null;
  }
  // Réinsertion : l'ordre d'itération d'un Map sert d'ordre LRU.
  userCache.delete(token);
  userCache.set(token, cached);
  return cached;
}

function cacheUser(
  token: string,
  user: MaiUser | null,
  expiresAt: number,
  meta?: {
    iat?: number;
    jti?: string;
    tokenExp?: number;
    tokenVersion?: number;
    userId?: string;
  }
) {
  if (userCache.size >= CACHE_MAX_ENTRIES) {
    const oldest = userCache.keys().next().value as string;
    userCache.delete(oldest);
    remoteFallbackNotices.delete(oldest);
  }
  userCache.set(token, {
    expiresAt,
    iat: meta?.iat,
    jti: meta?.jti,
    tokenExp: meta?.tokenExp,
    tokenVersion: meta?.tokenVersion,
    user,
    userId: meta?.userId,
  });
}

// Diagnostic « repli distant » : une seule ligne par jeton, et uniquement
// hors production (en production le silence évite de révéler la configuration
// de déploiement).
const remoteFallbackNotices = new Set<string>();

function noteRemoteValidation(
  token: string,
  reason: "no_secret" | "signature" | "unreachable"
) {
  if (
    process.env.NODE_ENV === "production" ||
    remoteFallbackNotices.has(token)
  ) {
    return;
  }
  if (remoteFallbackNotices.size >= CACHE_MAX_ENTRIES) {
    remoteFallbackNotices.clear();
  }
  remoteFallbackNotices.add(token);
  console.warn(
    reason === "no_secret"
      ? "[auth] MAI_JWT_SECRET absent : session contrôlée par l'API distante."
      : reason === "signature"
        ? "[auth] Signature locale refusée : session contrôlée par l'API distante."
        : "[auth] API de session injoignable : repli local temporaire sur la signature HS256."
  );
}

let _jwtSecret: Uint8Array | null | undefined;

function getJwtSecret(): Uint8Array | null {
  if (_jwtSecret === undefined) {
    _jwtSecret = readMaiJwtSecret();
    if (!_jwtSecret && process.env.NODE_ENV === "production") {
      // Signal fort : sans clé locale, la vérification est déléguée à l'API
      // distante (ligne suivante du flux d'authentification).
      console.warn(
        "[auth] MAI_JWT_SECRET absent ou trop court : vérification des sessions déléguée à l'API distante."
      );
    }
  }
  return _jwtSecret;
}

// Vérifie la signature HS256 du JWT — un payload décodé sans vérification
// serait forgeable par n'importe quel client (élévation de tier, IDOR).
export async function verifyJwtPayload(token: string): Promise<any | null> {
  const secret = getJwtSecret();
  if (!secret) {
    return null;
  }
  try {
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ["HS256"],
      audience: [...MAI_SESSION_AUDIENCES],
      issuer: MAI_SESSION_ISSUER,
      // Un jeton d'un autre usage (SSE `sse_stream`, Vibe local, PIN) est signé
      // avec le MÊME secret : le `typ` et les claims de session sont le seul
      // discriminant. `jti` permet la révocation d'une session, `ver` la
      // révocation du compte entier.
      requiredClaims: [...MAI_SESSION_REQUIRED_CLAIMS],
    });
    // Contrôle redondant mais explicite : le chemin décide de l'accès.
    if (
      payload.iss !== MAI_SESSION_ISSUER ||
      payload.typ !== MAI_SESSION_TOKEN_TYPE
    ) {
      return null;
    }
    // Borne de durée de vie INCONDITIONNELLE : un jeton de 30 j signé par un
    // autre émetteur est refusé même si sa signature correspond. La révocation
    // globale et la version de session n'ont de sens que si aucun jeton ne vit
    // plus de 7 j.
    if (
      typeof payload.iat !== "number" ||
      typeof payload.exp !== "number" ||
      payload.exp - payload.iat > SESSION_TOKEN_MAX_LIFETIME_SECONDS + 60
    ) {
      return null;
    }
    // Un claim `ver` présent mais non numérique/entier/négatif est rejeté
    // immédiatement (fail-closed) afin d'éviter tout contournement de révocation.
    if (
      payload.ver !== undefined &&
      (typeof payload.ver !== "number" ||
        !Number.isInteger(payload.ver) ||
        payload.ver < 0)
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

async function checkRevokedInRedis(
  token: string,
  payload?: Record<string, unknown> | null
): Promise<RedisRevocationStatus> {
  if (!process.env.REDIS_URL?.trim()) {
    return "active";
  }
  try {
    const { checkTokenRevocationInRedis } = await import(
      "./session-revocation"
    );
    const rawUserId = payload?.sub || payload?.id || payload?.email;
    return await checkTokenRevocationInRedis(token, {
      issuedAtSeconds:
        typeof payload?.iat === "number" ? payload.iat : undefined,
      jti: typeof payload?.jti === "string" ? payload.jti : undefined,
      userId: rawUserId ? String(rawUserId) : undefined,
    });
  } catch {
    return "unavailable";
  }
}

async function revokeSessionInRedis(token: string): Promise<void> {
  if (!process.env.REDIS_URL?.trim()) {
    return;
  }
  try {
    const { revokeTokenInRedis } = await import("./session-revocation");
    await revokeTokenInRedis(token);
  } catch {
    // Non bloquant : l'expiration du JWT borne la fenêtre résiduelle.
  }
}

export async function removeMaiSessionToken() {
  const cookieStore = await cookies();
  const token = readMaiSessionCookie(cookieStore);
  if (token) {
    userCache.delete(token);
    remoteFallbackNotices.delete(token);
    markMaiSessionRevoked(token);
    await revokeSessionInRedis(token);
  }
  for (const name of MAI_SESSION_COOKIE_NAMES) {
    cookieStore.delete(name);
  }
}

// Invalidation ciblée du cache utilisateur après une mutation de profil
// (avatar, username, téléphone…) : la session reste valide, seule la copie en
// mémoire est jetée pour que la prochaine requête relise l'amont.
export function invalidateMaiUserCache(token: string): void {
  userCache.delete(token);
}

/**
 * Invalide TOUTES les sessions d'un compte dans cette instance et publie la
 * révocation pour les autres (Redis). À appeler dès qu'un blocage, un
 * changement de mot de passe, une déconnexion globale ou une suppression doit
 * prendre effet sans attendre l'expiration du JWT.
 */
export async function invalidateMaiUserSessions(
  userId: string,
  options?: { keepToken?: string | null }
): Promise<void> {
  if (!userId) return;
  invalidateAccountState(userId);

  for (const [token, entry] of userCache) {
    if (entry.userId === userId) {
      userCache.delete(token);
      if (token !== options?.keepToken) {
        markMaiSessionRevoked(token);
      }
    }
  }
  await revokeUserSessionsInRedis(userId);
}

// Retire le cookie de session UNIQUEMENT s'il porte encore le jeton refusé.
// Une déconnexion concurrente ou une reconnexion (nouveau cookie) ne doit pas
// être écrasée par un refus concernant l'ancien jeton. Les Server Components
// n'autorisent pas l'écriture de cookies : l'échec est ignoré, le jeton reste
// refusé côté serveur.
async function clearSessionCookieIfMatches(token: string): Promise<void> {
  try {
    const cookieStore = await cookies();
    for (const name of MAI_SESSION_COOKIE_NAMES) {
      if (cookieStore.get(name)?.value === token) {
        cookieStore.delete(name);
      }
    }
  } catch {
    // Contexte en lecture seule (RSC), test ou CLI : rien à effacer ici.
  }
}

// Projette un payload JWT VÉRIFIÉ (signature HS256 + expiration contrôlées par
// `verifyJwtPayload`) en utilisateur. `null` si le payload ne porte aucune
// identité exploitable.
function userFromVerifiedPayload(payload: any): MaiUser | null {
  if (!(payload.email || payload.sub)) {
    return null;
  }
  // Double contrôle d'expiration : `jose` la vérifie déjà, mais ce chemin
  // décide de l'accès — la garde reste ici, explicite.
  if (!payload.exp || payload.exp * 1000 <= Date.now()) {
    return null;
  }
  if (
    payload.ver !== undefined &&
    (typeof payload.ver !== "number" ||
      !Number.isInteger(payload.ver) ||
      payload.ver < 0)
  ) {
    return null;
  }
  return {
    avatarUrl: payload.avatarUrl || null,
    email: payload.email || "",
    id: payload.id
      ? String(payload.id)
      : payload.sub
        ? String(payload.sub)
        : payload.email || "",
    limit: Number(payload.limit || getTierChatWeeklyLimit(payload.tier)),
    phone: payload.phone || "",
    resetAt: payload.resetAt,
    tier: payload.tier || "Free",
    tokensUsed: Number(payload.tokensUsed || 0),
    tokenVersion: payload.ver ?? 0,
    username: payload.username || payload.name || "Utilisateur",
    weekStart: payload.weekStart,
  };
}

export type MaiSessionResolution =
  | { status: "ok"; user: MaiUser }
  // L'API a répondu et a refusé le jeton : décision définitive, elle mérite
  // d'être mémorisée pour ne pas la redemander à chaque requête.
  | { status: "refused" }
  // Panne réseau / délai dépassé : décision INCONCLUANTE. La distinguer du
  // refus évite de faire apparaître une déconnexion alors que la session est
  // parfaitement valide.
  | { status: "unreachable" };

// Déduplication des résolutions distantes en vol (évite les rafales de requêtes
// fetch concurrentes vers le backend lors du chargement des routes).
const inFlightResolutions = new Map<string, Promise<MaiSessionResolution>>();
const REMOTE_AUTH_TIMEOUT_MS = 10_000;

async function resolveUserFromDb(
  token: string,
  verifiedPayload: any | null
): Promise<MaiSessionResolution | null> {
  // Dans les tests unitaires hermétiques où fetch est stubbé pour tester l'API distante,
  // ne pas interroger Neon (le driver serverless utilise fetch, qui serait intercepté).
  if (process.env.VITEST && !process.env.TEST_WITH_REAL_DB) {
    return null;
  }

  try {
    const queriesMod = (await import("@/lib/db/queries")) as unknown as {
      dbReady: () => Promise<unknown>;
      getHttpSql?: () => unknown;
      getRawClient: () => unknown;
    };
    const hasDbUrl = Boolean(
      process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
    );
    let rawSql: unknown;
    if (
      hasDbUrl &&
      Object.hasOwn(queriesMod, "getHttpSql") &&
      typeof queriesMod.getHttpSql === "function"
    ) {
      rawSql = queriesMod.getHttpSql();
    } else {
      await queriesMod.dbReady();
      rawSql = queriesMod.getRawClient();
    }
    if (!rawSql) return null;
    const sql = rawSql as <T = Record<string, unknown>>(
      strings: TemplateStringsArray,
      ...values: unknown[]
    ) => Promise<T[]>;

    const userId =
      verifiedPayload?.sub || verifiedPayload?.id || verifiedPayload?.email;
    const payloadEmail = String(verifiedPayload?.email || "")
      .trim()
      .toLowerCase();
    const payloadUsername = String(verifiedPayload?.username || "")
      .trim()
      .toLowerCase();
    if (!userId && !payloadEmail) return null;

    // Semaine courante : elle entre dans la requête unique ci-dessous.
    const now = new Date();
    const day = now.getUTCDay();
    const diff = now.getUTCDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), diff)
    );
    const weekStartStr = monday.toISOString().split("T")[0];
    const nextMonday = new Date(monday.getTime() + 7 * 24 * 60 * 60 * 1000);

    // La liste noire ne contient plus de JWT en clair pour les nouvelles
    // entrées : elle porte l'empreinte SHA-256 du jeton, ou son `jti`. Les
    // jetons antérieurs restent couverts par la forme brute.
    const jtiValue =
      typeof verifiedPayload?.jti === "string" && verifiedPayload.jti
        ? verifiedPayload.jti
        : "";
    const tokenHash = hashSessionToken(token);
    const revocationLabels = {
      jti: `jti:${jtiValue}`,
      token: `sha256:${tokenHash}`,
    };
    // La tolérance e-mail / pseudonyme est une décision d'exploitation. Sans
    // elle, SEUL l'ID canonique résout le porteur : une adresse libérée puis
    // réattribuée ne peut plus détourner le jeton de l'ancien titulaire.
    const legacy = legacyIdentityMatchEnabled();
    const exactId = String(userId);

    /**
     * UNE requête, trois lectures : révocation, compte, consommation.
     *
     * Les trois étaient séquentielles (blacklist, users, weekly_usage) : trois
     * allers-retours Neon à chaque session non cachée, donc à chaque instance
     * froide. Ici la consommation est une sous-requête corrélée : elle ne coûte
     * pas un aller-retour de plus. Si `weekly_usage` manque (base neuve), la
     * requête échoue et la résolution délègue à l'API émettrice, qui reste
     * l'autorité — jamais un refus inventé.
     *
     * `numeric_id` ne caste que les identifiants numériques : un uuid ou un
     * e-mail ne doit pas faire échouer l'expression.
     */
    const rows = await sql<{
      avatar_url: string | null;
      email: string | null;
      id: string | null;
      is_blocked: boolean | null;
      phone: string | null;
      revoked: boolean;
      tier: string | null;
      token_version: number | string | null;
      tokens_used: number | string;
      username: string | null;
    }>`
      WITH revoked AS (
        SELECT 1 AS hit FROM token_blacklist
        WHERE token IN (${revocationLabels.token}, ${revocationLabels.jti})
           OR (
             token NOT LIKE 'sha256:%'
             AND token NOT LIKE 'jti:%'
             AND encode(sha256(convert_to(token, 'UTF8')), 'hex') = ${tokenHash}
           )
        LIMIT 1
      ), candidate AS (
        SELECT
          id::text AS id,
          email,
          username,
          tier,
          phone,
          avatar_url,
          is_blocked,
          COALESCE(token_version, 0) AS token_version,
          CASE WHEN id::text ~ '^[0-9]+$' THEN id::text::bigint END AS numeric_id
        FROM users
        WHERE LOWER(COALESCE(username, '')) NOT IN ('mai', 'bot')
          AND LOWER(COALESCE(email, '')) <> 'mai@vibe.ai'
          AND (
            id::text = ${exactId}::text
            OR (
              ${legacy}::boolean
              AND (
                (${payloadEmail} <> '' AND email IS NOT NULL AND LOWER(email) = ${payloadEmail})
                OR (${payloadUsername} <> '' AND username IS NOT NULL AND LOWER(username) = ${payloadUsername})
                OR (email IS NOT NULL AND LOWER(email) = LOWER(${exactId}))
                OR (username IS NOT NULL AND LOWER(username) = LOWER(${exactId}))
              )
            )
          )
        ORDER BY
          (id::text = ${exactId}::text) DESC,
          (${legacy}::boolean AND ${payloadEmail} <> '' AND email IS NOT NULL AND LOWER(email) = ${payloadEmail}) DESC,
          (${legacy}::boolean AND ${payloadUsername} <> '' AND username IS NOT NULL AND LOWER(username) = ${payloadUsername}) DESC,
          id
        LIMIT 1
      )
      SELECT
        (SELECT count(*) FROM revoked) > 0 AS revoked,
        candidate.id,
        candidate.email,
        candidate.username,
        candidate.tier,
        candidate.phone,
        candidate.avatar_url,
        candidate.is_blocked,
        candidate.token_version,
        COALESCE((
          SELECT wu.tokens_used
          FROM weekly_usage wu
          WHERE wu.user_id = candidate.numeric_id
            AND wu.week_start = ${weekStartStr}::date
          LIMIT 1
        ), 0)::bigint AS tokens_used
      FROM (SELECT 1) AS one
      LEFT JOIN candidate ON TRUE
    `;

    const row = rows[0];
    if (!row || row.revoked) {
      return { status: "refused" };
    }
    if (!row.id) {
      // La base a répondu et ne connaît aucun porteur pour ce jeton : le compte
      // a été supprimé. Un `sub` orphelin ne doit plus ouvrir `/cloud/upload`,
      // `/request-delete-account` ni le temps réel pendant 7 jours — c'est un
      // refus définitif, pas une délégation à l'API distante.
      return { status: "refused" };
    }
    if (row.is_blocked === true) {
      return { status: "refused" };
    }

    // Version de session : un jeton émis avant un changement de mot de passe,
    // un blocage ou une déconnexion globale porte une version périmée.
    // Un claim `ver` présent mais non numérique/entier/négatif est refusé
    // explicitement (fail-closed) au lieu d'être ignoré via `Number.isFinite`.
    const rawVer = (verifiedPayload as { ver?: unknown } | null)?.ver;
    if (
      rawVer !== undefined &&
      (typeof rawVer !== "number" || !Number.isInteger(rawVer) || rawVer < 0)
    ) {
      return { status: "refused" };
    }
    const payloadVersion = rawVer ?? 0;
    if (payloadVersion !== Number(row.token_version || 0)) {
      return { status: "refused" };
    }

    if (typeof syncAccountState === "function") {
      await syncAccountState(row.id, {
        blocked: false,
        tokenVersion: Number(row.token_version || 0),
      });
    }

    const tier = row.tier || "Free";
    return {
      status: "ok",
      user: {
        avatarUrl: row.avatar_url || null,
        email: row.email || "",
        id: row.id,
        limit: getTierChatWeeklyLimit(tier),
        phone: row.phone || "",
        resetAt: nextMonday.toISOString(),
        tier,
        tokensUsed: Number(row.tokens_used || 0),
        username: row.username || "Utilisateur",
        weekStart: weekStartStr,
      },
    };
  } catch {
    return null;
  }
}

// Résolution de l'identité par la base locale ou l'API distante. C'est elle qui a émis le jeton :
// seule elle peut dire s'il est encore valide, si le compte est bloqué et quel
// est le forfait actuel. Le payload local n'est consulté qu'en repli technique
// lorsque l'API est injoignable, et jamais s'il a déjà été refusé.
async function resolveUserFromApi(
  token: string,
  verifiedPayload: any | null
): Promise<MaiSessionResolution> {
  const existing = inFlightResolutions.get(token);
  if (existing) {
    return existing;
  }

  const resolutionPromise = (async (): Promise<MaiSessionResolution> => {
    // 1. Accès direct prioritaire à Neon PostgreSQL
    const dbResolution = await resolveUserFromDb(token, verifiedPayload);
    if (dbResolution) {
      return dbResolution;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        REMOTE_AUTH_TIMEOUT_MS
      );
      const res = await fetch(`${MAI_API_URL}/usage`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      }).finally(() => clearTimeout(timeout));

      // 401/403 : refus explicite de l'autorité (jeton révoqué, compte bloqué).
      // Les 5xx et 429 sont des indisponibilités : elles ne révoquent rien.
      if (res.status === 401 || res.status === 403) {
        return { status: "refused" };
      }
      if (!res.ok) {
        return { status: "unreachable" };
      }
      const data = await res.json().catch(() => null);
      if (!data || typeof data !== "object") {
        return { status: "unreachable" };
      }
      if (data.error) {
        return { status: "refused" };
      }

      const userId = data.id
        ? String(data.id)
        : verifiedPayload?.sub
          ? String(verifiedPayload.sub)
          : undefined;

      return {
        status: "ok",
        user: {
          avatarUrl: data.avatarUrl || null,
          email: data.email || "",
          id: userId || data.email,
          limit: Number(data.limit || getTierChatWeeklyLimit(data.tier)),
          phone: data.phone || "",
          resetAt: data.resetAt,
          tier: data.tier || "Free",
          tokensUsed: Number(data.tokensUsed || 0),
          username: data.username || "Utilisateur",
          weekStart: data.weekStart,
        },
      };
    } catch (error: any) {
      if (error?.name === "AbortError") {
        console.warn(
          `[auth] Délai dépassé (${REMOTE_AUTH_TIMEOUT_MS}ms) lors de la récupération utilisateur mAI.`
        );
      } else {
        console.error("Erreur récupération utilisateur mAI:", error);
      }
      return { status: "unreachable" };
    } finally {
      inFlightResolutions.delete(token);
    }
  })();

  inFlightResolutions.set(token, resolutionPromise);
  return resolutionPromise;
}

// Refus définitif d'un jeton : mémorisé (négatif court) et propagé au cookie
// quand le contexte le permet.
async function refuseToken(
  token: string,
  payload?: { exp?: number } | null
): Promise<MaiSessionResolution> {
  const ttlMs =
    payload?.exp && Number.isFinite(payload.exp)
      ? payload.exp * 1000 - Date.now()
      : REVOKED_MAX_TTL_MS;
  markMaiSessionRevoked(token, ttlMs);
  cacheUser(token, null, Date.now() + CACHE_DENIED_TTL_MS);
  await clearSessionCookieIfMatches(token);
  return { status: "refused" };
}

/**
 * Résolution complète d'une session mAI, avec la distinction
 * refus définitif / indisponibilité.
 *
 * Optimisation CU Neon (I-01) :
 * - Par défaut (`getMaiUser()`, lectures ordinaires), un jeton HS256 vérifié
 *   localement est validé via Redis (`auth:revoked:*` + `auth:account-state:*`,
 *   cache mémoire local ≤ 60 s) **sans interroger Neon** tant que Redis répond.
 * - Neon n'est interrogé (via `getHttpSql()` serverless) que sur miss Redis,
 *   en repli si Redis est indisponible, ou en mode strict (`getMaiUserStrict` /
 *   `requireSensitiveUser` avec `strict: true`) pour trancher `token_blacklist`,
 *   `is_blocked` et `token_version`.
 */
export async function resolveMaiSession(
  tokenInput?: string | null,
  options?: { strict?: boolean }
): Promise<MaiSessionResolution> {
  const token = tokenInput || (await getMaiSessionToken());
  // Le mode aperçu est confiné à la boucle locale ICI AUSSI : `proxy.ts` n'est
  // pas le seul point d'entrée (routes, Server Actions, appels directs).
  if (
    (await isDevPreviewRequestAllowed()) &&
    (!token || isDevPreviewToken(token))
  ) {
    return { status: "ok", user: getDevPreviewUser() };
  }
  if (!token) {
    return { status: "refused" };
  }
  // Le jeton d'aperçu n'a de valeur que sur la boucle locale. Hors de cet hôte,
  // il ne doit jamais être délégué à l'API émettrice : celle-ci le refuserait
  // (ou serait injoignable), et l'utilisateur verrait « indisponible » au lieu
  // du refus explicite.
  if (isDevPreviewToken(token)) {
    return { status: "refused" };
  }

  const strict = options?.strict === true;

  // Un refus explicite est définitif : ni le cache ni la signature locale ne
  // peuvent le rétablir.
  if (isMaiSessionRevoked(token)) {
    return { status: "refused" };
  }

  if (!strict) {
    const cached = readCachedEntry(token);
    if (cached) {
      if (!cached.user) {
        return { status: "refused" };
      }
      // F-11 : Redis est interrogé AVANT le cache positif (60 s), afin qu'une
      // révocation publiée sur une autre instance rejette le jeton sans délai.
      const cachedRedisStatus = await checkRevokedInRedis(token, {
        email: cached.user.email,
        iat: cached.iat,
        id: cached.userId || cached.user.id,
        jti: cached.jti,
        sub: cached.userId || cached.user.id,
      });
      if (cachedRedisStatus === "revoked") {
        userCache.delete(token);
        return refuseToken(
          token,
          cached.tokenExp ? { exp: cached.tokenExp } : null
        );
      }
      if (cachedRedisStatus === "unavailable") {
        // Fail-closed : Redis configuré mais muet. On consulte Neon
        // (`token_blacklist` + `users`), sans jamais valider sur le cache local.
        const dbFallback = await resolveUserFromDb(token, {
          email: cached.user.email,
          id: cached.userId || cached.user.id,
          jti: cached.jti,
          sub: cached.userId || cached.user.id,
          username: cached.user.username,
          ver: cached.tokenVersion,
        });
        if (dbFallback?.status === "refused") {
          userCache.delete(token);
          return refuseToken(
            token,
            cached.tokenExp ? { exp: cached.tokenExp } : null
          );
        }
        if (dbFallback?.status === "ok") {
          return dbFallback;
        }
        userCache.delete(token);
        return { status: "unreachable" };
      }
      // Le cache n'est jamais une autorisation : `is_blocked` et
      // `token_version` sont revérifiés via Redis `auth:account-state:*`
      // (cache mémoire local ≤ 60 s, sans requête Neon sur lectures ordinaires).
      // Un compte banni reçoit donc un refus dans la fenêtre du TTL ou
      // immédiatement via `auth:revoked-user:*`.
      const verdict = await evaluateSessionAuthority({
        tokenVersion: cached.tokenVersion,
        userId: cached.userId || cached.user.id || cached.user.email,
      });
      if (verdict === "refused") {
        return refuseToken(
          token,
          cached.tokenExp ? { exp: cached.tokenExp } : null
        );
      }
      if (verdict === "unavailable") {
        // Fail-closed : une autorité muette n'est pas une autorisation. Le
        // refus reste INCONCLUSIF (`unreachable`) : marquer le jeton révoqué
        // transformerait une panne de base en déconnexion de 7 jours.
        return { status: "unreachable" };
      }
      return { status: "ok", user: cached.user };
    }
  }

  const hasSecret = getJwtSecret() !== null;
  const payload = hasSecret ? await verifyJwtPayload(token) : null;
  // S-06 : si MAI_JWT_SECRET est configuré et que la signature/structure HS256
  // est invalide, refus local IMMÉDIAT sans appel sortant vers MAI_API_URL et
  // sans mémorisation en `revokedTokens` (empêche le remplissage RAM + DoS).
  if (hasSecret && !payload) {
    return { status: "refused" };
  }
  const localUser = payload ? userFromVerifiedPayload(payload) : null;

  // Vérification Redis distribuée avant toute décision optimiste ou distante.
  const redisRevocation = await checkRevokedInRedis(token, payload);
  if (redisRevocation === "revoked") {
    return refuseToken(token, payload);
  }
  if (redisRevocation === "unavailable") {
    // Redis configuré mais en panne : on consulte Neon (`token_blacklist`)
    // sans jamais utiliser le fast-path HS256 ni le repli `localUser`.
    const dbFallback = await resolveUserFromDb(token, payload);
    if (dbFallback?.status === "refused") {
      return refuseToken(token, payload);
    }
    if (dbFallback?.status === "ok") {
      return dbFallback;
    }
    return { status: "unreachable" };
  }

  // Fast-path pour les lectures ordinaires dès lors que la signature HS256 et
  // l'expiration du jeton sont valides localement. Le forfait du payload n'est
  // JAMAIS une autorisation : `requirePaidPlan` relit `users.tier` par
  // `getPersistedTier`, et la version de session est comparée à la base.
  if (!strict && localUser) {
    const verdict = await evaluateSessionAuthority({
      tokenVersion: localUser.tokenVersion,
      userId: localUser.id || localUser.email,
    });
    if (verdict === "refused") {
      return refuseToken(token, payload);
    }
    if (verdict === "unavailable") {
      // Un compte banni gardait l'accès pendant toute une panne Neon. On ne
      // répond ni « ok » ni « révoqué » : inconclusif, l'appelant affiche une
      // indisponibilité et réessaie.
      return { status: "unreachable" };
    }
    cacheUser(token, localUser, Date.now() + CACHE_TTL_MS, {
      iat: typeof payload?.iat === "number" ? payload.iat : undefined,
      jti: typeof payload?.jti === "string" ? payload.jti : undefined,
      tokenExp: typeof payload?.exp === "number" ? payload.exp : undefined,
      tokenVersion: localUser.tokenVersion,
      userId: localUser.id || localUser.email,
    });
    return { status: "ok", user: localUser };
  }

  if (!localUser) {
    // Le chemin rapide n'a pas conclu (secret absent ou signature divergente) :
    // c'est l'API émettrice qui tranche, et le diagnostic le dit.
    noteRemoteValidation(token, hasSecret ? "signature" : "no_secret");
  }

  const resolution = await resolveUserFromApi(token, payload);
  if (resolution.status === "ok") {
    cacheUser(token, resolution.user, Date.now() + CACHE_TTL_MS, {
      iat: typeof payload?.iat === "number" ? payload.iat : undefined,
      jti: typeof payload?.jti === "string" ? payload.jti : undefined,
      tokenExp: typeof payload?.exp === "number" ? payload.exp : undefined,
      tokenVersion: localUser?.tokenVersion,
      userId: resolution.user.id || resolution.user.email,
    });
    return resolution;
  }
  if (resolution.status === "refused") {
    // Un refus explicite est définitif pour CE jeton. Sans payload vérifiable,
    // on applique la borne maximale (7 jours) : une panne ultérieure ne doit
    // pas réhabiliter un jeton que l'autorité a refusé.
    return refuseToken(token, payload);
  }

  return { status: "unreachable" };
}

/**
 * Résolution stricte (base / API obligatoire) pour les actions sensibles
 * (changement de forfait, profil, mot de passe, e-mail, administration).
 */
export async function resolveMaiSessionStrict(
  tokenInput?: string | null
): Promise<MaiSessionResolution> {
  return resolveMaiSession(tokenInput, { strict: true });
}

export async function getMaiUser(
  tokenInput?: string | null
): Promise<MaiUser | null> {
  const resolution = await resolveMaiSession(tokenInput);
  return resolution.status === "ok" ? resolution.user : null;
}

export async function getMaiUserStrict(
  tokenInput?: string | null
): Promise<MaiUser | null> {
  const resolution = await resolveMaiSessionStrict(tokenInput);
  return resolution.status === "ok" ? resolution.user : null;
}
