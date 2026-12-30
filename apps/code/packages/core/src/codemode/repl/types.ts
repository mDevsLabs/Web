import { createHash } from "node:crypto"
import { CodeMode, type Extension } from "@mdevs/mai-codemode"
import { Context, Effect, Fiber, type Semaphore } from "effect"
import type { Database } from "../../database/database.js"
import type { Location } from "../../location.js"
import { LocationServiceMap } from "../../location-service-map.js"
import type { SessionMessage } from "../../session/message.js"
import type { SessionSchema } from "../../session/schema.js"

export type DB = Database.Interface["db"]

/** Maximum number of live session interpreters kept warm in memory across the process. */
export const MAX_WARM_SESSIONS = 64
/** Soft byte budget (estimated interpreter baseline plus latest root snapshot size) for warm live interpreters. */
export const MAX_WARM_BYTES = 256 * 1024 * 1024
/** Idle time before a primary session's warm interpreter is evicted back to SQLite (matches model-transport). */
export const IDLE_TTL_MS = 30 * 60_000
/** Idle time before a subagent session's warm interpreter is evicted back to SQLite. */
export const SUBAGENT_IDLE_TTL_MS = 5 * 60_000

// Approximate JSC heap per idle interpreter with built-ins initialized (~38 MiB across 64 empty sessions).
export const WARM_SESSION_OVERHEAD_BYTES = 600 * 1024
export const NOTICE_KIND = "repl-reset"
export const EMPTY_NOTICE =
  "The Code Mode REPL is empty: variables, functions, and classes from earlier execute calls do not exist here (even if a compaction summary lists them). Redefine what you need before using it, and check before repeating side-effecting actions."

let cachedBuildId: string | undefined
export function currentBuildId(): string {
  if (cachedBuildId !== undefined) return cachedBuildId
  const session = CodeMode.make({}).experimental.session()
  cachedBuildId = Effect.runSync(session.save()).header.build
  return cachedBuildId
}

/** Stable identifier for the Code Mode REPL extension profile. */
export const modeKey = (agents: boolean) => `full:${agents ? "agents" : "plain"}`
export const ZSTD_LEVEL = 1
export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")
export const locationKey = (ref: Location.Ref) =>
  `${LocationServiceMap.canonical(ref).directory}\0${ref.workspaceID ?? ""}`

/** True if history has a completed `execute` call or compaction since the last empty-REPL notice. */
export function needsEmptyNotice(messages: ReadonlyArray<SessionMessage.Info>): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!
    if (message.type === "synthetic" && message.metadata?.notice === NOTICE_KIND) return false
    if (message.type === "compaction" && message.status === "completed") return true
    if (
      message.type === "assistant" &&
      message.content.some(
        (part) => part.type === "tool" && part.name === "execute" && part.state.status === "completed",
      )
    ) {
      return true
    }
  }
  return false
}

/** Reports whether serialized snapshot bytes represent a suspended mid-cell REPL session. */
export function isSuspendedSession(bytes: Uint8Array): boolean {
  try {
    const parsed = CodeMode.fromBytes(bytes) as {
      readonly header?: { readonly session?: { readonly suspended?: unknown } }
    }
    return parsed?.header?.session?.suspended === true
  } catch {
    return false
  }
}

export interface PendingBlob {
  readonly bytes: number
  readonly data: Buffer
}

export interface TrackedStore {
  readonly store: CodeMode.SessionStore
  readonly pending: Map<string, PendingBlob>
  committedRefs: Set<string> | undefined
  readError: unknown
}

export type RunRole = "fg" | "bg"

export type SuspendState =
  | { readonly _tag: "Live" }
  | { readonly _tag: "Suspending"; readonly shared: Effect.Effect<CodeMode.Suspended, CodeMode.SuspendError> }
  | { readonly _tag: "Suspended"; readonly shared?: Effect.Effect<CodeMode.Suspended, CodeMode.SuspendError> }

export interface WarmEntry {
  readonly session: CodeMode.Session<never>
  readonly runtime: unknown
  readonly modeKey: string
  readonly store: TrackedStore
  readonly runs: Map<string, RunRole>
  readonly pendingMessageIDs: Set<SessionMessage.ID>
  readonly db: DB | undefined
  location: string | undefined
  subagent: boolean
  lastUsedAt: number
  bytes: number
  cellCounter: number
  epoch: number
  dirty: boolean
  persisted: boolean
  /** Started in place of state that could not be kept, so the session must still be told its REPL is empty. */
  replaced: boolean
  pendingCleanup: boolean
  maxVisibleSeq: number
  committing: number
  suspendState: SuspendState
  flushing?: Effect.Effect<void>
  resumed?: {
    readonly hash: string
    readonly programs: Map<string, CodeMode.Program<never, CodeMode.SnapshotError>>
  }
}

export interface SessionLock {
  readonly semaphore: Semaphore.Semaphore
  readonly liveEntries: Set<WarmEntry>
  readonly consumedHashes: Set<string>
  readonly pendingRuns: Set<string>
  readonly pendingDroppedRuns: Map<string, Set<string>>
  acquiring: number
  epoch: number
}

export interface ActiveCell<R> {
  readonly entry: WarmEntry
  readonly cell: CodeMode.Program<R, CodeMode.SnapshotError>
}

export interface ProgramInput<R> {
  readonly db: DB | undefined
  readonly sessionID: SessionSchema.ID
  readonly messageID: SessionMessage.ID | undefined
  readonly runID: string
  readonly runtime: CodeMode.Runtime<R>
  readonly extensions: ReadonlyArray<Extension.Extension>
  readonly modeKey: string
  readonly location?: Location.Ref | undefined
  readonly subagent?: boolean | undefined
  readonly code: string
  readonly bindings: Readonly<Record<string, CodeMode.DataValue>> | undefined
  readonly onParseError?: (error: CodeMode.Diagnostic) => CodeMode.Diagnostic
}

export interface ResumeInput<R> {
  readonly db: DB | undefined
  readonly sessionID: SessionSchema.ID
  readonly messageID: SessionMessage.ID | undefined
  readonly runID: string
  readonly runtime: CodeMode.Runtime<R>
  readonly extensions: ReadonlyArray<Extension.Extension>
  readonly modeKey: string
  readonly location?: Location.Ref | undefined
  readonly subagent?: boolean | undefined
  readonly state: CodeMode.Snapshot | Uint8Array
}

export interface Interface {
  /** Wraps one REPL cell execution as a suspendable `CodeMode.Program`. */
  readonly program: <R>(input: ProgramInput<R>) => CodeMode.Program<R, CodeMode.SnapshotError>
  /** Resumes one or more co-suspended REPL cells from a serialized snapshot. */
  readonly resume: <R>(input: ResumeInput<R>) => CodeMode.Program<R, CodeMode.SnapshotError>
  /** Cancels and releases an unclaimed sibling program from a resumed multi-cell snapshot. */
  readonly dropResumed: (sessionID: SessionSchema.ID, runID: string, snapshotBytes?: Uint8Array) => Effect.Effect<void>
  /** Pure read-only check for whether `sessionID` has no live interpreter or restorable REPL state for `expectedModeKey`. */
  readonly isEmpty: (db: DB, sessionID: SessionSchema.ID, expectedModeKey: string) => Effect.Effect<boolean>
  /** Drops any live in-memory interpreter for `sessionID` without touching persisted SQLite state. */
  readonly forget: (sessionID: SessionSchema.ID) => void
  /** Drops idle warm interpreters last used at `ref` when its Location shuts down; SQLite state stays intact. */
  readonly forgetLocation: (ref: Location.Ref) => number
  /** Removes persisted REPL state and releases any blob refs owned exclusively by `sessionID` (runs in caller's tx). */
  readonly releaseSession: (db: DB, sessionID: SessionSchema.ID) => Effect.Effect<void>
  /** Drops persisted REPL state if its latest cell lives at or after `seq` (runs in caller's tx). */
  readonly releaseFrom: (db: DB, sessionID: SessionSchema.ID, seq: number) => Effect.Effect<void>
  /** Shares the parent's persisted REPL snapshot and blob refs with `targetID` when forked at or after its latest cell. */
  readonly fork: (
    db: DB,
    sourceID: SessionSchema.ID,
    targetID: SessionSchema.ID,
    throughSeq: number | undefined,
  ) => Effect.Effect<void>
  /** Marks a running (or starting) REPL cell for `sessionID` as background so revert can cancel it. */
  readonly markBackground: (sessionID: SessionSchema.ID, runID: string) => void
  /** Clears a pending background marker once a job ends. */
  readonly unmarkBackground: (runID: string) => void
  /** Returns all background job/run IDs currently executing (or starting) in `sessionID`'s REPL. */
  readonly backgroundRuns: (sessionID: SessionSchema.ID) => ReadonlyArray<string>
  /** Returns active run IDs sharing the same live REPL entry as `runID` (or all active in `sessionID` if omitted). */
  readonly activeRuns: (sessionID: SessionSchema.ID, runID?: string) => ReadonlyArray<string>
  /** Evicts idle warm interpreters whose inactivity TTL elapsed without touching SQLite state. */
  readonly sweepIdle: (now?: number) => number
  /** Whether `sessionID` currently has a live interpreter cached in memory. */
  readonly isWarm: (sessionID: SessionSchema.ID) => boolean
}

export class Service extends Context.Service<Service, Interface>()("@mdevs/mai-CodeModeRepl") {}

export const idleTtlMs = (entry: WarmEntry) => (entry.subagent ? SUBAGENT_IDLE_TTL_MS : IDLE_TTL_MS)
export const isSuspended = (entry: WarmEntry) => entry.suspendState._tag === "Suspended"

export function entryBusy(entry: WarmEntry | undefined): boolean {
  if (entry === undefined) return false
  return (
    entry.runs.size > 0 ||
    entry.committing > 0 ||
    entry.resumed !== undefined ||
    entry.suspendState._tag === "Suspending"
  )
}

// A session's `globalThis` is a binding of its own (made with the session, or the `const globalThis = {}` mAI Code
// seeded in sessions saved before it). One no cell has read or written holds nothing to keep.
const isUntouchedGlobalThis = (item: CodeMode.SessionBinding) => item.name === "globalThis" && item.lastUsedCell === 0

export function hasNoUserBindings(session: CodeMode.Session<never>): boolean {
  const bindings = session.bindings()
  return bindings.length === 0 || (bindings.length === 1 && isUntouchedGlobalThis(bindings[0]!))
}

export function maxLastCell(bindings: ReadonlyArray<CodeMode.SessionBinding>): number {
  let max = 0
  for (const item of bindings) if (item.lastCell > max) max = item.lastCell
  return max
}

export const cancelProgram = (program: CodeMode.Program<never, CodeMode.SnapshotError>) =>
  Effect.gen(function* () {
    const fiber = yield* Effect.forkDetach(program.run().pipe(Effect.ignoreCause), { startImmediately: true })
    yield* Fiber.interrupt(fiber)
  })
