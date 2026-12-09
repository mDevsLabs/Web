/**
 * Lecture UNIQUE du secret de signature des JWT de session.
 *
 * Trois modules lisaient l'environnement chacun à leur manière
 * (`lib/auth/session.ts`, `lib/auth/server-auth.ts`, `lib/site/session-auth.ts`),
 * avec deux défauts : aucune longueur minimale, et un repli silencieux sur
 * `JWT_SECRET` même en production. Un secret court se casse hors ligne, et un
 * secret générique partagé avec un autre service permettait de signer des
 * jetons de session depuis ce service.
 *
 * Règles (fail-closed) :
 *  • `MAI_JWT_SECRET` est le seul nom accepté en production ;
 *  • le secret doit faire au moins 32 octets ;
 *  • en développement, `JWT_SECRET` reste toléré (un seul secret local), mais
 *    la longueur minimale s'applique aussi.
 */
export const MIN_JWT_SECRET_BYTES = 32;

const DEV_FALLBACK = "JWT_SECRET";

function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/**
 * Secret utilisable, ou `null` si absent / invalide.
 *
 * Le `null` n'est pas un refus : `lib/auth/session.ts` s'en sert pour déléguer
 * la vérification à l'API émettrice (elle seule est autorité). La signature,
 * elle, passe par `requireMaiJwtSecret` et échoue explicitement.
 */
export function readMaiJwtSecret(): Uint8Array | null {
  const primary = process.env.MAI_JWT_SECRET?.trim();
  const fallback = process.env.JWT_SECRET?.trim();
  if (isProduction() && !primary) {
    return null;
  }
  const secret = primary || fallback;
  if (!secret) {
    return null;
  }
  const encoded = new TextEncoder().encode(secret);
  if (encoded.byteLength < MIN_JWT_SECRET_BYTES) {
    return null;
  }
  return encoded;
}

/** Variante stricte pour les chemins qui SIGNENT (l'absence est une erreur). */
export function requireMaiJwtSecret(): Uint8Array {
  const secret = readMaiJwtSecret();
  if (secret) {
    return secret;
  }
  const present =
    process.env.MAI_JWT_SECRET?.trim() || process.env.JWT_SECRET?.trim();
  if (!present) {
    throw new Error(
      isProduction()
        ? "MAI_JWT_SECRET manquant : la signature de session est indisponible en production."
        : "MAI_JWT_SECRET manquant : configurez un secret d'au moins 32 octets."
    );
  }
  if (isProduction() && !process.env.MAI_JWT_SECRET?.trim()) {
    throw new Error(
      `MAI_JWT_SECRET est obligatoire en production : le repli ${DEV_FALLBACK} n'est pas accepté.`
    );
  }
  throw new Error(
    `MAI_JWT_SECRET doit faire au moins ${MIN_JWT_SECRET_BYTES} octets.`
  );
}
