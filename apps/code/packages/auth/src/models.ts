import { getMaiCodeApiV1Base } from "./api-base.js"
import {
  DEFAULT_MAI_MODELS_CACHE_TTL_MS,
  FAST_MAI_STALE_REFRESH_TIMEOUT_MS,
  buildMaiCacheKey,
  deleteMaiCacheEntry,
  isMaiModelsFetchDisabled,
  isMaiOffline,
  readMaiCacheEntry,
  writeMaiCacheEntry,
} from "./cache.js"
import { formatMaiHttpError } from "./errors.js"

/**
 * Catalogue de repli hors-ligne des modèles mAI souverains.
 * Les capacités et contextes réels sont synchronisés à la volée via GET /api/code/v1/models.
 */
export interface MaiModelEntry {
  readonly id: string
  readonly name: string
  readonly ownedBy: string
  readonly maxContext: number
  readonly maxOutput: number
  readonly reasoning: boolean
  readonly reasoningLevels?: readonly string[]
  readonly toolcall: boolean
  readonly vision: boolean
  readonly minTier?: string
}

export const DEFAULT_MAI_MODEL_ID = "mai-3-omni"

export const DEFAULT_MAI_MODELS: readonly MaiModelEntry[] = [
  {
    id: "mai-3-omni",
    name: "mAI-3-Omni",
    ownedBy: "mai",
    maxContext: 1_000_000,
    maxOutput: 128_000,
    reasoning: true,
    reasoningLevels: ["low", "medium", "high", "xhigh", "max"],
    toolcall: true,
    vision: true,
    minTier: "free",
  },
  {
    id: "mai-3-omni-oss",
    name: "mAI-3-Omni-OSS",
    ownedBy: "mai",
    maxContext: 262_144,
    maxOutput: 32_768,
    reasoning: true,
    reasoningLevels: ["low", "medium", "high"],
    toolcall: true,
    vision: true,
    minTier: "free",
  },
  {
    id: "mai-2",
    name: "mAI 2",
    ownedBy: "mai",
    maxContext: 1_000_000,
    maxOutput: 128_000,
    reasoning: true,
    reasoningLevels: ["low", "high", "max"],
    toolcall: true,
    vision: true,
    minTier: "free",
  },
  {
    id: "mai-2-mini",
    name: "mAI 2 Mini",
    ownedBy: "mai",
    maxContext: 256_000,
    maxOutput: 64_000,
    reasoning: true,
    toolcall: true,
    vision: true,
    minTier: "free",
  },
  {
    id: "mai-2.5-omni",
    name: "mAI 2.5 Omni",
    ownedBy: "mai",
    maxContext: 256_000,
    maxOutput: 64_000,
    reasoning: true,
    reasoningLevels: ["low", "medium", "high", "xhigh", "max"],
    toolcall: true,
    vision: true,
    minTier: "plus",
  },
]

export function normalizeMaiCatalogModels(rawData: unknown): MaiModelEntry[] {
  if (!Array.isArray(rawData)) return [...DEFAULT_MAI_MODELS]
  const seen = new Set<string>()
  const normalized: MaiModelEntry[] = []

  for (const item of rawData) {
    if (!item || typeof item !== "object") continue
    const rec = item as Record<string, unknown>
    const id = typeof rec.id === "string" ? rec.id.trim() : ""
    if (!id || seen.has(id)) continue
    seen.add(id)

    const maxContext =
      typeof rec.maxContext === "number" && Number.isFinite(rec.maxContext) && rec.maxContext > 0
        ? rec.maxContext
        : 200_000
    const maxOutput =
      typeof rec.maxOutput === "number" && Number.isFinite(rec.maxOutput) && rec.maxOutput > 0 ? rec.maxOutput : 32_000

    const supportedParams = Array.isArray(rec.supported_parameters)
      ? rec.supported_parameters.filter((p): p is string => typeof p === "string").map((p) => p.trim().toLowerCase())
      : []
    const rawReasoning = rec.reasoning
    const reasoningObj =
      rawReasoning && typeof rawReasoning === "object" && !Array.isArray(rawReasoning)
        ? (rawReasoning as Record<string, unknown>)
        : null
    const declaredEfforts = Array.isArray(reasoningObj?.supported_efforts)
      ? reasoningObj.supported_efforts.filter((e): e is string => typeof e === "string" && e.trim().length > 0)
      : undefined
    const hasReasoningParam =
      supportedParams.includes("reasoning") ||
      supportedParams.includes("reasoning_effort") ||
      supportedParams.includes("include_reasoning") ||
      supportedParams.includes("thinking")
    const reasoning =
      typeof rawReasoning === "boolean"
        ? rawReasoning
        : reasoningObj !== null
          ? true
          : supportedParams.length > 0
            ? hasReasoningParam
            : true
    const reasoningLevels =
      declaredEfforts && declaredEfforts.length > 0
        ? declaredEfforts
        : supportedParams.includes("reasoning_effort")
          ? ["low", "medium", "high"]
          : undefined

    normalized.push({
      id,
      name: typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : id,
      ownedBy: "mai",
      maxContext,
      maxOutput,
      reasoning,
      ...(reasoningLevels ? { reasoningLevels } : {}),
      toolcall: typeof rec.toolcall === "boolean" ? rec.toolcall : true,
      vision: typeof rec.vision === "boolean" ? rec.vision : true,
      minTier: typeof rec.minTier === "string" ? rec.minTier : undefined,
    })
  }

  return normalized.length > 0 ? normalized : [...DEFAULT_MAI_MODELS]
}

export type FetchLike = (input: string | Request | URL, init?: RequestInit) => Promise<Response>

export interface FetchMaiModelsResult {
  readonly ok: boolean
  readonly models: MaiModelEntry[]
  readonly fromFallback: boolean
  readonly fromCache?: boolean
  readonly error?: string
  readonly status?: number
  readonly requiresRelogin?: boolean
}

export interface FetchMaiModelsCacheOptions {
  readonly ttlMs?: number
  readonly filePath?: string
}

export async function fetchMaiModels(
  token: string,
  options?: {
    readonly apiV1Base?: string
    readonly fetchImpl?: FetchLike
    readonly timeoutMs?: number
    readonly env?: Record<string, string | undefined>
    readonly offline?: boolean
    readonly refresh?: boolean
    readonly cache?: boolean | FetchMaiModelsCacheOptions
  },
): Promise<FetchMaiModelsResult> {
  const cleaned = token.trim()
  if (!cleaned) {
    return {
      ok: false,
      models: [],
      fromFallback: false,
      status: 401,
      requiresRelogin: true,
      error: "Connexion mAI requise pour synchroniser le catalogue de modèles.",
    }
  }

  const env = options?.env ?? process.env
  const base = (options?.apiV1Base || getMaiCodeApiV1Base(env)).replace(/\/+$/, "")
  const cacheEnabled = Boolean(options?.cache)
  const cacheOpts = typeof options?.cache === "object" ? options.cache : undefined
  const ttlMs = cacheOpts?.ttlMs ?? DEFAULT_MAI_MODELS_CACHE_TTL_MS
  const cacheLocation = {
    cacheFilePath: cacheOpts?.filePath,
    env,
  }
  const cacheKey = cacheEnabled ? buildMaiCacheKey(base, cleaned) : ""
  const cachedRaw = cacheEnabled ? readMaiCacheEntry<MaiModelEntry[]>("models", cacheKey, ttlMs, cacheLocation) : null
  const cached =
    cachedRaw && Array.isArray(cachedRaw.value) && cachedRaw.value.length > 0
      ? {
          ...cachedRaw,
          models: normalizeMaiCatalogModels(cachedRaw.value),
        }
      : null

  const offlineOnly =
    Boolean(options?.offline) || isMaiOffline(env) || (!options?.refresh && isMaiModelsFetchDisabled(env))

  if (offlineOnly) {
    if (cached) {
      return {
        ok: true,
        models: cached.models,
        fromFallback: false,
        fromCache: true,
      }
    }
    return {
      ok: true,
      models: [...DEFAULT_MAI_MODELS],
      fromFallback: true,
      fromCache: false,
    }
  }

  if (cacheEnabled && !options?.refresh && cached?.fresh) {
    return {
      ok: true,
      models: cached.models,
      fromFallback: false,
      fromCache: true,
    }
  }

  const fetchFn = options?.fetchImpl ?? fetch
  const timeoutMs = options?.timeoutMs ?? (cached ? FAST_MAI_STALE_REFRESH_TIMEOUT_MS : 10_000)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetchFn(`${base}/models`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${cleaned}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    })

    let payload: unknown = null
    try {
      payload = await response.json()
    } catch {
      payload = null
    }

    if (!response.ok) {
      const info = formatMaiHttpError(response.status, payload, "Impossible de charger la liste des modèles mAI.")
      if (cacheEnabled && info.requiresRelogin) {
        deleteMaiCacheEntry("models", cacheKey, cacheLocation)
      }
      if (cached && !info.requiresRelogin && info.status !== 403) {
        return {
          ok: true,
          models: cached.models,
          fromFallback: false,
          fromCache: true,
          status: info.status,
          error: info.message,
        }
      }
      return {
        ok: false,
        models: info.requiresRelogin ? [] : [...DEFAULT_MAI_MODELS],
        fromFallback: !info.requiresRelogin,
        fromCache: false,
        status: info.status,
        requiresRelogin: info.requiresRelogin,
        error: info.message,
      }
    }

    const data =
      payload && typeof payload === "object" && !Array.isArray(payload)
        ? (payload as Record<string, unknown>).data
        : undefined
    const models = normalizeMaiCatalogModels(data)
    if (cacheEnabled) {
      writeMaiCacheEntry("models", cacheKey, models, cacheLocation)
    }
    return {
      ok: true,
      models,
      fromFallback: false,
      fromCache: false,
    }
  } catch {
    if (cached) {
      return {
        ok: true,
        models: cached.models,
        fromFallback: false,
        fromCache: true,
      }
    }
    return {
      ok: true,
      models: [...DEFAULT_MAI_MODELS],
      fromFallback: true,
      fromCache: false,
    }
  } finally {
    clearTimeout(timer)
  }
}
