import { authTokenFromCredentials } from "@/runtime/server/api"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"

export interface MaiAuthStatus {
  readonly ok?: boolean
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
        message: "Local mAI Code server URL is unavailable.",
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
        message: `Unable to reach the local mAI Code server (${detail}).`,
      } as T
    }
    const text = await response.text().catch(() => "")
    let data: Record<string, unknown> = {}
    if (text) {
      try {
        const parsed = JSON.parse(text) as unknown
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          data = parsed as Record<string, unknown>
        }
      } catch {
        data = {}
      }
    }
    if (!response.ok) {
      const fallbackMessage =
        typeof data.message === "string" && data.message.trim()
          ? data.message
          : `mAI Code server error (HTTP ${response.status}). Check that the local server is running.`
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
    status: () => request<MaiAuthStatus>("/mai-auth/status"),
    usage: () =>
      request<MaiAuthUsageSnapshot | { ok: false; status: number; code: string; message: string }>(
        "/mai-auth/usage",
      ),
    login: async (identifier: string, password: string) => {
      const result = await request<MaiAuthStepResponse>("/mai-auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier, password }),
      })
      if (result.ok && result.status === "authenticated") await reloadCatalog()
      return result
    },
    verifyLogin: async (email: string, code: string) => {
      const result = await request<MaiAuthStepResponse>("/mai-auth/verify-login", {
        method: "POST",
        body: JSON.stringify({ email, code }),
      })
      if (result.ok && result.status === "authenticated") await reloadCatalog()
      return result
    },
    verifyTotp: async (totpChallengeToken: string, code: string) => {
      const result = await request<MaiAuthStepResponse>("/mai-auth/verify-totp", {
        method: "POST",
        body: JSON.stringify({ totpChallengeToken, code }),
      })
      if (result.ok && result.status === "authenticated") await reloadCatalog()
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
      if (result.ok && result.status === "authenticated") await reloadCatalog()
      return result
    },
    resendCode: (email: string, action: "login" | "register") =>
      request<{ ok: boolean; status?: number; message: string }>("/mai-auth/resend-code", {
        method: "POST",
        body: JSON.stringify({ email, action }),
      }),
    logout: async () => {
      const result = await request<{ ok: boolean; message?: string }>("/mai-auth/logout", { method: "POST" })
      await reloadCatalog()
      return result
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
