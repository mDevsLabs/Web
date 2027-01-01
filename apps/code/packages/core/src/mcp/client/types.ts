import type {
  AuthProvider,
  CallToolResult as SdkCallToolResult,
  ElicitRequestFormParams,
  ElicitRequestParams,
  ElicitRequestURLParams,
  ElicitResult,
  GetPromptResult,
  Implementation,
  Prompt,
  ReadResourceResult,
  Resource,
  ResourceTemplateType,
  Transport,
} from "@modelcontextprotocol/client"
import type { Skill as SdkSkill, SkillFile as SdkSkillFile } from "@modelcontextprotocol/client/ext/skills"
import { SkillSchema } from "@modelcontextprotocol/core/ext/skills"
import { Context, Duration, Effect, Schema, type Stream } from "effect"
import type { ConfigMCP } from "@mdevs/mai-schema/config/mcp"
import type { Session } from "@mdevs/mai-schema/session"
import type { McpTarget } from "../target.js"
import type { SkillMismatchError } from "../errors.js"

export const DEFAULT_STARTUP_TIMEOUT = 30_000
export const DEFAULT_CATALOG_TIMEOUT = 30_000
export const DEFAULT_EXECUTION_TIMEOUT = 12 * 60 * 60 * 1_000 // 12 hours
export const ATTACHED_EXECUTION_TIMEOUT = 10 * 60 * 1_000 // 10 minutes
export const TERMINATE_TIMEOUT = 1_000
/** How long a server has to answer the version probe before it is taken for a legacy one. */
export const ProbeTimeout = Context.Reference<number>("@mdevs/mai-McpClient/ProbeTimeout", {
  defaultValue: () => 5_000,
})
// SEP-2243 HeaderMismatch; the SDK does not export the constant.
export const HEADER_MISMATCH = -32020

// MCP Events (SEP-3415), a beta extension on 2026-07-28. Every `notifications/events/*` names its stream by the
// JSON-RPC id of the `events/stream` request that opened it.
export const EVENTS = "io.modelcontextprotocol/events"
export const SUBSCRIPTION_ID = "io.modelcontextprotocol/subscriptionId"
// A stream is dead once three heartbeat intervals pass without a message: the server's grant, or the spec's
// recommended 30 seconds before the first grant arrives.
export const MISSED_HEARTBEATS = 3
export const UNGRANTED_SILENCE = Duration.seconds(30 * MISSED_HEARTBEATS)
export const EVENT_LIST_PAGES = 100
// A watch that was down for long resumes with at most this much backlog, not everything since its cursor.
export const REPLAY_LIMIT_MS = 60 * 60 * 1_000
// Client-side floor (above SEP-3415's 1s default) keeps a server from inducing a tight poll loop.
export const POLL_INTERVAL_FLOOR_MS = 3_000

/** Experimental: MCP Events is a beta extension; may change without compatibility guarantees. */
export const EventType = Schema.Struct({
  name: Schema.String,
  title: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  /** Any of "poll", "push" and "webhook"; modes added later pass through. */
  delivery: Schema.NonEmptyArray(Schema.String),
  inputSchema: Schema.Record(Schema.String, Schema.Unknown),
  payloadSchema: Schema.Record(Schema.String, Schema.Unknown),
})
export type EventType = typeof EventType.Type
const EventError = Schema.Struct({
  code: Schema.Int,
  message: Schema.String,
  data: Schema.optional(Schema.Record(Schema.String, Schema.Json)),
})
export type EventError = typeof EventError.Type
// An absent cursor means null: the event type has no replay.
const Cursor = Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefault(Effect.succeed(null)))
export const Subscription = Schema.Struct({ [SUBSCRIPTION_ID]: Schema.Union([Schema.String, Schema.Int]) })
const Subscribed = { _meta: Subscription }
// Each event type is decoded on its own, so one malformed type doesn't hide the rest.
export const EventList = Schema.toStandardSchemaV1(
  Schema.Struct({ events: Schema.Array(Schema.Unknown), nextCursor: Schema.optional(Schema.String) }),
)
export const decodeEventType = Schema.decodeUnknownOption(EventType)
const ISO_8601 =
  /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?(Z|[+-](0\d|1[0-4]):[0-5]\d)$/
export const AnyValue = Schema.toStandardSchemaV1(Schema.Unknown)
export const ActiveNotification = Schema.toStandardSchemaV1(
  Schema.Struct({
    cursor: Cursor,
    truncated: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
    heartbeatMs: Schema.Int.check(Schema.isGreaterThan(0)),
    ...Subscribed,
  }),
)
export const EventNotification = Schema.toStandardSchemaV1(
  Schema.Struct({
    eventId: Schema.String,
    name: Schema.String,
    timestamp: Schema.String.check(Schema.isPattern(ISO_8601)),
    data: Schema.Record(Schema.String, Schema.Json),
    cursor: Cursor,
    ...Subscribed,
  }),
)
export const HeartbeatNotification = Schema.toStandardSchemaV1(Schema.Struct({ cursor: Cursor, ...Subscribed }))
export const ErrorNotification = Schema.toStandardSchemaV1(Schema.Struct({ error: EventError, ...Subscribed }))
export const PollResult = Schema.toStandardSchemaV1(
  Schema.Struct({
    events: Schema.Array(
      Schema.Struct({
        eventId: Schema.String,
        name: Schema.String,
        timestamp: Schema.String.check(Schema.isPattern(ISO_8601)),
        data: Schema.Record(Schema.String, Schema.Json),
      }),
    ),
    cursor: Cursor,
    truncated: Schema.Boolean,
    hasMore: Schema.Boolean,
    nextPollMs: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
)

/**
 * One message on an event stream. Persist the latest non-null `cursor` to resume from it.
 * Experimental: MCP Events is a beta extension; may change without compatibility guarantees.
 */
export type EventMessage =
  /** The stream is live. Sent first, and again with `truncated` when the server skipped events it could not replay. */
  | { readonly type: "active"; readonly cursor: string | null; readonly truncated: boolean }
  | {
      readonly type: "event"
      readonly eventId: string
      readonly name: string
      readonly timestamp: string
      readonly data: { readonly [key: string]: Schema.Json }
      readonly cursor: string | null
    }
  /** Nothing matched; the server has checked up to `cursor`. */
  | { readonly type: "heartbeat"; readonly cursor: string | null }
  /** A recoverable failure, such as one failed upstream fetch; the stream stays open. */
  | { readonly type: "error"; readonly error: EventError }

// JSON-RPC errors that mean an `events/stream` request can never succeed as sent: unknown method, bad arguments, and
// the events extension's NotFound, Forbidden and Unsupported.
export const EVENT_STREAM_REJECTED = new Set([-32601, -32602, -32023, -32024, -32026])

export type { GetPromptResult, Prompt, ReadResourceResult, Resource, SdkCallToolResult }
/** Experimental: MCP Skills is a beta extension; may change without compatibility guarantees. */
export type Skill = SdkSkill
export type SkillFile = SdkSkillFile
export type ResourceTemplate = ResourceTemplateType

/** Skill entries saved from an earlier listing, keeping those that still match the SDK's skill entry schema. */
export const decodeSkills = (entries: ReadonlyArray<unknown>): ReadonlyArray<Skill> =>
  entries.flatMap((entry) => {
    const parsed = SkillSchema.safeParse(entry)
    return parsed.success ? [parsed.data] : []
  })

/** A listed tool, keeping the server's fields except `icons`, each only when it has the right type. */
export interface Tool {
  readonly name: string
  readonly title?: string
  readonly description?: string
  readonly inputSchema: {
    readonly type: "object"
    readonly properties?: Record<string, unknown>
    readonly required?: string[]
    readonly [key: string]: unknown
  }
  readonly outputSchema?: Record<string, unknown>
  readonly annotations?: Record<string, unknown>
  readonly execution?: Record<string, unknown>
  readonly _meta?: Record<string, unknown>
}

export type CallToolContent =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "media"; readonly data: string; readonly mimeType: string; readonly uri?: string }

export interface CallToolResult {
  readonly isError: boolean
  readonly structured?: unknown
  readonly content: ReadonlyArray<CallToolContent>
  /** The content blocks as the server sent them, for MCP App views; `content` is what the model gets. */
  readonly blocks: ReadonlyArray<Record<string, unknown>>
  readonly meta?: Record<string, unknown>
}

export type ElicitationFormParams = ElicitRequestFormParams
export type ElicitationParams = ElicitRequestParams
export type ElicitationResult = ElicitResult

export interface ElicitationHandler {
  readonly create: (input: {
    readonly server: string
    readonly params: ElicitationParams
    readonly signal: AbortSignal
  }) => Effect.Effect<ElicitationResult, Error>
  /**
   * Legacy era only: the server announces that a URL-mode elicitation finished out of band. Removed in
   * 2026-07-28, where the client learns the outcome by retrying, but legacy servers still send it and
   * it lets the form settle without the user re-running the tool.
   */
  readonly complete: (input: {
    readonly server: string
    readonly elicitationID: ElicitRequestURLParams["elicitationId"]
  }) => Effect.Effect<void>
}

/** For a request that can come back asking for input: tool calls, prompts and resource reads. */
export interface PerRequest {
  /**
   * Answers the elicitations this request causes instead of the connection's handler, for a connection
   * that serves several callers. 2026-07-28 only.
   */
  readonly elicitation?: ElicitationHandler["create"]
}

/** Handle over a connected MCP server that keeps the SDK `Client` out of the rest of core. */
export interface Connection {
  /** True when the connection negotiated revision 2026-07-28 or later; false is the initialize handshake. */
  readonly modern: boolean
  /** The protocol revision the connection negotiated, such as "2025-11-25". */
  readonly protocolVersion: string | undefined
  /** Display title from `serverInfo.title`, when the server provides one. */
  readonly title: string | undefined
  readonly instructions: string | undefined
  readonly tools: () => Effect.Effect<Tool[], Error>
  readonly prompts: () => Effect.Effect<Prompt[], Error>
  readonly resources: (options?: { readonly refresh?: boolean }) => Effect.Effect<Resource[], Error>
  readonly resourceTemplates: (options?: { readonly refresh?: boolean }) => Effect.Effect<ResourceTemplateType[], Error>
  /** Resolves to undefined when the server does not advertise resources. */
  readonly readResource: (
    input: { readonly uri: string } & PerRequest,
  ) => Effect.Effect<ReadResourceResult | undefined, Error>
  readonly prompt: (
    input: {
      readonly name: string
      readonly args?: Record<string, string>
    } & PerRequest,
  ) => Effect.Effect<GetPromptResult, Error>
  readonly callTool: (
    input: {
      readonly name: string
      readonly args?: Record<string, unknown>
      readonly sessionID?: Session.ID
    } & PerRequest,
  ) => Effect.Effect<CallToolResult, Error>
  /** MCP Events, when the connection declared them and negotiated 2026-07-28 with a server that offers them. Experimental; see `Events`. */
  readonly events: Events | undefined
  /** MCP Skills, when the server offers them with resources. Experimental; see `Skills`. */
  readonly skills: Skills | undefined
  readonly onClose: (callback: (reason: string) => void) => void
  readonly onSessionExpired: (callback: () => void) => void
  readonly onToolsChanged: (callback: () => void) => void
  readonly onPromptsChanged: (callback: () => void) => void
  readonly onResourcesChanged: (callback: () => void) => void
}

/** Experimental: MCP Events is a beta extension; may change without compatibility guarantees. */
export interface Events {
  /** Every event type the server offers (`events/list`), leaving out those whose schemas can't be used. */
  readonly list: () => Effect.Effect<ReadonlyArray<EventType>, Error>
  /**
   * Fails with EventStreamRejectedError when an event type is unknown, offers neither push nor poll delivery, or
   * doesn't accept these arguments. `stream` runs the same check before opening.
   */
  readonly check: (input: {
    readonly name: string
    readonly arguments?: Record<string, unknown>
  }) => Effect.Effect<void, Error>
  /**
   * Push delivery (`events/stream`), falling back to polling (`events/poll`) when only poll is offered, from `cursor`
   * or from now. Ends when the server closes a push stream. Fails with EventStreamRejectedError when the server
   * refuses the subscription, EventStreamTerminatedError when it ends a push stream, and with another error when a
   * push stream breaks or misses three heartbeats, after which it can be opened again from the last cursor.
   * Interrupting it cancels it. Events whose name or data don't match the event type are dropped.
   */
  readonly stream: (input: {
    readonly name: string
    readonly arguments?: Record<string, unknown>
    readonly cursor?: string | null
    /** Replays nothing older than this, even from an older cursor. Defaults to an hour when resuming from a cursor. */
    readonly maxAgeMs?: number
  }) => Stream.Stream<EventMessage, Error>
}

/** Experimental: MCP Skills is a beta extension; may change without compatibility guarantees. */
export interface Skills {
  /** Every valid skill the server lists (`skills/list`); invalid entries are logged and skipped. No file is read. */
  readonly list: () => Effect.Effect<ReadonlyArray<Skill>, Error>
  /**
   * Reads one file of a listed skill, its `SKILL.md` when `ref` is omitted, and verifies its size, digest and, for
   * `SKILL.md`, frontmatter against the entry.
   */
  readonly read: (skill: Skill, ref?: string) => Effect.Effect<SkillFile, SkillMismatchError | Error>
  /** One skill by its `SKILL.md` URI, listed or not (`skills/get`). No file is read. */
  readonly get: (uri: string) => Effect.Effect<Skill, Error>
}

/** An MCP server reached over a transport someone else already opened, such as a client socket. */
export interface Attached {
  readonly type: "attached"
  readonly transport: Transport
  /** Defaults to "legacy": attached clients run ordinary SDK servers over the initialize handshake. */
  readonly protocol?: ConfigMCP.Protocol
}

export interface ConnectOptions {
  readonly server: string
  readonly target: McpTarget.Target | Attached
  /** Resolves a relative stdio `cwd` and is the default one, and is the root `roots/list` answers with. */
  readonly directory: string
  /** Remote only. A 401 the provider cannot recover from ends in UnauthorizedError → needs_auth. */
  readonly authProvider?: AuthProvider
  readonly elicitation?: ElicitationHandler
  readonly clientInfo?: Implementation
  /** False declares no roots and leaves `roots/list` unanswered, for a connection no one directory owns. */
  readonly roots?: boolean
  /** Experimental: declares MCP Events, a beta extension, and exposes `Connection.events` for a 2026-07-28 server that offers them. */
  readonly events?: boolean
  /** Experimental: declares MCP Skills, a beta extension, and exposes `Connection.skills` for a server that offers them. */
  readonly skills?: boolean
  /** Experimental: declares MCP Apps, so servers attach their interactive views to the tools they list. */
  readonly apps?: boolean
}
