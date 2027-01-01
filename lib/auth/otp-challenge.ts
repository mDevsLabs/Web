import "server-only";

import { hkdfSync, randomBytes } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { readMaiJwtSecret } from "@/lib/auth/jwt-secret";
import type {
  AuthLoginMethod,
  AuthOAuthProviderId,
} from "@/lib/auth/oauth/providers";
import { isAuthOAuthProviderId } from "@/lib/auth/oauth/providers";
import { getSafeReturnTo } from "@/lib/auth/return-to";
import { getRedisClient } from "@/lib/cache/redis-client";
import { isProductionEnvironment } from "@/lib/constants";
import { decrypt, encrypt, isEncryptionConfigured } from "@/lib/mcp/encryption";
import { isServerlessPreview } from "@/lib/runtime/platform";

/**
 * Jeton de challenge OTP signé à courte durée de vie.
 *
 * Pourquoi : sans ce jeton, quiconque connaît l'e-mail d'une victime en attente
 * d'OTP pouvait appeler `resendCodeAction` pour régénérer le code, invalider
 * celui de la victime et spammer sa boîte mail. Le challenge prouve que
 * l'appelant vient de franchir l'étape initiale (`loginUser` après contrôle
 * bcrypt, ou `registerUser`).
 */
export const OTP_CHALLENGE_COOKIE = "mai_otp_challenge";
const OTP_CHALLENGE_ISSUER = "mai";
const OTP_CHALLENGE_AUDIENCE = "mai-otp-resend";
const OTP_CHALLENGE_TYPE = "otp_challenge";
const OTP_CHALLENGE_TTL_SECONDS = 10 * 60;
const OTP_CHALLENGE_HKDF_SALT = "mai-otp-challenge-salt-v1";
const OTP_CHALLENGE_HKDF_INFO = "mai-otp-challenge-signing-key-v1";

function getOtpChallengeKey(): Uint8Array | null {
  const baseSecret = readMaiJwtSecret();
  if (!baseSecret) {
    return null;
  }
  return new Uint8Array(
    hkdfSync(
      "sha256",
      baseSecret,
      OTP_CHALLENGE_HKDF_SALT,
      OTP_CHALLENGE_HKDF_INFO,
      32
    )
  );
}

export async function createOtpChallengeToken(params: {
  action: "login" | "register";
  email: string;
}): Promise<string | null> {
  const key = getOtpChallengeKey();
  if (!key) {
    return null;
  }
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail) {
    return null;
  }
  return await new SignJWT({
    action: params.action,
    email: cleanEmail,
    typ: OTP_CHALLENGE_TYPE,
  })
    .setProtectedHeader({ alg: "HS256", typ: OTP_CHALLENGE_TYPE })
    .setIssuer(OTP_CHALLENGE_ISSUER)
    .setAudience(OTP_CHALLENGE_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${OTP_CHALLENGE_TTL_SECONDS}s`)
    .sign(key);
}

export async function verifyOtpChallengeToken(params: {
  action: string;
  email: string;
  token: string | null | undefined;
}): Promise<boolean> {
  if (!params.token) {
    return false;
  }
  const key = getOtpChallengeKey();
  if (!key) {
    return false;
  }
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail) {
    return false;
  }
  try {
    const { payload } = await jwtVerify(params.token, key, {
      algorithms: ["HS256"],
      audience: OTP_CHALLENGE_AUDIENCE,
      issuer: OTP_CHALLENGE_ISSUER,
      requiredClaims: ["exp", "iat", "iss", "aud", "typ", "email", "action"],
    });
    if (
      payload.typ !== OTP_CHALLENGE_TYPE ||
      typeof payload.iat !== "number" ||
      typeof payload.exp !== "number" ||
      payload.exp - payload.iat > OTP_CHALLENGE_TTL_SECONDS + 60
    ) {
      return false;
    }
    return payload.email === cleanEmail && payload.action === params.action;
  } catch {
    return false;
  }
}

/**
 * Jeton de challenge TOTP à courte durée de vie (5 min), posé après contrôle
 * du mot de passe (et de l'OTP e-mail si requis) avant toute émission de
 * session complète.
 */
export const TOTP_CHALLENGE_COOKIE = "mai_totp_challenge";
/**
 * Cookie `httpOnly` chiffré AES-256-GCM transportant la liaison OAuth différée
 * en repli sans Redis (ex. Netlify Preview serverless multi-instances).
 */
export const TOTP_OAUTH_LINK_COOKIE = "mai_totp_oauth_link";
const TOTP_CHALLENGE_AUDIENCE = "mai-totp-login";
const TOTP_CHALLENGE_TYPE = "totp_challenge";
const TOTP_CHALLENGE_TTL_SECONDS = 5 * 60;
const TOTP_CHALLENGE_HKDF_SALT = "mai-totp-challenge-salt-v1";
const TOTP_CHALLENGE_HKDF_INFO = "mai-totp-challenge-signing-key-v1";

function getTotpChallengeKey(): Uint8Array | null {
  const baseSecret = readMaiJwtSecret();
  if (!baseSecret) {
    return null;
  }
  return new Uint8Array(
    hkdfSync(
      "sha256",
      baseSecret,
      TOTP_CHALLENGE_HKDF_SALT,
      TOTP_CHALLENGE_HKDF_INFO,
      32
    )
  );
}

export type PendingOAuthTotpLink = {
  emailVerified: boolean;
  provider: AuthOAuthProviderId;
  providerAccountId: string;
  providerEmail: string | null;
  providerLabel: string;
};

export type VerifiedTotpChallenge = {
  email: string;
  hasPendingOAuthLink?: boolean;
  jti?: string;
  loginMethod?: AuthLoginMethod;
  returnTo?: string;
  userId: string;
};

const TOTP_OAUTH_LINK_REDIS_PREFIX = "mai:totp:oauth-link:";
const PREVIEW_PENDING_OAUTH_LINKS_MAX = 500;
const previewPendingOAuthLinks = new Map<
  string,
  { encrypted: string; expiresAt: number }
>();

function prunePreviewPendingOAuthLinks(now: number): void {
  for (const [candidate, entry] of previewPendingOAuthLinks) {
    if (now >= entry.expiresAt) {
      previewPendingOAuthLinks.delete(candidate);
    }
  }
  while (previewPendingOAuthLinks.size >= PREVIEW_PENDING_OAUTH_LINKS_MAX) {
    const oldest = previewPendingOAuthLinks.keys().next().value;
    if (!oldest) {
      break;
    }
    previewPendingOAuthLinks.delete(oldest);
  }
}

function pendingOAuthLinkContext(jti: string, userId: string): string {
  return `totp:oauth-link:${jti}:${userId}`;
}

/**
 * Chiffre une liaison OAuth différée avec date d'expiration (5 min) afin de la
 * transporter dans un cookie `httpOnly` en repli sans Redis (serverless).
 */
export function sealPendingOAuthTotpLink(params: {
  jti: string;
  link: PendingOAuthTotpLink;
  userId: string;
}): string | null {
  if (!isEncryptionConfigured()) {
    return null;
  }
  return encrypt(
    JSON.stringify({
      expiresAt: Date.now() + TOTP_CHALLENGE_TTL_SECONDS * 1000,
      link: params.link,
      userId: params.userId,
    }),
    pendingOAuthLinkContext(params.jti, params.userId)
  );
}

/**
 * Stocke de manière éphémère (5 min) et chiffrée une liaison OAuth par e-mail
 * vérifié en attente de validation 2FA TOTP (R-02b). Aucune ligne n'est écrite
 * dans `user_oauth_accounts` avant validation effective du second facteur.
 */
export async function storePendingOAuthTotpLink(params: {
  jti: string;
  link: PendingOAuthTotpLink;
  userId: string;
}): Promise<boolean> {
  const encrypted = sealPendingOAuthTotpLink(params);
  if (!encrypted) {
    return false;
  }
  const key = `${TOTP_OAUTH_LINK_REDIS_PREFIX}${params.jti}`;
  const redis = await getRedisClient().catch(() => null);
  if (redis?.isReady) {
    try {
      const stored = await redis.set(key, encrypted, {
        EX: TOTP_CHALLENGE_TTL_SECONDS,
        NX: true,
      });
      return stored === "OK";
    } catch {
      return false;
    }
  }
  if (isProductionEnvironment && !isServerlessPreview()) {
    return false;
  }
  const now = Date.now();
  prunePreviewPendingOAuthLinks(now);
  previewPendingOAuthLinks.set(key, {
    encrypted,
    expiresAt: now + TOTP_CHALLENGE_TTL_SECONDS * 1000,
  });
  return true;
}

/**
 * Consomme atomiquement une liaison OAuth différée après validation TOTP.
 * Fail-closed : retourne `null` si expirée, absente ou incohérente.
 */
export async function consumePendingOAuthTotpLink(params: {
  cookiePayload?: string | null;
  jti: string;
  userId: string;
}): Promise<PendingOAuthTotpLink | null> {
  if (!(params.jti && params.userId && isEncryptionConfigured())) {
    return null;
  }
  const key = `${TOTP_OAUTH_LINK_REDIS_PREFIX}${params.jti}`;
  const redis = await getRedisClient().catch(() => null);
  let raw: string | null = null;
  if (redis?.isReady) {
    raw = await redis.getDel(key).catch(() => null);
  } else {
    if (isProductionEnvironment && !isServerlessPreview()) {
      return null;
    }
    const entry = previewPendingOAuthLinks.get(key);
    previewPendingOAuthLinks.delete(key);
    if (entry && Date.now() < entry.expiresAt) {
      raw = entry.encrypted;
    }
    if (!raw) {
      if (typeof params.cookiePayload === "string" && params.cookiePayload) {
        raw = params.cookiePayload;
      } else {
        try {
          const cookieStore = await cookies();
          const cookieVal = cookieStore.get(TOTP_OAUTH_LINK_COOKIE)?.value;
          if (cookieVal) {
            raw = cookieVal;
            try {
              cookieStore.delete(TOTP_OAUTH_LINK_COOKIE);
            } catch {
              // Lecture seule en contexte sans écriture cookies.
            }
          }
        } catch {
          // Hors contexte requête Next.js.
        }
      }
    }
  }
  if (!raw) {
    return null;
  }
  const plain = decrypt(
    raw,
    pendingOAuthLinkContext(params.jti, params.userId)
  );
  if (!plain) {
    return null;
  }
  try {
    const parsed = JSON.parse(plain) as {
      expiresAt?: number;
      link?: PendingOAuthTotpLink;
      userId?: string;
    };
    if (
      typeof parsed.expiresAt === "number" &&
      Date.now() >= parsed.expiresAt
    ) {
      return null;
    }
    if (
      parsed.userId !== params.userId ||
      !parsed.link ||
      !isAuthOAuthProviderId(parsed.link.provider) ||
      typeof parsed.link.providerAccountId !== "string" ||
      !parsed.link.providerAccountId
    ) {
      return null;
    }
    return parsed.link;
  } catch {
    return null;
  }
}

export async function createTotpChallengeToken(params: {
  email: string;
  hasPendingOAuthLink?: boolean;
  jti?: string;
  loginMethod?: AuthLoginMethod;
  returnTo?: string;
  userId: string;
}): Promise<string | null> {
  const key = getTotpChallengeKey();
  if (!key) {
    return null;
  }
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanUserId = params.userId.trim();
  if (!cleanEmail || !cleanUserId) {
    return null;
  }
  const jti = params.jti?.trim() || randomBytes(16).toString("base64url");
  const safeReturnTo = params.returnTo
    ? getSafeReturnTo(params.returnTo, "/")
    : undefined;
  return await new SignJWT({
    email: cleanEmail,
    ...(params.hasPendingOAuthLink ? { hasPendingOAuthLink: true } : {}),
    ...(params.loginMethod ? { loginMethod: params.loginMethod } : {}),
    ...(safeReturnTo && safeReturnTo !== "/" ? { returnTo: safeReturnTo } : {}),
    typ: TOTP_CHALLENGE_TYPE,
    userId: cleanUserId,
  })
    .setProtectedHeader({ alg: "HS256", typ: TOTP_CHALLENGE_TYPE })
    .setIssuer(OTP_CHALLENGE_ISSUER)
    .setAudience(TOTP_CHALLENGE_AUDIENCE)
    .setSubject(cleanUserId)
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(`${TOTP_CHALLENGE_TTL_SECONDS}s`)
    .sign(key);
}

export async function verifyTotpChallengeToken(
  token: string | null | undefined
): Promise<VerifiedTotpChallenge | null> {
  if (!token) {
    return null;
  }
  const key = getTotpChallengeKey();
  if (!key) {
    return null;
  }
  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: ["HS256"],
      audience: TOTP_CHALLENGE_AUDIENCE,
      issuer: OTP_CHALLENGE_ISSUER,
      requiredClaims: [
        "exp",
        "iat",
        "iss",
        "aud",
        "sub",
        "typ",
        "email",
        "userId",
      ],
    });
    if (
      payload.typ !== TOTP_CHALLENGE_TYPE ||
      typeof payload.iat !== "number" ||
      typeof payload.exp !== "number" ||
      payload.exp - payload.iat > TOTP_CHALLENGE_TTL_SECONDS + 60 ||
      typeof payload.email !== "string" ||
      typeof payload.userId !== "string" ||
      payload.sub !== payload.userId
    ) {
      return null;
    }
    const rawMethod = payload.loginMethod;
    const loginMethod: AuthLoginMethod | undefined =
      rawMethod === "email" || isAuthOAuthProviderId(String(rawMethod ?? ""))
        ? (rawMethod as AuthLoginMethod)
        : undefined;
    const returnTo =
      typeof payload.returnTo === "string"
        ? getSafeReturnTo(payload.returnTo, "/")
        : undefined;
    const jti = typeof payload.jti === "string" ? payload.jti : undefined;
    const hasPendingOAuthLink = payload.hasPendingOAuthLink === true;
    return {
      email: payload.email,
      ...(hasPendingOAuthLink ? { hasPendingOAuthLink: true } : {}),
      ...(jti ? { jti } : {}),
      ...(loginMethod ? { loginMethod } : {}),
      ...(returnTo && returnTo !== "/" ? { returnTo } : {}),
      userId: payload.userId,
    };
  } catch {
    return null;
  }
}

/**
 * Jeton de challenge de vérification de connexion unifié (10 min), posé après
 * validation du mot de passe (étape 1) lorsque la vérification par e-mail ou
 * par clé d'accès est requise. Permet d'exposer de manière authentifiée le
 * sélecteur « Autres méthodes de connexion » (code e-mail, clé
 * d'accès, compte OAuth lié) sans jamais révéler les méthodes d'un compte
 * avant contrôle du premier facteur.
 */
export const LOGIN_VERIFY_COOKIE = "mai_login_verify";
const LOGIN_VERIFY_AUDIENCE = "mai-login-verify";
const LOGIN_VERIFY_TYPE = "login_verify_challenge";
const LOGIN_VERIFY_TTL_SECONDS = 10 * 60;
const LOGIN_VERIFY_HKDF_SALT = "mai-login-verify-challenge-salt-v1";
const LOGIN_VERIFY_HKDF_INFO = "mai-login-verify-challenge-signing-key-v1";

function getLoginVerifyChallengeKey(): Uint8Array | null {
  const baseSecret = readMaiJwtSecret();
  if (!baseSecret) {
    return null;
  }
  return new Uint8Array(
    hkdfSync(
      "sha256",
      baseSecret,
      LOGIN_VERIFY_HKDF_SALT,
      LOGIN_VERIFY_HKDF_INFO,
      32
    )
  );
}

export type VerifiedLoginVerifyChallenge = {
  email: string;
  initialStep: "email_otp" | "passkey";
  jti?: string;
  loginMethod?: AuthLoginMethod;
  returnTo?: string;
  userId: string;
};

export async function createLoginVerifyChallengeToken(params: {
  email: string;
  initialStep?: "email_otp" | "passkey";
  jti?: string;
  loginMethod?: AuthLoginMethod;
  returnTo?: string;
  userId: string;
}): Promise<string | null> {
  const key = getLoginVerifyChallengeKey();
  if (!key) {
    return null;
  }
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanUserId = params.userId.trim();
  if (!cleanEmail || !cleanUserId) {
    return null;
  }
  const jti = params.jti?.trim() || randomBytes(16).toString("base64url");
  const initialStep =
    params.initialStep === "passkey" ? "passkey" : "email_otp";
  const safeReturnTo = params.returnTo
    ? getSafeReturnTo(params.returnTo, "/")
    : undefined;
  return await new SignJWT({
    email: cleanEmail,
    initialStep,
    ...(params.loginMethod ? { loginMethod: params.loginMethod } : {}),
    ...(safeReturnTo && safeReturnTo !== "/" ? { returnTo: safeReturnTo } : {}),
    typ: LOGIN_VERIFY_TYPE,
    userId: cleanUserId,
  })
    .setProtectedHeader({ alg: "HS256", typ: LOGIN_VERIFY_TYPE })
    .setIssuer(OTP_CHALLENGE_ISSUER)
    .setAudience(LOGIN_VERIFY_AUDIENCE)
    .setSubject(cleanUserId)
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(`${LOGIN_VERIFY_TTL_SECONDS}s`)
    .sign(key);
}

export async function verifyLoginVerifyChallengeToken(
  token: string | null | undefined
): Promise<VerifiedLoginVerifyChallenge | null> {
  if (!token) {
    return null;
  }
  const key = getLoginVerifyChallengeKey();
  if (!key) {
    return null;
  }
  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: ["HS256"],
      audience: LOGIN_VERIFY_AUDIENCE,
      issuer: OTP_CHALLENGE_ISSUER,
      requiredClaims: [
        "exp",
        "iat",
        "iss",
        "aud",
        "sub",
        "typ",
        "email",
        "userId",
      ],
    });
    if (
      payload.typ !== LOGIN_VERIFY_TYPE ||
      typeof payload.iat !== "number" ||
      typeof payload.exp !== "number" ||
      payload.exp - payload.iat > LOGIN_VERIFY_TTL_SECONDS + 60 ||
      typeof payload.email !== "string" ||
      typeof payload.userId !== "string" ||
      payload.sub !== payload.userId
    ) {
      return null;
    }
    const rawMethod = payload.loginMethod;
    const loginMethod: AuthLoginMethod | undefined =
      rawMethod === "email" || isAuthOAuthProviderId(String(rawMethod ?? ""))
        ? (rawMethod as AuthLoginMethod)
        : undefined;
    const returnTo =
      typeof payload.returnTo === "string"
        ? getSafeReturnTo(payload.returnTo, "/")
        : undefined;
    const jti = typeof payload.jti === "string" ? payload.jti : undefined;
    const initialStep =
      payload.initialStep === "passkey" ? "passkey" : "email_otp";
    return {
      email: payload.email,
      initialStep,
      ...(jti ? { jti } : {}),
      ...(loginMethod ? { loginMethod } : {}),
      ...(returnTo && returnTo !== "/" ? { returnTo } : {}),
      userId: payload.userId,
    };
  } catch {
    return null;
  }
}
