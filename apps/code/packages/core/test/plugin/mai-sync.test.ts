import { describe, expect } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { MaiSyncPlugin } from "@mdevs/mai-core/plugin/mai-sync"
import { AbsolutePath } from "@mdevs/mai-core/schema"
import { Skill } from "@mdevs/mai-core/skill"
import type { Mcp } from "@mdevs/mai-schema/mcp"
import { Effect, type Types } from "effect"
import { withEnv } from "../fixture/env"
import { testEffect } from "../lib/effect"
import { host, located } from "./host"
import { makePluginTestLayer } from "./fixture"

const it = testEffect(makePluginTestLayer())

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
  return `${header}.${body}.sig`
}

describe("MaiSyncPlugin (synchronisation Web -> mAI Code)", () => {
  it.live("n'enregistre aucun serveur ni skill distant hors connexion", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mai-sync-loggedout-"))
    const mcpServers = new Map<string, Types.DeepMutable<Mcp.ServerConfig>>()
    const skills = new Map<string, Types.DeepMutable<Skill.Info>>()

    return withEnv(
      {
        HOME: tmp,
        XDG_CONFIG_HOME: path.join(tmp, "config"),
        XDG_DATA_HOME: path.join(tmp, "data"),
        XDG_STATE_HOME: path.join(tmp, "state"),
        MAI_SESSION_TOKEN: undefined,
      },
      () =>
        Effect.gen(function* () {
          try {
            yield* MaiSyncPlugin.Plugin.effect(
              host({
                mcp: {
                  list: () => Effect.succeed(located([])),
                  reload: () => Effect.void,
                  transform: (cb) => {
                    cb({
                      list: () => Array.from(mcpServers.entries()),
                      get: (name) => mcpServers.get(name),
                      set: (name, config) => void mcpServers.set(name, config as Types.DeepMutable<Mcp.ServerConfig>),
                      update: () => {},
                      remove: (name) => void mcpServers.delete(name),
                    })
                    return Effect.succeed({ dispose: Effect.void })
                  },
                },
                skill: {
                  list: () => Effect.succeed(located([])),
                  reload: () => Effect.void,
                  transform: (cb) => {
                    cb({
                      list: () => Array.from(skills.values()),
                      get: (id) => skills.get(id),
                      add: (info) => void skills.set(info.id, info as Types.DeepMutable<Skill.Info>),
                      update: () => {},
                      remove: (id) => void skills.delete(id),
                    })
                    return Effect.succeed({ dispose: Effect.void })
                  },
                },
              }),
            )

            expect(mcpServers.size).toBe(0)
            expect(skills.size).toBe(0)
          } finally {
            fs.rmSync(tmp, { recursive: true, force: true })
          }
        }),
    )
  })

  it.live("synchronise mai_plugins, serveurs MCP Web et skills lorsqu'une session est active", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mai-sync-loggedin-"))
    const jwt = makeJwt({
      sub: "user_sync_1",
      email: "sync@mai.fr",
      tier: "pro",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
    const originalFetch = globalThis.fetch
    let seenAuthHeader = ""
    let seenUrl = ""

    globalThis.fetch = Object.assign(
      async (input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
        seenUrl = url
        seenAuthHeader =
          new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("authorization") ??
          ""
        return Response.json({
          syncedAt: "2026-12-12T10:00:00.000Z",
          endpoints: { pluginsMcpPath: "/api/code/mcp/plugins" },
          plugins: [
            {
              id: "weather",
              slug: "weather",
              kind: "builtin",
              name: "Météo",
              description: "Prévisions météo",
              category: "meteo",
              mcpTarget: "plugin-weather",
              endpointPath: "/api/code/mcp/plugin-weather",
              toolIds: ["get_weather"],
            },
          ],
          mcpServers: [
            {
              id: "srv-uuid-1",
              name: "Linear",
              slug: "mai-linear",
              transport: "http",
              authType: "bearer",
              gatewayTarget: "server-srv-uuid-1",
              endpointPath: "/api/code/mcp/server-srv-uuid-1",
              cachedToolCount: 3,
              uptimeStatus: "online",
            },
          ],
          skills: [
            {
              id: "sk-uuid-1",
              name: "Revue TS",
              slug: "mai-revue-ts",
              description: "Revue TypeScript stricte",
              tools: ["get_weather"],
              markdown: '---\nname: "mai-revue-ts"\ndescription: "Revue TypeScript stricte"\n---\n\n# Revue TS\n',
              updatedAt: "2026-12-12T10:00:00.000Z",
            },
          ],
        })
      },
      { preconnect: originalFetch.preconnect },
    )

    const mcpServers = new Map<string, Types.DeepMutable<Mcp.ServerConfig>>()
    let mcpTransform: Parameters<ReturnType<typeof host>["mcp"]["transform"]>[0] | undefined
    let skillTransform: Parameters<ReturnType<typeof host>["skill"]["transform"]>[0] | undefined

    return withEnv(
      {
        HOME: tmp,
        XDG_CONFIG_HOME: path.join(tmp, "config"),
        XDG_DATA_HOME: path.join(tmp, "data"),
        XDG_STATE_HOME: path.join(tmp, "state"),
        MAI_SESSION_TOKEN: jwt,
        MAI_CODE_API_BASE: "https://mai.example.test/api/code",
      },
      () =>
        Effect.gen(function* () {
          try {
            const skillService = yield* Skill.Service
            yield* MaiSyncPlugin.Plugin.effect(
              host({
                mcp: {
                  list: () => Effect.succeed(located([])),
                  reload: () => Effect.void,
                  transform: (cb) => {
                    mcpTransform = cb
                    cb({
                      list: () => Array.from(mcpServers.entries()),
                      get: (name) => mcpServers.get(name),
                      set: (name, config) => void mcpServers.set(name, config as Types.DeepMutable<Mcp.ServerConfig>),
                      update: () => {},
                      remove: (name) => void mcpServers.delete(name),
                    })
                    return Effect.succeed({ dispose: Effect.void })
                  },
                },
                skill: {
                  list: () => skillService.list().pipe(Effect.map(located)),
                  reload: () => skillService.reload(),
                  transform: (cb) => {
                    skillTransform = cb
                    return skillService.transform(cb)
                  },
                },
              }),
            )

            expect(seenUrl).toBe("https://mai.example.test/api/code/sync")
            expect(seenAuthHeader).toBe(`Bearer ${jwt}`)

            expect(mcpServers.get("mai_plugins")).toBeUndefined()
            const weatherEntry = mcpServers.get("weather")
            const linearEntry = mcpServers.get("mai-linear")
            expect(weatherEntry).toBeDefined()
            expect(linearEntry).toBeDefined()
            if (weatherEntry?.type === "remote") {
              expect(weatherEntry.url).toBe("https://mai.example.test/api/code/mcp/plugin-weather")
              expect(weatherEntry.oauth).toBe(false)
              expect(weatherEntry.protocol).toBe("legacy")
              expect(weatherEntry.headers?.Authorization).toBe(`Bearer ${jwt}`)
            }
            if (linearEntry?.type === "remote") {
              expect(linearEntry.url).toBe("https://mai.example.test/api/code/mcp/server-srv-uuid-1")
              expect(linearEntry.headers?.Authorization).toBe(`Bearer ${jwt}`)
            }

            const skills = yield* skillService.list()
            const syncedSkill = skills.find((s) => s.id === Skill.ID.make("mai-revue-ts"))
            expect(syncedSkill).toBeDefined()
            expect(syncedSkill?.path).toBe(AbsolutePath.make("skill://mai-web/sk-uuid-1/SKILL.md"))
            expect(syncedSkill?.content).toContain("# Revue TS")

            // Si la session disparaît avant un rechargement des transforms, plus aucune entrée distante n'est injectée.
            delete process.env.MAI_SESSION_TOKEN
            const freshMcp = new Map<string, Types.DeepMutable<Mcp.ServerConfig>>()
            const freshSkills = new Map<string, Types.DeepMutable<Skill.Info>>()
            mcpTransform?.({
              list: () => Array.from(freshMcp.entries()),
              get: (name) => freshMcp.get(name),
              set: (name, config) => void freshMcp.set(name, config as Types.DeepMutable<Mcp.ServerConfig>),
              update: () => {},
              remove: (name) => void freshMcp.delete(name),
            })
            skillTransform?.({
              list: () => Array.from(freshSkills.values()),
              get: (id) => freshSkills.get(id),
              add: (info) => void freshSkills.set(info.id, info as Types.DeepMutable<Skill.Info>),
              update: () => {},
              remove: (id) => void freshSkills.delete(id),
            })
            expect(freshMcp.size).toBe(0)
            expect(freshSkills.size).toBe(0)
          } finally {
            globalThis.fetch = originalFetch
            fs.rmSync(tmp, { recursive: true, force: true })
          }
        }),
    )
  })
})
