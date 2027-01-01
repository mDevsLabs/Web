import { jwtVerify } from "jose";
import { readMaiJwtSecret } from "./jwt-secret";
import {
  MAI_SESSION_AUDIENCES,
  MAI_SESSION_ISSUER,
  MAI_SESSION_TOKEN_TYPE,
} from "./session-claims";

/**
 * Vérifie la SIGNATURE HS256 et l'USAGE (`typ`, `iss`, `aud`) d'un jeton de
 * session.
 *
 * D'autres jetons (challenge OTP, flux SSE…) sont signés avec le même secret :
 * la signature seule ne prouve pas qu'il s'agit d'une session. Mêmes claims que
 * `verifyJwtPayload` (`lib/auth/session.ts`).
 *
 * Pourquoi ce module : `lib/auth/token-liveness.ts` ne lit que `exp` et la
 * structure. Un jeton forgé avec une expiration future traversait donc le
 * proxy et atteignait les pages privées — la route refusait ensuite, mais la
 * couche d'entrée avait déjà laissé passer une identité non authentifiée.
 *
 * Le repli « secret absent ⇒ jeton accepté » est limité au développement local
 * explicite (`NODE_ENV === "development"`). En production (ou dans tout autre
 * environnement où `MAI_JWT_SECRET` manque ou fait moins de 32 octets), la
 * vérification échoue en fail-closed (`false`) pour éviter de laisser passer
 * des jetons forgés au niveau du proxy.
 */
const VERIFIED_TOKEN_CACHE_TTL_MS = 15_000;
const VERIFIED_TOKEN_CACHE_MAX_ENTRIES = 1000;

type VerifiedTokenCacheEntry = {
  expiresAt: number;
  secretRef: Uint8Array;
};

// Micro-cache LRU par instance chaude : évite de relancer `jose.jwtVerify`
// (HS256) 5 à 10 fois en parallèle lors du chargement initial d'un onglet.
// La référence `secretRef` garantit une invalidation immédiate si la clé
// change (rotation ou tests), et la borne `exp` empêche toute survie après
// expiration du jeton.
const verifiedTokenCache = new Map<string, VerifiedTokenCacheEntry>();

export function clearVerifiedSessionTokenCacheForTests(): void {
  verifiedTokenCache.clear();
}

export async function isSignedSessionToken(token: string): Promise<boolean> {
  const secret = readMaiJwtSecret();
  if (!secret) {
    return process.env.NODE_ENV === "development";
  }

  const now = Date.now();
  const cached = verifiedTokenCache.get(token);
  if (cached && cached.secretRef === secret && now < cached.expiresAt) {
    // Maintien de l'ordre LRU.
    verifiedTokenCache.delete(token);
    verifiedTokenCache.set(token, cached);
    return true;
  }
  if (cached) {
    verifiedTokenCache.delete(token);
  }

  try {
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ["HS256"],
      audience: [...MAI_SESSION_AUDIENCES],
      issuer: MAI_SESSION_ISSUER,
    });
    if (payload.typ !== MAI_SESSION_TOKEN_TYPE) {
      return false;
    }

    const tokenExpMs =
      typeof payload.exp === "number" && Number.isFinite(payload.exp)
        ? payload.exp * 1000
        : now + VERIFIED_TOKEN_CACHE_TTL_MS;
    const expiresAt = Math.min(now + VERIFIED_TOKEN_CACHE_TTL_MS, tokenExpMs);
    if (expiresAt > now) {
      if (verifiedTokenCache.size >= VERIFIED_TOKEN_CACHE_MAX_ENTRIES) {
        const oldest = verifiedTokenCache.keys().next().value;
        if (oldest !== undefined) {
          verifiedTokenCache.delete(oldest);
        }
      }
      verifiedTokenCache.set(token, { expiresAt, secretRef: secret });
    }
    return true;
  } catch {
    return false;
  }
}
