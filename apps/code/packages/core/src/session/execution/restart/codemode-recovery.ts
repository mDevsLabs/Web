import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { Cause, Effect, Exit, Option, Schema } from "effect"
import type { ID as ShellID } from "@mdevs/mai-schema/shell"
import { ShellPersistent } from "@mdevs/mai-schema/shell-persistent"
import { Agent } from "../../../agent.js"
import type { Bus } from "../../../bus.js"
import { CodeModeAgents } from "../../../codemode/agents.js"
import { CodeModeJob } from "../../../codemode/job.js"
import type { CodeModeSnapshots } from "../../../codemode/snapshots.js"
import type { Database } from "../../../database/database.js"
import { Flag } from "../../../flag.js"
import type { Instance } from "../../../instance/service.js"
import type { Job } from "../../../job.js"
import { Plugin } from "../../../plugin.js"
import type { Shell } from "../../../shell.js"
import { Tool } from "../../../tool.js"
import { ShellTool } from "../../../tool/plugin/shell.js"
import { ToolOutput } from "../../../tool-output.js"
import { SessionContext } from "../../context.js"
import { SessionEvent } from "../../event.js"
import { SessionHistory } from "../../history.js"
import { SessionMessage } from "../../message.js"
import type { SessionSchema } from "../../schema.js"
import { SessionPartTable } from "../../sql.js"
import type { SessionStore } from "../../store.js"
import {
  type CodeModeCall,
  type Notices,
  type ResumableCodeModeScript,
  type ResumedCodeMode,
  codeModeCall,
  codeModeCalls,
} from "./types.js"

export function createCodeModeRecovery({
  bus,
  db,
  fullCodemode,
  instances,
  jobs,
  recoverToolJob,
  shellOf,
  snapshots,
  stopAndReleaseShell,
  stopDeadWorkerShell,
  store,
}: {
  bus: Bus.Interface
  db: Database.Interface["db"]
  fullCodemode: (sessionID: SessionSchema.ID) => Effect.Effect<boolean>
  instances: Instance.Interface
  jobs: Job.Interface
  recoverToolJob: (
    background: Job.Background,
    recovery: Exclude<Job.Recovery, { kind: "subagent" }>,
    notices: Notices,
    notice?: { readonly resume: boolean },
    failure?: string,
  ) => Effect.Effect<boolean>
  shellOf: (sessionID: SessionSchema.ID) => Effect.Effect<Shell.Interface | undefined>
  snapshots: CodeModeSnapshots.Interface
  stopAndReleaseShell: (shell: Shell.Interface, id: ShellID) => Effect.Effect<void>
  stopDeadWorkerShell: (sessionID: SessionSchema.ID, shell: Shell.Interface, id: ShellID) => Effect.Effect<void>
  store: SessionStore.Interface
}) {
  // `load` reads from the latest completed compaction, so a call can fall out of view while its job keeps running.
  // Find the saved part by the run ID that keys its snapshot instead.
  const codeModeCallForRun = Effect.fnUntraced(function* (sessionID: SessionSchema.ID, runID: string) {
    const row = yield* db
      .select()
      .from(SessionPartTable)
      .where(
        and(
          eq(SessionPartTable.session_id, sessionID),
          eq(SessionPartTable.type, "tool"),
          sql`(json_extract(${SessionPartTable.data}, '$.state.data.runID') = ${runID} or json_extract(${SessionPartTable.data}, '$.state.metadata.jobID') = ${runID})`,
        ),
      )
      .orderBy(asc(SessionPartTable.ordinal))
      .get()
      .pipe(Effect.orDie)
    if (!row) return undefined
    const part = Option.getOrUndefined(Schema.decodeUnknownOption(SessionMessage.AssistantContent)(row.data))
    return part === undefined ? undefined : codeModeCall(row.message_id, part)
  })

  // Builds the session's execute tool the way a turn does and asks it to wait on the call's saved run. Flag off and
  // an unavailable Location are distinct: the first is today's restart, the second is a run whose session cannot
  // be reached at all and whose interruption must still be reported.
  const resumeCodeModeCall = (
    session: SessionSchema.Info,
    call: CodeModeCall,
  ): Effect.Effect<ResumedCodeMode | { readonly _tag: "FlagOff" } | { readonly _tag: "Unavailable" }> =>
    Effect.gen(function* () {
      if (!(yield* Flag.enabled("full_codemode"))) return { _tag: "FlagOff" } as const
      const plugins = yield* Plugin.Service
      yield* plugins.awaitActivation
      const context = yield* SessionContext.Service
      const selection = yield* context.select(session.id)
      const resume = selection.tools.resume
      if (resume === undefined) return { _tag: "Unavailable" } as const
      const output = yield* Effect.serviceOption(ToolOutput.Service)
      if (Option.isNone(output)) return { _tag: "Unavailable" } as const
      const waiting = yield* resume({
        sessionID: session.id,
        agent: selection.agent.id,
        messageID: call.messageID,
        callID: Tool.CallID.make(call.callID),
        runID: call.runID,
        input: call.input,
      })
      if (Option.isNone(waiting)) return { _tag: "Unavailable" } as const
      return {
        _tag: "Resumed",
        // The job outlives this call's instance selection, so it holds the Location's lease itself.
        execute: instances
          .provide(session)(waiting.value)
          .pipe(Effect.mapError((error) => new Tool.Error({ message: error.message }))),
        output: output.value,
      } as const
    }).pipe(
      instances.provide(session),
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.failCause(cause as Cause.Cause<never>)
          : Effect.logDebug("Code Mode run cannot resume from its session", {
              sessionID: session.id,
              runID: call.runID,
              cause,
            }).pipe(Effect.as({ _tag: "Unavailable" as const })),
      ),
    )

  // Discards a saved run the sweep refuses to resume, through the execute tool's cancel phase, which stops the work
  // its calls had running before removing its snapshot. The registry, not a request's filtered inventory, finds
  // the saved tools, so a discarded run still stops its shell with full_codemode off or execute hidden.
  const discardCodeModeRun = Effect.fnUntraced(function* (
    session: SessionSchema.Info | undefined,
    sessionID: SessionSchema.ID,
    runID: string,
    call?: CodeModeCall,
  ) {
    // The cancel runs under the call's own ID when its part is known; otherwise under a fresh ID, since the saved
    // run records its own call inside the snapshot.
    const messageID = call?.messageID ?? SessionMessage.ID.create()
    const callID = Tool.CallID.make(call?.callID ?? runID)
    if (session) {
      const discarded = yield* Effect.gen(function* () {
        // Cold-boot Locations activate plugins asynchronously; wait so a plugin's durable tool is registered.
        const plugins = yield* Plugin.Service
        yield* plugins.awaitActivation
        const tools = yield* Tool.Service
        yield* tools.discard({
          sessionID,
          agent: session.agent ?? Agent.defaultID,
          messageID,
          callID,
          runID,
        })
      }).pipe(instances.provide(session), Effect.exit)
      if (Exit.isSuccess(discarded)) return
      if (Cause.hasInterruptsOnly(discarded.cause))
        return yield* Effect.failCause(discarded.cause as Cause.Cause<never>)
      yield* Effect.logDebug("Failed to discard a Code Mode run through its tools", {
        sessionID,
        runID,
        cause: discarded.cause,
      })
    }
    // The session or its Location services are gone: the snapshot store is global, so remove the run's file itself
    // once its header proves it belongs to this run and session.
    const saved = yield* snapshots.read(runID)
    if (Option.isNone(saved)) return
    if (saved.value.header.runID !== runID || saved.value.header.sessionID !== sessionID) return
    yield* snapshots.remove(runID)
  })

  const backgrounded = (sessionID: SessionSchema.ID, call: CodeModeCall, jobID: string) =>
    call.running
      ? bus.publish(SessionEvent.Tool.Success, {
          sessionID,
          assistantMessageID: call.messageID,
          id: call.callID,
          content: [{ type: "text", text: CodeModeJob.backgrounded(jobID) }],
          metadata: { jobID },
          executed: call.executed,
        })
      : Effect.void

  // Settles a running execute part whose run no boot will wait on again, so it cannot report a second time.
  const failCodeModeCall = (sessionID: SessionSchema.ID, call: CodeModeCall) =>
    bus.publish(SessionEvent.Tool.Failed, {
      sessionID,
      assistantMessageID: call.messageID,
      id: call.callID,
      error: { type: "aborted", message: "Interrupted by server restart." },
      executed: call.executed,
    })

  // A resumed job's session was marked closed while no worker was open here. The in-process handle set is empty at
  // boot, so ask the persisted marker instead.
  const closedWorker = (sessionID: SessionSchema.ID) =>
    Effect.map(
      store.get(sessionID),
      (session) => session === undefined || CodeModeAgents.isClosedWorker(session.id, session.metadata),
    )

  // A resumed script, with the call it runs so the shell sweep knows which started commands it still waits on.
  const makeResumable = (input: {
    readonly session: SessionSchema.Info
    readonly sessionID: SessionSchema.ID
    readonly background: Job.Background
    readonly call: CodeModeCall
    readonly resumed: ResumedCodeMode
  }): ResumableCodeModeScript => ({
    sessionID: input.sessionID,
    callID: input.call.callID,
    background: input.background,
    execute: input.resumed.execute,
    output: input.resumed.output,
    worker: CodeModeAgents.isWorkerSession(input.session),
    closed: closedWorker(input.sessionID),
    started: backgrounded(input.sessionID, input.call, input.background.id),
  })

  // A job this boot refuses: discard its run, replay its settled report, and settle its running part once so a
  // later boot cannot report it again. The call is recorded as settled, so the shell sweep stops the commands it
  // started instead of sparing them for a job that will never wait on them.
  const failJob = Effect.fnUntraced(function* (
    background: Job.Background,
    recovery: Extract<Job.Recovery, { kind: "codemode" }>,
    session: SessionSchema.Info | undefined,
    call: CodeModeCall | undefined,
    settled: Set<string>,
    notices: Notices,
  ) {
    yield* discardCodeModeRun(session, recovery.sessionID, background.id, call)
    // A running job this boot cannot resume has no execution left to report it, so its interruption notice wakes
    // an idle non-worker like the job's own delivery would. A worker is never revived, and with the flag off the
    // notice stays admit-only for every background tool.
    const resume =
      background.status === "running" &&
      session !== undefined &&
      !CodeModeAgents.isWorkerSession(session) &&
      (yield* fullCodemode(session.id))
    const delivered = yield* recoverToolJob(background, recovery, notices, { resume })
    if (call === undefined) return
    settled.add(call.callID)
    if (delivered && call.running) yield* failCodeModeCall(recovery.sessionID, call)
  })

  const recoverCodeModeJob = Effect.fnUntraced(function* (
    background: Job.Background,
    recovery: Extract<Job.Recovery, { kind: "codemode" }>,
    settled: Set<string>,
    notices: Notices,
  ): Effect.fn.Return<ResumableCodeModeScript | undefined> {
    const session = yield* store.get(recovery.sessionID)
    if (!session) {
      yield* failJob(background, recovery, undefined, undefined, settled, notices)
      return
    }
    // Only a caller cancellation persists a cancelled row; a handoff leaves the row running (or writes none) so
    // its snapshot can be resumed. Any row that isn't running, or a call that can't be found or resumed, is
    // reported interrupted and its snapshot discarded through the execute cancel.
    // The indexed lookup finds a compacted part too, without loading the whole session for every job.
    const found =
      (yield* codeModeCallForRun(recovery.sessionID, background.id)) ??
      (yield* SessionHistory.load(db, recovery.sessionID, "latest").pipe(
        Effect.orElseSucceed(() => [] as ReadonlyArray<SessionMessage.Info>),
        Effect.map((messages) =>
          codeModeCalls(messages)
            .filter((item) => item.runID === background.id)
            .at(-1),
        ),
      ))
    // Settle the part with the notice, so a second crash before the turn resumes cannot report it again.
    if (background.status !== "running" || found === undefined) {
      yield* failJob(background, recovery, session, found, settled, notices)
      return
    }
    const resumed = yield* resumeCodeModeCall(session, found)
    if (resumed._tag !== "Resumed") {
      yield* failJob(background, recovery, session, found, settled, notices)
      return
    }
    return makeResumable({ session, sessionID: recovery.sessionID, background, call: found, resumed })
  })

  // Reports a script this boot will not resume and settles its running call as interrupted. The notice ID is the
  // run's own, so a later boot that still sees the part cannot admit a second one. A worker's owner waits on its
  // result, so its notice stays admit-only instead of waking a worker nobody asked for.
  const settleInterruptedCodeModeCall = Effect.fnUntraced(function* (input: {
    readonly sessionID: SessionSchema.ID
    readonly call: CodeModeCall
    readonly notices: Notices
    readonly resume: boolean
  }): Effect.fn.Return<boolean> {
    const delivered = yield* input.notices
      .synthetic({
        id: CodeModeJob.noticeID(input.call.runID),
        sessionID: input.sessionID,
        ...CodeModeJob.notice({ id: input.call.runID, status: "running" }),
        resume: input.resume,
      })
      .pipe(
        Effect.as(true),
        // A deleted session has nobody left to tell.
        Effect.catchTag("Session.NotFoundError", () => Effect.succeed(true)),
        // Another item owns the ID. This boot cannot tell the session, so the part is settled to stop it
        // repeating on the next one.
        Effect.catchTag("Session.SyntheticConflictError", () => Effect.succeed(true)),
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.failCause(cause)
            : Effect.logWarning("failed to deliver a Code Mode interruption notice", {
                sessionID: input.sessionID,
                runID: input.call.runID,
                cause,
              }).pipe(Effect.as(false)),
        ),
      )
    // A failed notice leaves the running part for the next boot to retry.
    if (!delivered) return false
    yield* failCodeModeCall(input.sessionID, input.call)
    return true
  })

  // A handoff's suspend can end the foreground job before its row is written, leaving only the call's saved data.
  // Resume that call as a new job with the run's ID, or report it interrupted when no snapshot survives.
  const recoverCodeModeCalls = Effect.fnUntraced(function* (
    sessionID: SessionSchema.ID,
    notices: Notices,
    pending: ReadonlySet<string>,
  ): Effect.fn.Return<ReadonlyArray<ResumableCodeModeScript>, never> {
    const session = yield* store.get(sessionID)
    if (!session) return []
    const messages = yield* SessionHistory.incompleteAssistants(db, sessionID).pipe(
      Effect.orElseSucceed(() => [] as ReadonlyArray<SessionMessage.Info>),
    )
    // A turn can run several execute calls at once; each running call is a script to resume or report.
    const calls = [
      ...new Map(
        codeModeCalls(messages)
          .filter((item) => item.running && !pending.has(item.runID))
          .map((item) => [item.runID, item]),
      ).values(),
    ]
    if (calls.length === 0) return []
    const resumable: ResumableCodeModeScript[] = []
    yield* Effect.forEach(
      calls,
      (call) =>
        Effect.gen(function* () {
          if ((yield* jobs.get(call.runID))?.status === "running") return
          const resumed = yield* resumeCodeModeCall(session, call)
          // The flag off is a restart that doesn't resume Code Mode; discard the saved run so a later wait can't
          // pick it up. No notice: without the flag, restart behaviour is today's.
          if (resumed._tag === "FlagOff") return yield* discardCodeModeRun(session, sessionID, call.runID, call)
          if (resumed._tag === "Unavailable") {
            // Every snapshot this boot can't resume is discarded through the execute cancel.
            yield* discardCodeModeRun(session, sessionID, call.runID, call)
            yield* settleInterruptedCodeModeCall({
              sessionID,
              call,
              notices,
              resume: !CodeModeAgents.isWorkerSession(session),
            })
            return
          }
          resumable.push(
            makeResumable({
              session,
              sessionID,
              background: {
                id: call.runID,
                notificationID: SessionMessage.ID.create(),
                recovery: { kind: "codemode", sessionID, jobID: call.runID },
                status: "running",
              },
              call,
              resumed,
            }),
          )
        }),
      { discard: true },
    )
    return resumable
  })

  // Running commands a Code Mode script started record the execute call as `metadata.callID`. When that call will
  // not resume — its session is a dead worker, this boot refused its job, or its part is no longer running — nobody
  // waits on the command: stop it and release the retained shell. A running part whose job may still resume keeps
  // it, and a plain shell call records its own ID rather than an execute call's, so it is left to shell recovery.
  const settleCodeModeShells = Effect.fnUntraced(function* (input: {
    readonly sessionID: SessionSchema.ID
    /** The session is a dead worker: none of its calls can resume. */
    readonly dead?: boolean
    /**
     * Execute call IDs whose script job may still resume and wait on the commands it started. Only that call's
     * shells are spared; a shell another call started is settled as before.
     */
    readonly protected?: ReadonlySet<string>
    /**
     * Execute call IDs whose job this boot could not resume. Their part may still read as running, but nothing
     * will wait on it again, so its shells are stopped instead of spared.
     */
    readonly settled?: ReadonlySet<string>
  }) {
    if (!(yield* fullCodemode(input.sessionID))) return
    const shell = yield* shellOf(input.sessionID)
    if (!shell) return
    const running = (yield* shell.list()).flatMap((info) =>
      Schema.is(Schema.String)(info.metadata.callID) && info.metadata.sessionID === input.sessionID
        ? [{ id: info.id, callID: info.metadata.callID, persistent: ShellPersistent.isMarked(info.metadata) }]
        : [],
    )
    if (running.length === 0) return
    const parts = yield* db
      .select({ callID: SessionPartTable.call_id, data: SessionPartTable.data })
      .from(SessionPartTable)
      .where(
        and(
          eq(SessionPartTable.session_id, input.sessionID),
          eq(SessionPartTable.type, "tool"),
          inArray(
            SessionPartTable.call_id,
            running.map((item) => item.callID),
          ),
        ),
      )
      .all()
      .pipe(Effect.orDie)
    const calls = new Map(
      parts.flatMap((row) =>
        row.callID !== null && row.data.type === "tool" && row.data.name === "execute"
          ? [[row.callID, row.data.state.status] as const]
          : [],
      ),
    )
    yield* Effect.forEach(
      running,
      (item) => {
        const status = calls.get(item.callID)
        // A persistent shell outlives its starting call; only a dead worker's cleanup stops it.
        if (input.dead !== true && item.persistent) return Effect.void
        // A script job that may resume still waits on the command, so its call's shells stay retained.
        if (input.dead !== true && input.protected?.has(item.callID) === true) return Effect.void
        // A plain shell call records its own ID here, and no execute part has that ID, so a direct call is
        // skipped and shell recovery reattaches or settles it. A Code Mode command whose execute part is missing
        // (dropped or compacted away) is skipped for the same reason: without that part the sweep cannot tell it
        // apart from a plain shell call.
        if (status === undefined) return Effect.void
        // A running part may still be resumed and wait on the command, unless this boot has already refused
        // its job. A dead worker never resumes.
        if (!input.dead && status === "running" && input.settled?.has(item.callID) !== true) return Effect.void
        return stopAndReleaseShell(shell, item.id)
      },
      { discard: true },
    )
  })

  // Ends the work a dead worker left: its saved execute runs and Code Mode shells. Runs after recovery, so a script
  // this boot took over has already protected the work it still owns.
  const cleanupDeadWorker = Effect.fnUntraced(function* (sessionID: SessionSchema.ID) {
    const messages = yield* SessionHistory.incompleteAssistants(db, sessionID).pipe(
      Effect.orElseSucceed(() => [] as ReadonlyArray<SessionMessage.Info>),
    )
    const calls = messages.flatMap((message) =>
      message.type === "assistant"
        ? message.content.flatMap((part) =>
            part.type === "tool" && part.name === ShellTool.name && part.state.status === "running"
              ? [{ assistantMessageID: message.id, part }]
              : [],
          )
        : [],
    )
    const session = yield* store.get(sessionID)
    // A call whose script this boot cannot resume is discarded through the execute cancel, which stops the work
    // its calls had running, and its part fails without a notice: the session stays asleep.
    for (const call of codeModeCalls(messages).filter((call) => call.running)) {
      yield* discardCodeModeRun(session, sessionID, call.runID, call)
      yield* failCodeModeCall(sessionID, call)
    }
    const shell = calls.length > 0 ? yield* shellOf(sessionID) : undefined
    if (shell) {
      yield* Effect.forEach(
        calls,
        (call) =>
          shell
            .byToolCall({ sessionID, assistantMessageID: call.assistantMessageID, callID: call.part.id })
            .pipe(Effect.flatMap((info) => (info ? stopDeadWorkerShell(sessionID, shell, info.id) : Effect.void))),
        { discard: true },
      )
    }
    yield* settleCodeModeShells({ sessionID, dead: true })
  })

  return {
    cleanupDeadWorker,
    codeModeCallForRun,
    discardCodeModeRun,
    failCodeModeCall,
    recoverCodeModeCalls,
    recoverCodeModeJob,
    settleCodeModeShells,
  }
}
