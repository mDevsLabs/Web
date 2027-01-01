import { Context, type Effect, Option, Schema } from "effect"
import { CodeModeJob } from "../../../codemode/job.js"
import type { Job } from "../../../job.js"
import type { Session } from "../../../session.js"
import { ImageGenerateTool } from "../../../tool/plugin/image-generate.js"
import { VideoGenerateTool } from "../../../tool/plugin/video-generate.js"
import type { Tool } from "../../../tool.js"
import type { ToolOutput } from "../../../tool-output.js"
import { ShellResult } from "../../../shell/result.js"
import type { SessionMessage } from "../../message.js"
import type { SessionSchema } from "../../schema.js"

export const CONTINUE_AFTER_SERVER_RESTART =
  "The server restarted while you were working. Continue from where you left off without repeating completed work."

export const RESUME_EXHAUSTED = {
  type: "aborted",
  message: "Execution was interrupted repeatedly and will not be resumed automatically.",
} as const

export interface Options {
  /**
   * Times a single turn may be resumed before it is terminalized instead.
   * The counter is durable and only a terminal event resets it, so a turn
   * that keeps dying cannot crash-loop across restarts. Turns that complete
   * never accumulate: the budget is per-turn, not per-session.
   */
  readonly maxAttempts?: number
}

export const DEFAULT_MAX_ATTEMPTS = 10

export type Notices = Pick<Session.Interface, "synthetic">

/** The data an execute call saves: the run its snapshot and remote work are keyed by. */
export const CodeModeRunData = Schema.Struct({ runID: Schema.String })

// Records an execute call whose Code Mode shells a boot sweep must not stop: its script job may resume and wait on
// the commands the call started. The sweep protects by call ID, because the job record carries only the run ID.
export const protectCodeModeCall = (
  protectedCalls: Map<SessionSchema.ID, Set<string>>,
  sessionID: SessionSchema.ID,
  callID: string,
) => {
  const calls = protectedCalls.get(sessionID) ?? new Set<string>()
  calls.add(callID)
  protectedCalls.set(sessionID, calls)
}

export interface Interface {
  /**
   * Resumes Sessions whose execution claim was never released — turns orphaned
   * by a process that died without teardown, or interrupted by a graceful
   * shutdown (which preserves the claim on purpose). The claim is never
   * cleared here: only a terminal event releases it, so a death anywhere in
   * the resume path leaves the same orphaned claim for the next boot.
   */
  readonly resumeSuspendedSessions: Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@mdevs/mai-SessionRestart") {}

// With full_codemode every execute call is a job, and its run ID is the job's ID, so a planned handoff leaves a
// snapshot the next server can wait on again. Without a usable snapshot the job is reported as interrupted.
export type CodeModeCall = {
  readonly messageID: SessionMessage.ID
  readonly callID: string
  readonly executed: boolean
  readonly running: boolean
  readonly runID: string
  /** The input the call ran with, which its after hook reports when a resumed run settles. */
  readonly input: Record<string, unknown>
}

/**
 * A script this boot can resume, collected before its job starts. Recovery settles every other saved run first, so
 * an `agent()` child is classified before the resumed script waits on it.
 */
export type ResumableCodeModeScript = {
  readonly sessionID: SessionSchema.ID
  /** The execute call the script runs, whose started commands the shell sweep must spare. */
  readonly callID: string
  readonly background: Job.Background
  readonly execute: Effect.Effect<Tool.NormalizedResult, Tool.Error>
  readonly output: ToolOutput.Interface
  readonly worker: boolean
  readonly closed: Effect.Effect<boolean>
  readonly started: Effect.Effect<void>
}

export type ResumedCodeMode = {
  readonly _tag: "Resumed"
  readonly execute: Effect.Effect<Tool.NormalizedResult, Tool.Error>
  readonly output: ToolOutput.Interface
}

export type ResumableSubagent = {
  readonly background: Job.Background
  readonly recovery: Extract<Job.Recovery, { kind: "subagent" }>
}

export const restartMessage = (
  background: Job.Background,
  recovery: Exclude<Job.Recovery, { kind: "subagent" }>,
  failure?: string,
) => {
  if (recovery.kind === "codemode") return CodeModeJob.notice(background)
  const state = background.status === "running" ? "cancelled" : background.status
  if (recovery.kind === "shell") {
    const text =
      background.status === "running"
        ? "Command cancelled because the server restarted"
        : state === "completed"
          ? (background.output ?? "Command completed")
          : state === "error"
            ? (background.error ?? "Command failed")
            : "Command cancelled"
    return {
      description: recovery.command,
      ...ShellResult.notification({
        jobID: background.id,
        shellID: recovery.shellID,
        command: recovery.command,
        state,
        text,
      }),
    }
  }
  if (recovery.kind === "video") {
    const body =
      background.status === "running"
        ? `Video request for ${recovery.path} couldn't be saved after the server restarted: ${failure ?? "an unexpected recovery error"}.`
        : state === "completed"
          ? (background.output ?? `Video request finished. Saved video: ${recovery.path}.`)
          : state === "error"
            ? (background.error ?? `Video request failed for ${recovery.path}.`)
            : `Video request for ${recovery.path} was cancelled.`
    return {
      description: "Video generation",
      text: VideoGenerateTool.notice({ id: background.id, state, body }),
      metadata: { source: VideoGenerateTool.name, jobID: background.id, state, path: recovery.path },
    }
  }
  const body =
    background.status === "running"
      ? `Image request for ${recovery.path} was cancelled because the server restarted.`
      : state === "completed"
        ? (background.output ?? `Image request finished. Saved image: ${recovery.path} (${recovery.model}).`)
        : state === "error"
          ? (background.error ?? `Image request failed for ${recovery.path}.`)
          : `Image request for ${recovery.path} was cancelled.`
  return {
    description: "Image generation",
    text: ImageGenerateTool.notice({ id: background.id, state, body }),
    metadata: {
      source: "generate_image",
      jobID: background.id,
      state,
      path: recovery.path,
    },
  }
}

// One execute call, running or (after a resume) completed with its job's ID.
export const codeModeCall = (messageID: SessionMessage.ID, part: SessionMessage.AssistantContent) => {
  if (part.type !== "tool" || part.name !== "execute") return undefined
  if (part.state.status === "running") {
    const data = Option.getOrUndefined(Schema.decodeUnknownOption(CodeModeRunData)(part.state.data))
    return data === undefined
      ? undefined
      : {
          messageID,
          callID: part.id,
          executed: part.executed === true,
          running: true,
          runID: data.runID,
          input: part.state.input,
        }
  }
  if (part.state.status !== "completed") return undefined
  const jobID = part.state.metadata?.jobID
  return typeof jobID === "string"
    ? {
        messageID,
        callID: part.id,
        executed: part.executed === true,
        running: false,
        runID: jobID,
        input: part.state.input,
      }
    : undefined
}

// The execute calls in a session's messages, running or (after a resume) completed with their job's ID.
export const codeModeCalls = (messages: ReadonlyArray<SessionMessage.Info>) =>
  messages.flatMap((message) =>
    message.type === "assistant"
      ? message.content.flatMap((part) => {
          const call = codeModeCall(message.id, part)
          return call === undefined ? [] : [call]
        })
      : [],
  )
