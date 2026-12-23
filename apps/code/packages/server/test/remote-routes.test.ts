import { expect } from "bun:test"
import { createHash, createHmac } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { Context, Effect, Layer } from "effect"
import { HttpEffect, HttpRouter, HttpServer } from "effect/http"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { RemoteRoutes } from "../src/remote-routes"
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
  }),
)
