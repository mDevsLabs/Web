/**
 * Réponse d'erreur interne uniforme du backend.
 *
 * POURQUOI CE MODULE
 *
 * Les handlers renvoyaient `err.message` brut au client. Une erreur Postgres
 * transporte le nom des tables et colonnes, parfois la chaîne de connexion ;
 * une erreur S3 transporte le corps de réponse du fournisseur ; une erreur
 * You.com transporte `HTTP 401: ...` et l'état de la clé amont. Ces messages
 * partaient jusque sur des endpoints anonymes (`/register`, `/login`).
 *
 * Le client ne reçoit plus qu'un message générique et un `requestId`. Ce
 * `requestId` est journalisé côté serveur avec l'erreur complète : c'est le
 * seul lien entre le rapport d'un utilisateur et la trace exploitable.
 *
 * Module sans dépendance : il est chargé aussi bien par le backend Deno
 * (`auth.ts`, `storage.ts`, `web.ts`) que par les routes Next.
 */

export const MESSAGE_ERREUR_INTERNE = "Erreur interne du serveur.";

export type InternalErrorPayload = {
  error: string;
  requestId: string;
};

/**
 * Journalise l'erreur complète et fabrique la charge utile générique.
 * Aucun détail de l'erreur ne franchit cette frontière.
 */
export function internalServerError(
  context: string,
  error: unknown
): InternalErrorPayload {
  const requestId = crypto.randomUUID();
  console.error(
    `[${context}] Erreur interne (requestId=${requestId}) :`,
    error
  );
  return { error: MESSAGE_ERREUR_INTERNE, requestId };
}

/** Variante Hono : `return internalServerErrorJson(c, "register", err)`. */
export function internalServerErrorJson<T = Response>(
  c: { json: (body: InternalErrorPayload, status: number) => T },
  context: string,
  error: unknown,
  status = 500
): T {
  return c.json(internalServerError(context, error), status);
}

/** Variante Next / Fetch : fabrique une `Response` JSON générique. */
export function internalServerErrorResponse(
  context: string,
  error: unknown,
  status = 500
): Response {
  return Response.json(internalServerError(context, error), { status });
}
