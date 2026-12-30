import { Cause, type Context, Effect, Option, Schema, type Scope } from "effect"
import { isReadonlyArrayNonEmpty } from "effect/Array"
import { ID } from "@mdevs/mai-schema/shell"
import { Agent } from "../../../agent.js"
import { BlobStore } from "../../../blob-store.js"
import type { Bus } from "../../../bus.js"
import type { Database } from "../../../database/database.js"
import { Environment } from "../../../environment/index.js"
import { Environments } from "../../../environments.js"
import { FileAccess } from "../../../file-access.js"
import { Flag } from "../../../flag.js"
import type { Instance } from "../../../instance/service.js"
import type { Job } from "../../../job.js"
import { Permission } from "../../../permission.js"
import { Shell } from "../../../shell.js"
import { ShellTool } from "../../../tool/plugin/shell.js"
import { VideoGenerateTool } from "../../../tool/plugin/video-generate.js"
import { VideoGeneration } from "../../../video-generation.js"
import { SessionEvent } from "../../event.js"
import type { SessionExecution } from "../../execution.js"
import { SessionHistory } from "../../history.js"
import type { SessionMessage } from "../../message.js"
import type { SessionSchema } from "../../schema.js"
import type { SessionStore } from "../../store.js"
import { SubagentCompletion } from "../../subagent-completion.js"
import { type Notices, RESUME_EXHAUSTED, restartMessage } from "./types.js"

/** Running shell tool calls in `messages`, paired with the assistant message that holds each. */
const runningShellCalls = (messages: ReadonlyArray<SessionMessage.Info>) =>
  messages.flatMap((message) =>
    message.type === "assistant"
      ? message.content.flatMap((part) =>
          part.type === "tool" && part.name === ShellTool.name && part.state.status === "running"
            ? [{ assistantMessageID: message.id, part }]
            : [],
        )
      : [],
  )

export function createToolRecovery({
  bus,
  db,
  execution,
  fullCodemode,
  instances,
  jobs,
  prepareResume,
  scope,
  store,
}: {
  bus: Bus.Interface
  db: Database.Interface["db"]
  execution: SessionExecution.Interface
  fullCodemode: (sessionID: SessionSchema.ID) => Effect.Effect<boolean>
  instances: Instance.Interface
  jobs: Job.Interface
  prepareResume: (sessionID: SessionSchema.ID) => Effect.Effect<boolean>
  scope: Scope.Scope
  store: SessionStore.Interface
}) {
  const recoverToolJob = Effect.fnUntraced(function* (
    background: Job.Background,
    recovery: Exclude<Job.Recovery, { kind: "subagent" }>,
    notices: Notices,
    /** A Code Mode interruption notice wakes its idle owner, which has no execution left to report it. */
    notice?: { readonly resume: boolean },
    /** Why a still-running video job could not be recovered, reported instead of guessing a cause. */
    failure?: string,
  ) {
    const delivered = yield* notices
      .synthetic({
        id: background.notificationID,
        sessionID: recovery.sessionID,
        ...restartMessage(background, recovery, failure),
        // Restart notices must not revive idle owners of long-lived background tools.
        // Interrupted executions resume separately after their notices are admitted.
        resume: notice?.resume ?? false,
      })
      .pipe(
        Effect.as(true),
        // The owner may be deleted after the pending row was read; the notice is owed
        // to nobody, so acknowledge the row instead of failing the whole sweep.
        Effect.catchTag("Session.NotFoundError", () => Effect.succeed(true)),
        // Retain the owner's row: the conflict proves another item already owns the ID,
        // so deleting it would lose the notice without admitting anything.
        Effect.catchTag("Session.SyntheticConflictError", (error) =>
          Effect.logWarning("Failed to admit recovered tool notification due to ID conflict", {
            notificationID: background.notificationID,
            sessionID: recovery.sessionID,
            error,
          }).pipe(Effect.as(false)),
        ),
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.failCause(cause)
            : Effect.logWarning("Unexpected failure delivering recovered tool notification", {
                notificationID: background.notificationID,
                sessionID: recovery.sessionID,
                cause,
              }).pipe(Effect.as(false)),
        ),
      )
    if (!delivered) return delivered
    yield* jobs.completeBackground(background.notificationID)
    return delivered
  })

  // The video service keeps polling a running video itself, here or in another server, so the tool's wait, copy and
  // notice just continue. Without the session's Location it is reported as lost.
  const recoverVideoJob = Effect.fnUntraced(function* (
    background: Job.Background,
    recovery: Extract<Job.Recovery, { kind: "video" }>,
    notices: Notices,
  ) {
    if (background.status !== "running") return yield* recoverToolJob(background, recovery, notices)
    const session = yield* store.get(recovery.sessionID)
    if (!session) return yield* recoverToolJob(background, recovery, notices, undefined, "its session no longer exists")
    const optional = <I, S>(service: Context.Service<I, S>) =>
      Effect.map(Effect.serviceOption(service), Option.getOrUndefined)
    const recovered = yield* Effect.all([
      optional(VideoGeneration.Service),
      optional(BlobStore.Service),
      optional(Environment.Service),
      optional(Environments.Service),
      optional(FileAccess.Service),
      optional(Permission.Service),
    ]).pipe(
      instances.provide(session),
      Effect.map((services) => ({ _tag: "Available" as const, services })),
      Effect.catchTag("FileSystem.DirectoryNotFoundError", () =>
        Effect.succeed({ _tag: "DirectoryNotFound" as const }),
      ),
    )
    if (recovered._tag === "DirectoryNotFound")
      return yield* recoverToolJob(background, recovery, notices, undefined, "its project folder no longer exists")
    const [videos, blobs, environment, environments, access, permission] = recovered.services
    if (!videos || !blobs || !environment)
      return yield* recoverToolJob(background, recovery, notices, undefined, "an unexpected recovery error")
    const trackBase = {
      jobs,
      sessions: notices,
      videos,
      blobs,
      scope,
      notificationID: background.notificationID,
      sessionID: recovery.sessionID,
      videoID: recovery.videoID,
      path: recovery.path,
    }
    if (!recovery.target) return yield* VideoGenerateTool.track({ ...trackBase, files: environment.files })
    if (!environments || !access || !permission)
      return yield* recoverToolJob(background, recovery, notices, undefined, "an unexpected recovery error")
    const target = recovery.target
    const environmentOf = (id: Environment.ID) =>
      id === environment.id ? Effect.succeed(environment) : environments.get(id)
    const targetEnvironment = yield* environmentOf(target.base.environment.id)
    const cwd = target.cwd
      ? { absolute: target.cwd.absolute, environment: yield* environmentOf(target.cwd.environment.id) }
      : undefined
    const resume = VideoGenerateTool.track({
      ...trackBase,
      files: targetEnvironment.files,
      authorization: {
        access,
        permission,
        context: {
          sessionID: recovery.sessionID,
          agent: target.agent ?? session.agent ?? Agent.defaultID,
          messageID: target.messageID,
          id: target.callID,
        },
        base: target.base,
        authorizedExternal: new Set(target.authorizedExternal),
      },
    })
    yield* cwd ? Effect.provideService(resume, Environment.CurrentWorkingDirectory, cwd) : resume
  })

  // The Shell of a session's Location, booted so it takes back the commands the daemon still runs for it.
  const shellOf = Effect.fnUntraced(function* (sessionID: SessionSchema.ID) {
    const session = yield* store.get(sessionID)
    if (!session) return undefined
    return yield* Effect.serviceOption(Shell.Service).pipe(
      instances.provide(session),
      Effect.map(Option.getOrUndefined),
      // The session's directory is gone: its commands are reported like any lost background work.
      Effect.catchTag("FileSystem.DirectoryNotFoundError", () => Effect.succeed(undefined)),
    )
  })

  // A command whose call cannot resume is stopped and released, so the daemon may forget its retained shell.
  const stopAndReleaseShell = (shell: Shell.Interface, id: ID) =>
    shell.stop(id, "killed").pipe(Effect.ignore, Effect.andThen(shell.release(id).pipe(Effect.ignore)))

  // A command a dead worker left is always stopped. Only full_codemode retains shells, so releasing one is Code
  // Mode's cleanup; a flag-off boot stops the command exactly as it did before retention existed.
  const stopDeadWorkerShell = (sessionID: SessionSchema.ID, shell: Shell.Interface, id: ID) =>
    Effect.gen(function* () {
      yield* shell.stop(id, "killed").pipe(Effect.ignore)
      if (yield* fullCodemode(sessionID)) yield* shell.release(id).pipe(Effect.ignore)
    })

  // A shell job the previous server left running is watched again if its command is still known (running or
  // finished during the restart); otherwise it is reported as lost.
  const recoverShellJob = Effect.fnUntraced(function* (
    background: Job.Background,
    recovery: Extract<Job.Recovery, { kind: "shell" }>,
    notices: Notices,
    reattached: Set<string>,
  ) {
    const shell = background.status === "running" ? yield* shellOf(recovery.sessionID) : undefined
    const info =
      shell && Schema.is(ID)(recovery.shellID) ? yield* shell.get(recovery.shellID).pipe(Effect.option) : Option.none()
    if (!shell || Option.isNone(info)) return yield* recoverToolJob(background, recovery, notices)
    reattached.add(info.value.id)
    yield* ShellTool.reattach({
      shell,
      jobs,
      sessions: notices,
      sessionID: recovery.sessionID,
      info: info.value,
      notificationID: background.notificationID,
    })
  })

  // A server that stopped (shut down or killed) during a foreground shell call leaves the call unsettled, its
  // command still running in the daemon. Settle the call as moved to the background and watch the command.
  const settleBackgroundedCalls = Effect.fnUntraced(function* (
    sessionID: SessionSchema.ID,
    notices: Notices,
    reattached: ReadonlySet<string>,
  ) {
    const calls = runningShellCalls(yield* SessionHistory.incompleteAssistants(db, sessionID))
    if (calls.length === 0) return
    const shell = yield* shellOf(sessionID)
    if (!shell) return
    yield* Effect.forEach(
      calls,
      Effect.fnUntraced(function* (call) {
        const info = yield* shell.byToolCall({
          sessionID,
          assistantMessageID: call.assistantMessageID,
          callID: call.part.id,
        })
        if (!info) return
        const result = ShellTool.backgroundToolResult(info)
        if (!isReadonlyArrayNonEmpty(result.content)) return
        yield* bus.publish(SessionEvent.Tool.Success, {
          sessionID,
          assistantMessageID: call.assistantMessageID,
          id: call.part.id,
          content: result.content,
          metadata: result.metadata,
          executed: call.part.executed === true,
        })
        // Backgrounded but stopped before the call was settled: its job row was already reattached (and, for a
        // command that already finished, may even be done).
        if (reattached.has(info.id)) return
        yield* ShellTool.reattach({
          shell,
          jobs,
          sessions: notices,
          sessionID,
          info,
        })
      }),
      { discard: true },
    )
  })

  const deliverSubagentSafe = Effect.fnUntraced(function* (
    notices: Notices,
    notificationID: Job.Background["notificationID"],
    recovery: Extract<Job.Recovery, { kind: "subagent" }>,
    result: Pick<Job.Background, "status" | "output" | "error">,
  ) {
    yield* SubagentCompletion.deliver(notices, jobs, {
      ...result,
      recovery,
      notificationID,
    }).pipe(
      // A deleted parent owes nothing to the report; clear its row.
      Effect.catchTag("Session.NotFoundError", () => jobs.completeBackground(notificationID)),
      // Retain the outbox row for the next boot: the notification ID is
      // already owned by another item, so deleting it would lose the report.
      Effect.catchTag("Session.SyntheticConflictError", (error) =>
        Effect.logWarning("Failed to admit recovered subagent notification due to ID conflict", {
          notificationID,
          parentSessionID: recovery.parentSessionID,
          childSessionID: recovery.childSessionID,
          error,
        }),
      ),
      // One bad row must never abort the sweep for other Sessions. A deleted parent
      // is acknowledged; any other failure keeps the row for the next boot.
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.failCause(cause)
          : store.get(recovery.parentSessionID).pipe(
              Effect.flatMap((parent) =>
                parent === undefined
                  ? jobs.completeBackground(notificationID)
                  : Effect.logWarning("Unexpected failure delivering recovered subagent notification", {
                      notificationID,
                      parentSessionID: recovery.parentSessionID,
                      childSessionID: recovery.childSessionID,
                      cause,
                    }),
              ),
            ),
      ),
    )
  })

  const recoverSubagent = Effect.fnUntraced(function* (
    background: Job.Background,
    recovery: Extract<Job.Recovery, { kind: "subagent" }>,
    notices: Notices,
    suspendedClaims: ReadonlySet<SessionSchema.ID>,
    unaccounted: Set<SessionSchema.ID>,
  ): Effect.fn.Return<"resume" | "held" | "none"> {
    const child = yield* store.get(recovery.childSessionID)
    if (!child || child.parentID !== recovery.parentSessionID || !(yield* store.get(recovery.parentSessionID))) {
      yield* jobs.completeBackground(background.notificationID)
      return "none" as const
    }

    if (background.status !== "running") {
      // Replay the settled report using the work captured with it.
      yield* deliverSubagentSafe(notices, background.notificationID, recovery, background)
      return "none" as const
    }

    if (yield* execution.isActive(recovery.childSessionID)) return "none" as const
    // An unclaimed running subagent row is a held child whose turn already settled and released
    // its execution claim. Keep it out of suspended/resume and rehydrate it as held below.
    if (!suspendedClaims.has(recovery.childSessionID)) return "held" as const
    // prepareResume publishes Execution.Failed directly on the bus outside the
    // coordinator, so the settle hook never reports an exhausted child.
    if (!(yield* prepareResume(recovery.childSessionID))) {
      unaccounted.delete(recovery.childSessionID)
      yield* deliverSubagentSafe(notices, background.notificationID, recovery, {
        status: "error",
        error: RESUME_EXHAUSTED.message,
      })
      return "none" as const
    }
    // Defer the start until every suspended session has counted its attempt; a fast
    // resumed child settling in Phase 1 would wake its parent past that budget.
    return "resume" as const
  })

  return {
    deliverSubagentSafe,
    recoverShellJob,
    recoverSubagent,
    recoverToolJob,
    recoverVideoJob,
    settleBackgroundedCalls,
    shellOf,
    stopAndReleaseShell,
    stopDeadWorkerShell,
  }
}

export function createFullCodemodeCheck(store: SessionStore.Interface, instances: Instance.Interface) {
  return Effect.fnUntraced(function* (sessionID: SessionSchema.ID) {
    const session = yield* store.get(sessionID)
    if (!session) return false
    return yield* Flag.enabled("full_codemode").pipe(
      instances.provide(session),
      Effect.catchTag("FileSystem.DirectoryNotFoundError", () => Effect.succeed(false)),
    )
  })
}
