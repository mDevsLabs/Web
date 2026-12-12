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
 * Le repli « secret absent ⇒ jeton accepté » est volontaire et borné : sans
 * `MAI_JWT_SECRET`, vérifier localement enfermerait tous les utilisateurs hors
 * de l'application (cookie présent, session jugée invalide, plus d'accès à
 * `/login`). Dans ce cas, la décision reste celle de l'API émettrice, comme
 * documenté dans AGENTS.md. En production, le secret est obligatoire et le
 * chemin structurel ne s'applique jamais.
 */
export async function isSignedSessionToken(token: string): Promise<boolean> {
  const secret = readMaiJwtSecret();
  if (!secret) {
    return true;
  }
  try {
    await jwtVerify(token, secret, { algorithms: ["HS256"] });
    return true;
  } catch {
    return false;
  }
}
