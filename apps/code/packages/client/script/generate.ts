import { NodeFileSystem } from "@effect/platform-node"
import { compile, emitEffectImported, emitEffectShape, emitPromise, write } from "@mdevs/mai-httpapi-codegen"
import {
  ClientApi,
  clientNamespace,
  deprecatedClientPaths,
  effectOmitEndpoints,
  groupNames,
  promiseOmitEndpoints,
} from "@mdevs/mai-protocol/client"
import { Agent } from "@mdevs/mai-schema/agent"
import { Artifact } from "@mdevs/mai-schema/artifact"
import { Automation } from "@mdevs/mai-schema/automation"
import { BlobStore } from "@mdevs/mai-schema/blob-store"
import { Command } from "@mdevs/mai-schema/command"
import { Config } from "@mdevs/mai-schema/config"
import { Credential } from "@mdevs/mai-schema/credential"
import { EnvSecret } from "@mdevs/mai-schema/env-secret"
import { Event } from "@mdevs/mai-schema/event"
import { EventLog } from "@mdevs/mai-schema/event-log"
import { FileDiff } from "@mdevs/mai-schema/file-diff"
import { FileSystem } from "@mdevs/mai-schema/filesystem"
import { Form } from "@mdevs/mai-schema/form"
import { Generate } from "@mdevs/mai-schema/generate"
import { Instruction } from "@mdevs/mai-schema/instruction"
import { InstructionEntry } from "@mdevs/mai-schema/instruction-entry"
import { Integration } from "@mdevs/mai-schema/integration"
import { Job } from "@mdevs/mai-schema/job"
import { Location } from "@mdevs/mai-schema/location"
import { Mcp } from "@mdevs/mai-schema/mcp"
import { Model } from "@mdevs/mai-schema/model"
import { Money } from "@mdevs/mai-schema/money"
import { Permission } from "@mdevs/mai-schema/permission"
import { PermissionSaved } from "@mdevs/mai-schema/permission-saved"
import { Plugin } from "@mdevs/mai-schema/plugin"
import { Project } from "@mdevs/mai-schema/project"
import { Worktree } from "@mdevs/mai-schema/worktree"
import { AgentAttachment, FileAttachment, Prompt, PromptMention } from "@mdevs/mai-schema/prompt"
import { PromptInput } from "@mdevs/mai-schema/prompt-input"
import { Provider } from "@mdevs/mai-schema/provider"
import { Pty } from "@mdevs/mai-schema/pty"
import { Push } from "@mdevs/mai-schema/push"
import { PtyTicket } from "@mdevs/mai-schema/pty-ticket"
import { Question } from "@mdevs/mai-schema/question"
import { Reference } from "@mdevs/mai-schema/reference"
import { AbsolutePath, RelativePath } from "@mdevs/mai-schema/schema"
import { Session } from "@mdevs/mai-schema/session"
import { SessionAsset } from "@mdevs/mai-schema/session-asset"
import { SessionContextUsage } from "@mdevs/mai-schema/session-context-usage"
import { SessionMessage } from "@mdevs/mai-schema/session-message"
import { SessionInbox } from "@mdevs/mai-schema/session-inbox"
import { Shell } from "@mdevs/mai-schema/shell"
import { Skill } from "@mdevs/mai-schema/skill"
import { Snapshot } from "@mdevs/mai-schema/snapshot"
import { UsageLimits } from "@mdevs/mai-schema/usage-limits"
import { Vcs } from "@mdevs/mai-schema/vcs"
import { WebSearch } from "@mdevs/mai-schema/websearch"
import { Workspace } from "@mdevs/mai-schema/workspace"
import { Effect, Schema } from "effect"
import { fileURLToPath } from "url"

const promiseContract = compile(ClientApi, {
  groupNames,
  omitEndpoints: promiseOmitEndpoints,
  namespace: clientNamespace,
  aliases: deprecatedClientPaths,
})
const effectContract = compile(ClientApi, {
  groupNames,
  omitEndpoints: effectOmitEndpoints,
  namespace: clientNamespace,
  aliases: deprecatedClientPaths,
})
const effectTypeReferences = [
  ...namespaceTypes("Agent", "@mdevs/mai-schema/agent", Agent),
  ...namespaceTypes("Artifact", "@mdevs/mai-schema/artifact", Artifact),
  ...namespaceTypes("BlobStore", "@mdevs/mai-schema/blob-store", BlobStore),
  ...namespaceTypes("Automation", "@mdevs/mai-schema/automation", Automation),
  ...namespaceTypes("Command", "@mdevs/mai-schema/command", Command),
  ...namespaceTypes("Config", "@mdevs/mai-schema/config", Config),
  ...namespaceTypes("Credential", "@mdevs/mai-schema/credential", Credential),
  ...namespaceTypes("EnvSecret", "@mdevs/mai-schema/env-secret", EnvSecret),
  ...namespaceTypes("Event", "@mdevs/mai-schema/event", Event),
  ...namespaceTypes("EventLog", "@mdevs/mai-schema/event-log", EventLog),
  ...namespaceTypes("FileDiff", "@mdevs/mai-schema/file-diff", FileDiff),
  ...namespaceTypes("FileSystem", "@mdevs/mai-schema/filesystem", FileSystem),
  ...namespaceTypes("Form", "@mdevs/mai-schema/form", Form),
  ...namespaceTypes("Generate", "@mdevs/mai-schema/generate", Generate),
  ...namespaceTypes("Instruction", "@mdevs/mai-schema/instruction", Instruction),
  ...namespaceTypes("InstructionEntry", "@mdevs/mai-schema/instruction-entry", InstructionEntry),
  ...namespaceTypes("Integration", "@mdevs/mai-schema/integration", Integration),
  ...namespaceTypes("Job", "@mdevs/mai-schema/job", Job),
  typeReference("Location.PublicRef", "@mdevs/mai-schema/location", Location.PublicRef),
  typeReference("Location.PublicInfo", "@mdevs/mai-schema/location", Location.PublicInfo),
  ...namespaceTypes("Mcp", "@mdevs/mai-schema/mcp", Mcp),
  ...namespaceTypes("Model", "@mdevs/mai-schema/model", Model),
  ...namespaceTypes("Money", "@mdevs/mai-schema/money", Money),
  ...namespaceTypes("Permission", "@mdevs/mai-schema/permission", Permission),
  ...namespaceTypes("PermissionSaved", "@mdevs/mai-schema/permission-saved", PermissionSaved),
  ...namespaceTypes("Plugin", "@mdevs/mai-schema/plugin", Plugin),
  ...namespaceTypes("Project", "@mdevs/mai-schema/project", Project),
  ...namespaceTypes("Worktree", "@mdevs/mai-schema/worktree", Worktree),
  ...namespaceTypes("PromptInput", "@mdevs/mai-schema/prompt-input", PromptInput),
  ...namespaceTypes("Provider", "@mdevs/mai-schema/provider", Provider),
  ...namespaceTypes("Pty", "@mdevs/mai-schema/pty", Pty),
  ...namespaceTypes("Push", "@mdevs/mai-schema/push", Push),
  ...namespaceTypes("PtyTicket", "@mdevs/mai-schema/pty-ticket", PtyTicket),
  ...namespaceTypes("Question", "@mdevs/mai-schema/question", Question),
  ...namespaceTypes("Reference", "@mdevs/mai-schema/reference", Reference),
  ...namespaceTypes("Session", "@mdevs/mai-schema/session", Session),
  ...namespaceTypes("SessionAsset", "@mdevs/mai-schema/session-asset", SessionAsset),
  ...namespaceTypes("SessionContextUsage", "@mdevs/mai-schema/session-context-usage", SessionContextUsage),
  ...namespaceTypes("SessionMessage", "@mdevs/mai-schema/session-message", SessionMessage),
  ...namespaceTypes("SessionInbox", "@mdevs/mai-schema/session-inbox", SessionInbox),
  ...namespaceTypes("Shell", "@mdevs/mai-schema/shell", Shell),
  ...namespaceTypes("Skill", "@mdevs/mai-schema/skill", Skill),
  ...namespaceTypes("Snapshot", "@mdevs/mai-schema/snapshot", Snapshot),
  ...namespaceTypes("UsageLimits", "@mdevs/mai-schema/usage-limits", UsageLimits),
  ...namespaceTypes("Vcs", "@mdevs/mai-schema/vcs", Vcs),
  ...namespaceTypes("WebSearch", "@mdevs/mai-schema/websearch", WebSearch),
  ...namespaceTypes("Workspace", "@mdevs/mai-schema/workspace", Workspace),
  typeReference("Prompt", "@mdevs/mai-schema/prompt", Prompt),
  typeReference("PromptMention", "@mdevs/mai-schema/prompt", PromptMention),
  typeReference("FileAttachment", "@mdevs/mai-schema/prompt", FileAttachment),
  typeReference("AgentAttachment", "@mdevs/mai-schema/prompt", AgentAttachment),
  typeReference("AbsolutePath", "@mdevs/mai-schema/schema", AbsolutePath),
  typeReference("RelativePath", "@mdevs/mai-schema/schema", RelativePath),
]

await Effect.runPromise(
  Effect.all(
    [
      write(
        emitPromise(promiseContract, {
          mutableOutputs: true,
        }),
        fileURLToPath(new URL("../src/promise/generated", import.meta.url)),
      ),
      write(
        emitEffectImported(effectContract, {
          module: "../../contract",
          api: "ClientApi",
          shapeModule: "../api/api.js",
        }),
        fileURLToPath(new URL("../src/effect/generated", import.meta.url)),
      ),
      write(
        emitEffectShape(effectContract, {
          typeReferences: effectTypeReferences,
          outputTypes: {
            "event.subscribe": {
              name: "MaiCodeEvent",
              import: 'import type { MaiCodeEvent } from "@mdevs/mai-protocol/groups/event"',
            },
          },
        }),
        fileURLToPath(new URL("../src/effect/api", import.meta.url)),
      ),
    ],
    { concurrency: 3, discard: true },
  ).pipe(Effect.provide(NodeFileSystem.layer)),
)

function namespaceTypes(namespace: string, module: string, values: object) {
  return Object.entries(values).flatMap(([name, schema]) =>
    Schema.isSchema(schema) ? [typeReference(`${namespace}.${name}`, module, schema)] : [],
  )
}

function typeReference(name: string, module: string, schema: Schema.Top) {
  return {
    schema,
    name,
    import: `import type { ${name.split(".")[0]} } from ${JSON.stringify(module)}`,
  }
}
