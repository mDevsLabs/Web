import { describe, expect } from "bun:test"
import { AppNodeBuilder } from "@mdevs/mai-core/effect/app-node-builder"
import { CodeModeApi } from "@mdevs/mai-core/codemode/api"
import { Config } from "@mdevs/mai-core/config"
import { Environment } from "@mdevs/mai-core/environment/index"
import { Workspace } from "@mdevs/mai-core/workspace"
import { Document, Info } from "@mdevs/mai-schema/config"
import { Effect, Layer, Stream } from "effect"
import { SkillPlugin } from "@mdevs/mai-core/plugin/skill"
import { Skill } from "@mdevs/mai-core/skill"
import { Flag } from "@mdevs/mai-core/flag"
import { testEffect } from "../lib/effect"
import { host } from "./host"

const it = testEffect(AppNodeBuilder.build(Skill.node))
/** The tool and skill plugins read the environment to decide what only the server's host may offer. */
const localEnvironment = Layer.succeed(
  Environment.Service,
  Environment.make(Environment.localID, Environment.makeMemoryDriver(), { local: true }),
)
const sandboxEnvironment = Layer.succeed(
  Environment.Service,
  Environment.workspace(Workspace.ID.make("wrk_skill"), Environment.makeMemoryDriver()),
)
const liveApi = Layer.succeed(CodeModeApi.Service, { fetch: () => Effect.succeed(new Response("ok")) })
const config = (plugins: Info["plugins"] = []) =>
  Layer.succeed(
    Config.Service,
    Config.Service.of({
      entries: () => Effect.succeed([new Document({ type: "document", info: new Info({ plugins }) })]),
      changes: () => Stream.never,
    }),
  )

describe("SkillPlugin.Plugin", () => {
  it.effect("registers built-in skills", () =>
    Effect.gen(function* () {
      const skill = yield* Skill.Service
      yield* SkillPlugin.Plugin.effect(
        host({
          app: { name: "test", version: "1.2.3", channel: "beta" },
          skill: {
            list: () => Effect.die("unused skill.list"),
            transform: skill.transform,
            reload: skill.reload,
          },
        }),
      ).pipe(
        Effect.provide(config()),
        Effect.provide(Flag.testLayer()),
        Effect.provide(localEnvironment),
        Effect.provide(liveApi),
      )
      const skills = yield* skill.list()
      const report = skills.find((item) => item.id === "report")

      expect(skills).toContainEqual(
        expect.objectContaining({
          id: "mai",
          name: "mAICLI",
          path: "skill://mai/SKILL.md",
          description: expect.stringContaining("toute question sur mAICLI lui-même"),
        }),
      )
      expect(skills).toContainEqual(
        expect.objectContaining({
          id: "report",
          name: "Rapport",
          path: "skill://report/SKILL.md",
          description: expect.stringContaining("signaler un problème"),
        }),
      )
      expect(report?.content).toContain("- version de mai : 1.2.3")
      expect(report?.content).toContain("- canal d'installation : beta")
    }),
  )

  it.effect("reports canonical configured plugin sources with existing labels and ordering", () =>
    Effect.gen(function* () {
      const skill = yield* Skill.Service
      yield* SkillPlugin.Plugin.effect(
        host({
          skill: {
            list: () => Effect.die("unused skill.list"),
            transform: skill.transform,
            reload: skill.reload,
          },
        }),
      )
      const report = (yield* skill.list()).find((item) => item.id === "report")
      expect(report?.content).toContain("- Plugins actifs : -disabled, local.ts, package-plugin, package-plugin")
    }).pipe(
      Effect.provide(
        config(["package-plugin", "-disabled", "local.ts", { package: "package-plugin", options: { enabled: true } }]),
      ),
      Effect.provide(Flag.testLayer()),
      Effect.provide(localEnvironment),
      Effect.provide(liveApi),
    ),
  )

  it.effect("leaves mai-code:// fetch out of the mai skill in a confined workspace environment", () =>
    Effect.gen(function* () {
      const skill = yield* Skill.Service
      yield* SkillPlugin.Plugin.effect(
        host({
          skill: { list: () => Effect.die("unused skill.list"), transform: skill.transform, reload: skill.reload },
        }),
      ).pipe(
        Effect.provide(config()),
        Effect.provide(Flag.testLayer([], { app: { channel: "local" } })),
        Effect.provide(sandboxEnvironment),
        Effect.provide(liveApi),
      )
      const mai = (yield* skill.list()).find((item) => item.id === "mai")
      expect(mai?.content).toBe(SkillPlugin.MaiCodeContent)
      expect(mai?.content).not.toContain("mai-code://")
    }),
  )

  it.effect("advertises mai-code:// fetch in the mai skill on the server's own environment", () =>
    Effect.gen(function* () {
      const skill = yield* Skill.Service
      yield* SkillPlugin.Plugin.effect(
        host({
          skill: { list: () => Effect.die("unused skill.list"), transform: skill.transform, reload: skill.reload },
        }),
      ).pipe(
        Effect.provide(config()),
        Effect.provide(Flag.testLayer([], { app: { channel: "local" } })),
        Effect.provide(localEnvironment),
        Effect.provide(liveApi),
      )
      const mai = (yield* skill.list()).find((item) => item.id === "mai")
      expect(mai?.content).toContain("mai-code://")
    }),
  )
})
