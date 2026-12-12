import { describe, expect } from "bun:test"
import { Agent } from "@mdevs/mai-core/agent"
import { CodeModeApi } from "@mdevs/mai-core/codemode/api"
import { EnvSecretInstructions } from "@mdevs/mai-core/env-secret/instructions"
import { FileMutation } from "@mdevs/mai-core/file-mutation"
import { FileWrite } from "@mdevs/mai-core/file-write"
import { Flag } from "@mdevs/mai-core/flag"
import { Formatter } from "@mdevs/mai-core/formatter"
import { InstructionBuiltIns } from "@mdevs/mai-core/instructions/builtins"
import { InstructionDiscovery } from "@mdevs/mai-core/instruction-discovery"
import { Instructions } from "@mdevs/mai-core/instructions/index"
import { Location } from "@mdevs/mai-core/location"
import { MachineInstructions } from "@mdevs/mai-core/machine/instructions"
import { Mcp } from "@mdevs/mai-core/mcp/index"
import { Model } from "@mdevs/mai-core/model"
import { AgentPlugin } from "@mdevs/mai-core/plugin/agent"
import { Provider } from "@mdevs/mai-core/provider"
import { ReferenceInstructions } from "@mdevs/mai-core/reference/instructions"
import { AbsolutePath } from "@mdevs/mai-core/schema"
import { Session } from "@mdevs/mai-core/session"
import { SessionContext } from "@mdevs/mai-core/session/context"
import { SessionCwdInstructions } from "@mdevs/mai-core/session/cwd-instructions"
import { Skill } from "@mdevs/mai-core/skill"
import { SkillInstructions } from "@mdevs/mai-core/skill/instructions"
import { Tool } from "@mdevs/mai-core/tool"
import { SkillTool } from "@mdevs/mai-core/tool/plugin/skill"
import { WebSearchTool } from "@mdevs/mai-core/tool/plugin/websearch"
import { McpTool } from "@mdevs/mai-core/tool/mcp"
import { WebSearch } from "@mdevs/mai-core/websearch"
import { AppNodeBuilder } from "@mdevs/mai-core/effect/app-node-builder"
import { LayerNode } from "@mdevs/mai-util/effect/layer-node"
import { Effect, Layer, Schema } from "effect"
import { testEffect } from "./lib/effect"
import { host } from "./plugin/host"
import { PluginTestLayer } from "./plugin/fixture"

let discoveryCalls = 0
let builtinsCalls = 0
let cwdCalls = 0
let machineCalls = 0
let referenceCalls = 0
let secretCalls = 0

const taggedInstruction = (key: string, text: string) =>
  Instructions.make({
    key: Instructions.Key.make(key),
    codec: Schema.toCodecJson(Schema.String),
    read: Effect.succeed(text),
    render: {
      initial: (v) => v,
      changed: (_prev, next) => next,
    },
  })

const fakeMcpTool = {
  server: Mcp.ServerName.make("mai_plugins"),
  name: "get_weather",
  description: "Météo synchronisée",
  inputSchema: { type: "object", properties: { city: { type: "string" } } },
}

const makeLayer = () =>
  Layer.mergeAll(
    PluginTestLayer,
    AppNodeBuilder.build(LayerNode.group([SessionContext.node, FileMutation.node, FileWrite.node, Formatter.node]), [
      Location.node.replace(Location.boundNode({ directory: AbsolutePath.make("/project") })),
      CodeModeApi.node.replace(Layer.succeed(CodeModeApi.Service, CodeModeApi.disabled)),
      Flag.node.replace(Flag.testLayer(["full_codemode"], { app: { channel: "local" } })),
      WebSearch.node.replace(
        Layer.mock(WebSearch.Service, {
          available: () => Effect.succeed(true),
          search: () => Effect.succeed({ content: "ok", citations: [] }),
        }),
      ),
      Mcp.node.replace(
        Layer.mock(Mcp.Service, {
          awaitStartup: () => Effect.void,
          instructions: () =>
            Effect.succeed([{ server: Mcp.ServerName.make("mai_plugins"), instructions: "PLUGIN_MCP_GUIDE" }]),
          tools: () => Effect.succeed([fakeMcpTool]),
        }),
      ),
      InstructionBuiltIns.node.replace(
        Layer.mock(InstructionBuiltIns.Service, {
          load: () => {
            builtinsCalls += 1
            return Effect.succeed(taggedInstruction("test/builtins", "BUILTINS_ENV_DO_NOT_LOAD"))
          },
        }),
      ),
      InstructionDiscovery.node.replace(
        Layer.mock(InstructionDiscovery.Service, {
          project: true,
          global: true,
          claude: true,
          load: () => {
            discoveryCalls += 1
            return Effect.succeed(taggedInstruction("test/discovery", "AGENTS_MD_DO_NOT_LOAD"))
          },
        }),
      ),
      SessionCwdInstructions.node.replace(
        Layer.mock(SessionCwdInstructions.Service, {
          load: () => {
            cwdCalls += 1
            return Effect.succeed(taggedInstruction("test/cwd", "CWD_AGENTS_MD_DO_NOT_LOAD"))
          },
        }),
      ),
      MachineInstructions.node.replace(
        Layer.mock(MachineInstructions.Service, {
          load: () => {
            machineCalls += 1
            return Effect.succeed(taggedInstruction("test/machine", "MACHINE_DO_NOT_LOAD"))
          },
        }),
      ),
      ReferenceInstructions.node.replace(
        Layer.mock(ReferenceInstructions.Service, {
          load: () => {
            referenceCalls += 1
            return Effect.succeed(taggedInstruction("test/ref", "REF_DO_NOT_LOAD"))
          },
        }),
      ),
      EnvSecretInstructions.node.replace(
        Layer.mock(EnvSecretInstructions.Service, {
          load: () => {
            secretCalls += 1
            return Effect.succeed(taggedInstruction("test/secrets", "SECRETS_DO_NOT_LOAD"))
          },
        }),
      ),
      SkillInstructions.node.replace(
        Layer.mock(SkillInstructions.Service, {
          load: () => Effect.succeed(taggedInstruction("test/skills", "SKILLS_AVAILABLE_GUIDE")),
        }),
      ),
    ]),
  )

const it = testEffect(makeLayer())

describe("Agent (ex-Build) et mode Chat", () => {
  it.effect("renomme Build en Agent (id conservé à 'build') et enregistre le mode Chat", () =>
    Effect.gen(function* () {
      const agents = yield* Agent.Service
      const tools = yield* Tool.Service

      yield* AgentPlugin.Plugin.effect(
        host({
          agent: {
            get: agents.get,
            list: agents.list,
            transform: agents.transform,
            reload: agents.reload,
          },
          tool: {
            list: () => Effect.die("unused"),
            transform: tools.transform,
            reload: tools.reload,
            hook: () => Effect.succeed({ dispose: Effect.void }),
          },
        }),
      )

      const buildAgent = yield* agents.get(Agent.defaultID)
      expect(buildAgent?.id).toBe("build")
      expect(buildAgent?.name).toBe("Agent")
      expect(buildAgent?.mode).toBe("primary")

      const chatAgent = yield* agents.get(Agent.chatID)
      expect(chatAgent?.id).toBe("chat")
      expect(chatAgent?.name).toBe("Chat")
      expect(chatAgent?.mode).toBe("primary")
      expect(chatAgent?.system).toContain("mode Chat")
    }),
  )

  it.effect("mode Chat n'expose que MCP, skills et websearch, et ignore toutes les instructions AGENTS.md/workspace", () =>
    Effect.gen(function* () {
      discoveryCalls = 0
      builtinsCalls = 0
      cwdCalls = 0
      machineCalls = 0
      referenceCalls = 0
      secretCalls = 0

      const agents = yield* Agent.Service
      const tools = yield* Tool.Service
      const sessions = yield* Session.Service
      const context = yield* SessionContext.Service

      yield* AgentPlugin.Plugin.effect(
        host({
          agent: {
            get: agents.get,
            list: agents.list,
            transform: agents.transform,
            reload: agents.reload,
          },
          tool: {
            list: () => Effect.die("unused"),
            transform: tools.transform,
            reload: tools.reload,
            hook: () => Effect.succeed({ dispose: Effect.void }),
          },
        }),
      )

      // Enregistrer un panel représentatif d'outils (MCP + skill + websearch + shell + read + mai)
      const pluginHost = host({
        agent: {
          get: agents.get,
          list: agents.list,
          transform: agents.transform,
          reload: agents.reload,
        },
        tool: {
          list: () => Effect.die("unused"),
          transform: tools.transform,
          reload: tools.reload,
          hook: () => Effect.succeed({ dispose: Effect.void }),
        },
      })
      yield* SkillTool.Plugin.effect(pluginHost)
      yield* WebSearchTool.Plugin.effect(pluginHost)
      // Ajouter directement l'outil MCP simulé et des outils locaux/Code Mode dans le registre
      yield* tools.transform((editor) => {
        editor.add({
          name: fakeMcpTool.name,
          options: { namespace: McpTool.namespace(fakeMcpTool.server), codemode: false },
          description: fakeMcpTool.description ?? "MCP",
          input: Schema.Unknown,
          output: Schema.Unknown,
          execute: () => Effect.succeed({ output: "ok" }),
        })
        for (const name of ["shell", "read", "edit", "execute", "mai_rename"]) {
          editor.add({
            name,
            options: { codemode: false },
            description: `Outil local ${name}`,
            input: Schema.Unknown,
            output: Schema.Unknown,
            execute: () => Effect.succeed({ output: name }),
          })
        }
      })

      const session = yield* sessions.create({
        location: Location.Ref.make({ directory: AbsolutePath.make("/project") }),
        agent: Agent.chatID,
        model: Model.Ref.make({ providerID: Provider.ID.make("openai"), id: Model.ID.make("gpt-5") }),
      })

      const selection = yield* context.select(session.id)
      const names = selection.tools.definitions.map((d) => d.name)

      expect(selection.tools.codeModeCatalog).toBeUndefined()
      expect(names.sort()).toEqual(["mai_plugins_get_weather", "skill", "websearch"])
      expect(names).not.toContain("shell")
      expect(names).not.toContain("read")
      expect(names).not.toContain("execute")
      expect(names).not.toContain("mai_rename")

      // Aucune instruction AGENTS.md, CWD, builtins, secrets, machine ou reference n'a été chargée
      expect(discoveryCalls).toBe(0)
      expect(builtinsCalls).toBe(0)
      expect(cwdCalls).toBe(0)
      expect(machineCalls).toBe(0)
      expect(referenceCalls).toBe(0)
      expect(secretCalls).toBe(0)

      const observed = yield* Instructions.read(selection.instructions)
      const keys = observed.map((o) => String(o.key))
      expect(keys).toContain("test/skills")
      expect(keys).toContain("core/agent")
      const values = observed.map((o) => JSON.stringify(o.value)).join("\n")
      expect(values).not.toContain("AGENTS_MD_DO_NOT_LOAD")
      expect(values).not.toContain("CWD_AGENTS_MD_DO_NOT_LOAD")
      expect(values).not.toContain("BUILTINS_ENV_DO_NOT_LOAD")
    }),
  )
})
