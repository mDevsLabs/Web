import "server-only";

import { errorResponse } from "@/lib/api/error-response";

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

/**
 * Refus uniforme pour les méthodes mutantes : `null` si la requête est
 * autorisée, sinon une réponse 403. Les lectures restent exemptées.
 */
export function refuserMutationCrossOrigin(request: Request): Response | null {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return null;
  }
  if (origineConfiance(request)) {
    return null;
  }
  return errorResponse("access_denied", {
    message: "Origine de la requête non autorisée.",
    status: 403,
  });
}

/**
 * Wrapper des handlers mutants : la garde est évaluée AVANT le handler, donc
 * avant toute lecture de corps, écriture en base ou requête réseau sortante.
 */
export async function avecGardeOrigine(
  request: Request,
  handler: () => Promise<Response>
): Promise<Response> {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) {
    return refused;
  }
  return handler();
}
