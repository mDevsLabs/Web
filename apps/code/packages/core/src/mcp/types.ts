import type { ConfigIdentity } from "@mdevs/mai-schema/config/identity"
import { ephemeral } from "@mdevs/mai-schema/event"
import { Mcp } from "@mdevs/mai-schema/mcp"
import { McpEvent } from "@mdevs/mai-schema/mcp-event"
import type { Session } from "@mdevs/mai-schema/session"
import type { Transport } from "@modelcontextprotocol/client"
import { Context, type Effect, type Latch, type Result, Schema, type Scope, type Stream, type Types } from "effect"
import type { Integration } from "../integration.js"
import type { State } from "../state.js"
import type { McpClient } from "./client.js"
import type { McpConnection } from "./connection.js"
import type { McpError } from "./errors.js"
import type { McpLifecycle } from "./lifecycle.js"
import type { McpTarget } from "./target.js"

export const ServerName = Schema.String.pipe(Schema.brand("MCP.ServerName"))
export type ServerName = typeof ServerName.Type
export const PromptsChanged = ephemeral({ type: "mcp.prompts.changed", schema: { server: Schema.String } })
/** Experimental: a server's MCP Skills list changed. */
export const SkillsChanged = ephemeral({ type: "mcp.skills.changed", schema: { server: Schema.String } })

export const Status = Mcp.Status
export type Status = Mcp.Status
export type ServerInfo = Mcp.Server

export interface ServerInstructions {
  readonly server: ServerName
  readonly instructions: string
}

/** Checked MCP tool definition tagged with the server that owns it. */
export type Tool = McpClient.Tool & { readonly server: ServerName; readonly codemode?: boolean }
export type ToolResultContent = McpClient.CallToolContent
export type ToolResult = McpClient.CallToolResult
export type Prompt = McpClient.Prompt & { readonly server: ServerName }
export type PromptResult = McpClient.GetPromptResult
/** Experimental: a skill entry a server lists through MCP Skills, a beta extension. */
export interface Skill {
  readonly server: ServerName
  readonly entry: McpClient.Skill
}

export const Resource = Mcp.Resource
export type Resource = Mcp.Resource
export const ResourceTemplate = Mcp.ResourceTemplate
export type ResourceTemplate = Mcp.ResourceTemplate
export const ResourceCatalog = Mcp.ResourceCatalog
export type ResourceCatalog = Mcp.ResourceCatalog
export const ResourceContent = Mcp.ResourceContent
export type ResourceContent = Mcp.ResourceContent
export const AppCallResult = Mcp.AppCallResult
export type AppCallResult = Mcp.AppCallResult

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("MCP.NotFoundError", {
  server: ServerName,
}) {
  override get message() {
    return `MCP server not found: ${this.server}`
  }
}

export class ToolCallError extends Schema.TaggedError<ToolCallError>()("MCP.ToolCallError", {
  server: ServerName,
  tool: Schema.String,
  message: Schema.String,
}) {}

export type ServerEntry = {
  readonly config: Mcp.ServerConfig
  readonly target: Result.Result<McpTarget.Target, McpError.InvalidConfigError>
  phase: McpLifecycle.Phase
  readonly startup: Latch.Latch
  readonly connection: McpConnection.Connection
  // The connection's tool list tagged for this server, rebuilt only when the connection lists again.
  tagged?: { readonly source: ReadonlyArray<McpClient.Tool>; readonly tools: ReadonlyArray<Tool> }
  // Set when a remote server is registered as an OAuth integration; the credential lives in the global store, under
  // the identity's own integration for a server that uses one (see credentialsOf).
  integrationID?: Integration.ID
  // The identity whose token this server is sent instead of its own OAuth.
  readonly identity?: string
  // That identity's definition when the server's sign-in was registered, to register it again when it changes.
  definition?: ConfigIdentity.Info
  // The credential that authenticated this connection (null for anonymous, undefined before first selection).
  credentialID?: string | null
  registration?: State.Registration
  // Set once the server connects: a remote server's 404 or 410 after that is a restart that forgot the session, not a
  // server that's gone.
  connected?: true
}

// A client-hosted MCP server attached over a connection the client opened. Internal: never listed,
// never reconciled against config, and removed entirely once its scope or connection closes.
// Connections attached under one name stack; the most recent live one serves the name's tools.
export type AttachedEntry = {
  readonly scope: Scope.Closeable
  readonly client: McpClient.Connection
  tools: ReadonlyArray<Tool>
  skills: ReadonlyArray<McpClient.Skill>
}

// How long a model call may wait for a server that is still connecting, counted from when it began.
export const STARTUP_GRACE_MS = 2_000

// Bounds re-listing the tools of an attached connection that takes over the top of its stack.
export const FALLBACK_LIST_TIMEOUT = "5 seconds"

// MCP elicitations are Location-scoped, not Session-scoped: the server cannot attribute them to a
// persisted session row, so their forms are owned by this opaque sentinel session identifier.
export const GLOBAL_ELICITATION_SESSION_ID = "global"
export const URL_ELICITATION_FIELD_KEY = "elicitation"

export const changes = {
  tools: McpEvent.ToolsChanged,
  resources: McpEvent.ResourcesChanged,
  prompts: PromptsChanged,
  skills: SkillsChanged,
} satisfies Record<McpConnection.Kind, unknown>

// Event IDs a subscription remembers to skip a duplicate the server replays.
export const SEEN_EVENTS = 100
export const MAX_CURSOR = 4096

export type Data = Map<ServerName, Types.DeepMutable<Mcp.ServerConfig>>

export type Editor = {
  list: () => readonly [ServerName, Types.DeepMutable<Mcp.ServerConfig>][]
  get: (server: ServerName | string) => Types.DeepMutable<Mcp.ServerConfig> | undefined
  set: (server: ServerName | string, config: Mcp.ServerConfig) => void
  update: (server: ServerName | string, update: (config: Types.DeepMutable<Mcp.ServerConfig>) => void) => void
  remove: (server: ServerName | string) => void
}

export interface Interface extends State.Transformable<Editor> {
  readonly servers: () => Effect.Effect<ServerInfo[]>
  readonly add: (server: ServerName | string, config: Mcp.ServerConfig) => Effect.Effect<void>
  readonly connect: (server: ServerName | string) => Effect.Effect<void, NotFoundError>
  readonly disconnect: (server: ServerName | string) => Effect.Effect<void, NotFoundError>
  readonly remove: (server: ServerName | string) => Effect.Effect<void, NotFoundError>
  /**
   * Attaches a client-hosted MCP server for the lifetime of the calling scope. Its tools are named after
   * `name` like any server's. Attaching a name again stacks the new connection on top: it serves the
   * name until it closes, then the most recent remaining connection takes over.
   */
  readonly attach: (name: string, transport: Transport) => Effect.Effect<void, McpClient.ConnectError, Scope.Scope>
  readonly tools: () => Effect.Effect<Tool[]>
  /**
   * Waits for servers that are still connecting, each until it settles or until its startup grace
   * window ends. Servers past their window never wait.
   */
  readonly awaitStartup: () => Effect.Effect<void>
  readonly callTool: (input: {
    readonly server: ServerName | string
    readonly name: string
    readonly args?: Record<string, unknown>
    readonly sessionID?: Session.ID
  }) => Effect.Effect<ToolResult, NotFoundError | ToolCallError>
  readonly instructions: () => Effect.Effect<ServerInstructions[]>
  readonly prompts: () => Effect.Effect<Prompt[]>
  readonly prompt: (input: {
    readonly server: ServerName | string
    readonly name: string
    readonly args?: Record<string, string>
  }) => Effect.Effect<PromptResult | undefined, NotFoundError | Error>
  readonly resourceCatalog: () => Effect.Effect<ResourceCatalog>
  readonly resources: (input: { readonly server: ServerName | string }) => Effect.Effect<ResourceCatalog, Error>
  readonly readResource: (input: {
    readonly server: ServerName | string
    readonly uri: string
  }) => Effect.Effect<ResourceContent | undefined, Error>
  /** Experimental: skills that connected servers list through MCP Skills. */
  readonly skills: () => Effect.Effect<Skill[]>
  /**
   * Experimental: reads one verified file of a skill from the server that listed it, its `SKILL.md` when `ref` is
   * omitted.
   */
  readonly readSkill: (input: {
    readonly server: ServerName | string
    readonly entry: McpClient.Skill
    readonly ref?: string
  }) => Effect.Effect<McpClient.SkillFile, NotFoundError | McpClient.SkillMismatchError | Error>
  /** Experimental: one skill of a server by its `SKILL.md` URI, listed or not (`skills/get`). No file is read. */
  readonly getSkill: (input: {
    readonly server: ServerName | string
    readonly uri: string
  }) => Effect.Effect<McpClient.Skill, NotFoundError | Error>
  /** Experimental: MCP Events of a connected server that offers them. */
  readonly events: (server: ServerName | string) => Effect.Effect<McpClient.Events | undefined, NotFoundError>
  /**
   * Experimental: follows an event type of a server from `position`, or from now. It reopens a broken stream and waits
   * for a disconnected server, skips events in `seen`, and yields each event with the position after it, a new
   * position when the cursor moves without one, and `pending` while it waits to reopen. Fails when the server
   * rejects or terminates the subscription, or is removed, disabled or offers no events.
   */
  readonly follow: (
    server: ServerName | string,
    input: {
      readonly name: string
      readonly arguments?: Schema.JsonObject
      readonly position?: EventPosition
    },
  ) => Stream.Stream<EventUpdate, Error>
  /**
   * Experimental: follows an event type of a server, publishing each event as `experimental.mcp.event` while the
   * server is connected, and resuming from the last cursor after a reconnect or a broken stream. Its status changes
   * publish `experimental.mcp.subscription.changed`. Subscribing again to the same server, name and arguments returns
   * the existing subscription. Subscriptions last as long as this service, and an ended one stays until unsubscribed.
   */
  readonly subscribe: (
    server: ServerName | string,
    input: {
      readonly name: string
      readonly arguments?: Schema.JsonObject
      /** Where to start; null starts from now, and omitted resumes an ended subscription or starts from now. */
      readonly cursor?: string | null
    },
  ) => Effect.Effect<Subscription, NotFoundError>
  /** Experimental: stops following a subscription. */
  readonly unsubscribe: (id: string) => Effect.Effect<void>
  /** Experimental: every subscription, with its status. */
  readonly subscriptions: () => Effect.Effect<ReadonlyArray<Subscription>>
}

export class Service extends Context.Service<Service, Interface>()("@mdevs/mai-MCP") {}

/**
 * Why `subscribe` cannot follow a server's events.
 * Experimental: MCP Events is a beta extension; may change without compatibility guarantees.
 */
export class EventsUnavailableError extends Schema.TaggedError<EventsUnavailableError>()("MCP.EventsUnavailableError", {
  server: ServerName,
  message: Schema.String,
}) {}

/**
 * An event type of a server, followed onto the bus as `experimental.mcp.event`.
 * Experimental: MCP Events is a beta extension; may change without compatibility guarantees.
 */
export interface Subscription {
  /** The same for every subscribe to this server, event name and arguments, within this Location. */
  readonly id: string
  readonly server: ServerName
  readonly name: string
  readonly arguments?: Schema.JsonObject
  readonly status: Mcp.SubscriptionStatus
  /** Where it resumes from: the last cursor the server sent. */
  readonly cursor: string | null
}

/**
 * Where following an event type resumes: the last cursor, and the latest event IDs it delivered, oldest first.
 * Experimental: MCP Events is a beta extension; may change without compatibility guarantees.
 */
export interface EventPosition {
  readonly cursor: string | null
  readonly seen: ReadonlyArray<string>
}

/** What `follow` yields. Experimental: MCP Events is a beta extension; may change without compatibility guarantees. */
export type EventUpdate =
  | {
      readonly type: "event"
      readonly event: Extract<McpClient.EventMessage, { type: "event" }>
      readonly position: EventPosition
      /** Events before this one may have been missed. */
      readonly truncated?: true
    }
  | { readonly type: "position"; readonly position: EventPosition }
  | { readonly type: "pending" }

export const Options = Schema.Struct({
  clientInfo: Schema.optional(
    Schema.Struct({
      name: Schema.String,
      version: Schema.String,
    }),
  ),
  reopen: Schema.optional(Schema.DurationFromString),
})
export type Options = typeof Options.Type
