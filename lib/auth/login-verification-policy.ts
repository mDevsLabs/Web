// Politique PARTAGÉE du réglage administrateur `require_login_verification`.
//
// Une seule règle fait autorité pour l'exigence de code OTP à la connexion :
//
//   - `true`  → code de vérification exigé ;
//   - `false` → connexion directe autorisée (décision explicite d'un admin) ;
//   - `NULL`, colonne absente ou valeur illisible → code exigé (défaut sûr).
//
// Seule une valeur explicitement fausse désactive l'OTP : un réglage corrompu ne
// doit jamais ouvrir un chemin de connexion plus faible.

/** Valeur appliquée quand le réglage est absent, `NULL` ou illisible. */
export const LOGIN_VERIFICATION_DEFAULT = true;

function readBooleanFlag(value: unknown): boolean | null {
  if (value === false || value === 0) {
    return false;
  }
  if (value === true || value === 1) {
    return true;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "false" || normalized === "0" || normalized === "non") {
      return false;
    }
    if (
      normalized === "true" ||
      normalized === "1" ||
      normalized === "oui" ||
      normalized === "on"
    ) {
      return true;
    }
  }
  return null;
}

/**
 * Lit le réglage depuis une ligne utilisateur (`require_login_verification`) ou
 * directement depuis la valeur de colonne.
 *
 * Renvoie `null` quand le réglage n'est pas lisible : l'appelant peut alors
 * journaliser la décision par défaut.
 */
export function readRequireLoginVerification(
  userOrSetting: unknown
): boolean | null {
  if (userOrSetting && typeof userOrSetting === "object") {
    const record = userOrSetting as Record<string, unknown>;
    return readBooleanFlag(
      record.require_login_verification ?? record.requiresOtp
    );
  }
  return readBooleanFlag(userOrSetting);
}

/**
 * Décide si un compte doit passer par le code de vérification.
 *
 * Défaut sûr : tout ce qui n'est pas un `false` explicite exige l'OTP.
 */
export function shouldRequireLoginVerification(
  userOrSetting: unknown
): boolean {
  return (
    readRequireLoginVerification(userOrSetting) ?? LOGIN_VERIFICATION_DEFAULT
  );
}
