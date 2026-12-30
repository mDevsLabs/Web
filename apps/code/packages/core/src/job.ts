export * as Job from "./job.js"

import { asc, eq, or } from "drizzle-orm"
import { Array, Cause, Clock, Deferred, Effect, Exit, Layer, Option, Ref, Scope, SynchronizedRef } from "effect"
import { makeGlobalNode } from "@mdevs/mai-util/effect/app-node"
import { Event } from "@mdevs/mai-schema/job"
import type { Info as JobInfo } from "@mdevs/mai-schema/job"
import { Bus } from "./bus.js"
import { Database } from "./database/database.js"
import { JobList } from "./job/list.js"
import type { Recovery } from "./job/recovery.js"
import { JobTable } from "./job/sql.js"
import {
  BlockingParent,
  COMPLETED_LIMIT,
  Service,
  cloneProgress,
  decodeBackground,
  decrementSession,
  errorText,
  incrementSession,
  matchesSession,
  ownerSessionID,
  progressEqual,
  recoveryTitle,
  snapshot,
  type Active,
  type BackgroundResult,
  type BlockInput,
  type BlockStart,
  type FinishResult,
  type Info,
  type Interface,
  type RehydrateResult,
  type State,
  type Status,
  type SubagentReportState,
  type WaitResult,
} from "./job/types.js"
import { SessionMessage } from "./session/message.js"
import type { SessionSchema } from "./session/schema.js"

export type { Recovery }
export {
  BlockingParent,
  Service,
  type Background,
  type BackgroundAllInput,
  type BlockInput,
  type BlockResult,
  type Info,
  type Interface,
  type RehydrateInput,
  type StartInput,
  type Status,
  type SubagentOutboxReport,
  type SubagentReportState,
  type UnacknowledgedBackground,
  type WaitInput,
  type WaitResult,
} from "./job/types.js"

/**
 * Makes one scoped, process-local registry backed by the durable SQLite `job` table for
 * backgrounded work until its completion notification is admitted.
 */
export const make = Effect.gen(function* () {
  const db = (yield* Database.Service).db
  const state: State = {
    jobs: yield* SynchronizedRef.make(new Map()),
    generations: yield* Ref.make(0),
    scope: yield* Scope.Scope,
  }
  const bus = Option.getOrUndefined(yield* Effect.serviceOption(Bus.Service))
  const settledListeners = new Set<(info: Info) => Effect.Effect<void>>()

  // Clients follow listed jobs through this instead of polling the list.
  const updated = (listed: JobInfo | undefined) =>
    bus && listed ? bus.publish(Event.Updated, { info: listed }).pipe(Effect.asVoid) : Effect.void
  const listed = (info: Info, recovery: Recovery | undefined) => (recovery ? JobList.item(info, recovery) : undefined)

  const consume = (id: string, generation: Scope.Closeable) =>
    SynchronizedRef.update(state.jobs, (jobs) => {
      const job = jobs.get(id)
      if (!job || job.scope !== generation || job.info.status === "running" || job.consumed) return jobs
      const next = new Map(jobs)
      // Order history by first consumption, not by start time or subsequent reads.
      next.delete(id)
      next.set(id, { ...job, consumed: true })
      const completed = [...next].filter(([, job]) => job.consumed && !job.info.notificationID)
      for (const [id] of completed.slice(0, -COMPLETED_LIMIT)) next.delete(id)
      return next
    })

  // Pure SQL: `recordSubagentReport` runs it inside Bus.publish's commit callback. Every column is required so the
  // conflict update never silently skips one.
  const upsertBackground = (values: typeof JobTable.$inferSelect) =>
    db
      .insert(JobTable)
      .values(values)
      .onConflictDoUpdate({
        target: JobTable.notification_id,
        set: {
          status: values.status,
          output: values.output,
          error: values.error,
          recovery: values.recovery,
          time_updated: values.time_updated,
        },
      })
      .run()
      .pipe(Effect.orDie)

  const persistBackground = Effect.fnUntraced(function* (job: Active) {
    if (!job.recovery || !job.info.notificationID) return
    const now = yield* Clock.currentTimeMillis
    yield* upsertBackground({
      notification_id: job.info.notificationID,
      id: job.info.id,
      session_id: ownerSessionID(job.recovery),
      child_session_id: job.recovery.kind === "subagent" ? job.recovery.childSessionID : null,
      kind: job.recovery.kind,
      title: recoveryTitle(job, job.recovery),
      status: job.info.status,
      output: job.info.output ?? null,
      error: job.info.error ?? null,
      recovery: job.recovery,
      time_created: job.info.started_at,
      time_updated: now,
    })
  })

  const settle = Effect.fnUntraced(function* (id: string, active: Active, exit: Exit.Exit<string, unknown>) {
    // A held job's successful run stays open across idle turns. Wait for the hold to clear (report
    // acknowledged or cancellation) before this generation can settle or mark the job completed.
    if (Exit.isSuccess(exit)) {
      const held = yield* SynchronizedRef.get(state.jobs).pipe(
        Effect.map((jobs) => {
          const job = jobs.get(id)
          return job?.scope === active.scope ? job.held : active.held
        }),
      )
      if (held) yield* Deferred.await(held)
    }
    const completed_at = yield* Clock.currentTimeMillis
    const status: Exclude<Status, "running"> = Exit.isSuccess(exit)
      ? "completed"
      : Cause.hasInterruptsOnly(exit.cause)
        ? "cancelled"
        : "error"
    const output = Exit.isSuccess(exit) ? exit.value : undefined
    const error = Exit.isFailure(exit) ? errorText(exit.cause) : undefined
    const terminal = (job: Active): Active => ({
      ...job,
      blockingSessions: new Map<SessionSchema.ID, number>(),
      info: {
        ...job.info,
        status,
        completed_at,
        ...(output !== undefined ? { output } : {}),
        ...(error !== undefined ? { error } : {}),
      },
    })
    const result = yield* SynchronizedRef.modifyEffect(
      state.jobs,
      Effect.fnUntraced(function* (jobs): Effect.fn.Return<readonly [FinishResult, Map<string, Active>]> {
        const job = jobs.get(id)
        // Teardown (this registry closing) is not a terminal outcome: leave the job and its durable row running for
        // the next server. The scope's own finalizer interrupts its observers. A cancel has already settled the job
        // as cancelled before interrupting its work.
        if (status === "cancelled" && active.scope.state._tag === "Closed") return [{}, jobs]
        // A newer generation may already have replaced this one in the registry. Its waiters still
        // need their deferred resolved and its scope closed, so never drop the settlement on the floor.
        if (!job || job.scope !== active.scope) {
          return [{ info: snapshot(terminal(active)), done: active.done, scope: active.scope }, jobs]
        }
        if (job.info.status !== "running") return [{ info: snapshot(job) }, jobs]
        const next = terminal(job)
        if (job.consumed) {
          const remaining = new Map(jobs)
          remaining.delete(id)
          return [{ info: snapshot(next), done: job.done, scope: job.scope }, remaining]
        }
        // A consumed job's notification row is gone; persisting here would resurrect it.
        // A settling generation's row belongs to the settlement commit; leaving it alone keeps
        // conflict-retained markers and late settlements consistent.
        if (status !== "cancelled" && !job.settling && !job.consumed) yield* persistBackground(next)
        return [{ info: snapshot(next), done: job.done, scope: job.scope }, new Map(jobs).set(id, next)]
      }),
    )
    if (result.info && result.done) yield* Deferred.succeed(result.done, result.info)
    if (result.done && result.info) yield* updated(listed(result.info, active.recovery))
    if (result.scope) {
      yield* Scope.close(result.scope, Exit.void).pipe(Effect.forkIn(state.scope, { startImmediately: true }))
    }
    return result.info
  })

  const get: Interface["get"] = Effect.fn("Job.get")(function* (id) {
    const job = (yield* SynchronizedRef.get(state.jobs)).get(id)
    if (!job) return undefined
    return snapshot(job)
  })

  const progress: Interface["progress"] = Effect.fnUntraced(function* (id, nextProgress) {
    const clean = cloneProgress(nextProgress)
    const result = yield* SynchronizedRef.modify(
      state.jobs,
      (
        jobs,
      ): readonly [
        { readonly info: Info; readonly recovery?: Recovery; readonly changed: boolean } | undefined,
        Map<string, Active>,
      ] => {
        const job = jobs.get(id)
        if (!job || job.info.status !== "running") return [undefined, jobs]
        if (progressEqual(job.info.progress, clean)) return [{ info: snapshot(job), changed: false }, jobs]
        const next = { ...job, info: { ...job.info, progress: clean } }
        return [{ info: snapshot(next), recovery: job.recovery, changed: true }, new Map(jobs).set(id, next)]
      },
    )
    if (result?.changed) yield* updated(listed(result.info, result.recovery))
    return result?.info
  })

  const create = Effect.fnUntraced(function* (input: {
    readonly id: string
    readonly type: string
    readonly title?: string
    readonly metadata?: Record<string, unknown>
    readonly recovery?: Recovery
    readonly notificationID?: SessionMessage.ID
    readonly background?: boolean
    readonly held?: boolean
    readonly started_at: number
    readonly persist: boolean
    readonly run: Effect.Effect<string, unknown>
    readonly cancel?: Effect.Effect<void>
  }) {
    const done = yield* Deferred.make<Info>()
    const backgrounded = yield* Deferred.make<Info>()
    const result = yield* SynchronizedRef.modifyEffect(
      state.jobs,
      Effect.fnUntraced(function* (jobs): Effect.fn.Return<readonly [RehydrateResult, Map<string, Active>]> {
        const existing = jobs.get(input.id)
        // A settling generation is already reporting; new work starts a fresh generation.
        if (existing?.info.status === "running" && !existing.settling) {
          return [{ info: snapshot(existing) }, jobs]
        }
        const scope = yield* Scope.fork(state.scope, "parallel")
        // Closing the registry interrupts the work without settling it; interrupt its observers too.
        yield* Scope.addFinalizer(scope, Deferred.interrupt(done))
        const notificationID =
          input.notificationID ?? (input.background && input.recovery ? SessionMessage.ID.create() : undefined)
        const held = input.held ? yield* Deferred.make<void>() : undefined
        const job: Active = {
          info: {
            id: input.id,
            type: input.type,
            title: input.title,
            status: "running" as const,
            started_at: input.started_at,
            metadata: input.metadata,
            ...(notificationID ? { notificationID } : {}),
          },
          done,
          backgrounded,
          acknowledged: yield* Deferred.make<void>(),
          ...(held ? { held } : {}),
          scope,
          generation: yield* Ref.updateAndGet(state.generations, (generation) => generation + 1),
          blockingSessions: new Map<SessionSchema.ID, number>(),
          isBackgrounded: input.background === true,
          settling: false,
          consumed: false,
          reported: false,
          cancelledByCaller: false,
          recovery: input.recovery,
          cancel: input.cancel,
        }
        // Background work becomes durable before its run is forked, so no drain can observe
        // an unmarked period.
        if (input.persist && job.isBackgrounded) yield* persistBackground(job)
        return [{ info: snapshot(job), job }, new Map(jobs).set(input.id, job)]
      }),
    )
    if ("job" in result && result.job.isBackgrounded) yield* updated(listed(result.info, result.job.recovery))
    if ("job" in result)
      yield* input.run.pipe(
        Effect.exit,
        Effect.flatMap((exit) => settle(input.id, result.job, exit)),
        Effect.asVoid,
        Effect.forkIn(result.job.scope, { startImmediately: true }),
      )
    return result.info
  })

  const start: Interface["start"] = Effect.fnUntraced(function* (input) {
    return yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const started_at = yield* Clock.currentTimeMillis
        return yield* create({ ...input, started_at, persist: true, run: restore(input.run) })
      }),
    )
  })

  const wait: Interface["wait"] = Effect.fn("Job.wait")(function* (input) {
    const job = (yield* SynchronizedRef.get(state.jobs)).get(input.id)
    if (!job) return { timedOut: false }
    return yield* Effect.gen(function* (): Effect.fn.Return<WaitResult> {
      if (job.info.status !== "running") return { info: snapshot(job), timedOut: false }
      if (input.timeout === undefined) return { info: yield* Deferred.await(job.done), timedOut: false }
      if (input.timeout <= 0) return { info: snapshot(job), timedOut: true }
      const info = yield* Deferred.await(job.done).pipe(Effect.timeoutOption(input.timeout))
      if (info._tag === "Some") return { info: info.value, timedOut: false }
      return { info: snapshot(job), timedOut: true }
    }).pipe(
      // Recoverable wait -> background is a supported handoff, even after failure.
      Effect.tap((result) =>
        result.info?.status === "running" || job.recovery ? Effect.void : consume(input.id, job.scope),
      ),
      // A quietly cancelled job is gone, as if it had been acknowledged: its caller reported it, so no one else does.
      Effect.map((result) => (result.info?.quiet ? { timedOut: false } : result)),
    )
  })

  const removeBlock = Effect.fnUntraced(function* (input: BlockInput, generation: Scope.Closeable) {
    yield* SynchronizedRef.update(state.jobs, (jobs) => {
      const job = jobs.get(input.id)
      if (!job || job.scope !== generation || job.info.status !== "running" || job.isBackgrounded) return jobs
      return new Map(jobs).set(input.id, {
        ...job,
        blockingSessions: decrementSession(job.blockingSessions, input.sessionID),
      })
    })
  })

  const block: Interface["block"] = Effect.fnUntraced(function* (input) {
    const parent = yield* BlockingParent
    const tracksSession = parent === undefined || parent === input.id
    const result = yield* SynchronizedRef.modify(state.jobs, (jobs): readonly [BlockStart, Map<string, Active>] => {
      const job = jobs.get(input.id)
      if (!job) return [{ type: "missing" }, jobs]
      if (job.info.status !== "running") return [{ type: "finished", info: snapshot(job), generation: job.scope }, jobs]
      if (job.isBackgrounded) return [{ type: "backgrounded", info: snapshot(job) }, jobs]
      return [
        { type: "wait", wait: { done: job.done, backgrounded: job.backgrounded, generation: job.scope } },
        tracksSession
          ? new Map(jobs).set(input.id, {
              ...job,
              blockingSessions: incrementSession(job.blockingSessions, input.sessionID),
            })
          : jobs,
      ]
    })
    if (result.type === "missing") return undefined
    if (result.type === "finished") {
      yield* consume(input.id, result.generation)
      return { type: "finished", info: result.info }
    }
    if (result.type === "backgrounded") return { type: "backgrounded", info: result.info }
    return yield* Effect.raceFirst(
      Deferred.await(result.wait.done).pipe(Effect.map((info) => ({ type: "finished" as const, info }))),
      Deferred.await(result.wait.backgrounded).pipe(Effect.map((info) => ({ type: "backgrounded" as const, info }))),
    ).pipe(
      Effect.tap((outcome) => (outcome.type === "finished" ? consume(input.id, result.wait.generation) : Effect.void)),
      Effect.ensuring(tracksSession ? removeBlock(input, result.wait.generation) : Effect.void),
    )
  })

  const markBackground = Effect.fnUntraced(function* (job: Active) {
    const next = {
      ...job,
      isBackgrounded: true,
      blockingSessions: new Map<SessionSchema.ID, number>(),
      info: {
        ...job.info,
        ...(job.recovery ? { notificationID: job.info.notificationID ?? SessionMessage.ID.create() } : {}),
      },
    }
    yield* persistBackground(next)
    return next
  })

  const background: Interface["background"] = Effect.fn("Job.background")(function* (id) {
    let moved: JobInfo | undefined
    const result = yield* SynchronizedRef.modifyEffect(
      state.jobs,
      Effect.fnUntraced(function* (jobs): Effect.fn.Return<readonly [BackgroundResult, Map<string, Active>]> {
        const job = jobs.get(id)
        // Recoverable work may finish before the caller backgrounds it.
        if (!job || (job.info.status !== "running" && !job.recovery)) return [{}, jobs]
        if (job.isBackgrounded) return [{ info: snapshot(job) }, jobs]
        const next = yield* markBackground(job)
        moved = listed(next.info, next.recovery)
        return [{ info: snapshot(next), backgrounded: job.backgrounded }, new Map(jobs).set(id, next)]
      }),
    )
    if (result.info && result.backgrounded) yield* Deferred.succeed(result.backgrounded, result.info)
    yield* updated(moved)
    return result.info
  })

  const backgroundAll: Interface["backgroundAll"] = Effect.fn("Job.backgroundAll")(function* (input) {
    const moved: (JobInfo | undefined)[] = []
    const result = yield* SynchronizedRef.modifyEffect(
      state.jobs,
      Effect.fnUntraced(function* (jobs): Effect.fn.Return<
        readonly [Required<BackgroundResult>[], Map<string, Active>]
      > {
        const results: Required<BackgroundResult>[] = []
        const next = new Map(jobs)
        for (const [id, job] of jobs) {
          if (job.info.status !== "running") continue
          if (job.isBackgrounded) continue
          if (input.type !== undefined && job.info.type !== input.type) continue
          if (!job.blockingSessions.has(input.sessionID)) continue
          const updated = yield* markBackground(job)
          results.push({ info: snapshot(updated), backgrounded: job.backgrounded })
          moved.push(listed(updated.info, updated.recovery))
          next.set(id, updated)
        }
        return [results, next]
      }),
    )
    yield* Effect.forEach(result, (item) => Deferred.succeed(item.backgrounded, item.info), { discard: true })
    yield* Effect.forEach(moved, updated, { discard: true })
    return result.map((item) => item.info)
  })

  // "caller" saves a cancelled outbox row for its notice, "quiet" leaves no row and no entry because the caller
  // reports the cancel itself, and "teardown" (cancelSession) only stops the work.
  // Uninterruptible: once the entry says cancelled, the rest must run, or waiters hang and the work keeps going.
  const cancelInternal = Effect.fnUntraced(function* (id: string, mode: "caller" | "quiet" | "teardown") {
    const quiet = mode === "quiet"
    const completed_at = yield* Clock.currentTimeMillis
    const result = yield* SynchronizedRef.modifyEffect(
      state.jobs,
      Effect.fnUntraced(function* (jobs): Effect.fn.Return<readonly [FinishResult, Map<string, Active>]> {
        const job = jobs.get(id)
        if (!job) return [{}, jobs]
        if (job.info.status !== "running") return [{ info: snapshot(job), generation: job.scope }, jobs]
        // Settling work is already reporting its outcome, so a quiet cancel can't keep it from notifying.
        if (quiet && job.settling) return [{ info: snapshot(job) }, jobs]
        const next = {
          ...job,
          blockingSessions: new Map<SessionSchema.ID, number>(),
          cancelledByCaller: mode !== "teardown",
          info: {
            ...job.info,
            status: "cancelled" as const,
            completed_at,
            ...(quiet ? { quiet: true as const } : {}),
          },
        }
        // Settling work owns its outbox row: the settlement commit writes or deletes it.
        if (quiet && job.info.notificationID) yield* deleteBackgroundRow(job.info.notificationID)
        else if (mode === "caller" && !job.settling) yield* persistBackground(next)
        return [
          {
            info: snapshot(next),
            done: job.done,
            scope: job.scope,
            generation: job.scope,
            cancel: job.cancel,
            acknowledged: job.acknowledged,
            held: job.held,
            listed: listed(next.info, job.recovery),
            cancelled: true,
          },
          new Map(jobs).set(id, next),
        ]
      }),
    )
    // A failing hook must not keep the job from settling.
    if (result.cancel) yield* Effect.ignoreCause(result.cancel)
    if (result.info && result.done) yield* Deferred.succeed(result.done, result.info)
    if (result.done) yield* updated(result.listed)
    if (result.scope) yield* Scope.close(result.scope, Exit.void)
    if (result.generation) yield* consume(id, result.generation)
    // Resolve acknowledgement only after closing the scope so active work is interrupted, not completed.
    if (result.acknowledged) yield* Deferred.succeed(result.acknowledged, undefined)
    if (result.held) yield* Deferred.succeed(result.held, undefined)
    // Nothing acknowledges a quiet cancel, so its entry goes now. Notifiers already waiting got its info above.
    if (result.info?.quiet && result.scope) {
      const scope = result.scope
      yield* SynchronizedRef.update(state.jobs, (jobs) => {
        if (jobs.get(id)?.scope !== scope) return jobs
        const next = new Map(jobs)
        next.delete(id)
        return next
      })
    }
    // Quiet and teardown cancels send no completion notice of their own. Let held ancestors recheck
    // whether this cancellation removed their last piece of blocking work.
    if (result.cancelled && result.info && (mode === "quiet" || mode === "teardown")) {
      yield* Effect.forEach(
        [...settledListeners],
        (listener) =>
          listener(result.info!).pipe(
            Effect.catchCause((cause) =>
              Cause.hasInterruptsOnly(cause)
                ? Effect.failCause(cause)
                : Effect.logWarning("Job settled listener failed", { id, cause }).pipe(Effect.asVoid),
            ),
          ),
        { discard: true },
      )
    }
    return result.info
  }, Effect.uninterruptible)

  const cancel: Interface["cancel"] = Effect.fn("Job.cancel")((id, options) =>
    cancelInternal(id, options?.quiet ? "quiet" : "caller"),
  )

  const cancelSession: Interface["cancelSession"] = Effect.fn("Job.cancelSession")(function* (sessionID, options) {
    const ids = [...(yield* SynchronizedRef.get(state.jobs)).values()]
      .filter((job) => job.info.status === "running" && matchesSession(job, sessionID))
      .map((job) => job.info.id)
    const cancelled = yield* Effect.forEach(ids, (id) => cancelInternal(id, options?.quiet ? "quiet" : "teardown"))
    yield* db
      .delete(JobTable)
      .where(or(eq(JobTable.session_id, sessionID), eq(JobTable.child_session_id, sessionID)))
      .run()
      .pipe(Effect.orDie)
    yield* SynchronizedRef.update(state.jobs, (jobs) => {
      const next = new Map(jobs)
      for (const [id, job] of jobs) {
        if (matchesSession(job, sessionID)) next.delete(id)
      }
      return next
    })
    return cancelled.filter((info): info is Info => info !== undefined)
  })

  const pendingBackground: Interface["pendingBackground"] = Effect.gen(function* () {
    const rows = yield* db
      .select()
      .from(JobTable)
      .orderBy(asc(JobTable.time_created), asc(JobTable.notification_id))
      .all()
      .pipe(Effect.orDie)
    return Array.filterMap(rows, (row) =>
      decodeBackground({
        id: row.id,
        notificationID: row.notification_id,
        recovery: row.recovery,
        status: row.status,
        ...(row.output !== null ? { output: row.output } : {}),
        ...(row.error !== null ? { error: row.error } : {}),
      }),
    )
  }).pipe(Effect.withSpan("Job.pendingBackground"))

  const runningBackground: Interface["runningBackground"] = SynchronizedRef.get(state.jobs).pipe(
    Effect.map((jobs) =>
      [...jobs.values()].flatMap((job) =>
        job.isBackgrounded && job.info.status === "running" && !job.settling && !job.consumed && job.recovery
          ? [job.recovery]
          : [],
      ),
    ),
    Effect.withSpan("Job.runningBackground"),
  )

  const unacknowledgedBackground: Interface["unacknowledgedBackground"] = SynchronizedRef.get(state.jobs).pipe(
    Effect.map((jobs) =>
      [...jobs.values()].flatMap((job) =>
        job.isBackgrounded && !job.consumed && job.recovery ? [{ id: job.info.id, recovery: job.recovery }] : [],
      ),
    ),
    Effect.withSpan("Job.unacknowledgedBackground"),
  )

  const acknowledged: Interface["acknowledged"] = Effect.fn("Job.acknowledged")(function* (id) {
    return (yield* SynchronizedRef.get(state.jobs)).get(id)?.acknowledged
  })

  const hold: Interface["hold"] = Effect.fnUntraced(function* (id, afterSeq) {
    yield* SynchronizedRef.modifyEffect(state.jobs, (jobs) =>
      Effect.gen(function* () {
        const job = jobs.get(id)
        if (!job || job.info.status !== "running") return [undefined, jobs] as const
        const recovery =
          afterSeq !== undefined && job.recovery?.kind === "subagent" && job.recovery.afterSeq === undefined
            ? { ...job.recovery, afterSeq }
            : job.recovery
        const changed = recovery !== job.recovery
        if (!changed && job.held) return [undefined, jobs] as const
        const next = {
          ...job,
          ...(recovery ? { recovery } : {}),
          ...(job.held ? {} : { held: yield* Deferred.make<void>() }),
        }
        if (changed && next.isBackgrounded) yield* persistBackground(next)
        return [undefined, new Map(jobs).set(id, next)] as const
      }),
    )
  })

  const subagentAfterSeq: Interface["subagentAfterSeq"] = Effect.fnUntraced(function* (id) {
    const job = (yield* SynchronizedRef.get(state.jobs)).get(id)
    return job?.recovery?.kind === "subagent" ? job.recovery.afterSeq : undefined
  })

  const awaitHeld: Interface["awaitHeld"] = Effect.fnUntraced(function* (id) {
    const held = (yield* SynchronizedRef.get(state.jobs)).get(id)?.held
    if (held) yield* Deferred.await(held)
  })

  const unhold: Interface["unhold"] = Effect.fnUntraced(function* (id) {
    const held = (yield* SynchronizedRef.get(state.jobs)).get(id)?.held
    if (held) yield* Deferred.succeed(held, undefined)
  })

  const onSettled: Interface["onSettled"] = Effect.fn("Job.onSettled")(function* (listener) {
    settledListeners.add(listener)
    return Effect.sync(() => void settledListeners.delete(listener))
  })

  const rehydrate: Interface["rehydrate"] = Effect.fn("Job.rehydrate")(function* (input) {
    return yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const row = yield* db
          .select({ time_created: JobTable.time_created })
          .from(JobTable)
          .where(eq(JobTable.notification_id, input.notificationID))
          .get()
          .pipe(Effect.orDie)
        const started_at = row?.time_created ?? (yield* Clock.currentTimeMillis)
        return yield* create({
          id: input.id,
          type: input.type,
          title: input.title,
          metadata: input.metadata,
          recovery: input.recovery,
          notificationID: input.notificationID,
          background: true,
          cancel: input.cancel,
          held: input.held,
          started_at,
          persist: false,
          run: restore(input.run),
        })
      }),
    )
  })

  const completeBackground: Interface["completeBackground"] = Effect.fn("Job.completeBackground")((notificationID) =>
    SynchronizedRef.updateEffect(state.jobs, (jobs) =>
      Effect.gen(function* () {
        yield* db.delete(JobTable).where(eq(JobTable.notification_id, notificationID)).run().pipe(Effect.orDie)
        const entry = [...jobs].find(([, job]) => job.info.notificationID === notificationID)
        if (!entry) return jobs
        yield* Deferred.succeed(entry[1].acknowledged, undefined)
        // Cancellation releases held work after its scope closes; a running report acknowledgment releases it now.
        if (entry[1].held && entry[1].info.status === "running") yield* Deferred.succeed(entry[1].held, undefined)
        // Still-running work keeps its entry, but must not persist its row again when it settles.
        if (entry[1].info.status === "running") return new Map(jobs).set(entry[0], { ...entry[1], consumed: true })
        const next = new Map(jobs)
        next.delete(entry[0])
        return next
      }),
    ),
  )

  const currentGeneration: Interface["currentGeneration"] = Effect.fn("Job.currentGeneration")(function* (id) {
    const job = (yield* SynchronizedRef.get(state.jobs)).get(id)
    if (!job) return undefined
    return { generation: job.generation, running: job.info.status === "running" && !job.settling }
  })

  const isCancelled: Interface["isCancelled"] = Effect.fn("Job.isCancelled")(function* (id) {
    return (yield* SynchronizedRef.get(state.jobs)).get(id)?.cancelledByCaller === true
  })

  const prepareSubagentReport: Interface["prepareSubagentReport"] = Effect.fn("Job.prepareSubagentReport")(
    function* (id, boundGeneration) {
      return yield* SynchronizedRef.modify(state.jobs, (jobs): readonly [SubagentReportState, Map<string, Active>] => {
        const job = jobs.get(id)
        // A generation reports at most once, even when an earlier attempt only observed a cancel.
        if (!job?.isBackgrounded || job.reported || !job.info.notificationID || job.recovery?.kind !== "subagent") {
          return [{ mode: "none" }, jobs]
        }
        const live = job.info.status === "running" && !job.settling
        // A cancel within this busy period already consumed the live entry, but it still belongs
        // here. A creation-tick interruption never bound a generation, so any cancel matches.
        const cancelled =
          job.info.status === "cancelled" && (boundGeneration === undefined || job.generation === boundGeneration)
        if (!live && !cancelled) return [{ mode: "none" }, jobs]
        const updated: Active = {
          ...job,
          reported: true,
          ...(job.info.status === "running" ? { settling: true } : {}),
        }
        const next = new Map(jobs).set(id, updated)
        return [
          {
            mode: "background",
            notificationID: job.info.notificationID,
            recovery: job.recovery,
            startedAt: job.info.started_at,
          },
          next,
        ]
      })
    },
  )

  // Called from inside Bus.publish's BEGIN IMMEDIATE commit callback: pure SQL only, never state.jobs.
  const recordSubagentReport: Interface["recordSubagentReport"] = Effect.fn("Job.recordSubagentReport")(
    function* (report) {
      const now = yield* Clock.currentTimeMillis
      yield* upsertBackground({
        notification_id: report.notificationID,
        id: report.recovery.childSessionID,
        session_id: report.recovery.parentSessionID,
        child_session_id: report.recovery.childSessionID,
        kind: "subagent",
        title: report.recovery.description,
        status: report.status,
        output: report.output ?? null,
        error: report.error ?? null,
        recovery: report.recovery,
        time_created: report.startedAt ?? now,
        time_updated: now,
      })
    },
  )

  const deleteBackgroundRow: Interface["deleteBackgroundRow"] = Effect.fn("Job.deleteBackgroundRow")((notificationID) =>
    db.delete(JobTable).where(eq(JobTable.notification_id, notificationID)).run().pipe(Effect.orDie, Effect.asVoid),
  )

  return Service.of({
    get,
    progress,
    start,
    wait,
    block,
    background,
    backgroundAll,
    cancel,
    cancelSession,
    pendingBackground,
    runningBackground,
    unacknowledgedBackground,
    backgroundJobs: JobList.read(db, state.jobs),
    acknowledged,
    hold,
    subagentAfterSeq,
    awaitHeld,
    unhold,
    rehydrate,
    onSettled,
    completeBackground,
    isCancelled,
    currentGeneration,
    prepareSubagentReport,
    recordSubagentReport,
    deleteBackgroundRow,
  })
})

const layer = Layer.effect(Service, make)

export const node = makeGlobalNode({ service: Service, layer, deps: [Database.node, Bus.node] })
