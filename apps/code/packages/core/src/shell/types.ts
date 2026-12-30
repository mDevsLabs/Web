import { Context, type Deferred, Duration, type Effect, type Fiber, Schema } from "effect"
import type { ShellCreateBefore } from "@mdevs/mai-plugin/effect/shell"
import { Shell } from "@mdevs/mai-schema/shell"
import type { AppProcess } from "@mdevs/mai-util/process"
import type { Environment } from "../environment/index.js"
import type { Location } from "../location.js"
import type { PersistentPty } from "../persistent-pty.js"
import type { ShellCapture } from "./capture.js"
import type { ShellResult } from "./result.js"

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("Shell.NotFoundError", {
  id: Shell.ID,
}) {}

// Keep recent exited processes observable in memory. Evicting one past the cap keeps its output file;
// the time-based sweep deletes files, including those left by restarts. A retained shell waits for its call to
// read the result, so it does not count against the cap; the time-based sweep still deletes its output file.
export const EXITED_LIMIT = 25
export const RETENTION = Duration.days(7)
export const DIRECTORY = "shell"
export const SPAN_COMMAND_LIMIT = 200
export const STOP_GRACE = Duration.seconds(3)

export const StopGrace = Context.Reference<Duration.Input>("@mdevs/mai-Shell/StopGrace", {
  defaultValue: () => STOP_GRACE,
})
// Bounds the reads a result needs when the daemon did not report the line count, so stopping a call stays quick.
export const COUNT_NEWLINES_LIMIT = 16 * 1024 * 1024

// Non-interactive defaults for pipe-backed shell commands so pagers, prompts, ANSI styling, and progress bars
// do not hang or pollute captured output. Interactive PTYs keep their own terminal settings in `pty.ts`.
export const NON_INTERACTIVE_ENV = {
  TERM: "dumb",
  NO_COLOR: "1",
  COLORTERM: "",
  PAGER: "cat",
  GIT_PAGER: "cat",
  GH_PAGER: "cat",
  GIT_TERMINAL_PROMPT: "0",
  GIT_EDITOR: "false",
  GIT_SEQUENCE_EDITOR: "false",
  DEBIAN_FRONTEND: "noninteractive",
  CARGO_TERM_PROGRESS_WHEN: "never",
  PIP_NO_INPUT: "1",
  PIP_PROGRESS_BAR: "off",
  MAI_CODE_TERMINAL: "1",
} as const

export type Info = Shell.Info
export type StopReason = "timeout" | "killed"
export type ResultOptions = {
  readonly wait?: Duration.Input
  // Acts as a floor against config.tool_output.max_bytes (clamped to ShellCapture.MAX_RESULT_BYTES).
  readonly maxBytes?: number
  // null disables line capping.
  readonly maxLines?: number | null
}
/** The tool call that started a command, so a server that took over can settle it. */
export const ToolCall = Schema.Struct({
  sessionID: Schema.String,
  assistantMessageID: Schema.String,
  callID: Schema.String,
})
export type ToolCall = typeof ToolCall.Type

export type CreateInput = Shell.CreateInput & {
  shell?: string
  toolCall?: ToolCall
  // A call waits on the command; a restart moves it to the background and drops its timeout deadline.
  waited?: boolean
  // Keep the finished command past the exited cap until `release`, so a call that has not read its result yet
  // (one waiting across a restart, or a suspended Code Mode call) still finds it.
  retain?: boolean
  // Where the working directory lives, and so where the command runs. The Location's own environment when unset.
  environment?: Environment.Interface
}

// What a server needs to take a daemon-run command back after a restart, kept in the daemon's metadata.
export const Stored = Schema.Struct({
  id: Shell.ID,
  command: Schema.String,
  shell: Schema.String,
  location: Schema.Struct({ directory: Schema.String, workspaceID: Schema.optionalKey(Schema.String) }),
  metadata: Shell.Metadata,
  toolCall: Schema.optional(ToolCall),
  timeoutDeadline: Schema.optional(Schema.Number),
  stopReason: Schema.optional(Schema.Literals(["timeout", "killed"])),
  retain: Schema.optional(Schema.Boolean),
})
export type Stored = typeof Stored.Type
export const decodeStored = Schema.decodeUnknownOption(Stored)

export type CommandProcess = {
  readonly pid?: number
  readonly startedAt: number
  readonly output: ShellCapture.OutputStore
  readonly hasExited?: () => boolean
  readonly store?: (metadata: Stored) => Effect.Effect<void, { readonly message: string }>
  readonly wait: () => Effect.Effect<
    { readonly exitCode?: number; readonly signal?: string; readonly exitedAt: number; readonly killed?: string },
    { readonly message: string }
  >
  readonly signal: (signal: "SIGTERM" | "SIGKILL") => Effect.Effect<void, { readonly message: string }>
  readonly remove: () => Effect.Effect<void, { readonly message: string }>
}

export type Run = {
  info: Info
  process: CommandProcess
  toolCall?: ToolCall
  timeoutDeadline?: number
  stopReason?: StopReason
  retain?: boolean
  killed?: string
  done: Deferred.Deferred<Info, NotFoundError>
  timeoutFiber?: Fiber.Fiber<void>
  stopping?: Fiber.Fiber<void>
  wait?: Fiber.Fiber<void>
}

export type RunCreateInput = {
  readonly info: Info
  readonly args: readonly string[]
  readonly env: Readonly<Record<string, string>>
  readonly timeout: number
  readonly toolCall: ToolCall | undefined
  readonly waited: boolean
  readonly retain: boolean | undefined
  readonly outputPath: string
}

export interface Runs<E, Extra = {}> {
  readonly get: (id: Shell.ID) => Run | undefined
  readonly list: () => Run[]
  readonly create: (input: RunCreateInput & Extra) => Effect.Effect<Info, E>
  readonly timeout: (run: Run, duration: number) => Effect.Effect<void>
  readonly stop: (run: Run, reason: StopReason) => Effect.Effect<void>
  readonly remove: (id: Shell.ID) => Effect.Effect<void>
  readonly release: (id: Shell.ID) => Effect.Effect<void, NotFoundError>
}

export interface DaemonInterface {
  /**
   * A Location's daemon commands. The first call for a Location in this server takes its commands back from the daemon.
   * Creating one fails with `UnavailableError` only when the daemon could not be reached or started: spawning instead
   * is safe.
   */
  readonly at: (
    location: Location.Interface,
  ) => Effect.Effect<Runs<PersistentPty.UnavailableError | PersistentPty.RequestError>>
  /** Runs `effect` until it ends or the server stops, outliving the caller's Location (e.g. a job's completion notice). */
  readonly watch: (effect: Effect.Effect<void, unknown>) => Effect.Effect<void>
  readonly handoffPrepared: () => boolean
}

/** The process daemon's shell commands, owned by the server and grouped by Location. */
export class Daemon extends Context.Service<Daemon, DaemonInterface>()("@mdevs/mai-Shell/Daemon") {}

/**
 * Location-owned non-interactive shell command process service.
 *
 * Each `create` starts one shell command, captures combined stdout/stderr to a
 * file, and returns an ID. Clients poll `get` for status and `output` for
 * file-backed output by cursor. No session, message, or permission state lives
 * here; callers (e.g. `ShellTool`) own that association and store the shell ID.
 *
 * Local commands run in the process daemon when it is available (`Daemon`), so they outlive a planned server
 * restart: the next server takes them back. Remote workspaces, a working directory in another environment and an
 * unavailable daemon keep spawning them from the server.
 */
export interface Interface {
  readonly create: <E = never, R = never>(
    input: CreateInput,
    before?: (input: ShellCreateBefore) => Effect.Effect<void, E, R>,
  ) => Effect.Effect<Shell.Info, E | AppProcess.AppProcessError, R>
  // Currently running commands only; exited shells are retained for get/output but excluded here.
  readonly list: () => Effect.Effect<Shell.Info[]>
  readonly get: (id: Shell.ID) => Effect.Effect<Shell.Info, NotFoundError>
  // Resolves once the command reaches a terminal status, returning its final Info. Fails with
  // NotFoundError if the command is unknown or is removed before it terminates.
  readonly wait: (id: Shell.ID) => Effect.Effect<Shell.Info, NotFoundError>
  // A known shell's terminal state and bounded tail. Missing capture remains distinct from its exit status.
  // With `wait`, stops waiting for the exit after that long and returns the output so far, still running.
  readonly result: (started: Shell.Info, options?: ResultOptions) => Effect.Effect<ShellResult.Result>
  // Replaces the running command's timeout from now; zero clears it. Ignored once the command has
  // ended or timed out, even while its process is still being killed or its output captured.
  readonly timeout: (id: Shell.ID, duration: number) => Effect.Effect<Shell.Info, NotFoundError>
  // Stops a running command gracefully (SIGTERM, then SIGKILL after 3 s) without forgetting it: it ends
  // with the given status and stays observable until retention evicts it. Returns at
  // once; `wait` observes the exit. Ignored once the command has ended or is already stopping.
  readonly stop: (id: Shell.ID, reason: StopReason) => Effect.Effect<Shell.Info, NotFoundError>
  // The daemon command a tool call started, while it is known here (including one taken back after a restart).
  readonly byToolCall: (call: ToolCall) => Effect.Effect<Shell.Info | undefined>
  readonly output: (id: Shell.ID, input?: Shell.OutputInput) => Effect.Effect<Shell.Output, NotFoundError>
  readonly remove: (id: Shell.ID) => Effect.Effect<void, NotFoundError>
  // Clears a retained shell, so the exited cap may evict it now that its call has read the result.
  readonly release: (id: Shell.ID) => Effect.Effect<void, NotFoundError>
  /** Runs `effect` until it ends or the server stops, outliving this Location (e.g. a job's completion notice). */
  readonly watch: DaemonInterface["watch"]
  /** Whether the server is handing this daemon-run command over to the next one, which takes it over. */
  readonly handoffPrepared: (id: Shell.ID) => boolean
}

export class Service extends Context.Service<Service, Interface>()("@mdevs/mai-Shell") {}
