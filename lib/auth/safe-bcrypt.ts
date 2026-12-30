/**
 * Comparaison bcrypt tolérante à un hash absent — source unique.
 *
 * POURQUOI ce module existe : `bcrypt.compare(password, null)` lève une
 * exception. Un compte créé par OAuth ou OTP n'a pas de mot de passe local ;
 * une tentative de connexion par mot de passe produisait un 500 au lieu d'un
 * 401, ce qui révélait en plus l'existence d'un compte sans mot de passe
 * (CWE-476, oracle d'énumération).
 *
 * Le module est PUR : il reçoit la primitive de comparaison en paramètre afin
 * d'être importable et testable partout sans couplage à une lib native.
 */

/**
 * Hash constant dont le seul rôle est d'occuper le MÊME temps de calcul bcrypt
 * qu'une vérification réelle quand l'identifiant n'existe pas. Il n'est jamais
 * utilisé pour accepter une connexion.
 *
 * Préfixe `$2a$12$` impératif : PostgreSQL `pgcrypto` (`crypt()`) ne reconnaît
 * pas `$2b$` et le traite silencieusement en DES hérité (~0,01 ms au lieu de
 * ~250 ms), ce qui casserait l'égalisation de temps côté SQL. `$2a$12$` est
 * reconnu à la fois par `bcryptjs` et par `pgcrypto`.
 */
export const TIMING_EQUALIZER_HASH =
  "$2a$12$NhAXbTHtnFB1cmZzqVe75OZS0sF2zZDIO3.rY4tQkGOz1cQ6G0Tw2";

export type BcryptCompare = (
  password: string,
  hash: string
) => Promise<boolean>;

/**
 * Construit la comparaison sûre à partir de `bcrypt.compare`.
 *
 * Retourne toujours `false` quand le hash est absent, vide ou malformé. Avec
 * `timingEqualizer`, un hash constant est tout de même comparé pour que la
 * réponse prenne le même temps qu'un compte réel dont le mot de passe est faux.
 */
export function createSafeBcryptCompare(compare: BcryptCompare) {
  return async function safeBcryptCompare(
    password: string,
    hash: string | null | undefined,
    options: { timingEqualizer?: boolean } = {}
  ): Promise<boolean> {
    const usableHash = typeof hash === "string" && hash.trim() ? hash : null;
    const candidate =
      typeof password === "string" && password.length > 0 ? password : "";

    if (!usableHash) {
      if (options.timingEqualizer) {
        await compare(candidate, TIMING_EQUALIZER_HASH).catch(() => false);
      }
      return false;
    }

    try {
      return await compare(candidate, usableHash);
    } catch {
      // Hash malformé (ligne héritée, troncature) : refus, jamais 500.
      return false;
    }
  };
}

export type SafeBcryptCompare = ReturnType<typeof createSafeBcryptCompare>;
