import {
  type MaiApiResult,
  type MaiAuthClient,
  type MaiSyncRequestOptions,
  buildFallbackMcpTemplatesSnapshot,
  buildFallbackPluginsSnapshot,
  buildFallbackSkillsSnapshot,
  deleteMaiPersonalSkill,
  fetchMaiMcpTemplates,
  fetchMaiPlugins,
  fetchMaiSkills,
  installLocalSkillTemplate,
  installMaiMcpTemplate,
  installMaiPlugin,
  installMaiSkillTemplate,
  isMaiCodeLocalDevEnv,
  mergeSkillsSnapshotWithLocal,
  readLocalInstalledSkillTemplates,
  removeLocalSkillTemplate,
  uninstallMaiMcpTemplate,
  uninstallMaiPlugin,
  uninstallMaiSkillTemplate,
  updateLocalSkillTemplate,
  updateMaiMcpTemplate,
  updateMaiPersonalSkill,
  updateMaiPlugin,
  updateMaiSkillTemplate,
} from "@mdevs/mai-auth"
import { Effect } from "effect"
import { type HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import type { ServerAuth } from "../auth"
import {
  type GuardedGetFn,
  activeTokenForClient,
  checkAuth,
  computeStatus,
  decodePathParam,
  parseJsonBody,
  readString,
  readStringRecord,
} from "./helpers"

export interface MaiExtensionRoutesDeps {
  readonly router: HttpRouter.HttpRouter
  readonly auth: ServerAuth.Info
  readonly createClient: () => MaiAuthClient
  readonly guardedGet: GuardedGetFn
  readonly reloadSyncedCatalog: Effect.Effect<void>
  readonly refreshAndReloadSyncedCatalog: (token: string, reqOpts: MaiSyncRequestOptions) => Effect.Effect<void>
}

export function registerMaiExtensionRoutes({
  auth,
  createClient,
  guardedGet,
  refreshAndReloadSyncedCatalog,
  reloadSyncedCatalog,
  router,
}: MaiExtensionRoutesDeps) {
  return Effect.gen(function* () {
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
  })
}
