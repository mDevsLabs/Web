import { describe, expect } from "bun:test"
import { Effect, Layer } from "effect"
import { AppNodeBuilder } from "@mdevs/mai-core/effect/app-node-builder"
import { Location } from "@mdevs/mai-core/location"
import { Project } from "@mdevs/mai-core/project"
import { AbsolutePath } from "@mdevs/mai-core/schema"
import { Workspace } from "@mdevs/mai-core/workspace"
import { testEffect } from "./lib/effect"

const workspaceID = Workspace.ID.make("wrk_test")
const ref = { directory: AbsolutePath.make("/repo/packages/app"), workspaceID }
const projectLayer = Layer.succeed(
  Project.Service,
  Project.Service.of({
    list: () => Effect.succeed([]),
    update: () => Effect.die("not implemented"),
    activate: () => Effect.void,
    sweep: () => Effect.void,
    resolve: () =>
      Effect.succeed({
        id: Project.ID.make("project"),
        directory: AbsolutePath.make("/repo"),
        canonical: AbsolutePath.make("/main/repo"),
        vcs: { type: "git", store: AbsolutePath.make("/repo/.git") },
      }),
  }),
)
const it = testEffect(AppNodeBuilder.build(Location.boundNode(ref), [Project.node.replace(projectLayer)]))

describe("Location", () => {
  it.effect("resolves the current project and vcs information", () =>
    Effect.gen(function* () {
      const location = yield* Location.Service

      expect(location.directory).toBe(AbsolutePath.make("/repo/packages/app"))
      expect(location.workspaceID).toBe(workspaceID)
      expect(location.project.id).toBe(Project.ID.make("project"))
      expect(location.project.directory).toBe(AbsolutePath.make("/repo"))
      expect(location.project.canonical).toBe(AbsolutePath.make("/main/repo"))
      expect(location.vcs).toEqual({
        type: "git",
        store: AbsolutePath.make("/repo/.git"),
      })
    }),
  )

  it.effect("does not probe host git metadata when binding a remote workspace location", () =>
    Effect.gen(function* () {
      const remoteRef = { directory: AbsolutePath.make(import.meta.dir), workspaceID }
      const location = yield* Location.Service.pipe(Effect.provide(AppNodeBuilder.build(Location.boundNode(remoteRef))))

      expect(location.directory).toBe(remoteRef.directory)
      expect(location.workspaceID).toBe(workspaceID)
      expect(location.project.directory).toBe(remoteRef.directory)
      expect(location.project.canonical).toBe(remoteRef.directory)
      expect(location.vcs).toBeUndefined()
    }),
  )
})
