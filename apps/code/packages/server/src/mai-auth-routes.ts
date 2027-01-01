export * as MaiAuthRoutes from "./mai-auth-routes"

import {
  type MaiAuthClient,
  type MaiAuthStepResult,
  type MaiSyncRequestOptions,
  fetchMaiSync,
  invalidateMaiSyncCache,
  registerLocalDeviceWithServer,
} from "@mdevs/mai-auth"
import { LocationServiceMap } from "@mdevs/mai-core/location-service-map"
import { Effect, Option } from "effect"
import { HttpRouter, type HttpServerRequest, HttpServerResponse } from "effect/http"
import { ServerAuth } from "./auth"
import { registerMaiDeviceRoutes } from "./mai-auth-routes/device-routes"
import { registerMaiExtensionRoutes } from "./mai-auth-routes/extensions-routes"
import {
  ClientFactory,
  activeTokenForClient,
  checkAuth,
  computeStatus,
  getActiveRemoteTunnelUrl,
  notifyMaiAuthenticated,
  onMaiAuthenticated,
  parseJsonBody,
  readString,
  sanitizeStepResult,
  startDevicePresenceHeartbeatLoop,
} from "./mai-auth-routes/helpers"

export { ClientFactory, getActiveRemoteTunnelUrl, onMaiAuthenticated, startDevicePresenceHeartbeatLoop }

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
        yield* Effect.sync(notifyMaiAuthenticated)
        yield* Effect.tryPromise(() =>
          registerLocalDeviceWithServer({
            apiBase: client.baseUrl,
            fetchImpl: client.fetcher,
            token,
            tunnelUrl: getActiveRemoteTunnelUrl() ?? undefined,
          }),
        ).pipe(Effect.catchCause(() => Effect.void))
        yield* refreshAndReloadSyncedCatalog(token, { apiBase: client.baseUrl, fetchImpl: client.fetcher })
      })
    }

    yield* registerMaiExtensionRoutes({
      auth,
      createClient,
      guardedGet,
      refreshAndReloadSyncedCatalog,
      reloadSyncedCatalog,
      router,
    })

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
      "/mai-auth/verification/methods",
      guarded((client, body) =>
        Effect.gen(function* () {
          const totpChallengeToken = readString(body, "totpChallengeToken").trim()
          if (!totpChallengeToken) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, status: 400, code: "missing_token", message: "Jeton de défi requis." },
              { status: 400 },
            )
          }
          const result = yield* Effect.promise(() => client.getVerificationMethods(totpChallengeToken))
          return HttpServerResponse.jsonUnsafe(result, {
            status: result.ok ? 200 : result.status,
          })
        }),
      ),
    )

    yield* router.add(
      "POST",
      "/mai-auth/verification/email/send",
      guarded((client, body) =>
        Effect.gen(function* () {
          const totpChallengeToken = readString(body, "totpChallengeToken").trim()
          if (!totpChallengeToken) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, status: 400, code: "missing_token", message: "Jeton de défi requis." },
              { status: 400 },
            )
          }
          const result = yield* Effect.promise(() => client.sendChallengeEmailOtp(totpChallengeToken))
          return HttpServerResponse.jsonUnsafe(result, {
            status: result.ok ? 200 : result.status,
          })
        }),
      ),
    )

    yield* router.add(
      "POST",
      "/mai-auth/verification/email/verify",
      guarded((client, body) =>
        Effect.gen(function* () {
          const totpChallengeToken = readString(body, "totpChallengeToken").trim()
          const code = readString(body, "code").trim()
          if (!totpChallengeToken || !code) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, status: 400, code: "missing_code", message: "Code par e-mail et jeton de défi requis." },
              { status: 400 },
            )
          }
          const result = yield* Effect.promise(() => client.verifyChallengeEmailOtp(totpChallengeToken, code))
          yield* reloadIfAuthenticated(client, result)
          return HttpServerResponse.jsonUnsafe(sanitizeStepResult(result), {
            status: result.ok ? 200 : result.status,
          })
        }),
      ),
    )

    yield* router.add(
      "POST",
      "/mai-auth/browser/start",
      guarded((client, body) =>
        Effect.gen(function* () {
          const deviceName = readString(body, "deviceName").trim() || undefined
          const platform = readString(body, "platform").trim() || undefined
          const result = yield* Effect.promise(() => client.startBrowserLogin({ deviceName, platform }))
          return HttpServerResponse.jsonUnsafe(result, {
            status: result.ok ? 200 : result.status,
          })
        }),
      ),
    )

    yield* router.add(
      "POST",
      "/mai-auth/browser/poll",
      guarded((client, body) =>
        Effect.gen(function* () {
          const pollCode = readString(body, "pollCode").trim()
          if (!pollCode) {
            return HttpServerResponse.jsonUnsafe(
              { ok: false, status: 400, code: "missing_poll_code", message: "Jeton de suivi requis." },
              { status: 400 },
            )
          }
          const result = yield* Effect.promise(() => client.pollBrowserLogin(pollCode))
          if (result.ok && result.status === "authenticated") {
            yield* reloadIfAuthenticated(client, result)
            return HttpServerResponse.jsonUnsafe(sanitizeStepResult(result), { status: 200 })
          }
          return HttpServerResponse.jsonUnsafe(result, {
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

    yield* registerMaiDeviceRoutes({ guarded, guardedGet, router })
  }),
)
