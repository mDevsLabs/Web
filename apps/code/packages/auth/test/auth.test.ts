import { afterEach, describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE,
  DEFAULT_MAI_CODE_API_BASE,
  DEFAULT_MAI_MODELS,
  DEFAULT_MAI_MODEL_ID,
  MaiAuthClient,
  clearStoredMaiDevApiConfig,
  clearStoredMaiSession,
  describeMaiCodeApiBase,
  fetchMaiModels,
  fetchMaiSync,
  formatMaiHttpError,
  getMaiCodeApiBase,
  getMaiCodeApiBaseCandidates,
  getMaiCodeApiV1Base,
  isInsecureRemoteApiBase,
  isMaiCodeDevApiOverrideAllowed,
  parseMaiCodeApiBaseInput,
  readSessionTokenFromHandoff,
  readStoredMaiDevApiConfig,
  resolveMaiCacheFilePath,
  resolveMaiDevApiConfigPath,
  resolveMaiSyncEndpoint,
  sanitizeThirdPartyProviderEnv,
  shouldRestartLocalServiceForDevApiChange,
  validateMaiSessionToken,
  writeStoredMaiDevApiConfig,
} from "../src/index.js"

const tempDirs: string[] = []

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
  return `${header}.${body}.signature`
}

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mai-auth-test-"))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe("@mdevs/mai-auth", () => {
  test("résout la base API Next.js mAI et rejette toute ancienne URL Val Town", () => {
    expect(getMaiCodeApiBase({})).toBe(DEFAULT_MAI_CODE_API_BASE)
    expect(getMaiCodeApiV1Base({})).toBe(`${DEFAULT_MAI_CODE_API_BASE}/v1`)
    expect(getMaiCodeApiBase({ MAI_CODE_API_BASE: "https://mai.example.test/api/code/" })).toBe(
      DEFAULT_MAI_CODE_API_BASE,
    )
    expect(
      getMaiCodeApiBase({
        MAI_CODE_API_BASE: "https://mai.example.test/api/code/",
        MAI_CODE_ALLOW_CUSTOM_API_ORIGIN: "1",
      }),
    ).toBe("https://mai.example.test/api/code")
    expect(
      getMaiCodeApiBase({
        MAI_API_BASE: "https://mai.example.test",
        MAI_CODE_ALLOW_CUSTOM_API_ORIGIN: "1",
      }),
    ).toBe("https://mai.example.test/api/code")
  })

  test("valide le JWT et lit le handoff par fichier 0600 ou env", () => {
    const futureExp = Math.floor(Date.now() / 1000) + 3600
    const pastExp = Math.floor(Date.now() / 1000) - 60
    const validJwt = makeJwt({ sub: "user_1", email: "dev@mai.fr", tier: "Pro", exp: futureExp })
    const expiredJwt = makeJwt({ sub: "user_1", exp: pastExp })

    expect(validateMaiSessionToken(validJwt).valid).toBe(true)
    expect(validateMaiSessionToken(expiredJwt)).toMatchObject({ valid: false, reason: "expired" })
    expect(validateMaiSessionToken("not-a-jwt")).toMatchObject({ valid: false, reason: "malformed" })

    const dir = makeTempDir()
    const tokenFile = path.join(dir, "handoff.jwt")
    fs.writeFileSync(tokenFile, validJwt, { mode: 0o600 })

    const fromFile = readSessionTokenFromHandoff({
      argv: [`--mai-session-token-file=${tokenFile}`],
      env: {},
    })
    expect(fromFile.valid).toBe(true)
    expect(fromFile.token).toBe(validJwt)
  })

  test("nettoie les clés fournisseurs tierces de l'environnement", () => {
    const legacyKey = ["OPEN", "CODE_API_KEY"].join("")
    const env: Record<string, string | undefined> = {
      OPENAI_API_KEY: "sk-openai",
      ANTHROPIC_API_KEY: "sk-ant",
      OPENROUTER_API_KEY: "sk-or",
      GEMINI_API_KEY: "gem",
      [legacyKey]: "oc",
      MAI_SESSION_TOKEN: "keep-me",
      MAI_CODE_API_BASE: "https://mai-officiel.vercel.app/api/code",
      PATH: "/usr/bin",
    }

    const removed = sanitizeThirdPartyProviderEnv(env)
    expect(removed).toEqual(["ANTHROPIC_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY", legacyKey, "OPENROUTER_API_KEY"])
    expect(env.MAI_SESSION_TOKEN).toBe("keep-me")
    expect(env.MAI_CODE_API_BASE).toBe("https://mai-officiel.vercel.app/api/code")
    expect(env.OPENAI_API_KEY).toBeUndefined()
  })

  test("gère le flux OTP, le stockage 0600, l'usage et la déconnexion", async () => {
    const dir = makeTempDir()
    const sessionFilePath = path.join(dir, "nested", "session.json")
    const validJwt = makeJwt({
      sub: "user_42",
      email: "ada@mai.fr",
      tier: "Pro",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })

    const calls: string[] = []
    const fetchMock = async (input: string | Request | URL) => {
      const url = String(input)
      calls.push(url)
      if (url.endsWith("/auth/login")) {
        return new Response(JSON.stringify({ ok: true, status: "verification_required", email: "ada@mai.fr" }), {
          status: 200,
        })
      }
      if (url.endsWith("/auth/verify-login")) {
        return new Response(
          JSON.stringify({ ok: true, status: "authenticated", token: validJwt, tier: "Pro", email: "ada@mai.fr" }),
          { status: 200 },
        )
      }
      if (url.endsWith("/usage")) {
        return new Response(
          JSON.stringify({
            email: "ada@mai.fr",
            tier: "Pro",
            tokensUsed: 1200,
            limit: 500000,
            resetAt: "2026-12-20T00:00:00Z",
          }),
          { status: 200 },
        )
      }
      if (url.endsWith("/auth/logout")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      return new Response("Not Found", { status: 404 })
    }

    const client = new MaiAuthClient({
      apiBase: "https://mai.test/api/code",
      sessionFilePath,
      fetchImpl: fetchMock,
    })

    const step1 = await client.login("ada@mai.fr", "secret")
    expect(step1).toMatchObject({ ok: true, status: "verification_required", email: "ada@mai.fr" })

    const step2 = await client.verifyLogin("ada@mai.fr", "123456")
    expect(step2).toMatchObject({ ok: true, status: "authenticated", tier: "Pro" })

    const stat = fs.statSync(sessionFilePath)
    if (process.platform !== "win32") {
      expect(stat.mode & 0o777).toBe(0o600)
    }
    expect(client.readSession()?.token).toBe(validJwt)

    const usage = await client.fetchUsage()
    expect(usage).toMatchObject({ ok: true, tier: "Pro", tokensUsed: 1200, limit: 500000 })

    await client.logout()
    expect(client.readSession()).toBeNull()
    expect(calls.some((u) => u.endsWith("/auth/logout"))).toBe(true)
  })

  test("synchronise les modèles et bascule sur le repli hors-ligne si indisponible", async () => {
    expect(DEFAULT_MAI_MODEL_ID).toBe("mai-3-omni")
    expect(DEFAULT_MAI_MODELS.map((m) => m.id)).toEqual([
      "mai-3-omni",
      "mai-3-omni-oss",
      "mai-2",
      "mai-2-mini",
      "mai-2.5-omni",
    ])

    const emptyOffline = await fetchMaiModels("", {
      apiV1Base: "https://mai.test/api/code/v1",
      fetchImpl: async () => {
        throw new Error("should not fetch")
      },
    })
    expect(emptyOffline.ok).toBe(false)
    expect(emptyOffline.models).toEqual([])
    expect(emptyOffline.fromFallback).toBe(false)

    const offline = await fetchMaiModels("token.valid.sig", {
      apiV1Base: "https://mai.test/api/code/v1",
      fetchImpl: async () => {
        throw new Error("offline")
      },
    })
    expect(offline.fromFallback).toBe(true)
    expect(offline.models.map((m) => m.id)).toEqual([
      "mai-3-omni",
      "mai-3-omni-oss",
      "mai-2",
      "mai-2-mini",
      "mai-2.5-omni",
    ])

    const rejected = await fetchMaiModels("token.valid.sig", {
      apiV1Base: "https://mai.test/api/code/v1",
      fetchImpl: async () => new Response(JSON.stringify({ code: "invalid_token" }), { status: 401 }),
    })
    expect(rejected.ok).toBe(false)
    expect(rejected.requiresRelogin).toBe(true)
    expect(rejected.models).toEqual([])
  })

  test("traduit 401, 403 et 429 en messages français sans repli tiers", async () => {
    const e401 = formatMaiHttpError(401, {})
    expect(e401.requiresRelogin).toBe(true)
    expect(e401.message).toContain("expiré")

    const authProxy401 = formatMaiHttpError(
      401,
      { code: "auth_required", message: "Votre session a expiré. Veuillez vous reconnecter à mAI." },
      "Identifiants mAI invalides.",
      { context: "auth" },
    )
    expect(authProxy401.requiresRelogin).toBe(false)
    expect(authProxy401.code).toBe("auth_required")
    expect(authProxy401.message).toContain("/api/code")
    expect(authProxy401.message).not.toContain("Votre session a expiré")

    const dir = makeTempDir()
    const client = new MaiAuthClient({
      apiBase: "https://mai.test/api/code",
      sessionFilePath: path.join(dir, "session.json"),
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            code: "auth_required",
            message: "Votre session a expiré. Veuillez vous reconnecter à mAI.",
          }),
          { status: 401, headers: { "Content-Type": "application/json" } },
        ),
    })
    const loginBlocked = await client.login("alice@mai.fr", "secret")
    expect(loginBlocked.ok).toBe(false)
    if (!loginBlocked.ok) {
      expect(loginBlocked.message).toContain("/api/code")
      expect(loginBlocked.message).not.toContain("Votre session a expiré")
    }

    const htmlClient = new MaiAuthClient({
      apiBase: "https://mai.test/api/code",
      sessionFilePath: path.join(dir, "session2.json"),
      fetchImpl: async () =>
        new Response("<html>Login</html>", { status: 200, headers: { "Content-Type": "text/html" } }),
    })
    const htmlLogin = await htmlClient.login("alice@mai.fr", "secret")
    expect(htmlLogin.ok).toBe(false)

    const e403 = formatMaiHttpError(403, {})
    expect(e403.message).toContain("forfait")

    const e429 = formatMaiHttpError(429, { code: "quota_exceeded", resetAt: "2026-12-20T00:00:00Z" })
    expect(e429.quotaExhausted).toBe(true)
    expect(e429.message).toContain("Quota hebdomadaire")
  })

  test("synchronise les extensions Web via /sync et résout les points de terminaison", async () => {
    expect(resolveMaiSyncEndpoint("/api/code/mcp/plugins", "https://mai.test/api/code")).toBe(
      "https://mai.test/api/code/mcp/plugins",
    )
    expect(() => resolveMaiSyncEndpoint("https://custom.test/mcp", "https://mai.test/api/code")).toThrow(
      /Origine sync refusée/,
    )
    expect(resolveMaiSyncEndpoint("https://mai.test/api/code/mcp/plugins", "https://mai.test/api/code")).toBe(
      "https://mai.test/api/code/mcp/plugins",
    )

    const unauth = await fetchMaiSync("bad-token", {
      apiBase: "https://mai.test/api/code",
      fetchImpl: async () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
    })
    expect(unauth).toMatchObject({ ok: false, requiresRelogin: true })

    let sentAuth = ""
    const ok = await fetchMaiSync("tok-sync", {
      apiBase: "https://mai.test/api/code",
      fetchImpl: async (_url, init) => {
        sentAuth = new Headers(init?.headers).get("authorization") ?? ""
        return Response.json({
          syncedAt: "2026-12-12T10:00:00.000Z",
          endpoints: { pluginsMcpPath: "/api/code/mcp/plugins" },
          plugins: [
            {
              id: "weather",
              kind: "builtin",
              name: "Météo",
              description: "Météo",
              category: "meteo",
              mcpTarget: "plugins",
              toolIds: ["get_weather"],
            },
          ],
          mcpServers: [],
          skills: [],
        })
      },
    })
    expect(sentAuth).toBe("Bearer tok-sync")
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.bundle.plugins).toHaveLength(1)
    }
  })

  test("met en cache disque 0600 les modèles et la sync, sert hors ligne et purge sur 401/déconnexion", async () => {
    const dir = makeTempDir()
    const env: Record<string, string | undefined> = {
      HOME: dir,
      XDG_DATA_HOME: path.join(dir, "data"),
    }
    const jwt = makeJwt({
      sub: "user_cache_1",
      email: "cache@mai.fr",
      tier: "pro",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })

    let modelCalls = 0
    const customModels = [
      {
        id: "mai-2.5-apex",
        name: "mAI 2.5 Apex",
        ownedBy: "mai",
        maxContext: 512_000,
        maxOutput: 64_000,
        reasoning: true,
        toolcall: true,
        vision: true,
        minTier: "pro",
      },
    ]

    const firstModels = await fetchMaiModels(jwt, {
      apiV1Base: "https://mai.test/api/code/v1",
      cache: true,
      env,
      fetchImpl: async () => {
        modelCalls += 1
        return Response.json({ data: customModels })
      },
    })
    expect(firstModels.ok).toBe(true)
    expect(firstModels.fromCache).toBe(false)
    expect(firstModels.models.map((m) => m.id)).toEqual(["mai-2.5-apex"])
    expect(modelCalls).toBe(1)

    const modelsCachePath = resolveMaiCacheFilePath("models", { env })
    expect(fs.existsSync(modelsCachePath)).toBe(true)
    if (process.platform !== "win32") {
      expect(fs.statSync(modelsCachePath).mode & 0o777).toBe(0o600)
    }

    // Dans la fenêtre TTL, aucun appel réseau n'est émis vers le site.
    const cachedModels = await fetchMaiModels(jwt, {
      apiV1Base: "https://mai.test/api/code/v1",
      cache: true,
      env,
      fetchImpl: async () => {
        throw new Error("should not call network when cache is fresh")
      },
    })
    expect(cachedModels.ok).toBe(true)
    expect(cachedModels.fromCache).toBe(true)
    expect(cachedModels.models.map((m) => m.id)).toEqual(["mai-2.5-apex"])

    // En mode hors-ligne ou erreur réseau avec cache expiré, le cache est conservé au lieu du repli minimal.
    const staleOfflineModels = await fetchMaiModels(jwt, {
      apiV1Base: "https://mai.test/api/code/v1",
      cache: { ttlMs: 0 },
      env: { ...env, MAI_CODE_OFFLINE: "1" },
      fetchImpl: async () => {
        throw new Error("offline mode should skip fetch")
      },
    })
    expect(staleOfflineModels.ok).toBe(true)
    expect(staleOfflineModels.fromCache).toBe(true)
    expect(staleOfflineModels.models.map((m) => m.id)).toEqual(["mai-2.5-apex"])

    // Cache /sync + purge 401
    let syncCalls = 0
    const syncRes = await fetchMaiSync(jwt, {
      apiBase: "https://mai.test/api/code",
      cache: true,
      env,
      fetchImpl: async () => {
        syncCalls += 1
        return Response.json({
          syncedAt: "2026-12-12T10:00:00.000Z",
          endpoints: { pluginsMcpPath: "/api/code/mcp/plugins" },
          plugins: [],
          mcpServers: [],
          skills: [
            {
              id: "sk-cache",
              name: "Cache",
              slug: "mai-cache",
              description: "Skill en cache",
              tools: [],
              markdown: "# Cache",
              updatedAt: "2026-12-12T10:00:00.000Z",
            },
          ],
        })
      },
    })
    expect(syncRes.ok).toBe(true)
    expect(syncCalls).toBe(1)

    const cachedSync = await fetchMaiSync(jwt, {
      apiBase: "https://mai.test/api/code",
      cache: true,
      env,
      fetchImpl: async () => {
        throw new Error("should not hit network while sync cache is fresh")
      },
    })
    expect(cachedSync.ok).toBe(true)
    if (cachedSync.ok) {
      expect(cachedSync.bundle.skills.map((s) => s.slug)).toEqual(["mai-cache"])
    }

    // MAI_CODE_OFFLINE empêche aussi fetchUsage de contacter le site.
    const offlineClient = new MaiAuthClient({
      apiBase: "https://mai.test/api/code",
      env: { ...env, MAI_CODE_OFFLINE: "1" },
      fetchImpl: async () => {
        throw new Error("should not fetch usage when offline")
      },
    })
    const offlineUsage = await offlineClient.fetchUsage(jwt)
    expect(offlineUsage).toMatchObject({ ok: false, code: "offline", requiresRelogin: false })

    // Un 401 supprime le cache des modèles pour cet utilisateur.
    const revokedModels = await fetchMaiModels(jwt, {
      apiV1Base: "https://mai.test/api/code/v1",
      cache: { ttlMs: 0 },
      refresh: true,
      env,
      fetchImpl: async () => new Response(JSON.stringify({ code: "invalid_token" }), { status: 401 }),
    })
    expect(revokedModels.ok).toBe(false)
    expect(revokedModels.requiresRelogin).toBe(true)
    expect(fs.existsSync(modelsCachePath)).toBe(false)

    // clearStoredMaiSession supprime aussi les caches restants.
    expect(fs.existsSync(resolveMaiCacheFilePath("sync", { env }))).toBe(true)
    clearStoredMaiSession({ env })
    expect(fs.existsSync(resolveMaiCacheFilePath("sync", { env }))).toBe(false)
  })

  test("valide et persiste le lien d'API dev uniquement en mode local, avec priorité aux variables d'env", () => {
    const dir = makeTempDir()
    const devEnv: Record<string, string | undefined> = {
      HOME: dir,
      XDG_DATA_HOME: path.join(dir, "data"),
      MAI_CODE_LOCAL: "1",
      MAI_CODE_CHANNEL: "local",
    }
    const prodEnv: Record<string, string | undefined> = {
      HOME: dir,
      XDG_DATA_HOME: path.join(dir, "data"),
      MAI_CODE_LOCAL: "0",
      MAI_CODE_CHANNEL: "latest",
    }

    expect(parseMaiCodeApiBaseInput("prod")).toEqual({
      ok: true,
      apiBase: DEFAULT_MAI_CODE_API_BASE,
      preset: "prod",
    })
    expect(parseMaiCodeApiBaseInput("local")).toEqual({
      ok: true,
      apiBase: DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE,
      preset: "local",
    })
    expect(parseMaiCodeApiBaseInput("https://preview.example.test/")).toEqual({
      ok: true,
      apiBase: "https://preview.example.test/api/code",
      preset: "custom",
    })
    expect(parseMaiCodeApiBaseInput("ftp://example.test").ok).toBe(false)
    expect(parseMaiCodeApiBaseInput("https://user:pass@example.test").ok).toBe(false)
    expect(parseMaiCodeApiBaseInput("https://example.test?foo=bar").ok).toBe(false)
    expect(parseMaiCodeApiBaseInput("https://example.test#frag").ok).toBe(false)
    expect(parseMaiCodeApiBaseInput("not-a-url").ok).toBe(false)

    expect(isInsecureRemoteApiBase("http://127.0.0.1:3000/api/code")).toBe(false)
    expect(isInsecureRemoteApiBase("http://localhost:3000/api/code")).toBe(false)
    expect(isInsecureRemoteApiBase("http://192.168.1.10:3000/api/code")).toBe(true)
    expect(isInsecureRemoteApiBase("https://preview.example.test/api/code")).toBe(false)

    // Avant toute écriture, reset ne crée aucun fichier et la source reste default.
    expect(clearStoredMaiDevApiConfig(devEnv)).toBe(false)
    expect(describeMaiCodeApiBase(devEnv)).toMatchObject({
      apiBase: DEFAULT_MAI_CODE_API_BASE,
      source: "default",
      stored: null,
    })

    // Sélection persistée : mode 0600, lue en local sans repli silencieux.
    const saved = writeStoredMaiDevApiConfig("local", devEnv)
    expect(saved.apiBase).toBe(DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE)
    expect(saved.preset).toBe("local")

    const configPath = resolveMaiDevApiConfigPath(devEnv)
    expect(fs.existsSync(configPath)).toBe(true)
    if (process.platform !== "win32") {
      expect(fs.statSync(configPath).mode & 0o777).toBe(0o600)
    }

    expect(getMaiCodeApiBase(devEnv)).toBe(DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE)
    expect(getMaiCodeApiV1Base(devEnv)).toBe(`${DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE}/v1`)
    expect(getMaiCodeApiBaseCandidates(devEnv)).toEqual([DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE])
    expect(describeMaiCodeApiBase(devEnv)).toMatchObject({
      apiBase: DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE,
      source: "dev-config",
    })

    // En production (même avec NODE_ENV=development), la sélection dev est strictement ignorée.
    const userNodeDevEnv: Record<string, string | undefined> = {
      ...prodEnv,
      NODE_ENV: "development",
    }
    expect(isMaiCodeDevApiOverrideAllowed(devEnv)).toBe(true)
    expect(isMaiCodeDevApiOverrideAllowed(prodEnv)).toBe(false)
    expect(isMaiCodeDevApiOverrideAllowed(userNodeDevEnv)).toBe(false)
    expect(getMaiCodeApiBase(prodEnv)).toBe(DEFAULT_MAI_CODE_API_BASE)
    expect(getMaiCodeApiBaseCandidates(prodEnv)).toEqual([DEFAULT_MAI_CODE_API_BASE])
    expect(getMaiCodeApiBase(userNodeDevEnv)).toBe(DEFAULT_MAI_CODE_API_BASE)
    expect(getMaiCodeApiBaseCandidates(userNodeDevEnv)).toEqual([DEFAULT_MAI_CODE_API_BASE])
    expect(describeMaiCodeApiBase(userNodeDevEnv)).toMatchObject({
      apiBase: DEFAULT_MAI_CODE_API_BASE,
      source: "default",
      stored: null,
      isLocalDev: false,
    })

    // Une variable d'env explicite prime toujours sur dev-api.json.
    const envOverride = {
      ...devEnv,
      MAI_CODE_ALLOW_CUSTOM_API_ORIGIN: "1",
      MAI_CODE_API_BASE: "https://override.example.test",
    }
    expect(getMaiCodeApiBase(envOverride)).toBe("https://override.example.test/api/code")
    expect(describeMaiCodeApiBase(envOverride)).toMatchObject({
      apiBase: "https://override.example.test/api/code",
      source: "env",
      envVar: "MAI_CODE_API_BASE",
    })

    // Explicit prod selection désactive aussi le repli automatique vers localhost.
    writeStoredMaiDevApiConfig("prod", devEnv)
    expect(getMaiCodeApiBaseCandidates(devEnv, DEFAULT_MAI_CODE_API_BASE)).toEqual([DEFAULT_MAI_CODE_API_BASE])

    // Preset preview Vercel : normalise /api/code, mémorise la dernière preview et la réutilise via « preview ».
    const previewSaved = writeStoredMaiDevApiConfig("https://m-ai-officiel-git-canary-mdevslabs.vercel.app", devEnv)
    expect(previewSaved.apiBase).toBe("https://m-ai-officiel-git-canary-mdevslabs.vercel.app/api/code")
    expect(previewSaved.preset).toBe("preview")
    expect(getMaiCodeApiBase(devEnv)).toBe("https://m-ai-officiel-git-canary-mdevslabs.vercel.app/api/code")
    expect(describeMaiCodeApiBase(devEnv).presets.preview).toBe(
      "https://m-ai-officiel-git-canary-mdevslabs.vercel.app/api/code",
    )
    writeStoredMaiDevApiConfig("local", devEnv)
    expect(getMaiCodeApiBase(devEnv)).toBe(DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE)
    const restoredPreview = writeStoredMaiDevApiConfig("preview", devEnv)
    expect(restoredPreview.apiBase).toBe("https://m-ai-officiel-git-canary-mdevslabs.vercel.app/api/code")
    expect(restoredPreview.preset).toBe("preview")

    // Détection de redémarrage du serveur local si dev-api.json est plus récent.
    const registrationPath = path.join(dir, "service-local.json")
    fs.writeFileSync(registrationPath, "{}")
    const nowSec = Date.now() / 1000
    fs.utimesSync(registrationPath, nowSec - 10, nowSec - 10)
    fs.utimesSync(configPath, nowSec, nowSec)
    expect(shouldRestartLocalServiceForDevApiChange(devEnv, registrationPath)).toBe(true)
    expect(shouldRestartLocalServiceForDevApiChange(prodEnv, registrationPath)).toBe(false)
    expect(shouldRestartLocalServiceForDevApiChange(userNodeDevEnv, registrationPath)).toBe(false)
    expect(shouldRestartLocalServiceForDevApiChange(envOverride, registrationPath)).toBe(false)
    fs.utimesSync(registrationPath, nowSec + 10, nowSec + 10)
    expect(shouldRestartLocalServiceForDevApiChange(devEnv, registrationPath)).toBe(false)

    // Réinitialisation : conserve un marqueur apiBase=null pour redémarrer le service.
    expect(clearStoredMaiDevApiConfig(devEnv)).toBe(true)
    expect(readStoredMaiDevApiConfig(devEnv)).toBeNull()
    expect(getMaiCodeApiBase(devEnv)).toBe(DEFAULT_MAI_CODE_API_BASE)
    expect(describeMaiCodeApiBase(devEnv).source).toBe("default")

    // Fichier JSON corrompu : repli fail-safe sur null.
    fs.writeFileSync(configPath, "{not-json")
    expect(readStoredMaiDevApiConfig(devEnv)).toBeNull()
    expect(getMaiCodeApiBase(devEnv)).toBe(DEFAULT_MAI_CODE_API_BASE)
  })

  test("gère les autres méthodes de connexion (méthodes, code par e-mail et navigateur)", async () => {
    const dir = makeTempDir()
    const env = { MAI_CODE_DATA_DIR: dir }
    const jwt = makeJwt({
      email: "alice@mai.test",
      exp: Math.floor(Date.now() / 1000) + 3600,
      sub: "user-alice",
      tier: "Pro",
      username: "alice",
    })

    const client = new MaiAuthClient({
      apiBase: "https://mai.test/api/code",
      env,
      fetchImpl: async (input) => {
        const url = String(input)
        if (url.endsWith("/auth/verification/methods")) {
          return Response.json({
            ok: true,
            email: "alice@mai.test",
            emailMasked: "al***@mai.test",
            methods: {
              browser: { available: true },
              emailOtp: { available: true },
              recoveryCode: { available: true, remainingCount: 9 },
              totp: { available: true },
            },
          })
        }
        if (url.endsWith("/auth/verification/email/send")) {
          return Response.json({
            ok: true,
            email: "alice@mai.test",
            emailMasked: "al***@mai.test",
            retryAfterSeconds: 60,
            sent: true,
          })
        }
        if (url.endsWith("/auth/verification/email/verify")) {
          return Response.json({
            ok: true,
            status: "authenticated",
            tier: "Pro",
            token: jwt,
          })
        }
        if (url.endsWith("/auth/browser/start")) {
          return Response.json({
            ok: true,
            pollCode: "poll-secret-1234567890",
            userCode: "ABCD-EFGH",
            expiresAt: "2027-01-01T14:00:00.000Z",
            verificationPath: "/settings?tab=devices&cliLogin=ABCD-EFGH",
          })
        }
        if (url.endsWith("/auth/browser/poll")) {
          return Response.json({
            status: "approved",
            token: jwt,
            tier: "Pro",
            email: "alice@mai.test",
            username: "alice",
          })
        }
        return Response.json({ message: "Not found" }, { status: 404 })
      },
    })

    const methods = await client.getVerificationMethods("challenge-tok-12345")
    expect(methods.ok).toBe(true)
    if (methods.ok) {
      expect(methods.emailMasked).toBe("al***@mai.test")
      expect(methods.methods.emailOtp.available).toBe(true)
      expect(methods.methods.recoveryCode.remainingCount).toBe(9)
    }

    const sent = await client.sendChallengeEmailOtp("challenge-tok-12345")
    expect(sent.ok).toBe(true)

    const verified = await client.verifyChallengeEmailOtp("challenge-tok-12345", "654321")
    expect(verified.ok).toBe(true)
    if (verified.ok && verified.status === "authenticated") {
      expect(verified.tier).toBe("Pro")
    }

    const started = await client.startBrowserLogin({ deviceName: "devbox", platform: "linux" })
    expect(started.ok).toBe(true)
    if (started.ok) {
      expect(started.verificationUrl).toBe("https://mai.test/settings?tab=devices&cliLogin=ABCD-EFGH")
    }

    const polled = await client.pollBrowserLogin("poll-secret-1234567890")
    expect(polled.ok).toBe(true)
    if (polled.ok) {
      expect(polled.status).toBe("authenticated")
    }
  })
})
