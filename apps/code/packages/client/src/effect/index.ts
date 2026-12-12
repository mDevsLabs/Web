// TODO: Keep additional network capabilities inside Schema and Protocol as the client grows; /effect must never import
// Core or Server. Preserve these datatype exports so internal model reorganizations do not require caller migrations.
import type { Effect } from "effect"
import type { MaiCode } from "./client.js"

export * from "./generated/index"
export { MaiCode } from "./client.js"
export type {
  AgentApi,
  AppApi,
  CommandApi,
  ConfigApi,
  EventApi,
  IntegrationApi,
  ModelApi,
  PluginApi,
  ProviderApi,
  ReferenceApi,
  RpcApi,
  RpcClient,
  WebSearchApi,
  SessionApi,
  SkillApi,
} from "./api.js"
export { Agent } from "@mdevs/mai-schema/agent"
export { Command } from "@mdevs/mai-schema/command"
export { Config } from "@mdevs/mai-schema/config"
export { Credential } from "@mdevs/mai-schema/credential"
export { Event } from "@mdevs/mai-schema/event"
export { EventLog } from "@mdevs/mai-schema/event-log"
export { FileSystem } from "@mdevs/mai-schema/filesystem"
export { Form } from "@mdevs/mai-schema/form"
export { Integration } from "@mdevs/mai-schema/integration"
export { Location } from "@mdevs/mai-schema/location"
export { Model } from "@mdevs/mai-schema/model"
export { Permission } from "@mdevs/mai-schema/permission"
export { PermissionSaved } from "@mdevs/mai-schema/permission-saved"
export { Project } from "@mdevs/mai-schema/project"
export { Worktree } from "@mdevs/mai-schema/worktree"
export { Vcs } from "@mdevs/mai-schema/vcs"
export { Provider } from "@mdevs/mai-schema/provider"
export { Pty } from "@mdevs/mai-schema/pty"
export { Question } from "@mdevs/mai-schema/question"
export { Reference } from "@mdevs/mai-schema/reference"
export { WebSearch } from "@mdevs/mai-schema/websearch"
export { AbsolutePath, RelativePath } from "@mdevs/mai-schema/schema"
export { Session } from "@mdevs/mai-schema/session"
export { SessionInbox } from "@mdevs/mai-schema/session-inbox"
export { SessionMessage } from "@mdevs/mai-schema/session-message"
export { Skill } from "@mdevs/mai-schema/skill"
export { Prompt } from "@mdevs/mai-schema/prompt"
export { PromptInput } from "@mdevs/mai-schema/prompt-input"
export type { MaiCodeEvent } from "@mdevs/mai-protocol/groups/event"
export type MaiCodeClient = Effect.Success<ReturnType<typeof MaiCode.make>>
