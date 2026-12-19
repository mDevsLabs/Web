import "server-only";

import { SignJWT } from "jose";
import { requireMaiJwtSecret } from "@/lib/auth/jwt-secret";
import { assertTimingEqualizerCost } from "@/lib/auth/password-hashing";
import {
  MAI_SESSION_AUDIENCES,
  MAI_SESSION_ISSUER,
  MAI_SESSION_TOKEN_TYPE,
} from "@/lib/auth/session-claims";

function getJwtSecret(): Uint8Array {
  return requireMaiJwtSecret();
}

// Durée de vie unique du produit, alignée sur le backend historique (`7d`) et
// sur le `maxAge` du cookie. Le signataire Next émettait 30 j sans rotation :
// un jeton révoqué restait rejouable presque un mois.
export const SESSION_TOKEN_LIFETIME = "7d";

/**
 * Revendications d'origine des jetons de session.
 *
 * Sans `iss`/`aud`, un JWT signé avec `MAI_JWT_SECRET` pour n'importe quel
 * autre usage (service interne, preview, autre application du même domaine)
 * était accepté comme session. L'émetteur Next les pose désormais
 * systématiquement ; `apps/site` les exige.
 *
 * Les vérificateurs (hôte ET `apps/site`) les exigent désormais, ainsi que
 * `typ`, `jti` et `ver` : un jeton d'un autre usage signé avec le même secret
 * — SSE, Vibe local, déverrouillage PIN — n'est plus accepté comme session.
 * Les jetons émis AVANT ce changement n'en portent pas : une session d'avant
 * déploiement est refusée et l'utilisateur se reconnecte une fois (durée de
 * vie 7 j, aucun jeton ne survit au-delà).
 */
export {
  MAI_SESSION_AUDIENCES,
  MAI_SESSION_ISSUER,
} from "@/lib/auth/session-claims";

// L'égaliseur de temps doit partager le coût du hachage réel : une dérive
// rouvre l'oracle d'énumération de comptes.
assertTimingEqualizerCost();

/**
 * Signe un JWT de session avec son identifiant unique (`jti`) et la version de
 * session du compte (`ver`).
 *
 * `jti` permet de révoquer UNE session sans conserver le jeton en clair ;
 * `ver` permet de révoquer TOUTES les sessions d'un compte en incrémentant
 * `users.token_version` (changement de mot de passe, blocage, déconnexion
 * globale, suppression).
 */
export async function signUserToken(
  payload: Record<string, unknown>,
  options?: { tokenVersion?: number }
): Promise<string> {
  const jti =
    typeof payload.jti === "string" && payload.jti
      ? payload.jti
      : globalThis.crypto.randomUUID();
  const tokenVersion = Number(options?.tokenVersion ?? payload.ver ?? 0);
  return new SignJWT({
    ...payload,
    jti,
    // `typ` est un claim, pas seulement l'en-tête protégé : c'est ce que le
    // vérificateur de session exige pour distinguer un jeton SSE ou Vibe.
    typ: MAI_SESSION_TOKEN_TYPE,
    ver: tokenVersion,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(MAI_SESSION_ISSUER)
    .setAudience([...MAI_SESSION_AUDIENCES])
    .setIssuedAt()
    .setExpirationTime(SESSION_TOKEN_LIFETIME)
    .sign(getJwtSecret());
}

export async function trySignRefreshedToken(params: {
  avatarUrl?: string | null;
  email: string;
  id: string;
  phone?: string | null;
  tier: string;
  tokenVersion?: number;
  username: string;
}): Promise<string | undefined> {
  if (!(process.env.MAI_JWT_SECRET || process.env.JWT_SECRET)) {
    return undefined;
  }
  try {
    return await signUserToken(
      {
        avatarUrl: params.avatarUrl || null,
        email: params.email,
        id: params.id,
        phone: params.phone || "",
        sub: params.id,
        tier: params.tier,
        username: params.username,
      },
      { tokenVersion: params.tokenVersion }
    );
  } catch {
    return undefined;
  }
}
