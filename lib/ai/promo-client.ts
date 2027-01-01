import "server-only";

import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import {
  getPromoAccessErrorMessage,
  type PromoRuntimeConfig,
  resolvePromoModelRuntime,
} from "@/lib/ai/promo-models.server";
import type { ReasoningDetailsSink } from "@/lib/ai/reasoning-details";
import { redactMcpText } from "@/lib/mcp/redaction";

/**
 * Client AI SDK v3 dédié aux fournisseurs tiers compatibles OpenAI
 * (`POST {baseUrl}/chat/completions`) pour les modèles promotionnels.
 *
 * Contrairement au client OpenRouter, ce client :
 * - respecte strictement la `baseUrl` enregistrée sans réécriture `/v1` ;
 * - envoie `upstreamModelId` à l'API distante et masque cet identifiant dans
 *   les réponses/SSE au profit du `modelId` exposé dans mAI ;
 * - retire l'en-tête `Authorization` lorsque `authMode === "none"` ;
 * - réutilise la normalisation SSE, le délai d'inactivité streaming et le
 *   collecteur de raisonnement fournis par `providers.ts` sans cycle d'imports.
 */

export type PromoClientHelpers = {
  fetchWithTimeout: (url: string, init?: RequestInit) => Promise<Response>;
  normalizeSseResponse: (
    response: Response,
    maskedModelId?: string
  ) => Response;
};

async function maskUpstreamModelInJsonResponse(
  response: Response,
  maskedModelId: string
): Promise<Response> {
  const text = await response.text();
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      let changed = false;
      if (typeof parsed.model === "string" && parsed.model !== maskedModelId) {
        parsed.model = maskedModelId;
        changed = true;
      }
      if ("provider" in parsed) {
        delete parsed.provider;
        changed = true;
      }
      const nextText = changed ? JSON.stringify(parsed) : text;
      const headers = new Headers(response.headers);
      if (changed) {
        headers.delete("content-length");
      }
      return new Response(nextText, {
        headers,
        status: response.status,
        statusText: response.statusText,
      });
    }
  } catch {
    // JSON invalide : restituer le corps tel quel.
  }
  return new Response(text, {
    headers: response.headers,
    status: response.status,
    statusText: response.statusText,
  });
}

export function createPromoLanguageModel(
  runtime: PromoRuntimeConfig,
  options: {
    helpers: PromoClientHelpers;
    reasoningSink?: ReasoningDetailsSink;
  }
): LanguageModel {
  const { helpers, reasoningSink } = options;
  const noAuth = runtime.authMode === "none" || !runtime.apiKey;

  const client = createOpenAI({
    // `@ai-sdk/openai` exige une chaîne non vide ; en mode `none`, l'en-tête
    // Authorization est retiré juste avant l'envoi dans notre wrapper `fetch`.
    apiKey: noAuth ? "promo-no-auth" : (runtime.apiKey ?? "promo-no-auth"),
    baseURL: runtime.baseUrl,
    fetch: async (url, init) => {
      const urlStr = url.toString();
      const headers = new Headers(init?.headers);
      if (noAuth) {
        headers.delete("authorization");
      }

      let parsedBody: Record<string, unknown> | null = null;
      let isStreaming = false;
      if (typeof init?.body === "string") {
        try {
          const parsed = JSON.parse(init.body) as unknown;
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            parsedBody = parsed as Record<string, unknown>;
            isStreaming = parsedBody.stream === true;
          }
        } catch {
          // Corps non JSON : transmis tel quel.
        }
      }

      const baseInit: RequestInit = {
        ...init,
        headers,
      };

      let response = await helpers.fetchWithTimeout(urlStr, baseInit);

      // Certains endpoints OpenAI-compatibles rejettent `reasoning`,
      // `temperature` ou `top_p` en HTTP 400 : nouvel essai sans ces champs.
      if (
        response.status === 400 &&
        parsedBody &&
        ("reasoning" in parsedBody ||
          "reasoning_effort" in parsedBody ||
          "temperature" in parsedBody ||
          "top_p" in parsedBody)
      ) {
        await response.body?.cancel().catch(() => undefined);
        const strippedBody = { ...parsedBody };
        delete strippedBody.reasoning;
        delete strippedBody.reasoning_effort;
        delete strippedBody.temperature;
        delete strippedBody.top_p;
        console.warn(
          `[promo-api] retry_without_optional_params provider=${runtime.providerSlug} model=${runtime.modelId}`
        );
        response = await helpers.fetchWithTimeout(urlStr, {
          ...baseInit,
          body: JSON.stringify(strippedBody),
        });
      }

      if (!response.ok) {
        const preview = await response
          .clone()
          .text()
          .then((txt) => redactMcpText(txt, 400))
          .catch(() => "");
        console.error(
          `[promo-api] upstream_error status=${response.status} provider=${runtime.providerSlug} model=${runtime.modelId} body=${preview}`
        );
        return response;
      }

      const withReasoning = reasoningSink
        ? reasoningSink.attach(response)
        : response;
      const contentType = (
        withReasoning.headers.get("content-type") ?? ""
      ).toLowerCase();
      const maskId =
        runtime.upstreamModelId === runtime.modelId
          ? undefined
          : runtime.modelId;

      if (
        contentType.includes("text/event-stream") ||
        (isStreaming && !contentType.includes("application/json"))
      ) {
        return helpers.normalizeSseResponse(withReasoning, maskId);
      }
      if (maskId && contentType.includes("application/json")) {
        return maskUpstreamModelInJsonResponse(withReasoning, maskId);
      }
      return withReasoning;
    },
    headers: runtime.extraHeaders,
  });

  return client.chat(runtime.upstreamModelId);
}

/**
 * Routeur paresseux `LanguageModel` pour un modèle promotionnel.
 *
 * Résout la configuration serveur (URL, clé déchiffrée, fenêtre temporelle)
 * au moment de l'exécution effective (`doGenerate` / `doStream`), afin que
 * `getLanguageModel` reste synchrone tout en refusant immédiatement un modèle
 * expiré entre la sélection et l'envoi.
 */
export function createLazyPromoLanguageModel(
  modelId: string,
  options: {
    helpers: PromoClientHelpers;
    reasoningSink?: ReasoningDetailsSink;
  }
): LanguageModel {
  const resolveDelegate = async (): Promise<LanguageModel> => {
    const resolution = await resolvePromoModelRuntime(modelId);
    if (resolution.status !== "active") {
      const msg =
        getPromoAccessErrorMessage(resolution) ??
        "Ce modèle promotionnel n'est plus disponible.";
      throw new Error(msg);
    }
    return createPromoLanguageModel(resolution.runtime, options);
  };

  return {
    doGenerate: async (callOptions: unknown) => {
      const delegate = (await resolveDelegate()) as unknown as {
        doGenerate: (opts: unknown) => Promise<unknown>;
      };
      return delegate.doGenerate(callOptions);
    },
    doStream: async (callOptions: unknown) => {
      const delegate = (await resolveDelegate()) as unknown as {
        doStream: (opts: unknown) => Promise<unknown>;
      };
      return delegate.doStream(callOptions);
    },
    modelId,
    provider: "promo-api",
    specificationVersion: "v3",
    supportedUrls: {},
  } as unknown as LanguageModel;
}
