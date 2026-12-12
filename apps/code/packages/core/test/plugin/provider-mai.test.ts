import { describe, expect } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Model } from "@mdevs/mai-core/model"
import { Plugin } from "@mdevs/mai-core/plugin"
import { PluginHost } from "@mdevs/mai-core/plugin/host"
import { MaiCodePlugin } from "@mdevs/mai-core/plugin/provider/mai"
import { Provider } from "@mdevs/mai-core/provider"
import { Effect } from "effect"
import { withEnv } from "../fixture/env"
import { testEffect } from "../lib/effect"
import { makePluginTestLayer } from "./fixture"

const it = testEffect(makePluginTestLayer())

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
  return `${header}.${body}.sig`
}

describe("MaiCodePlugin (fournisseur unique mAI)", () => {
  it.live("n'expose aucun modèle ni fournisseur actif hors connexion", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mai-plugin-loggedout-"))
    return withEnv(
      {
        HOME: tmp,
        XDG_CONFIG_HOME: path.join(tmp, "config"),
        XDG_DATA_HOME: path.join(tmp, "data"),
        XDG_STATE_HOME: path.join(tmp, "state"),
        MAI_SESSION_TOKEN: undefined,
        OPENAI_API_KEY: "sk-openai-fuite",
        ANTHROPIC_API_KEY: "sk-ant-fuite",
      },
      () =>
        Effect.gen(function* () {
          try {
            const plugin = yield* Plugin.Service
            const providers = yield* Provider.Service
            const models = yield* Model.Service
            const host = yield* PluginHost.make(plugin, "test-mai-logged-out")

            yield* MaiCodePlugin.effect(host)

            expect(process.env.OPENAI_API_KEY).toBeUndefined()
            expect(process.env.ANTHROPIC_API_KEY).toBeUndefined()

            const allProviders = yield* providers.all()
            const mai = allProviders.find((p) => p.id === Provider.ID.mai)
            expect(mai).toBeDefined()
            expect(mai?.activation).toBe("auto")

            expect(yield* providers.available()).toEqual([])
            expect(yield* models.available()).toEqual([])
          } finally {
            fs.rmSync(tmp, { recursive: true, force: true })
          }
        }),
    )
  })

  it.live("enregistre uniquement le fournisseur mai avec ses modèles lorsqu'une session est active", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mai-plugin-loggedin-"))
    const jwt = makeJwt({
      sub: "user_1",
      email: "alice@mai.fr",
      tier: "pro",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
    return withEnv(
      {
        HOME: tmp,
        XDG_CONFIG_HOME: path.join(tmp, "config"),
        XDG_DATA_HOME: path.join(tmp, "data"),
        XDG_STATE_HOME: path.join(tmp, "state"),
        MAI_SESSION_TOKEN: jwt,
        MAI_CODE_API_BASE: "http://127.0.0.1:1/unreachable",
        OPENAI_API_KEY: "sk-openai-fuite",
        ANTHROPIC_API_KEY: "sk-ant-fuite",
      },
      () =>
        Effect.gen(function* () {
          try {
            const plugin = yield* Plugin.Service
            const providers = yield* Provider.Service
            const models = yield* Model.Service
            const host = yield* PluginHost.make(plugin, "test-mai-logged-in")

            yield* MaiCodePlugin.effect(host)

            expect(process.env.OPENAI_API_KEY).toBeUndefined()
            expect(process.env.ANTHROPIC_API_KEY).toBeUndefined()

            const catalog = yield* providers.available()
            const mai = catalog.find((p) => p.id === Provider.ID.mai)
            expect(mai).toBeDefined()
            expect(mai?.activation).toBe("enabled")
            expect(mai?.package).toBe("@mdevs/mai-ai/providers/mai")

            const maiModels = (yield* models.available()).filter((m) => m.providerID === Provider.ID.mai)
            expect(maiModels.map((m) => m.id)).toContain(Model.ID.make("mai-2"))
          } finally {
            fs.rmSync(tmp, { recursive: true, force: true })
          }
        }),
    )
  })
})
