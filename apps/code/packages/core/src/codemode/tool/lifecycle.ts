import { CodeMode } from "@mdevs/mai-codemode"
import type { Context as ToolContext, Info } from "@mdevs/mai-schema/tool"
import { Deferred, Effect, Exit, Fiber, Option, Schema } from "effect"
import { CodeModeRepl } from "../repl.js"
import { CodeModeSnapshots } from "../snapshots.js"
import {
  type Durable,
  type LiveRun,
  RUN_STATE_FORMAT,
  type Resumable,
  type RunData,
  type RunEntry,
  RunState,
  SUSPEND_BUDGET,
  type SavedRun,
  decodeRunState,
  nestedPhases,
} from "./types.js"

// Runs, their snapshots and detached waiters are process-global: one server runs per process, so they belong to this
// server alone and die with it.
export const runs = new Map<string, RunEntry>()

export const forget = (runID: string, run: LiveRun) => {
  if (runs.get(runID) === run) runs.delete(runID)
}

/** Whether the run with this ID was saved for the next server. */
export const savedRun = (runID: string) => runs.get(runID)?.status === "saved"

// The data of waits that saw their run suspend: that waiter's cancel must keep the snapshot a later wait resumes.
export const detached = new WeakSet<RunData>()

/** Stops the inner durable work a saved run still had in flight. */
export const cancelWork = (input: {
  readonly state: RunState
  readonly context: ToolContext
  readonly tools: ReadonlyMap<string, Info>
  readonly durable: Durable | undefined
}): Effect.Effect<void> => {
  const durable = input.durable
  if (durable === undefined) return Effect.void
  const phases = nestedPhases(durable, { ...input.context, codemode: true })
  return Effect.forEach(
    Object.values(input.state.durable),
    (call) => {
      const tool = input.tools.get(call.name)
      if (call.data === undefined || tool === undefined) return Effect.void
      return phases.cancel(call.name, tool, call.data).pipe(Effect.ignoreCause)
    },
    { discard: true },
  )
}

/**
 * Reads and checks the snapshot `runID` may resume: this build's, for this session and run. A snapshot this build
 * can't resume is discarded through `cancel` and removed. Another session's snapshot is left for its own caller.
 * None when there is no snapshot to resume.
 */
export const read = (input: {
  readonly store: CodeModeSnapshots.Interface
  readonly runID: string
  readonly context: ToolContext
  readonly cancel: (state: RunState, context: ToolContext) => Effect.Effect<void, unknown>
}) =>
  Effect.gen(function* () {
    const sessionID = input.context.sessionID
    const saved = yield* input.store.read(input.runID)
    if (Option.isNone(saved)) return Option.none<Resumable>()
    const header = saved.value.header
    // Another run's or session's snapshot belongs to its own caller: leave it, and the work it has running, alone.
    if (header.runID !== input.runID || header.sessionID !== sessionID) {
      yield* Effect.logDebug("Code Mode snapshot belongs to another run", {
        runID: input.runID,
        sessionID,
        snapshotRunID: header.runID,
        snapshotSessionID: header.sessionID,
      })
      return Option.none<Resumable>()
    }
    const decoded = decodeRunState(header.state)
    if (Option.isNone(decoded) || header.fingerprint !== RUN_STATE_FORMAT) {
      yield* Effect.logDebug("Code Mode snapshot cannot be resumed by this server", {
        runID: input.runID,
        sessionID,
        snapshotRunID: header.runID,
        snapshotSessionID: header.sessionID,
        snapshotFormat: header.fingerprint,
        format: RUN_STATE_FORMAT,
      })
      // The state was decoded from the only read, so discarding it needs no second one.
      if (Option.isSome(decoded)) yield* input.cancel(decoded.value, input.context).pipe(Effect.ignoreCause)
      yield* input.store.remove(input.runID)
      return Option.none<Resumable>()
    }
    return Option.some({ saved: saved.value, state: decoded.value })
  })

/**
 * Discards a run: interrupts it here and lets a save it started finish, then stops the work its snapshot's calls
 * still had in flight and removes the snapshot. A snapshot with no run in this process is cancelled through the
 * given tools and runner. Another session's snapshot is left to its own caller.
 */
export const discard = (input: {
  readonly runID: string
  readonly context: ToolContext
  /** The store a snapshot from a previous process is read from; defaults to this context's. */
  readonly store?: CodeModeSnapshots.Interface
  /** The tools a snapshot's calls ran, whose inner work this process stops when it discards the snapshot. */
  readonly tools?: ReadonlyMap<string, Info>
  /** The registry's runner for durable tools, which cancels the saved calls. */
  readonly durable?: Durable
  /** Scoped REPL service when discarding a REPL run. */
  readonly repl?: CodeModeRepl.Interface
}): Effect.Effect<void> =>
  Effect.gen(function* () {
    const repl = input.repl ?? Option.getOrUndefined(yield* Effect.serviceOption(CodeModeRepl.Service))
    if (repl !== undefined) yield* repl.dropResumed(input.context.sessionID, input.runID)
    const live = runs.get(input.runID)
    if (live?.status === "live") {
      if (live.sessionID !== input.context.sessionID) return
      yield* Fiber.interrupt(live.fiber)
      // A suspend saving the run finishes first, so the snapshot it wrote is the one discarded below.
      if (live.saving !== undefined) yield* Deferred.await(live.saving)
      forget(input.runID, live)
    }
    const saved = runs.get(input.runID)
    if (saved?.status === "saved") {
      if (saved.sessionID !== input.context.sessionID) return
      runs.delete(input.runID)
    }
    const store = input.store ?? Option.getOrUndefined(yield* Effect.serviceOption(CodeModeSnapshots.Service))
    if (store === undefined) return
    const snapshot = yield* store.read(input.runID)
    if (Option.isNone(snapshot)) return
    // Another run's or session's snapshot belongs to its own caller. The run state format isn't checked, since
    // another format may still name the tool: this is best effort.
    if (snapshot.value.header.runID !== input.runID || snapshot.value.header.sessionID !== input.context.sessionID)
      return
    if (repl !== undefined && snapshot.value.header.repl !== false) {
      yield* repl.dropResumed(input.context.sessionID, input.runID, snapshot.value.bytes)
    }
    const state = decodeRunState(snapshot.value.header.state)
    if (Option.isSome(state) && input.tools !== undefined)
      yield* cancelWork({
        state: state.value,
        context: input.context,
        tools: input.tools,
        durable: input.durable,
      }).pipe(Effect.ignoreCause)
    yield* store.remove(input.runID)
  })

/**
 * Saves a running execute call to the snapshot store and ends it here without cancelling its work, so a later `wait`
 * resumes it. Fails, leaving the run running, while it is in a host call that can't be detached or holds a fetch
 * response whose body is still live. A failed snapshot write (`TooLargeError`/`WriteError`) also stops the run, and
 * reports false: nothing was saved, so its call cancels it like any other unsaved run. False when the run isn't in this
 * process or already ended.
 */
export const suspend: (
  runID: string,
) => Effect.Effect<
  boolean,
  InstanceType<typeof CodeMode.SuspendError> | CodeModeSnapshots.TooLargeError | CodeModeSnapshots.WriteError,
  CodeModeSnapshots.Service
> = Effect.fn("CodeModeTool.suspend")(function* (runID: string) {
  const run = runs.get(runID)
  if (run?.status !== "live" || run.saving !== undefined) return false
  const program = run.program
  const siblingIDs = run.repl?.activeRuns(run.sessionID, runID) ?? []
  const group: Array<readonly [string, LiveRun]> = [[runID, run]]
  for (const id of siblingIDs) {
    if (id === runID) continue
    const sibling = runs.get(id)
    if (sibling?.status === "live" && sibling.saving === undefined) group.push([id, sibling])
  }
  const store = yield* CodeModeSnapshots.Service
  const saving = yield* Deferred.make<void>()
  // Uninterruptible, so a waiter or cancel blocked on `saving` always learns how the save ended.
  const saved = yield* Effect.uninterruptible(
    Effect.gen(function* () {
      // Set on every live sibling sharing this REPL entry before the run stops so join() never discards one early.
      for (const [, entry] of group) entry.saving = saving
      // Fails while the state still reaches a fetch response with a live body, which a resumed run would find lost; the
      // run then ends interrupted at the restart instead.
      const outcome = yield* program.suspend()
      if (outcome.ok !== "suspended") return false
      const bytes = CodeMode.toBytes(outcome.state)
      const suspendedSession = outcome.state.header.session?.suspended === true
      const isReplGroup = group.length > 1 && suspendedSession
      const targets = isReplGroup ? group.filter(([id]) => outcome.state.header.session?.runIds?.includes(id)) : group
      const writtenRuns: Array<readonly [string, LiveRun]> = []
      let failed = false
      for (const [id, entry] of targets) {
        const written = yield* Effect.exit(
          store.write(
            id,
            {
              fingerprint: RUN_STATE_FORMAT,
              runID: id,
              sessionID: entry.sessionID,
              state: Schema.encodeSync(RunState)(entry.state()) as Schema.Json,
              repl: suspendedSession,
            },
            bytes,
          ),
        )
        if (Exit.isSuccess(written)) {
          writtenRuns.push([id, entry])
          continue
        }
        failed = true
        break
      }
      if (failed) {
        for (const [id] of writtenRuns) yield* store.remove(id).pipe(Effect.ignoreCause)
        for (const [id, entry] of targets) forget(id, entry)
        yield* Deferred.succeed(saving, undefined)
        return false
      }
      let primarySaved = false
      for (const [id, entry] of writtenRuns) {
        runs.set(id, { status: "saved", sessionID: entry.sessionID, cancel: entry.cancel })
        forget(id, entry)
        if (id === runID) primarySaved = true
      }
      yield* Deferred.succeed(saving, undefined)
      return primarySaved
    }).pipe(
      // However the save ends, nothing is left blocked on it.
      Effect.ensuring(
        Effect.suspend(() => {
          for (const [, entry] of group) if (entry.saving === saving) entry.saving = undefined
          return Deferred.succeed(saving, undefined)
        }),
      ),
    ),
  )
  yield* Fiber.await(run.fiber)
  return saved
})

/**
 * Suspends every local full Code Mode run for a planned handoff, with one save attempt per run. Returns whether there
 * was a full run to save, which leaves the daemon the rest of the client's request budget; the handoff begins its
 * signal before this, so no new full script starts during the pass. Without the snapshot store, it does nothing.
 */
export const suspendAll: Effect.Effect<boolean> = Effect.gen(function* () {
  const store = yield* Effect.serviceOption(CodeModeSnapshots.Service)
  if (Option.isNone(store)) return false
  const candidates = Array.from(runs).filter(([, run]) => run.status === "live" && run.full)
  yield* Effect.forEach(
    candidates,
    ([runID]) => Effect.exit(suspend(runID).pipe(Effect.provideService(CodeModeSnapshots.Service, store.value))),
    { concurrency: "unbounded" },
  ).pipe(Effect.timeoutOption(SUSPEND_BUDGET))
  return candidates.length > 0
})

/** Parks a saved script's job until a failed handoff releases it to settle cancelled. */
export const parkSaved = (runID: string): Effect.Effect<void> => {
  const saved = runs.get(runID)
  if (saved?.status !== "saved") return Effect.void
  const release = (saved.release ??= Deferred.makeUnsafe<void>())
  return Deferred.await(release)
}

/** Cancels the runs a failed handoff saved, removing their snapshots so they end interrupted instead of resuming. */
export const discardSaved: Effect.Effect<void> = Effect.gen(function* () {
  const saved = Array.from(runs.values()).filter((run): run is SavedRun => run.status === "saved")
  yield* Effect.forEach(saved, (run) => run.cancel.pipe(Effect.ignoreCause), { concurrency: "unbounded" })
  yield* Effect.forEach(
    saved.flatMap((run) => (run.release === undefined ? [] : [run.release])),
    (release) => Deferred.succeed(release, undefined),
    { discard: true },
  )
})
