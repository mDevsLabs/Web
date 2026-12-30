import { randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import { and, asc, eq, gt, isNotNull, isNull, lte, min, or } from "drizzle-orm"
import {
  Cause,
  Clock,
  Effect,
  Fiber,
  FiberHandle,
  FiberMap,
  type Latch,
  Schedule,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import type { Agent as AgentNs } from "../agent.js"
import { Agent } from "../agent.js"
import { AutomationCode } from "./code.js"
import { AutomationEvent } from "./event.js"
import { AutomationLifecycle } from "./lifecycle.js"
import { AutomationTable } from "./sql.js"
import type { Database } from "../database/database.js"
import { FileSystem } from "../filesystem.js"
import { LeaderLease } from "../kv/lease.js"
import type { Instance } from "../instance/service.js"
import type { Location } from "../location.js"
import { Permission } from "../permission.js"
import { Plugin } from "../plugin/service.js"
import type { SessionExecution } from "../session/execution.js"
import type { SessionSchema } from "../session/schema.js"
import { SessionInboxTable, SessionTable } from "../session/sql.js"
import {
  type AutomationRecord,
  type AutomationRun,
  DISABLED_RETRY,
  FAILED_RETRY,
  type ID,
  InvalidError,
  LEADER_KEY,
  LEADER_TTL,
  MAX_SLEEP,
  type NotFoundError,
  type Row,
} from "./types.js"

export interface AutomationSchedulerDeps {
  readonly db: Database.Interface["db"]
  readonly doorbell: Latch.Latch
  readonly watches: FiberMap.FiberMap<ID>
  readonly deadlines: Map<ID, SubscriptionRef.SubscriptionRef<number | null>>
  readonly runs: FiberMap.FiberMap<ID>
  readonly slots: Semaphore.Semaphore
  readonly beat: FiberHandle.FiberHandle
  readonly manual: Set<ID>
  readonly execution: SessionExecution.Interface
  readonly inDirectory: (
    directory: string,
    workspaceID?: Location.Ref["workspaceID"],
  ) => <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E | FileSystem.DirectoryNotFoundError, Exclude<R, Instance.Services>>
  readonly settings: (
    directory: string,
    workspaceID?: Location.Ref["workspaceID"],
  ) => Effect.Effect<
    { readonly enabled: boolean; readonly timezone: string | undefined },
    FileSystem.DirectoryNotFoundError
  >
  readonly visible: (directory: string, workspaceID?: Location.Ref["workspaceID"]) => Effect.Effect<boolean>
  readonly readable: (rows: ReadonlyArray<Row>) => Effect.Effect<AutomationRecord[]>
  readonly find: (id: ID) => Effect.Effect<AutomationRecord, NotFoundError>
  readonly apply: (
    id: ID,
    change: (current: AutomationRecord) => AutomationRecord | undefined,
  ) => Effect.Effect<AutomationRecord | undefined>
  readonly settle: (
    record: AutomationRecord,
    run: AutomationRun,
    outcome: AutomationLifecycle.Outcome,
  ) => Effect.Effect<AutomationRecord | undefined>
  readonly pauseWith: (
    id: ID,
    runCount: number,
    now: number,
    reason: string,
  ) => Effect.Effect<AutomationRecord | undefined>
  readonly running: <A, E, R>(id: ID, effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  readonly existing: (sessionID: SessionSchema.ID) => Effect.Effect<SessionSchema.Info | undefined>
  readonly runAction: (
    record: AutomationRecord,
    run: AutomationRun,
    now: number,
    event?: AutomationEvent.Message,
  ) => Effect.Effect<unknown, FileSystem.DirectoryNotFoundError | { readonly _tag: string; readonly message: string }>
}

export const makeScheduler = Effect.fnUntraced(function* (deps: AutomationSchedulerDeps) {
  const {
    apply,
    beat,
    db,
    deadlines,
    doorbell,
    execution,
    existing,
    find,
    inDirectory,
    manual,
    pauseWith,
    readable,
    runAction,
    running,
    runs,
    settings,
    settle,
    slots,
    visible,
    watches,
  } = deps

  const ownerID = randomUUID()
  // Claim once on startup even with nothing active: a finished automation may have left a prompt pending.
  let leadership: "unchecked" | "leader" | "follower" = "unchecked"

  const lease = yield* LeaderLease.make({ key: LEADER_KEY, owner: ownerID, ttl: LEADER_TTL })

  /** Runs one due automation after checking leadership, expiry and whether automations are enabled. */
  const runDue = Effect.fnUntraced(function* (record: AutomationRecord, run: AutomationRun, now: number) {
    // Claimed for each run, not once per tick: the lease may have passed to another process since the tick began.
    if (!(yield* lease.claim(now))) return
    // A slot that only comes up late, after the automation expired (downtime, a retry), never runs.
    if (AutomationLifecycle.expire(record, now))
      return yield* apply(record.id, (current) => AutomationLifecycle.expire(current, now))
    if (!(yield* settings(record.directory)).enabled) {
      // Reading config boots the location, so check again in an hour rather than every tick. The row keeps its
      // due time, so once automations are enabled it catches up like any missed slot.
      yield* apply(record.id, (current) =>
        AutomationLifecycle.defer(current, run.runCount, now + DISABLED_RETRY, { lastOutcome: "disabled" }, now),
      )
      return
    }
    return yield* runAction(record, run, now)
  })

  const eligibleAt = (from: number) =>
    and(
      eq(AutomationTable.status, "active"),
      lte(AutomationTable.next_due_at, from),
      or(isNull(AutomationTable.retry_at), lte(AutomationTable.retry_at, from)),
    )

  const runScheduled = Effect.fnUntraced(function* (id: ID, from: number) {
    // A Run now that started first has the automation; its slot stays due for the next tick.
    if (manual.has(id)) return
    // Selection isn't admission: a timer queued behind slow actions can be paused, removed or rescheduled.
    const rows = yield* db
      .select()
      .from(AutomationTable)
      .where(and(eq(AutomationTable.id, id), eligibleAt(from)))
      .all()
      .pipe(Effect.orDie)
    const record = (yield* readable(rows))[0]
    const run = record && AutomationLifecycle.claim(record, AutomationLifecycle.ScheduledRun.make({ now: from }))
    if (!record || !run) return
    const now = yield* Clock.currentTimeMillis
    yield* running(record.id, runDue(record, run, now)).pipe(
      Effect.catchCause((cause) => {
        if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt
        const error = Cause.squash(cause)
        // The folder (e.g. a removed worktree) is gone; pause rather than retrying every 5 minutes.
        if (error instanceof FileSystem.DirectoryNotFoundError)
          return pauseWith(record.id, run.runCount, now, `Directory no longer exists: ${error.directory}`)
        // Back off rather than retrying a failing run on every tick.
        return Effect.logWarning("automation failed to run", { automationID: record.id, cause }).pipe(
          Effect.andThen(
            apply(record.id, (current) =>
              AutomationLifecycle.defer(
                current,
                run.runCount,
                now + FAILED_RETRY,
                { lastOutcome: "failed", lastOutput: error instanceof Error ? error.message : String(error) },
                now,
              ),
            ),
          ),
        )
      }),
    )
  })

  /**
   * Starts each due automation that isn't already running here, without waiting for it. A run that never ends
   * holds only its own automation and one slot, so the rest keep their schedule.
   */
  const startDue = Effect.fnUntraced(function* (from: number) {
    const due = yield* db
      .select({ id: AutomationTable.id })
      .from(AutomationTable)
      .where(eligibleAt(from))
      .orderBy(asc(AutomationTable.next_due_at))
      .all()
      .pipe(Effect.orDie)
    const started: Array<Fiber.Fiber<void>> = []
    for (const { id } of due) {
      if (manual.has(id) || FiberMap.hasUnsafe(runs, id)) continue
      started.push(
        yield* FiberMap.run(
          runs,
          id,
          slots.withPermit(runScheduled(id, from)).pipe(
            // The next slot may be sooner than the loop's wait, which was set before this run moved it.
            Effect.ensuring(doorbell.open),
          ),
          { onlyIfMissing: true },
        ),
      )
    }
    return started
  }, Effect.withSpan("Automation.tick"))

  // A run interrupted by remove, or by losing leadership, just didn't happen.
  const tick = Clock.currentTimeMillis.pipe(
    Effect.flatMap(startDue),
    Effect.flatMap((started) =>
      Effect.forEach(
        started,
        (fiber) =>
          Fiber.join(fiber).pipe(
            Effect.catchCause((cause) => (Cause.hasInterruptsOnly(cause) ? Effect.void : Effect.failCause(cause))),
          ),
        { discard: true },
      ),
    ),
  )

  // Rows due by `from` that could not run (a failed prompt, a retry_at not yet reached) are rechecked after at most
  // MAX_SLEEP, not in a spin.
  const nextWake = Effect.fnUntraced(function* (from: number) {
    const row = yield* db
      .select({ at: min(AutomationTable.next_due_at) })
      .from(AutomationTable)
      .where(and(eq(AutomationTable.status, "active"), gt(AutomationTable.next_due_at, from)))
      .get()
      .pipe(Effect.orDie)
    if (row?.at == null) return MAX_SLEEP
    return Math.max(0, Math.min(MAX_SLEEP, row.at - (yield* Clock.currentTimeMillis)))
  })

  // A crash between admission and a Session claiming the work can lose the wake. Admission rang the durable doorbell,
  // so a poke hears it, and a user stop that silenced it since stays silent. Each automation records only its
  // last admission, not earlier pending children. Inbox IDs and metadata supplied by callers are not run receipts.
  const rewake = db
    .selectDistinct({ sessionID: SessionInboxTable.session_id })
    .from(AutomationTable)
    .innerJoin(SessionInboxTable, eq(SessionInboxTable.id, AutomationTable.last_message_id))
    .innerJoin(SessionTable, eq(SessionTable.id, SessionInboxTable.session_id))
    .where(and(isNull(SessionTable.revert), isNull(SessionTable.time_suspended)))
    .all()
    .pipe(
      Effect.orDie,
      Effect.flatMap((rows) => Effect.forEach(rows, (row) => execution.poke(row.sessionID), { discard: true })),
    )

  // Only an active timer has a due time.
  const hasActiveTimers = db
    .select({ id: AutomationTable.id })
    .from(AutomationTable)
    .where(and(eq(AutomationTable.status, "active"), isNotNull(AutomationTable.next_due_at)))
    .limit(1)
    .get()
    .pipe(
      Effect.orDie,
      Effect.map((row) => row !== undefined),
    )

  // A process whose config turns automations off for every active directory never takes the lease, so another
  // process sharing the database can run them. A missing directory counts as enabled: the leader pauses it.
  const hasEnabledRows = Effect.gen(function* () {
    const rows = yield* db
      .selectDistinct({ directory: AutomationTable.directory })
      .from(AutomationTable)
      .where(eq(AutomationTable.status, "active"))
      .all()
      .pipe(Effect.orDie)
    for (const row of rows) {
      if (yield* visible(row.directory)) return true
    }
    return false
  })

  // A run still in flight keeps leadership after its automation is paused, so what it did is still recorded.
  const hasWork = FiberMap.size(runs).pipe(
    Effect.flatMap((inflight) => (inflight > 0 ? Effect.succeed(true) : hasEnabledRows)),
  )

  const demote = Effect.gen(function* () {
    yield* FiberMap.clear(watches)
    yield* FiberMap.clear(runs)
    yield* FiberHandle.clear(beat)
    leadership = "follower"
  })

  const releaseLeader = demote.pipe(Effect.andThen(lease.release))

  const heartbeat = Clock.currentTimeMillis.pipe(
    Effect.flatMap(lease.claim),
    Effect.ignore,
    Effect.schedule(Schedule.spaced(LEADER_TTL / 3)),
  )

  // Re-check the original placement and the resource-specific grant before opening a stream or running an action.
  const checkWatch = Effect.fnUntraced(function* (record: AutomationRecord, server: string) {
    const owner = record.sessionID === undefined ? undefined : yield* existing(record.sessionID)
    if (
      !owner ||
      owner.projectID !== record.projectID ||
      owner.location.directory !== record.directory ||
      owner.location.workspaceID !== undefined
    )
      return yield* new InvalidError({
        reason: "The session that authorized this watch moved or was deleted",
      })
    const authorized = record.schedule._tag === "Watch" ? record.schedule.agent : undefined
    const action = "mai_watch_mcp_event"
    yield* Effect.gen(function* () {
      yield* Plugin.awaitActivation
      const agents = yield* Agent.Service
      const agent = yield* agents.select(owner.agent)
      if (!agent.info || agent.id !== (authorized as AgentNs.ID | undefined))
        return yield* new InvalidError({
          reason: "The session agent that authorized this watch changed",
        })
      const permission = yield* Permission.Service
      yield* permission
        .assert({
          action,
          resources: [server],
          sessionID: owner.id,
          agent: agent.id,
        })
        .pipe(Effect.provideService(Permission.Unattended, [{ action, resource: server, effect: "allow" }]))
    }).pipe(inDirectory(record.directory))
  })

  // Like a timer, a watch where automations are off stays active and is checked again later. It starts from now
  // when it reopens, so nothing that happened while it was off runs.
  const disableWatch = (record: AutomationRecord, now: number) =>
    apply(record.id, (current) =>
      AutomationLifecycle.defer(
        current,
        record.history.runCount,
        now + DISABLED_RETRY,
        { lastOutcome: "disabled" },
        now,
      ),
    )

  const expireWatch = (id: ID, now: number) => apply(id, (current) => AutomationLifecycle.expire(current, now))

  // A run cut short by an edit that replaced its trigger is recorded; pause and delete stop it without a record.
  const interrupted = (record: AutomationRecord, run: AutomationRun) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      yield* apply(record.id, (current) =>
        isDeepStrictEqual(current.schedule.trigger, run.trigger)
          ? undefined
          : // An edit isn't a failure, so it neither backs off nor counts toward failures.
            AutomationLifecycle.note(
              current,
              run.runCount,
              { lastOutcome: "skipped", lastOutput: "Interrupted by trigger update" },
              now,
            ),
      )
    }).pipe(Effect.ignore)

  const watch = Effect.fnUntraced(function* (id: ID, expires: number | null) {
    // Expiry stops admission, but cannot cut a delivery between its inbox write and cursor commit.
    const delivery = yield* Semaphore.make(1)
    const open = Effect.gen(function* () {
      const record = yield* find(id)
      const schedule = record.schedule
      if (schedule._tag !== "Watch" || schedule.lifecycle._tag !== "Active") return Stream.empty
      const trigger = schedule.trigger
      const now = yield* Clock.currentTimeMillis
      if (record.expiresAt !== undefined && now >= record.expiresAt) return Stream.fromEffectDrain(expireWatch(id, now))
      if (!(yield* settings(record.directory)).enabled) return Stream.fromEffectDrain(disableWatch(record, now))
      yield* checkWatch(record, trigger.server)
      const stream = yield* AutomationEvent.follow(trigger, { cursor: schedule.lifecycle.cursor, seen: [] }).pipe(
        inDirectory(record.directory),
      )
      return stream.pipe(
        Stream.takeWhileEffect(
          Effect.fnUntraced(function* (update) {
            if (update.type === "pending") return true
            const current = yield* find(id)
            const at = yield* Clock.currentTimeMillis
            const run = AutomationLifecycle.claim(
              current,
              AutomationLifecycle.EventRun.make({ cursor: update.position.cursor }),
            )
            if (!run || !(yield* lease.claim(at))) return false
            if (current.expiresAt !== undefined && at >= current.expiresAt) {
              yield* expireWatch(id, at)
              return false
            }
            if (!(yield* settings(current.directory)).enabled) {
              yield* disableWatch(current, at)
              return false
            }
            yield* checkWatch(current, trigger.server)
            if (update.type === "position") {
              yield* settle(current, run, { ended: at })
              return true
            }
            yield* runAction(current, run, at, update).pipe(
              Effect.catchIf(
                (error) => !(error instanceof FileSystem.DirectoryNotFoundError),
                (error) =>
                  settle(current, run, {
                    ended: at,
                    updated: at,
                    note: { lastOutcome: "failed", lastOutput: AutomationCode.boundedOutput(error.message) },
                  }),
              ),
              Effect.onInterrupt(() => interrupted(current, run)),
            )
            return (yield* find(id)).schedule.lifecycle._tag === "Active"
          }, delivery.withPermit),
        ),
      )
    }).pipe(Stream.unwrap, Stream.runDrain)
    const deadline = yield* SubscriptionRef.make(expires)
    deadlines.set(id, deadline)
    // The deadline may be stale (another process changed the expiry), so the row decides; otherwise wait for its expiry.
    const expire = Effect.gen(function* () {
      const record = yield* find(id)
      const now = yield* Clock.currentTimeMillis
      if (record.expiresAt !== undefined && now >= record.expiresAt) {
        yield* expireWatch(id, now)
        return true
      }
      yield* SubscriptionRef.set(deadline, record.expiresAt ?? null)
      return false
    })
    const run = Effect.raceFirst(
      open,
      SubscriptionRef.changes(deadline).pipe(
        Stream.switchMap((at) =>
          at === null
            ? Stream.never
            : Stream.fromEffect(
                Clock.currentTimeMillis.pipe(Effect.flatMap((now) => Effect.sleep(Math.max(0, at - now)))),
              ),
        ),
        Stream.mapEffect(() => delivery.withPermit(expire)),
        Stream.takeUntil((expired) => expired),
        Stream.runDrain,
      ),
    )
    yield* run.pipe(
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.interrupt
          : Effect.gen(function* () {
              const reason = Cause.squash(cause)
              const record = yield* find(id)
              if (record.schedule.lifecycle._tag === "Active")
                yield* pauseWith(
                  id,
                  record.history.runCount,
                  yield* Clock.currentTimeMillis,
                  (reason instanceof Error ? reason.message : String(reason)).slice(0, 1024),
                )
            }),
      ),
      Effect.catchTag("Automation.NotFoundError", () => Effect.void),
      Effect.ensuring(
        Effect.sync(() => {
          if (deadlines.get(id) === deadline) deadlines.delete(id)
        }),
      ),
    )
  })

  // The lease/doorbell loop also sees changes from other processes. It never polls a producer for events.
  const reconcileWatches = Effect.fnUntraced(function* (now: number) {
    const rows = yield* db
      .select()
      .from(AutomationTable)
      .where(
        and(
          eq(AutomationTable.status, "active"),
          or(isNull(AutomationTable.retry_at), lte(AutomationTable.retry_at, now)),
        ),
      )
      .all()
      .pipe(Effect.orDie)
    const active = (yield* readable(rows)).filter((record) => record.schedule._tag === "Watch")
    const ids = new Set(active.map((record) => record.id))
    for (const [id] of Array.from(watches)) if (!ids.has(id)) yield* FiberMap.remove(watches, id)
    for (const record of active) {
      // An open watch whose directory turned automations off closes now, not on its next event. Its directory is
      // already loaded, so reading its config is cheap.
      if (yield* FiberMap.has(watches, record.id)) {
        // A missing directory is left to the watch, which pauses on it.
        const enabled = yield* settings(record.directory).pipe(
          Effect.map((config) => config.enabled),
          Effect.catchTag("FileSystem.DirectoryNotFoundError", () => Effect.succeed(true)),
        )
        if (enabled) continue
        yield* FiberMap.remove(watches, record.id)
        yield* disableWatch(record, now)
        continue
      }
      yield* FiberMap.run(watches, record.id, watch(record.id, record.expiresAt ?? null), { onlyIfMissing: true })
    }
    return active.length
  })

  /** Sleeps until the doorbell rings (an automation was created or resumed) or MAX_SLEEP passes. */
  const idle = doorbell.await.pipe(Effect.timeoutOption(MAX_SLEEP))

  const loop = Effect.gen(function* () {
    yield* doorbell.close
    const active = yield* hasWork
    if (!active && leadership !== "unchecked") {
      if (leadership === "leader") yield* releaseLeader
      return yield* idle
    }
    const now = yield* Clock.currentTimeMillis
    if (!(yield* lease.claim(now))) {
      yield* demote
      return yield* idle
    }
    if (leadership !== "leader") {
      leadership = "leader"
      // Renewed for as long as this process leads, so a long run can't let the lease lapse mid-run.
      yield* FiberHandle.run(beat, heartbeat, { onlyIfMissing: true })
      yield* rewake.pipe(Effect.catchCause((cause) => Effect.logError("automation rewake failed", { cause })))
    }
    if (!active) {
      yield* releaseLeader
      return yield* idle
    }
    // No timer tick or next-slot query for event-only databases; timer-only databases need no extra probe.
    if ((yield* reconcileWatches(now)) > 0 && !(yield* hasActiveTimers)) return yield* idle
    yield* startDue(now).pipe(Effect.catchCause((cause) => Effect.logError("automation tick failed", { cause })))
    if (!(yield* hasWork)) {
      yield* releaseLeader
      return yield* idle
    }
    const wait = yield* nextWake(now)
    if (wait > 0) yield* doorbell.await.pipe(Effect.timeoutOption(wait))
  })

  // A storage failure (a full disk, a lock held past busy_timeout) dies inside the loop's own queries. Log it and try
  // again after MAX_SLEEP instead of ending the scheduler for the life of the process. A failure that races shutdown
  // carries an interrupt too, and still stops the loop.
  const run = Effect.forever(
    loop.pipe(
      Effect.catchCauseIf(
        (cause) => !Cause.hasInterrupts(cause),
        (cause) =>
          Effect.logError("automation scheduler failed", { cause }).pipe(Effect.andThen(Effect.sleep(MAX_SLEEP))),
      ),
    ),
  ).pipe(Effect.ensuring(releaseLeader))

  return { run, tick }
})
