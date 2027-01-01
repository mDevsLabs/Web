// Client data layer: apply server events and cache API reads into a Solid store.
// Prefer straightforward projection. Invalidated reads revalidate serially so an older
// response cannot commit after its replacement. Reconnect invalidates cached reads;
// active UI owners decide what to sync again.

import type {
  AgentInfo,
  CommandInfo,
  ConfigEntry,
  FormInfo,
  IntegrationInfo,
  JobInfo,
  LocationRef,
  LocationGetOutput,
  McpResource,
  McpServer,
  ModelInfo,
  PermissionSavedInfo,
  PermissionRequest,
  Project,
  ProviderInfo,
  ReferenceInfo,
  SessionMessageInfo,
  SessionInfo,
  SessionInboxInfo,
  ShellInfo,
  SkillInfo,
  ToolContent,
  UsageLimitsInfo,
  VcsInfo,
  MaiCodeEvent,
  MaiCodeClient,
  WebSearchProvider,
} from "../promise"
import { ClientError, type SessionPromptInput } from "../promise"

export type DataSessionStatus = "idle" | "running"
/**
 * Where a pending user prompt stands relative to the runner: `starting` is promoted at the next idle boundary,
 * `steering` waits for the next step boundary of an execution that already delivered input, `stranded` outlived an
 * execution that ended without delivering it, and `queued` waits for every steer to drain.
 */
export type DataPendingStatus = "starting" | "steering" | "stranded" | "queued"
export type MaiCodeEventMap = { [Type in MaiCodeEvent["type"]]: Extract<MaiCodeEvent, { type: Type }> }

export type CreateDataInput = {
  readonly api: () => MaiCodeClient
  readonly directory: string
  /** Raw-message window used for an initial transcript read. Older pages retain their normal size. */
  readonly initialMessageLimit?: () => number
  readonly event: {
    readonly on: <Type extends MaiCodeEvent["type"]>(
      type: Type,
      handler: (event: MaiCodeEventMap[Type]) => void,
    ) => () => void
    readonly listen: (handler: (event: { name: MaiCodeEvent["type"]; details: MaiCodeEvent }) => void) => () => void
  }
  readonly connection?: {
    readonly status: () => "connected" | "connecting" | "reconnecting"
  }
  /** Receives failed event-driven reads. Explicit reads still reject to their caller. */
  readonly onError?: (error: unknown) => void
  /**
   * Drops the payload of inline `data:` files in tool results before they enter the store. For clients that never
   * render tool-result files: a session full of screenshots otherwise keeps hundreds of MB of base64 alive. A function
   * is read for each message and event, so a client can follow a setting that changes while it runs.
   */
  readonly omitToolFileData?: boolean | (() => boolean)
}

export const messagePageLimit = 20
// Sizes of the older pages that a new read of the newest page may read to reach the loaded history. They grow: a
// short gap costs one small page, and the longest gap that is closed costs three requests.
export const bridgePageLimits = [20, 40, 140]
// Trailing window for event bursts that each ask for the same refetch.
export const settleMs = 150

// Global MCP elicitations temporarily use "global" instead of a real session ID, so the
// server cannot recover their Location when settling them. Preserve the event Location
// until MCP elicitations carry session ownership.
export type FormWithLocation = FormInfo & { readonly location?: LocationRef }
export type ShellWithLocation = ShellInfo & { readonly location: LocationRef }

export type LocationData = {
  info?: LocationGetOutput
  vcs?: VcsInfo
  agent?: AgentInfo[]
  command?: CommandInfo[]
  config?: ConfigEntry[]
  integration?: IntegrationInfo[]
  mcpServer?: McpServer[]
  mcpResource?: McpResource[]
  model?: ModelInfo[]
  provider?: ProviderInfo[]
  reference?: ReferenceInfo[]
  websearch?: WebSearchProvider[]
  // The Go allowance and Console budgets of the MaiCode Console workspace the location is signed in to; null when it
  // isn't signed in.
  usageLimits?: UsageLimitsInfo | null
  // Currently running shell commands for this location, keyed by shell id. Entries are removed
  // once the command exits or is deleted, so this only ever holds in-flight shells.
  shell?: Record<string, ShellWithLocation>
  skill?: SkillInfo[]
  // Resolved feature flags the server reports for clients; a flag not listed is off.
  flags?: Record<string, boolean>
}

export type Store = {
  session: {
    info: Record<string, SessionInfo>
    missing: Record<string, true | undefined>
    // Family index keyed by a family's root (or furthest-known-ancestor when the
    // true root is not yet loaded). The value is a flat deduplicated list of every
    // session ID in that family, including the key itself once its info arrives.
    family: Record<string, string[]>
    active: Record<string, DataSessionStatus>
    message: Record<string, SessionMessageInfo[]>
    messageCursor: Record<string, string | undefined>
    messageLoading: Record<string, boolean>
    pending: Record<string, SessionInboxInfo[]>
    permission: Record<string, PermissionRequest[]>
    // Pending forms keyed by owner: a session ID or the temporary "global" elicitation sentinel.
    form: Record<string, FormWithLocation[]>
  }
  project: {
    info: Record<string, Project>
    permission: Record<string, PermissionSavedInfo[]>
  }
  location: Record<string, LocationData>
  // Running background jobs keyed by job id, for the session trees that synced them. Settled jobs are removed.
  job: Record<string, JobInfo>
  // Job ids the server listed for each synced tree root (it filters descendants itself), plus ids that events added
  // for owners known to be in the tree. Loaded session info only reaches direct children, so walking parents alone
  // would drop a grandchild's jobs.
  jobTree: Record<string, Record<string, true>>
}

export function locationKey(location: LocationRef) {
  return JSON.stringify([location.directory, location.workspaceID])
}

export const catalogEvents = [
  "provider.updated",
  "model.updated",
  "agent.updated",
  "command.updated",
  "skill.updated",
] as const
export type CatalogEvent = (typeof catalogEvents)[number]

export function isCatalogEvent(type: string): type is CatalogEvent {
  return catalogEvents.some((catalog) => catalog === type)
}

export function locationQuery(ref: LocationRef) {
  return { directory: ref.directory }
}

export function optimisticFiles(files: SessionPromptInput["files"]) {
  const items = files?.flatMap((file) => {
    if (!file.uri.startsWith("data:")) return []
    const comma = file.uri.indexOf(",")
    if (comma < 0) return []
    const header = file.uri.slice(5, comma)
    const parts = header.split(";")
    if (!parts.slice(1).some((part) => part.toLowerCase() === "base64")) return []
    const item: NonNullable<Extract<SessionInboxInfo, { type: "user" }>["payload"]["files"]>[number] = {
      data: file.uri.slice(comma + 1),
      mime: parts[0] || "application/octet-stream",
      source: { type: "inline" },
    }
    if (file.name !== undefined) item.name = file.name
    if (file.description !== undefined) item.description = file.description
    if (file.mention !== undefined) item.mention = { ...file.mention }
    return [item]
  })
  return items?.length ? items : undefined
}

// Keeps an empty `data:<mime>;base64,` URI so the item still says what it was. It is built from `mime` because any
// slice of the original URI is a V8 sliced string that keeps the whole payload alive.
export function omitFileData(content: [ToolContent, ...ToolContent[]]): [ToolContent, ...ToolContent[]] {
  const omit = (item: ToolContent): ToolContent =>
    item.type === "file" && item.uri.startsWith("data:") ? { ...item, uri: `data:${item.mime};base64,` } : item
  return [omit(content[0]), ...content.slice(1).map(omit)]
}

export const hasFileData = (part: Extract<SessionMessageInfo, { type: "assistant" }>["content"][number]) =>
  part.type === "tool" &&
  "content" in part.state &&
  !!part.state.content?.some((item) => item.type === "file" && item.uri.startsWith("data:"))

// A tool file whose `data:` payload `omitFileData` emptied.
export const isDroppedFile = (item: ToolContent) => item.type === "file" && item.uri === `data:${item.mime};base64,`

export const hasDroppedFileData = (message: SessionMessageInfo) =>
  message.type === "assistant" &&
  message.content.some(
    (part) => part.type === "tool" && "content" in part.state && !!part.state.content?.some(isDroppedFile),
  )

// A message that later events still change. A client that missed those events holds it as it was.
export const unsettled = (message: SessionMessageInfo) =>
  message.type === "assistant"
    ? !message.time.completed ||
      message.content.some(
        (part) => part.type === "tool" && (part.state.status === "streaming" || part.state.status === "running"),
      )
    : (message.type === "shell" || message.type === "compaction") && message.status === "running"

// Whether messages lie between the loaded history and a newer read of the transcript, both oldest first: neither
// starts inside the other.
export function apart(history: SessionMessageInfo[], fetched: SessionMessageInfo[]) {
  const oldest = history[0]
  const first = fetched[0]
  if (!oldest || !first) return false
  return !history.some((item) => item.id === first.id) && !fetched.some((item) => item.id === oldest.id)
}

// The loaded messages older than a newer read of the transcript, or undefined when the read does not start inside
// the loaded history.
export function before(history: SessionMessageInfo[], fetched: SessionMessageInfo[]) {
  const at = history.findIndex((item) => item.id === fetched[0]?.id)
  return at < 0 ? undefined : history.slice(0, at)
}

// Returns the same message when there is nothing to drop, so the store keeps its objects.
export function omitMessageFileData(message: SessionMessageInfo): SessionMessageInfo {
  if (message.type !== "assistant" || !message.content.some(hasFileData)) return message
  return {
    ...message,
    content: message.content.map((part) =>
      part.type === "tool" && "content" in part.state && part.state.content
        ? { ...part, state: { ...part.state, content: omitFileData(part.state.content) } }
        : part,
    ),
  }
}

export function formRequestOptions(sessionID: string, ref?: LocationRef) {
  if (sessionID !== "global" || !ref) return undefined
  return {
    headers: {
      "x-mai-directory": encodeURIComponent(ref.directory),
    },
  }
}

export function createSync() {
  // `started` is false while a reload waits for the load it replaces. Invalidations that land in
  // that window are already covered, since the reload has not read anything yet.
  type Pending = { promise: Promise<void>; invalidated: boolean; started: boolean }
  const state = new Map<string, true | Pending>()
  const start = (key: string, load: () => Promise<void>, wait?: Promise<void>) => {
    const entry: Pending = { promise: Promise.resolve(), invalidated: false, started: !wait }
    state.set(key, entry)
    const run = () => {
      entry.started = true
      return load()
    }
    entry.promise = (wait ? wait.catch(() => undefined).then(run) : run())
      .then(() => {
        if (state.get(key) === entry && !entry.invalidated) state.set(key, true)
      })
      .finally(() => {
        if (state.get(key) === entry) state.delete(key)
      })
    return entry.promise
  }
  return {
    run(key: string, load: () => Promise<void>) {
      const active = state.get(key)
      if (active === true) return Promise.resolve()
      if (!active) return start(key, load)
      if (!active.invalidated) return active.promise
      return start(key, load, active.promise)
    },
    complete(key: string) {
      if (state.has(key)) return
      state.set(key, true)
    },
    has(key: string) {
      return state.has(key)
    },
    pending(key: string) {
      const active = state.get(key)
      return active !== undefined && active !== true
    },
    invalidate(key?: string) {
      if (key) {
        const active = state.get(key)
        if (active === true) state.delete(key)
        if (active !== undefined && active !== true && active.started) active.invalidated = true
        return
      }
      state.forEach((active, current) => {
        if (active === true) state.delete(current)
        if (active !== true && active.started) active.invalidated = true
      })
    },
  }
}

export const CHILD_PAGE = 200
// TODO: `sequence` and SEQUENCE_HANDOFF_MS patch a rare ordering race: a
// `!shell` or `/command` sent behind a prompt that waits on a gate (the
// desktop browser's attachment) must not reach the server before it. That is
// fine for now and needs no core, server or protocol change. `session.prompt`
// and `session.compact` already return on durable admission: core's
// SessionInbox.admit and admitCompaction publish `session.inbox.enqueued`
// (one `session_inbox` row), SessionExecution.wake starts the work, and its
// progress arrives as events. `session.shell` and `session.command` do not:
// Session.shell joins its fiber until the process exits, publishing
// `session.shell.started` and `session.shell.ended` on the way, and
// SessionCommand.execute runs the command, whose template may run shell,
// before it prompts, so their POST stays open for the whole run. Admitting
// both through the inbox, returning on admission and streaming output and
// completion as events would make this chain as deterministic as prompt and
// compact, and both could then go. The gate exists because the browser
// plugin's `attach` RPC needs an existing session; `session.create` already
// takes `permissions`, but nothing attaches at creation today.
// How long a sequenced request that stays open holds its session's send chain
// once it has left: time to reach the server before the next send does.
export const SEQUENCE_HANDOFF_MS = 250
export const DELETED_SESSION_LIMIT = 512

// 404 is a declared status, so the client parses its body as a tagged error and fails on the old server's empty,
// non-JSON body before it can report the status. Undeclared statuses such as 500 or 502 fail as UnexpectedStatus.
export function missingEndpoint(error: unknown) {
  if (!(error instanceof ClientError)) return false
  if (error.reason === "UnexpectedStatus") return (error.cause as { status?: number } | undefined)?.status === 404
  return error.reason === "UnsupportedContentType"
}

export interface DataResultResource {
  invalidate: (ref?: LocationRef) => void
  sync: (ref?: LocationRef) => Promise<void>
}

export interface DataResultCallbacks {
  session: {
    sync: (sessionID: string, options?: { children?: boolean }) => Promise<unknown>
    invalidate: (sessionID: string) => void
    message: { sync: (sessionID: string) => Promise<unknown> }
    pending: { sync: (sessionID: string) => Promise<unknown> }
    input: {
      has: (sessionID: string, inboxID: string) => boolean
      list: (sessionID: string) => readonly string[]
    }
    form: {
      invalidate: (sessionID: string, ref?: LocationRef) => void
      sync: (sessionID: string, ref?: LocationRef) => Promise<unknown>
    }
  }
  job: {
    invalidate: (sessionID: string) => void
    sync: (sessionID: string) => Promise<unknown>
  }
  project: {
    sync: () => Promise<unknown>
  }
  location: {
    vcs: DataResultResource
    model: DataResultResource
    provider: DataResultResource
    agent: DataResultResource
    command: DataResultResource
    skill: DataResultResource
    reference: DataResultResource
    integration: DataResultResource
    config: DataResultResource
    websearch: { refresh: (ref?: LocationRef) => Promise<void> }
    mcp: {
      server: DataResultResource
      resource: DataResultResource
    }
  }
}
