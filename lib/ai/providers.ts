import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import {
  INSTABOX_FOURNISSEUR,
  isInstaboxFamilyModelId,
} from "@/lib/ai/instabox-access";
import { createInstaboxLanguageModel } from "@/lib/ai/instabox-client";
import {
  fetchLiveInstaboxModels,
  resolveRegisteredInstaboxModelId,
} from "@/lib/ai/instabox-models";
import { injectMaiIdentityPrompt } from "@/lib/ai/mai-identity";
import { createLazyPromoLanguageModel } from "@/lib/ai/promo-client";
import { isKnownCachedPromoModelId } from "@/lib/ai/promo-models.server";
import { PROMO_FOURNISSEUR } from "@/lib/ai/promo-models-shared";
import { createDevNoAiLanguageModel } from "@/lib/dev/mock-ai";
import { isDevNoAiEnabled } from "@/lib/dev/preview";
import { redactMcpText } from "@/lib/mcp/redaction";
import { TECHNICAL_TIMEOUTS_MS } from "@/lib/plans/tier-capabilities";
import { titleModel } from "./models";
import type { ReasoningDetailsSink } from "./reasoning-details";
import { filterModelsForTier } from "./registry/tiers";

// Alias cloud mAI -> modèles backing OpenRouter réels
export const MAI_BACKING_MODELS: Record<string, string> = {
  "mai-2": "deepseek/deepseek-v4.1-flash",
  "mai-2-mini": "minimax/minimax-m3",
  "mai-2.5-apex": "openai/gpt-6.1-terra",
  "mai-2.5-omni": "openai/gpt-6-luna",
  "mai-2.5-opal": "openai/gpt-6.1-sol",
  "mai-3-apex": "anthropic/claude-sonnet-5.6",
  "mai-3-omni": "anthropic/claude-haiku-5.5",
  "mai-3-opal": "anthropic/claude-opus-5.6",
  "mdevslabs/mai-2": "deepseek/deepseek-v4.1-flash",
  "mdevslabs/mai-2-mini": "minimax/minimax-m3",
  "mdevslabs/mai-2.5-apex": "openai/gpt-6.1-terra",
  "mdevslabs/mai-2.5-omni": "openai/gpt-6-luna",
  "mdevslabs/mai-2.5-opal": "openai/gpt-6.1-sol",
  "mdevslabs/mai-3-apex": "anthropic/claude-sonnet-5.6",
  "mdevslabs/mai-3-omni": "anthropic/claude-haiku-5.5",
  "mdevslabs/mai-3-opal": "anthropic/claude-opus-5.6",
};

// Modèles OpenRouter qui n'acceptent pas temperature / top_p (rejet HTTP 400).
// Le provider @ai-sdk/openai ne les reconnaît pas à cause du préfixe `openai/`.
const NO_SAMPLING_MODELS = new Set([
  "openai/gpt-6.1-sol",
  "openai/gpt-6.1-terra",
  "openai/gpt-6-luna",
]);

function isNoSamplingModel(targetModelId: string): boolean {
  const lower = targetModelId.toLowerCase().trim();
  if (NO_SAMPLING_MODELS.has(lower)) {
    return true;
  }
  return /^openai\/o[134](-|$)/.test(lower);
}

/**
 * Résout l'identifiant réel OpenRouter pour un modèle demandé (alias mAI ou
 * identifiant OpenRouter direct).
 */
export function resolveOpenRouterModelId(modelId: string): string {
  const normalized = modelId.toLowerCase().trim();
  return MAI_BACKING_MODELS[normalized] || modelId.trim();
}

const ADAPTIVE_MAX_TOKENS_BY_EFFORT = {
  default: 32_768,
  high: 32_768,
  low: 16_384,
  max: 48_000,
  medium: 32_768,
  minimal: 16_384,
  xhigh: 48_000,
} as const;

const MIN_RETRY_MAX_TOKENS = 1024;
const MIN_AFFORDABLE_TOKENS_FOR_RETRY = 1200;

/**
 * Calcule un plafond `max_tokens` adaptatif selon le niveau de réflexion
 * demandé afin d'éviter la pré-réservation inutile de 128K ou 256K jetons
 * sur des échanges courants.
 */
export function resolveAdaptiveMaxTokensCap(
  body: Record<string, unknown>
): number {
  let effort = "";
  if (typeof body.reasoning_effort === "string") {
    effort = body.reasoning_effort.trim().toLowerCase();
  } else if (
    body.reasoning &&
    typeof body.reasoning === "object" &&
    !Array.isArray(body.reasoning) &&
    typeof (body.reasoning as { effort?: unknown }).effort === "string"
  ) {
    effort = (body.reasoning as { effort: string }).effort.trim().toLowerCase();
  }
  if (effort in ADAPTIVE_MAX_TOKENS_BY_EFFORT) {
    return ADAPTIVE_MAX_TOKENS_BY_EFFORT[
      effort as keyof typeof ADAPTIVE_MAX_TOKENS_BY_EFFORT
    ];
  }
  return ADAPTIVE_MAX_TOKENS_BY_EFFORT.default;
}

/**
 * Extrait un plafond `max_tokens` réessayable lorsqu'un fournisseur amont
 * répond HTTP 402 faute de budget pour la borne initialement demandée
 * (ex. « can only afford 58275 »). Retourne `null` si aucun repli sûr n'est
 * possible.
 */
export function extractAffordableMaxTokens(
  errorBody: string,
  currentMaxTokens?: number
): number | null {
  if (!errorBody) return null;
  const match =
    /can only afford\s+([\d,\s]+)\b/i.exec(errorBody) ??
    /afford\s+up\s+to\s+([\d,\s]+)\s*tokens/i.exec(errorBody) ??
    /fewer\s+max_tokens[^0-9]{0,60}([\d,]+)\b/i.exec(errorBody);
  if (!match?.[1]) return null;
  const affordable = Number.parseInt(match[1].replace(/[\s,]/g, ""), 10);
  if (
    !Number.isFinite(affordable) ||
    affordable < MIN_AFFORDABLE_TOKENS_FOR_RETRY
  ) {
    return null;
  }
  const safeNext = Math.max(MIN_RETRY_MAX_TOKENS, Math.floor(affordable * 0.9));
  if (
    typeof currentMaxTokens === "number" &&
    Number.isFinite(currentMaxTokens) &&
    safeNext >= currentMaxTokens
  ) {
    return null;
  }
  return safeNext;
}

/**
 * Normalise un corps de requête `/chat/completions` avant envoi :
 * - injecte le prompt d'identité mAI pour les alias souverains ;
 * - traduit `reasoning_effort` vers `reasoning: { effort }` ;
 * - borne prudemment `max_tokens` / `max_completion_tokens` selon l'effort ;
 * - retire `temperature` et `top_p` sur les modèles qui refusent ces paramètres.
 */
export function prepareOpenRouterRequestBody(
  rawBody: Record<string, unknown>,
  requestedModelId: string,
  targetModelId: string
): Record<string, unknown> {
  const body: Record<string, unknown> = { ...rawBody };

  // Traduction `reasoning_effort` -> `reasoning: { effort }`.
  if ("reasoning_effort" in body) {
    const effort = body.reasoning_effort;
    delete body.reasoning_effort;
    if (
      typeof effort === "string" &&
      effort.trim().length > 0 &&
      effort !== "none" &&
      !("reasoning" in body)
    ) {
      body.reasoning = { effort: effort.trim() };
    }
  }

  // Borne adaptative de `max_tokens` / `max_completion_tokens` pour éviter
  // la pré-réservation systématique de 128K-256K jetons par tour.
  const adaptiveCap = resolveAdaptiveMaxTokensCap(body);
  if (
    typeof body.max_tokens === "number" &&
    Number.isFinite(body.max_tokens) &&
    body.max_tokens > adaptiveCap
  ) {
    body.max_tokens = adaptiveCap;
  }
  if (
    typeof body.max_completion_tokens === "number" &&
    Number.isFinite(body.max_completion_tokens) &&
    body.max_completion_tokens > adaptiveCap
  ) {
    body.max_completion_tokens = adaptiveCap;
  }

  // Certains modèles refusent temperature/top_p.
  if (isNoSamplingModel(targetModelId)) {
    delete body.temperature;
    delete body.top_p;
  }

  // Prompt système d'identité souverain pour les alias mAI.
  return injectMaiIdentityPrompt(body, requestedModelId, "openai");
}

export const DEFAULT_OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

function isOpenRouterHost(baseUrl: string): boolean {
  try {
    const { hostname } = new URL(baseUrl);
    return hostname === "openrouter.ai" || hostname.endsWith(".openrouter.ai");
  } catch {
    return true;
  }
}

export function isNetlifyAiGatewayUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.pathname.includes("/.netlify/ai");
  } catch {
    return rawUrl.includes("/.netlify/ai");
  }
}

function isDirectOpenRouterKey(value: string | null | undefined): boolean {
  return Boolean(value?.trim().startsWith("sk-or-"));
}

/**
 * Résout l'URL de base OpenRouter effective.
 *
 * Netlify AI Gateway injecte automatiquement `OPENROUTER_BASE_URL=https://<site>/.netlify/ai`
 * au runtime, ce qui détourne les appels vers le proxy Netlify (soumis aux guardrails
 * ZDR / Free model training de Netlify) et provoque des HTTP 404.
 *
 * Dès qu'une vraie clé OpenRouter (`sk-or-…`, via `MAI_OPENROUTER_API_KEY`,
 * `OPENROUTER_API_KEY` ou argument explicite) est présente, on court-circuite
 * systématiquement `/.netlify/ai` (sauf opt-in explicite `MAI_ALLOW_NETLIFY_AI_GATEWAY=true`)
 * pour appeler directement `https://openrouter.ai/api/v1`.
 */
export function resolveOpenRouterBaseUrl(options?: {
  apiKey?: string | null;
  env?: Record<string, string | undefined>;
}): string {
  const env = options?.env ?? process.env;
  const rawBase = env.OPENROUTER_BASE_URL?.trim().replace(/\/+$/, "") || "";
  if (!rawBase) {
    return DEFAULT_OPENROUTER_BASE_URL;
  }
  const allowNetlifyGateway =
    env.MAI_ALLOW_NETLIFY_AI_GATEWAY?.trim().toLowerCase() === "true" ||
    env.MAI_ALLOW_NETLIFY_AI_GATEWAY?.trim() === "1";

  const hasDirectKey =
    isDirectOpenRouterKey(options?.apiKey) ||
    isDirectOpenRouterKey(env.MAI_OPENROUTER_API_KEY) ||
    isDirectOpenRouterKey(env.OPENROUTER_API_KEY);

  if (isNetlifyAiGatewayUrl(rawBase) && hasDirectKey && !allowNetlifyGateway) {
    return DEFAULT_OPENROUTER_BASE_URL;
  }
  return rawBase;
}

/**
 * Détecte une réponse 404 de blocage ZDR / guardrails renvoyée par Netlify AI
 * Gateway lorsqu'il a remplacé `OPENROUTER_API_KEY` par son propre jeton géré
 * sur une branche / preview où la clé utilisateur n'est pas exposée.
 */
export function isNetlifyGuardrailBlockError(
  status: number,
  bodyPreview: string,
  baseUrl: string
): boolean {
  if (status !== 404 || !isNetlifyAiGatewayUrl(baseUrl)) {
    return false;
  }
  return /guardrail restrictions|Free model training violation|ZDR violation/i.test(
    bodyPreview
  );
}

function isValidUrlCitationAnnotation(item: unknown): boolean {
  if (!item || typeof item !== "object") {
    return false;
  }
  const candidate = item as {
    type?: unknown;
    url_citation?: {
      end_index?: unknown;
      start_index?: unknown;
      title?: unknown;
      url?: unknown;
    };
  };
  return (
    candidate.type === "url_citation" &&
    Boolean(candidate.url_citation) &&
    typeof candidate.url_citation?.url === "string" &&
    typeof candidate.url_citation?.title === "string" &&
    typeof candidate.url_citation?.start_index === "number" &&
    typeof candidate.url_citation?.end_index === "number"
  );
}

/**
 * Normalise un objet JSON issu d'une ligne SSE `data: {...}` d'OpenRouter pour
 * respecter le schéma Zod strict de `@ai-sdk/openai` (`openaiChatChunkSchema`).
 *
 * Plusieurs fournisseurs routés par OpenRouter (Baidu ERNIE, MiniMax, DeepSeek,
 * Qwen…) émettent `delta.role: ""`, omettent `choices[i].index` ou
 * `tool_calls[j].index`, ou ajoutent des `annotations` non standard, ce qui
 * provoquait un rejet immédiat `AI_TypeValidationError` côté SDK avant tout
 * affichage de réponse.
 */
export function normalizeOpenRouterSsePayload(
  rawPayload: string,
  maskedModelId?: string
): string {
  const trimmed = rawPayload.trim();
  if (!trimmed || trimmed === "[DONE]") {
    return rawPayload;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return rawPayload;
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return rawPayload;
  }

  const record = parsed as Record<string, unknown>;
  const baseRecord: Record<string, unknown> = { ...record };
  let mutated = false;

  if (maskedModelId) {
    if (
      typeof baseRecord.model === "string" &&
      baseRecord.model !== maskedModelId
    ) {
      baseRecord.model = maskedModelId;
      mutated = true;
    }
    if ("provider" in baseRecord) {
      delete baseRecord.provider;
      mutated = true;
    }
  }

  if (!Array.isArray(record.choices)) {
    return mutated ? JSON.stringify(baseRecord) : rawPayload;
  }

  const normalizedChoices = record.choices.map((choice, choiceIndex) => {
    if (!choice || typeof choice !== "object") {
      return choice;
    }
    const nextChoice = { ...(choice as Record<string, unknown>) };
    if (typeof nextChoice.index !== "number") {
      nextChoice.index = choiceIndex;
      mutated = true;
    }

    if (
      nextChoice.finish_reason !== undefined &&
      nextChoice.finish_reason !== null &&
      typeof nextChoice.finish_reason !== "string"
    ) {
      nextChoice.finish_reason = String(nextChoice.finish_reason);
      mutated = true;
    }

    if (nextChoice.delta && typeof nextChoice.delta === "object") {
      const nextDelta = { ...(nextChoice.delta as Record<string, unknown>) };

      if ("role" in nextDelta) {
        if (
          nextDelta.role === "" ||
          nextDelta.role === null ||
          nextDelta.role === undefined
        ) {
          delete nextDelta.role;
          mutated = true;
        } else if (nextDelta.role !== "assistant") {
          nextDelta.role = "assistant";
          mutated = true;
        }
      }

      if (Array.isArray(nextDelta.content)) {
        nextDelta.content = nextDelta.content
          .map((part) => {
            if (typeof part === "string") {
              return part;
            }
            if (
              part &&
              typeof part === "object" &&
              typeof (part as { text?: unknown }).text === "string"
            ) {
              return (part as { text: string }).text;
            }
            return "";
          })
          .join("");
        mutated = true;
      }

      if (Array.isArray(nextDelta.tool_calls)) {
        nextDelta.tool_calls = nextDelta.tool_calls.map((tc, tcIndex) => {
          if (!tc || typeof tc !== "object") {
            return tc;
          }
          const nextTc = { ...(tc as Record<string, unknown>) };
          if (typeof nextTc.index !== "number") {
            nextTc.index = tcIndex;
            mutated = true;
          }
          if (nextTc.type !== undefined && nextTc.type !== "function") {
            nextTc.type = "function";
            mutated = true;
          }
          return nextTc;
        });
      }

      if ("annotations" in nextDelta) {
        if (Array.isArray(nextDelta.annotations)) {
          const validAnnotations = nextDelta.annotations.filter(
            isValidUrlCitationAnnotation
          );
          if (validAnnotations.length === 0) {
            delete nextDelta.annotations;
            mutated = true;
          } else if (validAnnotations.length !== nextDelta.annotations.length) {
            nextDelta.annotations = validAnnotations;
            mutated = true;
          }
        } else if (nextDelta.annotations !== null) {
          delete nextDelta.annotations;
          mutated = true;
        }
      }

      nextChoice.delta = nextDelta;
    }

    return nextChoice;
  });

  if (!mutated) {
    return rawPayload;
  }

  return JSON.stringify({
    ...baseRecord,
    choices: normalizedChoices,
  });
}

function normalizeSseLine(line: string, maskedModelId?: string): string {
  const hasCarriageReturn = line.endsWith("\r");
  const cleanLine = hasCarriageReturn ? line.slice(0, -1) : line;
  if (!cleanLine.startsWith("data:")) {
    return line;
  }
  const payload = cleanLine.slice(5);
  const leadingSpace = payload.startsWith(" ") ? " " : "";
  const normalized = normalizeOpenRouterSsePayload(payload, maskedModelId);
  if (normalized === payload) {
    return line;
  }
  return `data:${leadingSpace}${normalized.trim()}${hasCarriageReturn ? "\r" : ""}`;
}

export function normalizeOpenRouterSseResponse(
  response: Response,
  maskedModelId?: string
): Response {
  if (!response.body) {
    return response;
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let buffer = "";

  const transformed = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      flush(controller) {
        buffer += decoder.decode();
        if (buffer.length > 0) {
          controller.enqueue(
            encoder.encode(normalizeSseLine(buffer, maskedModelId))
          );
          buffer = "";
        }
      },
      transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        if (lines.length === 0) {
          return;
        }
        const output = `${lines.map((line) => normalizeSseLine(line, maskedModelId)).join("\n")}\n`;
        controller.enqueue(encoder.encode(output));
      },
    })
  );

  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(transformed, {
    headers,
    status: response.status,
    statusText: response.statusText,
  });
}

async function maskSovereignJsonResponse(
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
      if (changed) headers.delete("content-length");
      return new Response(nextText, {
        headers,
        status: response.status,
        statusText: response.statusText,
      });
    }
  } catch {
    // JSON invalide : restituer le texte intact.
  }
  return new Response(text, {
    headers: response.headers,
    status: response.status,
    statusText: response.statusText,
  });
}

/**
 * Résout la clé Bearer à utiliser vers OpenRouter.
 *
 * Vers `openrouter.ai`, seule une vraie clé OpenRouter (`OPENROUTER_API_KEY` ou
 * clé utilisateur `sk-or-…`) est acceptée : envoyer un JWT de session mAI ou
 * une clé `mai_…` produirait systématiquement une erreur HTTP 401 muette.
 */
export function resolveOpenRouterApiKey(options?: {
  apiKey?: string | null;
  baseUrl?: string;
  env?: Record<string, string | undefined>;
  sessionToken?: string | null;
}): string {
  const env = options?.env ?? process.env;
  const dedicatedEnvKey = env.MAI_OPENROUTER_API_KEY?.trim() || "";
  const envOpenRouterKey = env.OPENROUTER_API_KEY?.trim() || "";
  const userOpenRouterKey = options?.apiKey?.trim().startsWith("sk-or-")
    ? options.apiKey.trim()
    : "";

  // Priorité :
  // 1. Clé `sk-or-…` transmise explicitement en argument ;
  // 2. `MAI_OPENROUTER_API_KEY` (jamais surchargée par Netlify AI Gateway) ;
  // 3. `OPENROUTER_API_KEY` si présente.
  if (userOpenRouterKey) {
    return userOpenRouterKey;
  }
  if (dedicatedEnvKey) {
    return dedicatedEnvKey;
  }
  if (envOpenRouterKey) {
    return envOpenRouterKey;
  }

  const baseUrl =
    options?.baseUrl ||
    resolveOpenRouterBaseUrl({ apiKey: options?.apiKey, env });

  if (isOpenRouterHost(baseUrl)) {
    throw new Error(
      "Le service IA est momentanément indisponible. Réessayez dans un instant."
    );
  }

  const fallbackKey =
    options?.apiKey?.trim() ||
    options?.sessionToken?.trim() ||
    env.MAI_API_KEY?.trim() ||
    "";

  if (!fallbackKey) {
    throw new Error(
      "Aucun identifiant d'API disponible : OPENROUTER_API_KEY, session ou clé API absente."
    );
  }
  return fallbackKey;
}

// Résout un identifiant de modèle utilitaire (titres, résumés, planification)
// vers un modèle réellement accessible au forfait de l'utilisateur. Sans cela,
// un compte Free recevait un refus backend (model_access_denied) pour chaque
// tâche interne envoyée à un modèle payant, alors même que sa conversation
// utilise un modèle gratuit.
export function resolveTierCompatibleModelId(
  fallbackModelId: string,
  tier?: string | null
): string {
  if (!tier) {
    return fallbackModelId;
  }
  const accessible = filterModelsForTier(
    [{ id: fallbackModelId } as any],
    tier
  );
  if (accessible.length > 0) {
    return fallbackModelId;
  }
  const firstFree = filterModelsForTier(
    [
      { id: "mai-3-omni" },
      { id: "mai-2-mini" },
      { id: "google/gemma-4-26b-a4b-it:free" },
      { id: "nvidia/nemotron-3.5-lightning:free" },
    ] as any[],
    tier
  );
  return firstFree[0]?.id ?? fallbackModelId;
}

export function getLanguageModel(
  modelId: string,
  options?: {
    apiKey?: string | null;
    fournisseur?: string | null;
    sessionToken?: string | null;
    userId?: string | null;
    /**
     * Collecteur de `reasoning_details`. Transmis explicitement par l'appelant :
     * un module mutable partagé enverrait le raisonnement d'une requête chez
     * une autre requête concurrente.
     */
    reasoningSink?: ReasoningDetailsSink;
  }
): LanguageModel {
  if (isDevNoAiEnabled()) {
    return createDevNoAiLanguageModel(modelId);
  }

  const normalizedLower = modelId.toLowerCase().trim();
  const isKnownOpenRouterAlias = Boolean(MAI_BACKING_MODELS[normalizedLower]);

  if (!isKnownOpenRouterAlias) {
    if (
      options?.fournisseur === PROMO_FOURNISSEUR ||
      isKnownCachedPromoModelId(modelId) ||
      (options?.fournisseur !== "openrouter" &&
        normalizedLower.startsWith("promo/"))
    ) {
      return createLazyPromoLanguageModel(modelId.trim(), {
        helpers: {
          fetchWithTimeout: (url, init) => fetchWithModelCallTimeout(url, init),
          normalizeSseResponse: normalizeOpenRouterSseResponse,
        },
        reasoningSink: options?.reasoningSink,
      });
    }

    const registeredInstaboxId = resolveRegisteredInstaboxModelId(modelId);
    if (
      options?.fournisseur === INSTABOX_FOURNISSEUR ||
      registeredInstaboxId ||
      isInstaboxFamilyModelId(modelId)
    ) {
      return createInstaboxLanguageModel(
        registeredInstaboxId ?? modelId.trim()
      );
    }

    // Modèle dynamique sans `/` inconnu sur une instance froide : vérifier
    // paresseusement auprès de `GET /v1/models` au premier appel avant de
    // décider entre Instabox et OpenRouter.
    if (!modelId.includes("/") && options?.fournisseur !== "openrouter") {
      return createLazyRoutedLanguageModel(modelId, options);
    }
  }

  return createOpenRouterLanguageModel(modelId, options);
}

function createLazyRoutedLanguageModel(
  modelId: string,
  options?: {
    apiKey?: string | null;
    sessionToken?: string | null;
    userId?: string | null;
    reasoningSink?: ReasoningDetailsSink;
  }
): LanguageModel {
  const resolveDelegate = async (): Promise<LanguageModel> => {
    await fetchLiveInstaboxModels().catch(() => null);
    const registeredId = resolveRegisteredInstaboxModelId(modelId);
    if (registeredId) {
      return createInstaboxLanguageModel(registeredId);
    }
    return createOpenRouterLanguageModel(modelId, options);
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
    provider: "mai-router",
    specificationVersion: "v3",
    supportedUrls: {},
  } as unknown as LanguageModel;
}

/**
 * Enveloppe `fetch` avec délai maximal sur la réponse initiale / inactivité
 * (`TECHNICAL_TIMEOUTS_MS.modelCall`, 120 s), sans interrompre un flux
 * streaming actif dont les octets continuent d'arriver au-delà de 120 s.
 */
export async function fetchWithModelCallTimeout(
  url: string,
  init?: RequestInit,
  options?: { fetchFn?: typeof fetch; timeoutMs?: number }
): Promise<Response> {
  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? TECHNICAL_TIMEOUTS_MS.modelCall;
  const timeoutController = new AbortController();
  const callerSignal = init?.signal ?? undefined;
  const combinedSignal = callerSignal
    ? AbortSignal.any([callerSignal, timeoutController.signal])
    : timeoutController.signal;

  let timer: ReturnType<typeof setTimeout> | null = null;
  let cleaned = false;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    callerSignal?.removeEventListener("abort", cleanup);
  };

  const resetTimer = () => {
    if (cleaned) return;
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timeoutController.abort(
        new DOMException(
          `Délai d'attente OpenRouter dépassé (${timeoutMs} ms).`,
          "TimeoutError"
        )
      );
    }, timeoutMs);
  };

  if (callerSignal?.aborted) {
    cleaned = true;
  } else {
    callerSignal?.addEventListener("abort", cleanup, { once: true });
    resetTimer();
  }

  let response: Response;
  try {
    response = await fetchFn(url, {
      ...init,
      signal: combinedSignal,
    });
  } catch (error) {
    cleanup();
    throw error;
  }

  if (!response.body) {
    cleanup();
    return response;
  }

  const reader = response.body.getReader();
  const wrappedBody = new ReadableStream<Uint8Array>({
    async cancel(reason) {
      cleanup();
      await reader.cancel(reason).catch(() => {});
    },
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          cleanup();
          controller.close();
          return;
        }
        // Un octet reçu prouve l'activité du fournisseur : on réarme le délai
        // d'inactivité pour ne jamais couper une génération légitimement longue.
        resetTimer();
        controller.enqueue(value);
      } catch (error) {
        cleanup();
        controller.error(error);
      }
    },
  });

  return new Response(wrappedBody, {
    headers: response.headers,
    status: response.status,
    statusText: response.statusText,
  });
}

function createOpenRouterLanguageModel(
  modelId: string,
  options?: {
    apiKey?: string | null;
    sessionToken?: string | null;
    userId?: string | null;
    reasoningSink?: ReasoningDetailsSink;
  }
): LanguageModel {
  // Redirection directe vers OpenRouter API v1 (en ignorant toute URL `/.netlify/ai`
  // injectée automatiquement par Netlify AI Gateway dès qu'une clé `sk-or-…` existe).
  const openRouterBaseUrl = resolveOpenRouterBaseUrl({
    apiKey: options?.apiKey,
  });

  const effectiveKey = resolveOpenRouterApiKey({
    apiKey: options?.apiKey,
    baseUrl: openRouterBaseUrl,
    sessionToken: options?.sessionToken,
  });

  const headers: Record<string, string> = {
    "HTTP-Referer": "https://mai.mdevs.fr",
    "X-Title": "mAI Web",
  };

  if (options?.userId && !isOpenRouterHost(openRouterBaseUrl)) {
    headers["x-user-id"] = options.userId;
  }

  const reasoningSink = options?.reasoningSink;
  const targetModelId = resolveOpenRouterModelId(modelId);

  const maiClient = createOpenAI({
    apiKey: effectiveKey,
    baseURL: openRouterBaseUrl,
    fetch: async (url, init) => {
      let urlStr = url.toString();
      if (
        isOpenRouterHost(urlStr) &&
        urlStr.includes("/chat/completions") &&
        !urlStr.includes("/v1/chat/completions")
      ) {
        urlStr = urlStr.replace("/chat/completions", "/v1/chat/completions");
      }

      let nextInit = init;
      let normalizedBody: Record<string, unknown> | null = null;
      let isStreamingRequest = false;
      if (typeof init?.body === "string") {
        try {
          const parsed = JSON.parse(init.body) as Record<string, unknown>;
          isStreamingRequest = parsed.stream === true;
          normalizedBody = prepareOpenRouterRequestBody(
            parsed,
            modelId,
            targetModelId
          );
          nextInit = { ...init, body: JSON.stringify(normalizedBody) };
        } catch {
          // Corps non-JSON : transmis tel quel.
        }
      }

      let response = await fetchWithModelCallTimeout(urlStr, nextInit);
      if (
        response.status === 400 &&
        normalizedBody &&
        ("reasoning" in normalizedBody ||
          "temperature" in normalizedBody ||
          "top_p" in normalizedBody)
      ) {
        await response.body?.cancel().catch(() => {});
        const strippedBody = { ...normalizedBody };
        delete strippedBody.reasoning;
        delete strippedBody.temperature;
        delete strippedBody.top_p;
        console.warn(
          `[openrouter] retry_without_optional_params requestedModel=${modelId} targetModel=${targetModelId}`
        );
        response = await fetchWithModelCallTimeout(urlStr, {
          ...init,
          body: JSON.stringify(strippedBody),
        });
      }

      if (response.status === 402 && normalizedBody) {
        const errText = await response
          .clone()
          .text()
          .catch(() => "");
        const currentLimit =
          typeof normalizedBody.max_tokens === "number"
            ? normalizedBody.max_tokens
            : typeof normalizedBody.max_completion_tokens === "number"
              ? normalizedBody.max_completion_tokens
              : undefined;
        const retryMaxTokens = extractAffordableMaxTokens(
          errText,
          currentLimit
        );
        if (retryMaxTokens !== null) {
          await response.body?.cancel().catch(() => {});
          const reducedBody: Record<string, unknown> = {
            ...normalizedBody,
            max_tokens: retryMaxTokens,
          };
          if ("max_completion_tokens" in reducedBody) {
            reducedBody.max_completion_tokens = retryMaxTokens;
          }
          response = await fetchWithModelCallTimeout(urlStr, {
            ...init,
            body: JSON.stringify(reducedBody),
          });
        }
      }

      if (!response.ok) {
        const preview = await response
          .clone()
          .text()
          .then((txt) => redactMcpText(txt, 400))
          .catch(() => "");
        const requestId =
          response.headers.get("x-request-id") ??
          response.headers.get("openrouter-request-id") ??
          "";
        if (isNetlifyGuardrailBlockError(response.status, preview, urlStr)) {
          console.error(
            `[openrouter] netlify_ai_gateway_guardrail_block status=404 requestedModel=${modelId} targetModel=${targetModelId} — la clé OPENROUTER_API_KEY de l'instance n'est pas une clé directe sk-or- dans ce contexte de déploiement`
          );
          return Response.json(
            {
              error: {
                code: "netlify_ai_gateway_guardrail",
                message:
                  "Le proxy AI Gateway de l'hébergeur a bloqué ce modèle gratuit par ses propres restrictions ZDR. Vérifiez que votre clé OPENROUTER_API_KEY (ou MAI_OPENROUTER_API_KEY) est bien exposée sur ce contexte de déploiement (Preview / Branch deploy).",
                type: "configuration_error",
              },
            },
            { status: 503 }
          );
        }
        console.error(
          `[openrouter] upstream_error status=${response.status}${requestId ? ` requestId=${redactMcpText(requestId, 120)}` : ""} requestedModel=${modelId} targetModel=${targetModelId} body=${preview}`
        );
        return response;
      }

      // Le provider ignore les blocs de raisonnement : c'est le dernier point
      // où le flux passe intact, donc le seul endroit où les capturer.
      const withReasoning = reasoningSink
        ? reasoningSink.attach(response)
        : response;
      const contentType = (
        withReasoning.headers.get("content-type") ?? ""
      ).toLowerCase();
      const maskAlias = targetModelId === modelId ? undefined : modelId;
      if (
        contentType.includes("text/event-stream") ||
        (isStreamingRequest && !contentType.includes("application/json"))
      ) {
        return normalizeOpenRouterSseResponse(withReasoning, maskAlias);
      }
      if (maskAlias && contentType.includes("application/json")) {
        return maskSovereignJsonResponse(withReasoning, maskAlias);
      }
      return withReasoning;
    },
    headers,
  });

  return maiClient.chat(targetModelId);
}

export function getTitleModel(options?: {
  apiKey?: string | null;
  sessionToken?: string | null;
  userId?: string | null;
  tier?: string | null;
}) {
  if (isDevNoAiEnabled()) {
    return createDevNoAiLanguageModel(titleModel.id, { kind: "title" });
  }
  return getLanguageModel(
    resolveTierCompatibleModelId(titleModel.id, options?.tier),
    options
  );
}

// Modèle utilitaire (titres, plans, compaction, routage d'outils) résolu selon
// le forfait de l'utilisateur : évite les refus backend pour les comptes Free
// tout en réutilisant le cache de session (aucun appel réseau supplémentaire).
export async function getUtilityModel(options?: {
  apiKey?: string | null;
  sessionToken?: string | null;
  tier?: string | null;
  userId?: string | null;
}) {
  const { getMaiUser } = await import("@/lib/auth/session");
  const maiUser =
    options?.tier === undefined && options?.sessionToken
      ? await getMaiUser(options.sessionToken).catch(() => null)
      : null;
  return getLanguageModel(
    resolveTierCompatibleModelId(titleModel.id, options?.tier ?? maiUser?.tier),
    options
  );
}
