import {
  MAI_CODE_BUILTIN_PLUGINS,
  MAI_CODE_MCP_CATEGORIES,
  MAI_CODE_MCP_TEMPLATES,
  MAI_CODE_PLUGIN_CATEGORIES,
  MAI_CODE_SKILL_CATEGORIES,
  MAI_CODE_SKILL_TEMPLATES,
} from "../catalog.generated.js"
import { mergeSkillsSnapshotWithLocal } from "../local-skills.js"
import type {
  MaiMcpServerSummary,
  MaiMcpTemplateItem,
  MaiMcpTemplatesSnapshot,
  MaiPluginCatalogItem,
  MaiPluginsSnapshot,
  MaiSkillTemplateItem,
  MaiSkillsSnapshot,
  MaiSyncBundle,
} from "./types.js"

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
