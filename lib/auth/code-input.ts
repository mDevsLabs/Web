/**
 * Utilitaires purs (client-safe) de nettoyage et validation stricte des codes
 * de vérification par e-mail (6 chiffres), des codes TOTP (6 chiffres) et des
 * codes de récupération 2FA (alphabet alphanumérique sans ambiguïté + tirets).
 */

export const SIX_DIGIT_CODE_LENGTH = 6;
export const SIX_DIGIT_CODE_REGEX = /^\d{6}$/;

/**
 * Longueur maximale acceptée lors de la saisie d'un code de récupération
 * (40 caractères + tirets/espaces). Dupliquée ici en client-safe pour éviter
 * d'importer `node:crypto` dans les bundles navigateur.
 */
export const RECOVERY_CODE_INPUT_MAX_LENGTH = 96;

/** Extrait strictement les chiffres `0-9` et borne à 6 caractères maximum. */
export function sanitizeSixDigitCode(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, SIX_DIGIT_CODE_LENGTH);
}

/** Vérifie qu'une chaîne correspond exactement à 6 chiffres `0-9`. */
export function isStrictSixDigitCode(raw: string): boolean {
  return SIX_DIGIT_CODE_REGEX.test(raw.trim());
}

/**
 * Filtre un code de récupération 2FA : convertit en majuscules, ne conserve
 * que les caractères alphanumériques autorisés et les tirets, et borne la
 * longueur. Compatible avec les codes 40 car. (8×5) et anciens codes 10 car.
 */
export function sanitizeRecoveryCodeInput(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, RECOVERY_CODE_INPUT_MAX_LENGTH);
}

/**
 * Empêche la frappe au clavier de tout caractère imprimable autre que `0-9`
 * tout en préservant la navigation (Backspace, Tab, flèches) et les raccourcis
 * (Ctrl/Cmd+C/V/A/X/Z).
 */
export function preventNonDigitKeyDown(event: {
  altKey: boolean;
  ctrlKey: boolean;
  key: string;
  metaKey: boolean;
  preventDefault: () => void;
}): void {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return;
  }
  if (event.key.length === 1 && !/^\d$/.test(event.key)) {
    event.preventDefault();
  }
}

/**
 * Empêche la frappe au clavier de tout caractère imprimable hors `[A-Za-z0-9-]`
 * dans le champ dédié aux codes de récupération.
 */
export function preventInvalidRecoveryKeyDown(event: {
  altKey: boolean;
  ctrlKey: boolean;
  key: string;
  metaKey: boolean;
  preventDefault: () => void;
}): void {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return;
  }
  if (event.key.length === 1 && !/^[a-zA-Z0-9-]$/.test(event.key)) {
    event.preventDefault();
  }
}
