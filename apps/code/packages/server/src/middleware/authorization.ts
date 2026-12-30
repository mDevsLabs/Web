import { ServerAuth } from "../auth"
import { createHash } from "node:crypto"
import { UnauthorizedError } from "@mdevs/mai-protocol/errors"
import { Authorization } from "@mdevs/mai-protocol/middleware/authorization"
export { Authorization } from "@mdevs/mai-protocol/middleware/authorization"
import { PTY_CONNECT_PATH, PTY_CONNECT_TICKET_QUERY } from "@mdevs/mai-protocol/groups/pty"
import { PERSISTENT_PTY_CONNECT_PATH } from "@mdevs/mai-protocol/groups/persistent-pty"
import { MCP_CLIENT_PATH } from "@mdevs/mai-protocol/groups/mcp"
import { BROWSER_TUNNEL_PATH, hasBrowserTunnelUpgrade } from "@mdevs/mai-protocol/groups/experimental/browser-tunnel"
import {
  isWebSocketUpgrade,
  MACHINE_FILE_READ_PATH,
  MACHINE_FILE_TICKET_QUERY,
  MACHINE_LINK_PATH,
} from "@mdevs/mai-protocol/groups/machine"
import { PAIRING_CONNECT_PATH } from "@mdevs/mai-protocol/groups/server"
import { Effect, Layer, Redacted } from "effect"
import { Base64 } from "effect/encoding"
import { HttpEffect, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"

export const AUTH_TOKEN_QUERY = "auth_token"
const WWW_AUTHENTICATE = 'Basic realm="Secure Area"'

function emptyCredential() {
  return { username: "", password: Redacted.make("") }
}

function decodeCredential(input: string) {
  return Effect.fromResult(Base64.decodeString(input)).pipe(
    Effect.match({
      onFailure: emptyCredential,
      onSuccess: (header) => {
        const separator = header.indexOf(":")
        if (separator === -1) return emptyCredential()
        return { username: header.slice(0, separator), password: Redacted.make(header.slice(separator + 1)) }
      },
    }),
  )
}

function queryParam(url: string, name: string) {
  const start = url.indexOf("?")
  const end = url.indexOf("#")
  if (start === -1 || (end !== -1 && start > end)) return undefined
  // Keep the leading `?` so URLSearchParams strips only that one, matching URL.searchParams.
  const value = new URLSearchParams(url.slice(start, end === -1 ? undefined : end)).get(name)
  return value || undefined
}

export function singleSearchParam(
  params: Readonly<Record<string, string | ReadonlyArray<string> | undefined>>,
  key: string,
) {
  const value = params[key]
  return typeof value === "string" && value !== "" ? value : undefined
}

// SEC-17 / SEC-49 : limitation / backoff par IP sur les échecs d'authentification et de pairing.
const authFailures = new Map<string, { count: number; resetAt: number }>()
const AUTH_WINDOW_MS = 60_000
const AUTH_MAX_FAILURES = 10

export function checkAuthRateLimit(
  clientKey: string,
  now = Date.now(),
): { readonly allowed: boolean; readonly retryAfterSec: number } {
  const entry = authFailures.get(clientKey)
  if (!entry || now >= entry.resetAt) return { allowed: true, retryAfterSec: 0 }
  if (entry.count < AUTH_MAX_FAILURES) return { allowed: true, retryAfterSec: 0 }
  return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) }
}

export function recordAuthFailure(clientKey: string, now = Date.now()): void {
  const entry = authFailures.get(clientKey)
  if (!entry || now >= entry.resetAt) {
    authFailures.set(clientKey, { count: 1, resetAt: now + AUTH_WINDOW_MS })
    return
  }
  entry.count += 1
  if (entry.count >= AUTH_MAX_FAILURES) {
    const extraBackoff = Math.min(300_000, 15_000 * 2 ** Math.min(5, entry.count - AUTH_MAX_FAILURES))
    entry.resetAt = Math.max(entry.resetAt, now + extraBackoff)
  }
}

export function resetAuthFailures(clientKey: string): void {
  authFailures.delete(clientKey)
}

/** Identifiant stable d'appareil/session dérivé du jeton ou de la clé auth (SEC-61). */
export function resolveCallerIdentity(request: HttpServerRequest.HttpServerRequest): string {
  const token = queryParam(request.url, AUTH_TOKEN_QUERY)
  const raw = token ?? request.headers.authorization ?? "anonymous"
  return createHash("sha256").update(raw).digest("hex").slice(0, 16)
}

function isQueryAuthAllowed(request: HttpServerRequest.HttpServerRequest): boolean {
  // SEC-49 : `auth_token` en query limité aux navigations et lectures média GET/HEAD uniquement.
  if (request.method !== "GET" && request.method !== "HEAD") return false
  const mode = request.headers["sec-fetch-mode"]
  const dest = request.headers["sec-fetch-dest"]
  if (mode === "navigate" || dest === "image" || dest === "audio" || dest === "video" || dest === "document") {
    return true
  }
  const pathname = request.url.split("?")[0] ?? ""
  return /\/(?:media|file|view|download|preview)\b/i.test(pathname)
}

function credentialFromRequest(request: HttpServerRequest.HttpServerRequest) {
  const token = queryParam(request.url, AUTH_TOKEN_QUERY)
  if (token && isQueryAuthAllowed(request)) return decodeCredential(token)
  const match = /^Basic\s+(.+)$/i.exec(request.headers.authorization ?? "")
  if (match) return decodeCredential(match[1])
  return Effect.succeed(emptyCredential())
}

const UNAUTHORIZED_MESSAGE = "Authentication required"

// Browsers show a native credentials prompt for a Basic challenge even on fetch, which would stall the web app
// before it can show its own sign-in screen. Only non-browser clients and page navigations get the challenge.
function challengeRequest(request: HttpServerRequest.HttpServerRequest) {
  const mode = request.headers["sec-fetch-mode"]
  return mode === undefined || mode === "navigate"
}

// Matches what the Authorization middleware encodes, for requests rejected before the HttpApi runs.
export function unauthorizedResponse(request: HttpServerRequest.HttpServerRequest) {
  return HttpServerResponse.jsonUnsafe(
    { _tag: "UnauthorizedError", message: UNAUTHORIZED_MESSAGE },
    { status: 401, headers: challengeRequest(request) ? { "www-authenticate": WWW_AUTHENTICATE } : undefined },
  )
}

export function authorizedRequest(request: HttpServerRequest.HttpServerRequest, config: ServerAuth.Info) {
  return credentialFromRequest(request).pipe(Effect.map((credential) => ServerAuth.authorized(credential, config)))
}

/** Whether the request signs in with a session token issued by a pairing link rather than the server password. */
export function pairedRequest(request: HttpServerRequest.HttpServerRequest, config: ServerAuth.Info) {
  return credentialFromRequest(request).pipe(
    Effect.map(
      (credential) =>
        credential.username === config.username &&
        ServerAuth.verifySession(Redacted.value(credential.password), config),
    ),
  )
}

export const authorizationLayer = Layer.effect(
  Authorization,
  Effect.gen(function* () {
    const config = yield* ServerAuth.Config
    if (!ServerAuth.required(config)) return Authorization.of((effect) => effect)
    return Authorization.of((effect) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const route = yield* HttpRouter.RouteContext
        const params = yield* HttpServerRequest.ParsedSearchParams
        // Ticketed PTY and client MCP connects (browsers cannot set headers on WebSocket upgrades) and pairing links
        // skip credential checks here; their handlers consume and validate the ticket or code. Use the route and
        // ParsedSearchParams selected by Effect so authorization and handlers cannot disagree about the path or query.
        if (
          (request.method === "GET" &&
            (route.route.path === PTY_CONNECT_PATH ||
              route.route.path === PERSISTENT_PTY_CONNECT_PATH ||
              route.route.path === MCP_CLIENT_PATH) &&
            singleSearchParam(params, PTY_CONNECT_TICKET_QUERY) !== undefined) ||
          route.route.path === PAIRING_CONNECT_PATH
        )
          return yield* effect
        // A machine's link takes no server password: a worker holding it could call the whole API. Only a WebSocket
        // upgrade to the route Effect selected passes here, and that is safe because the socket carries nothing until
        // the link's own handshake has proved a paired key or a valid join secret, as an SSH port does. Any other
        // request to the route is checked like the rest, and with machines off the handler answers the upgrade as an
        // unknown route.
        if (route.route.path === MACHINE_LINK_PATH && isWebSocketUpgrade(request)) return yield* effect
        // Media elements cannot send credentials, so a machine file read may carry a signed ticket instead. Verify the
        // ticket against the router's parsed path here so authorization and handler see the exact same parameters.
        if (route.route.path === MACHINE_FILE_READ_PATH && (request.method === "GET" || request.method === "HEAD")) {
          const ticket = singleSearchParam(params, MACHINE_FILE_TICKET_QUERY)
          const path = singleSearchParam(params, "path")
          if (ticket !== undefined && path !== undefined && ServerAuth.verifyFileTicket(ticket, path, config))
            return yield* effect
        }
        // Browser stream tunnel upgrades authenticate with a short-lived, single-use attachment-bound ticket
        // in the x-mai-browser-ticket header, consumed atomically by the handler.
        if (route.route.path === BROWSER_TUNNEL_PATH && hasBrowserTunnelUpgrade(request)) return yield* effect
        if (yield* authorizedRequest(request, config)) return yield* effect
        if (challengeRequest(request))
          yield* HttpEffect.appendPreResponseHandler((_request, response) =>
            Effect.succeed(HttpServerResponse.setHeader(response, "www-authenticate", WWW_AUTHENTICATE)),
          )
        return yield* new UnauthorizedError({ message: UNAUTHORIZED_MESSAGE })
      }),
    )
  }),
)
