// Politique de mot de passe PARTAGÉE entre les deux parcours de création de
// compte : le backend Hono (Val Town, `auth.ts`) et le parcours Next
// (`app/(auth)/actions.ts`). Un seul module, pur, sans dépendance : il tourne
// dans les deux runtimes (Deno côté Val Town, Node côté Next) et ne diverge
// jamais entre les deux.
//
// POURQUOI les deux bornes :
// - Le minimum était de 6 caractères, ce qui laisse une clé de recherche
//   triviale à un attaquant qui obtient un hash. Il passe à 8.
// - bcrypt tronque silencieusement au-delà de 72 OCTETS UTF-8. La borne était
//   mesurée en unités UTF-16 (`password.length`) : 30 emojis (4 octets chacun)
//   passaient le contrôle alors que bcrypt n'en hachait qu'une partie — deux
//   mots de passe différents devenaient interchangeables. La longueur est donc
//   mesurée en octets encodés.

/** Longueur minimale, en caractères. */
export const PASSWORD_MIN_LENGTH = 8;

/**
 * Borne supérieure bcrypt, en OCTETS UTF-8.
 *
 * 72 octets est la limite d'entrée de bcrypt ; au-delà, le hachage ignore
 * silencieusement le reste de la chaîne.
 */
export const PASSWORD_MAX_BYTES = 72;

/**
 * Conservé pour les appelants historiques : la borne affichée est de 72, mais
 * c'est bien la mesure en octets qui fait foi (`PASSWORD_MAX_BYTES`).
 */
export const PASSWORD_MAX_LENGTH = PASSWORD_MAX_BYTES;

const UTF8_ENCODER = new TextEncoder();

/**
 * Valide un mot de passe contre la politique commune.
 *
 * Renvoie `null` si le mot de passe est acceptable, sinon le message d'erreur
 * en français à présenter à l'utilisateur.
 */
export function checkPasswordPolicy(password: unknown): string | null {
  if (typeof password !== "string" || password.length === 0) {
    return "Le mot de passe est requis.";
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères.`;
  }
  // bcrypt compte des OCTETS, pas des caractères : « 30 emojis » dépasse la
  // limite alors que `password.length` vaut 60 (unités UTF-16).
  if (UTF8_ENCODER.encode(password).length > PASSWORD_MAX_BYTES) {
    return `Le mot de passe ne doit pas dépasser ${PASSWORD_MAX_BYTES} octets (les caractères accentués et les emojis comptent plusieurs octets).`;
  }
  return null;
}
