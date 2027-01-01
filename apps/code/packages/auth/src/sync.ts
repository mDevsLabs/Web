import { getMaiCodeApiBase, getMaiCodeApiBaseCandidates } from "./api-base.js"
import {
  DEFAULT_MAI_SYNC_CACHE_TTL_MS,
  FAST_MAI_STALE_REFRESH_TIMEOUT_MS,
  buildMaiCacheKey,
  deleteMaiCacheEntry,
  isMaiOffline,
  readMaiCacheEntry,
  writeMaiCacheEntry,
} from "./cache.js"
import { mergeSkillsSnapshotWithLocal } from "./local-skills.js"
import type { FetchLike } from "./models.js"
import { readSessionTokenFromHandoff } from "./session-token.js"
import { MaiAuthClient } from "./store.js"
import {
  buildFallbackMcpTemplatesSnapshot,
  buildFallbackPluginsSnapshot,
  buildFallbackSkillsSnapshot,
} from "./sync/fallbacks.js"
import type {
  CodeSyncMode,
  FetchMaiSyncResult,
  MaiApiResult,
  MaiMcpTemplatesSnapshot,
  MaiPersonalSkillItem,
  MaiPluginsSnapshot,
  MaiSkillTemplateItem,
  MaiSkillsSnapshot,
  MaiSyncBundle,
  MaiSyncRequestOptions,
} from "./sync/types.js"

export {
  buildFallbackMcpTemplatesSnapshot,
  buildFallbackPluginsSnapshot,
  buildFallbackSkillsSnapshot,
} from "./sync/fallbacks.js"
export type {
  CodeSyncMode,
  FetchMaiSyncResult,
  MaiApiResult,
  MaiMcpServerSummary,
  MaiMcpTemplateCategory,
  MaiMcpTemplateCredential,
  MaiMcpTemplateItem,
  MaiMcpTemplatesSnapshot,
  MaiPersonalPluginItem,
  MaiPersonalSkillItem,
  MaiPluginCategory,
  MaiPluginCatalogItem,
  MaiPluginIntegrationMeta,
  MaiPluginTokenField,
  MaiPluginsSnapshot,
  MaiSkillCategory,
  MaiSkillTemplateItem,
  MaiSkillTemplateParameter,
  MaiSkillsSnapshot,
  MaiSyncBundle,
  MaiSyncRequestOptions,
  MaiSyncedMcpServer,
  MaiSyncedPlugin,
  MaiSyncedSkill,
} from "./sync/types.js"

const DEFAULT_SYNC_TIMEOUT_MS = 5_000

let pendingSyncRefresh = false

/**
 * Signale au prochain démarrage de `MaiSyncPlugin` (notamment après `location.reload`)
 * qu'il doit rafraîchir le bundle distant au lieu de lire un cache récent,
 * tout en conservant le repli hors-ligne si l'appel échoue.
 */
export function requestMaiSyncRefresh(): void {
  pendingSyncRefresh = true
}

export function consumeMaiSyncRefreshRequest(): boolean {
  const requested = pendingSyncRefresh
  pendingSyncRefresh = false
  return requested
}

async function requestMaiCodeJsonSingle<T>(
  base: string,
  trimmedToken: string,
  path: string,
  init: RequestInit = {},
  options?: MaiSyncRequestOptions,
): Promise<MaiApiResult<T>> {
  const fetcher = options?.fetchImpl ?? globalThis.fetch
  const timeoutMs = options?.timeoutMs ?? 12_000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  options?.signal?.addEventListener("abort", onAbort, { once: true })

  try {
    const headers = new Headers(init.headers)
    headers.set("Accept", "application/json")
    headers.set("Authorization", `Bearer ${trimmedToken}`)
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json")
    }

    const response = await fetcher(`${base}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    })

    const raw = await response.text().catch(() => "")
    let parsed: Record<string, unknown> = {}
    if (raw) {
      try {
        const json = JSON.parse(raw) as unknown
        if (json && typeof json === "object" && !Array.isArray(json)) {
          parsed = json as Record<string, unknown>
        }
      } catch {
        parsed = {}
      }
    }

    if (response.status === 401 || response.status === 403) {
      const msg =
        (typeof parsed.error === "string" && parsed.error) ||
        (typeof parsed.message === "string" && parsed.message) ||
        `HTTP ${response.status}`
      return {
        ok: false,
        status: response.status,
        requiresRelogin: response.status === 401,
        error: msg,
      }
    }

    if (!response.ok) {
      const msg =
        (typeof parsed.error === "string" && parsed.error) ||
        (typeof parsed.message === "string" && parsed.message) ||
        `HTTP ${response.status}`
      return {
        ok: false,
        status: response.status,
        error: msg,
      }
    }

    return {
      ok: true,
      status: response.status,
      data: parsed as unknown as T,
    }
  } catch (error) {
    return {
      ok: false,
      status: 503,
      error: error instanceof Error ? error.message : String(error),
    }
  } finally {
    clearTimeout(timer)
    options?.signal?.removeEventListener("abort", onAbort)
  }
}

/**
 * Exécute une requête JSON authentifiée vers les endpoints `/api/code/*` d'mAI Web.
 * En mode développement local, tente automatiquement le repli entre la base par défaut
 * et le serveur Next.js local si le premier répond en 5xx, 404 ou erreur réseau.
 */
async function requestMaiCodeJson<T>(
  token: string,
  path: string,
  init: RequestInit = {},
  options?: MaiSyncRequestOptions,
): Promise<MaiApiResult<T>> {
  const trimmedToken = token.trim()
  if (!trimmedToken) {
    return {
      ok: false,
      status: 401,
      requiresRelogin: true,
      error: "Aucun jeton mAI actif.",
    }
  }
  const env = options?.env ?? process.env
  if (isMaiOffline(env)) {
    return {
      ok: false,
      status: 503,
      error: "Mode hors ligne activé (MAI_CODE_OFFLINE).",
    }
  }

  const candidates = getMaiCodeApiBaseCandidates(env, options?.apiBase)
  let lastResult: MaiApiResult<T> | undefined
  for (let i = 0; i < candidates.length; i += 1) {
    const base = candidates[i]
    if (!base) continue
    const result = await requestMaiCodeJsonSingle<T>(base, trimmedToken, path, init, {
      ...options,
      timeoutMs: options?.timeoutMs ?? (i > 0 ? 3_000 : 12_000),
    })
    if (result.ok) return result
    lastResult = result
    const method = (init.method ?? "GET").toUpperCase()
    const isIdempotent = method === "GET" || method === "HEAD"
    // BUG-73 : ne jamais rejouer une mutation non idempotente (POST/PUT/PATCH/DELETE)
    // sur un 5xx (risque de double création/débit).
    const canFallback = result.status === 404 || (isIdempotent && result.status >= 500)
    if (!canFallback) return result
  }

  return (
    lastResult ?? {
      ok: false,
      status: 503,
      error: "Serveur mAI injoignable.",
    }
  )
}

function normalizeSyncMode(mode: CodeSyncMode | undefined): CodeSyncMode | undefined {
  if (mode === "plan") return "plan"
  if (mode === "agent") return "agent"
  return undefined
}

function syncCacheKind(mode: CodeSyncMode | undefined): "sync" | "sync-plan" {
  return mode === "plan" ? "sync-plan" : "sync"
}

export function readCachedSyncBundle(token?: string, options?: MaiSyncRequestOptions): MaiSyncBundle | null {
  if (!token?.trim()) return null
  const base = (options?.apiBase ?? getMaiCodeApiBase()).replace(/\/+$/, "")
  const mode = normalizeSyncMode(options?.mode)
  const kind = syncCacheKind(mode)
  const cacheKey = buildMaiCacheKey(base, token.trim(), mode)
  // SEC-51 : âge maximal dur honoré (pas de multiplication * 12 ressuscitant des plugins/MCP révoqués).
  const entry = readMaiCacheEntry<MaiSyncBundle>(kind, cacheKey, DEFAULT_MAI_SYNC_CACHE_TTL_MS)
  return entry ? sanitizeSyncBundle(entry.value) : null
}

export function invalidateMaiSyncCache(token: string, options?: MaiSyncRequestOptions): void {
  const trimmedToken = token.trim()
  if (!trimmedToken) return
  const base = (options?.apiBase ?? getMaiCodeApiBase()).replace(/\/+$/, "")
  const cacheOptions = { env: options?.env ?? process.env }
  deleteMaiCacheEntry("sync", buildMaiCacheKey(base, trimmedToken), cacheOptions)
  deleteMaiCacheEntry("sync", buildMaiCacheKey(base, trimmedToken, "agent"), cacheOptions)
  deleteMaiCacheEntry("sync-plan", buildMaiCacheKey(base, trimmedToken, "plan"), cacheOptions)
}

export async function fetchMaiPlugins(
  token: string,
  options?: MaiSyncRequestOptions,
): Promise<MaiApiResult<MaiPluginsSnapshot>> {
  const res = await requestMaiCodeJson<MaiPluginsSnapshot>(token, "/plugins", { method: "GET" }, options)
  if (!res.ok && !res.requiresRelogin && res.status !== 403) {
    const syncBundle = readCachedSyncBundle(token, options)
    return {
      ok: true,
      status: 200,
      data: buildFallbackPluginsSnapshot({
        fallback: true,
        fallbackReason: res.error,
        syncBundle,
      }),
    }
  }
  return res
}

export async function installMaiPlugin(
  token: string,
  pluginId: string,
  options?: MaiSyncRequestOptions,
): Promise<MaiApiResult<MaiPluginsSnapshot & { readonly plugin?: unknown }>> {
  const res = await requestMaiCodeJson<MaiPluginsSnapshot & { readonly plugin?: unknown }>(
    token,
    "/plugins",
    {
      method: "POST",
      body: JSON.stringify({ pluginId }),
    },
    options,
  )
  if (res.ok) invalidateMaiSyncCache(token, options)
  return res
}

export async function updateMaiPlugin(
  token: string,
  id: string,
  payload: {
    readonly kind?: "builtin" | "user"
    readonly isEnabled?: boolean
    readonly token?: string
    readonly fields?: Record<string, string>
    readonly disconnectToken?: boolean
  },
  options?: MaiSyncRequestOptions,
): Promise<MaiApiResult<MaiPluginsSnapshot & { readonly accountLabel?: string | null; readonly plugin?: unknown }>> {
  const res = await requestMaiCodeJson<
    MaiPluginsSnapshot & { readonly accountLabel?: string | null; readonly plugin?: unknown }
  >(
    token,
    `/plugins/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
    options,
  )
  if (res.ok) invalidateMaiSyncCache(token, options)
  return res
}

export async function uninstallMaiPlugin(
  token: string,
  id: string,
  kind: "builtin" | "user" = "builtin",
  options?: MaiSyncRequestOptions,
): Promise<MaiApiResult<MaiPluginsSnapshot>> {
  const qs = kind === "user" ? "?kind=user" : ""
  const res = await requestMaiCodeJson<MaiPluginsSnapshot>(
    token,
    `/plugins/${encodeURIComponent(id)}${qs}`,
    { method: "DELETE" },
    options,
  )
  if (res.ok) invalidateMaiSyncCache(token, options)
  return res
}

export async function fetchMaiMcpTemplates(
  token: string,
  options?: MaiSyncRequestOptions,
): Promise<MaiApiResult<MaiMcpTemplatesSnapshot>> {
  const res = await requestMaiCodeJson<MaiMcpTemplatesSnapshot>(token, "/mcp-templates", { method: "GET" }, options)
  if (!res.ok && !res.requiresRelogin && res.status !== 403) {
    const syncBundle = readCachedSyncBundle(token, options)
    const session = new MaiAuthClient().readSession()
    return {
      ok: true,
      status: 200,
      data: buildFallbackMcpTemplatesSnapshot({
        fallback: true,
        fallbackReason: res.error,
        syncBundle,
        tier: session?.tier,
      }),
    }
  }
  return res
}

export async function installMaiMcpTemplate(
  token: string,
  payload: {
    readonly templateId: string
    readonly credentials?: Record<string, string>
  },
  options?: MaiSyncRequestOptions,
): Promise<
  MaiApiResult<
    MaiMcpTemplatesSnapshot & {
      readonly alreadyInstalled?: boolean
      readonly installedServerId?: string
      readonly message?: string
      readonly requiresConfiguration?: boolean
    }
  >
> {
  const res = await requestMaiCodeJson<
    MaiMcpTemplatesSnapshot & {
      readonly alreadyInstalled?: boolean
      readonly installedServerId?: string
      readonly message?: string
      readonly requiresConfiguration?: boolean
    }
  >(
    token,
    "/mcp-templates",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    options,
  )
  if (res.ok) invalidateMaiSyncCache(token, options)
  return res
}

export async function updateMaiMcpTemplate(
  token: string,
  id: string,
  payload: {
    readonly isEnabled?: boolean
    readonly credentials?: Record<string, string>
  },
  options?: MaiSyncRequestOptions,
): Promise<MaiApiResult<MaiMcpTemplatesSnapshot & { readonly server?: unknown }>> {
  const res = await requestMaiCodeJson<MaiMcpTemplatesSnapshot & { readonly server?: unknown }>(
    token,
    `/mcp-templates/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
    options,
  )
  if (res.ok) invalidateMaiSyncCache(token, options)
  return res
}

export async function uninstallMaiMcpTemplate(
  token: string,
  id: string,
  options?: MaiSyncRequestOptions,
): Promise<MaiApiResult<MaiMcpTemplatesSnapshot>> {
  const res = await requestMaiCodeJson<MaiMcpTemplatesSnapshot>(
    token,
    `/mcp-templates/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    options,
  )
  if (res.ok) invalidateMaiSyncCache(token, options)
  return res
}

export async function fetchMaiSkills(
  token: string,
  options?: MaiSyncRequestOptions,
): Promise<MaiApiResult<MaiSkillsSnapshot>> {
  const res = await requestMaiCodeJson<MaiSkillsSnapshot>(token, "/skill-templates", { method: "GET" }, options)
  if (!res.ok && !res.requiresRelogin && res.status !== 403) {
    const syncBundle = readCachedSyncBundle(token, options)
    const session = new MaiAuthClient().readSession()
    return {
      ok: true,
      status: 200,
      data: buildFallbackSkillsSnapshot({
        fallback: true,
        fallbackReason: res.error,
        syncBundle,
        tier: session?.tier,
      }),
    }
  }
  if (res.ok) {
    return {
      ...res,
      data: mergeSkillsSnapshotWithLocal(res.data, { env: options?.env }),
    }
  }
  return res
}

export async function installMaiSkillTemplate(
  token: string,
  templateId: string,
  options?: MaiSyncRequestOptions,
): Promise<
  MaiApiResult<
    MaiSkillsSnapshot & {
      readonly alreadyInstalled?: boolean
      readonly installedSkillId?: string
      readonly message?: string
      readonly template?: MaiSkillTemplateItem | null
    }
  >
> {
  const res = await requestMaiCodeJson<
    MaiSkillsSnapshot & {
      readonly alreadyInstalled?: boolean
      readonly installedSkillId?: string
      readonly message?: string
      readonly template?: MaiSkillTemplateItem | null
    }
  >(
    token,
    "/skill-templates",
    {
      method: "POST",
      body: JSON.stringify({ templateId }),
    },
    options,
  )
  if (res.ok) invalidateMaiSyncCache(token, options)
  return res
}

export async function updateMaiSkillTemplate(
  token: string,
  id: string,
  payload: { readonly isEnabled: boolean },
  options?: MaiSyncRequestOptions,
): Promise<MaiApiResult<MaiSkillsSnapshot & { readonly template?: MaiSkillTemplateItem | null }>> {
  const res = await requestMaiCodeJson<MaiSkillsSnapshot & { readonly template?: MaiSkillTemplateItem | null }>(
    token,
    `/skill-templates/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
    options,
  )
  if (res.ok) invalidateMaiSyncCache(token, options)
  return res
}

export async function uninstallMaiSkillTemplate(
  token: string,
  id: string,
  options?: MaiSyncRequestOptions,
): Promise<MaiApiResult<MaiSkillsSnapshot>> {
  const res = await requestMaiCodeJson<MaiSkillsSnapshot>(
    token,
    `/skill-templates/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    options,
  )
  if (res.ok) invalidateMaiSyncCache(token, options)
  return res
}

export async function updateMaiPersonalSkill(
  token: string,
  id: string,
  payload: { readonly isEnabled: boolean },
  options?: MaiSyncRequestOptions,
): Promise<MaiApiResult<MaiSkillsSnapshot & { readonly skill?: MaiPersonalSkillItem | null }>> {
  const res = await requestMaiCodeJson<MaiSkillsSnapshot & { readonly skill?: MaiPersonalSkillItem | null }>(
    token,
    `/skills/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
    options,
  )
  if (res.ok) invalidateMaiSyncCache(token, options)
  return res
}

export async function deleteMaiPersonalSkill(
  token: string,
  id: string,
  options?: MaiSyncRequestOptions,
): Promise<MaiApiResult<MaiSkillsSnapshot>> {
  const res = await requestMaiCodeJson<MaiSkillsSnapshot>(
    token,
    `/skills/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    options,
  )
  if (res.ok) invalidateMaiSyncCache(token, options)
  return res
}

/**
 * Résout le jeton Bearer mAI actif (handoff Desktop prioritaire, sinon session stockée).
 * Centralisé ici afin que le fournisseur de modèles et la synchronisation des extensions
 * lisent exactement la même session.
 */
export function resolveActiveMaiToken(): string {
  const handoff = readSessionTokenFromHandoff()
  if (handoff.valid && handoff.token) return handoff.token
  const stored = new MaiAuthClient().readSession()
  return stored?.token ?? ""
}

/**
 * Résout un chemin relatif `/api/code/...` retourné par `/api/code/sync`
 * vers l'URL complète correspondant à `apiBase` (SEC-14 : refuse toute URL
 * absolue d'origine différente et toute traversée `..`).
 */
export function resolveMaiSyncEndpoint(pathOrUrl: string, apiBase: string = getMaiCodeApiBase()): string {
  const trimmed = pathOrUrl.trim()
  if (!trimmed) throw new Error("Chemin d’endpoint sync vide.")
  const base = apiBase.replace(/\/+$/, "")
  const baseUrl = new URL(base)
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    const parsed = new URL(trimmed)
    if (parsed.origin !== baseUrl.origin) {
      throw new Error(`Origine sync refusée (${parsed.origin}) : doit correspondre à ${baseUrl.origin}.`)
    }
    if (parsed.pathname.split("/").some((segment) => segment === ".." || segment.toLowerCase() === "%2e%2e")) {
      throw new Error("Traversée de chemin refusée dans l’endpoint sync.")
    }
    return parsed.href
  }
  if (trimmed.includes("://") || trimmed.startsWith("//")) {
    throw new Error("URL absolue non autorisée dans l’endpoint sync.")
  }
  const relative = trimmed.startsWith("/api/code/")
    ? trimmed.slice("/api/code".length)
    : trimmed.startsWith("/")
      ? trimmed
      : `/${trimmed}`
  if (relative.split(/[/?#]/).some((segment) => segment === ".." || segment.toLowerCase() === "%2e%2e")) {
    throw new Error("Traversée de chemin refusée dans l’endpoint sync.")
  }
  const resolved = new URL(`${base}${relative}`)
  if (resolved.origin !== baseUrl.origin) {
    throw new Error(`Origine sync résolue invalide (${resolved.origin}).`)
  }
  return resolved.href
}

function sanitizeSyncBundle(value: unknown): MaiSyncBundle | null {
  if (!value || typeof value !== "object") return null
  const candidate = value as Partial<MaiSyncBundle>
  if (!candidate.endpoints || typeof candidate.endpoints !== "object") return null
  const plugins = Array.isArray(candidate.plugins)
    ? candidate.plugins.filter(
        (item): item is MaiSyncBundle["plugins"][number] =>
          Boolean(item) && typeof item === "object" && typeof item.id === "string" && item.id.length > 0,
      )
    : []
  const mcpServers = Array.isArray(candidate.mcpServers)
    ? candidate.mcpServers.filter(
        (item): item is MaiSyncBundle["mcpServers"][number] =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof item.id === "string" &&
          typeof item.slug === "string" &&
          typeof item.endpointPath === "string",
      )
    : []
  const skills = Array.isArray(candidate.skills)
    ? candidate.skills.filter(
        (item): item is MaiSyncBundle["skills"][number] =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof item.id === "string" &&
          typeof item.slug === "string" &&
          typeof item.markdown === "string",
      )
    : []
  return {
    ...(candidate as MaiSyncBundle),
    plugins,
    mcpServers,
    skills,
  }
}

function isSyncBundle(value: unknown): value is MaiSyncBundle {
  return sanitizeSyncBundle(value) !== null
}

/**
 * Récupère les plugins, serveurs MCP et skills synchronisés depuis `GET /api/code/sync`.
 */
export async function fetchMaiSync(
  token: string,
  options?: {
    readonly apiBase?: string
    readonly fetchImpl?: FetchLike
    readonly mode?: CodeSyncMode
    readonly signal?: AbortSignal
    readonly timeoutMs?: number
    readonly env?: Record<string, string | undefined>
    readonly offline?: boolean
    readonly refresh?: boolean
    readonly cache?:
      | boolean
      | {
          readonly ttlMs?: number
          readonly filePath?: string
        }
  },
): Promise<FetchMaiSyncResult> {
  const trimmedToken = token.trim()
  if (!trimmedToken) {
    return { ok: false, requiresRelogin: true, error: "Aucun jeton mAI actif." }
  }

  const env = options?.env ?? process.env
  const base = (options?.apiBase ?? getMaiCodeApiBase(env)).replace(/\/+$/, "")
  const mode = normalizeSyncMode(options?.mode)
  const cacheKind = syncCacheKind(mode)
  const cacheEnabled = Boolean(options?.cache)
  const cacheOpts = typeof options?.cache === "object" ? options.cache : undefined
  const ttlMs = cacheOpts?.ttlMs ?? DEFAULT_MAI_SYNC_CACHE_TTL_MS
  const cacheLocation = {
    cacheFilePath: cacheOpts?.filePath,
    env,
  }
  const cacheKey = cacheEnabled ? buildMaiCacheKey(base, trimmedToken, mode) : ""
  const cachedRaw = cacheEnabled ? readMaiCacheEntry<MaiSyncBundle>(cacheKind, cacheKey, ttlMs, cacheLocation) : null
  const cached = cachedRaw && isSyncBundle(cachedRaw.value) ? cachedRaw : null

  const offlineOnly = Boolean(options?.offline) || isMaiOffline(env)
  if (offlineOnly) {
    if (cached) {
      return { ok: true, bundle: cached.value }
    }
    return { ok: false, error: "Mode hors ligne activé (MAI_CODE_OFFLINE)." }
  }

  if (cacheEnabled && !options?.refresh && cached?.fresh) {
    return { ok: true, bundle: cached.value }
  }

  const fetcher = options?.fetchImpl ?? globalThis.fetch
  const timeoutMs = options?.timeoutMs ?? (cached ? FAST_MAI_STALE_REFRESH_TIMEOUT_MS : DEFAULT_SYNC_TIMEOUT_MS)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  options?.signal?.addEventListener("abort", onAbort, { once: true })

  const endpoint = mode ? `${base}/sync?mode=${mode}` : `${base}/sync`

  try {
    const response = await fetcher(endpoint, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${trimmedToken}`,
      },
      signal: controller.signal,
    })

    if (response.status === 401 || response.status === 403) {
      // BUG-73 : seul 401 exige une reconnexion ; 403 peut correspondre à une
      // limite de forfait ou un accès refusé temporaire.
      const requiresRelogin = response.status === 401
      if (cacheEnabled && requiresRelogin) {
        deleteMaiCacheEntry(cacheKind, cacheKey, cacheLocation)
      }
      return { ok: false, requiresRelogin, error: `HTTP ${response.status}` }
    }
    if (!response.ok) {
      if (cached) {
        return { ok: true, bundle: cached.value }
      }
      return { ok: false, error: `HTTP ${response.status}` }
    }

    const payload = (await response.json()) as unknown
    if (!isSyncBundle(payload)) {
      if (cached) {
        return { ok: true, bundle: cached.value }
      }
      return { ok: false, error: "Réponse de synchronisation invalide." }
    }

    if (cacheEnabled) {
      writeMaiCacheEntry(cacheKind, cacheKey, payload, cacheLocation)
    }
    return { ok: true, bundle: payload }
  } catch (error) {
    if (cached) {
      return { ok: true, bundle: cached.value }
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }
  } finally {
    clearTimeout(timer)
    options?.signal?.removeEventListener("abort", onAbort)
  }
}
