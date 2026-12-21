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
import {
  MAI_CODE_BUILTIN_PLUGINS,
  MAI_CODE_MCP_CATEGORIES,
  MAI_CODE_MCP_TEMPLATES,
  MAI_CODE_PLUGIN_CATEGORIES,
  MAI_CODE_SKILL_CATEGORIES,
  MAI_CODE_SKILL_TEMPLATES,
} from "./catalog.generated.js"
import type { FetchLike } from "./models.js"
import { mergeSkillsSnapshotWithLocal } from "./local-skills.js"
import { readSessionTokenFromHandoff } from "./session-token.js"
import { MaiAuthClient } from "./store.js"

const DEFAULT_SYNC_TIMEOUT_MS = 5_000

export interface MaiSyncedPlugin {
  readonly category: string
  readonly description: string
  readonly endpointPath?: string
  readonly hasToken?: boolean
  readonly id: string
  readonly kind: "builtin" | "oauth"
  readonly mcpTarget: string
  readonly name: string
  readonly slug?: string
  readonly toolIds: readonly string[]
  readonly version?: string
}

export interface MaiSyncedMcpServer {
  readonly authType: string
  readonly cachedToolCount: number
  readonly endpointPath: string
  readonly gatewayTarget: string
  readonly id: string
  readonly name: string
  readonly slug: string
  readonly transport: string
  readonly uptimeStatus: string | null
}

export interface MaiSyncedSkill {
  readonly description: string
  readonly id: string
  readonly markdown: string
  readonly name: string
  readonly slug: string
  readonly tools: readonly string[]
  readonly updatedAt: string
}

export interface MaiSyncBundle {
  readonly endpoints: {
    readonly pluginsMcpPath: string | null
  }
  readonly mcpServers: readonly MaiSyncedMcpServer[]
  readonly plugins: readonly MaiSyncedPlugin[]
  readonly skills: readonly MaiSyncedSkill[]
  readonly syncedAt: string
}

export type CodeSyncMode = "agent" | "plan"

export interface MaiSyncRequestOptions {
  readonly apiBase?: string
  readonly env?: Record<string, string | undefined>
  readonly fetchImpl?: FetchLike
  readonly mode?: CodeSyncMode
  readonly signal?: AbortSignal
  readonly timeoutMs?: number
}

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

export interface MaiPluginCategory {
  readonly id: string
  readonly name: string
  readonly label?: string
  readonly description?: string
}

export interface MaiPluginTokenField {
  readonly key: string
  readonly label: string
  readonly placeholder?: string
  readonly secret?: boolean
}

export interface MaiPluginIntegrationMeta {
  readonly accountCount?: number
  readonly accountLabel: string | null
  readonly authMode?: "token" | "oauth" | "github_app"
  readonly connected: boolean
  readonly fields: readonly MaiPluginTokenField[]
  readonly helpUrl: string
  readonly label: string
  readonly placeholder: string
  readonly providerId: string
  readonly webOnlyAuth?: boolean
  readonly webUrl?: string
}

export interface MaiPluginCatalogItem {
  readonly author: string
  readonly category: string
  readonly categoryLabel: string
  readonly description: string
  readonly enabled: boolean
  readonly id: string
  readonly installed: boolean
  readonly installedVersion: string | null
  readonly integration: MaiPluginIntegrationMeta | null
  readonly minTier?: string
  readonly name: string
  readonly permissions: {
    readonly allowedHosts?: readonly string[]
    readonly allowedTools?: readonly string[]
    readonly allowWrite?: boolean
    readonly requiresAuth?: boolean
  }
  readonly tags: readonly string[]
  readonly tools: ReadonlyArray<{
    readonly description: string
    readonly name: string
  }>
  readonly version: string
}

export interface MaiPersonalPluginItem {
  readonly baseUrl?: string
  readonly category?: string
  readonly description: string
  readonly hasSecret?: boolean
  readonly id: string
  readonly isEnabled: boolean
  readonly kind?: string
  readonly name: string
  readonly slug?: string
  readonly toolCount?: number
  readonly updatedAt?: string
  readonly webOnlyAuth?: boolean
}

export interface MaiPluginsSnapshot {
  readonly categories: readonly MaiPluginCategory[]
  readonly catalog: readonly MaiPluginCatalogItem[]
  readonly personal: readonly MaiPersonalPluginItem[]
  readonly vaultConfigured: boolean
  readonly fallback?: boolean
  readonly fallbackReason?: string
}

export interface MaiMcpTemplateCategory {
  readonly id: string
  readonly label: string
}

export interface MaiMcpTemplateCredential {
  readonly envVar?: string
  readonly helpText?: string
  readonly key: string
  readonly label: string
  readonly placeholder?: string
  readonly required: boolean
  readonly secret: boolean
}

export interface MaiMcpTemplateItem {
  readonly activation: string
  readonly author: string
  readonly authType: "none" | "api_key" | "bearer" | "oauth2" | "custom_headers"
  readonly category: string
  readonly categoryLabel: string
  readonly credentials: readonly MaiMcpTemplateCredential[]
  readonly description: string
  readonly docsUrl: string
  readonly enabled: boolean
  readonly id: string
  readonly installed: boolean
  readonly installedServerId: string | null
  readonly minTier: "free" | "plus" | "pro" | "max"
  readonly missingRequiredCredentials: boolean
  readonly name: string
  readonly oauthSupported: boolean
  readonly readOnly: boolean
  readonly requireApproval: "always_allow" | "ask_permission" | "write_only"
  readonly setupInstructions: readonly string[]
  readonly tags: readonly string[]
  readonly tierAllowed: boolean
  readonly transport: "streamable_http" | "sse" | "stdio"
  readonly verifiedAt: string
}

export interface MaiMcpServerSummary {
  readonly authType: string
  readonly cachedToolCount: number
  readonly description: string | null
  readonly id: string
  readonly isEnabled: boolean
  readonly missingRequiredCredentials: boolean
  readonly name: string
  readonly templateId: string | null
  readonly transport: string
  readonly uptimeStatus: string | null
}

export interface MaiMcpTemplatesSnapshot {
  readonly categories: readonly MaiMcpTemplateCategory[]
  readonly servers: readonly MaiMcpServerSummary[]
  readonly templates: readonly MaiMcpTemplateItem[]
  readonly vaultConfigured: boolean
  readonly fallback?: boolean
  readonly fallbackReason?: string
}

export interface MaiSkillCategory {
  readonly id: string
  readonly label: string
  readonly name: string
}

export interface MaiSkillTemplateParameter {
  readonly name: string
  readonly description?: string
  readonly type?: string
  readonly required?: boolean
  readonly defaultValue?: string
  readonly enumValues?: readonly string[]
}

export interface MaiSkillTemplateItem {
  readonly author: string
  readonly category: string
  readonly categoryLabel: string
  readonly color: string
  readonly description: string
  readonly enabled: boolean
  readonly icon: { readonly type: "lucide"; readonly name: string }
  readonly id: string
  readonly installed: boolean
  readonly installedSkillId: string | null
  readonly instructions: string
  readonly mcpServerNames: readonly string[]
  readonly minTier: "free" | "plus" | "pro" | "max"
  readonly name: string
  readonly parameters: readonly MaiSkillTemplateParameter[]
  readonly pluginIds: readonly string[]
  readonly strictMcp: boolean
  readonly tags: readonly string[]
  readonly tierAllowed: boolean
  readonly tools: readonly string[]
}

export interface MaiPersonalSkillItem {
  readonly color: string
  readonly description: string
  readonly enabled: boolean
  readonly id: string
  readonly instructions: string
  readonly mcpServerIds: readonly string[]
  readonly name: string
  readonly pinned: boolean
  readonly tags: readonly string[]
  readonly templateId: string | null
  readonly tools: readonly string[]
  readonly updatedAt: string
}

export interface MaiSkillsSnapshot {
  readonly categories: readonly MaiSkillCategory[]
  readonly personal: readonly MaiPersonalSkillItem[]
  readonly templates: readonly MaiSkillTemplateItem[]
  readonly fallback?: boolean
  readonly fallbackReason?: string
}

export type MaiApiResult<T> =
  | { readonly ok: true; readonly status: number; readonly data: T }
  | { readonly ok: false; readonly status: number; readonly requiresRelogin?: boolean; readonly error: string }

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
    const canFallback = result.status >= 500 || result.status === 404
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

const TIER_ORDER: Record<string, number> = {
  free: 0,
  gratuit: 0,
  plus: 1,
  pro: 2,
  max: 3,
}

function tierRank(tier: string | null | undefined): number {
  const key = (tier ?? "free").trim().toLowerCase()
  return TIER_ORDER[key] ?? 0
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
  const entry = readMaiCacheEntry<MaiSyncBundle>(kind, cacheKey, DEFAULT_MAI_SYNC_CACHE_TTL_MS * 12)
  return entry && isSyncBundle(entry.value) ? entry.value : null
}

/**
 * Construit un snapshot complet de plugins directement depuis le catalogue
 * embarqué (`lib/plugins`) lorsque l'API distante est absente ou déconnectée.
 */
export function buildFallbackPluginsSnapshot(params?: {
  readonly fallback?: boolean
  readonly fallbackReason?: string
  readonly syncBundle?: MaiSyncBundle | null
}): MaiPluginsSnapshot {
  const syncedById = new Map((params?.syncBundle?.plugins ?? []).map((item) => [item.id, item]))
  const catalog: MaiPluginCatalogItem[] = MAI_CODE_BUILTIN_PLUGINS.map((entry) => {
    const synced = syncedById.get(entry.id)
    const installed = Boolean(synced)
    return {
      author: entry.author,
      category: entry.category,
      categoryLabel: entry.categoryLabel,
      description: entry.description,
      enabled: installed,
      id: entry.id,
      installed,
      installedVersion: synced?.version ?? (installed ? entry.version : null),
      integration: entry.integration
        ? {
            accountLabel: null,
            connected: Boolean(synced?.hasToken),
            fields: entry.integration.fields,
            helpUrl: entry.integration.helpUrl,
            label: entry.integration.label,
            placeholder: entry.integration.placeholder,
            providerId: entry.integration.providerId,
          }
        : null,
      ...(entry.minTier ? { minTier: entry.minTier } : {}),
      name: entry.name,
      permissions: entry.permissions,
      tags: entry.tags,
      tools: entry.tools.map((tool) => ({
        description: tool.description,
        name: tool.name,
      })),
      version: entry.version,
    }
  })

  return {
    categories: MAI_CODE_PLUGIN_CATEGORIES,
    catalog,
    personal: [],
    vaultConfigured: false,
    ...(params?.fallback ? { fallback: true } : {}),
    ...(params?.fallbackReason ? { fallbackReason: params.fallbackReason } : {}),
  }
}

/**
 * Construit un snapshot complet des modèles MCP directement depuis le catalogue
 * embarqué (`lib/mcp-templates`) lorsque l'API distante est absente ou déconnectée.
 */
export function buildFallbackMcpTemplatesSnapshot(params?: {
  readonly fallback?: boolean
  readonly fallbackReason?: string
  readonly syncBundle?: MaiSyncBundle | null
  readonly tier?: string | null
}): MaiMcpTemplatesSnapshot {
  const userRank = tierRank(params?.tier)
  const syncedServers = params?.syncBundle?.mcpServers ?? []
  const byName = new Map(syncedServers.map((srv) => [srv.name.toLowerCase(), srv]))

  const templates: MaiMcpTemplateItem[] = MAI_CODE_MCP_TEMPLATES.map((tpl) => {
    const matched = byName.get(tpl.name.toLowerCase()) ?? byName.get(tpl.id.toLowerCase())
    return {
      activation: tpl.activation,
      author: tpl.author,
      authType: tpl.authType,
      category: tpl.category,
      categoryLabel: tpl.categoryLabel,
      credentials: tpl.credentials,
      description: tpl.description,
      docsUrl: tpl.docsUrl,
      enabled: Boolean(matched),
      id: tpl.id,
      installed: Boolean(matched),
      installedServerId: matched?.id ?? null,
      minTier: tpl.minTier,
      missingRequiredCredentials: !matched && (tpl.credentials.some((c) => c.required) || tpl.authType === "oauth2"),
      name: tpl.name,
      oauthSupported: tpl.oauthSupported,
      readOnly: tpl.readOnly,
      requireApproval: tpl.requireApproval,
      setupInstructions: tpl.setupInstructions,
      tags: tpl.tags,
      tierAllowed: userRank >= tierRank(tpl.minTier),
      transport: tpl.transport === "http" ? "streamable_http" : tpl.transport,
      verifiedAt: tpl.verifiedAt,
    }
  })

  const servers: MaiMcpServerSummary[] = syncedServers.map((srv) => ({
    authType: srv.authType,
    cachedToolCount: srv.cachedToolCount,
    description: null,
    id: srv.id,
    isEnabled: true,
    missingRequiredCredentials: false,
    name: srv.name,
    templateId: null,
    transport: srv.transport,
    uptimeStatus: srv.uptimeStatus,
  }))

  return {
    categories: MAI_CODE_MCP_CATEGORIES,
    servers,
    templates,
    vaultConfigured: false,
    ...(params?.fallback ? { fallback: true } : {}),
    ...(params?.fallbackReason ? { fallbackReason: params.fallbackReason } : {}),
  }
}

/**
 * Construit un snapshot complet des modèles de Skills (`lib/skill-templates`)
 * depuis le catalogue embarqué lorsque l'API distante est absente ou déconnectée.
 */
export function buildFallbackSkillsSnapshot(params?: {
  readonly fallback?: boolean
  readonly fallbackReason?: string
  readonly syncBundle?: MaiSyncBundle | null
  readonly tier?: string | null
}): MaiSkillsSnapshot {
  const userRank = tierRank(params?.tier)
  const syncedSkills = params?.syncBundle?.skills ?? []
  const byName = new Map(syncedSkills.map((item) => [item.name.toLowerCase(), item]))

  const templates: MaiSkillTemplateItem[] = MAI_CODE_SKILL_TEMPLATES.map((tpl) => {
    const matched = byName.get(tpl.name.toLowerCase())
    return {
      author: tpl.author,
      category: tpl.category,
      categoryLabel: tpl.categoryLabel,
      color: tpl.color,
      description: tpl.description,
      enabled: Boolean(matched),
      icon: tpl.icon,
      id: tpl.id,
      installed: Boolean(matched),
      installedSkillId: matched?.id ?? null,
      instructions: tpl.instructions,
      mcpServerNames: tpl.mcpServerNames,
      minTier: tpl.minTier,
      name: tpl.name,
      parameters: tpl.parameters,
      pluginIds: tpl.pluginIds,
      strictMcp: tpl.strictMcp,
      tags: tpl.tags,
      tierAllowed: userRank >= tierRank(tpl.minTier),
      tools: tpl.tools,
    }
  })

  return mergeSkillsSnapshotWithLocal({
    categories: MAI_CODE_SKILL_CATEGORIES,
    personal: [],
    templates,
    ...(params?.fallback ? { fallback: true } : {}),
    ...(params?.fallbackReason ? { fallbackReason: params.fallbackReason } : {}),
  })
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

export type FetchMaiSyncResult =
  | { readonly ok: true; readonly bundle: MaiSyncBundle }
  | { readonly ok: false; readonly requiresRelogin?: boolean; readonly error?: string }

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
 * vers l'URL complète correspondant à `apiBase`.
 */
export function resolveMaiSyncEndpoint(pathOrUrl: string, apiBase: string = getMaiCodeApiBase()): string {
  const trimmed = pathOrUrl.trim()
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed
  const base = apiBase.replace(/\/+$/, "")
  if (trimmed.startsWith("/api/code/")) {
    return `${base}${trimmed.slice("/api/code".length)}`
  }
  return `${base}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`
}

function isSyncBundle(value: unknown): value is MaiSyncBundle {
  if (!value || typeof value !== "object") return false
  const candidate = value as Partial<MaiSyncBundle>
  return (
    Array.isArray(candidate.plugins) &&
    Array.isArray(candidate.mcpServers) &&
    Array.isArray(candidate.skills) &&
    Boolean(candidate.endpoints && typeof candidate.endpoints === "object")
  )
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
      if (cacheEnabled) {
        deleteMaiCacheEntry(cacheKind, cacheKey, cacheLocation)
      }
      return { ok: false, requiresRelogin: true, error: `HTTP ${response.status}` }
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
