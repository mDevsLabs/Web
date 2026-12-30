import "server-only";

import { errorResponse } from "@/lib/api/error-response";
import { origineConfiance } from "./origine-confiance-pure";

export { origineConfiance };

/**
 * GARDE D'ORIGINE DES MUTATIONS — UNE SEULE IMPLÉMENTATION
 *
 * Le cookie de session suffit à identifier le compte, pas à prouver que
 * l'appel vient de l'interface : une page tierce pourrait sinon écrire sans
 * que l'utilisateur l'ait demandé (CSRF). Même règle que Quizzly et l'hôte
 * mAI. Aucune CORS permissive.
 *
 * Les routes LECTURE SEULE (GET) authentifiées n'ont pas besoin de cette
 * garde : un GET ne change pas d'état et reste protégé par la session.
 */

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
