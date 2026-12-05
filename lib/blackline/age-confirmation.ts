/**
 * ============================================================================
 * MÉMORISATION LOCALE DE LA CONFIRMATION D'ÂGE (16+)
 * ============================================================================
 *
 * POURQUOI CE MODULE
 *
 * La confirmation PEGI 16 était redemandée à chaque lancement, et rien n'était
 * écrit. Le produit permet désormais de cocher « Ne plus demander » : l'accord
 * est alors retenu sur CET APPAREIL, pour ne plus interrompre l'entrée en jeu.
 *
 * CE QUI EST ÉCRIT, ET CE QUI NE L'EST PAS
 *
 * Uniquement le `localStorage` du navigateur, et uniquement après une
 * acceptation explicite. Rien en base, rien dans un cookie, rien sur le compte :
 * la question porte sur la personne devant l'écran, pas sur une session mAI.
 *
 * LA LIMITE EST ASSUMÉE
 *
 * Un autre profil mAI ouvert dans le même navigateur hérite de la réponse.
 * C'est le prix d'un opt-out sans stockage serveur — et c'est réversible depuis
 * Paramètres → Applications → Blackline (`clearAgeConfirmation`).
 *
 * FAIL-SAFE
 *
 * Une valeur absente, illisible ou inconnue vaut « non confirmé » : le pire
 * résultat d'une erreur de lecture est de reposer la question, jamais de
 * laisser entrer quelqu'un qui ne l'a pas confirmée.
 */

/** Clé namespacée : une autre application de l'hôte ne peut pas la confondre. */
export const AGE_CONFIRMATION_STORAGE_KEY = "mai.blackline.age-confirmation";

/**
 * Valeur écrite. Elle porte sa version : si le contrat change, l'ancienne
 * valeur ne vaudra plus confirmation et la question sera reposée.
 */
export const AGE_CONFIRMATION_VALUE = "pegi-16:v1";

/** Une valeur de stockage correspond-elle à une confirmation valide ? */
export function isStoredAgeConfirmation(value: string | null): boolean {
  return value === AGE_CONFIRMATION_VALUE;
}

/** L'appareil a-t-il déjà confirmé l'âge ? Toute anomalie vaut « non ». */
export function hasStoredAgeConfirmation(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return isStoredAgeConfirmation(
      window.localStorage.getItem(AGE_CONFIRMATION_STORAGE_KEY)
    );
  } catch {
    // Navigation privée, stockage désactivé : on redemandera la confirmation.
    return false;
  }
}

/**
 * Retient l'accord sur cet appareil.
 *
 * Un échec d'écriture ne doit jamais empêcher de jouer : la confirmation vaut
 * pour la session en cours, elle sera simplement reposée au prochain lancement.
 */
export function storeAgeConfirmation(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(
      AGE_CONFIRMATION_STORAGE_KEY,
      AGE_CONFIRMATION_VALUE
    );
  } catch {
    // Stockage refusé : la question reviendra, ce n'est pas une erreur d'accès.
  }
}

/** Oublie la confirmation : la question sera reposée au prochain lancement. */
export function clearAgeConfirmation(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.removeItem(AGE_CONFIRMATION_STORAGE_KEY);
  } catch {
    // Rien à faire : l'absence de stockage signifie déjà « pas de mémoire ».
  }
}
