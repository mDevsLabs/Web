import { getMaiCodeApiBase } from "./api-base.js"
import type { FetchLike } from "./models.js"
import { readSessionTokenFromHandoff } from "./session-token.js"
import { MaiAuthClient } from "./store.js"

const DEFAULT_SYNC_TIMEOUT_MS = 5_000

export interface MaiSyncedPlugin {
  readonly category: string
  readonly description: string
  readonly hasToken?: boolean
  readonly id: string
  readonly kind: "builtin" | "oauth"
  readonly mcpTarget: "plugins"
  readonly name: string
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
    readonly signal?: AbortSignal
    readonly timeoutMs?: number
  },
): Promise<FetchMaiSyncResult> {
  const trimmedToken = token.trim()
  if (!trimmedToken) {
    return { ok: false, requiresRelogin: true, error: "Aucun jeton mAI actif." }
  }

  const base = (options?.apiBase ?? getMaiCodeApiBase()).replace(/\/+$/, "")
  const fetcher = options?.fetchImpl ?? globalThis.fetch
  const timeoutMs = options?.timeoutMs ?? DEFAULT_SYNC_TIMEOUT_MS
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  options?.signal?.addEventListener("abort", onAbort, { once: true })

  try {
    const response = await fetcher(`${base}/sync`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${trimmedToken}`,
      },
      signal: controller.signal,
    })

    if (response.status === 401 || response.status === 403) {
      return { ok: false, requiresRelogin: true, error: `HTTP ${response.status}` }
    }
    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status}` }
    }

    const payload = (await response.json()) as unknown
    if (!isSyncBundle(payload)) {
      return { ok: false, error: "Réponse de synchronisation invalide." }
    }

    return { ok: true, bundle: payload }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }
  } finally {
    clearTimeout(timer)
    options?.signal?.removeEventListener("abort", onAbort)
  }
}
