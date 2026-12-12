/**
 * Filtre d'URL externe des résultats de recherche (client-safe).
 *
 * POURQUOI : les fournisseurs de recherche renvoient des liens arbitraires.
 * Un `javascript:`, un `data:text/html` ou un `vbscript:` injecté dans
 * `<a href={url}>` devient un vecteur d'exécution au clic. Le simple test
 * « la chaîne n'est pas vide » ne dit rien du protocole.
 *
 * RÈGLE : on parse avec `new URL` et on n'accepte QUE `http:` et `https:`.
 * Tout le reste — protocole exotique, URL malformée, caractère de contrôle —
 * retourne `null`, et l'appelant écarte le résultat.
 *
 * Le site autonome (`apps/site/lib/url-safety.ts`) porte la même fonction :
 * les deux paquets ne partagent pas d'alias `@/`. Toute règle modifiée ici
 * doit l'être là-bas aussi.
 */

/** Caractères de contrôle : jamais légitimes dans une URL affichée. */
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

/**
 * Retourne l'URL normalisée si — et seulement si — c'est une URL HTTP(S)
 * absolue valide. Sinon `null`.
 */
export function sanitizeExternalHttpUrl(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHARS.test(trimmed)) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  if (!parsed.hostname) {
    return null;
  }
  return parsed.toString();
}
