import "server-only";

import { hkdfSync } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { readMaiJwtSecret } from "@/lib/auth/jwt-secret";

// Jeton séparé de la session mAI. Il n'utilise PAS `sub` : le vérificateur de
// session (`lib/auth/session.ts`) accepte tout payload signé portant `email`
// ou `sub`, donc un jeton de déverrouillage avec `sub` pourrait être rejoué
// comme cookie de session. L'identité passe par le claim `uid`, et l'audience
// borne le jeton au déverrouillage de conversation.
//
// L'invalidation ne repose PAS sur une horloge : `pinv` porte la version
// monotone du PIN (`ChatSecurity.pinVersion`), incrémentée à chaque changement
// ou suppression. Un recul d'horloge, ou deux mises à jour dans la même
// milliseconde, ne peuvent donc plus laisser un ancien cookie valide. Un jeton
// antérieur (claim `pv` horodaté) ne porte pas `pinv` : il est refusé, ce qui
// redemande le PIN une seule fois après déploiement.
const UNLOCK_AUDIENCE = "mai-chat-unlock";
const UNLOCK_TTL = "12h";
const UNLOCK_MAX_LIFETIME_SECONDS = 12 * 60 * 60 + 60;
const UNLOCK_HKDF_SALT = "mai-chat-unlock-salt-v1";
const UNLOCK_HKDF_INFO = "mai-chat-unlock-signing-key-v1";
const UNLOCK_KEY_BYTES = 32;

// Même règle fail-closed que les sessions (`readMaiJwtSecret`) : au moins 32
// octets, aucun repli sur `JWT_SECRET` en production, et dérivation HKDF dédiée
// afin que le secret brut ne signe jamais directement les jetons PIN.
function getUnlockSecret(): Uint8Array | null {
  const baseSecret = readMaiJwtSecret();
  if (!baseSecret) {
    return null;
  }
  const derived = hkdfSync(
    "sha256",
    baseSecret,
    UNLOCK_HKDF_SALT,
    UNLOCK_HKDF_INFO,
    UNLOCK_KEY_BYTES
  );
  return new Uint8Array(derived);
}

export function isChatUnlockConfigured(): boolean {
  return getUnlockSecret() !== null;
}

export async function createChatUnlockToken({
  chatId,
  userId,
  pinVersion,
}: {
  chatId: string;
  userId: string;
  pinVersion: number;
}): Promise<string | null> {
  const secret = getUnlockSecret();
  if (!secret) {
    return null;
  }
  return await new SignJWT({
    cid: chatId,
    pinv: pinVersion,
    uid: userId,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(UNLOCK_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(UNLOCK_TTL)
    .sign(secret);
}

export async function verifyChatUnlockToken({
  token,
  chatId,
  userId,
  pinVersion,
}: {
  token: string | null | undefined;
  chatId: string;
  userId: string;
  pinVersion: number;
}): Promise<boolean> {
  if (!token) {
    return false;
  }
  const secret = getUnlockSecret();
  if (!secret) {
    return false;
  }
  try {
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ["HS256"],
      audience: UNLOCK_AUDIENCE,
      requiredClaims: ["exp", "iat", "pinv", "cid", "uid"],
    });
    if (
      typeof payload.iat !== "number" ||
      typeof payload.exp !== "number" ||
      payload.exp - payload.iat > UNLOCK_MAX_LIFETIME_SECONDS
    ) {
      return false;
    }
    return (
      payload.cid === chatId &&
      payload.uid === userId &&
      payload.pinv === pinVersion
    );
  } catch {
    return false;
  }
}
