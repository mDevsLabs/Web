/**
 * Client HTTP léger pour relayer les catalogues et mutations Plugins mAI / MCP Templates
 * depuis la TUI vers les routes locales `/mai-auth/*` du serveur mAI Code.
 */

export type MaiPluginCredentialField = {
  readonly key: string
  readonly label: string
  readonly placeholder?: string
  readonly secret?: boolean
}

export type MaiPluginIntegrationMeta = {
  readonly providerId: string
  readonly label: string
  readonly placeholder?: string
  readonly helpUrl?: string
  readonly fields: readonly MaiPluginCredentialField[]
  readonly connected: boolean
  readonly accountLabel: string | null
}

export type MaiPluginCatalogItem = {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly category: string
  readonly categoryLabel: string
  readonly tools: readonly { readonly id: string; readonly name: string; readonly description: string }[]
  readonly minTier?: "free" | "plus" | "pro" | "max"
  readonly tierAllowed?: boolean
  readonly installed: boolean
  readonly enabled: boolean
  readonly integration: MaiPluginIntegrationMeta | null
}

export type MaiUserPluginItem = {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly slug?: string
  readonly version?: string
  readonly isEnabled: boolean
  readonly triggerType?: string
}

export type MaiPluginsSnapshot = {
  readonly ok: boolean
  readonly tier?: string
  readonly vaultConfigured?: boolean
  readonly fallback?: boolean
  readonly fallbackReason?: string
  readonly categories: readonly { readonly id: string; readonly name: string }[]
  readonly catalog: readonly MaiPluginCatalogItem[]
  readonly personal: readonly MaiUserPluginItem[]
}

export type MaiMcpCredentialField = {
  readonly key: string
  readonly label: string
  readonly description?: string
  readonly placeholder?: string
  readonly required: boolean
  readonly secret: boolean
  readonly envVar?: string
  readonly headerName?: string
}

export type MaiMcpTemplateItem = {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly category: string
  readonly categoryLabel: string
  readonly authType: "none" | "api_key" | "bearer" | "oauth2" | "custom_headers"
  readonly transport: "stdio" | "http" | "sse" | "streamable_http"
  readonly minTier: "free" | "plus" | "pro" | "max"
  readonly tierAllowed: boolean
  readonly isOfficial?: boolean
  readonly docsUrl?: string
  readonly setupInstructions: readonly string[]
  readonly credentials: readonly MaiMcpCredentialField[]
  readonly oauthSupported: boolean
  readonly installed: boolean
  readonly installedServerId: string | null
  readonly enabled: boolean
  readonly missingRequiredCredentials?: boolean
}

export type MaiMcpServerSummary = {
  readonly id: string
  readonly name: string
  readonly templateId: string | null
  readonly transport: string
  readonly authType: string
  readonly isEnabled: boolean
  readonly cachedToolCount?: number
  readonly missingRequiredCredentials: boolean
}

export type MaiMcpTemplatesSnapshot = {
  readonly ok: boolean
  readonly tier?: string
  readonly vaultConfigured: boolean
  readonly fallback?: boolean
  readonly fallbackReason?: string
  readonly categories: readonly { readonly id: string; readonly label: string }[]
  readonly templates: readonly MaiMcpTemplateItem[]
  readonly servers: readonly MaiMcpServerSummary[]
}

export type MaiSkillTemplateItem = {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly category: string
  readonly categoryLabel: string
  readonly minTier: "free" | "plus" | "pro" | "max"
  readonly tierAllowed: boolean
  readonly installed: boolean
  readonly installedSkillId: string | null
  readonly enabled: boolean
  readonly instructions: string
  readonly tools: readonly string[]
  readonly mcpServerNames: readonly string[]
}

export type MaiPersonalSkillItem = {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly enabled: boolean
}

export type MaiSkillsSnapshot = {
  readonly ok?: boolean
  readonly fallback?: boolean
  readonly fallbackReason?: string
  readonly categories: readonly { readonly id: string; readonly label: string }[]
  readonly templates: readonly MaiSkillTemplateItem[]
  readonly personal: readonly MaiPersonalSkillItem[]
}

export type MaiExtensionResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly unauthenticated: boolean; readonly message: string }

type JsonErrorBody = {
  readonly error?: string
  readonly message?: string
  readonly authenticated?: boolean
  readonly requiresRelogin?: boolean
}

export function createMaiExtensionsClient(client: {
  readonly url?: string
  readonly headers?: Record<string, string>
}) {
  const canQuery = () => Boolean(client.url?.trim())

  async function request<T>(path: string, init?: RequestInit): Promise<MaiExtensionResult<T>> {
    const base = client.url?.trim().replace(/\/+$/, "")
    if (!base) {
      return {
        ok: false,
        unauthenticated: true,
        message: "Serveur local indisponible pour contacter votre compte mAI Web.",
      }
    }

    const headers = new Headers(client.headers)
    if (init?.body && !headers.has("content-type")) {
      headers.set("content-type", "application/json")
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15_000)
    const onAbort = () => controller.abort()
    init?.signal?.addEventListener("abort", onAbort, { once: true })
    try {
      const response = await fetch(`${base}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      })
      const raw = (await response.json().catch(() => ({}))) as T & JsonErrorBody
      const unauthenticated = response.status === 401 || raw.authenticated === false || raw.requiresRelogin === true
      if (!response.ok) {
        return {
          ok: false,
          unauthenticated,
          message:
            raw.error ??
            raw.message ??
            (unauthenticated
              ? "Connectez votre compte mAI Web pour gérer vos extensions."
              : `Erreur HTTP ${response.status}`),
        }
      }
      return { ok: true, data: raw }
    } catch (error) {
      return {
        ok: false,
        unauthenticated: false,
        message: error instanceof Error ? error.message : "Erreur réseau locale.",
      }
    } finally {
      clearTimeout(timer)
      init?.signal?.removeEventListener("abort", onAbort)
    }
  }

  return {
    canQuery,
    fetchCatalog: () =>
      request<{
        readonly ok: boolean
        readonly plugins: MaiPluginsSnapshot
        readonly mcpTemplates: MaiMcpTemplatesSnapshot
        readonly skills?: MaiSkillsSnapshot
      }>("/mai-auth/catalog"),
    fetchPlugins: () => request<MaiPluginsSnapshot>("/mai-auth/plugins"),
    installPlugin: (pluginId: string) =>
      request<MaiPluginsSnapshot>("/mai-auth/plugins", {
        method: "POST",
        body: JSON.stringify({ pluginId }),
      }),
    updatePlugin: (
      id: string,
      payload: {
        readonly kind: "builtin" | "user"
        readonly isEnabled?: boolean
        readonly token?: string
        readonly fields?: Record<string, string>
      },
    ) =>
      request<MaiPluginsSnapshot>(`/mai-auth/plugins/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    removePlugin: (id: string, kind: "builtin" | "user") =>
      request<MaiPluginsSnapshot>(`/mai-auth/plugins/${encodeURIComponent(id)}?kind=${encodeURIComponent(kind)}`, {
        method: "DELETE",
      }),
    fetchMcpTemplates: () => request<MaiMcpTemplatesSnapshot>("/mai-auth/mcp-templates"),
    installMcpTemplate: (templateId: string, credentials?: Record<string, string>) =>
      request<MaiMcpTemplatesSnapshot>("/mai-auth/mcp-templates", {
        method: "POST",
        body: JSON.stringify({ templateId, credentials }),
      }),
    updateMcpTemplate: (
      serverId: string,
      payload: {
        readonly isEnabled?: boolean
        readonly credentials?: Record<string, string>
      },
    ) =>
      request<MaiMcpTemplatesSnapshot>(`/mai-auth/mcp-templates/${encodeURIComponent(serverId)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    removeMcpTemplate: (serverId: string) =>
      request<MaiMcpTemplatesSnapshot>(`/mai-auth/mcp-templates/${encodeURIComponent(serverId)}`, {
        method: "DELETE",
      }),
    fetchSkills: () => request<MaiSkillsSnapshot>("/mai-auth/skill-templates"),
    installSkillTemplate: (templateId: string) =>
      request<MaiSkillsSnapshot>("/mai-auth/skill-templates", {
        method: "POST",
        body: JSON.stringify({ templateId }),
      }),
    updateSkillTemplate: (id: string, payload: { readonly isEnabled: boolean }) =>
      request<MaiSkillsSnapshot>(`/mai-auth/skill-templates/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    removeSkillTemplate: (id: string) =>
      request<MaiSkillsSnapshot>(`/mai-auth/skill-templates/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    updatePersonalSkill: (id: string, payload: { readonly isEnabled: boolean }) =>
      request<MaiSkillsSnapshot>(`/mai-auth/skills/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    removePersonalSkill: (id: string) =>
      request<MaiSkillsSnapshot>(`/mai-auth/skills/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
  }
}
