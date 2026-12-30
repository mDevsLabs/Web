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
export async function isSignedSessionToken(token: string): Promise<boolean> {
  const secret = readMaiJwtSecret();
  if (!secret) {
    return process.env.NODE_ENV === "development";
  }
  try {
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ["HS256"],
      audience: [...MAI_SESSION_AUDIENCES],
      issuer: MAI_SESSION_ISSUER,
    });
    return payload.typ === MAI_SESSION_TOKEN_TYPE;
  } catch {
    return false;
  }
}
