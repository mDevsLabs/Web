import type { ToolDefinition } from "@mdevs/mai-ai/effect"
import { ToolFailure } from "@mdevs/mai-ai/effect"
import { CodeMode, type Namespace, type Tool } from "@mdevs/mai-codemode"
import {
  CallID,
  type Content,
  type Context as ToolContext,
  Error as ToolError,
  type Info,
  type Metadata,
  type Namespace as ToolNamespace,
  type Result,
} from "@mdevs/mai-schema/tool"
import { Context, type Deferred, Duration, Effect, type Fiber, Option, Schema } from "effect"
import { Environment } from "../../environment/index.js"
import { FileAccess } from "../../file-access.js"
import { FileMutation } from "../../file-mutation.js"
import { FileWrite } from "../../file-write.js"
import { Location } from "../../location.js"
import { Permission } from "../../permission.js"
import { PositiveInt } from "../../schema.js"
import type { SessionSchema } from "../../session/schema.js"
import { toSessionError } from "../../session/to-session-error.js"
import { CodeModeAgents } from "../agents.js"
import type { CodeModeApi } from "../api.js"
import { CodeModeDiffs } from "../diffs.js"
import { CodeModeExecution } from "../execution.js"
import { CodeModeFile } from "../file.js"
import { CodeModeInputBlocks } from "../input-blocks.js"
import type { CodeModeRepl } from "../repl.js"
import type { CodeModeSnapshots } from "../snapshots.js"

export const ExecuteFile = Schema.Struct({
  data: Schema.String,
  mime: Schema.String,
  name: Schema.optionalKey(Schema.String),
})

export const ExecuteCall = Schema.Struct({
  tool: Schema.String,
  status: Schema.Literals(["running", "completed", "error", "interrupted"]),
  input: Schema.optionalKey(Schema.Record(Schema.String, Schema.Json)),
  // The call's own metadata, so the app shows the row as it would the call made directly (an MCP App view, say).
  metadata: Schema.optionalKey(Schema.Record(Schema.String, Schema.Json)),
})

export type ExecuteCall = typeof ExecuteCall.Type

export const ExecuteOutput = Schema.Struct({
  output: Schema.String,
  toolCalls: Schema.Array(ExecuteCall),
  error: Schema.optionalKey(Schema.Literal(true)),
  files: Schema.Array(ExecuteFile),
})

export type CollectedFiles = {
  readonly index: number
  readonly files: Array<typeof ExecuteFile.Type>
}

export type Node<T> = {
  tool?: T
  namespace?: ToolNamespace
  readonly children: Map<string, Node<T>>
}

export type ToolNode = Node<Tool.Tool<Run>>

export type Tools = {
  [name: string]: Tool.Tool<Run> | Namespace.Namespace<Run> | Tools
}

/**
 * Runs a durable tool's phases through the registry, which applies the same input handling, permission state and
 * plugin hooks as a direct call: `start` begins the work and returns its JSON data, `wait` settles it, and
 * `cancel` stops it on a real abort.
 */
export type Durable = {
  readonly start: (
    name: string,
    tool: Info,
    input: unknown,
    context: ToolContext,
  ) => Effect.Effect<Schema.Json, unknown>
  readonly wait: (name: string, tool: Info, data: Schema.Json, context: ToolContext) => Effect.Effect<Result, unknown>
  readonly cancel: (name: string, tool: Info, data: Schema.Json, context: ToolContext) => Effect.Effect<void, unknown>
}

// What a runtime needs from a durable tool call; each phase gets the call's context from the execute call.
export type DurablePhases = {
  readonly start: (name: string, tool: Info, input: unknown, key: string) => Effect.Effect<Schema.Json, unknown>
  readonly wait: (name: string, tool: Info, data: Schema.Json, key: string) => Effect.Effect<unknown, unknown>
  readonly cancel: (name: string, tool: Info, data: Schema.Json) => Effect.Effect<void, unknown>
}

/**
 * What a Code Mode call's `tool.execute.before` produced. A call run again after a suspend reuses it, so the hook
 * fires once and the re-run runs with the tool and input the first run's hook produced.
 */
export type Before = {
  /** On a re-run: the tool the before hook selected and the input it produced. */
  readonly recorded?: { readonly tool: string; readonly input: unknown }
  /** Saves this run's before-hook outcome for a re-run on resume. */
  readonly record: (tool: string, input: unknown) => void
}

// Per-execution parts of a runtime shared by every execution against the same inventory.
export class Run extends Context.Service<
  Run,
  {
    readonly executeTool: (
      name: string,
      tool: Info,
      input: unknown,
      context: Tool.ToolContext,
    ) => Effect.Effect<unknown, unknown>
    readonly durable?: DurablePhases
    readonly hooks: CodeMode.Hooks
    readonly offers: (id: string) => boolean
  }
>()("@mdevs/mai-CodeModeTool/Run") {}

/** The `execute` call a script's tool calls run under. */
export const Parent = Context.Reference<CallID | undefined>("@mdevs/mai-CodeModeTool/Parent", {
  defaultValue: () => undefined,
})

/** Per-execution override for offered direct tools (e.g. post-hook `input.definitions`). */
export const DirectOffers = Context.Reference<((id: string) => boolean) | undefined>(
  "@mdevs/mai-CodeModeTool/DirectOffers",
  { defaultValue: () => undefined },
)

/**
 * How a request runs Code Mode, decided once by its caller: `full` (`full_codemode`) adds the `file` global
 * and the `timeout` and `background` inputs, `agents` (`codemode_agents`) adds agent() and llm().
 */
export type Mode = {
  readonly full: boolean
  readonly agents: boolean
  readonly repl?: boolean
  readonly subagent?: boolean
}

export const plain: Mode = { full: false, agents: false }

type Prepared =
  | { readonly ok: true; readonly script: CodeMode.Script; readonly inputs: Record<string, string> | undefined }
  | { readonly ok: false; readonly error: CodeMode.Diagnostic }

/** The program `code` runs, its input blocks taken out and the rest compiled, or why it can't start. */
export function prepare(code: string): Prepared {
  return prepareSource(CodeModeInputBlocks.parse(code))
}

export function prepareSource(blocks: CodeModeInputBlocks.Parsed): Prepared {
  if (!blocks.ok) return blocks
  const compiled = CodeMode.compile(blocks.code)
  if (!compiled.ok) return { ok: false, error: CodeModeInputBlocks.explain(blocks, compiled.error) }
  return { ok: true, script: compiled.value, inputs: blocks.inputs }
}

export function bindings(
  sessionID: SessionSchema.ID,
  inputs: Record<string, string> | undefined,
  extra?: Readonly<Record<string, CodeMode.DataValue>>,
) {
  return { ...extra, sessionID, ...(inputs && { inputs }) }
}

/** The session's Location and file services, which a run with the `file` global acts through. */
export type Services = Location.Service | CodeModeFile.Services

/** Those services alone, so a run they are given to keeps its own scope and the rest of its context. */
export const services: Effect.Effect<Context.Context<Services>, never, Services> = Effect.gen(function* () {
  const context = yield* Effect.context<Services>()
  const picked = Context.pick(Location.Service, FileAccess.Service, FileMutation.Service, FileWrite.Service)(context)
  const environment = yield* Effect.serviceOption(Environment.Service)
  return Option.isSome(environment) ? Context.add(picked, Environment.Service, environment.value) : picked
})

/** What `mai-code://` fetch acts through: this process's mAI Code API and the session's Location. */
export type Api = CodeModeApi.Service | Location.Service

export type Inventory = {
  readonly tools: ReadonlyMap<string, Info>
  readonly registry?: ReadonlyMap<string, Info>
  readonly namespaces?: ReadonlyMap<string, ToolNamespace>
  /** Each tool's registered direct definition, by registry ID. */
  readonly definitions?: ReadonlyMap<string, ToolDefinition>
}

export const executionServices = (
  context: ToolContext,
  permission: Permission.Interface,
  mode: Mode,
  services?: Context.Context<Services>,
  api?: Context.Context<Api>,
  agents?: CodeModeAgents.Interface,
  runID?: string,
  track?: CodeModeExecution.Track,
) =>
  Effect.map(Effect.abortSignal, (signal) =>
    Context.add(
      Context.merge(
        // Plain Code Mode still exposes mai-code:// fetch, which checks external_directory via FileAccess.
        mode.full
          ? (services ?? Context.empty())
          : services && api
            ? Context.pick(FileAccess.Service)(services)
            : Context.empty(),
        api ?? Context.empty(),
      ),
      CodeModeAgents.Service,
      (mode.agents && agents) || CodeModeAgents.unavailable,
    ).pipe(
      Context.add(CodeModeExecution.Service, {
        ...context,
        signal,
        ...(runID === undefined ? {} : { runID }),
        ...(track === undefined ? {} : { track }),
      }),
      Context.add(Permission.Service, permission),
    ),
  )

export const DEFAULT_TIMEOUT_MS = 2 * 60 * 1_000
export const MAX_TIMEOUT_MS = 10 * 60 * 1_000

/** Formats an `execute` foreground wait in milliseconds for tool copy and background receipts. */
export const formatTimeout = (ms: number) =>
  ms % 60_000 === 0 ? `${ms / 60_000} minute${ms === 60_000 ? "" : "s"}` : `${ms / 1000} seconds`

// Invariant model-facing guidance; the changing tool catalog is delivered through Instructions. With `full_codemode`,
// the runtime also has the `file(path)` global (and deprecated `Bun` kept silently for compatibility). Without
// `fetch`, the policy denies every `webfetch`, so HTTP isn't offered.
export const description = (full: boolean, repl: boolean, fetch: boolean) =>
  [
    full
      ? `Run JavaScript in a confined Code Mode runtime to work with files and data, script tool calls${fetch ? " and HTTP requests" : ""}, and compose results.`
      : `Run JavaScript in a confined Code Mode runtime to script tool calls${fetch ? " and HTTP requests" : ""} and compose their results.`,
    "Send plain JavaScript exactly as written: no code fence, JSON or other wrapper.",
    "The `sessionID` global is the calling session's ID.",
    repl
      ? "Persistent REPL: top-level variables, functions and classes persist across calls (redeclarable, no `globalThis` needed).\nReturned values and logs enter conversation context; variables stay in the REPL. Keep intermediate results in variables, process them programmatically, and return only what you need for the next decision. Inspect stored results in subsequent calls instead of repeating work."
      : "Each call is a fresh program; nothing carries over from earlier calls.",
    full
      ? fetch
        ? "Use `fetch` for HTTP requests, and `file(path)` instead of Node's `fs`. Imports and timers (`setTimeout`, sleep) aren't available; all other external access goes through `tools`."
        : "HTTP `fetch` is denied by permission policy. Use `file(path)` instead of Node's `fs`. Imports and timers (`setTimeout`, sleep) aren't available; all other external access goes through `tools`."
      : fetch
        ? "Use `fetch` for HTTP requests. Imports, direct filesystem access, and timers (`setTimeout`, sleep) aren't available; all other external access goes through `tools`."
        : "HTTP `fetch` is denied by permission policy. Imports, direct filesystem access, and timers (`setTimeout`, sleep) aren't available; all other external access goes through `tools`.",
    'Inside `execute`, call only tools listed in the Code Mode catalog instructions or returned by `search`, via `tools` with their exact paths and signatures; ignore tools shown outside that catalog, which this runtime lacks. Don\'t infer or normalize names; keep bracket notation like `tools.<namespace>["tool-name"](input)`.',
    "Prefer an explicit `return`; if omitted, the final top-level expression becomes the result.",
    "Await every call whose completion matters; pending calls are interrupted when the script ends. Do as much as you can in one script: independent calls together with `Promise.allSettled`, dependent steps in order.",
    ...(full
      ? [
          `If a script is still running after its timeout (${formatTimeout(DEFAULT_TIMEOUT_MS)} by default), it moves to the background and keeps going; \`background: true\` starts it there. You will be notified when it finishes. Don't poll, sleep, or run it again.`,
          // Only described with full Code Mode, where scripts pass multi-line text to calls.
          `Put any multi-line text (a file body, patch, replacement, or command) in an input block at the top of \`code\` and read it as \`inputs.<name>\`. Nothing inside needs escaping. Pick a tag absent from the text and close with a line of just that tag, not a comment; for a trailing newline, leave an empty line before it.${repl ? " Input blocks only exist for the call that defines them and do not carry over." : ""}`,
          "// @input: readme <<'END'",
          "Run `npm run ${task}` from C:\\work\\app",
          "END",
          'await tools.write({ path: "README.md", content: inputs.readme })',
          "A multi-line command works the same way: `tools.shell({ command: inputs.cmd })`.",
        ]
      : []),
  ].join("\n")

// Mirrors the shell tool's `timeout` and `background`; only with `full_codemode`, where every script runs as a job.
export const FullInput = Schema.Struct({
  ...CodeMode.Input.fields,
  timeout: Schema.optionalKey(PositiveInt).annotate({
    description: `Optional time in milliseconds to wait for the script before moving it to the background. Defaults to ${DEFAULT_TIMEOUT_MS} and is capped at ${MAX_TIMEOUT_MS} (10 minutes). The script keeps running in the background after that; it is never stopped. With \`background: true\` the call returns immediately instead.`,
  }),
  background: Schema.optionalKey(Schema.Boolean).annotate({
    description:
      "Start the script in the background and return its job ID at once, for work you don't need to wait on.",
  }),
})

export type RunServices = Run | CodeModeExecution.Service | Permission.Service | CodeModeAgents.Service

export type Settled = { output: typeof ExecuteOutput.Type; content: Array<Content>; metadata: Metadata }

/**
 * An execute call's run in this process, by run ID: live from its start until it is waited on, cancelled or
 * suspended, then saved while its snapshot waits for a wait or a failed handoff.
 */
export type LiveRun = {
  readonly status: "live"
  readonly sessionID: SessionSchema.ID
  /** Whether this run has full Code Mode, the only mode a planned handoff saves. */
  readonly full: boolean
  /** Cancels this run through the execute call's own path, after it leaves this process. */
  readonly cancel: Effect.Effect<void>
  readonly program: CodeMode.Program<RunServices, unknown>
  readonly repl?: CodeModeRepl.Interface
  // Undefined once the run was suspended.
  readonly fiber: Fiber.Fiber<Settled | undefined, Error>
  readonly state: () => RunState
  /** Set while a suspend saves the run; done once the save ended, whether or not it wrote a snapshot. */
  saving?: Deferred.Deferred<void>
}

/** A run whose snapshot was written for the next server, kept so a failed handoff can still cancel it. */
export type SavedRun = {
  readonly status: "saved"
  readonly sessionID: SessionSchema.ID
  /** Discards it: stops the work its calls still had in flight and removes its snapshot. */
  readonly cancel: Effect.Effect<void>
  /** A job waiting for a failed handoff to release it; see `parkSaved`. */
  release?: Deferred.Deferred<void>
}

export type RunEntry = LiveRun | SavedRun

export const RunState = Schema.Struct({
  toolCalls: Schema.Array(ExecuteCall),
  // Each call's row by its key, so a call resumed after a suspend settles the row it had.
  rows: Schema.Record(Schema.String, Schema.Number),
  files: Schema.Array(Schema.Struct({ index: Schema.Number, files: Schema.Array(ExecuteFile) })),
  callIndex: Schema.Number,
  // Each durable call's output-file index, input, name and started work, taken when it starts. A run no process can
  // resume cancels the work whose start returned data.
  durable: Schema.Record(
    Schema.String,
    Schema.Struct({
      index: Schema.Number,
      input: Schema.Json,
      name: Schema.String,
      data: Schema.optionalKey(Schema.Json),
    }),
  ),
  // Each unsettled call's before-hook outcome by its key, so an idempotent call run again on resume fires the hook once.
  before: Schema.Record(Schema.String, Schema.Struct({ callID: CallID, tool: Schema.String, input: Schema.Json })),
  diffs: CodeModeDiffs.State,
})
export type RunState = typeof RunState.Type
export const decodeRunState = Schema.decodeUnknownOption(RunState)

export const RunData = Schema.Struct({
  runID: Schema.String,
  // A script that didn't compile has no run to wait on: start returns its error result in the data itself.
  failed: Schema.optionalKey(Schema.String),
})
export type RunData = typeof RunData.Type

/**
 * The format of the run state saved beside a snapshot. Bump it on any change to the data a saved run holds: `RunState`
 * and the calls it records, `agent()`'s `AgentData`, any durable tool's start data, what a durable wait or cancel
 * expects to receive, or what the extensions expect on resume. psychoscript pins the program bytes to the engine build
 * that wrote them and refuses another's with a `SnapshotError`, so no mAI Code version check is needed and a run saved
 * before an update resumes after it. It does not pin mAI Code's host data: without a bump, old snapshots resume with
 * stale data. On the update that bumps it, the new build still cancels the old run's in-flight durable work by passing
 * the old saved data to the new cancel (when the old `RunState` still decodes), so cancel must accept the previous
 * shape; its errors are ignored, so the work could be left running.
 */
export const RUN_STATE_FORMAT = "run-state/1"

/** The handoff's save pass gets one attempt per run and stays inside the client's request budget. */
export const SUSPEND_BUDGET = Duration.millis(1_500)

export const lost = (runID: string) =>
  new ToolError({
    message: `Script ${runID} was lost: its saved state is gone or can't be resumed by this mAI Code build.`,
  })

/** A saved run this build can resume. */
export type Resumable = {
  readonly saved: CodeModeSnapshots.Saved
  readonly state: RunState
}

// A nested call runs as the execute call's child. The program sees the same failure text the model gets for a
// direct call.
export const nestedCall = <A, E>(parentID: CallID, effect: Effect.Effect<A, E>) =>
  effect.pipe(
    Effect.provideService(Parent, parentID),
    Effect.mapError((error) => new ToolFailure({ message: toSessionError(error).message, error })),
  )

// A durable tool's phases as nested calls of the execute call `context` runs under (already marked `codemode`).
export const nestedPhases = (durable: Durable, context: ToolContext) => ({
  start: (name: string, tool: Info, input: unknown) =>
    nestedCall(context.id, durable.start(name, tool, input, context)),
  wait: (name: string, tool: Info, data: Schema.Json) =>
    nestedCall(context.id, durable.wait(name, tool, data, context)),
  cancel: (name: string, tool: Info, data: Schema.Json) =>
    durable.cancel(name, tool, data, context).pipe(Effect.provideService(Parent, context.id)),
})
