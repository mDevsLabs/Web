import { afterEach, describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { MaiAuthClient } from "@mdevs/mai-auth"
import { Layer, Option } from "effect"
import { HttpRouter } from "effect/http"
import { ServerAuth } from "../src/auth"
import { MaiAuthRoutes } from "../src/mai-auth-routes"

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
  return `${header}.${body}.signature-test`
}

describe("routes HTTP /mai-auth/*", () => {
  const tempDirs: string[] = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  function createHarness(options?: { password?: string }) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mai-auth-routes-"))
    tempDirs.push(dir)
    const sessionFilePath = path.join(dir, "session.json")
    const fakeJwt = makeJwt({
      sub: "user_42",
      email: "alice@mai.dev",
      username: "alice",
      tier: "pro",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })

    const fetchImpl = async (url: string | URL | Request, init?: RequestInit) => {
      const target = typeof url === "string" ? url : url.toString()
      if (target.endsWith("/auth/login")) {
        return new Response(JSON.stringify({ status: "verification_required", email: "alice@mai.dev" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      }
      if (target.endsWith("/auth/verify-login")) {
        return new Response(
          JSON.stringify({
            token: fakeJwt,
            tier: "pro",
            email: "alice@mai.dev",
            username: "alice",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        )
      }
      if (target.endsWith("/usage")) {
        const auth = new Headers(init?.headers).get("Authorization")
        if (auth !== `Bearer ${fakeJwt}`) {
          return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 })
        }
        return new Response(
          JSON.stringify({
            email: "alice@mai.dev",
            username: "alice",
            tier: "pro",
            tokensUsed: 12_500,
            limit: 5_000_000,
            resetAt: "2026-12-20T00:00:00.000Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        )
      }
      if (target.endsWith("/auth/logout")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      return new Response("Not Found", { status: 404 })
    }

    const clientFactory = () =>
      new MaiAuthClient({
        apiBase: "https://mai-officiel.vercel.app/api/code",
        sessionFilePath,
        fetchImpl: fetchImpl as typeof fetch,
        env: {},
      })

    const layer = MaiAuthRoutes.layer.pipe(
      Layer.provide(
        ServerAuth.Config.configLayer({
          password: options?.password ? Option.some(options.password) : Option.none(),
        }),
      ),
      Layer.provide(Layer.succeed(MaiAuthRoutes.ClientFactory, clientFactory)),
    )
    const web = HttpRouter.toWebHandler(layer, { disableLogger: true })
    return { web, fakeJwt, sessionFilePath }
  }

  test("statut initial, login OTP complet, quota et logout sans jamais exposer le JWT", async () => {
    const { web, fakeJwt, sessionFilePath } = createHarness()
    try {
      const statusBefore = await web.handler(new Request("http://mai.local/mai-auth/status"))
      expect(statusBefore.status).toBe(200)
      expect(await statusBefore.json()).toMatchObject({
        authenticated: false,
        email: null,
        tier: null,
        source: "none",
      })

      const loginRes = await web.handler(
        new Request("http://mai.local/mai-auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ identifier: "alice@mai.dev", password: "secret" }),
        }),
      )
      expect(loginRes.status).toBe(200)
      expect(await loginRes.json()).toEqual({
        ok: true,
        status: "verification_required",
        email: "alice@mai.dev",
      })

      const verifyRes = await web.handler(
        new Request("http://mai.local/mai-auth/verify-login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: "alice@mai.dev", code: "123456" }),
        }),
      )
      expect(verifyRes.status).toBe(200)
      const verifyBody = await verifyRes.text()
      expect(verifyBody).not.toContain(fakeJwt)
      expect(JSON.parse(verifyBody)).toEqual({
        ok: true,
        status: "authenticated",
        tier: "pro",
        email: "alice@mai.dev",
        username: "alice",
      })
      expect(fs.existsSync(sessionFilePath)).toBe(true)

      const statusAfter = await web.handler(new Request("http://mai.local/mai-auth/status"))
      const statusText = await statusAfter.text()
      expect(statusText).not.toContain(fakeJwt)
      expect(JSON.parse(statusText)).toMatchObject({
        authenticated: true,
        email: "alice@mai.dev",
        username: "alice",
        tier: "pro",
        source: "session",
      })

      const usageRes = await web.handler(new Request("http://mai.local/mai-auth/usage"))
      expect(usageRes.status).toBe(200)
      expect(await usageRes.json()).toMatchObject({
        ok: true,
        tier: "pro",
        tokensUsed: 12_500,
        limit: 5_000_000,
      })

      const logoutRes = await web.handler(new Request("http://mai.local/mai-auth/logout", { method: "POST" }))
      expect(logoutRes.status).toBe(200)
      expect(fs.existsSync(sessionFilePath)).toBe(false)
    } finally {
      await web.dispose()
    }
  })

  test("exige l'authentification Basic lorsque le serveur local a un mot de passe", async () => {
    const { web } = createHarness({ password: "serve-password" })
    try {
      const denied = await web.handler(new Request("http://mai.local/mai-auth/status"))
      expect(denied.status).toBe(401)

      const allowed = await web.handler(
        new Request("http://mai.local/mai-auth/status", {
          headers: { Authorization: `Basic ${btoa("mai:serve-password")}` },
        }),
      )
      expect(allowed.status).toBe(200)
    } finally {
      await web.dispose()
    }
  })

  test("nettoie la session locale si /usage retourne 401 et retourne les erreurs JSON attendues", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mai-auth-err-"))
    tempDirs.push(dir)
    const sessionFilePath = path.join(dir, "session.json")
    const fakeJwt = makeJwt({
      sub: "user_99",
      email: "bob@mai.dev",
      tier: "free",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })

    const fetchImpl = async (url: string | URL | Request) => {
      const target = typeof url === "string" ? url : url.toString()
      if (target.endsWith("/auth/verify-login")) {
        return new Response(JSON.stringify({ token: fakeJwt, tier: "free", email: "bob@mai.dev", username: "bob" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      }
      if (target.endsWith("/usage")) {
        return new Response(JSON.stringify({ code: "invalid_token", message: "Session révoquée." }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        })
      }
      if (target.endsWith("/auth/resend-code")) {
        return new Response(JSON.stringify({ code: "rate_limited", message: "Patientez avant de renvoyer un code." }), {
          status: 429,
          headers: { "Content-Type": "application/json" },
        })
      }
      return new Response("Not Found", { status: 404 })
    }

    const clientFactory = () =>
      new MaiAuthClient({
        apiBase: "https://mai-officiel.vercel.app/api/code",
        sessionFilePath,
        fetchImpl: fetchImpl as typeof fetch,
        env: {},
      })

    const layer = MaiAuthRoutes.layer.pipe(
      Layer.provide(ServerAuth.Config.configLayer({ password: Option.none() })),
      Layer.provide(Layer.succeed(MaiAuthRoutes.ClientFactory, clientFactory)),
    )
    const web = HttpRouter.toWebHandler(layer, { disableLogger: true })
    try {
      await web.handler(
        new Request("http://mai.local/mai-auth/verify-login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: "bob@mai.dev", code: "123456" }),
        }),
      )
      expect(fs.existsSync(sessionFilePath)).toBe(true)

      const usageRes = await web.handler(new Request("http://mai.local/mai-auth/usage"))
      expect(usageRes.status).toBe(401)
      expect(await usageRes.json()).toMatchObject({ ok: false, status: 401, requiresRelogin: true })
      expect(fs.existsSync(sessionFilePath)).toBe(false)

      const statusAfter = await web.handler(new Request("http://mai.local/mai-auth/status"))
      expect(await statusAfter.json()).toMatchObject({ authenticated: false, source: "none" })

      const resendRes = await web.handler(
        new Request("http://mai.local/mai-auth/resend-code", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: "bob@mai.dev", action: "login" }),
        }),
      )
      expect(resendRes.status).toBe(429)
      expect(await resendRes.json()).toMatchObject({ ok: false, status: 429, code: "rate_limited" })
    } finally {
      await web.dispose()
    }
  })

  test("relaye /mai-auth/plugins et /mai-auth/mcp-templates vers mAI Web sans exposer le JWT", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mai-auth-ext-"))
    tempDirs.push(dir)
    const sessionFilePath = path.join(dir, "session.json")
    const fakeJwt = makeJwt({
      sub: "user_77",
      email: "claire@mai.dev",
      username: "claire",
      tier: "pro",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })

    const upstreamCalls: Array<{ path: string; method: string; auth: string | null }> = []
    const fetchImpl = async (url: string | URL | Request, init?: RequestInit) => {
      const target = new URL(typeof url === "string" ? url : url.toString())
      upstreamCalls.push({
        path: `${target.pathname}${target.search}`,
        method: init?.method ?? "GET",
        auth: new Headers(init?.headers).get("Authorization"),
      })
      if (target.pathname.endsWith("/api/code/plugins") && (init?.method ?? "GET") === "GET") {
        return new Response(
          JSON.stringify({
            categories: [{ id: "dev", name: "Développement" }],
            catalog: [{ id: "github", name: "GitHub", installed: false, enabled: false }],
            personal: [],
            vaultConfigured: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        )
      }
      if (target.pathname.endsWith("/api/code/plugins") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            categories: [],
            catalog: [{ id: "github", name: "GitHub", installed: true, enabled: true }],
            personal: [],
            vaultConfigured: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        )
      }
      if (target.pathname.endsWith("/api/code/mcp-templates") && (init?.method ?? "GET") === "GET") {
        return new Response(
          JSON.stringify({
            categories: [{ id: "dev", label: "Dev" }],
            templates: [{ id: "context7", name: "Context7", installed: false, enabled: false }],
            servers: [],
            vaultConfigured: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        )
      }
      // Rafraîchissement du catalogue synchronisé déclenché par
      // `reloadOnSuccess` après chaque mutation (install / PATCH) :
      // `fetchMaiSync` recharge le bundle via GET /api/code/sync.
      if (target.pathname.endsWith("/api/code/sync") && (init?.method ?? "GET") === "GET") {
        return new Response(
          JSON.stringify({
            plugins: [],
            mcpServers: [],
            skills: [],
            endpoints: { pluginsMcpPath: null },
            syncedAt: "2026-12-13T00:00:00.000Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        )
      }
      if (target.pathname.endsWith("/api/code/mcp-templates/srv_1") && init?.method === "PATCH") {
        return new Response(
          JSON.stringify({
            categories: [],
            templates: [],
            servers: [{ id: "srv_1", name: "Context7", isEnabled: false }],
            vaultConfigured: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        )
      }
      return new Response("Not Found", { status: 404 })
    }

    fs.writeFileSync(
      sessionFilePath,
      JSON.stringify({ token: fakeJwt, email: "claire@mai.dev", tier: "pro", updatedAt: "2026-12-12T00:00:00Z" }),
    )

    const clientFactory = () =>
      new MaiAuthClient({
        apiBase: "https://mai-officiel.vercel.app/api/code",
        sessionFilePath,
        fetchImpl: fetchImpl as typeof fetch,
        env: {},
      })

    const layer = MaiAuthRoutes.layer.pipe(
      Layer.provide(ServerAuth.Config.configLayer({ password: Option.none() })),
      Layer.provide(Layer.succeed(MaiAuthRoutes.ClientFactory, clientFactory)),
    )
    const web = HttpRouter.toWebHandler(layer, { disableLogger: true })
    try {
      const listPlugins = await web.handler(new Request("http://mai.local/mai-auth/plugins"))
      expect(listPlugins.status).toBe(200)
      const listJson = (await listPlugins.json()) as Record<string, unknown>
      expect(listJson.ok).toBe(true)
      expect(JSON.stringify(listJson)).not.toContain(fakeJwt)

      const installRes = await web.handler(
        new Request("http://mai.local/mai-auth/plugins", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pluginId: "github" }),
        }),
      )
      expect(installRes.status).toBe(200)

      const listTemplates = await web.handler(new Request("http://mai.local/mai-auth/mcp-templates"))
      expect(listTemplates.status).toBe(200)

      const patchTemplate = await web.handler(
        new Request("http://mai.local/mai-auth/mcp-templates/srv_1", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isEnabled: false }),
        }),
      )
      expect(patchTemplate.status).toBe(200)
      // Après chaque mutation réussie (`reloadOnSuccess`), le relais
      // invalide le cache puis recharge le bundle synchronisé via
      // GET /api/code/sync avant de répondre.
      expect(upstreamCalls).toEqual([
        { path: "/api/code/plugins", method: "GET", auth: `Bearer ${fakeJwt}` },
        { path: "/api/code/plugins", method: "POST", auth: `Bearer ${fakeJwt}` },
        { path: "/api/code/sync", method: "GET", auth: `Bearer ${fakeJwt}` },
        { path: "/api/code/mcp-templates", method: "GET", auth: `Bearer ${fakeJwt}` },
        { path: "/api/code/mcp-templates/srv_1", method: "PATCH", auth: `Bearer ${fakeJwt}` },
        { path: "/api/code/sync", method: "GET", auth: `Bearer ${fakeJwt}` },
      ])
    } finally {
      await web.dispose()
    }
  })

  test("relaye /mai-auth/may/thread et /mai-auth/may/messages avec Bearer + Cookie et body { text }", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mai-auth-routes-"))
    tempDirs.push(tmpDir)
    const sessionFilePath = path.join(tmpDir, "session.json")
    const fakeJwt = makeJwt({
      sub: "usr_42",
      email: "claire@mai.dev",
      tier: "pro",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
    const calls: Array<{ url: string; method: string; auth: string | null; cookie: string | null; body: string }> = []

    const fetchImpl = async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
      const headers = new Headers(init?.headers)
      calls.push({
        url,
        method: init?.method ?? "GET",
        auth: headers.get("authorization"),
        cookie: headers.get("cookie"),
        body: typeof init?.body === "string" ? init.body : "",
      })
      if (url.endsWith("/api/may/thread?limit=20")) {
        return Response.json({
          messages: [{ id: "m1", role: "assistant", parts: [{ type: "text", text: "Bonjour" }] }],
        })
      }
      if (url.endsWith("/api/may/messages")) {
        return Response.json({ ok: true })
      }
      return Response.json({}, { status: 404 })
    }

    fs.writeFileSync(
      sessionFilePath,
      JSON.stringify({ token: fakeJwt, email: "claire@mai.dev", tier: "pro", updatedAt: "2026-12-12T00:00:00Z" }),
    )

    const clientFactory = () =>
      new MaiAuthClient({
        apiBase: "https://mai-officiel.vercel.app/api/code",
        sessionFilePath,
        fetchImpl: fetchImpl as typeof fetch,
        env: {},
      })

    const layer = MaiAuthRoutes.layer.pipe(
      Layer.provide(ServerAuth.Config.configLayer({ password: Option.none() })),
      Layer.provide(Layer.succeed(MaiAuthRoutes.ClientFactory, clientFactory)),
    )
    const web = HttpRouter.toWebHandler(layer, { disableLogger: true })
    try {
      const threadRes = await web.handler(new Request("http://mai.local/mai-auth/may/thread"))
      expect(threadRes.status).toBe(200)
      const threadJson = (await threadRes.json()) as { ok?: boolean; messages?: Array<{ id: string }> }
      expect(threadJson.ok).toBe(true)
      expect(threadJson.messages?.[0]?.id).toBe("m1")
      expect(JSON.stringify(threadJson)).not.toContain(fakeJwt)

      const postRes = await web.handler(
        new Request("http://mai.local/mai-auth/may/messages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: "Salut May" }),
        }),
      )
      expect(postRes.status).toBe(200)

      expect(calls).toHaveLength(2)
      expect(calls[0]?.url).toBe("https://mai-officiel.vercel.app/api/may/thread?limit=20")
      expect(calls[0]?.auth).toBe(`Bearer ${fakeJwt}`)
      expect(calls[0]?.cookie).toContain(`__Host-mai_session_token=${fakeJwt}`)
      expect(calls[0]?.cookie).toContain(`mai_session_token=${fakeJwt}`)
      expect(calls[1]?.url).toBe("https://mai-officiel.vercel.app/api/may/messages")
      expect(calls[1]?.method).toBe("POST")
      expect(calls[1]?.auth).toBe(`Bearer ${fakeJwt}`)
      expect(calls[1]?.cookie).toContain(`__Host-mai_session_token=${fakeJwt}`)
      expect(JSON.parse(calls[1]?.body ?? "{}")).toEqual({ text: "Salut May" })
    } finally {
      await web.dispose()
    }
  })
})
