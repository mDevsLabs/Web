import { getDb } from "./config.ts";
import {
  ModelAccessError,
  requireChatModel,
  type SqlClient,
  validateModelRequest,
} from "./openrouter-models.ts";

// Les services internes Vibe utilisent le même état d'activation que l'API publique.
// Leurs règles de forfait sont déjà appliquées par leurs handlers.
export async function fetchOpenRouter(
  url: string,
  init: RequestInit,
  sql: SqlClient = getDb()
): Promise<Response> {
  try {
    if (typeof init.body !== "string") {
      throw new ModelAccessError(
        400,
        "invalid_request_body",
        "Un corps JSON est requis."
      );
    }
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(init.body);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new SyntaxError("objet attendu");
      }
      body = parsed as Record<string, unknown>;
    } catch {
      // Une SyntaxError brute remontait en 500 opaques : le client recevait une
      // erreur de serveur pour un corps qu'il avait mal formé.
      throw new ModelAccessError(400, "invalid_json", "Corps JSON invalide.");
    }
    const model = await requireChatModel(sql, body.model, true);
    validateModelRequest(body, model);
    // Aucun appel fournisseur ne doit pendre indéfiniment : le signal de
    // l'appelant est respecté, sinon un timeout technique de 120 s s'applique.
    const signal = init.signal ?? AbortSignal.timeout(120_000);
    return await fetch(url, { ...init, signal });
  } catch (error) {
    if (!(error instanceof ModelAccessError)) throw error;
    return Response.json(
      { error: { code: error.code, message: error.message } },
      {
        status: error.status,
      }
    );
  }
}
