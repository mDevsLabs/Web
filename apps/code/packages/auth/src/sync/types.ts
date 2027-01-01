import type { FetchLike } from "../models.js"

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

export type FetchMaiSyncResult =
  | { readonly ok: true; readonly bundle: MaiSyncBundle }
  | { readonly ok: false; readonly requiresRelogin?: boolean; readonly error?: string }
