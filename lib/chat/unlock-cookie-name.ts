/**
 * Nom et attributs du cookie de déverrouillage d'une conversation.
 *
 * Module PUR (aucun import Next) pour être testable hors runtime Next.
 *
 * En production le nom porte le préfixe `__Host-` : le navigateur refuse alors
 * le cookie si `Secure` est absent, si `Path` n'est pas `/`, ou si un attribut
 * `Domain` est présent. Un sous-domaine compromis ne peut donc pas écraser le
 * déverrouillage d'une conversation. En développement HTTP local, `Secure` est
 * impossible et le nom historique est conservé.
 */

const UNLOCK_COOKIE_BASE = "mai_chat_unlock_";
const HOST_COOKIE_PREFIX = "__Host-";

export function isProductionCookieEnvironment(
  nodeEnv: string | undefined = process.env.NODE_ENV
): boolean {
  return nodeEnv === "production";
}

export function chatUnlockCookieName(
  chatId: string,
  isProduction: boolean = isProductionCookieEnvironment()
): string {
  const base = `${UNLOCK_COOKIE_BASE}${chatId}`;
  return isProduction ? `${HOST_COOKIE_PREFIX}${base}` : base;
}

/** Nom sans préfixe, utilisé pour purger un cookie d'un déploiement antérieur. */
export function legacyChatUnlockCookieName(chatId: string): string {
  return `${UNLOCK_COOKIE_BASE}${chatId}`;
}

/** Attributs communs ; `secure` suit l'environnement (exigé par `__Host-`). */
export function chatUnlockCookieAttributes(isProduction: boolean) {
  return {
    httpOnly: true,
    path: "/",
    sameSite: "lax" as const,
    secure: isProduction,
  };
}
