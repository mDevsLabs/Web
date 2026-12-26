export * as MaiAuthRoutes from "./mai-auth-routes"

import {
  MaiAuthClient,
  type MaiAuthStepResult,
  type MaiApiResult,
  type MaiSyncRequestOptions,
  buildFallbackMcpTemplatesSnapshot,
  buildFallbackPluginsSnapshot,
  buildFallbackSkillsSnapshot,
  deleteMaiPersonalSkill,
  fetchMaiMcpTemplates,
  fetchMaiPlugins,
  fetchMaiSkills,
  fetchMaiSync,
  installLocalSkillTemplate,
  installMaiMcpTemplate,
  installMaiPlugin,
  installMaiSkillTemplate,
  invalidateMaiSyncCache,
  getLocalDevicePublicIdentity,
  getMaiCodeApiBase,
  isMaiCodeLocalDevEnv,
  matchCurrentLocalDevice,
  mergeSkillsSnapshotWithLocal,
  readLocalInstalledSkillTemplates,
  readSessionTokenFromHandoff,
  readStoredLocalDeviceState,
  registerLocalDeviceWithServer,
  removeLocalSkillTemplate,
  sanitizeThirdPartyProviderEnv,
  sendLocalDeviceHeartbeat,
  uninstallMaiMcpTemplate,
  uninstallMaiPlugin,
  uninstallMaiSkillTemplate,
  updateLocalSkillTemplate,
  updateMaiMcpTemplate,
  updateMaiPersonalSkill,
  updateMaiPlugin,
  updateMaiSkillTemplate,
  writeStoredLocalDeviceState,
} from "@mdevs/mai-auth"
import { canonicalizePath, isBlockedSensitiveLocalPath } from "@mdevs/mai-util/security/path-confinement"
import { LocationServiceMap } from "@mdevs/mai-core/location-service-map"
import { Context, Effect, Option } from "effect"
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { ServerAuth } from "./auth"
import { authorizedRequest, unauthorizedResponse } from "./middleware/authorization"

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

function sanitizeStepResult(result: MaiAuthStepResult) {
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

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

function readString(body: Record<string, unknown>, key: string): string {
  const raw = body[key]
  return typeof raw === "string" ? raw : ""
}

function readStringRecord(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  )
}

function checkAuth(auth: ServerAuth.Info) {
  return Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest
    if (!ServerAuth.required(auth)) return undefined
    if (yield* authorizedRequest(request, auth)) return undefined
    return unauthorizedResponse(request)
  })
}

const parseJsonBody = Effect.fnUntraced(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  return yield* request.json.pipe(
    Effect.map(asObject),
    Effect.catch(() => Effect.succeed({} as Record<string, unknown>)),
  )
})

function computeStatus(client: MaiAuthClient) {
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

function activeTokenForClient(client: MaiAuthClient): string | undefined {
  const handoff = readSessionTokenFromHandoff()
  if (handoff.valid && handoff.token) return handoff.token
  return client.readSession()?.token
}

const DEVICE_PRESENCE_HEARTBEAT_INTERVAL_MS = 90_000

let activeRemoteTunnelUrlGetter: (() => string | null) | undefined

export function getActiveRemoteTunnelUrl(): string | null {
  return activeRemoteTunnelUrlGetter?.() ?? null
}

/**
 * Maintient la présence de l'appareil CLI auprès de `/api/code/devices/heartbeat`
 * tant que le serveur local tourne (intervalle 90 s < expiration serveur 180 s).
 * Publie également l'URL OpenTunnel active dès qu'elle est établie ou renouvelée.
 */
export function startDevicePresenceHeartbeatLoop(
  options: {
    readonly cliVersion?: string
    readonly getTunnelUrl?: () => string | null
    readonly isBackgroundService?: boolean
  } = {},
): { readonly stop: () => void; readonly triggerNow: () => void } {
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

  const tick = async () => {
    if (stopped) return
    if (inFlight) {
      pendingRetry = true
      return
    }
    const client = new MaiAuthClient()
    const token = activeTokenForClient(client)
    if (!token) return
    inFlight = true
    try {
      const tunnelUrl = options.getTunnelUrl?.() ?? null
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
      const client = new MaiAuthClient()
      const token = activeTokenForClient(client)
      if (!token) return
      void sendLocalDeviceHeartbeat({
        apiBase: getMaiCodeApiBase(),
        cliVersion: options.cliVersion,
        serviceInstalled: Boolean(options.isBackgroundService),
        status: "offline",
        token,
        tunnelUrl: null,
      }).catch(() => undefined)
    },
    triggerNow: () => {
      void tick()
    },
  }
}

/**
 * Routes HTTP `/mai-auth/*` exposées au client Desktop/Web pour gérer
 * exclusivement l'authentification mAI (connexion OTP/TOTP, inscription,
 * renvoi du code, déconnexion et lecture du quota). Aucun JWT brut n'est
 * renvoyé dans ces réponses.
 */
export const layer = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const auth = yield* ServerAuth.Config
    const createClient = yield* ClientFactory

    const guarded = (
      run: (
        client: MaiAuthClient,
        body: Record<string, unknown>,
      ) => Effect.Effect<HttpServerResponse.HttpServerResponse, never, HttpServerRequest.HttpServerRequest>,
    ) =>
      Effect.gen(function* () {
        const denied = yield* checkAuth(auth)
        if (denied) return denied
        const body = yield* parseJsonBody()
        return yield* run(createClient(), body).pipe(
          Effect.catchCause(() =>
            Effect.succeed(
              HttpServerResponse.jsonUnsafe(
                {
                  ok: false,
                  status: 500,
                  code: "internal_error",
                  message: "Erreur interne du serveur local mAI lors de l'authentification.",
                },
                { status: 500 },
              ),
            ),
          ),
        )
      })

    const guardedGet = (
      run: (
        client: MaiAuthClient,
      ) => Effect.Effect<HttpServerResponse.HttpServerResponse, never, HttpServerRequest.HttpServerRequest>,
    ) =>
      Effect.gen(function* () {
        const denied = yield* checkAuth(auth)
        if (denied) return denied
        return yield* run(createClient()).pipe(
          Effect.catchCause(() =>
            Effect.succeed(
              HttpServerResponse.jsonUnsafe(
                {
                  ok: false,
                  status: 500,
                  code: "internal_error",
                  message: "Erreur interne du serveur local mAI lors de la vérification du compte.",
                },
                { status: 500 },
              ),
            ),
          ),
        )
      })

    const reloadSyncedCatalog = Effect.gen(function* () {
      const maybeLocations = yield* Effect.serviceOption(LocationServiceMap.Service)
      yield* Option.match(maybeLocations, {
        onNone: () => Effect.void,
        onSome: (locations) => locations.reload.pipe(Effect.catchCause(() => Effect.void)),
      })
    })

    const refreshAndReloadSyncedCatalog = (token: string, reqOpts: MaiSyncRequestOptions) =>
      Effect.gen(function* () {
        invalidateMaiSyncCache(token, reqOpts)
        yield* Effect.tryPromise(() => fetchMaiSync(token, { ...reqOpts, cache: true, refresh: true })).pipe(
          Effect.catchCause(() => Effect.void),
        )
        yield* reloadSyncedCatalog
      })

    const reloadIfAuthenticated = (client: MaiAuthClient, result: MaiAuthStepResult) => {
      if (!result.ok || result.status !== "authenticated") return Effect.void
      const token = activeTokenForClient(client)
      if (!token) return reloadSyncedCatalog
      return Effect.gen(function* () {
        yield* Effect.tryPromise(() =>
          registerLocalDeviceWithServer({
            apiBase: client.baseUrl,
            fetchImpl: client.fetcher,
            token,
            tunnelUrl: getActiveRemoteTunnelUrl(),
          }),
        ).pipe(Effect.catchCause(() => Effect.void))
        yield* refreshAndReloadSyncedCatalog(token, { apiBase: client.baseUrl, fetchImpl: client.fetcher })
      })
    }

    const proxyMaiExtension = <T extends object>(options: {
      readonly parseBody?: boolean
      readonly reloadOnSuccess?: boolean
      readonly run: (
        token: string,
        reqOpts: MaiSyncRequestOptions,
        body: Record<string, unknown>,
        request: HttpServerRequest.HttpServerRequest,
      ) => Promise<MaiApiResult<T>>
    }) =>
      Effect.gen(function* () {
        const denied = yield* checkAuth(auth)
        if (denied) return denied
        const request = yield* HttpServerRequest.HttpServerRequest
        const body = options.parseBody ? yield* parseJsonBody() : {}
        const client = createClient()
        const token = activeTokenForClient(client)
        if (!token) {
          return HttpServerResponse.jsonUnsafe(
            {
              ok: false,
              status: 401,
              code: "unauthenticated",
              requiresRelogin: true,
              message: "Connectez-vous à votre compte mAI (/login) pour gérer vos extensions.",
            },
            { status: 401 },
          )
        }
        const reqOpts: MaiSyncRequestOptions = { apiBase: client.baseUrl, fetchImpl: client.fetcher }
        return yield* Effect.tryPromise(() => options.run(token, reqOpts, body, request)).pipe(
          Effect.flatMap((result) =>
            Effect.gen(function* () {
              if (!result.ok) {
                if (result.status >= 500) {
                  yield* Effect.logError("upstream mAI extension error", {
                    status: result.status,
                    message: result.error,
                  })
                }
                return HttpServerResponse.jsonUnsafe(
                  {
                    ok: false,
                    status: result.status,
                    code: result.requiresRelogin ? "relogin_required" : "api_error",
                    requiresRelogin: result.requiresRelogin ?? false,
                    message: result.error,
                  },
                  { status: result.status },
                )
              }
              if (options.reloadOnSuccess) {
                yield* refreshAndReloadSyncedCatalog(token, reqOpts)
              }
              return HttpServerResponse.jsonUnsafe({ ok: true, ...result.data }, { status: result.status })
            }),
          ),
          Effect.catchCause((cause) =>
            Effect.logError("mai-auth proxy extension failure", { cause }).pipe(
              Effect.as(
                HttpServerResponse.jsonUnsafe(
                  {
                    ok: false,
                    status: 500,
                    code: "internal_error",
                    message: "Erreur interne du serveur local mAI lors de la gestion des extensions.",
                  },
                  { status: 500 },
                ),
              ),
            ),
          ),
        )
      })

    const decodePathParam = (requestUrl: string, prefix: string) => {
      const pathname = new URL(requestUrl, "http://localhost").pathname
      const raw = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : ""
      return decodeURIComponent(raw.replace(/\/+$/, ""))
    }

    const mutateSkillTemplateWithLocalFallback = <T extends object, L extends object = object>(options: {
      readonly parseBody?: boolean
      readonly remoteRun: (
        token: string,
        reqOpts: MaiSyncRequestOptions,
        body: Record<string, unknown>,
        request: HttpServerRequest.HttpServerRequest,
      ) => Promise<MaiApiResult<T>>
      readonly localRun: (
        tier: string | null,
        body: Record<string, unknown>,
        request: HttpServerRequest.HttpServerRequest,
      ) => MaiApiResult<L>
      readonly syncLocalAfterRemote?: (
        body: Record<string, unknown>,
        request: HttpServerRequest.HttpServerRequest,
      ) => void
    }) =>
      Effect.gen(function* () {
        const denied = yield* checkAuth(auth)
        if (denied) return denied
        const request = yield* HttpServerRequest.HttpServerRequest
        const body = options.parseBody ? yield* parseJsonBody() : {}
        const client = createClient()
        const token = activeTokenForClient(client)
        const sessionTier = computeStatus(client).tier

        if (!token) {
          if (!isMaiCodeLocalDevEnv()) {
            return HttpServerResponse.jsonUnsafe(
              {
                ok: false,
                status: 401,
                code: "unauthenticated",
                requiresRelogin: true,
                message: "Connectez-vous à votre compte mAI (/login) pour gérer vos extensions.",
              },
              { status: 401 },
            )
          }
          const localRes = options.localRun(sessionTier, body, request)
          if (!localRes.ok) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, status: localRes.status, code: "local_error", message: localRes.error },
              { status: localRes.status },
            )
          }
          yield* reloadSyncedCatalog
          return HttpServerResponse.jsonUnsafe({ ok: true, ...localRes.data }, { status: localRes.status })
        }

        const reqOpts: MaiSyncRequestOptions = { apiBase: client.baseUrl, fetchImpl: client.fetcher }
        return yield* Effect.tryPromise(() => options.remoteRun(token, reqOpts, body, request)).pipe(
          Effect.flatMap((result) =>
            Effect.gen(function* () {
              if (result.ok) {
                options.syncLocalAfterRemote?.(body, request)
                yield* refreshAndReloadSyncedCatalog(token, reqOpts)
                const merged = mergeSkillsSnapshotWithLocal(
                  result.data as unknown as Parameters<typeof mergeSkillsSnapshotWithLocal>[0],
                )
                return HttpServerResponse.jsonUnsafe({ ok: true, ...result.data, ...merged }, { status: result.status })
              }
              const shouldFallback = result.status >= 500 || result.status === 404
              if (shouldFallback) {
                yield* Effect.logWarning("remote skill template call failed, falling back to local disk", {
                  status: result.status,
                  error: result.error,
                })
                const localRes = options.localRun(sessionTier, body, request)
                if (localRes.ok) {
                  yield* reloadSyncedCatalog
                  return HttpServerResponse.jsonUnsafe({ ok: true, ...localRes.data }, { status: localRes.status })
                }
              }
              return HttpServerResponse.jsonUnsafe(
                {
                  ok: false,
                  status: result.status,
                  code: result.requiresRelogin ? "relogin_required" : "api_error",
                  requiresRelogin: result.requiresRelogin ?? false,
                  message: result.error,
                },
                { status: result.status },
              )
            }),
          ),
          Effect.catchCause((cause) =>
            Effect.gen(function* () {
              yield* Effect.logError("skill-template mutation error, attempting local fallback", { cause })
              const localRes = options.localRun(sessionTier, body, request)
              if (localRes.ok) {
                yield* reloadSyncedCatalog
                return HttpServerResponse.jsonUnsafe({ ok: true, ...localRes.data }, { status: localRes.status })
              }
              return HttpServerResponse.jsonUnsafe(
                {
                  ok: false,
                  status: 500,
                  code: "internal_error",
                  message: "Erreur interne du serveur local mAI lors de la gestion des compétences.",
                },
                { status: 500 },
              )
            }),
          ),
        )
      })

    yield* router.add(
      "GET",
      "/mai-auth/catalog",
      guardedGet((client) =>
        Effect.sync(() => {
          const status = computeStatus(client)
          return HttpServerResponse.jsonUnsafe({
            ok: true,
            plugins: buildFallbackPluginsSnapshot(),
            mcpTemplates: buildFallbackMcpTemplatesSnapshot({ tier: status.tier }),
            skills: mergeSkillsSnapshotWithLocal(buildFallbackSkillsSnapshot({ tier: status.tier })),
          })
        }),
      ),
    )

    yield* router.add(
      "GET",
      "/mai-auth/plugins",
      proxyMaiExtension({
        run: (token, reqOpts) => fetchMaiPlugins(token, reqOpts),
      }),
    )

    yield* router.add(
      "POST",
      "/mai-auth/plugins",
      proxyMaiExtension({
        parseBody: true,
        reloadOnSuccess: true,
        run: (token, reqOpts, body) => installMaiPlugin(token, readString(body, "pluginId"), reqOpts),
      }),
    )

    yield* router.add(
      "PATCH",
      "/mai-auth/plugins/:id",
      proxyMaiExtension({
        parseBody: true,
        reloadOnSuccess: true,
        run: (token, reqOpts, body, request) => {
          const id = decodePathParam(request.url, "/mai-auth/plugins/")
          const fields = readStringRecord(body.fields)
          return updateMaiPlugin(
            token,
            id,
            {
              ...(body.kind === "user" || body.kind === "builtin" ? { kind: body.kind } : {}),
              ...(typeof body.isEnabled === "boolean" ? { isEnabled: body.isEnabled } : {}),
              ...(typeof body.token === "string" ? { token: body.token } : {}),
              ...(fields ? { fields } : {}),
              ...(typeof body.disconnectToken === "boolean" ? { disconnectToken: body.disconnectToken } : {}),
            },
            reqOpts,
          )
        },
      }),
    )

    yield* router.add(
      "DELETE",
      "/mai-auth/plugins/:id",
      proxyMaiExtension({
        reloadOnSuccess: true,
        run: (token, reqOpts, _body, request) => {
          const parsedUrl = new URL(request.url, "http://localhost")
          const id = decodePathParam(request.url, "/mai-auth/plugins/")
          const kind = parsedUrl.searchParams.get("kind") === "user" ? "user" : "builtin"
          return uninstallMaiPlugin(token, id, kind, reqOpts)
        },
      }),
    )

    yield* router.add(
      "GET",
      "/mai-auth/mcp-templates",
      proxyMaiExtension({
        run: (token, reqOpts) => fetchMaiMcpTemplates(token, reqOpts),
      }),
    )

    yield* router.add(
      "POST",
      "/mai-auth/mcp-templates",
      proxyMaiExtension({
        parseBody: true,
        reloadOnSuccess: true,
        run: (token, reqOpts, body) => {
          const credentials = readStringRecord(body.credentials)
          return installMaiMcpTemplate(
            token,
            {
              templateId: readString(body, "templateId"),
              ...(credentials ? { credentials } : {}),
            },
            reqOpts,
          )
        },
      }),
    )

    yield* router.add(
      "PATCH",
      "/mai-auth/mcp-templates/:id",
      proxyMaiExtension({
        parseBody: true,
        reloadOnSuccess: true,
        run: (token, reqOpts, body, request) => {
          const id = decodePathParam(request.url, "/mai-auth/mcp-templates/")
          const credentials = readStringRecord(body.credentials)
          return updateMaiMcpTemplate(
            token,
            id,
            {
              ...(typeof body.isEnabled === "boolean" ? { isEnabled: body.isEnabled } : {}),
              ...(credentials ? { credentials } : {}),
            },
            reqOpts,
          )
        },
      }),
    )

    yield* router.add(
      "DELETE",
      "/mai-auth/mcp-templates/:id",
      proxyMaiExtension({
        reloadOnSuccess: true,
        run: (token, reqOpts, _body, request) => {
          const id = decodePathParam(request.url, "/mai-auth/mcp-templates/")
          return uninstallMaiMcpTemplate(token, id, reqOpts)
        },
      }),
    )

    yield* router.add(
      "GET",
      "/mai-auth/skills",
      proxyMaiExtension({
        run: (token, reqOpts) => fetchMaiSkills(token, reqOpts),
      }),
    )

    yield* router.add(
      "GET",
      "/mai-auth/skill-templates",
      proxyMaiExtension({
        run: (token, reqOpts) => fetchMaiSkills(token, reqOpts),
      }),
    )

    yield* router.add(
      "POST",
      "/mai-auth/skill-templates",
      mutateSkillTemplateWithLocalFallback({
        parseBody: true,
        remoteRun: (token, reqOpts, body) => installMaiSkillTemplate(token, readString(body, "templateId"), reqOpts),
        localRun: (tier, body) => installLocalSkillTemplate(readString(body, "templateId"), { tier }),
      }),
    )

    yield* router.add(
      "PATCH",
      "/mai-auth/skill-templates/:id",
      mutateSkillTemplateWithLocalFallback({
        parseBody: true,
        remoteRun: (token, reqOpts, body, request) => {
          const id = decodePathParam(request.url, "/mai-auth/skill-templates/")
          return updateMaiSkillTemplate(token, id, { isEnabled: body.isEnabled !== false }, reqOpts)
        },
        localRun: (tier, body, request) => {
          const id = decodePathParam(request.url, "/mai-auth/skill-templates/")
          return updateLocalSkillTemplate(id, body.isEnabled !== false, { tier })
        },
        syncLocalAfterRemote: (body, request) => {
          const id = decodePathParam(request.url, "/mai-auth/skill-templates/")
          if (readLocalInstalledSkillTemplates().has(id)) {
            updateLocalSkillTemplate(id, body.isEnabled !== false)
          }
        },
      }),
    )

    yield* router.add(
      "DELETE",
      "/mai-auth/skill-templates/:id",
      mutateSkillTemplateWithLocalFallback({
        remoteRun: (token, reqOpts, _body, request) => {
          const id = decodePathParam(request.url, "/mai-auth/skill-templates/")
          return uninstallMaiSkillTemplate(token, id, reqOpts)
        },
        localRun: (tier, _body, request) => {
          const id = decodePathParam(request.url, "/mai-auth/skill-templates/")
          return removeLocalSkillTemplate(id, { tier })
        },
        syncLocalAfterRemote: (_body, request) => {
          const id = decodePathParam(request.url, "/mai-auth/skill-templates/")
          if (readLocalInstalledSkillTemplates().has(id)) {
            removeLocalSkillTemplate(id)
          }
        },
      }),
    )

    yield* router.add(
      "PATCH",
      "/mai-auth/skills/:id",
      proxyMaiExtension({
        parseBody: true,
        reloadOnSuccess: true,
        run: (token, reqOpts, body, request) => {
          const id = decodePathParam(request.url, "/mai-auth/skills/")
          return updateMaiPersonalSkill(token, id, { isEnabled: body.isEnabled !== false }, reqOpts)
        },
      }),
    )

    yield* router.add(
      "DELETE",
      "/mai-auth/skills/:id",
      proxyMaiExtension({
        reloadOnSuccess: true,
        run: (token, reqOpts, _body, request) => {
          const id = decodePathParam(request.url, "/mai-auth/skills/")
          return deleteMaiPersonalSkill(token, id, reqOpts)
        },
      }),
    )

    yield* router.add(
      "GET",
      "/mai-auth/status",
      guardedGet((client) => Effect.succeed(HttpServerResponse.jsonUnsafe(computeStatus(client)))),
    )

    yield* router.add(
      "POST",
      "/mai-auth/login",
      guarded((client, body) =>
        Effect.gen(function* () {
          const identifier = readString(body, "identifier").trim()
          const password = readString(body, "password")
          if (!identifier || !password) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, status: 400, code: "missing_credentials", message: "Identifiant et mot de passe requis." },
              { status: 400 },
            )
          }
          const result = yield* Effect.promise(() => client.login(identifier, password))
          yield* reloadIfAuthenticated(client, result)
          return HttpServerResponse.jsonUnsafe(sanitizeStepResult(result), {
            status: result.ok ? 200 : result.status,
          })
        }),
      ),
    )

    yield* router.add(
      "POST",
      "/mai-auth/verify-login",
      guarded((client, body) =>
        Effect.gen(function* () {
          const email = readString(body, "email").trim()
          const code = readString(body, "code").trim()
          if (!email || !code) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, status: 400, code: "missing_code", message: "E-mail et code OTP requis." },
              { status: 400 },
            )
          }
          const result = yield* Effect.promise(() => client.verifyLogin(email, code))
          yield* reloadIfAuthenticated(client, result)
          return HttpServerResponse.jsonUnsafe(sanitizeStepResult(result), {
            status: result.ok ? 200 : result.status,
          })
        }),
      ),
    )

    yield* router.add(
      "POST",
      "/mai-auth/verify-totp",
      guarded((client, body) =>
        Effect.gen(function* () {
          const totpChallengeToken = readString(body, "totpChallengeToken").trim()
          const code = readString(body, "code").trim()
          if (!totpChallengeToken || !code) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, status: 400, code: "missing_totp", message: "Code 2FA et jeton de défi requis." },
              { status: 400 },
            )
          }
          const result = yield* Effect.promise(() => client.verifyTotp(totpChallengeToken, code))
          yield* reloadIfAuthenticated(client, result)
          return HttpServerResponse.jsonUnsafe(sanitizeStepResult(result), {
            status: result.ok ? 200 : result.status,
          })
        }),
      ),
    )

    yield* router.add(
      "POST",
      "/mai-auth/register",
      guarded((client, body) =>
        Effect.gen(function* () {
          const email = readString(body, "email").trim()
          const username = readString(body, "username").trim()
          const password = readString(body, "password")
          if (!email || !username || !password) {
            return HttpServerResponse.jsonUnsafe(
              {
                ok: false,
                status: 400,
                code: "missing_fields",
                message: "E-mail, nom d'utilisateur et mot de passe requis.",
              },
              { status: 400 },
            )
          }
          const result = yield* Effect.promise(() => client.register(email, username, password))
          return HttpServerResponse.jsonUnsafe(sanitizeStepResult(result), {
            status: result.ok ? 200 : result.status,
          })
        }),
      ),
    )

    yield* router.add(
      "POST",
      "/mai-auth/verify-register",
      guarded((client, body) =>
        Effect.gen(function* () {
          const email = readString(body, "email").trim()
          const username = readString(body, "username").trim()
          const password = readString(body, "password")
          const code = readString(body, "code").trim()
          if (!email || !username || !password || !code) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, status: 400, code: "missing_fields", message: "Tous les champs de validation sont requis." },
              { status: 400 },
            )
          }
          const result = yield* Effect.promise(() => client.verifyRegister(email, username, password, code))
          yield* reloadIfAuthenticated(client, result)
          return HttpServerResponse.jsonUnsafe(sanitizeStepResult(result), {
            status: result.ok ? 200 : result.status,
          })
        }),
      ),
    )

    yield* router.add(
      "POST",
      "/mai-auth/resend-code",
      guarded((client, body) =>
        Effect.gen(function* () {
          const email = readString(body, "email").trim()
          const rawAction = readString(body, "action")
          const action = rawAction === "register" ? "register" : "login"
          if (!email) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, status: 400, code: "missing_email", message: "Adresse e-mail requise." },
              { status: 400 },
            )
          }
          const result = yield* Effect.promise(() => client.resendCode(email, action))
          const status = result.ok ? 200 : (result.status ?? 400)
          return HttpServerResponse.jsonUnsafe(result, { status })
        }),
      ),
    )

    yield* router.add(
      "POST",
      "/mai-auth/logout",
      guardedGet((client) =>
        Effect.gen(function* () {
          const token = activeTokenForClient(client)
          yield* Effect.promise(() => client.logout(token))
          delete process.env.MAI_SESSION_TOKEN
          if (token) invalidateMaiSyncCache(token, { apiBase: client.baseUrl, fetchImpl: client.fetcher })
          yield* reloadSyncedCatalog
          return HttpServerResponse.jsonUnsafe({ ok: true })
        }),
      ),
    )

    yield* router.add(
      "GET",
      "/mai-auth/usage",
      guardedGet((client) =>
        Effect.gen(function* () {
          const token = activeTokenForClient(client)
          const usage = yield* Effect.promise(() => client.fetchUsage(token))
          if (!usage.ok && usage.requiresRelogin) {
            client.clearSession()
            delete process.env.MAI_SESSION_TOKEN
          }
          return HttpServerResponse.jsonUnsafe(usage, {
            status: usage.ok ? 200 : usage.status,
          })
        }),
      ),
    )

    yield* router.add(
      "GET",
      "/mai-auth/devices",
      guardedGet((client) =>
        Effect.tryPromise(async () => {
          const token = activeTokenForClient(client)
          const identity = getLocalDevicePublicIdentity()
          if (!token) {
            return HttpServerResponse.jsonUnsafe(
              {
                ok: false,
                code: "auth_required",
                currentDeviceId: null,
                currentFingerprint: identity.fingerprint,
                hostname: os.hostname(),
                devices: [],
                limit: 5,
                message: "Connectez-vous à votre compte mAI (/login ou « mai login ») pour voir vos appareils.",
              },
              { status: 401 },
            )
          }
          const fetchList = async () => {
            const res = await client.fetcher(`${client.baseUrl}/devices`, {
              headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
              signal: AbortSignal.timeout(12_000),
            })
            const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>
            return { payload, res }
          }

          let { payload, res } = await fetchList()
          const stored = readStoredLocalDeviceState()
          const storedDeviceId = stored && stored.apiBase === client.baseUrl ? stored.deviceId : undefined
          const rawDevices = Array.isArray(payload.devices)
            ? (payload.devices as Array<{ id: string; name: string; fingerprintShort?: string; fingerprint?: string }>)
            : []
          let current = matchCurrentLocalDevice(rawDevices, identity.fingerprint, storedDeviceId)

          if (res.ok && !current) {
            const reg = await registerLocalDeviceWithServer({
              apiBase: client.baseUrl,
              fetchImpl: client.fetcher,
              token,
              tunnelUrl: getActiveRemoteTunnelUrl(),
            })
            if (reg.ok) {
              const refreshed = await fetchList()
              res = refreshed.res
              payload = refreshed.payload
              const refreshedDevices = Array.isArray(payload.devices)
                ? (payload.devices as Array<{
                    id: string
                    name: string
                    fingerprintShort?: string
                    fingerprint?: string
                  }>)
                : []
              current = matchCurrentLocalDevice(refreshedDevices, identity.fingerprint, reg.device.id)
            }
          } else if (res.ok && current) {
            const currentRecord = current as { status?: string; presence?: string }
            const currentStatus = currentRecord.status ?? currentRecord.presence
            if (currentStatus !== "online" && currentStatus !== "cli_open_only") {
              const hb = await sendLocalDeviceHeartbeat({
                apiBase: client.baseUrl,
                fetchImpl: client.fetcher,
                status: "cli_open_only",
                token,
                tunnelUrl: getActiveRemoteTunnelUrl(),
              }).catch(() => ({ ok: false }))
              if (hb.ok) {
                const refreshed = await fetchList()
                if (refreshed.res.ok) {
                  res = refreshed.res
                  payload = refreshed.payload
                  const refreshedDevices = Array.isArray(payload.devices)
                    ? (payload.devices as Array<{
                        id: string
                        name: string
                        fingerprintShort?: string
                        fingerprint?: string
                      }>)
                    : []
                  current = matchCurrentLocalDevice(refreshedDevices, identity.fingerprint, current.id) ?? current
                }
              }
            } else {
              void sendLocalDeviceHeartbeat({
                apiBase: client.baseUrl,
                fetchImpl: client.fetcher,
                status: "cli_open_only",
                token,
                tunnelUrl: getActiveRemoteTunnelUrl(),
              }).catch(() => undefined)
            }
          }

          return HttpServerResponse.jsonUnsafe(
            {
              ok: res.ok,
              ...payload,
              currentDeviceId: current?.id ?? null,
              currentFingerprint: identity.fingerprint,
              hostname: os.hostname(),
            },
            { status: res.ok ? 200 : res.status },
          )
        }).pipe(
          Effect.catch((error) =>
            Effect.succeed(
              HttpServerResponse.jsonUnsafe(
                {
                  ok: false,
                  message:
                    error instanceof Error ? error.message : "Impossible de joindre le registre d'appareils mAI.",
                },
                { status: 502 },
              ),
            ),
          ),
        ),
      ),
    )

    yield* router.add(
      "POST",
      "/mai-auth/devices/register",
      guarded((client) =>
        Effect.tryPromise(async () => {
          const token = activeTokenForClient(client)
          if (!token) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Connexion mAI requise pour enregistrer cet appareil." },
              { status: 401 },
            )
          }
          const result = await registerLocalDeviceWithServer({
            apiBase: client.baseUrl,
            fetchImpl: client.fetcher,
            token,
            tunnelUrl: getActiveRemoteTunnelUrl(),
          })
          if (!result.ok) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, code: result.code, message: result.message },
              { status: result.status },
            )
          }
          return HttpServerResponse.jsonUnsafe(
            { ok: true, device: result.device, reassociated: result.reassociated },
            { status: 201 },
          )
        }).pipe(
          Effect.catch((error) =>
            Effect.succeed(
              HttpServerResponse.jsonUnsafe(
                {
                  ok: false,
                  message: error instanceof Error ? error.message : "Impossible d'enregistrer cet appareil.",
                },
                { status: 502 },
              ),
            ),
          ),
        ),
      ),
    )

    const parseUpstreamDeviceResponse = async (
      res: Response,
      apiBase: string,
      fallbackError: string,
    ): Promise<Record<string, unknown>> => {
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

    const handleApprovePendingRoot = guarded((client, body) =>
      Effect.tryPromise(async () => {
        const token = activeTokenForClient(client)
        if (!token) {
          return HttpServerResponse.jsonUnsafe(
            { ok: false, message: "Connexion mAI requise pour valider ce dossier." },
            { status: 401 },
          )
        }
        const deviceId = readString(body, "deviceId").trim()
        const rootId = readString(body, "rootId").trim()
        const targetPath = readString(body, "path").trim()
        if (!deviceId || (!rootId && !targetPath)) {
          return HttpServerResponse.jsonUnsafe(
            { ok: false, message: "Identifiant d'appareil et de racine requis." },
            { status: 400 },
          )
        }
        let canonicalTarget: string | undefined
        if (targetPath) {
          canonicalTarget = canonicalizePath(path.resolve(targetPath))
          if (isBlockedSensitiveLocalPath(canonicalTarget)) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Ce dossier appartient à la liste d'interdiction de sécurité (CLI-D28)." },
              { status: 403 },
            )
          }
          if (!fs.existsSync(canonicalTarget) || !fs.statSync(canonicalTarget).isDirectory()) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: `Le dossier « ${canonicalTarget} » n'existe pas sur cet appareil.` },
              { status: 400 },
            )
          }
        }
        const endpoint = `${client.baseUrl}/devices/${encodeURIComponent(deviceId)}/roots`
        const res = rootId
          ? await client.fetcher(endpoint, {
              method: "PATCH",
              headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
                Accept: "application/json",
              },
              body: JSON.stringify({ rootId }),
              signal: AbortSignal.timeout(15_000),
            })
          : await client.fetcher(endpoint, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
                Accept: "application/json",
              },
              body: JSON.stringify({ path: canonicalTarget ?? targetPath, validatedLocally: true }),
              signal: AbortSignal.timeout(15_000),
            })
        const payload = await parseUpstreamDeviceResponse(res, client.baseUrl, "Impossible de valider ce dossier")
        return HttpServerResponse.jsonUnsafe({ ok: res.ok, ...payload }, { status: res.ok ? 200 : res.status })
      }).pipe(
        Effect.catch((error) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe(
              { ok: false, message: error instanceof Error ? error.message : "Impossible de valider cette racine." },
              { status: 502 },
            ),
          ),
        ),
      ),
    )

    yield* router.add(
      "POST",
      "/mai-auth/devices/roots",
      guarded((client, body) =>
        Effect.tryPromise(async () => {
          const token = activeTokenForClient(client)
          if (!token) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Connexion mAI requise pour autoriser un dossier." },
              { status: 401 },
            )
          }
          const deviceId = readString(body, "deviceId").trim()
          const targetPath = readString(body, "path").trim()
          if (!deviceId || !targetPath) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Identifiant d'appareil et chemin requis." },
              { status: 400 },
            )
          }
          const canonical = canonicalizePath(path.resolve(targetPath))
          if (isBlockedSensitiveLocalPath(canonical)) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Ce dossier appartient à la liste d'interdiction de sécurité (CLI-D28)." },
              { status: 403 },
            )
          }
          if (!fs.existsSync(canonical) || !fs.statSync(canonical).isDirectory()) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: `Le dossier « ${canonical} » n'existe pas sur cet appareil.` },
              { status: 400 },
            )
          }
          const res = await client.fetcher(`${client.baseUrl}/devices/${encodeURIComponent(deviceId)}/roots`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify({ path: canonical, validatedLocally: true }),
            signal: AbortSignal.timeout(15_000),
          })
          const payload = await parseUpstreamDeviceResponse(res, client.baseUrl, "Impossible d'autoriser ce dossier")
          return HttpServerResponse.jsonUnsafe({ ok: res.ok, ...payload }, { status: res.ok ? 200 : res.status })
        }).pipe(
          Effect.catch((error) =>
            Effect.succeed(
              HttpServerResponse.jsonUnsafe(
                { ok: false, message: error instanceof Error ? error.message : "Impossible d'ajouter cette racine." },
                { status: 502 },
              ),
            ),
          ),
        ),
      ),
    )

    yield* router.add("PATCH", "/mai-auth/devices/roots", handleApprovePendingRoot)
    yield* router.add("POST", "/mai-auth/devices/roots/approve", handleApprovePendingRoot)

    yield* router.add(
      "PATCH",
      "/mai-auth/devices/:id",
      guarded((client, body) =>
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest
          const token = activeTokenForClient(client)
          if (!token) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Connexion mAI requise pour modifier cet appareil." },
              { status: 401 },
            )
          }
          const deviceId = decodePathParam(request.url, "/mai-auth/devices/")
          const name = readString(body, "name").trim()
          const availabilityMode = readString(body, "availabilityMode").trim()
          const patchBody: Record<string, string> = {}
          if (name) patchBody.name = name.slice(0, 80)
          if (availabilityMode === "background_service" || availabilityMode === "cli_open_only") {
            patchBody.availabilityMode = availabilityMode
          }
          if (Object.keys(patchBody).length === 0) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Nouveau nom ou mode de disponibilité requis." },
              { status: 400 },
            )
          }
          return yield* Effect.tryPromise(async () => {
            const res = await client.fetcher(`${client.baseUrl}/devices/${encodeURIComponent(deviceId)}`, {
              method: "PATCH",
              headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
                Accept: "application/json",
              },
              body: JSON.stringify(patchBody),
              signal: AbortSignal.timeout(15_000),
            })
            const payload = await parseUpstreamDeviceResponse(
              res,
              client.baseUrl,
              "Impossible de modifier cet appareil",
            )
            if (res.ok && patchBody.name) {
              const stored = readStoredLocalDeviceState()
              if (stored && stored.deviceId === deviceId) {
                writeStoredLocalDeviceState({ ...stored, name: patchBody.name })
              }
            }
            return HttpServerResponse.jsonUnsafe({ ok: res.ok, ...payload }, { status: res.ok ? 200 : res.status })
          }).pipe(
            Effect.catch((error) =>
              Effect.succeed(
                HttpServerResponse.jsonUnsafe(
                  {
                    ok: false,
                    message: error instanceof Error ? error.message : "Impossible de modifier cet appareil.",
                  },
                  { status: 502 },
                ),
              ),
            ),
          )
        }),
      ),
    )

    yield* router.add(
      "GET",
      "/mai-auth/fs/directories",
      guardedGet(() =>
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest
          const url = new URL(request.url, "http://mai.local")
          const requestedBase = url.searchParams.get("base")?.trim()
          const query = (url.searchParams.get("q") ?? "").trim().toLowerCase()

          const rawBase = requestedBase ? path.resolve(requestedBase) : os.homedir()
          let baseDir: string
          try {
            baseDir = canonicalizePath(rawBase)
          } catch {
            return HttpServerResponse.jsonUnsafe({ ok: false, message: "Dossier de départ invalide." }, { status: 400 })
          }
          if (isBlockedSensitiveLocalPath(baseDir) || !fs.existsSync(baseDir) || !fs.statSync(baseDir).isDirectory()) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, message: "Ce dossier n'est pas accessible ou est protégé par sécurité." },
              { status: 403 },
            )
          }

          let rawEntries: fs.Dirent[] = []
          try {
            rawEntries = fs.readdirSync(baseDir, { withFileTypes: true })
          } catch {
            rawEntries = []
          }

          const directories: Array<{ name: string; path: string }> = []
          for (const entry of rawEntries) {
            if (!entry.isDirectory()) continue
            if (entry.name.startsWith(".")) continue
            if (query && !entry.name.toLowerCase().includes(query)) continue
            const candidate = path.join(baseDir, entry.name)
            let canonical: string
            try {
              canonical = canonicalizePath(candidate)
            } catch {
              continue
            }
            if (isBlockedSensitiveLocalPath(canonical)) continue
            directories.push({ name: entry.name, path: canonical })
          }
          directories.sort((a, b) => a.name.localeCompare(b.name, "fr"))
          const truncated = directories.length > 100
          const parentDir = path.dirname(baseDir)
          const parent =
            parentDir !== baseDir && !isBlockedSensitiveLocalPath(parentDir) ? canonicalizePath(parentDir) : null

          return HttpServerResponse.jsonUnsafe({
            ok: true,
            base: baseDir,
            home: canonicalizePath(os.homedir()),
            parent,
            truncated,
            directories: directories.slice(0, 100),
          })
        }),
      ),
    )

    yield* router.add(
      "GET",
      "/mai-auth/conversations",
      guardedGet((client) =>
        Effect.tryPromise(async () => {
          const token = activeTokenForClient(client)
          if (!token) {
            return HttpServerResponse.jsonUnsafe(
              {
                ok: false,
                code: "auth_required",
                conversations: [],
                message: "Connectez-vous à votre compte mAI pour consulter vos conversations synchronisées.",
              },
              { status: 401 },
            )
          }
          const res = await client.fetcher(`${client.baseUrl}/conversations?limit=15`, {
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
            signal: AbortSignal.timeout(12_000),
          })
          const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>
          return HttpServerResponse.jsonUnsafe({ ok: res.ok, ...payload }, { status: res.ok ? 200 : res.status })
        }).pipe(
          Effect.catch((error) =>
            Effect.succeed(
              HttpServerResponse.jsonUnsafe(
                {
                  ok: false,
                  message:
                    error instanceof Error ? error.message : "Impossible de récupérer les conversations synchronisées.",
                },
                { status: 502 },
              ),
            ),
          ),
        ),
      ),
    )

    yield* router.add(
      "POST",
      "/mai-auth/update",
      guarded((_client, body) =>
        Effect.tryPromise(async () => {
          const requestedAction = readString(body, "action") || "check"
          const requestedTarget = readString(body, "target").trim()
          const installCmd = "curl -fsSL https://mai-officiel.vercel.app/install.sh | bash"

          if (process.env.MAI_CODE_EMBEDDED === "1") {
            return HttpServerResponse.jsonUnsafe({
              ok: true,
              status: "embedded",
              embedded: true,
              canAutoUpdate: false,
              command: installCmd,
              message: "mAICLI est intégré à mAI Desktop ; utilisez les mises à jour de mAI Desktop.",
            })
          }

          const findCliExecutable = (): string | undefined => {
            const explicit = process.env.MAI_CODE_CLI_BIN?.trim()
            if (explicit && fs.existsSync(explicit)) return explicit
            const binName = process.platform === "win32" ? "mai.exe" : "mai"
            const homeBin = path.join(os.homedir(), ".mai", "bin", binName)
            if (fs.existsSync(homeBin)) return homeBin
            const locator = process.platform === "win32" ? "where" : "which"
            const lookup = spawnSync(locator, ["mai"], { encoding: "utf8", timeout: 3000 })
            const found = lookup.status === 0 ? lookup.stdout.split(/\r?\n/)[0]?.trim() : undefined
            return found && fs.existsSync(found) ? found : undefined
          }

          const cliBin = findCliExecutable()
          if (requestedAction === "apply") {
            if (!cliBin) {
              return HttpServerResponse.jsonUnsafe(
                {
                  ok: false,
                  status: "manual_required",
                  canAutoUpdate: false,
                  command: installCmd,
                  message: "Binaire « mai » introuvable sur cette machine. Lancez la commande d'installation.",
                },
                { status: 400 },
              )
            }
            const safeTarget =
              requestedTarget && /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/.test(requestedTarget)
                ? requestedTarget
                : undefined
            const args = ["upgrade", "--yes", ...(safeTarget ? [safeTarget] : [])]
            const execResult = spawnSync(cliBin, args, { encoding: "utf8", timeout: 120_000 })
            if (execResult.status === 0) {
              return HttpServerResponse.jsonUnsafe({
                ok: true,
                status: "installed",
                canAutoUpdate: true,
                command: installCmd,
                message: execResult.stdout?.trim() || "Mise à jour de mAICLI installée avec succès.",
              })
            }
            return HttpServerResponse.jsonUnsafe(
              {
                ok: false,
                status: "failed",
                canAutoUpdate: Boolean(cliBin),
                command: installCmd,
                message:
                  execResult.stderr?.trim() ||
                  execResult.stdout?.trim() ||
                  "Impossible d'appliquer la mise à jour automatiquement.",
              },
              { status: 500 },
            )
          }

          return HttpServerResponse.jsonUnsafe({
            ok: true,
            status: "ready",
            canAutoUpdate: Boolean(cliBin),
            command: installCmd,
          })
        }).pipe(
          Effect.catch((error) =>
            Effect.succeed(
              HttpServerResponse.jsonUnsafe(
                {
                  ok: false,
                  status: "failed",
                  canAutoUpdate: false,
                  command: "curl -fsSL https://mai-officiel.vercel.app/install.sh | bash",
                  message:
                    error instanceof Error ? error.message : "Erreur interne lors de la vérification de mise à jour.",
                },
                { status: 500 },
              ),
            ),
          ),
        ),
      ),
    )
  }),
)
