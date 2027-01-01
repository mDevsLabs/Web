export * as Automation from "./automation.js"

import { isDeepStrictEqual } from "node:util"
import { and, asc, eq } from "drizzle-orm"
import {
  absurd,
  Cause,
  Clock,
  Deferred,
  Effect,
  FiberMap,
  Latch,
  Layer,
  Result,
  type Schema,
  Semaphore,
  SubscriptionRef,
} from "effect"
import { type Node, makeGlobalNode } from "@mdevs/mai-util/effect/app-node"
import type { LayerNode } from "@mdevs/mai-util/effect/layer-node"
import { FSUtil } from "@mdevs/mai-util/fs-util"
import {
  Action,
  ActionInput,
  CreateInput,
  ID,
  Info,
  Outcome,
  Request,
  runSessionID,
  Status,
  Target,
  Trigger,
  Update,
  UpdateInput,
} from "@mdevs/mai-schema/automation"
import type { ProjectID } from "@mdevs/mai-schema/project-id"
import { AbsolutePath } from "@mdevs/mai-schema/schema"
import { Agent } from "./agent.js"
import { type Invocation, matchesAuthor } from "./automation/author.js"
import { AutomationCode } from "./automation/code.js"
import { AutomationEvent } from "./automation/event.js"
import { deliverySummary, limited, pauseNotice, timedOut, toInfo } from "./automation/helpers.js"
import { AutomationLifecycle } from "./automation/lifecycle.js"
import { makePreparer } from "./automation/prepare.js"
import { makeScheduler } from "./automation/scheduler.js"
import { AutomationShell } from "./automation/shell.js"
import { AutomationTable } from "./automation/sql.js"
import {
  type AutomationRecord,
  type AutomationRun,
  DisabledError,
  type Interface,
  InvalidError,
  type ListInput,
  NotFoundError,
  RUN_CONCURRENCY,
  type Row,
  Service,
} from "./automation/types.js"
import { Config } from "./config.js"
import { Database } from "./database/database.js"
import { EnvironmentHost } from "./environment/host.js"
import { FileSystem } from "./filesystem.js"
import { Instance } from "./instance/service.js"
import { Location } from "./location.js"
import { LocationServiceMap } from "./location-service-map.js"
import { Model } from "./model.js"
import { Permission } from "./permission.js"
import { Plugin } from "./plugin/service.js"
import { Project } from "./project.js"
import { Session } from "./session.js"
import { SessionDoorbell } from "./session/doorbell.js"
import { SessionExecution } from "./session/execution.js"
import { SessionMessage } from "./session/message.js"
import type { SessionSchema } from "./session/schema.js"
import { requireOpen } from "./session/session.js"
import { SessionInboxTable } from "./session/sql.js"
import { SubagentDepth } from "./session/subagent-depth.js"
import { ShellResult } from "./shell/result.js"
import { FiberHandle } from "effect"
import path from "node:path"

export {
  Action,
  ActionInput,
  CreateInput,
  DisabledError,
  ID,
  Info,
  InvalidError,
  NotFoundError,
  Outcome,
  Request,
  Service,
  Status,
  Target,
  Trigger,
  Update,
  UpdateInput,
  type Interface,
  type ListInput,
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const database = yield* Database.Service
    const db = database.db
    const fs = yield* FSUtil.Service
    const host = yield* EnvironmentHost.Service
    const sessions = yield* Session.Service
    const projects = yield* Project.Service
    const locations = yield* LocationServiceMap.Service
    const instances = yield* Instance.Service
    const execution = yield* SessionExecution.Service
    const scope = yield* Effect.scope
    const doorbell = yield* Latch.make()
    const watches = yield* FiberMap.make<ID>()
    // The expiry each open watch waits for, so an update can move it without reopening the stream.
    const deadlines = new Map<ID, SubscriptionRef.SubscriptionRef<number | null>>()
    // Scheduled runs, one per automation, owned by leadership like watches.
    const runs = yield* FiberMap.make<ID>()
    const slots = yield* Semaphore.make(RUN_CONCURRENCY)
    const beat = yield* FiberHandle.make()
    // Automations a Run now is running in this process.
    const manual = new Set<ID>()
    // Runs in progress in this process, counted because a timer slot can start before the previous command exits.
    const inflight = new Map<ID, number>()
    const running = <A, E, R>(id: ID, effect: Effect.Effect<A, E, R>) =>
      Effect.acquireUseRelease(
        Effect.sync(() => inflight.set(id, (inflight.get(id) ?? 0) + 1)),
        () => effect,
        () =>
          Effect.sync(() => {
            const left = (inflight.get(id) ?? 1) - 1
            if (left > 0) inflight.set(id, left)
            else inflight.delete(id)
          }),
      )
    const info = (record: AutomationRecord, isRunning = inflight.has(record.id)) => toInfo(record, isRunning)

    /**
     * The agent a run's child Session starts with, if `owner` could start it with the subagent tool: not hidden, not
     * primary-only, within the depth limit and already allowed in the owner's current Location. The code/tools
     * authorized when the automation was created do not grant permission to start a child. A `model` the target
     * names is resolved here too, in the same Location as the agent.
     */
    const subagent = (
      owner: SessionSchema.Info,
      id: Agent.ID,
      invocation?: Invocation,
      model?: string,
      authorize = true,
    ) =>
      Effect.gen(function* () {
        yield* Plugin.awaitActivation
        const location = yield* Location.Service
        if (location.project.id !== owner.projectID)
          return yield* new InvalidError({ reason: "The creating session's location is no longer in its project" })
        const config = yield* Config.Service
        const limit = yield* SubagentDepth.reached(owner, sessions, config)
        if (limit !== undefined) return yield* new InvalidError({ reason: `Subagent depth limit reached (${limit})` })
        const agents = yield* Agent.Service
        const agent = yield* agents.resolve(id)
        if (!agent) return yield* new InvalidError({ reason: `Unknown subagent: ${id}` })
        if (agent.hidden) return yield* new InvalidError({ reason: `Subagent ${id} is hidden` })
        if (agent.mode === "primary") return yield* new InvalidError({ reason: `Agent ${id} is primary-only` })
        const creator = yield* agents.resolve(owner.agent)
        if (!creator)
          return yield* new InvalidError({
            reason: `Creating session's agent not found: ${owner.agent ?? "(default)"}`,
          })
        if (invocation && !matchesAuthor(owner, creator, invocation))
          return yield* new InvalidError({ reason: "Use the session's current agent for the automation" })
        const models = yield* Model.Service
        const resolved =
          model === undefined
            ? undefined
            : yield* Model.resolveRef(models, model).pipe(
                Effect.mapError((error) => new InvalidError({ reason: error.reason })),
              )
        if (authorize) {
          const permission = yield* Permission.Service
          yield* permission
            .assert({
              action: "subagent",
              resources: [agent.id],
              ...(invocation ?? { sessionID: owner.id, agent: creator.id }),
            })
            .pipe(
              // Only consulted for an ask. Never borrow an ambient grant, even if a hook turned a config allow into an ask.
              Effect.provideService(Permission.Unattended, [{ action: "subagent", resource: "*", effect: "deny" }]),
              Effect.catchTag(
                "Permission.BlockedError",
                (error) => new InvalidError({ reason: `Cannot start subagent ${id}: ${error.message}` }),
              ),
            )
        }
        return { agent, model: resolved }
      }).pipe(instances.provide(owner))

    /** Runs `effect` in the Location of `directory`; fails with DirectoryNotFoundError when the folder is gone. */
    const inDirectory =
      (directory: string, workspaceID?: Location.Ref["workspaceID"]) =>
      <A, E, R>(effect: Effect.Effect<A, E, R>) =>
        Effect.provide(
          effect,
          locations.get(LocationServiceMap.canonical({ directory: AbsolutePath.make(directory), workspaceID })),
        )

    // Config is per location, so an automation follows the config of the directory it runs in.
    const settings = (directory: string, workspaceID?: Location.Ref["workspaceID"]) =>
      Effect.gen(function* () {
        const config = yield* Config.Service
        const entries = yield* config.entries()
        return {
          enabled: Config.latest(entries, "automations") ?? true,
          timezone: Config.latest(entries, "timezone"),
        }
      }).pipe(inDirectory(directory, workspaceID))

    // An automation whose folder is gone stays manageable, so it can be inspected and deleted.
    // Skip booting a local Location when its directory is missing so periodic polls do not churn.
    // Remote workspace placements do not live on the host filesystem, and `locations.has` includes
    // private instances, so stat local directories directly instead of consulting `has`.
    const visible = (directory: string, workspaceID?: Location.Ref["workspaceID"]) =>
      Effect.gen(function* () {
        if (workspaceID === undefined && host.available && !(yield* fs.isDir(directory))) return true
        return yield* settings(directory, workspaceID).pipe(
          Effect.map((value) => value.enabled),
          Effect.catchTag("FileSystem.DirectoryNotFoundError", () => Effect.succeed(true)),
        )
      })

    /** No code path writes a row that doesn't decode, so one that doesn't is a defect. */
    const decoded = (row: Row) =>
      Result.match(AutomationLifecycle.decode(row), {
        onSuccess: Effect.succeed,
        onFailure: (reason) => Effect.die(new Error(`Automation ${row.id} is stored in an invalid state: ${reason}`)),
      })

    /** Lists and the scheduler skip a row that doesn't decode, so one bad row doesn't stop the rest. */
    const readable = (rows: ReadonlyArray<Row>) =>
      Effect.forEach(rows, (row) =>
        Result.match(AutomationLifecycle.decode(row), {
          onSuccess: (record) => Effect.succeed([record]),
          onFailure: (reason) =>
            Effect.logWarning("automation skipped: stored in an invalid state", { automationID: row.id, reason }).pipe(
              Effect.as([]),
            ),
        }),
      ).pipe(Effect.map((records) => records.flat()))

    const findRow = (id: ID) =>
      db
        .select()
        .from(AutomationTable)
        .where(eq(AutomationTable.id, id))
        .get()
        .pipe(
          Effect.orDie,
          Effect.flatMap((row) => (row ? Effect.succeed(row) : Effect.fail(new NotFoundError({ automationID: id })))),
        )

    const find = (id: ID) => findRow(id).pipe(Effect.flatMap(decoded))

    /**
     * The row of an automation callers may manage: it exists, is in `projectID` when given, and its directory has
     * automations on. Ownership is checked first so another project's config is never read.
     */
    const findVisibleRow = (id: ID, projectID?: ProjectID) =>
      Effect.gen(function* () {
        const row = yield* findRow(id)
        if (projectID !== undefined && row.project_id !== projectID)
          return yield* new NotFoundError({ automationID: id })
        if (!(yield* visible(row.directory))) return yield* new DisabledError()
        return row
      })

    const findVisible = (id: ID, projectID?: ProjectID) => findVisibleRow(id, projectID).pipe(Effect.flatMap(decoded))

    /**
     * Reads the automation, applies `change` to it and writes what it returns, in one transaction, so nothing written
     * since the caller read it is lost. Undefined writes nothing.
     */
    const transition = <E>(
      id: ID,
      change: (current: AutomationRecord) => Effect.Effect<AutomationRecord | undefined, E>,
    ) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            const row = yield* tx
              .select()
              .from(AutomationTable)
              .where(eq(AutomationTable.id, id))
              .get()
              .pipe(Effect.orDie)
            if (!row) return undefined
            const next = yield* change(yield* decoded(row))
            if (next === undefined) return undefined
            yield* tx
              .update(AutomationTable)
              .set(AutomationLifecycle.encode(next))
              .where(eq(AutomationTable.id, id))
              .run()
              .pipe(Effect.orDie)
            return next
          }),
        )
        .pipe(Effect.catchTag("SqlError", Effect.die))

    const apply = (id: ID, change: (current: AutomationRecord) => AutomationRecord | undefined) =>
      transition(id, (current) => Effect.succeed(change(current)))

    const settle = (record: AutomationRecord, run: AutomationRun, outcome: AutomationLifecycle.Outcome) =>
      apply(record.id, (current) => AutomationLifecycle.settle(current, run, outcome))

    /** Pauses with the reason a run couldn't go on, unless another run was recorded since `runCount`. */
    const pauseWith = Effect.fnUntraced(function* (id: ID, runCount: number, now: number, reason: string) {
      let notify = false
      const paused = yield* apply(id, (current) => {
        const next = AutomationLifecycle.pause(current, now, { runCount, reason })
        notify = next !== undefined && current.schedule.lifecycle._tag === "Active"
        return next
      })
      if (!notify || !paused?.sessionID) return paused
      yield* sessions
        .synthetic({
          sessionID: paused.sessionID,
          text: pauseNotice(paused, reason),
          description: `Automation "${paused.name}" paused`,
          metadata: { automation: { id: paused.id, name: paused.name } },
        })
        .pipe(
          Effect.catchTag("Session.NotFoundError", () => Effect.void),
          Effect.catchCause((cause) =>
            Cause.hasInterruptsOnly(cause)
              ? Effect.interrupt
              : Effect.logWarning("automation pause notice failed", {
                  automationID: paused.id,
                  sessionID: paused.sessionID,
                  cause,
                }),
          ),
        )
      return paused
    })

    const pending = (id: SessionMessage.ID) =>
      db
        .select({ delivery: SessionInboxTable.delivery })
        .from(SessionInboxTable)
        .where(eq(SessionInboxTable.id, id))
        .get()
        .pipe(Effect.orDie)

    const existing = (sessionID: SessionSchema.ID) =>
      sessions.get(sessionID).pipe(Effect.catchTag("Session.NotFoundError", () => Effect.undefined))

    const promptTarget = Effect.fnUntraced(function* (record: AutomationRecord, run: AutomationRun, to: Target) {
      if (to.session !== undefined) {
        const target = yield* existing(to.session)
        if (!target) return yield* new InvalidError({ reason: `Target session ${to.session} no longer exists` })
        if (target.projectID !== record.projectID)
          return yield* new InvalidError({ reason: `Target session ${to.session} moved to another project` })
        return yield* requireOpen(target)
      }

      // The child hangs off the creating Session, so a run needs that Session.
      const owner = record.sessionID === undefined ? undefined : yield* existing(record.sessionID)
      if (!owner)
        return yield* new InvalidError({ reason: "The session that created this automation no longer exists" })
      if (owner.projectID !== record.projectID)
        return yield* new InvalidError({ reason: "The session that created this automation moved to another project" })
      const target = yield* subagent(owner, to.subagent, undefined, to.model)
      // The id is derived from the run too, so a retry adopts the child it already started instead of leaking one.
      // Like the subagent tool's children it inherits the parent's location and permissions, but it reports to no one.
      const child = yield* sessions
        .create({
          id: runSessionID(record.id, run.runCount + 1),
          parentID: owner.id,
          agent: target.agent.id,
          model: target.model ?? target.agent.model ?? owner.model,
          title: record.name,
        })
        .pipe(Effect.catchTag("Session.FolderNotFoundError", (error) => new InvalidError({ reason: error.message })))
      // Session.create adopts an existing ID, even if its caller requested a different parent, agent or model.
      if (
        child.parentID !== owner.id ||
        child.agent !== target.agent.id ||
        child.projectID !== record.projectID ||
        (target.model !== undefined &&
          (child.model?.providerID !== target.model.providerID ||
            child.model?.id !== target.model.id ||
            (child.model?.variant ?? "default") !== (target.model.variant ?? "default")))
      )
        return yield* new InvalidError({
          reason: `Run child ${child.id} has a different parent, agent, model or project`,
        })
      if (!isDeepStrictEqual(child.location, owner.location))
        return yield* new InvalidError({ reason: `Run child ${child.id} is no longer in the creator's location` })
      if (!isDeepStrictEqual(child.permissions, owner.permissions))
        return yield* new InvalidError({ reason: `Run child ${child.id} no longer matches the creator's permissions` })
      return yield* requireOpen(child)
    })

    const codeFailed = Effect.fnUntraced(function* (
      record: AutomationRecord,
      run: AutomationRun,
      outcome: Extract<AutomationCode.Outcome, { ok: false }>,
    ) {
      const ended = yield* Clock.currentTimeMillis
      // Preserve the diagnostic even when logs alone would fill the budget.
      const reason = outcome.output === undefined ? outcome.error : `${outcome.error}\n${outcome.output}`
      return yield* settle(record, run, {
        ended,
        updated: ended,
        failures: "count",
        note: { lastOutcome: "failed", lastOutput: AutomationCode.boundedOutput(reason) },
      })
    })

    const runShell = Effect.fnUntraced(function* (
      record: AutomationRecord,
      run: AutomationRun,
      action: Extract<Action, { type: "shell" }>,
      now: number,
    ) {
      const number = run.runCount + 1
      const owner = record.sessionID === undefined ? undefined : yield* existing(record.sessionID)
      if (!owner)
        return yield* pauseWith(
          record.id,
          run.runCount,
          now,
          "The session that authorized this command no longer exists",
        )
      // A workspace session's commands belong in its sandbox, which an automation here cannot reach.
      if (owner.location.workspaceID !== undefined)
        return yield* pauseWith(
          record.id,
          run.runCount,
          now,
          "The session that authorized this command runs in a workspace environment",
        )
      const missingDirectory = () =>
        pauseWith(record.id, run.runCount, now, `Directory no longer exists: ${record.directory}`)
      // The saved Location may still be cached after its directory is removed.
      if (!(yield* fs.isDir(record.directory))) return yield* missingDirectory()

      const admitted = yield* Deferred.make<void, FileSystem.DirectoryNotFoundError>()
      yield* Effect.gen(function* () {
        // The timeout counts from the run's start, launch included, and stops the command.
        const fail = (timeout: string) => Effect.fail(new Error(timedOut(timeout)))
        const started = yield* limited(
          record.timeout,
          now,
          AutomationShell.start(owner, action, record.directory),
          fail,
        ).pipe(Effect.result)

        // Advance on launch, so the next timer slot or event can start before this command exits.
        yield* settle(record, run, { ended: now, updated: now, ran: now })
        yield* Deferred.succeed(admitted, undefined)

        const ended = yield* (
          Result.isSuccess(started) ? limited(record.timeout, now, started.success, fail) : Effect.fail(started.failure)
        ).pipe(Effect.result)
        const captured = Result.isSuccess(ended) ? ShellResult.output(ended.success) : undefined
        const output = captured
          ? `Exit code: ${captured.exit ?? "unknown"}\n${captured.output}`
          : Result.isFailure(ended)
            ? ended.failure.message
            : ""
        const at = yield* Clock.currentTimeMillis
        // A late completion must not replace a newer run's result or the reason the automation paused.
        yield* apply(record.id, (current) =>
          current.schedule.lifecycle._tag === "Paused"
            ? undefined
            : AutomationLifecycle.note(
                current,
                number,
                {
                  lastOutcome: captured?.exit === 0 ? "fired" : "failed",
                  lastOutput: AutomationCode.boundedOutput(output),
                },
                at,
              ),
        )
      }).pipe(
        Effect.asVoid,
        (effect) => running(record.id, effect),
        inDirectory(record.directory),
        Effect.onExit((exit) => Deferred.done(admitted, exit)),
        Effect.forkIn(scope),
      )
      return yield* Deferred.await(admitted).pipe(
        Effect.catchTag("FileSystem.DirectoryNotFoundError", missingDirectory),
      )
    })

    const runAction = Effect.fnUntraced(
      function* (record: AutomationRecord, run: AutomationRun, now: number, event?: AutomationEvent.Message) {
        const action = record.action
        if (action.type === "shell") return yield* runShell(record, run, action, now)
        const number = run.runCount + 1
        const dueAt = run.due ?? now
        const late = now - dueAt >= AutomationLifecycle.LATE_AFTER
        const id = `msg_${record.id}_${number}`
        type Completion = {
          readonly note: AutomationLifecycle.Note
          readonly state?: Schema.Json
          readonly failures?: "reset"
        }
        // Commit the action result and advance the cursor or timer together, only after any handoff is durable.
        const complete = Effect.fnUntraced(function* (result: Completion, done = false) {
          const ended = yield* Clock.currentTimeMillis
          yield* settle(record, run, {
            ...result,
            note: { ...result.note, lastOutcome: late ? "late" : "fired" },
            ended,
            updated: action.type === "code" ? ended : now,
            ran: now,
            done,
          })
        })

        const admit = (target: SessionSchema.Info, text: string, result: Completion, done = false) => {
          // A code action's unsuffixed ID identifies its tool calls, not its returned prompt.
          const messageID = SessionMessage.ID.make(action.type === "code" ? `${id}_send` : id)
          const trigger = run.trigger
          return sessions
            .synthetic({
              sessionID: target.id,
              id: messageID,
              text,
              description: AutomationEvent.description(record.name, trigger, event?.event.data),
              delivery: "steer",
              metadata: {
                source: "automation",
                automation: {
                  id: record.id,
                  name: record.name,
                  run: number,
                  dueAt,
                  late,
                  ...(trigger.type === "event"
                    ? { trigger: "event", server: trigger.server, event: trigger.event }
                    : { trigger: run.claim._tag === "Manual" ? "manual" : "schedule" }),
                },
              },
            })
            .pipe(
              // A pause or trigger edit must not interrupt an accepted handoff before its checkpoint.
              Effect.andThen(complete({ ...result, note: { ...result.note, lastMessageID: messageID } }, done)),
              Effect.uninterruptible,
              // Check the handoff location before accepting a run, even when the code ran elsewhere.
              instances.provide(target),
            )
        }

        switch (action.type) {
          case "prompt": {
            const text = event ? AutomationEvent.prompt(action.prompt, event) : action.prompt
            // One oversized event is skipped, so the watch moves past it instead of stopping on it.
            if (event && Buffer.byteLength(text) > 32_768)
              return yield* settle(record, run, {
                ended: now,
                updated: now,
                note: { lastOutcome: "skipped", lastOutput: "Event prompt exceeds 32 KiB" },
              })
            const target = yield* promptTarget(record, run, action.to)
            // Only an unchanging timer prompt can be coalesced. Re-wake it in case the first wake was lost.
            const last = record.history.lastMessageID
            if (!event && action.to.session && last) {
              const coalesced = yield* db.transaction(() =>
                Effect.gen(function* () {
                  const row = yield* pending(last)
                  if (!row) return false
                  yield* SessionDoorbell.ring(db, target.id)
                  return true
                }),
              )
              if (coalesced) {
                if (!target.revert) yield* execution.poke(target.id)
                return yield* settle(record, run, {
                  ended: yield* Clock.currentTimeMillis,
                  updated: now,
                  note: { lastOutcome: "skipped" },
                })
              }
            }
            return yield* admit(target, text, { note: { lastOutput: deliverySummary(target.id, action.to.subagent) } })
          }

          case "code": {
            // The tools were authorized for the creating Session's agent and permissions, so a run needs that Session.
            const owner = record.sessionID === undefined ? undefined : yield* existing(record.sessionID)
            if (!owner)
              return yield* pauseWith(
                record.id,
                run.runCount,
                now,
                `The session that authorized this automation's tools no longer exists`,
              )
            if (owner.projectID !== record.projectID)
              return yield* pauseWith(
                record.id,
                run.runCount,
                now,
                "The session that authorized this automation's tools moved to another project",
              )
            // Tool and code runs need a local session, the same as creating an automation from one.
            if (owner.location.workspaceID !== undefined)
              return yield* pauseWith(
                record.id,
                run.runCount,
                now,
                "The session that authorized this automation's tools runs in a workspace environment",
              )
            const outcome = yield* running(
              record.id,
              AutomationCode.run(owner, action, {
                automationID: record.id,
                messageID: SessionMessage.ID.make(id),
                state: record.state,
                now,
                runs: record.history.runCount,
                ...(record.timeout !== undefined && { timeout: record.timeout }),
                ...(event && { event: AutomationEvent.input(event) }),
              }).pipe(inDirectory(record.directory)),
            )
            if (!outcome.ok && outcome.unavailable)
              return yield* settle(record, run, {
                ended: yield* Clock.currentTimeMillis,
                updated: now,
                note: { lastOutcome: "skipped", lastOutput: `skipped: ${outcome.error}` },
              })
            if (!outcome.ok) return yield* codeFailed(record, run, outcome)

            const result = {
              ...(outcome.state !== undefined && { state: outcome.state }),
              failures: "reset" as const,
              note: { lastOutput: outcome.output },
            }
            const send = outcome.send
            if (!send) return yield* complete(result, outcome.done)
            const sent = yield* promptTarget(record, run, send.to ?? { session: owner.id }).pipe(
              Effect.flatMap((target) =>
                admit(
                  target,
                  send.prompt,
                  {
                    ...result,
                    note: {
                      lastOutput: AutomationCode.handoffOutput(
                        deliverySummary(target.id, send.to?.subagent),
                        outcome.output,
                      ),
                    },
                  },
                  outcome.done,
                ),
              ),
              Effect.result,
            )
            if (Result.isFailure(sent)) {
              const error = sent.failure
              if (error instanceof InvalidError || error instanceof FileSystem.DirectoryNotFoundError)
                return yield* error
              return yield* codeFailed(record, run, { ok: false, output: outcome.output, error: error.message })
            }
            return
          }
          default:
            return absurd<void>(action)
        }
      },
      (effect, record, run, now, _event?: AutomationEvent.Message) =>
        effect.pipe(
          Effect.catchTag("Automation.InvalidError", (error) => pauseWith(record.id, run.runCount, now, error.reason)),
        ),
    )

    const { run, tick } = yield* makeScheduler({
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
    })

    const { prepare } = makePreparer({
      inDirectory,
      instances,
      projects,
      sessions,
      settings,
      subagent,
    })

    /** Runs a Run now unless this process is already running the automation. */
    const exclusive = <A, E, R>(effect: Effect.Effect<A, E | InvalidError, R>, id: ID) =>
      Effect.acquireUseRelease(
        Effect.suspend(() => {
          if (manual.has(id) || FiberMap.hasUnsafe(runs, id))
            return Effect.fail(new InvalidError({ reason: "The automation is already running" }))
          manual.add(id)
          return Effect.void
        }),
        () => effect,
        // A scheduled slot skipped meanwhile is still due.
        () => Effect.sync(() => manual.delete(id)).pipe(Effect.andThen(doorbell.open)),
      )

    return Service.of({
      create: Effect.fn("Automation.create")(function* (input, invocation?: Invocation) {
        const prepared = yield* prepare(input, invocation)
        const record = AutomationLifecycle.create(
          {
            ...prepared.definition,
            id: ID.create(),
            projectID: prepared.projectID,
            directory: prepared.directory,
            state: input.state ?? null,
          },
          prepared.now,
        )
        yield* db.insert(AutomationTable).values(AutomationLifecycle.encode(record)).run().pipe(Effect.orDie)
        yield* doorbell.open
        return info(record)
      }),
      update: Effect.fn("Automation.update")(function* (input, invocation?: Invocation) {
        const record = yield* findVisible(input.id)
        const owner = record.sessionID === undefined ? undefined : yield* existing(record.sessionID)
        const trigger = input.trigger ?? record.schedule.trigger
        const action = input.action ?? record.action
        // What create approves in the creating session is approved there again, so only that session can change it.
        if (
          owner &&
          invocation &&
          invocation.sessionID !== owner.id &&
          (trigger.type === "event" || action.type !== "prompt" || action.to?.subagent !== undefined)
        )
          return yield* new InvalidError({
            reason: `Update this automation from its owning session (${owner.id}) to approve the action or trigger`,
          })
        const prepared = yield* prepare(
          {
            sessionID: owner?.id,
            name: input.name ?? record.name,
            trigger,
            action,
            expires: input.expires,
            timeout: input.timeout,
          },
          invocation,
          record,
        )
        const change = { ...prepared.definition, expires: input.expires, state: input.state }
        // prepare may have waited on a permission ask while a run settled, so the edit applies to the automation as
        // it is now.
        yield* transition(record.id, (current) =>
          AutomationLifecycle.expiresFirst(current, change, prepared.now)
            ? Effect.fail(new InvalidError({ reason: "The automation expires before it first runs" }))
            : Effect.succeed(AutomationLifecycle.edit(current, change, prepared.now)),
        )
        // The new row is written before the old watch closes, so the loop reopens it on the new trigger. An open watch
        // on the same trigger only moves its expiry.
        if (!isDeepStrictEqual(record.schedule.trigger, change.plan.trigger)) yield* FiberMap.remove(watches, record.id)
        const deadline = deadlines.get(record.id)
        if (deadline && input.expires !== undefined) yield* SubscriptionRef.set(deadline, change.expiresAt ?? null)
        yield* doorbell.open
        return info(yield* find(record.id))
      }),
      list: Effect.fn("Automation.list")(function* (input) {
        if (input?.sessionID !== undefined) {
          const session = yield* sessions.get(input.sessionID)
          if (!(yield* visible(session.location.directory, session.location.workspaceID)))
            return yield* new DisabledError()
        }
        const directory = input?.directory
        if (directory !== undefined && !path.isAbsolute(directory))
          return yield* new InvalidError({ reason: `Directory must be an absolute path: ${directory}` })
        if (directory !== undefined && !(yield* visible(directory))) return yield* new DisabledError()
        // Reading ownership must not record a Project for a folder that was only asked about.
        const owner =
          directory === undefined
            ? undefined
            : (yield* projects.resolve(AbsolutePath.make(directory), { persist: false })).id
        // Snapshot `inflight` before reading SQLite and awaiting `visible` (which may stat the host
        // filesystem): `inflight` clears only after `settle` commits, preventing a torn snapshot.
        const active = new Set(inflight.keys())
        const rows = yield* db
          .select()
          .from(AutomationTable)
          .where(
            and(
              input?.sessionID === undefined ? undefined : eq(AutomationTable.session_id, input.sessionID),
              input?.projectID === undefined ? undefined : eq(AutomationTable.project_id, input.projectID),
            ),
          )
          .orderBy(asc(AutomationTable.time_created), asc(AutomationTable.id))
          .all()
          .pipe(Effect.orDie)
        // A deleted folder may no longer resolve to its Project, so also match automations that ran there.
        const matching = rows.filter(
          (row) => directory === undefined || row.project_id === owner || row.directory === directory,
        )
        const shown = new Set(
          yield* Effect.filter(new Set(matching.map((row) => row.directory)), (item) => visible(item)),
        )
        return (yield* readable(matching.filter((row) => shown.has(row.directory)))).map((record) =>
          info(record, active.has(record.id)),
        )
      }),
      get: Effect.fn("Automation.get")(function* (id, options) {
        const isRunning = inflight.has(id)
        return info(yield* findVisible(id, options?.projectID), isRunning)
      }),
      pause: Effect.fn("Automation.pause")(function* (id) {
        const record = yield* findVisible(id)
        if (record.schedule.lifecycle._tag !== "Active") return info(record)
        const now = yield* Clock.currentTimeMillis
        yield* apply(id, (current) => AutomationLifecycle.pause(current, now))
        if (record.schedule._tag === "Watch") yield* FiberMap.remove(watches, id)
        return info(yield* find(id))
      }),
      resume: Effect.fn("Automation.resume")(function* (id) {
        const record = yield* findVisible(id)
        if (record.schedule.lifecycle._tag !== "Paused") return info(record)
        const now = yield* Clock.currentTimeMillis
        yield* apply(id, (current) => AutomationLifecycle.resume(current, now))
        yield* doorbell.open
        return info(yield* find(id))
      }),
      runNow: Effect.fn("Automation.runNow")(function* (id) {
        const record = yield* findVisible(id)
        if (record.schedule.lifecycle._tag !== "Active")
          return yield* new InvalidError({ reason: "Resume the automation before running it" })
        const run = AutomationLifecycle.claim(record, AutomationLifecycle.ManualRun.make({}))
        // An event watch's action expects the event that triggered it.
        if (!run) return yield* new InvalidError({ reason: "An event automation runs only when its event arrives" })
        const now = yield* Clock.currentTimeMillis
        yield* runAction(record, run, now).pipe(
          Effect.catchCause((cause) => {
            if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt
            const error = Cause.squash(cause)
            if (error instanceof FileSystem.DirectoryNotFoundError)
              return pauseWith(id, run.runCount, now, `Directory no longer exists: ${error.directory}`)
            return apply(id, (current) =>
              current.schedule.lifecycle._tag === "Active"
                ? AutomationLifecycle.note(
                    current,
                    run.runCount,
                    {
                      lastOutcome: "failed",
                      lastOutput: AutomationCode.boundedOutput(error instanceof Error ? error.message : String(error)),
                    },
                    now,
                  )
                : undefined,
            )
          }),
        )
        return info(yield* find(id))
      }, exclusive),
      remove: Effect.fn("Automation.remove")(function* (id) {
        yield* findVisibleRow(id)
        yield* db.delete(AutomationTable).where(eq(AutomationTable.id, id)).run().pipe(Effect.orDie)
        yield* FiberMap.remove(watches, id)
        // Frees the slot of a run that never ends.
        yield* FiberMap.remove(runs, id)
      }),
      enabled: (directory) => settings(directory).pipe(Effect.map((value) => value.enabled)),
      tick,
      run,
    })
  }),
)
export const node: LayerNode.Provider<Service, never, typeof Node.tags.values.global> = makeGlobalNode({
  service: Service,
  layer,
  deps: [
    Database.node,
    EnvironmentHost.node,
    FSUtil.node,
    Session.node,
    SessionExecution.node,
    Project.node,
    LocationServiceMap.node,
    Instance.node,
  ],
})
