import {
  MaiAuthClient,
  type MaiAuthStepResult,
  getMaiCodeApiBase,
  readSessionTokenFromHandoff,
  sanitizeThirdPartyProviderEnv,
  sendLocalDeviceHeartbeat,
} from "@mdevs/mai-auth"
import { Context, Effect } from "effect"
import { HttpServerRequest, type HttpServerResponse } from "effect/http"
import { ServerAuth } from "../auth"
import { authorizedRequest, unauthorizedResponse } from "../middleware/authorization"

/**
 * Fabrique injectable pour `MaiAuthClient` (permet de mocker les appels
 * réseau mAI dans les tests unitaires sans dépendre d'Internet).
 */
export const ClientFactory = Context.Reference<() => MaiAuthClient>("@mdevs/mai-server/MaiAuthClientFactory", {
  defaultValue: () => () => new MaiAuthClient(),
})

function syncProcessSessionEnv(result: MaiAuthStepResult) {
  if (result.ok && result.status === "authenticated") {
    // Nettoie un éventuel jeton d'environnement hérité pour éviter qu'il ne masque la nouvelle session disque.
    delete process.env.MAI_SESSION_TOKEN
  }
}

export function sanitizeStepResult(result: MaiAuthStepResult) {
  syncProcessSessionEnv(result)
  if (!result.ok) {
    return {
      ok: false as const,
      status: result.status,
      code: result.code,
      message: result.message,
    }
  }
  if (result.status === "authenticated") {
    return {
      ok: true as const,
      status: "authenticated" as const,
      tier: result.tier,
      email: result.email ?? null,
      username: result.username ?? null,
    }
  }
  if (result.status === "totp_required") {
    return {
      ok: true as const,
      status: "totp_required" as const,
      email: result.email,
      totpChallengeToken: result.totpChallengeToken,
    }
  }
  return {
    ok: true as const,
    status: "verification_required" as const,
    email: result.email,
  }
}

export function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

export function readString(body: Record<string, unknown>, key: string): string {
  const raw = body[key]
  return typeof raw === "string" ? raw : ""
}

export function readStringRecord(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  )
}

export function checkAuth(auth: ServerAuth.Info) {
  return Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest
    if (!ServerAuth.required(auth)) return undefined
    if (yield* authorizedRequest(request, auth)) return undefined
    return unauthorizedResponse(request)
  })
}

export const parseJsonBody = Effect.fnUntraced(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  return yield* request.json.pipe(
    Effect.map(asObject),
    Effect.catch(() => Effect.succeed({} as Record<string, unknown>)),
  )
})

export function computeStatus(client: MaiAuthClient) {
  sanitizeThirdPartyProviderEnv()
  const handoff = readSessionTokenFromHandoff()
  if (handoff.valid && handoff.token) {
    const claims = handoff.payload ?? {}
    return {
      authenticated: true,
      email: typeof claims.email === "string" ? claims.email : null,
      username: typeof claims.username === "string" ? claims.username : null,
      tier: typeof claims.tier === "string" ? claims.tier : "Free",
      expiresAt: handoff.expiresAtMs ? new Date(handoff.expiresAtMs).toISOString() : null,
      apiBase: client.baseUrl,
      source: "handoff" as const,
    }
  }
  const session = client.readSession()
  if (session) {
    return {
      authenticated: true,
      email: session.email ?? null,
      username: session.username ?? null,
      tier: session.tier ?? "Free",
      expiresAt: null,
      apiBase: client.baseUrl,
      source: "session" as const,
    }
  }
  return {
    authenticated: false,
    email: null,
    username: null,
    tier: null,
    expiresAt: null,
    apiBase: client.baseUrl,
    source: "none" as const,
  }
}

export function activeTokenForClient(client: MaiAuthClient): string | undefined {
  const handoff = readSessionTokenFromHandoff()
  if (handoff.valid && handoff.token) return handoff.token
  return client.readSession()?.token
}

export function decodePathParam(requestUrl: string, prefix: string) {
  const pathname = new URL(requestUrl, "http://localhost").pathname
  const raw = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : ""
  return decodeURIComponent(raw.replace(/\/+$/, ""))
}

export async function parseUpstreamDeviceResponse(
  res: Response,
  apiBase: string,
  fallbackError: string,
): Promise<Record<string, unknown>> {
  const contentType = res.headers.get("content-type") ?? ""
  const rawText = await res.text().catch(() => "")
  const trimmed = rawText.trim()
  const isHtml = contentType.includes("text/html") || trimmed.startsWith("<!DOCTYPE") || trimmed.startsWith("<html")
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      if (isHtml) {
        return {
          message: `L'API mAI (${apiBase}) a renvoyé une page HTML au lieu de JSON (HTTP ${res.status}). Vérifiez l'URL active ou la protection preview Vercel.`,
        }
      }
    }
  }
  if (!res.ok) {
    return { message: `${fallbackError} (HTTP ${res.status}).` }
  }
  return {}
}

export type GuardedFn = (
  run: (
    client: MaiAuthClient,
    body: Record<string, unknown>,
  ) => Effect.Effect<HttpServerResponse.HttpServerResponse, never, HttpServerRequest.HttpServerRequest>,
) => Effect.Effect<HttpServerResponse.HttpServerResponse, never, HttpServerRequest.HttpServerRequest>

export type GuardedGetFn = (
  run: (
    client: MaiAuthClient,
  ) => Effect.Effect<HttpServerResponse.HttpServerResponse, never, HttpServerRequest.HttpServerRequest>,
) => Effect.Effect<HttpServerResponse.HttpServerResponse, never, HttpServerRequest.HttpServerRequest>

const DEVICE_PRESENCE_HEARTBEAT_INTERVAL_MS = 90_000

let activeRemoteTunnelUrlGetter: (() => string | null) | undefined
const maiAuthenticatedListeners = new Set<() => void>()

export function getActiveRemoteTunnelUrl(): string | null {
  return activeRemoteTunnelUrlGetter?.() ?? null
}

/**
 * S'abonne à la réussite d'une authentification mAI sur ce serveur local afin
 * de pouvoir démarrer immédiatement le tunnel distant sans redémarrer le service.
 */
export function onMaiAuthenticated(listener: () => void): () => void {
  maiAuthenticatedListeners.add(listener)
  return () => {
    maiAuthenticatedListeners.delete(listener)
  }
}

export function notifyMaiAuthenticated(): void {
  for (const listener of maiAuthenticatedListeners) {
    try {
      listener()
    } catch {
      // Un écouteur défaillant ne doit jamais interrompre la réponse d'authentification.
    }
  }
}

/**
 * Maintient la présence de l'appareil CLI auprès de `/api/code/devices/heartbeat`
 * tant que le serveur local tourne (intervalle 90 s < expiration serveur 180 s).
 * Publie également l'URL OpenTunnel active dès qu'elle est établie ou renouvelée,
 * sans jamais écraser un tunnel actif avec `null` lors d'un tick transitoire.
 */
export function startDevicePresenceHeartbeatLoop(
  options: {
    readonly cliVersion?: string
    readonly getTunnelUrl?: () => string | null
    readonly isBackgroundService?: boolean
  } = {},
): {
  readonly stop: () => void
  readonly triggerNow: (opts?: { readonly clearTunnel?: boolean }) => void
} {
  if (options.getTunnelUrl) {
    activeRemoteTunnelUrlGetter = options.getTunnelUrl
  }
  if (process.env.NODE_ENV === "test" || process.env.MAI_DISABLE_HEARTBEAT_LOOP === "1") {
    return {
      stop: () => {
        if (activeRemoteTunnelUrlGetter === options.getTunnelUrl) {
          activeRemoteTunnelUrlGetter = undefined
        }
      },
      triggerNow: () => undefined,
    }
  }
  const status: "online" | "cli_open_only" = options.isBackgroundService ? "online" : "cli_open_only"
  let stopped = false
  let inFlight = false
  let pendingRetry = false
  let pendingClearTunnel = false
  let publishedTunnelInThisProcess = false

  const tick = async (opts?: { readonly clearTunnel?: boolean }) => {
    if (stopped) return
    if (opts?.clearTunnel) {
      pendingClearTunnel = true
    }
    if (inFlight) {
      pendingRetry = true
      return
    }
    const client = new MaiAuthClient()
    const token = activeTokenForClient(client)
    if (!token) {
      pendingClearTunnel = false
      return
    }
    inFlight = true
    const shouldClearTunnel = pendingClearTunnel
    pendingClearTunnel = false
    try {
      const currentTunnel = options.getTunnelUrl?.()?.trim() || null
      if (currentTunnel) {
        publishedTunnelInThisProcess = true
      }
      // N'efface le tunnel en base (tunnelUrl: null) que si ce processus l'a
      // explicitement fermé après l'avoir publié ; sinon omet le champ pour ne
      // jamais écraser le tunnel d'un autre processus (ex. service d'arrière-plan).
      const tunnelUrl: string | null | undefined = currentTunnel
        ? currentTunnel
        : shouldClearTunnel && publishedTunnelInThisProcess
          ? null
          : undefined
      if (tunnelUrl === null) {
        publishedTunnelInThisProcess = false
      }
      await sendLocalDeviceHeartbeat({
        apiBase: getMaiCodeApiBase(),
        cliVersion: options.cliVersion,
        serviceInstalled: Boolean(options.isBackgroundService),
        status,
        token,
        tunnelUrl,
      })
    } catch {
      // Le réseau ou l'instance cible peut être temporairement indisponible : on retentera au prochain tick.
    } finally {
      inFlight = false
      if (pendingRetry && !stopped) {
        pendingRetry = false
        void tick()
      }
    }
  }

  void tick()
  const timer = setInterval(() => {
    void tick()
  }, DEVICE_PRESENCE_HEARTBEAT_INTERVAL_MS)
  if (typeof timer === "object" && "unref" in timer && typeof timer.unref === "function") {
    timer.unref()
  }

  return {
    stop: () => {
      stopped = true
      clearInterval(timer)
      if (activeRemoteTunnelUrlGetter === options.getTunnelUrl) {
        activeRemoteTunnelUrlGetter = undefined
      }
      // Un client stdio éphémère qui n'a pas ouvert de tunnel ne doit pas
      // marquer le service d'arrière-plan hors ligne ni effacer son tunnel.
      if (!options.isBackgroundService && !publishedTunnelInThisProcess) {
        return
      }
      const client = new MaiAuthClient()
      const token = activeTokenForClient(client)
      if (!token) return
      void sendLocalDeviceHeartbeat({
        apiBase: getMaiCodeApiBase(),
        cliVersion: options.cliVersion,
        serviceInstalled: Boolean(options.isBackgroundService),
        status: "offline",
        token,
        tunnelUrl: publishedTunnelInThisProcess ? null : undefined,
      }).catch(() => undefined)
    },
    triggerNow: (opts) => {
      void tick(opts)
    },
  }
}
