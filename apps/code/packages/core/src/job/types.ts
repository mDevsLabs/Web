import { Cause, Context, type Deferred, type Effect, type Ref, Schema, type Scope, type SynchronizedRef } from "effect"
import type { Info as JobInfo, Progress } from "@mdevs/mai-schema/job"
import { SessionMessage } from "../session/message.js"
import type { SessionSchema } from "../session/schema.js"
import type { JobList } from "./list.js"
import { type Recovery, RecoverySchema } from "./recovery.js"

/** A session-wide background request releases the outer blocker; its nested waits keep their own deadlines. */
export const BlockingParent = Context.Reference<string | undefined>("@mdevs/mai-Job/BlockingParent", {
  defaultValue: () => undefined,
})

const Background = Schema.Struct({
  id: Schema.String,
  notificationID: SessionMessage.ID,
  recovery: RecoverySchema,
  status: Schema.Literals(["running", "completed", "error", "cancelled"]),
  output: Schema.optionalKey(Schema.String),
  error: Schema.optionalKey(Schema.String),
})

export type Background = typeof Background.Type
export type Status = Background["status"]

export type SubagentReportState =
  | {
      readonly mode: "background"
      readonly notificationID: SessionMessage.ID
      readonly recovery: Extract<Recovery, { kind: "subagent" }>
      readonly startedAt: number
    }
  | { readonly mode: "none" }

export type SubagentOutboxReport = {
  readonly notificationID: SessionMessage.ID
  readonly recovery: Extract<Recovery, { kind: "subagent" }>
  readonly status: Exclude<Status, "running">
  readonly output?: string
  readonly error?: string
  readonly startedAt?: number
}

export const decodeBackground = Schema.decodeUnknownResult(Background)
export const COMPLETED_LIMIT = 25

export type Info = {
  id: string
  type: string
  title?: string
  status: Status
  started_at: number
  completed_at?: number
  output?: string
  error?: string
  progress?: Progress
  metadata?: Record<string, unknown>
  notificationID?: SessionMessage.ID
  /** Cancelled with `quiet`: the caller reported the cancel itself, so no completion notice follows. */
  quiet?: true
}

export type Active = {
  info: Info
  done: Deferred.Deferred<Info>
  backgrounded: Deferred.Deferred<Info>
  /** Resolves when the completion notification is acknowledged, cancelled, or its entry disappears. */
  acknowledged: Deferred.Deferred<void>
  /** While held, a settling run waits here across idle turns so a held subagent job stays running. */
  held?: Deferred.Deferred<void>
  scope: Scope.Closeable
  generation: number
  blockingSessions: Map<SessionSchema.ID, number>
  isBackgrounded: boolean
  settling: boolean
  consumed: boolean
  reported: boolean
  cancelledByCaller: boolean
  recovery?: Recovery
  cancel?: Effect.Effect<void>
}

export type State = {
  jobs: SynchronizedRef.SynchronizedRef<Map<string, Active>>
  generations: Ref.Ref<number>
  scope: Scope.Scope
}

export type FinishResult = {
  info?: Info
  done?: Deferred.Deferred<Info>
  cancel?: Effect.Effect<void>
  acknowledged?: Deferred.Deferred<void>
  held?: Deferred.Deferred<void>
  scope?: Scope.Closeable
  generation?: Scope.Closeable
  listed?: JobInfo
  cancelled?: boolean
}

export type BackgroundResult = {
  info?: Info
  backgrounded?: Deferred.Deferred<Info>
}

export type RehydrateResult = { info: Info } | { info: Info; job: Active }

export type UnacknowledgedBackground = {
  readonly id: string
  readonly recovery: Recovery
}

export type BlockWait = {
  done: Deferred.Deferred<Info>
  backgrounded: Deferred.Deferred<Info>
  generation: Scope.Closeable
}

export type BlockStart =
  | { type: "missing" }
  | { type: "finished"; info: Info; generation: Scope.Closeable }
  | { type: "backgrounded"; info: Info }
  | { type: "wait"; wait: BlockWait }

export type StartInput = {
  id: string
  type: string
  title?: string
  metadata?: Record<string, unknown>
  recovery?: Recovery
  notificationID?: SessionMessage.ID
  background?: boolean
  /** Start already idle-held across turns, as a deferred subagent report. */
  held?: boolean
  run: Effect.Effect<string, unknown>
  // Runs when the job is cancelled (`cancel`, `cancelSession`), before its work is interrupted. Teardown, such as
  // a server shutdown, interrupts the work without it.
  cancel?: Effect.Effect<void>
}

/** Restores a durable background row into the live registry without writing it again. */
export type RehydrateInput = StartInput & {
  readonly recovery: Recovery
  readonly notificationID: SessionMessage.ID
  readonly background: true
  /** The restored job is idle held work and waits for its hold to clear. */
  readonly held?: boolean
}

export type WaitInput = {
  id: string
  timeout?: number
}

export type WaitResult = {
  info?: Info
  timedOut: boolean
}

export type BlockInput = {
  id: string
  sessionID: SessionSchema.ID
}

export type BlockResult = { type: "finished"; info: Info } | { type: "backgrounded"; info: Info }

export type BackgroundAllInput = {
  sessionID: SessionSchema.ID
  type?: string
}

export interface Interface {
  readonly get: (id: string) => Effect.Effect<Info | undefined>
  /** Record generic live progress for a running job and publish its updated listing when changed. */
  readonly progress: (id: string, progress: Progress) => Effect.Effect<Info | undefined>
  readonly start: (input: StartInput) => Effect.Effect<Info>
  readonly wait: (input: WaitInput) => Effect.Effect<WaitResult>
  readonly block: (input: BlockInput) => Effect.Effect<BlockResult | undefined>
  readonly background: (id: string) => Effect.Effect<Info | undefined>
  readonly backgroundAll: (input: BackgroundAllInput) => Effect.Effect<Info[]>
  /** With `quiet`, no completion notice follows and the job's outbox row is removed. */
  readonly cancel: (id: string, options?: { readonly quiet?: boolean }) => Effect.Effect<Info | undefined>
  /** With `quiet`, like a quiet `cancel` for each job: none of them sends a notice. */
  readonly cancelSession: (sessionID: SessionSchema.ID, options?: { readonly quiet?: boolean }) => Effect.Effect<Info[]>
  readonly pendingBackground: Effect.Effect<readonly Background[]>
  readonly runningBackground: Effect.Effect<readonly Recovery[]>
  /** Backgrounded jobs whose completion notification has not been acknowledged yet. */
  readonly unacknowledgedBackground: Effect.Effect<readonly UnacknowledgedBackground[]>
  readonly backgroundJobs: Effect.Effect<readonly JobList.Item[]>
  /** Resolves when this job's notification is acknowledged or its entry is cancelled/removed. */
  readonly acknowledged: (id: string) => Effect.Effect<Deferred.Deferred<void> | undefined>
  /** Marks a live running job held across an idle period, keeping its status running until acknowledged/cancelled. */
  readonly hold: (id: string, afterSeq?: number) => Effect.Effect<void>
  /** The saved report cursor of a live subagent job, preserved across restart resume. */
  readonly subagentAfterSeq: (id: string) => Effect.Effect<number | undefined>
  /** Waits while a live job is held. Returns immediately when the job is not held. */
  readonly awaitHeld: (id: string) => Effect.Effect<void>
  /** Releases a held job without acknowledging its notification. */
  readonly unhold: (id: string) => Effect.Effect<void>
  /** Restores a durable background row into the live registry, preserving its notification id and generation. */
  readonly rehydrate: (input: RehydrateInput) => Effect.Effect<Info>
  /** Registers a listener for quiet or teardown cancellations; returns an unsubscribe effect. */
  readonly onSettled: (listener: (info: Info) => Effect.Effect<void>) => Effect.Effect<Effect.Effect<void>>
  readonly completeBackground: (notificationID: SessionMessage.ID) => Effect.Effect<void>
  /** Whether an explicit caller cancellation stopped this job (not shutdown teardown). */
  readonly isCancelled: (id: string) => Effect.Effect<boolean>
  readonly currentGeneration: (
    id: string,
  ) => Effect.Effect<{ readonly generation: number; readonly running: boolean } | undefined>
  readonly prepareSubagentReport: (id: string, boundGeneration?: number) => Effect.Effect<SubagentReportState>
  readonly recordSubagentReport: (report: SubagentOutboxReport) => Effect.Effect<void>
  readonly deleteBackgroundRow: (notificationID: SessionMessage.ID) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@mdevs/mai-Job") {}

export function cloneProgress(progress: Progress): Progress {
  return {
    ...progress,
    ...(progress.previews ? { previews: [...progress.previews] } : {}),
  }
}

export function progressEqual(a: Progress | undefined, b: Progress | undefined): boolean {
  if (a === b) return true
  if (!a || !b) return false
  if (
    a.progress !== b.progress ||
    a.total !== b.total ||
    a.message !== b.message ||
    a.phase !== b.phase ||
    a.etaSeconds !== b.etaSeconds
  )
    return false
  const pa = a.previews ?? []
  const pb = b.previews ?? []
  return pa.length === pb.length && pa.every((value, index) => value === pb[index])
}

export function snapshot(job: Active): Info {
  return {
    ...job.info,
    ...(job.info.progress ? { progress: cloneProgress(job.info.progress) } : {}),
    ...(job.info.metadata ? { metadata: { ...job.info.metadata } } : {}),
  }
}

export function ownerSessionID(recovery: Recovery): SessionSchema.ID {
  return recovery.kind === "subagent" ? recovery.parentSessionID : recovery.sessionID
}

export function recoveryTitle(job: Active, recovery: Recovery): string | null {
  if (job.info.title !== undefined) return job.info.title
  if (recovery.kind === "shell") return recovery.command
  if (recovery.kind === "subagent") return recovery.description
  if (recovery.kind === "codemode") return "Code Mode script"
  return recovery.path
}

export function matchesSession(job: Active, sessionID: SessionSchema.ID) {
  if (job.info.metadata?.sessionID === sessionID) return true
  if (job.blockingSessions.has(sessionID)) return true
  if (!job.recovery) return false
  if (job.recovery.kind === "subagent")
    return job.recovery.parentSessionID === sessionID || job.recovery.childSessionID === sessionID
  return job.recovery.sessionID === sessionID
}

export function errorText(cause: Cause.Cause<unknown>) {
  const render = (error: Error): string => {
    const message = error.message || error.name || "Unknown error"
    if (!(error.cause instanceof Error)) return message
    const detail = render(error.cause)
    return detail === message || detail.startsWith(`${message}\n`) ? detail : `${message}\nCaused by: ${detail}`
  }
  return Cause.prettyErrors(cause).map(render).join("\n") || "Unknown error"
}

export function incrementSession(input: Map<SessionSchema.ID, number>, sessionID: SessionSchema.ID) {
  return new Map(input).set(sessionID, (input.get(sessionID) ?? 0) + 1)
}

export function decrementSession(input: Map<SessionSchema.ID, number>, sessionID: SessionSchema.ID) {
  const count = input.get(sessionID)
  if (count === undefined) return input
  const next = new Map(input)
  if (count <= 1) next.delete(sessionID)
  else next.set(sessionID, count - 1)
  return next
}
