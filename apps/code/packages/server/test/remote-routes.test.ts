import { expect } from "bun:test"
import { createHash, createHmac } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { Context, Effect, Layer } from "effect"
import { HttpEffect, HttpRouter, HttpServer } from "effect/http"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { clampVariantToModel, RemoteRoutes } from "../src/remote-routes"
import { createRoutes } from "../src/routes"

const RELAY_SECRET = "secret-relais-test-remote-routes-0123456789"

function signHeaders(params: {
  readonly method: "GET" | "POST"
  readonly requestPath: string
  readonly body?: string
  readonly nonce: string
  readonly timestampMs?: number
}): Record<string, string> {
  const timestampMs = params.timestampMs ?? Date.now()
  const body = params.body ?? ""
  const bodySha256 = createHash("sha256").update(body, "utf8").digest("hex")
  const canonical = [params.method, params.requestPath, String(timestampMs), params.nonce, bodySha256].join("\n")
  const signature = createHmac("sha256", RELAY_SECRET).update(canonical, "utf8").digest("base64url")
  return {
    "x-mai-body-sha256": bodySha256,
    "x-mai-nonce": params.nonce,
    "x-mai-relay-signature": signature,
    "x-mai-timestamp": String(timestampMs),
  }
}

it.live("routes /api/remote/* vérifient HMAC-SHA256, anti-rejeu et confinement fichiers", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("mai-remote-routes-")
    const projectDir = path.join(tmp.path, "workspace")
    fs.mkdirSync(projectDir, { recursive: true })
    fs.writeFileSync(path.join(projectDir, "hello.ts"), "export const ok = true;\n")
    fs.writeFileSync(path.join(projectDir, ".env"), "SECRET_KEY=top-secret\nPUBLIC_NAME=mai\n")

    const context = yield* Layer.build(
      createRoutes({
        password: "secret",
        database: { path: ":memory:" },
        models: { fetch: false },
        fs: { filewatcher: false },
        config: { directory: tmp.path, project: false, content: "{}" },
      }).pipe(
        Layer.provide(HttpServer.layerServices),
        Layer.provide(
          Layer.succeed(RemoteRoutes.RelayConfig, {
            getApprovedRoots: async () => [projectDir],
            getRelaySecret: () => RELAY_SECRET,
          }),
        ),
      ),
    )

    const handle = Context.get(context, HttpRouter.HttpRouter).asHttpEffect().pipe(HttpEffect.toWebHandlerWith(context))

    // 1. Requête non signée -> 401
    const unsigned = yield* Effect.promise(() =>
      handle(new Request(`http://127.0.0.1:4096/api/remote/files/list?directory=${encodeURIComponent(projectDir)}`)),
    )
    expect(unsigned.status).toBe(401)

    // 2. Liste signée confinée -> 200 avec hello.ts et indicateur .env protégé
    const listPath = `/api/remote/files/list?directory=${encodeURIComponent(projectDir)}`
    const listHeaders = signHeaders({ method: "GET", nonce: "nonce-remote-list-0001", requestPath: listPath })
    const listedRes = yield* Effect.promise(() =>
      handle(new Request(`http://127.0.0.1:4096${listPath}`, { headers: listHeaders })),
    )
    expect(listedRes.status).toBe(200)
    const listedBody = (yield* Effect.promise(() => listedRes.json())) as {
      ok: boolean
      entries: Array<{ name: string; envProtected?: boolean }>
    }
    expect(listedBody.ok).toBe(true)
    expect(listedBody.entries.some((e) => e.name === "hello.ts")).toBe(true)
    expect(listedBody.entries.find((e) => e.name === ".env")?.envProtected).toBe(true)

    // 3. Rejeu du même nonce -> 401
    const replayRes = yield* Effect.promise(() =>
      handle(new Request(`http://127.0.0.1:4096${listPath}`, { headers: listHeaders })),
    )
    expect(replayRes.status).toBe(401)

    // 4. Lecture .env -> noms de variables uniquement, jamais de valeurs
    const envPath = `/api/remote/files/env-names?directory=${encodeURIComponent(projectDir)}&file=.env`
    const envRes = yield* Effect.promise(() =>
      handle(
        new Request(`http://127.0.0.1:4096${envPath}`, {
          headers: signHeaders({ method: "GET", nonce: "nonce-remote-env-0002", requestPath: envPath }),
        }),
      ),
    )
    expect(envRes.status).toBe(200)
    const envBody = (yield* Effect.promise(() => envRes.json())) as {
      envProtected: boolean
      variableNames: string[]
    }
    expect(envBody.envProtected).toBe(true)
    expect(envBody.variableNames).toEqual(["PUBLIC_NAME", "SECRET_KEY"])

    // 5. Parcours des sous-dossiers non sensibles
    const dirsPath = `/api/remote/directories/list?base=${encodeURIComponent(tmp.path)}`
    const dirsRes = yield* Effect.promise(() =>
      handle(
        new Request(`http://127.0.0.1:4096${dirsPath}`, {
          headers: signHeaders({ method: "GET", nonce: "nonce-remote-dirs-0003", requestPath: dirsPath }),
        }),
      ),
    )
    expect(dirsRes.status).toBe(200)
    const dirsBody = (yield* Effect.promise(() => dirsRes.json())) as {
      ok: boolean
      directories: Array<{ name: string }>
    }
    expect(dirsBody.ok).toBe(true)
    expect(dirsBody.directories.some((d) => d.name === "workspace")).toBe(true)

    // 6. Liste des commandes slash pour le dossier autorisé
    const cmdPath = `/api/remote/commands?directory=${encodeURIComponent(projectDir)}`
    const cmdRes = yield* Effect.promise(() =>
      handle(
        new Request(`http://127.0.0.1:4096${cmdPath}`, {
          headers: signHeaders({ method: "GET", nonce: "nonce-remote-cmds-0004", requestPath: cmdPath }),
        }),
      ),
    )
    expect(cmdRes.status).toBe(200)
    const cmdBody = (yield* Effect.promise(() => cmdRes.json())) as {
      ok: boolean
      commands: Array<{ name: string; description: string }>
    }
    expect(cmdBody.ok).toBe(true)
    expect(Array.isArray(cmdBody.commands)).toBe(true)

    // 7. Aucun run actif au départ pour une conversation vierge
    const chatId = "00000000-0000-4000-8000-000000000042"
    const activePath = `/api/remote/chats/${chatId}/active`
    const activeEmptyRes = yield* Effect.promise(() =>
      handle(
        new Request(`http://127.0.0.1:4096${activePath}`, {
          headers: signHeaders({ method: "GET", nonce: "nonce-remote-active-0005", requestPath: activePath }),
        }),
      ),
    )
    expect(activeEmptyRes.status).toBe(200)
    const activeEmptyBody = (yield* Effect.promise(() => activeEmptyRes.json())) as { ok: boolean; run: unknown }
    expect(activeEmptyBody.ok).toBe(true)
    expect(activeEmptyBody.run).toBeNull()

    // 8. Démarrage d'un run avec modèle et effort explicites + instantané + switch_model
    const startBody = JSON.stringify({
      chatId,
      directory: projectDir,
      mode: "plan",
      modelId: "mai-3-opal",
      prompt: "Analyser le dépôt",
      reasoningLevel: "high",
    })
    const startRes = yield* Effect.promise(() =>
      handle(
        new Request("http://127.0.0.1:4096/api/remote/runs", {
          body: startBody,
          headers: {
            "content-type": "application/json",
            ...signHeaders({
              body: startBody,
              method: "POST",
              nonce: "nonce-remote-start-0006",
              requestPath: "/api/remote/runs",
            }),
          },
          method: "POST",
        }),
      ),
    )
    expect(startRes.status).toBe(201)
    const startJson = (yield* Effect.promise(() => startRes.json())) as {
      ok: boolean
      runId: string
      modelId: string | null
      reasoningLevel: string | null
    }
    expect(startJson.ok).toBe(true)
    expect(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(startJson.runId)).toBe(true)
    expect(startJson.modelId).toBe("mai-3-opal")
    expect(startJson.reasoningLevel).toBe("high")

    const statePath = `/api/remote/runs/${encodeURIComponent(startJson.runId)}/state`
    const stateRes = yield* Effect.promise(() =>
      handle(
        new Request(`http://127.0.0.1:4096${statePath}`, {
          headers: signHeaders({ method: "GET", nonce: "nonce-remote-state-0007", requestPath: statePath }),
        }),
      ),
    )
    expect(stateRes.status).toBe(200)
    const stateJson = (yield* Effect.promise(() => stateRes.json())) as {
      ok: boolean
      run: { runId: string; modelId: string | null; reasoningLevel: string | null }
    }
    expect(stateJson.ok).toBe(true)
    expect(stateJson.run.runId).toBe(startJson.runId)
    expect(stateJson.run.modelId).toBe("mai-3-opal")

    const switchPath = `/api/remote/runs/${encodeURIComponent(startJson.runId)}/action`
    const switchBody = JSON.stringify({
      action: { modelId: "mai-3-apex", reasoningLevel: "xhigh", type: "switch_model" },
      chatId,
    })
    const switchRes = yield* Effect.promise(() =>
      handle(
        new Request(`http://127.0.0.1:4096${switchPath}`, {
          body: switchBody,
          headers: {
            "content-type": "application/json",
            ...signHeaders({
              body: switchBody,
              method: "POST",
              nonce: "nonce-remote-switch-0008",
              requestPath: switchPath,
            }),
          },
          method: "POST",
        }),
      ),
    )
    expect(switchRes.status).toBe(200)
    const switchJson = (yield* Effect.promise(() => switchRes.json())) as {
      ok: boolean
      modelId: string | null
      reasoningLevel: string | null
    }
    expect(switchJson.ok).toBe(true)
    expect(switchJson.modelId).toBe("mai-3-apex")
    expect(switchJson.reasoningLevel).toBe("xhigh")

    // 9. Bascule de mode Plan -> Agent + niveau de réflexion max + endpoint /api/remote/health
    const modeBody = JSON.stringify({
      action: { mode: "agent", type: "switch_mode" },
      chatId,
    })
    const modeRes = yield* Effect.promise(() =>
      handle(
        new Request(`http://127.0.0.1:4096${switchPath}`, {
          body: modeBody,
          headers: {
            "content-type": "application/json",
            ...signHeaders({
              body: modeBody,
              method: "POST",
              nonce: "nonce-remote-mode-0009",
              requestPath: switchPath,
            }),
          },
          method: "POST",
        }),
      ),
    )
    expect(modeRes.status).toBe(200)
    const modeJson = (yield* Effect.promise(() => modeRes.json())) as { ok: boolean; mode: string }
    expect(modeJson.ok).toBe(true)
    expect(modeJson.mode).toBe("agent")

    const healthRes = yield* Effect.promise(() =>
      handle(
        new Request("http://127.0.0.1:4096/api/remote/health", {
          headers: signHeaders({ method: "GET", nonce: "nonce-remote-health-0010", requestPath: "/api/remote/health" }),
        }),
      ),
    )
    expect(healthRes.status).toBe(200)
    const healthJson = (yield* Effect.promise(() => healthRes.json())) as { ok: boolean; activeSessionCount: number }
    expect(healthJson.ok).toBe(true)
    expect(healthJson.activeSessionCount).toBeGreaterThanOrEqual(1)

    // 10. Recadrage strict des variants de réflexion (zéro VariantUnavailableError)
    expect(clampVariantToModel("max", ["high", "medium", "low"])).toBe("high")
    expect(clampVariantToModel("xhigh", ["high", "medium", "low"])).toBe("high")
    expect(clampVariantToModel("medium", ["high", "medium", "low"])).toBe("medium")
    expect(clampVariantToModel("minimal", ["high", "medium", "low"])).toBe("low")
    expect(clampVariantToModel("max", [])).toBeUndefined()
    expect(clampVariantToModel(null, ["high", "medium", "low"])).toBeUndefined()
  }),
)
