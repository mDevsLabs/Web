import "server-only";

import type OpenAI from "openai";
import {
  INSTABOX_FOURNISSEUR,
  isInstaboxFamilyModelId,
  isInstaboxFreeModelId,
  toCanonicalInstaboxModelId,
} from "@/lib/ai/instabox-access";
import {
  createInstaboxOpenAIClient,
  hasInstaboxApiKey,
} from "@/lib/ai/instabox-client";
import type { ChatModel } from "@/lib/ai/models";
import { maiModelsList } from "@/lib/site/mai-models";
import type { SqlClient, StoredModel } from "@/openrouter-models";
import { effectiveModel, isPublicChatModel } from "@/openrouter-models";

/**
 * Synchronisation dynamique du catalogue Instabox (`GET /v1/models`).
 *
 * Les modèles retournés par Instabox (`/v1/models` au format OpenAI minimal)
 * ne contiennent que `id`, `object`, `created`, `owned_by`. Ce module :
 * 1. interroge `client.models.list()` avec un cache TTL court (2 min) ;
 * 2. enrichit chaque modèle avec `openrouter_models` (overrides admin) et les
 *    fiches connues (`maiModelsList`), tout en acceptant n'importe quel nouveau
 *    modèle installé dynamiquement sur Instabox ;
 * 3. maintient un index mémoire des identifiants Instabox pour le routage.
 */

export const INSTABOX_CATALOG_TTL_MS = 120_000;
const INSTABOX_FETCH_TIMEOUT_MS = 5000;

export type InstaboxRawModel = {
  id: string;
  created?: number;
  owned_by?: string;
};

type CachedList = {
  expiresAt: number;
  models: InstaboxRawModel[];
};

let cachedList: CachedList | null = null;
let inFlightList: Promise<InstaboxRawModel[] | null> | null = null;
let lastDbSyncSignature: string | null = null;

// Index insensible à la casse -> identifiant exact exposé par Instabox.
const registeredInstaboxIds = new Map<string, string>();

const KNOWN_MAI_DETAIL_BY_KEY = new Map(
  maiModelsList.map((detail) => [detail.id.toLowerCase(), detail])
);

export function registerInstaboxModelIds(ids: Iterable<string>): void {
  for (const id of ids) {
    const trimmed = typeof id === "string" ? id.trim() : "";
    if (!trimmed) continue;
    registeredInstaboxIds.set(trimmed.toLowerCase(), trimmed);
  }
}

export function resolveRegisteredInstaboxModelId(
  modelId: string | null | undefined
): string | null {
  if (typeof modelId !== "string") return null;
  const trimmed = modelId.trim();
  if (!trimmed) return null;
  const normalized = trimmed.replace(/^mdevslabs\//i, "").toLowerCase();
  const registered =
    registeredInstaboxIds.get(trimmed.toLowerCase()) ??
    registeredInstaboxIds.get(normalized);
  if (registered) {
    return registered;
  }
  if (isInstaboxFamilyModelId(trimmed)) {
    return toCanonicalInstaboxModelId(trimmed);
  }
  return null;
}

export function resetInstaboxCatalogCache(): void {
  cachedList = null;
  inFlightList = null;
  lastDbSyncSignature = null;
  registeredInstaboxIds.clear();
}

export async function fetchLiveInstaboxModels(options?: {
  client?: OpenAI;
  forceRefresh?: boolean;
}): Promise<InstaboxRawModel[] | null> {
  if (!options?.client && (process.env.VITEST || !hasInstaboxApiKey())) {
    return null;
  }

  const now = Date.now();
  if (!options?.forceRefresh && cachedList && now < cachedList.expiresAt) {
    return cachedList.models;
  }

  if (!options?.forceRefresh && inFlightList) {
    return inFlightList;
  }

  const loadPromise = (async (): Promise<InstaboxRawModel[] | null> => {
    try {
      const client =
        options?.client ??
        createInstaboxOpenAIClient({
          maxRetries: 0,
          timeoutMs: INSTABOX_FETCH_TIMEOUT_MS,
        });
      const page = await client.models.list();
      const seen = new Set<string>();
      const models: InstaboxRawModel[] = [];

      for (const item of page.data ?? []) {
        const id = typeof item?.id === "string" ? item.id.trim() : "";
        if (!id || seen.has(id)) continue;
        seen.add(id);
        models.push({
          created:
            typeof item.created === "number" && Number.isFinite(item.created)
              ? item.created
              : 0,
          id,
          owned_by:
            typeof item.owned_by === "string" && item.owned_by.trim()
              ? item.owned_by.trim()
              : "mDevsLabs",
        });
      }

      registerInstaboxModelIds(models.map((m) => m.id));
      cachedList = {
        expiresAt: Date.now() + INSTABOX_CATALOG_TTL_MS,
        models,
      };
      return models;
    } catch (error) {
      console.warn(
        `[instabox] Impossible de lire GET /v1/models : ${
          error instanceof Error ? error.message : String(error)
        }`
      );
      return cachedList?.models ?? null;
    } finally {
      inFlightList = null;
    }
  })();

  if (!options?.forceRefresh) {
    inFlightList = loadPromise;
  }
  return loadPromise;
}

function findStoredModelCaseInsensitive(
  byId: Map<string, StoredModel>,
  id: string
): StoredModel | undefined {
  const direct = byId.get(id);
  if (direct) return direct;
  const lower = id.toLowerCase();
  for (const [key, value] of byId.entries()) {
    if (key.toLowerCase() === lower) {
      return value;
    }
  }
  return undefined;
}

function buildDefaultParametersForKnownDetail(
  functionCalling: boolean | undefined
): string[] {
  const base = [
    "max_tokens",
    "temperature",
    "top_p",
    "stream",
    "stop",
    "response_format",
    "seed",
  ];
  if (functionCalling !== false) {
    base.push("tools");
  }
  return base;
}

export function buildInstaboxChatModel(params: {
  raw: InstaboxRawModel;
  stored?: StoredModel;
}): ChatModel {
  const { raw, stored } = params;
  const detail = KNOWN_MAI_DETAIL_BY_KEY.get(
    raw.id.replace(/^mdevslabs\//i, "").toLowerCase()
  );

  if (stored) {
    const eff = effectiveModel(stored);
    const explicitIsFree =
      typeof stored.overrides?.isFree === "boolean"
        ? stored.overrides.isFree
        : undefined;
    return {
      architecture: eff.architecture,
      description:
        eff.description ||
        detail?.description ||
        `Modèle ${raw.id} hébergé dans le cloud sur Instabox.`,
      fournisseur: INSTABOX_FOURNISSEUR,
      id: raw.id,
      isFree: explicitIsFree ?? isInstaboxFreeModelId(raw.id),
      maxContext: eff.maxContext || detail?.contextWindow || 128_000,
      ...(typeof eff.maxOutput === "number" && eff.maxOutput > 0
        ? { maxOutput: eff.maxOutput }
        : detail?.maxOutputTokens
          ? { maxOutput: detail.maxOutputTokens }
          : {}),
      name: eff.name || detail?.name || raw.id,
      provider: eff.provider || "mdevslabs",
      reasoning:
        (eff.reasoning as ChatModel["reasoning"]) ??
        (detail?.capabilities.reasoning
          ? { default_enabled: false, mandatory: false }
          : null),
      supported_parameters:
        Array.isArray(eff.supported_parameters) &&
        eff.supported_parameters.length > 0
          ? eff.supported_parameters
          : buildDefaultParametersForKnownDetail(
              detail?.capabilities.functionCalling
            ),
    };
  }

  const vision = detail?.vision ?? /(?:vision|vl|multimodal)/i.test(raw.id);
  const inputModalities = vision ? ["text", "image"] : ["text"];
  const modality = vision ? "text+image->text" : "text->text";
  const suffix = detail
    ? detail.description
    : `Modèle ${raw.id} hébergé sur le serveur Instabox.`;

  return {
    architecture: {
      input_modalities: inputModalities,
      modality,
      output_modalities: ["text"],
    },
    description: suffix,
    fournisseur: INSTABOX_FOURNISSEUR,
    id: raw.id,
    isFree: isInstaboxFreeModelId(raw.id),
    maxContext: detail?.contextWindow ?? 128_000,
    maxOutput: detail?.maxOutputTokens ?? 16_384,
    name: detail?.name ?? raw.id,
    provider: "mdevslabs",
    reasoning: detail?.capabilities.reasoning
      ? { default_enabled: false, mandatory: false }
      : null,
    supported_parameters: buildDefaultParametersForKnownDetail(
      detail?.capabilities.functionCalling
    ),
  };
}

/**
 * Construit le catalogue Instabox à partir de la réponse live `/v1/models`,
 * enrichi avec les lignes Neon et `maiModelsList`.
 * Retourne `null` si le serveur Instabox n'a pas pu être interrogé.
 */
export async function resolveLiveInstaboxChatModels(params?: {
  byId?: Map<string, StoredModel>;
  client?: OpenAI;
  sql?: SqlClient;
}): Promise<ChatModel[] | null> {
  const live = await fetchLiveInstaboxModels({ client: params?.client });
  if (!live) {
    return null;
  }

  const byId = params?.byId ?? new Map<string, StoredModel>();
  const models: ChatModel[] = [];

  for (const raw of live) {
    const stored = findStoredModelCaseInsensitive(byId, raw.id);
    if (stored && !stored.isActive) {
      continue;
    }
    if (
      stored &&
      stored.fournisseur === "openrouter" &&
      !isPublicChatModel(stored)
    ) {
      continue;
    }
    models.push(buildInstaboxChatModel({ raw, stored }));
  }

  if (params?.sql) {
    void syncLiveInstaboxRowsToDb(params.sql, models, live).catch(
      () => undefined
    );
  }

  return models;
}

async function syncLiveInstaboxRowsToDb(
  sql: SqlClient,
  models: ChatModel[],
  rawList: InstaboxRawModel[]
): Promise<void> {
  const signature = models
    .map((m) => m.id)
    .sort()
    .join("|");
  if (signature === lastDbSyncSignature) {
    return;
  }
  lastDbSyncSignature = signature;

  const rawById = new Map(rawList.map((r) => [r.id, r]));
  const activeIds = new Set(rawList.map((r) => r.id));

  for (const model of models) {
    const raw = rawById.get(model.id);
    const created =
      raw?.created && raw.created > 0
        ? raw.created
        : Math.floor(Date.now() / 1000);
    await sql`
      INSERT INTO public.openrouter_models (
        id, provider, name, description, created, context_length, max_output_tokens,
        architecture, pricing, supported_parameters, upstream, overrides,
        "isActive", is_available, last_seen_at, updated_at, type, fournisseur
      )
      VALUES (
        ${model.id},
        ${model.provider || "mdevslabs"},
        ${model.name},
        ${model.description},
        ${created},
        ${model.maxContext ?? 128_000},
        ${model.maxOutput ?? 16_384},
        ${JSON.stringify(model.architecture ?? {})}::jsonb,
        '{}'::jsonb,
        ${JSON.stringify(model.supported_parameters ?? [])}::jsonb,
        ${JSON.stringify({
          id: model.id,
          object: "model",
          owned_by: raw?.owned_by ?? "mDevsLabs",
          ...(model.reasoning ? { reasoning: model.reasoning } : {}),
        })}::jsonb,
        '{}'::jsonb,
        TRUE,
        TRUE,
        now(),
        now(),
        'chat',
        ${INSTABOX_FOURNISSEUR}
      )
      ON CONFLICT (id) DO UPDATE SET
        is_available = TRUE,
        last_seen_at = now(),
        updated_at = now(),
        fournisseur = ${INSTABOX_FOURNISSEUR}
    `;
  }

  if (activeIds.size > 0) {
    const idArray = Array.from(activeIds);
    await sql`
      UPDATE public.openrouter_models
      SET is_available = FALSE, updated_at = now()
      WHERE fournisseur = ${INSTABOX_FOURNISSEUR}
        AND is_available = TRUE
        AND NOT (id = ANY(${idArray}::text[]))
    `;
  }
}
