import { jwtVerify } from "jose";
import { readMaiJwtSecret } from "./jwt-secret";

/**
 * Vérifie la SIGNATURE HS256 d'un jeton de session.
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
    await jwtVerify(token, secret, { algorithms: ["HS256"] });
    return true;
  } catch {
    return false;
  }
}
