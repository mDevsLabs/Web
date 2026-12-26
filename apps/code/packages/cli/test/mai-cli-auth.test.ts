import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { resolveMaiSessionFilePath, writeStoredMaiSession } from "@mdevs/mai-auth"
import { requiresCliMaiAuthentication } from "../src/commands/handlers/auth/mai-cli-client"
import { MAI_CODE_VERSION } from "../src/version"

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
  return `${header}.${body}.signature-test`
}

async function runCli(
  args: string[],
  env: Record<string, string | undefined>,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  // Neutralise FORCE_COLOR hérité pour obtenir une sortie texte brute sans codes ANSI ni avertissement Node.
  const childEnv: Record<string, string | undefined> = {
    ...process.env,
    NO_COLOR: "1",
    ...env,
  }
  delete childEnv.FORCE_COLOR
  const proc = Bun.spawn([process.execPath, "run", "src/index.ts", ...args], {
    cwd: path.join(import.meta.dir, ".."),
    env: childEnv,
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return { exitCode, stdout, stderr }
}

describe("mAI CLI — single login, mandatory launch auth, JWT handoff, quota, /update & mAI models", () => {
  let prevNoProxy: string | undefined
  let prevNoProxyLower: string | undefined

  beforeAll(() => {
    prevNoProxy = process.env.NO_PROXY
    prevNoProxyLower = process.env.no_proxy
    process.env.NO_PROXY = "127.0.0.1,localhost,::1"
    process.env.no_proxy = "127.0.0.1,localhost,::1"
  })

  afterAll(() => {
    if (prevNoProxy === undefined) delete process.env.NO_PROXY
    else process.env.NO_PROXY = prevNoProxy
    if (prevNoProxyLower === undefined) delete process.env.no_proxy
    else process.env.no_proxy = prevNoProxyLower
  })

  test("requiresCliMaiAuthentication allows UI launches without auth and gates headless run", () => {
    expect(requiresCliMaiAuthentication([])).toBe(false)
    expect(requiresCliMaiAuthentication(["."])).toBe(false)
    expect(requiresCliMaiAuthentication(["-p", "hello"])).toBe(false)
    expect(requiresCliMaiAuthentication(["run", "hello"])).toBe(true)
    expect(requiresCliMaiAuthentication(["serve"])).toBe(false)
    expect(requiresCliMaiAuthentication(["attach", "http://127.0.0.1:4096"])).toBe(false)
    expect(requiresCliMaiAuthentication(["serve", "--service"])).toBe(false)
    expect(requiresCliMaiAuthentication(["acp", "--login"])).toBe(false)
    expect(requiresCliMaiAuthentication(["acp"])).toBe(false)
    expect(requiresCliMaiAuthentication(["mini"])).toBe(false)
    expect(requiresCliMaiAuthentication(["--help"])).toBe(false)
    expect(requiresCliMaiAuthentication(["--version"])).toBe(false)
    expect(requiresCliMaiAuthentication(["login"])).toBe(false)
    expect(requiresCliMaiAuthentication(["register"])).toBe(false)
    expect(requiresCliMaiAuthentication(["logout"])).toBe(false)
    expect(requiresCliMaiAuthentication(["whoami"])).toBe(false)
    expect(requiresCliMaiAuthentication(["usage"])).toBe(false)
    expect(requiresCliMaiAuthentication(["models", "--format", "json"])).toBe(false)
    expect(requiresCliMaiAuthentication(["update"])).toBe(false)
    expect(requiresCliMaiAuthentication(["upgrade"])).toBe(false)
  })

  test("refuses headless `mai run` without a valid mAI session", async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "mai-cli-auth-gate-"))
    try {
      const env = {
        XDG_CONFIG_HOME: path.join(tmp, "config"),
        XDG_DATA_HOME: path.join(tmp, "data"),
        XDG_STATE_HOME: path.join(tmp, "state"),
        HOME: tmp,
      }

      const runRes = await runCli(["run", "echo"], env)
      expect(runRes.exitCode).toBe(1)
      expect(`${runRes.stdout}${runRes.stderr}`).toContain("Authentification mAI requise")

      const expiredJwt = makeJwt({
        sub: "user_expired",
        email: "old@mai.fr",
        exp: Math.floor(Date.now() / 1000) - 120,
      })
      const expiredRes = await runCli(["run", "echo"], {
        ...env,
        MAI_SESSION_TOKEN: expiredJwt,
      })
      expect(expiredRes.exitCode).toBe(1)
      expect(`${expiredRes.stdout}${expiredRes.stderr}`).toContain("Authentification mAI requise")
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }, 30_000)

  test("mai --version prints dynamic version from package.json", async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "mai-cli-version-"))
    try {
      const res = await runCli(["--version"], {
        HOME: tmp,
        XDG_CONFIG_HOME: path.join(tmp, "config"),
        XDG_DATA_HOME: path.join(tmp, "data"),
        XDG_STATE_HOME: path.join(tmp, "state"),
      })
      expect(res.exitCode).toBe(0)
      expect(res.stdout.trim()).toBe(`mai v${MAI_CODE_VERSION}`)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }, 20_000)

  test("mai models offline exposes no models when not signed in", async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "mai-cli-offline-"))
    try {
      const result = await runCli(["models", "--format", "json"], {
        XDG_CONFIG_HOME: path.join(tmp, "config"),
        XDG_DATA_HOME: path.join(tmp, "data"),
        XDG_STATE_HOME: path.join(tmp, "state"),
        HOME: tmp,
        OPENAI_API_KEY: "sk-tiers-interdit",
        ANTHROPIC_API_KEY: "sk-ant-tiers-interdit",
      })
      expect(result.exitCode).toBe(0)
      const data = JSON.parse(result.stdout) as {
        provider: string
        fromFallback: boolean
        models: Array<{ id: string }>
      }
      expect(data.provider).toBe("mai")
      expect(data.fromFallback).toBe(false)
      expect(data.models).toEqual([])
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }, 30_000)

  test("handoff --mai-session-token-file + whoami/usage/models/logout work without exposing JWT", async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "mai-cli-live-"))
    const jwt = makeJwt({
      sub: "user_42",
      email: "alice@mai.fr",
      username: "alice_dev",
      tier: "pro",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
    let logoutCalled = false

    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch(req) {
        const url = new URL(req.url)
        const auth = req.headers.get("authorization")
        if (url.pathname === "/api/code/usage") {
          if (auth !== `Bearer ${jwt}`) {
            return Response.json({ error: "Session expirée" }, { status: 401 })
          }
          return Response.json({
            email: "alice@mai.fr",
            username: "alice_dev",
            tier: "pro",
            tokensUsed: 120000,
            limit: 10000000,
            resetAt: "2026-12-20T00:00:00Z",
          })
        }
        if (url.pathname === "/api/code/v1/models") {
          return Response.json({
            data: [
              { id: "mai-2", name: "mAI 2", maxContext: 128000, maxOutput: 16384, reasoning: true, toolcall: true },
              {
                id: "mai-2.5-apex",
                name: "mAI 2.5 Apex",
                maxContext: 200000,
                maxOutput: 32768,
                reasoning: true,
                toolcall: true,
              },
            ],
          })
        }
        if (url.pathname === "/api/code/auth/logout" && req.method === "POST") {
          logoutCalled = true
          return Response.json({ ok: true })
        }
        return new Response("Not found", { status: 404 })
      },
    })

    try {
      const tokenFile = path.join(tmp, "handoff.token")
      writeFileSync(tokenFile, jwt, { mode: 0o600 })
      const env = {
        HOME: tmp,
        XDG_CONFIG_HOME: path.join(tmp, "config"),
        XDG_DATA_HOME: path.join(tmp, "data"),
        XDG_STATE_HOME: path.join(tmp, "state"),
        MAI_CODE_API_BASE: `http://127.0.0.1:${server.port}/api/code`,
        NO_PROXY: "127.0.0.1,localhost,::1",
        no_proxy: "127.0.0.1,localhost,::1",
        OPENAI_API_KEY: "sk-interdit",
      }

      const modelsRes = await runCli(["--mai-session-token-file=" + tokenFile, "models", "--format", "json"], env)
      expect(modelsRes.exitCode).toBe(0)
      expect(modelsRes.stdout).not.toContain(jwt)
      const modelsPayload = JSON.parse(modelsRes.stdout) as { models: Array<{ id: string }>; fromFallback: boolean }
      expect(modelsPayload.fromFallback).toBe(false)
      expect(modelsPayload.models.map((m) => m.id)).toEqual(["mai/mai-2", "mai/mai-2.5-apex"])

      writeStoredMaiSession(
        { token: jwt, email: "alice@mai.fr", username: "alice_dev", tier: "pro", updatedAt: new Date().toISOString() },
        { env },
      )
      const sessionPath = resolveMaiSessionFilePath(env)
      expect(existsSync(sessionPath)).toBe(true)

      const whoamiRes = await runCli(["whoami", "--format", "json"], env)
      expect(whoamiRes.exitCode).toBe(0)
      expect(whoamiRes.stdout).not.toContain(jwt)
      expect(JSON.parse(whoamiRes.stdout)).toMatchObject({
        authenticated: true,
        email: "alice@mai.fr",
        username: "alice_dev",
        tier: "pro",
      })

      const usageRes = await runCli(["usage"], env)
      expect(usageRes.exitCode).toBe(0)
      expect(usageRes.stdout).not.toContain(jwt)
      expect(usageRes.stdout).toContain("Forfait : Pro")
      expect(usageRes.stdout).toContain("Utilisation de l’IA (Forfait Pro) : [░░░░░░░░░░░░] 1 %")
      expect(usageRes.stdout).not.toContain("jetons")
      expect(usageRes.stdout).not.toContain("req")
      expect(usageRes.stdout).not.toContain("fichier")
      expect(usageRes.stdout).toContain("Réinitialisation hebdomadaire : 2026-12-20T00:00:00Z")

      const logoutRes = await runCli(["logout"], env)
      expect(logoutRes.exitCode).toBe(0)
      expect(logoutRes.stdout).toContain("Déconnecté de mAI")
      expect(logoutCalled).toBe(true)
      expect(existsSync(sessionPath)).toBe(false)
    } finally {
      server.stop(true)
      rmSync(tmp, { recursive: true, force: true })
    }
  }, 45_000)

  test("usage on rejected 401 session clears local session and prompts mai login", async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "mai-cli-401-"))
    const jwt = makeJwt({
      sub: "user_99",
      email: "bob@mai.fr",
      tier: "free",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch() {
        return Response.json({ error: "Token revoked" }, { status: 401 })
      },
    })
    try {
      const env = {
        HOME: tmp,
        XDG_CONFIG_HOME: path.join(tmp, "config"),
        XDG_DATA_HOME: path.join(tmp, "data"),
        XDG_STATE_HOME: path.join(tmp, "state"),
        MAI_CODE_API_BASE: `http://127.0.0.1:${server.port}/api/code`,
        NO_PROXY: "127.0.0.1,localhost,::1",
        no_proxy: "127.0.0.1,localhost,::1",
      }
      writeStoredMaiSession(
        { token: jwt, email: "bob@mai.fr", tier: "free", updatedAt: new Date().toISOString() },
        { env },
      )
      const sessionPath = resolveMaiSessionFilePath(env)
      expect(existsSync(sessionPath)).toBe(true)

      const res = await runCli(["usage"], env)
      expect(res.exitCode).toBe(1)
      expect(res.stdout).toContain("mai login")
      expect(res.stdout).not.toContain(jwt)
      expect(existsSync(sessionPath)).toBe(false)
    } finally {
      server.stop(true)
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  test("whoami, auth list et models en cache fonctionnent sans dépendre du site", async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "mai-cli-offline-"))
    const jwt = makeJwt({
      sub: "user_offline_1",
      email: "offline@mai.fr",
      username: "offline_dev",
      tier: "pro",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
    let siteRequests = 0
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch(req) {
        siteRequests += 1
        const url = new URL(req.url)
        if (url.pathname === "/api/code/v1/models") {
          return Response.json({
            data: [
              {
                id: "mai-2.5-apex",
                name: "mAI 2.5 Apex",
                ownedBy: "mai",
                maxContext: 512000,
                maxOutput: 64000,
                reasoning: true,
                toolcall: true,
                vision: true,
              },
            ],
          })
        }
        return Response.json({ error: "unexpected site request" }, { status: 500 })
      },
    })
    try {
      const env = {
        HOME: tmp,
        XDG_CONFIG_HOME: path.join(tmp, "config"),
        XDG_DATA_HOME: path.join(tmp, "data"),
        XDG_STATE_HOME: path.join(tmp, "state"),
        MAI_CODE_API_BASE: `http://127.0.0.1:${server.port}/api/code`,
        NO_PROXY: "127.0.0.1,localhost,::1",
        no_proxy: "127.0.0.1,localhost,::1",
      }
      writeStoredMaiSession(
        {
          token: jwt,
          email: "offline@mai.fr",
          username: "offline_dev",
          tier: "pro",
          updatedAt: new Date().toISOString(),
        },
        { env },
      )

      // 1. whoami et auth list n'appellent jamais le site.
      const whoamiRes = await runCli(["whoami", "--format", "json"], env)
      expect(whoamiRes.exitCode).toBe(0)
      expect(JSON.parse(whoamiRes.stdout)).toMatchObject({
        authenticated: true,
        email: "offline@mai.fr",
        username: "offline_dev",
        tier: "pro",
        source: "session",
      })

      const authListRes = await runCli(["auth", "list", "--format", "json"], env)
      expect(authListRes.exitCode).toBe(0)
      expect(JSON.parse(authListRes.stdout)).toMatchObject({
        authenticated: true,
        provider: "mai",
        email: "offline@mai.fr",
        tier: "pro",
      })
      expect(siteRequests).toBe(0)

      // 2. Premier appel à `mai models` remplit le cache disque local.
      const firstModels = await runCli(["models"], env)
      expect(firstModels.exitCode).toBe(0)
      expect(firstModels.stdout).toContain("mai/mai-2.5-apex")
      expect(siteRequests).toBe(1)

      // 3. Arrêt complet du site : `whoami`, `auth list` et `models` (cache) continuent à fonctionner.
      server.stop(true)
      const offlineModels = await runCli(["models"], { ...env, MAI_CODE_OFFLINE: "1" })
      expect(offlineModels.exitCode).toBe(0)
      expect(offlineModels.stdout).toContain("mai/mai-2.5-apex")
      expect(siteRequests).toBe(1)
    } finally {
      server.stop(true)
      rmSync(tmp, { recursive: true, force: true })
    }
  }, 45_000)
})
