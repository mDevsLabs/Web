import { createSignal } from "solid-js"
import { authTokenFromCredentials } from "@/runtime/server/api"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"

const [maiAuthSignedIn, setMaiAuthSignedIn] = createSignal(false)

export function isMaiAuthSignedIn() {
  return maiAuthSignedIn()
}

export function setMaiAuthSignedInState(authenticated: boolean) {
  setMaiAuthSignedIn(authenticated)
}

export interface MaiAuthStatus {
  readonly ok?: boolean
  readonly status?: number
  readonly code?: string
  readonly message?: string
  readonly authenticated: boolean
  readonly email: string | null
  readonly username: string | null
  readonly tier: string | null
  readonly expiresAt: string | null
  readonly apiBase: string
  readonly source: "handoff" | "session" | "none"
}

export interface MaiAuthUsageSnapshot {
  readonly ok: true
  readonly email?: string
  readonly username?: string
  readonly tier: string
  readonly tokensUsed: number
  readonly limit: number
  readonly resetAt?: string
  readonly weekStart?: string
  readonly usageUrl?: string
  readonly ai?: {
    readonly tokensUsed: number
    readonly limit: number
    readonly percent: number
    readonly resetAt?: string | null
    readonly weekStart?: string | null
  }
  readonly images?: {
    readonly usedToday: number
    readonly dailyLimit: number
    readonly percent: number
    readonly resetAt?: string | null
  } | null
  readonly speech?: {
    readonly tokensUsed: number
    readonly limit: number
    readonly requestsCount?: number
    readonly transcriptionDailyMinutesLimit?: number
    readonly percent: number
    readonly resetAt?: string | null
  } | null
  readonly storage?: {
    readonly bytesUsed: number
    readonly bytesLimit: number
    readonly percent: number
    readonly filesCount: number
    readonly overLimit: boolean
  } | null
}

export interface MaiPluginCategory {
  readonly id: string
  readonly name?: string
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
  readonly accountLabel: string | null
  readonly connected: boolean
  readonly fields: readonly MaiPluginTokenField[]
  readonly helpUrl: string
  readonly label: string
  readonly placeholder: string
  readonly providerId: string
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
  readonly tags: readonly string[]
  readonly tools: ReadonlyArray<{ readonly description: string; readonly name: string }>
  readonly version: string
}

export interface MaiPersonalPluginItem {
  readonly category?: string
  readonly description: string
  readonly hasSecret?: boolean
  readonly id: string
  readonly isEnabled: boolean
  readonly kind?: string
  readonly name: string
  readonly slug?: string
  readonly toolCount?: number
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
  readonly setupInstructions: readonly string[]
  readonly tags: readonly string[]
  readonly tierAllowed: boolean
  readonly transport: "streamable_http" | "sse" | "stdio"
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

export type MaiExtensionResponse<T> =
  | (T & { readonly ok: true })
  | {
      readonly ok: false
      readonly status?: number
      readonly code?: string
      readonly requiresRelogin?: boolean
      readonly message?: string
    }

export interface MaiAuthStepResponse {
  readonly ok: boolean
  readonly status?: string | number
  readonly email?: string | null
  readonly username?: string | null
  readonly tier?: string | null
  readonly totpChallengeToken?: string
  readonly code?: string
  readonly message?: string
}

export function formatMaiTokens(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0"
  return new Intl.NumberFormat("fr-FR").format(Math.round(value))
}

export function formatMaiResetDate(iso: string | undefined | null): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date)
}

export interface MaiAccountClientDeps {
  readonly baseUrl: string
  readonly fetchFn: (input: string, init?: RequestInit) => Promise<Response>
  readonly password?: string
  readonly onReload?: () => Promise<void>
}

export function createMaiAccountClient(deps: MaiAccountClientDeps) {
  const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const base = deps.baseUrl.replace(/\/+$/, "")
    if (!base) {
      return {
        ok: false,
        status: 503,
        code: "server_unavailable",
        message: "Local mAICLI server URL is unavailable.",
      } as T
    }
    const headers = new Headers(init.headers)
    if (!headers.has("Accept")) headers.set("Accept", "application/json")
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json")
    }
    if (deps.password) {
      headers.set("Authorization", `Basic ${authTokenFromCredentials({ password: deps.password })}`)
    }

    let response: Response
    try {
      response = await deps.fetchFn(`${base}${path}`, {
        ...init,
        headers,
      })
    } catch (error) {
      const detail = error instanceof Error && error.message ? error.message : String(error)
      return {
        ok: false,
        status: 503,
        code: "network_error",
        message: `Unable to reach the local mAICLI server (${detail}).`,
      } as T
    }
    const text = await response.text().catch(() => "")
    let data: Record<string, unknown> = {}
    let invalidJson = false
    if (text.trim()) {
      try {
        const parsed = JSON.parse(text) as unknown
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          data = parsed as Record<string, unknown>
        } else {
          invalidJson = true
        }
      } catch {
        data = {}
        invalidJson = true
      }
    }
    if (response.ok && invalidJson) {
      return {
        ok: false,
        status: response.status,
        code: "invalid_response",
        message: "Réponse invalide du serveur mAI local (contenu non JSON).",
      } as T
    }
    if (!response.ok) {
      const fallbackMessage =
        typeof data.message === "string" && data.message.trim()
          ? data.message
          : `mAICLI server error (HTTP ${response.status}). Check that the local server is running.`
      data = {
        ...data,
        ok: data.ok === undefined ? false : data.ok,
        status: typeof data.status === "number" ? data.status : response.status,
        message: fallbackMessage,
      }
    }
    return data as T
  }

  const reloadCatalog = async () => {
    await deps.onReload?.().catch(() => undefined)
  }

  return {
    syncRuntimeCatalog: reloadCatalog,
    status: async () => {
      const result = await request<MaiAuthStatus>("/mai-auth/status")
      if (typeof result.authenticated === "boolean") {
        setMaiAuthSignedIn(result.authenticated)
      }
      return result
    },
    usage: () =>
      request<MaiAuthUsageSnapshot | { ok: false; status: number; code: string; message: string }>("/mai-auth/usage"),
    login: async (identifier: string, password: string) => {
      const result = await request<MaiAuthStepResponse>("/mai-auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier, password }),
      })
      if (result.ok && result.status === "authenticated") {
        setMaiAuthSignedIn(true)
        await reloadCatalog()
      }
      return result
    },
    verifyLogin: async (email: string, code: string) => {
      const result = await request<MaiAuthStepResponse>("/mai-auth/verify-login", {
        method: "POST",
        body: JSON.stringify({ email, code }),
      })
      if (result.ok && result.status === "authenticated") {
        setMaiAuthSignedIn(true)
        await reloadCatalog()
      }
      return result
    },
    verifyTotp: async (totpChallengeToken: string, code: string) => {
      const result = await request<MaiAuthStepResponse>("/mai-auth/verify-totp", {
        method: "POST",
        body: JSON.stringify({ totpChallengeToken, code }),
      })
      if (result.ok && result.status === "authenticated") {
        setMaiAuthSignedIn(true)
        await reloadCatalog()
      }
      return result
    },
    register: (email: string, username: string, password: string) =>
      request<MaiAuthStepResponse>("/mai-auth/register", {
        method: "POST",
        body: JSON.stringify({ email, username, password }),
      }),
    verifyRegister: async (email: string, username: string, password: string, code: string) => {
      const result = await request<MaiAuthStepResponse>("/mai-auth/verify-register", {
        method: "POST",
        body: JSON.stringify({ email, username, password, code }),
      })
      if (result.ok && result.status === "authenticated") {
        setMaiAuthSignedIn(true)
        await reloadCatalog()
      }
      return result
    },
    resendCode: (email: string, action: "login" | "register") =>
      request<{ ok: boolean; status?: number; message: string }>("/mai-auth/resend-code", {
        method: "POST",
        body: JSON.stringify({ email, action }),
      }),
    logout: async () => {
      const result = await request<{ ok: boolean; message?: string }>("/mai-auth/logout", { method: "POST" })
      if (result.ok !== false) {
        setMaiAuthSignedIn(false)
      }
      await reloadCatalog()
      return result
    },
    updateCli: (payload?: { readonly action?: "check" | "apply"; readonly target?: string }) =>
      request<{
        readonly ok: boolean
        readonly status?: string
        readonly embedded?: boolean
        readonly canAutoUpdate?: boolean
        readonly command?: string
        readonly message?: string
      }>("/mai-auth/update", {
        method: "POST",
        body: JSON.stringify(payload ?? { action: "check" }),
      }),
    catalog: () =>
      request<{
        readonly ok: boolean
        readonly plugins?: MaiPluginsSnapshot
        readonly mcpTemplates?: MaiMcpTemplatesSnapshot
        readonly skills?: MaiSkillsSnapshot
        readonly message?: string
      }>("/mai-auth/catalog"),
    plugins: {
      list: () => request<MaiExtensionResponse<MaiPluginsSnapshot>>("/mai-auth/plugins"),
      install: async (pluginId: string) => {
        const res = await request<MaiExtensionResponse<MaiPluginsSnapshot>>("/mai-auth/plugins", {
          method: "POST",
          body: JSON.stringify({ pluginId }),
        })
        if (res.ok) await reloadCatalog()
        return res
      },
      update: async (
        id: string,
        payload: {
          readonly kind?: "builtin" | "user"
          readonly isEnabled?: boolean
          readonly token?: string
          readonly fields?: Record<string, string>
          readonly disconnectToken?: boolean
        },
      ) => {
        const res = await request<MaiExtensionResponse<MaiPluginsSnapshot>>(
          `/mai-auth/plugins/${encodeURIComponent(id)}`,
          {
            method: "PATCH",
            body: JSON.stringify(payload),
          },
        )
        if (res.ok) await reloadCatalog()
        return res
      },
      remove: async (id: string, kind: "builtin" | "user" = "builtin") => {
        const qs = kind === "user" ? "?kind=user" : ""
        const res = await request<MaiExtensionResponse<MaiPluginsSnapshot>>(
          `/mai-auth/plugins/${encodeURIComponent(id)}${qs}`,
          { method: "DELETE" },
        )
        if (res.ok) await reloadCatalog()
        return res
      },
    },
    mcpTemplates: {
      list: () => request<MaiExtensionResponse<MaiMcpTemplatesSnapshot>>("/mai-auth/mcp-templates"),
      install: async (templateId: string, credentials?: Record<string, string>) => {
        const res = await request<
          MaiExtensionResponse<
            MaiMcpTemplatesSnapshot & {
              readonly alreadyInstalled?: boolean
              readonly installedServerId?: string
              readonly message?: string
              readonly requiresConfiguration?: boolean
            }
          >
        >("/mai-auth/mcp-templates", {
          method: "POST",
          body: JSON.stringify({ templateId, ...(credentials ? { credentials } : {}) }),
        })
        if (res.ok) await reloadCatalog()
        return res
      },
      update: async (
        id: string,
        payload: { readonly isEnabled?: boolean; readonly credentials?: Record<string, string> },
      ) => {
        const res = await request<MaiExtensionResponse<MaiMcpTemplatesSnapshot>>(
          `/mai-auth/mcp-templates/${encodeURIComponent(id)}`,
          {
            method: "PATCH",
            body: JSON.stringify(payload),
          },
        )
        if (res.ok) await reloadCatalog()
        return res
      },
      remove: async (id: string) => {
        const res = await request<MaiExtensionResponse<MaiMcpTemplatesSnapshot>>(
          `/mai-auth/mcp-templates/${encodeURIComponent(id)}`,
          { method: "DELETE" },
        )
        if (res.ok) await reloadCatalog()
        return res
      },
    },
    skills: {
      list: () => request<MaiExtensionResponse<MaiSkillsSnapshot>>("/mai-auth/skill-templates"),
      installTemplate: async (templateId: string) => {
        const res = await request<
          MaiExtensionResponse<
            MaiSkillsSnapshot & {
              readonly alreadyInstalled?: boolean
              readonly installedSkillId?: string
              readonly message?: string
              readonly template?: MaiSkillTemplateItem | null
            }
          >
        >("/mai-auth/skill-templates", {
          method: "POST",
          body: JSON.stringify({ templateId }),
        })
        if (res.ok) await reloadCatalog()
        return res
      },
      updateTemplate: async (id: string, payload: { readonly isEnabled: boolean }) => {
        const res = await request<
          MaiExtensionResponse<MaiSkillsSnapshot & { readonly template?: MaiSkillTemplateItem | null }>
        >(`/mai-auth/skill-templates/${encodeURIComponent(id)}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        })
        if (res.ok) await reloadCatalog()
        return res
      },
      removeTemplate: async (id: string) => {
        const res = await request<MaiExtensionResponse<MaiSkillsSnapshot>>(
          `/mai-auth/skill-templates/${encodeURIComponent(id)}`,
          { method: "DELETE" },
        )
        if (res.ok) await reloadCatalog()
        return res
      },
      updatePersonal: async (id: string, payload: { readonly isEnabled: boolean }) => {
        const res = await request<
          MaiExtensionResponse<MaiSkillsSnapshot & { readonly skill?: MaiPersonalSkillItem | null }>
        >(`/mai-auth/skills/${encodeURIComponent(id)}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        })
        if (res.ok) await reloadCatalog()
        return res
      },
      removePersonal: async (id: string) => {
        const res = await request<MaiExtensionResponse<MaiSkillsSnapshot>>(
          `/mai-auth/skills/${encodeURIComponent(id)}`,
          { method: "DELETE" },
        )
        if (res.ok) await reloadCatalog()
        return res
      },
    },
  }
}

export function useMaiAccountApi() {
  const sdk = useServerSDK()
  const platform = usePlatform()
  const data = useData()
  return createMaiAccountClient({
    baseUrl: sdk.url,
    fetchFn: platform.fetch ?? globalThis.fetch,
    password: sdk.http.password ?? undefined,
    onReload: async () => {
      await sdk.api.location.reload().catch(() => undefined)
      data.location.model.invalidate()
      data.location.provider.invalidate()
      data.location.mcp.server.invalidate()
      data.location.mcp.resource.invalidate()
      data.location.skill.invalidate()
      await Promise.all([
        data.location.model.sync(),
        data.location.provider.sync(),
        data.location.mcp.server.sync(),
        data.location.mcp.resource.sync(),
        data.location.skill.sync(),
      ]).catch(() => undefined)
    },
  })
}
