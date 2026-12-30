export * as SessionRestart from "./restart.js"

import { Effect, Layer, Schema } from "effect"
import { sql } from "drizzle-orm"
import { makeGlobalNode } from "@mdevs/mai-util/effect/app-node"
import { ID } from "@mdevs/mai-schema/shell"
import { Bus } from "../../bus.js"
import { Database } from "../../database/database.js"
import { Instance } from "../../instance/service.js"
import { Job } from "../../job.js"
import { CodeModeAgents } from "../../codemode/agents.js"
import { CodeModeJob } from "../../codemode/job.js"
import { CodeModeRepl } from "../../codemode/repl.js"
import { CodeModeSnapshotFile } from "../../codemode/snapshot-file.js"
import { CodeModeSnapshots } from "../../codemode/snapshots.js"
import { Session } from "../../session.js"
import { Shell } from "../../shell.js"
import { SessionDoorbell } from "../doorbell.js"
import { SessionEvent } from "../event.js"
import { SessionExecution } from "../execution.js"
import { SessionInbox } from "../inbox.js"
import { SessionSchema } from "../schema.js"
import { SessionStore } from "../store.js"
import { SubagentJob } from "../subagent-job.js"
import { SessionStopTree } from "../stop-tree.js"
import { SessionSynthetic } from "../synthetic.js"
import { createCodeModeRecovery } from "./restart/codemode-recovery.js"
import { createFullCodemodeCheck, createToolRecovery } from "./restart/tool-recovery.js"
import {
  CONTINUE_AFTER_SERVER_RESTART,
  DEFAULT_MAX_ATTEMPTS,
  type Interface,
  type Notices,
  type Options,
  RESUME_EXHAUSTED,
  type ResumableCodeModeScript,
  type ResumableSubagent,
  Service,
  protectCodeModeCall,
} from "./restart/types.js"

export { Service, type Interface, type Options }

export const layer = (options?: Options) =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const store = yield* SessionStore.Service
      const execution = yield* SessionExecution.Service
      const bus = yield* Bus.Service
      const jobs = yield* Job.Service
      const sessions = yield* Session.Service
      const inbox = yield* SessionInbox.Service
      const instances = yield* Instance.Service
      const snapshots = yield* CodeModeSnapshots.Service
      const repl = yield* CodeModeRepl.Service
      const db = (yield* Database.Service).db
      const scope = yield* Effect.scope
      const maxAttempts = options?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS

      const { stopTree } = SessionStopTree.make(sessions, jobs)
      const fullCodemode = createFullCodemodeCheck(store, instances)

      const prepareResume = Effect.fnUntraced(function* (sessionID: SessionSchema.ID) {
        // Durable before the resume runs, so a crash inside the resumed turn is
        // counted by the next sweep and the budget cannot be dodged.
        const attempts = yield* store.countResume(sessionID)
        if (attempts === undefined) return false
        if (attempts > maxAttempts) {
          // Terminalize instead: the release hook clears the claim, resets the counter and
          // silences the doorbell atomically with the terminal event.
          yield* bus.publish(
            SessionEvent.Execution.Failed,
            { sessionID, error: RESUME_EXHAUSTED },
            {
              commit: () => store.release(sessionID).pipe(Effect.andThen(SessionDoorbell.silence(db, sessionID))),
            },
          )
          return false
        }
        yield* bus.publish(SessionEvent.Synthetic, {
          sessionID,
          text: CONTINUE_AFTER_SERVER_RESTART,
          description: "Continuing after restart",
          metadata: { notice: "restart" },
        })
        return true
      })

      // Upgrade → downgrade → re-upgrade: older binaries still mark restarts with wake_on_restart and ignore
      // session_v2.doorbell, so transfer any wakes they wrote before recovering anything.
      const transferWakeOnRestart = Effect.fnUntraced(function* () {
        yield* db
          .transaction(() =>
            Effect.gen(function* () {
              yield* db.run(sql`
                UPDATE session_v2
                SET doorbell = 1, time_updated = time_updated
                WHERE id IN (SELECT session_id FROM session_inbox WHERE wake_on_restart = 1)
              `)
              yield* db.run(sql`UPDATE session_inbox SET wake_on_restart = 0 WHERE wake_on_restart = 1`)
            }),
          )
          .pipe(Effect.orDie)
      })

      const tools = createToolRecovery({
        bus,
        db,
        execution,
        fullCodemode,
        instances,
        jobs,
        prepareResume,
        scope,
        store,
      })

      const codemode = createCodeModeRecovery({
        bus,
        db,
        fullCodemode,
        instances,
        jobs,
        recoverToolJob: tools.recoverToolJob,
        shellOf: tools.shellOf,
        snapshots,
        stopAndReleaseShell: tools.stopAndReleaseShell,
        stopDeadWorkerShell: tools.stopDeadWorkerShell,
        store,
      })

      return Service.of({
        resumeSuspendedSessions: Effect.gen(function* () {
          yield* transferWakeOnRestart()
          const active = yield* execution.active
          const allPending = yield* jobs.pendingBackground
          // Cancelled unsettled subagent children stop for good: their claim and doorbell are abandoned
          // below, so their unsettled calls must not be recovered or settled as live work first. A stale
          // cancelled row is superseded when a newer running row names the same child.
          const cancelledSubagents = new Set<SessionSchema.ID>()
          for (let index = 0; index < allPending.length; index++) {
            const background = allPending[index]!
            if (
              background.status !== "cancelled" ||
              background.recovery.kind !== "subagent" ||
              background.error !== undefined
            )
              continue
            const childID = background.recovery.childSessionID
            if (active.has(childID)) continue
            const superseded = allPending
              .slice(index + 1)
              .some(
                (other) =>
                  other.status === "running" &&
                  other.recovery.kind === "subagent" &&
                  other.recovery.childSessionID === childID,
              )
            if (!superseded) cancelledSubagents.add(childID)
          }
          // Dead Code Mode workers (closed or orphaned unclosed workers with no surviving script) and their
          // descendants: drop their orphaned jobs, stop any daemon shells they left running, release their claims,
          // and persist `closed: true` on orphaned workers.
          const orphanedWorkers = new Map<SessionSchema.ID, SessionSchema.Info>()
          const deadWorkerCache = new Map<SessionSchema.ID, boolean>()
          const isDeadWorkerTree = Effect.fnUntraced(function* (
            sessionID: SessionSchema.ID,
          ): Effect.fn.Return<boolean> {
            const path: Array<SessionSchema.ID> = []
            const seen = new Set<SessionSchema.ID>()
            let current: SessionSchema.ID | undefined = sessionID
            let dead = false
            while (current !== undefined) {
              const cached = deadWorkerCache.get(current)
              if (cached !== undefined) {
                dead = cached
                break
              }
              if (seen.has(current)) break
              seen.add(current)
              path.push(current)
              const session: SessionSchema.Info | undefined = yield* store.get(current)
              if (!session) break
              const marker = CodeModeAgents.sessionMarker(session.id, session.metadata)
              if (marker !== undefined) {
                if (marker.closed === true) {
                  dead = true
                  break
                }
                if (!active.has(session.id) && !CodeModeAgents.isOpenWorker(session.id)) {
                  orphanedWorkers.set(session.id, session)
                  dead = true
                  break
                }
              }
              current = session.parentID
            }
            for (const id of path) deadWorkerCache.set(id, dead)
            return dead
          })
          // Classify before recovering and clean up only afterwards: recovery takes over the Code Mode scripts it can,
          // and what it could not resume is what the dead-worker sweep settles.
          let pending: Job.Background[] = []
          const deadPending: Job.Background[] = []
          for (const background of allPending) {
            const recovery = background.recovery
            const owner = recovery.kind === "subagent" ? recovery.parentSessionID : recovery.sessionID
            const dead =
              (yield* isDeadWorkerTree(owner)) ||
              (recovery.kind === "subagent" && (yield* isDeadWorkerTree(recovery.childSessionID)))
            if (dead) deadPending.push(background)
            else pending.push(background)
          }
          // Suspended sessions a dead worker owns: none of their calls can resume, so Code Mode recovery skips them
          // and the sweep below cleans them.
          const deadSessions = new Map<SessionSchema.ID, SessionSchema.Info>()
          for (const sessionID of yield* store.listSuspended()) {
            if (active.has(sessionID) || !(yield* isDeadWorkerTree(sessionID))) continue
            const session = yield* store.get(sessionID)
            if (session) deadSessions.set(sessionID, session)
          }
          // Phase 1: abandon subtrees under a deleted root before recovery can touch them. Dead
          // agent() children await Code Mode recovery below, where kept agent() children are known.
          const keep = new Set([
            ...active,
            ...[...CodeModeAgents.openWorkerIDs()].map((id) => SessionSchema.ID.make(id)),
          ])
          const abandoned = new Set<SessionSchema.ID>(yield* store.abandonSubtrees({ keep }))
          if (abandoned.size > 0) {
            const remaining = new Set((yield* jobs.pendingBackground).map((background) => background.notificationID))
            const removed = pending.filter(
              (background) => background.status === "running" && !remaining.has(background.notificationID),
            )
            deadPending.push(...removed)
            pending = pending.filter((background) => remaining.has(background.notificationID))
          }
          let suspendedClaims = new Set(yield* store.listSuspended())
          // Claimed Sessions wait for recovery's accounting, including Sessions that exhaust their budget. Dead workers
          // are left out: their calls are cleaned below, never resumed. Running subagent children join after Code Mode
          // adoption and the dead-tree sweep, when their claims and job rows are final.
          const suspended = new Set(
            [...suspendedClaims].filter((sessionID) => !active.has(sessionID) && !deadSessions.has(sessionID)),
          )
          const children = new Set<SessionSchema.ID>()
          const unaccounted = new Set<SessionSchema.ID>()
          const state = { defer: true }
          const deferredPoke = (sessionID: SessionSchema.ID) => (state.defer ? Effect.void : execution.poke(sessionID))
          // Phase 2: notices ring doorbells in SQLite as they are admitted; pokes wait for Phase 4,
          // so a reattached tool finishing mid-sweep cannot start its owner before its resume was counted.
          const notices: Notices = {
            synthetic: SessionSynthetic.make(store, inbox, deferredPoke),
          }
          // Reports settled before the crash still reach an abandoned parent's inbox, without waking it.
          const quiet: Notices = { synthetic: (input) => notices.synthetic({ ...input, resume: false }) }
          yield* Effect.gen(function* () {
            const recoverable = Effect.fnUntraced(function* (background: Job.Background) {
              return (yield* jobs.get(background.id))?.status !== "running"
            })
            // Shell and tool outcomes first, then calls a killed server left unsettled, and only then recovered children,
            // whose first resume would otherwise fail their own unsettled shell calls.
            const reattached = new Set<string>()
            const pendingIDs = new Set(pending.map((item) => item.id))
            const protectedCodeModeCalls = new Map<SessionSchema.ID, Set<string>>()
            /** Execute calls whose job this boot refused, so the shell sweep stops the commands they started. */
            const settledCodeModeCalls = new Set<string>()
            const resumableScripts: ResumableCodeModeScript[] = []
            // The exact runs this boot takes over, and the session each belongs to.
            const resumedRunSessions = new Map<string, SessionSchema.ID>()

            // A resumed script still waits on the commands its call started. Its part is completed now, so the shell
            // sweep can no longer tell from the part alone that the script is live.
            const collectScript = (script: ResumableCodeModeScript) => {
              resumedRunSessions.set(script.background.id, script.sessionID)
              resumableScripts.push(script)
              protectCodeModeCall(protectedCodeModeCalls, script.sessionID, script.callID)
            }
            const recoverCodeModeJobs = (backgrounds: Iterable<Job.Background>) =>
              Effect.forEach(
                backgrounds,
                Effect.fnUntraced(function* (background) {
                  const recovery = background.recovery
                  if (recovery.kind !== "codemode") return
                  if (cancelledSubagents.has(recovery.sessionID)) {
                    const session = yield* store.get(recovery.sessionID)
                    const call = yield* codemode.codeModeCallForRun(recovery.sessionID, background.id)
                    yield* codemode.discardCodeModeRun(session, recovery.sessionID, background.id, call)
                    if (call?.running) yield* codemode.failCodeModeCall(recovery.sessionID, call)
                    yield* jobs.completeBackground(background.notificationID)
                    return
                  }
                  if (!(yield* recoverable(background))) {
                    // This process already runs the job, so its watcher owns the notice, but the script still waits on
                    // the commands its call started. Its part is completed, so protect those shells by the call's ID.
                    const call = yield* codemode.codeModeCallForRun(recovery.sessionID, background.id)
                    if (call !== undefined) protectCodeModeCall(protectedCodeModeCalls, recovery.sessionID, call.callID)
                    return
                  }
                  const script = yield* codemode.recoverCodeModeJob(background, recovery, settledCodeModeCalls, notices)
                  if (script !== undefined) collectScript(script)
                }),
                { discard: true },
              )
            const recoverCodeModeSession = (sessionIDs: Iterable<SessionSchema.ID>) =>
              Effect.forEach(
                [...sessionIDs].filter((sessionID) => !cancelledSubagents.has(sessionID)),
                (sessionID) =>
                  codemode.recoverCodeModeCalls(sessionID, notices, pendingIDs).pipe(
                    Effect.tap((scripts) => Effect.sync(() => scripts.forEach(collectScript))),
                    Effect.catch((error) =>
                      Effect.logWarning("failed to resume a Code Mode script", { sessionID, error }),
                    ),
                  ),
                { discard: true },
              )

            // Code Mode resume runs before the dead-worker and shell sweeps: a script this boot takes over still owns
            // the calls and commands it started, while one that cannot resume is reported and discarded here. Collect
            // each script it will run instead of starting it yet: an agent() child is classified and cleaned up before
            // the resumed script can wait on it again.
            yield* recoverCodeModeJobs(pending)
            // A foreground execute leaves no job row, so its running call is recovered from its snapshot. A handoff can
            // also settle the job before its row is written, leaving only that call and the saved data.
            yield* recoverCodeModeSession(suspended)

            // A durable agent() child has nobody else to run it: only the wait of the exact run that started it
            // reconnects to it. Keep such a child's claim and marker so that wait can resume it, while an agent.start()
            // worker, and a child whose own run did not resume, stays dead.
            const keptAgentIDs = new Set<SessionSchema.ID>()
            const keptAgentChild = (session: SessionSchema.Info) => {
              const marker = CodeModeAgents.sessionMarker(session.id, session.metadata)
              return (
                marker?.kind === "agent" &&
                marker.runID !== undefined &&
                marker.closed !== true &&
                session.parentID !== undefined &&
                resumedRunSessions.get(marker.runID) === session.parentID
              )
            }

            // A kept child was classified dead only because no surviving run was known to wait on it yet. Recover it
            // as an ordinary suspended session before any resumed parent waits on it: its own scripts, saved calls and
            // pending jobs, or the turn would settle them as interrupted. Round by round, because a child's resumed
            // script can keep its own agent() children too.
            while (true) {
              const candidate = new Map([...deadSessions, ...orphanedWorkers])
              // A descendant's own background jobs may be the only row naming it in the dead sweep.
              for (const background of deadPending) {
                const recovery = background.recovery
                const owner = recovery.kind === "subagent" ? recovery.parentSessionID : recovery.sessionID
                if (candidate.has(owner)) continue
                const session = yield* store.get(owner)
                if (session) candidate.set(owner, session)
              }
              // A durable agent() child never writes a JobTable row for itself. A crash between its
              // admission or report acknowledgment and claim leaves it ringing without a claim, so
              // its doorbell is the only row naming it in the dead sweep.
              for (const sessionID of yield* SessionDoorbell.listRinging(db, { includeMuted: true })) {
                if (keptAgentIDs.has(sessionID) || candidate.has(sessionID)) continue
                const session = yield* store.get(sessionID)
                if (session) candidate.set(sessionID, session)
              }
              const adopted: SessionSchema.Info[] = []
              for (const session of candidate.values()) {
                if (keptAgentIDs.has(session.id)) continue
                if (keptAgentChild(session)) {
                  adopted.push(session)
                  continue
                }
                if (CodeModeAgents.sessionMarker(session.id, session.metadata) !== undefined) continue
                // A non-marker SubagentTool descendant under a kept agent() child belongs to that child's live
                // tree: adopt it too so the dead-worker sweep does not stop its work. Never walk across
                // another Code Mode boundary: a dead worker or an unresumed agent() child owns nothing live.
                let current = session.parentID
                const seen = new Set<SessionSchema.ID>()
                while (current !== undefined && !seen.has(current)) {
                  seen.add(current)
                  const parent = candidate.get(current) ?? (yield* store.get(current))
                  if (parent === undefined) break
                  if (keptAgentChild(parent)) {
                    adopted.push(session)
                    break
                  }
                  if (
                    CodeModeAgents.sessionMarker(parent.id, parent.metadata) !== undefined &&
                    !CodeModeAgents.isOpenWorker(parent.id)
                  )
                    break
                  current = parent.parentID
                }
              }
              if (adopted.length === 0) break
              const adoptedIDs = new Set(adopted.map((session) => session.id))
              for (const id of adoptedIDs) keptAgentIDs.add(id)
              for (const session of adopted) {
                // No longer a dead worker: it resumes as a living session and the later sweep leaves it alone.
                deadSessions.delete(session.id)
                orphanedWorkers.delete(session.id)
                suspended.add(session.id)
              }
              yield* recoverCodeModeSession(adoptedIDs)
              const moved: Job.Background[] = []
              for (let index = deadPending.length - 1; index >= 0; index--) {
                const background = deadPending[index]!
                const recovery = background.recovery
                const owner = recovery.kind === "subagent" ? recovery.parentSessionID : recovery.sessionID
                if (!adoptedIDs.has(owner)) continue
                if (
                  recovery.kind === "subagent" &&
                  (yield* isDeadWorkerTree(recovery.childSessionID)) &&
                  !keptAgentIDs.has(recovery.childSessionID)
                )
                  continue
                deadPending.splice(index, 1)
                pending.push(background)
                pendingIDs.add(background.id)
                moved.push(background)
              }
              yield* recoverCodeModeJobs(moved)
            }
            // Phase 1b: abandon dead Code Mode agent() subtrees now that resumed scripts have kept
            // their living agent() children above. Kept children and active trees are left alone.
            for (const id of yield* store.abandonSubtrees({
              marker: CodeModeAgents.METADATA_KEY,
              keep: new Set([...keep, ...keptAgentIDs]),
            })) {
              abandoned.add(id)
            }
            // Remember every session whose Code Mode job this sweep classified before re-filtering.
            const codeModeSessions = new Set(
              pending.flatMap((background) =>
                background.recovery.kind === "codemode" ? [background.recovery.sessionID] : [],
              ),
            )
            // abandonSubtrees can delete a running Job row owned by a dead tree, so re-filter pending
            // against the rows that remain and refresh the claims it cleared before deriving child accounting.
            const remainingAfterAbandon = new Set(
              (yield* jobs.pendingBackground).map((background) => background.notificationID),
            )
            const removedAfterAbandon = pending.filter(
              (background) => background.status === "running" && !remainingAfterAbandon.has(background.notificationID),
            )
            if (removedAfterAbandon.length > 0) deadPending.push(...removedAfterAbandon)
            pending = pending.filter((background) => remainingAfterAbandon.has(background.notificationID))
            pendingIDs.clear()
            for (const background of pending) pendingIDs.add(background.id)
            suspendedClaims = new Set(yield* store.listSuspended())
            // Adoption and the dead-tree sweep have settled which subagent children this boot owns.
            // Job.cancel persists the cancellation before interrupting the execution. A crash
            // in between leaves its claim (and maybe its doorbell) behind. Settlement writes an
            // error to the outbox atomically with release; such an older report can coexist with
            // a new claim. Only the cancelled child stops: its own children are still owed.
            for (const background of pending) {
              if (background.status !== "running" || background.recovery.kind !== "subagent") continue
              const childID = background.recovery.childSessionID
              if (!suspendedClaims.has(childID)) continue
              children.add(childID)
            }
            for (const { status, recovery, error } of pending) {
              if (status !== "cancelled" || recovery.kind !== "subagent" || error !== undefined) continue
              if (!active.has(recovery.childSessionID) && !children.has(recovery.childSessionID)) {
                yield* SessionDoorbell.abandon(db, recovery.childSessionID)
                yield* codemode.cleanupDeadWorker(recovery.childSessionID)
                suspended.delete(recovery.childSessionID)
              }
            }
            if (cancelledSubagents.size > 0) {
              for (let index = resumableScripts.length - 1; index >= 0; index--) {
                const script = resumableScripts[index]!
                if (!cancelledSubagents.has(script.sessionID)) continue
                resumableScripts.splice(index, 1)
                resumedRunSessions.delete(script.background.id)
                protectedCodeModeCalls.delete(script.sessionID)
              }
            }
            for (const childID of children) {
              if (active.has(childID) || deadSessions.has(childID)) continue
              suspended.add(childID)
              if (!suspendedClaims.has(childID)) unaccounted.add(childID)
            }
            // Dead-worker and shell cleanup now that recovery has taken over what it could. A dead worker is never told
            // its script was interrupted: the notice would wake it for a turn nobody waits on, so only its part is
            // settled, which the next boot cannot report again.
            for (const background of deadPending) {
              const recovery = background.recovery
              // A settled subagent report for an abandoned agent() parent is still owed to that
              // parent's inbox, quietly: admission records it without ringing or waking it.
              if (recovery.kind === "subagent" && background.status !== "running") {
                yield* tools.deliverSubagentSafe(quiet, background.notificationID, recovery, background)
                continue
              }
              if (recovery.kind === "codemode") {
                // The worker's script job names the run its saved call left behind, even when the call's part was
                // already settled at shutdown. Discard it through the execute cancel like a dead session's saved calls.
                const session = yield* store.get(recovery.sessionID)
                const call = yield* codemode.codeModeCallForRun(recovery.sessionID, background.id)
                yield* codemode.discardCodeModeRun(session, recovery.sessionID, background.id, call)
                if (session && call?.running) yield* codemode.failCodeModeCall(recovery.sessionID, call)
              }
              if (recovery.kind === "shell" && background.status === "running") {
                const shell = yield* tools.shellOf(recovery.sessionID)
                if (shell && Schema.is(ID)(recovery.shellID))
                  yield* tools.stopDeadWorkerShell(recovery.sessionID, shell, recovery.shellID)
              }
              yield* jobs.completeBackground(background.notificationID)
            }
            // An adopted child was removed from both maps, so what remains is what no resumed script waits on. Only an
            // orphaned worker gets the closed marker: a non-worker descendant of a dead worker tree must not be
            // stamped as one. Their claims and doorbells were already cleared by abandonSubtrees.
            const cleanedDead = new Set<SessionSchema.ID>()
            for (const sessionID of abandoned) {
              yield* codemode.cleanupDeadWorker(sessionID)
              cleanedDead.add(sessionID)
            }
            for (const session of new Map([...deadSessions, ...orphanedWorkers]).values()) {
              if (!cleanedDead.has(session.id)) yield* codemode.cleanupDeadWorker(session.id)
              if (orphanedWorkers.has(session.id))
                yield* sessions
                  .setMetadata({
                    sessionID: session.id,
                    metadata: CodeModeAgents.closedMetadata(session.id, session.metadata),
                  })
                  .pipe(Effect.catchTag("Session.NotFoundError", () => Effect.void))
            }
            // Shell, video and directly durable jobs resume after the Code Mode sweep. Recovered children start later
            // still, so their first resume cannot fail on an unsettled shell call of their own.
            yield* Effect.forEach(
              pending,
              Effect.fnUntraced(function* (background) {
                const recovery = background.recovery
                if (recovery.kind === "subagent" || recovery.kind === "codemode") return
                if (!(yield* recoverable(background))) return
                if (recovery.kind === "shell")
                  return yield* tools.recoverShellJob(background, recovery, notices, reattached)
                if (recovery.kind === "video") return yield* tools.recoverVideoJob(background, recovery, notices)
                yield* tools.recoverToolJob(background, recovery, notices)
              }),
              { discard: true },
            )
            // A session that is not suspended can still own retained Code Mode shells after its script job ended. A
            // session can also have both a settled job and a resumable one; only the resumable call's shells are spared.
            // Code Mode recovery ran first: a call it took over is protected now, and the shell sweep must see the final
            // status recovery left on its part.
            yield* Effect.forEach(
              new Set([...suspended, ...codeModeSessions]),
              (sessionID) =>
                Effect.suspend(() =>
                  suspended.has(sessionID)
                    ? tools.settleBackgroundedCalls(sessionID, notices, reattached)
                    : Effect.void,
                ).pipe(
                  Effect.catch((error) =>
                    Effect.logWarning("failed to settle backgrounded shell calls", { sessionID, error }),
                  ),
                  Effect.andThen(
                    Effect.suspend(() =>
                      codemode.settleCodeModeShells({
                        sessionID,
                        protected: protectedCodeModeCalls.get(sessionID),
                        settled: settledCodeModeCalls,
                      }),
                    ).pipe(
                      Effect.catch((error) =>
                        Effect.logWarning("failed to settle orphaned Code Mode shells", { sessionID, error }),
                      ),
                    ),
                  ),
                ),
              { discard: true },
            )
            // Every script and child is classified and every shell is settled: a resumed script may now wait on its
            // agent() children. Start the deepest children first (recovery appends them after the parent that kept them),
            // so a kept child's call is settled before its parent's wait resumes that child.
            const resumeScript = (script: ResumableCodeModeScript) =>
              CodeModeJob.resume({
                jobs,
                notices,
                output: script.output,
                scope,
                background: script.background,
                sessionID: script.sessionID,
                worker: script.worker,
                closed: script.closed,
                execute: script.execute,
                started: script.started,
                repl,
              })
            // A resumed script's wait reads surviving subagent jobs from state.jobs, so resume scripts only after
            // recoverSubagent and SubagentJob.rehydrate have registered them.
            const resumable: ResumableSubagent[] = []
            const heldSubagents: ResumableSubagent[] = []
            yield* Effect.forEach(
              pending,
              Effect.fnUntraced(function* (background) {
                const recovery = background.recovery
                if (recovery.kind !== "subagent") return
                if (!(yield* recoverable(background))) {
                  unaccounted.delete(recovery.childSessionID)
                  return
                }
                const to = abandoned.has(recovery.parentSessionID) ? quiet : notices
                const recovered = yield* tools.recoverSubagent(background, recovery, to, suspendedClaims, unaccounted)
                if (recovered === "resume") resumable.push({ background, recovery })
                else if (recovered === "held") heldSubagents.push({ background, recovery })
                else unaccounted.delete(recovery.childSessionID)
              }),
              { discard: true },
            )

            // A directly driven child can also settle and wake its parent. Account for every
            // claimed execution before starting any of them, leaving running jobs to SubagentJob.
            const resumed = yield* execution.active
            const direct = yield* Effect.filter(
              (yield* store.listSuspended()).filter((sessionID) => !resumed.has(sessionID) && !children.has(sessionID)),
              Effect.fnUntraced(function* (sessionID) {
                // A Code Mode child is never resumed by this loop. An agent.start() worker has nobody awaiting it after
                // a restart, and a durable agent() child is resumed by the wait of the script whose run this boot took
                // over. That wait needs the child's claim and marker, so release only a child without a resumed script.
                const session = yield* store.get(sessionID)
                if (
                  session &&
                  CodeModeAgents.sessionMarker(session.id, session.metadata) !== undefined &&
                  !CodeModeAgents.isOpenWorker(session.id)
                ) {
                  // Kept agent() children are resumed by their parent's wait; every other Code Mode worker was
                  // already abandoned by abandonSubtrees above.
                  if (!keptAgentChild(session)) yield* SessionDoorbell.abandon(db, sessionID)
                  return false
                }
                return yield* prepareResume(sessionID)
              }),
            )
            yield* Effect.forEach(
              direct,
              Effect.fnUntraced(function* (sessionID) {
                // Start at once so the resume owns the Session before Phase 4 looks for doorbells.
                yield* execution
                  .resume(sessionID, { continued: true })
                  .pipe(Effect.ignore, Effect.forkIn(scope, { startImmediately: true }))
              }),
              { concurrency: "unbounded", discard: true },
            )

            // Start children only now: their settlement reports wake parents, so the parent's
            // restart budget must already be charged. SessionExecution's settle hook owns the
            // report, so no jobs.wait observer is needed.
            yield* Effect.forEach(
              resumable,
              Effect.fnUntraced(function* ({ background, recovery }) {
                yield* SubagentJob.start(jobs, execution, recovery, {
                  notificationID: background.notificationID,
                  continued: true,
                  stopTree,
                })
                unaccounted.delete(recovery.childSessionID)
              }),
              { discard: true },
            )

            // Rehydrate unclaimed running subagent rows as held jobs with their existing notification id.
            // They are idle (their turn already settled), so after all tool recovery wake if inbox has
            // work, report if blocking is gone, else stay held.
            yield* Effect.forEach(
              heldSubagents,
              Effect.fnUntraced(function* ({ background, recovery }) {
                if ((yield* jobs.get(background.id))?.status === "running") return
                if (execution.restoreHeldSubagent)
                  yield* execution.restoreHeldSubagent(recovery.childSessionID, recovery.afterSeq)
                yield* SubagentJob.rehydrate(jobs, execution, recovery, {
                  notificationID: background.notificationID,
                  stopTree,
                })
              }),
              { discard: true },
            )
            yield* Effect.forEach([...resumableScripts].reverse(), resumeScript, { discard: true })
            yield* Effect.forEach(
              heldSubagents,
              Effect.fnUntraced(function* ({ recovery }) {
                if (execution.recheckSubagent)
                  yield* execution.recheckSubagent(recovery.childSessionID, {
                    restart: true,
                    poke: () => !state.defer,
                  })
              }),
              { discard: true },
            )
          })
          // Phase 4: only after Phases 1-3 complete normally, every doorbell left ringing without
          // a claim gets its drain after clearing stale bells whose work is already gone.
          state.defer = false
          yield* SessionDoorbell.listRinging(db).pipe(
            Effect.flatMap((ringing) =>
              Effect.forEach(
                ringing.filter((sessionID) => !unaccounted.has(sessionID)),
                (sessionID) =>
                  Effect.suspend(() =>
                    (execution.silenceIdle?.(sessionID) ?? Effect.succeed(false)).pipe(
                      Effect.flatMap((silenced) => (silenced ? Effect.void : execution.poke(sessionID))),
                    ),
                  ).pipe(Effect.ignoreCause),
                { discard: true },
              ),
            ),
            Effect.ignoreCause,
          )
        }),
      })
    }),
  )

export const node = makeGlobalNode({
  service: Service,
  layer: layer(),
  deps: [
    SessionStore.node,
    SessionExecution.node,
    Bus.node,
    CodeModeRepl.node,
    Job.node,
    Session.node,
    SessionInbox.node,
    Instance.node,
    Database.node,
    Shell.daemonNode,
    CodeModeSnapshotFile.node,
  ],
})
