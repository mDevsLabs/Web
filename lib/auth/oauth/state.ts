import "server-only";

import { createHmac, hkdfSync, randomBytes } from "node:crypto";
import { getSafeReturnTo } from "@/lib/auth/return-to";
import { getRedisClient } from "@/lib/cache/redis-client";
import { decrypt, encrypt, isEncryptionConfigured } from "@/lib/mcp/encryption";
import { createPkcePair } from "@/lib/mcp/oauth/shared";
import { callbackUriFor } from "@/lib/plugins/core/oauth-state";
import { isCloudflareRuntime, isNetlifyPreview } from "@/lib/runtime/platform";
import { resoudreOrigineRequeteDepuisEntetes } from "@/lib/security/origine-confiance-pure";
import { timingSafeCompare } from "@/lib/security/timing";
import { readEnv } from "@/lib/utils/env";
import type { AuthOAuthProviderSpec } from "./config";
import type { AuthOAuthProviderId } from "./providers";

/**
 * État OAuth anti-CSRF, transactions PKCE et preuves courtes de
 * ré-authentification pour la connexion mAI.
 *
 * Réutilise `MCP_ENCRYPTION_KEY` comme clé maîtresse mais isole strictement
 * les contextes HKDF/AAD et les préfixes Redis de ceux des connecteurs plugins.
 */

export type AuthOAuthFlowMode = "link" | "login" | "verify";

export const AUTH_OAUTH_STATE_TTL_S = 5 * 60;
export const AUTH_OAUTH_COOKIE_MAX_AGE_S = 10 * 60;
export const AUTH_OAUTH_REAUTH_TTL_S = 2 * 60;

const STATE_COOKIE_PREFIX = "mai_auth_oauth_nonce-";
const REAUTH_COOKIE_PREFIX = "mai_auth_oauth_reauth-";
const NONCE_REDIS_PREFIX = "mai:auth:oauth:nonce:";
const TXN_REDIS_PREFIX = "mai:auth:oauth:txn:";
const REAUTH_REDIS_PREFIX = "mai:auth:oauth:reauth:";

/**
 * Garde anti-rejeu bornée en mémoire d'isolat pour Cloudflare Workers (où
 * Redis TCP est indisponible). La transaction PKCE vit dans le cookie HttpOnly
 * scellé AES-256-GCM + HMAC (`v: 2`) effacé au callback, et cette table bloque
 * en plus toute réutilisation du même nonce dans l'isolat.
 */
const CF_REPLAY_CACHE_MAX = 2000;
const consumedCloudflareNonces = new Map<string, number>();

function markCloudflareNonceConsumed(
  key: string,
  expiresAtMs: number
): boolean {
  const now = Date.now();
  const existing = consumedCloudflareNonces.get(key);
  if (existing !== undefined && existing >= now) {
    return false;
  }
  if (consumedCloudflareNonces.size >= CF_REPLAY_CACHE_MAX) {
    for (const [candidate, exp] of consumedCloudflareNonces) {
      if (exp < now) {
        consumedCloudflareNonces.delete(candidate);
      }
    }
    while (consumedCloudflareNonces.size >= CF_REPLAY_CACHE_MAX) {
      const oldest = consumedCloudflareNonces.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      consumedCloudflareNonces.delete(oldest);
    }
  }
  consumedCloudflareNonces.set(key, expiresAtMs);
  return true;
}

type SealedAuthState = {
  m: AuthOAuthFlowMode;
  n: string;
  p: AuthOAuthProviderId;
  r: string;
  u?: string;
  x: number;
};

type StoredAuthTxn = {
  codeVerifier?: string;
  mode: AuthOAuthFlowMode;
  returnTo: string;
  /** Preuve que le step-up TOTP a été validé avant le démarrage du flux `link` (R-02c). */
  stepUpTotpVerified?: boolean;
  userId?: string;
  /** Contexte du challenge d'étape 2 porté en mode `verify` (liaison différée R-02b). */
  verifyHasPendingOAuthLink?: boolean;
  verifyJti?: string;
  verifyLoginMethod?: string;
};

function stateContext(provider: AuthOAuthProviderId): string {
  return `auth:oauth:state:${provider}`;
}

function txnContext(provider: AuthOAuthProviderId, nonce: string): string {
  return `auth:oauth:txn:${nonce}:${provider}`;
}

function deriveMacKey(purpose: string): Buffer | null {
  const master = readEnv("MCP_ENCRYPTION_KEY");
  if (!master) {
    return null;
  }
  return Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.from(master, "utf8"),
      Buffer.from("mai:auth:oauth:salt:v1", "utf8"),
      Buffer.from(purpose, "utf8"),
      32
    )
  );
}

function signCookiePayload(
  payload: Record<string, unknown>,
  purpose: string
): string | null {
  const key = deriveMacKey(purpose);
  if (!key) {
    return null;
  }
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const mac = createHmac("sha256", key).update(encoded).digest("base64url");
  return `${encoded}.${mac}`;
}

function verifyCookiePayload(
  rawCookie: string | undefined,
  purpose: string
): Record<string, unknown> | null {
  if (!rawCookie) {
    return null;
  }
  const dotIdx = rawCookie.indexOf(".");
  if (dotIdx <= 0 || dotIdx === rawCookie.length - 1) {
    return null;
  }
  const key = deriveMacKey(purpose);
  if (!key) {
    return null;
  }
  const encoded = rawCookie.slice(0, dotIdx);
  const providedMac = rawCookie.slice(dotIdx + 1);
  const expectedMac = createHmac("sha256", key)
    .update(encoded)
    .digest("base64url");
  if (!timingSafeCompare(providedMac, expectedMac)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function authOAuthNonceCookieName(
  provider: AuthOAuthProviderId
): string {
  return `${STATE_COOKIE_PREFIX}${provider}`;
}

export function authOAuthReauthCookieName(
  provider: AuthOAuthProviderId
): string {
  return `${REAUTH_COOKIE_PREFIX}${provider}`;
}

export function authOAuthCookiePath(basePath = ""): string {
  return `${basePath.replace(/\/+$/, "")}/api/auth/oauth`;
}

function newRandomNonce(): string {
  return randomBytes(16).toString("base64url");
}

/**
 * Indique si le runtime courant autorise le repli sur cookie HttpOnly scellé
 * AES-256-GCM + HMAC (`v: 2`) avec cache anti-rejeu borné lorsque Redis est
 * absent ou indisponible (Cloudflare Workers ou preview Netlify).
 */
function canUseSealedCookieFallback(): boolean {
  return isCloudflareRuntime() || isNetlifyPreview();
}

export function authCallbackUrl(params: {
  forwardedHost?: string | null;
  host?: string | null;
  protocol: string | null;
  provider: AuthOAuthProviderId;
  requestUrl: string;
}): string | null {
  const baseCallback = callbackUriFor({
    forwardedHost: params.forwardedHost,
    host: params.host,
    protocol: params.protocol,
    requestUrl: params.requestUrl,
  });
  if (!baseCallback) {
    return null;
  }
  const parsed = new URL(baseCallback);
  const basePath = parsed.pathname.split("/api/")[0] ?? "";
  parsed.pathname = `${basePath}/api/auth/oauth/${params.provider}/callback`;
  parsed.search = "";
  return parsed.toString();
}

export async function buildAuthOAuthRedirect(params: {
  forwardedHost?: string | null;
  host?: string | null;
  mode: AuthOAuthFlowMode;
  protocol: string | null;
  requestUrl: string;
  returnTo: string;
  spec: AuthOAuthProviderSpec;
  stepUpTotpVerified?: boolean;
  userId?: string;
  verifyHasPendingOAuthLink?: boolean;
  verifyJti?: string;
  verifyLoginMethod?: string;
}): Promise<
  | {
      authorizeUrl: string;
      nonceCookieValue: string;
      ok: true;
      redirectUri: string;
    }
  | { ok: false; reason: "origin_mismatch" | "unavailable" }
> {
  if (!isEncryptionConfigured()) {
    return { ok: false, reason: "unavailable" };
  }
  const redirectUri = authCallbackUrl({
    forwardedHost: params.forwardedHost,
    host: params.host,
    protocol: params.protocol,
    provider: params.spec.id,
    requestUrl: params.requestUrl,
  });
  if (!redirectUri) {
    return { ok: false, reason: "unavailable" };
  }
  const requestOrigin = resoudreOrigineRequeteDepuisEntetes({
    forwardedHost: params.forwardedHost,
    host: params.host,
    protocol: params.protocol,
    requestUrl: params.requestUrl,
  });
  if (!requestOrigin || new URL(redirectUri).origin !== requestOrigin) {
    return { ok: false, reason: "origin_mismatch" };
  }

  const redis = await getRedisClient();
  const useSealedCookie = !redis?.isReady && canUseSealedCookieFallback();
  if (!(redis?.isReady || useSealedCookie)) {
    return { ok: false, reason: "unavailable" };
  }

  const safeReturnTo = getSafeReturnTo(params.returnTo);
  const nonce = newRandomNonce();
  const expiresAtMs = Date.now() + AUTH_OAUTH_STATE_TTL_S * 1000;
  const pkce = params.spec.usePkce ? createPkcePair() : null;
  const isBoundUserMode = params.mode === "link" || params.mode === "verify";
  const txn: StoredAuthTxn = {
    ...(pkce ? { codeVerifier: pkce.codeVerifier } : {}),
    mode: params.mode,
    returnTo: safeReturnTo,
    ...(params.mode === "link" && params.stepUpTotpVerified
      ? { stepUpTotpVerified: true }
      : {}),
    ...(isBoundUserMode && params.userId ? { userId: params.userId } : {}),
    ...(params.mode === "verify" && params.verifyHasPendingOAuthLink
      ? { verifyHasPendingOAuthLink: true }
      : {}),
    ...(params.mode === "verify" && params.verifyJti
      ? { verifyJti: params.verifyJti }
      : {}),
    ...(params.mode === "verify" && params.verifyLoginMethod
      ? { verifyLoginMethod: params.verifyLoginMethod }
      : {}),
  };

  const encryptedTxn = encrypt(
    JSON.stringify(txn),
    txnContext(params.spec.id, nonce)
  );
  const nonceCookieValue = signCookiePayload(
    useSealedCookie
      ? {
          e: encryptedTxn,
          m: params.mode,
          n: nonce,
          p: params.spec.id,
          u: isBoundUserMode ? (params.userId ?? "") : "",
          v: 2,
          x: expiresAtMs,
        }
      : {
          m: params.mode,
          n: nonce,
          p: params.spec.id,
          u: isBoundUserMode ? (params.userId ?? "") : "",
          v: 1,
        },
    "auth:oauth:nonce-cookie"
  );
  if (!nonceCookieValue) {
    return { ok: false, reason: "unavailable" };
  }

  if (!useSealedCookie && redis) {
    const nonceKey = `${NONCE_REDIS_PREFIX}${params.spec.id}:${nonce}`;
    const txnKey = `${TXN_REDIS_PREFIX}${params.spec.id}:${nonce}`;
    try {
      const stored = await redis.set(nonceKey, "1", {
        EX: AUTH_OAUTH_STATE_TTL_S,
        NX: true,
      });
      if (stored !== "OK") {
        return { ok: false, reason: "unavailable" };
      }
      await redis.set(txnKey, encryptedTxn, { EX: AUTH_OAUTH_STATE_TTL_S });
    } catch {
      await redis.del(nonceKey).catch(() => undefined);
      return { ok: false, reason: "unavailable" };
    }
  }

  const sealedStatePayload: SealedAuthState = {
    m: params.mode,
    n: nonce,
    p: params.spec.id,
    r: safeReturnTo,
    ...(isBoundUserMode && params.userId ? { u: params.userId } : {}),
    x: expiresAtMs,
  };
  const state = encrypt(
    JSON.stringify(sealedStatePayload),
    stateContext(params.spec.id)
  );

  const url = new URL(params.spec.authorizeUrl);
  url.searchParams.set("client_id", params.spec.clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  if (params.spec.scopes.length > 0) {
    url.searchParams.set("scope", params.spec.scopes.join(" "));
  }
  if (pkce) {
    url.searchParams.set("code_challenge", pkce.codeChallenge);
    url.searchParams.set("code_challenge_method", pkce.codeChallengeMethod);
  }
  for (const [k, v] of Object.entries(params.spec.extraAuthParams ?? {})) {
    url.searchParams.set(k, v);
  }

  return {
    authorizeUrl: url.toString(),
    nonceCookieValue,
    ok: true,
    redirectUri,
  };
}

export async function consumeAuthOAuthCallbackState(params: {
  provider: AuthOAuthProviderId;
  rawNonceCookie: string | undefined;
  rawState: string | null;
}): Promise<
  | {
      codeVerifier?: string;
      mode: AuthOAuthFlowMode;
      ok: true;
      returnTo: string;
      stepUpTotpVerified?: boolean;
      userId?: string;
      verifyHasPendingOAuthLink?: boolean;
      verifyJti?: string;
      verifyLoginMethod?: string;
    }
  | { ok: false }
> {
  if (!(params.rawNonceCookie && params.rawState && isEncryptionConfigured())) {
    return { ok: false };
  }

  const cookieData = verifyCookiePayload(
    params.rawNonceCookie,
    "auth:oauth:nonce-cookie"
  );
  if (
    (cookieData?.v !== 1 && cookieData?.v !== 2) ||
    cookieData.p !== params.provider ||
    typeof cookieData.n !== "string" ||
    !cookieData.n ||
    (cookieData.m !== "login" &&
      cookieData.m !== "link" &&
      cookieData.m !== "verify")
  ) {
    return { ok: false };
  }

  const plainState = decrypt(params.rawState, stateContext(params.provider));
  if (!plainState) {
    return { ok: false };
  }
  let state: Partial<SealedAuthState>;
  try {
    state = JSON.parse(plainState) as Partial<SealedAuthState>;
  } catch {
    return { ok: false };
  }
  if (
    state.p !== params.provider ||
    state.m !== cookieData.m ||
    typeof state.n !== "string" ||
    !timingSafeCompare(state.n, cookieData.n) ||
    typeof state.r !== "string" ||
    typeof state.x !== "number" ||
    state.x < Date.now()
  ) {
    return { ok: false };
  }
  if (state.m === "link" || state.m === "verify") {
    const cookieUser = typeof cookieData.u === "string" ? cookieData.u : "";
    if (!(state.u && cookieUser && timingSafeCompare(state.u, cookieUser))) {
      return { ok: false };
    }
  }

  let encryptedTxn: string | null = null;
  if (cookieData.v === 2) {
    if (
      !canUseSealedCookieFallback() ||
      typeof cookieData.e !== "string" ||
      !cookieData.e ||
      typeof cookieData.x !== "number" ||
      cookieData.x < Date.now()
    ) {
      return { ok: false };
    }
    if (
      !markCloudflareNonceConsumed(
        `oauth:${params.provider}:${state.n}`,
        state.x
      )
    ) {
      return { ok: false };
    }
    encryptedTxn = cookieData.e;
  } else {
    const redis = await getRedisClient();
    if (!redis?.isReady) {
      return { ok: false };
    }
    const nonceKey = `${NONCE_REDIS_PREFIX}${params.provider}:${state.n}`;
    const txnKey = `${TXN_REDIS_PREFIX}${params.provider}:${state.n}`;
    const deleted = await redis.del(nonceKey).catch(() => 0);
    if (deleted !== 1) {
      return { ok: false };
    }
    encryptedTxn = await redis.getDel(txnKey).catch(() => null);
  }
  if (!encryptedTxn) {
    return { ok: false };
  }
  const plainTxn = decrypt(encryptedTxn, txnContext(params.provider, state.n));
  if (!plainTxn) {
    return { ok: false };
  }
  try {
    const txn = JSON.parse(plainTxn) as StoredAuthTxn;
    if (txn.mode !== state.m) {
      return { ok: false };
    }
    if (
      (txn.mode === "link" || txn.mode === "verify") &&
      !(txn.userId && state.u && timingSafeCompare(txn.userId, state.u))
    ) {
      return { ok: false };
    }
    return {
      codeVerifier: txn.codeVerifier,
      mode: txn.mode,
      ok: true,
      returnTo: getSafeReturnTo(txn.returnTo),
      ...(txn.stepUpTotpVerified ? { stepUpTotpVerified: true } : {}),
      userId: txn.userId,
      ...(txn.verifyHasPendingOAuthLink
        ? { verifyHasPendingOAuthLink: true }
        : {}),
      ...(txn.verifyJti ? { verifyJti: txn.verifyJti } : {}),
      ...(txn.verifyLoginMethod
        ? { verifyLoginMethod: txn.verifyLoginMethod }
        : {}),
    };
  } catch {
    return { ok: false };
  }
}

/**
 * Émet une preuve courte (2 min, usage unique) attestant que l'utilisateur a
 * confirmé son mot de passe actuel et/ou son code 2FA TOTP avant de démarrer
 * `GET /connect?mode=link` (R-02c).
 */
export async function issueLinkReauthCookie(params: {
  provider: AuthOAuthProviderId;
  totpVerified?: boolean;
  userId: string;
}): Promise<string | null> {
  if (!isEncryptionConfigured()) {
    return null;
  }
  const redis = await getRedisClient();
  const useSealedCookie = !redis?.isReady && canUseSealedCookieFallback();
  if (!(redis?.isReady || useSealedCookie)) {
    return null;
  }
  const nonce = newRandomNonce();
  const totpVerified = params.totpVerified === true;
  const cookieValue = signCookiePayload(
    {
      n: nonce,
      p: params.provider,
      t: totpVerified,
      u: params.userId,
      v: useSealedCookie ? 2 : 1,
      x: Date.now() + AUTH_OAUTH_REAUTH_TTL_S * 1000,
    },
    `auth:oauth:reauth:${params.provider}:${params.userId}`
  );
  if (!cookieValue) {
    return null;
  }
  if (useSealedCookie) {
    return cookieValue;
  }
  if (!redis) {
    return null;
  }
  const key = `${REAUTH_REDIS_PREFIX}${params.provider}:${nonce}`;
  const stored = await redis
    .set(key, JSON.stringify({ totpVerified, userId: params.userId }), {
      EX: AUTH_OAUTH_REAUTH_TTL_S,
      NX: true,
    })
    .catch(() => null);
  return stored === "OK" ? cookieValue : null;
}

/** Consomme atomiquement la preuve de ré-authentification pour une liaison. */
export async function consumeLinkReauthCookie(params: {
  provider: AuthOAuthProviderId;
  rawCookie: string | undefined;
  requireTotpVerified?: boolean;
  userId: string;
}): Promise<boolean> {
  const payload = verifyCookiePayload(
    params.rawCookie,
    `auth:oauth:reauth:${params.provider}:${params.userId}`
  );
  if (
    (payload?.v !== 1 && payload?.v !== 2) ||
    payload.p !== params.provider ||
    typeof payload.n !== "string" ||
    !payload.n ||
    typeof payload.u !== "string" ||
    !timingSafeCompare(payload.u, params.userId) ||
    typeof payload.x !== "number" ||
    payload.x < Date.now()
  ) {
    return false;
  }
  if (params.requireTotpVerified && payload.t !== true) {
    return false;
  }
  if (payload.v === 2) {
    if (!canUseSealedCookieFallback()) {
      return false;
    }
    return markCloudflareNonceConsumed(
      `reauth:${params.provider}:${payload.n}`,
      payload.x
    );
  }
  const redis = await getRedisClient();
  if (!redis?.isReady) {
    return false;
  }
  const key = `${REAUTH_REDIS_PREFIX}${params.provider}:${payload.n}`;
  const storedRaw = await redis.getDel(key).catch(() => null);
  if (!storedRaw) {
    return false;
  }
  // Rétrocompatibilité si un ancien format stockait directement le `userId` brut.
  let storedUserId = storedRaw;
  let storedTotpVerified = false;
  if (storedRaw.startsWith("{")) {
    try {
      const parsed = JSON.parse(storedRaw) as {
        totpVerified?: unknown;
        userId?: unknown;
      };
      if (typeof parsed.userId !== "string") {
        return false;
      }
      storedUserId = parsed.userId;
      storedTotpVerified = parsed.totpVerified === true;
    } catch {
      return false;
    }
  }
  if (params.requireTotpVerified && !storedTotpVerified) {
    return false;
  }
  return timingSafeCompare(storedUserId, params.userId);
}
