export * as MaiAuthRoutes from "./mai-auth-routes"

import {
  MaiAuthClient,
  type MaiAuthStepResult,
  readSessionTokenFromHandoff,
  sanitizeThirdPartyProviderEnv,
} from "@mdevs/mai-auth"
import { Context, Effect } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { ServerAuth } from "./auth"
import { authorizedRequest, unauthorizedResponse } from "./middleware/authorization"

/**
 * Fabrique injectable pour `MaiAuthClient` (permet de mocker les appels
 * réseau mAI dans les tests unitaires sans dépendre d'Internet).
 */
export const ClientFactory = Context.Reference<() => MaiAuthClient>(
  "@mdevs/mai-server/MaiAuthClientFactory",
  { defaultValue: () => () => new MaiAuthClient() },
)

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
      run: (client: MaiAuthClient, body: Record<string, unknown>) => Effect.Effect<HttpServerResponse.HttpServerResponse>,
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

    const guardedGet = (run: (client: MaiAuthClient) => Effect.Effect<HttpServerResponse.HttpServerResponse>) =>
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
  }),
)
