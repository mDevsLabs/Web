import { describe, expect } from "bun:test"
import { Agent } from "@mdevs/mai-core/agent"
import { CodeModeApi } from "@mdevs/mai-core/codemode/api"
import { AppNodeBuilder } from "@mdevs/mai-core/effect/app-node-builder"
import { Environment } from "@mdevs/mai-core/environment/index"
import { FileMutation } from "@mdevs/mai-core/file-mutation"
import { FileWrite } from "@mdevs/mai-core/file-write"
import { Flag } from "@mdevs/mai-core/flag"
import { Formatter } from "@mdevs/mai-core/formatter"
import { InstructionBuiltIns } from "@mdevs/mai-core/instructions/builtins"
import { InstructionDiscovery } from "@mdevs/mai-core/instruction-discovery"
import { Instructions } from "@mdevs/mai-core/instructions/index"
import { Location } from "@mdevs/mai-core/location"
import { Mcp } from "@mdevs/mai-core/mcp/index"
import { Model } from "@mdevs/mai-core/model"
import { Project } from "@mdevs/mai-core/project"
import { Provider } from "@mdevs/mai-core/provider"
import { ReferenceInstructions } from "@mdevs/mai-core/reference/instructions"
import { AbsolutePath } from "@mdevs/mai-core/schema"
import { Session } from "@mdevs/mai-core/session"
import { SessionContext } from "@mdevs/mai-core/session/context"
import { SkillInstructions } from "@mdevs/mai-core/skill/instructions"
import { Workspace } from "@mdevs/mai-core/workspace"
import { LayerNode } from "@mdevs/mai-util/effect/layer-node"
import { Effect, Layer } from "effect"
import { testEffect } from "./lib/effect"
import { toolIdentity } from "./lib/tool"
import { PluginTestLayer } from "./plugin/fixture"

const workspaceID = Workspace.ID.make("wrk_codemode_api")
const directory = AbsolutePath.make("/workspace")
const project = { id: Project.ID.global, directory, canonical: directory }
const emptyInstructions = () => Effect.succeed(Instructions.empty)

/** What a real server's CodeModeApi returns; the sandbox must never reach it. */
const api = Layer.succeed(CodeModeApi.Service, {
  fetch: () => Effect.succeed(new Response("api-ok")),
})

const makeLayer = (sandbox: boolean) =>
  Layer.mergeAll(
    PluginTestLayer,
    AppNodeBuilder.build(LayerNode.group([SessionContext.node, FileMutation.node, FileWrite.node, Formatter.node]), [
      Location.node.replace(
        sandbox
          ? Layer.succeed(Location.Service, Location.Service.of({ directory, workspaceID, project }))
          : Location.boundNode({ directory: AbsolutePath.make("/project") }),
      ),
      ...(sandbox
        ? [
            Environment.node.replace(
              Layer.succeed(Environment.Service, Environment.workspace(workspaceID, Environment.makeMemoryDriver())),
            ),
          ]
        : []),
      CodeModeApi.node.replace(api),
      Flag.node.replace(Flag.testLayer([], { app: { channel: "local" } })),
      Mcp.node.replace(
        Layer.mock(Mcp.Service, {
          awaitStartup: () => Effect.void,
          instructions: () => Effect.succeed([]),
          tools: () => Effect.succeed([]),
        }),
      ),
      InstructionBuiltIns.node.replace(Layer.mock(InstructionBuiltIns.Service, { load: emptyInstructions })),
      InstructionDiscovery.node.replace(
        Layer.mock(InstructionDiscovery.Service, {
          project: true,
          global: true,
          claude: true,
          load: emptyInstructions,
        }),
      ),
      SkillInstructions.node.replace(Layer.mock(SkillInstructions.Service, { load: emptyInstructions })),
      ReferenceInstructions.node.replace(Layer.mock(ReferenceInstructions.Service, { load: emptyInstructions })),
    ]),
  )

const local = testEffect(makeLayer(false))
const sandbox = testEffect(makeLayer(true))

/** Selects a session in the layer's Location and runs one Code Mode program through its tool snapshot. */
const run = (ref: Location.Ref, code: string) =>
  Effect.gen(function* () {
    const agents = yield* Agent.Service
    const sessions = yield* Session.Service
    const context = yield* SessionContext.Service
    yield* agents.transform((editor) => editor.update(Agent.defaultID, (agent) => void (agent.mode = "primary")))
    const session = yield* sessions.create({
      location: ref,
      model: Model.Ref.make({ providerID: Provider.ID.make("openai"), id: Model.ID.make("gpt-5") }),
    })
    const selected = yield* context.select(session.id)
    const result = yield* selected.tools.execute({
      sessionID: session.id,
      agent: toolIdentity.agent,
      messageID: toolIdentity.messageID,
      call: { type: "tool-call", id: "call-codemode-api", name: "execute", input: { code } },
    })
    return result.content?.map((part) => (part.type === "text" ? part.text : "")).join("")
  })

const localRef = Location.Ref.make({ directory: AbsolutePath.make("/project") })
const sandboxRef = Location.Ref.make({ directory, workspaceID })

describe("SessionContext Code Mode API", () => {
  local.effect("reaches the server's API through mai-code:// fetch on the local environment", () =>
    Effect.gen(function* () {
      expect(yield* run(localRef, 'return await (await fetch("mai-code:///api/info")).text()')).toBe("api-ok")
    }),
  )

  sandbox.effect("makes CodeModeApi unavailable in a wrk_ workspace environment", () =>
    Effect.gen(function* () {
      expect(
        yield* run(sandboxRef, 'try { await fetch("mai-code:///api/info") } catch (error) { return error.message }'),
      ).toContain("mai-code:// URLs are unavailable in this environment.")
    }),
  )
})
