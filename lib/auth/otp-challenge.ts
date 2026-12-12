import "server-only";

import { hkdfSync } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { readMaiJwtSecret } from "@/lib/auth/jwt-secret";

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

export async function createTotpChallengeToken(params: {
  email: string;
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
  return await new SignJWT({
    email: cleanEmail,
    typ: TOTP_CHALLENGE_TYPE,
    userId: cleanUserId,
  })
    .setProtectedHeader({ alg: "HS256", typ: TOTP_CHALLENGE_TYPE })
    .setIssuer(OTP_CHALLENGE_ISSUER)
    .setAudience(TOTP_CHALLENGE_AUDIENCE)
    .setSubject(cleanUserId)
    .setIssuedAt()
    .setExpirationTime(`${TOTP_CHALLENGE_TTL_SECONDS}s`)
    .sign(key);
}

export async function verifyTotpChallengeToken(
  token: string | null | undefined
): Promise<{ email: string; userId: string } | null> {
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
    return { email: payload.email, userId: payload.userId };
  } catch {
    return null;
  }
}
