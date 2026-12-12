/**
 * Validation des liens de notification (F-12).
 *
 * POURQUOI : `Notification.link` est écrit par des producteurs variés (route
 * HTTP, réplication Vibe, ticks internes) puis rendu en `href` et même assigné
 * à `window.location.href` par la cloche. Une valeur `javascript:alert(1)`, un
 * `//evil.com` ou un `https://evil.com` transformaient donc un simple clic sur
 * une notification en exécution ou en redirection hors du site.
 *
 * RÈGLE : seuls les CHEMINS INTERNES sont acceptés — une valeur commençant par
 * `/`, sans `//` (URL protocole-relatif), sans barre oblique inverse (que
 * `URL` normalise en `/`) et sans schéma. Le serveur refuse ces valeurs à
 * l'écriture ; le rendu les neutralise aussi, car les lignes historiques
 * peuvent déjà en contenir.
 *
 * Module volontairement sans dépendance : il est importé par la route
 * (`server-only`) ET par la cloche (client).
 */

const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

/** Retourne le chemin interne sûr, ou `null` si la valeur est refusée. */
export function sanitizeNotificationLink(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const value = raw.trim();
  if (!value || CONTROL_CHARS.test(value)) {
    return null;
  }
  // Un schéma (`javascript:`, `http:`, `data:`…) n'est jamais un chemin.
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
    return null;
  }
  if (!value.startsWith("/") || value.startsWith("//")) {
    return null;
  }
  // `URL` traite `\` comme `/` : `/\evil.com` deviendrait `//evil.com`.
  if (value.includes("\\")) {
    return null;
  }
  try {
    const base = "https://mai.invalid";
    const resolved = new URL(value, base);
    if (resolved.origin !== base) {
      return null;
    }
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return null;
  }
}
