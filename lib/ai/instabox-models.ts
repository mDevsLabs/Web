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
import type { StoredModel } from "@/lib/ai/openrouter-models";
import { effectiveModel, isPublicChatModel } from "@/lib/ai/openrouter-models";
import { getRedisClient } from "@/lib/cache/redis-client";
import { maiModelsList } from "@/lib/site/mai-models";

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
const INSTABOX_ERROR_BACKOFF_MS = [60_000, 300_000, 900_000] as const;
const INSTABOX_FETCH_TIMEOUT_MS = 5000;
const INSTABOX_DOWN_REDIS_KEY = "ai:instabox:models-down";

async function readSharedInstaboxDownUntil(): Promise<number> {
  if (!process.env.REDIS_URL?.trim()) {
    return 0;
  }
  try {
    const redis = await getRedisClient();
    if (!redis?.isReady) {
      return 0;
    }
    const raw = await redis.get(INSTABOX_DOWN_REDIS_KEY).catch(() => null);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

async function writeSharedInstaboxDown(cooldownMs: number): Promise<void> {
  if (!process.env.REDIS_URL?.trim()) {
    return;
  }
  try {
    const redis = await getRedisClient();
    if (!redis?.isReady) {
      return;
    }
    const until = Date.now() + cooldownMs;
    await redis.set(INSTABOX_DOWN_REDIS_KEY, String(until), {
      EX: Math.max(1, Math.ceil(cooldownMs / 1000)),
    });
  } catch {
    // Repli mémoire silencieux.
  }
}

async function clearSharedInstaboxDown(): Promise<void> {
  if (!process.env.REDIS_URL?.trim()) {
    return;
  }
  try {
    const redis = await getRedisClient();
    if (!redis?.isReady) {
      return;
    }
    await redis.del(INSTABOX_DOWN_REDIS_KEY);
  } catch {
    // Repli mémoire silencieux.
  }
}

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
let failedUntil = 0;
let consecutiveFailures = 0;
let inFlightList: Promise<InstaboxRawModel[] | null> | null = null;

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
  failedUntil = 0;
  consecutiveFailures = 0;
  inFlightList = null;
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
  if (!options?.forceRefresh && failedUntil > now) {
    return cachedList?.models ?? null;
  }
  if (!options?.forceRefresh && !options?.client) {
    const sharedUntil = await readSharedInstaboxDownUntil();
    if (sharedUntil > now) {
      failedUntil = sharedUntil;
      return cachedList?.models ?? null;
    }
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

      const recovered = consecutiveFailures > 0;
      failedUntil = 0;
      consecutiveFailures = 0;
      void clearSharedInstaboxDown();
      if (recovered) {
        console.info("[instabox] Connexion GET /v1/models rétablie.");
      }
      cachedList = {
        expiresAt: Date.now() + INSTABOX_CATALOG_TTL_MS,
        models,
      };
      return models;
    } catch (error) {
      // Backoff progressif (60 s -> 5 min -> 15 min) : évite de relancer un
      // timeout de 5 s et de saturer les logs Vercel tant que le tunnel
      // Instabox reste inaccessible.
      const backoffIndex = Math.min(
        consecutiveFailures,
        INSTABOX_ERROR_BACKOFF_MS.length - 1
      );
      const cooldownMs = INSTABOX_ERROR_BACKOFF_MS[backoffIndex];
      // Journaliser une seule fois lors du passage en panne pour ne pas saturer
      // les logs à chaque fin de backoff tant que l'endpoint reste injoignable.
      const shouldLog = consecutiveFailures === 0;
      consecutiveFailures += 1;
      failedUntil = Date.now() + cooldownMs;
      void writeSharedInstaboxDown(cooldownMs);
      if (shouldLog) {
        console.warn(
          `[instabox] Impossible de lire GET /v1/models : ${
            error instanceof Error ? error.message : String(error)
          } (pause ${Math.round(cooldownMs / 1000)} s, prochaines alertes masquées jusqu'au rétablissement)`
        );
      }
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
        `Modèle ${raw.id} disponible via l'API mAI.`,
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
 * filtré strictement aux modèles actifs et publics enregistrés en base
 * (`openrouter_models`). Les modèles Ollama X exposés par le serveur mais
 * absents de la base sont ignorés et ne sont jamais injectés ni insérés.
 * Retourne `null` si le serveur Instabox n'a pas pu être interrogé.
 */
export async function resolveLiveInstaboxChatModels(params?: {
  byId?: Map<string, StoredModel>;
  client?: OpenAI;
}): Promise<ChatModel[] | null> {
  const live = await fetchLiveInstaboxModels({ client: params?.client });
  if (!live) {
    return null;
  }

  const byId = params?.byId;
  if (!byId || byId.size === 0) {
    return [];
  }

  const models: ChatModel[] = [];

  for (const raw of live) {
    const stored = findStoredModelCaseInsensitive(byId, raw.id);
    if (!stored?.isActive || !isPublicChatModel(stored)) {
      continue;
    }
    models.push(buildInstaboxChatModel({ raw, stored }));
  }

  if (models.length > 0) {
    registerInstaboxModelIds(models.map((m) => m.id));
  }

  return models;
}
