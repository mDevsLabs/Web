import { Machine, Refusal, type Transport } from "@mdevs/mai-schema/machine"
import { posix, win32 } from "node:path"
import {
  type Cause,
  type Deferred,
  type Effect,
  type PlatformError,
  type Queue,
  Redacted,
  Schema,
  type Stream,
  Struct,
} from "effect"
import type { Environment } from "../../environment/index.js"
import type { Mux } from "../mux.js"
import {
  ListResult,
  type ProcessID,
  ReadResult,
  StatResult,
  Version,
  WORKER_VERSION,
  type FileCall,
  type FromWorker,
  type Hello,
  type PeerCall,
  type PeerLink,
  type ToWorker,
  type UpdateMode,
} from "../wire.js"

/** How long a start whose connection was lost waits for the worker to come back before it is reported unknown. */
export const START_GRACE = "15 seconds"
/** How long a replaced same-instance link keeps draining in-flight RPC replies before failing them. */
export const DRAIN_GRACE = "5 seconds"
/** How long an update waits for the worker's first answer. */
export const UPDATE_DEADLINE = "30 seconds"
/** The worker refuses a stdin write larger than 64 KiB. */
export const MAX_STDIN_CHUNK_SIZE = 64 * 1024
/** Files over 64 KiB (and all unbounded reads/streams) use binary `mux-v1` `bulk` channels when available. */
export const BULK_THRESHOLD = 64 * 1024
/** Cap whole-file buffered `files.read` over `bulk-read` (64 MiB on Node/Bun, 16 MiB on workerd's 128 MB isolates; use `stream` for larger files). */
export const MAX_BUFFERED_BULK_READ = 64 * 1024 * 1024
export const MAX_WORKERD_BUFFERED_BULK_READ = 16 * 1024 * 1024
export const utf8 = new TextEncoder()

export { Refusal }

export const describeRefusal = (refusal: Refusal) => {
  switch (refusal.type) {
    case "protocol-mismatch":
      return `worker speaks protocol ${refusal.worker}, this server needs ${refusal.server}; ${
        refusal.worker < refusal.server ? "update mai-worker on that machine" : "update mAICLI on this server"
      }`
    case "protocol-error":
      return "worker sent a first message this server can't read; update mai-worker on that machine"
  }
}

/** Why a machine has no connection to send on. */
export const Offline = Schema.Union([
  Schema.TaggedStruct("Disconnected", {}),
  /** The worker's last connection was refused, and it has not connected since. */
  Schema.TaggedStruct("Refused", { reason: Refusal }),
])
export type Offline = typeof Offline.Type

export const disconnected: Offline = { _tag: "Disconnected" }

export class NotSent extends Schema.TaggedError<NotSent>()("Machine.NotSent", {
  machine: Schema.String as unknown as Schema.Codec<Environment.ID>,
  offline: Offline,
}) {
  override get message() {
    const message = `${this.machine} is offline, command not sent`
    return this.offline._tag === "Refused" ? `${message}: ${describeRefusal(this.offline.reason)}` : message
  }
}

export class Unknown extends Schema.TaggedError<Unknown>()("Machine.Unknown", {
  machine: Schema.String as unknown as Schema.Codec<Environment.ID>,
}) {
  override get message() {
    return `Lost connection to ${this.machine}. The command may or may not have started.`
  }
}

/** Why the worker can no longer give a process back. */
export const LostReason = Schema.Union([
  /** A new worker instance answered: every process the old one held is gone. */
  Schema.TaggedStruct("Restarted", {}),
  /** The same worker reconnected without listing the process. */
  Schema.TaggedStruct("Missing", {}),
  /** The worker refused to resume the process's output, for the reason it gave. */
  Schema.TaggedStruct("Refused", { detail: Schema.String }),
])
export type LostReason = typeof LostReason.Type

export class ProcessLost extends Schema.TaggedError<ProcessLost>()("Machine.ProcessLost", {
  machine: Schema.String as unknown as Schema.Codec<Environment.ID>,
  reason: LostReason,
}) {
  override get message() {
    switch (this.reason._tag) {
      case "Restarted":
        return `${this.machine}'s worker restarted, the process was lost`
      case "Missing":
        return `${this.machine}'s worker no longer has the process`
      case "Refused":
        return `${this.machine}'s worker refused to resume the process: ${this.reason.detail}`
    }
  }
}

/** A worker refused or could not finish a peer request. */
export class PeerFailed extends Schema.TaggedError<PeerFailed>()("Machine.PeerFailed", {
  machine: Schema.String as unknown as Schema.Codec<Environment.ID>,
  reason: Schema.String,
}) {
  override get message() {
    return `${this.machine}: ${this.reason}`
  }
}

/** A worker version that is not `major.minor.patch`. */
export class InvalidVersion extends Schema.TaggedError<InvalidVersion>()("Machine.InvalidVersion", {
  version: Schema.String,
}) {
  override get message() {
    return `${JSON.stringify(this.version)} is not a worker version. Use major.minor.patch, such as ${WORKER_VERSION}.`
  }
}

/** A worker refused an update for the `reason` it gave, or predates remote updates (`"unsupported"`). */
export class UpdateFailed extends Schema.TaggedError<UpdateFailed>()("Machine.UpdateFailed", {
  machine: Schema.String as unknown as Schema.Codec<Environment.ID>,
  reason: Schema.String,
  detail: Schema.optionalKey(Schema.String),
}) {
  override get message() {
    return `${this.machine}'s worker did not update: ${this.detail ?? this.reason}`
  }
}

/** A worker gave no answer to an update in time. */
export class UpdateTimeout extends Schema.TaggedError<UpdateTimeout>()("Machine.UpdateTimeout", {
  machine: Schema.String as unknown as Schema.Codec<Environment.ID>,
}) {
  override get message() {
    return `${this.machine}'s worker did not answer the update within ${UPDATE_DEADLINE}.`
  }
}

/** What a worker answered an update with: where the update is, and the work in progress it waits for. */
export const UpdateResult = Schema.Struct(Struct.omit(Machine.UpdateResult.fields, ["machine"]))
export type UpdateResult = typeof UpdateResult.Type

export interface UpdateOptions {
  /** The version to run; when absent, updates to `WORKER_VERSION` unless the worker already runs it or newer. */
  readonly version?: string
  /** `drain` when absent. */
  readonly mode?: UpdateMode
}

/** The path rules, shell, and default path case-sensitivity of the machine that sent `hello`: Node names Windows `win32`. None is a POSIX `sh`. */
export const rules = (hello: Partial<Pick<Hello, "os" | "shell">>) => ({
  path: hello.os === "win32" ? win32 : posix,
  shell: hello.shell ?? "sh",
  caseInsensitive: hello.os === "darwin" || hello.os === "win32",
})

/** A peer request as the home asks for it, before it is given a `req`. */
export type PeerRequest<M = PeerCall> = M extends unknown ? Omit<M, "req"> : never

/** A machine's connection now: connected with its hello, or offline and why. */
export type Status = Offline | { readonly _tag: "Connected"; readonly hello: Hello; readonly connection?: Transport }

/** What a connection asks of the home serving it, beyond the messages it carries. */
export interface ConnectOptions {
  /** Peer links this home ended while the worker was away, closed on it as the connection is served. */
  readonly closeLinks?: ReadonlyArray<PeerLink>
  /** Told as the worker reports one of those links over. */
  readonly linkClosed?: (link: PeerLink) => void
}

/** One connection from the worker, as the endpoint that accepted it hands it over. */
export interface Connection {
  readonly describe?: () => Transport
  readonly hello: Hello
  /**
   * The worker key the link proved, base64url, when its handshake proved one. The home refuses the connection when its
   * machine wears another key by the time it is served, since the worker behind this one no longer belongs to it. A
   * link resumed from an older saved state carries none.
   */
  readonly key?: string
  /** Queues the message and returns. A message queued on a connection that is lost is dropped. */
  readonly send: (message: ToWorker) => void
  /** The messages after `hello`. Ends when the connection is lost. */
  readonly messages: Stream.Stream<Exclude<FromWorker, Hello>>
  /** Present on protocol 4 (`mux-v1`) connections for binary bulk, MCP, forward, and PTY channels. */
  readonly mux?: Mux.Session<Exclude<FromWorker, Hello>, ToWorker>
  /**
   * Told once when the connection is served, then on every change while it is current, whether the machine has work in
   * flight on it: a process, a file call, stdin write, peer request or update not yet answered, or a peer link up. Work in
   * flight lives in this home's memory alone, so an endpoint that can lose that memory with the connection still open
   * (a hibernating Durable Object) must not resume the connection without it.
   */
  readonly busy?: (busy: boolean) => void
}

export interface Interface {
  readonly environment: Environment.Interface
  readonly connect: (connection: Connection, options?: ConnectOptions) => Effect.Effect<void>
  readonly disconnect: (error: Error) => void
  readonly close: (error: Error) => void
  readonly refuse: (reason: Refusal) => void
  readonly connected: Effect.Effect<Hello, NotSent>
  readonly caseInsensitive: () => boolean | undefined
  readonly status: () => Status
  readonly peer: (request: PeerRequest) => Effect.Effect<void, PeerFailed | NotSent | Unknown>
  readonly links: () => ReadonlySet<PeerLink>
  readonly update: (
    options?: UpdateOptions,
  ) => Effect.Effect<UpdateResult, InvalidVersion | UpdateFailed | UpdateTimeout | NotSent | Unknown>
}

export type RpcReply = Extract<FromWorker, { type: "fs" | "stdin" | "peer" | "update" }>
export type UpdateReply = Extract<FromWorker, { type: "update" }>

export interface Pending {
  readonly stdinProcess?: ProcessID
  readonly deliver: (message: RpcReply) => boolean
  readonly fail: (error: Unknown) => void
}

export interface Link {
  readonly describe: Connection["describe"]
  readonly busy: Connection["busy"]
  readonly hello: Hello
  readonly send: Connection["send"]
  readonly mux?: Connection["mux"]
  /** Told as the worker reports a link over, for the home to forget what it asked it to close. */
  readonly closed?: (link: PeerLink) => void
  /** Completed once this link is no longer current (`"drain"` on same-instance replacement, `"lost"` otherwise). */
  readonly detached: Deferred.Deferred<"lost" | "drain">
  /** Completed once a draining link has no pending RPCs remaining. */
  readonly drained: Deferred.Deferred<void>
  readonly lost: Deferred.Deferred<void>
  /** Requests sent on this connection and not yet answered (file calls, stdin writes, peer requests, updates). */
  readonly pending: Map<number, Pending>
  readonly links: Set<PeerLink>
  /** What `busy` was last told, so it hears only of changes. */
  told?: boolean
}

export type OutputQueue = Queue.Queue<Uint8Array, PlatformError.PlatformError | Cause.Done>

export interface ProcessQueues {
  readonly stdout: OutputQueue
  readonly stderr: OutputQueue
  readonly all: OutputQueue
}

export interface Process {
  readonly started: Deferred.Deferred<number, Error>
  readonly output?: ProcessQueues
  readonly exited: Deferred.Deferred<Extract<FromWorker, { type: "exit" }>, Error>
  /** Bytes of output passed on so far, which is where an attach resumes. */
  delivered: number
  selectedView?: "merged" | "separate"
}

/** A file call as the files ask for it, before it is given a `req`. */
export type Call<M = FileCall> = M extends unknown ? Omit<M, "type" | "req"> : never

/** Whether a worker's answer fits the call it answers, rather than another call's result decoded into it. */
export const matchesReply = (call: Call["call"], result: unknown) => {
  switch (call) {
    case "stat":
      return Schema.is(StatResult)(result)
    case "list":
      return Schema.is(ListResult)(result)
    case "read":
      return Schema.is(ReadResult)(result)
    case "write":
    case "append":
    case "remove":
    case "mkdir":
    case "move":
      return result === null
  }
}

/** The refusals each call's `Files` contract allows; every other kind is a failure the call has to report as `Failed`. */
export const allowsRefusal = (call: Call["call"], kind: "not_found" | "wrong_kind") => {
  if (call === "stat" || call === "move") return kind === "not_found"
  return call === "list" || call === "read"
}

/** A Map that calls `changed` after each change to what it holds. */
export class Watched<K, V> extends Map<K, V> {
  constructor(private readonly changed: () => void) {
    super()
  }
  override set(key: K, value: V) {
    super.set(key, value)
    this.changed()
    return this
  }
  override delete(key: K) {
    const deleted = super.delete(key)
    if (deleted) this.changed()
    return deleted
  }
  override clear() {
    super.clear()
    this.changed()
  }
}

/** A Set that calls `changed` after each change to what it holds. */
export class WatchedSet<T> extends Set<T> {
  constructor(
    private readonly changed: () => void,
    values: Iterable<T> = [],
  ) {
    // Not `super(values)`, which would call `add` before `changed` is set.
    super()
    for (const value of values) super.add(value)
  }
  override add(value: T) {
    super.add(value)
    this.changed()
    return this
  }
  override delete(value: T) {
    const deleted = super.delete(value)
    if (deleted) this.changed()
    return deleted
  }
  override clear() {
    super.clear()
    this.changed()
  }
}

const parseVersion = (version: string) => {
  if (!Schema.is(Version)(version)) return undefined
  const parts = version.split(".").map(Number)
  return parts.every(Number.isSafeInteger) ? (parts as [number, number, number]) : undefined
}

export const atLeast = (version: string, minimum: string) => {
  const left = parseVersion(version)
  const right = parseVersion(minimum)
  if (!left || !right) return false
  if (left[0] !== right[0]) return left[0] > right[0]
  if (left[1] !== right[1]) return left[1] > right[1]
  return left[2] >= right[2]
}

export const reveal = (value: string | Redacted.Redacted<string>) =>
  Redacted.isRedacted(value) ? Redacted.value(value) : value
