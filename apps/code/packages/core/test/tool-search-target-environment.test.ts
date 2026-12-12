import fs from "fs/promises"
import path from "path"
import { describe, expect } from "bun:test"
import { Context, Effect, Layer } from "effect"
import type { ChildProcess } from "effect/process"
import { AppNodeBuilder } from "@mdevs/mai-core/effect/app-node-builder"
import { makeLocationNode } from "@mdevs/mai-util/effect/app-node"
import { LayerNode } from "@mdevs/mai-util/effect/layer-node"
import { Config } from "@mdevs/mai-core/config"
import { Environment } from "@mdevs/mai-core/environment/index"
import { FileAccess } from "@mdevs/mai-core/file-access"
import { Flag } from "@mdevs/mai-core/flag"
import { Location } from "@mdevs/mai-core/location"
import { Permission } from "@mdevs/mai-core/permission"
import { Ripgrep } from "@mdevs/mai-core/ripgrep"
import { Session } from "@mdevs/mai-core/session"
import { Tool } from "@mdevs/mai-core/tool"
import { GlobTool } from "@mdevs/mai-core/tool/plugin/glob"
import { GrepTool } from "@mdevs/mai-core/tool/plugin/grep"
import { recordingEnvironmentLayer } from "./fixture/environment"
import { elsewhere, machineOptions } from "./fixture/target-environment"
import { withTempDir } from "./fixture/tmpdir"
import { it } from "./lib/effect"
import { executeTool, registerToolPlugin, toolIdentity } from "./lib/tool"

const searchToolsNode = makeLocationNode({
  name: "test/search-target-environment-plugins",
  layer: Layer.effectDiscard(Effect.all([registerToolPlugin(GlobTool.Plugin), registerToolPlugin(GrepTool.Plugin)])),
  deps: [
    Config.node,
    Environment.node,
    FileAccess.node,
    Flag.node,
    Location.node,
    Permission.node,
    Ripgrep.node,
    Tool.node,
  ],
})

const sessionID = Session.ID.make("ses_search_target_environment_test")

describe("search tools", () => {
  // Search runs a ripgrep binary on the server, so a target elsewhere is refused until search can run where the files are.
  it.live("refuse a target in another environment instead of searching this server's disk", () =>
    withTempDir((tmp) =>
      Effect.gen(function* () {
        yield* Effect.promise(() => fs.writeFile(path.join(tmp.path, "notes.txt"), "needle\n"))
        const targetSpawns: ChildProcess.Command[] = []
        const sessionSpawns: ChildProcess.Command[] = []
        const target = yield* Layer.build(recordingEnvironmentLayer(targetSpawns))
        const session = yield* Layer.build(recordingEnvironmentLayer(sessionSpawns))
        const recorded = Context.get(target, Environment.Service)
        const other = elsewhere(tmp.path, {
          id: Environment.ID.make("elsewhere"),
          files: recorded.files,
          spawner: recorded.spawner,
          spawnToFile: recorded.spawnToFile,
          ...machineOptions,
        })
        const execute = (registry: Tool.Interface, name: string, input: unknown) =>
          executeTool(registry, {
            sessionID,
            ...toolIdentity,
            call: { type: "tool-call", id: `call-${name}`, name, input },
          })

        yield* Effect.gen(function* () {
          const registry = yield* Tool.Service
          for (const [name, input] of [
            ["grep", { pattern: "needle" }],
            ["glob", { pattern: "*.txt" }],
          ] as const) {
            const result = yield* execute(registry, name, input)
            expect(result.status).toBe("error")
            expect(result.error?.message).toBe("Search is not available on elsewhere yet.")
          }
        }).pipe(
          Effect.provide(
            AppNodeBuilder.build(LayerNode.group([Tool.node, searchToolsNode]), [
              ...other.replacements,
              // The session's files are empty, so a path-type check through them would not find the folder.
              Environment.node.replace(
                Layer.succeed(
                  Environment.Service,
                  Environment.Service.of({
                    id: Environment.localID,
                    local: true,
                    available: true,
                    path,
                    files: Environment.makeFiles(Environment.makeMemoryDriver()),
                    spawner: Context.get(session, Environment.Service).spawner,
                    spawnToFile: Context.get(session, Environment.Service).spawnToFile,
                  }),
                ),
              ),
              Config.node.replace(Config.testLayer()),
            ]),
          ),
        )

        expect(targetSpawns).toEqual([])
        expect(sessionSpawns).toEqual([])
      }),
    ),
  )
})
