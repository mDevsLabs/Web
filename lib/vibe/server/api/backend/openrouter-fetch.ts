// @ts-nocheck
// ---------------------------------------------------------------------------
// PORTAGE HÔTE — copie fidèle de openrouter-fetch.ts (backend Val Town).
// Transformations : imports .ts sans extension, npm:hono -> hono,
// Deno.env -> process.env, KV SQLite remplacé par un stub (config.ts).
// Ce code Deno n'était pas dans le périmètre de types du projet ; il est
// exécuté tel quel par Next, sans réécriture métier.
// ---------------------------------------------------------------------------
import { getDb } from "./config";
import {
  ModelAccessError,
  requireChatModel,
  type SqlClient,
  validateModelRequest,
} from "./openrouter-models";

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
    const body = JSON.parse(init.body);
    const model = await requireChatModel(sql, body.model, true);
    validateModelRequest(body, model);
    return await fetch(url, init);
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
