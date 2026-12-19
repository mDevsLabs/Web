import { Agent } from "@mdevs/mai-core/agent"
import { App } from "@mdevs/mai-core/app"
import { Artifact } from "@mdevs/mai-core/artifact"
import { BlobStore } from "@mdevs/mai-core/blob-store"
import { AISDK } from "@mdevs/mai-core/aisdk"
import { Automation } from "@mdevs/mai-core/automation"
import { Command } from "@mdevs/mai-core/command"
import { Config } from "@mdevs/mai-core/config"
import { Credential } from "@mdevs/mai-core/credential"
import { Database } from "@mdevs/mai-core/database/database"
import { aiHttpClient } from "@mdevs/mai-core/effect/app-node-platform"
import { Environment } from "@mdevs/mai-core/environment/index"
import { FileAccess } from "@mdevs/mai-core/file-access"
import { Flag } from "@mdevs/mai-core/flag"
import { LayerNodePlatform } from "@mdevs/mai-util/effect/app-node-platform"
import { AppProcess } from "@mdevs/mai-util/process"
import { LayerNode } from "@mdevs/mai-util/effect/layer-node"
import { Bus } from "@mdevs/mai-core/bus"
import { FileSystem } from "@mdevs/mai-core/filesystem"
import { FSUtil } from "@mdevs/mai-util/fs-util"
import { Global } from "@mdevs/mai-util/global"
import { Form } from "@mdevs/mai-core/form"
import { Generate } from "@mdevs/mai-core/generate"
import { InstructionDiscovery } from "@mdevs/mai-core/instruction-discovery"
import { Identity } from "@mdevs/mai-core/identity"
import { Integration } from "@mdevs/mai-core/integration"
import { Job } from "@mdevs/mai-core/job"
import { KV } from "@mdevs/mai-core/kv"
import { Location } from "@mdevs/mai-core/location"
import { Machines } from "@mdevs/mai-core/machine/machines"
import { Mcp } from "@mdevs/mai-core/mcp/index"
import { Model } from "@mdevs/mai-core/model"
import { ModelsDev } from "@mdevs/mai-core/models-dev"
import { Npm } from "@mdevs/mai-util/npm"
import { Plugin } from "@mdevs/mai-core/plugin"
import { PluginHooks } from "@mdevs/mai-core/plugin/hooks"
import { ProviderRefresh } from "@mdevs/mai-core/plugin/provider/refresh"
import { Provider } from "@mdevs/mai-core/provider"
import { PushList } from "@mdevs/mai-core/push/list"
import { PushSender } from "@mdevs/mai-core/push/sender"
import { Session } from "@mdevs/mai-core/session"
import { SessionInbox } from "@mdevs/mai-core/session/inbox"
import { SessionRunnerModel } from "@mdevs/mai-core/session/runner/model"
import { SharedCache } from "@mdevs/mai-core/shared-cache"
import { InstructionEntry } from "@mdevs/mai-core/session/instruction-entry"
import { PersistentPty } from "@mdevs/mai-core/persistent-pty"
import { LocationServiceMap } from "@mdevs/mai-core/location-service-map"
import { AppNodeBuilder } from "@mdevs/mai-core/effect/app-node-builder"
import { Permission } from "@mdevs/mai-core/permission"
import { Reference } from "@mdevs/mai-core/reference"
import { Rpc } from "@mdevs/mai-core/rpc"
import { Skill } from "@mdevs/mai-core/skill"
import { SkillDiscovery } from "@mdevs/mai-core/skill/discovery"
import { Watcher } from "@mdevs/mai-core/filesystem/watcher"
import { Tool } from "@mdevs/mai-core/tool"
import { Vcs } from "@mdevs/mai-core/vcs"
import { VideoGeneration } from "@mdevs/mai-core/video-generation"
import { WebSearch } from "@mdevs/mai-core/websearch"
import { Worktree } from "@mdevs/mai-core/worktree"
import { WorktreeStrategies } from "@mdevs/mai-core/worktree/strategies"
import { Effect, Layer } from "effect"
import { tempLocationLayer } from "../fixture/location"
import { emptyMcpLayer } from "../fixture/mcp"
import { offlineModels } from "../fixture/models"

const npmLayer = Layer.succeed(
  Npm.Service,
  Npm.Service.of({
    add: (name) => Effect.succeed({ directory: "", name }),
    resolve: (name) => Effect.succeed({ directory: "", name }),
    check: () => Effect.succeed(false),
    update: (name) => Effect.succeed({ directory: "", name }),
    follows: () => Effect.succeed(false),
    reject: () => Effect.succeed(false),
    which: () => Effect.undefined,
  }),
)

const generateLayer = Layer.succeed(
  Generate.Service,
  Generate.Service.of({
    text: () => Effect.succeed(""),
    speech: () => Effect.die("unused"),
    image: () => Effect.die("unused"),
    decisions: () => Effect.die("unused"),
    transcription: () => Effect.die("unused"),
    video: {
      start: () => Effect.die("unused"),
      status: () => Effect.die("unused"),
      result: () => Effect.die("unused"),
      cancel: () => Effect.die("unused"),
    },
  }),
)

const configLayer = Config.testLayer()

const permissionLayer = Layer.succeed(
  Permission.Service,
  Permission.Service.of({
    close: Effect.void,
    ask: (input) => Effect.succeed({ id: input.id ?? Permission.ID.create(), effect: "ask" }),
    assert: () => Effect.void,
    assertNotDenied: () => Effect.void,
    allows: () => Effect.succeed(false),
    reply: () => Effect.void,
    get: () => Effect.succeed(undefined),
    forSession: () => Effect.succeed([]),
    list: () => Effect.succeed([]),
    nested: () => Effect.void,
  }),
)

export const makePluginTestLayer = (
  permission = permissionLayer,
  generate = generateLayer,
  replacements: LayerNode.Replacements = [],
) =>
  AppNodeBuilder.build(
    LayerNode.group([
      App.node,
      AppProcess.node,
      FileSystem.node,
      FSUtil.node,
      Location.node,
      Npm.node,
      Credential.node,
      Config.node,
      Flag.node,
      Database.node,
      Environment.node,
      FileAccess.node,
      Global.node,
      Bus.node,
      Form.node,
      Generate.node,
      LayerNodePlatform.httpClient,
      aiHttpClient,
      Plugin.node,
      ProviderRefresh.node,
      Agent.node,
      Artifact.node,
      AISDK.node,
      Automation.node,
      BlobStore.node,
      Provider.node,
      Model.node,
      ModelsDev.node,
      Command.node,
      InstructionDiscovery.node,
      Identity.node,
      Integration.node,
      Job.node,
      KV.node,
      Machines.node,
      Mcp.node,
      SessionInbox.node,
      Session.node,
      SessionRunnerModel.node,
      SharedCache.node,
      InstructionEntry.node,
      PersistentPty.node,
      LocationServiceMap.node,
      Permission.node,
      PluginHooks.node,
      PushList.node,
      PushSender.node,
      Reference.node,
      Rpc.node,
      Skill.node,
      SkillDiscovery.node,
      Tool.node,
      Vcs.node,
      VideoGeneration.node,
      Watcher.node,
      WebSearch.node,
      Worktree.node,
      WorktreeStrategies.node,
    ]),
    [
      Location.node.replace(tempLocationLayer),
      Npm.node.replace(npmLayer),
      Config.node.replace(configLayer),
      Mcp.node.replace(emptyMcpLayer),
      Generate.node.replace(generate),
      Permission.node.replace(permission),
      offlineModels,
      ...replacements,
    ],
  ).pipe(Layer.provideMerge(configLayer))

export const PluginTestLayer = makePluginTestLayer()
