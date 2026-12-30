// @ts-nocheck
// ---------------------------------------------------------------------------
// BACKEND VIBE HÔTE — exécuté côté serveur Next.js (`local-app.ts`).
// ---------------------------------------------------------------------------
import { injectMaiIdentityPrompt } from "@/lib/ai/mai-identity";
import { getDb } from "./config";
import {
  ModelAccessError,
  requireChatModel,
  type SqlClient,
  validateModelRequest,
} from "./openrouter-models";
import { _resolveOpenRouterModel } from "./vibe-mai-core";

const DEFAULT_OPENROUTER_TIMEOUT_MS = 30_000;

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
    const requestedModel = String(body.model || "");
    const model = await requireChatModel(sql, requestedModel, true);
    validateModelRequest(body, model);
    const resolvedModel = _resolveOpenRouterModel(requestedModel);
    const bodyWithModel =
      resolvedModel && resolvedModel !== body.model
        ? { ...body, model: resolvedModel }
        : body;
    const prepared = injectMaiIdentityPrompt(
      bodyWithModel,
      requestedModel,
      "openai"
    );
    const signal =
      init.signal ?? AbortSignal.timeout(DEFAULT_OPENROUTER_TIMEOUT_MS);
    const nextInit =
      prepared === body
        ? { ...init, signal }
        : { ...init, body: JSON.stringify(prepared), signal };
    return await fetch(url, nextInit);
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
