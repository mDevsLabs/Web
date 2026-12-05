import "server-only";

/**
 * GARDE D'ORIGINE DES MUTATIONS — UNE SEULE IMPLÉMENTATION
 *
 * Le cookie de session suffit à identifier le compte, pas à prouver que
 * l'appel vient de l'interface : une page tierce pourrait sinon écrire sans
 * que l'utilisateur l'ait demandé (CSRF). Même règle que Blackline / Quizzly
 * et l'hôte mAI. Aucune CORS permissive.
 *
 * Règle stricte pour une MUTATION (PUT/POST/PATCH/DELETE) :
 *  • `sec-fetch-site` `cross-site` ou `same-site` -> refus ;
 *  • `sec-fetch-site`, s'il est présent, doit valoir `same-origin` ou `none` ;
 *  • `Origin`, s'il est présent, doit être EXACTEMENT l'origine de la requête
 *    (`new URL(origin).origin === new URL(request.url).origin`) ; sinon refus ;
 *  • `Origin` invalide -> refus ;
 *  • `Origin` absent -> refus pour une mutation (les navigateurs envoient
 *    toujours `Origin` sur PUT/POST/PATCH/DELETE) ; on n'autorise qu'un
 *    `sec-fetch-site: same-origin|none` explicite.
 *
 * Les routes LECTURE SEULE (GET) authentifiées n'ont pas besoin de cette
 * garde : un GET ne change pas d'état et reste protégé par la session.
 */

/** `sec-fetch-site` autorisés pour une mutation. */
const SITES_AUTORISES = new Set(["same-origin", "none"]);

export function origineConfiance(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");

  // `same-site` (sous-domaine) et `cross-site` ne sont PAS acceptés pour
  // muter : seul `same-origin` / `none` le sont.
  if (site && !SITES_AUTORISES.has(site)) {
    return false;
  }

  const origin = request.headers.get("origin");

  if (origin) {
    try {
      return new URL(origin).origin === new URL(request.url).origin;
    } catch {
      return false;
    }
  }

  // `Origin` absent : autorisé UNIQUEMENT si la métadonnée dit explicitement
  // `same-origin` ou `none`. Un client non-navigateur reste bloqué (CSRF).
  return site !== null && SITES_AUTORISES.has(site);
}
