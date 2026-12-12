/**
 * Drapeau de tolérance d'identité (lecture e-mail / pseudonyme).
 *
 * Module PUR : il ne touche ni la base ni les secrets, donc il est importable
 * par les helpers client-safe (`lib/stats/sql-helpers.ts`, `lib/pages/identity.ts`)
 * sans tirer `lib/auth/identity-scope.ts`, qui est `server-only`.
 *
 * Le drapeau est une décision d'EXPLOITATION, jamais un défaut : sans lui, une
 * colonne `userId` polymorphe ne se résout que par `users.id`. C'est ce qui
 * empêche une adresse libérée puis réattribuée de rouvrir les données de
 * l'ancien titulaire.
 */
export function legacyIdentityMatchEnabled(): boolean {
  return process.env.CHAT_OWNER_LEGACY_MATCH === "true";
}
