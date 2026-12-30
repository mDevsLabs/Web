import { ToolDefinition, type ToolCallEvent } from "@mdevs/mai-ai/effect"
import type { CodeMode } from "@mdevs/mai-codemode"
import { RegistrationError, Tool } from "@mdevs/mai-schema/tool"
import { isRecord } from "@mdevs/mai-util/record"
import { Context, type Effect, type Option, Result, SchemaIssue, type Types } from "effect"
import type { Agent } from "../agent.js"
import type { CodeModeAgents } from "../codemode/agents.js"
import type { CodeModeCatalog } from "../codemode/catalog.js"
import { CodeModeTool } from "../codemode/tool.js"
import { PermissionPolicy } from "../permission/policy.js"
import type { SessionMessage } from "../session/message.js"
import type { SessionSchema } from "../session/schema.js"
import type { State } from "../state.js"
import { defaultCodeMode, definition, normalizedName } from "./runtime.js"

export type RegisteredTool = Tool.Info & { readonly id: string }

export interface Editor {
  readonly list: () => readonly RegisteredTool[]
  readonly get: (id: string) => RegisteredTool | undefined
  readonly namespace: (namespace: Tool.Namespace) => void
  readonly add: <
    Input extends Tool.ValueSchema<any> = Tool.ValueSchema<any>,
    Output extends Tool.ValueSchema<any> | undefined = undefined,
    CMInput extends Tool.ValueSchema<any> = Input,
    CMOutput extends Tool.ValueSchema<any> | undefined = Output,
  >(
    tool: Tool.Info<Input, Output, CMInput, CMOutput>,
  ) => void
  readonly update: (id: string, update: (tool: Types.Mutable<Tool.Info>) => void) => void
  readonly remove: (id: string) => void
}

export type Data = {
  tools: Map<string, RegisteredTool>
  // Converted once at registration; schemas cannot change without re-registering the tool.
  definitions: Map<string, ToolDefinition>
  namespaces: Map<string, Tool.Namespace>
  errors: { kind: "tool" | "namespace"; name: string; namespace?: string; error: RegistrationError }[]
}

export interface Policy {
  readonly hidden?: ReadonlySet<string>
  readonly direct?: ReadonlySet<string>
  /** Si défini, seuls les outils présents dans cet ensemble restent visibles (en plus de `hidden` et `policy`). */
  readonly only?: ReadonlySet<string>
}

export interface SnapshotOptions {
  /** How this request runs Code Mode; plain Code Mode by default. */
  readonly mode?: CodeModeTool.Mode
  /** The session's Location and file services, which full Code Mode's `Bun` global acts through. */
  readonly services?: Context.Context<CodeModeTool.Services>
  /** What `mai-code://` fetch sends requests through; gated by the `mai_api` permission. */
  readonly api?: Context.Context<CodeModeTool.Api>
  /** What runs Code Mode's agent() and llm() with `mode.agents`. */
  readonly agents?: CodeModeAgents.Interface
  readonly tools?: Policy
}

export interface Interface extends State.Transformable<Editor> {
  readonly list: () => Effect.Effect<ReadonlyArray<RegisteredTool>>
  readonly codeModeTools: (paths: ReadonlyArray<string>) => Effect.Effect<ReadonlyMap<string, RegisteredTool>>
  readonly snapshot: (policy?: PermissionPolicy.Policy, options?: SnapshotOptions) => Effect.Effect<Snapshot>
  /**
   * Discards a saved Code Mode run a restarted server will not resume, through the execute tool's cancel phase: the
   * work its calls had running is stopped and its snapshot removed. Looks tools up in the whole registry, so it works
   * with full_codemode off and when a request's policy hides execute or an inner durable tool.
   */
  readonly discard: (input: {
    readonly sessionID: SessionSchema.ID
    readonly agent: Agent.ID
    readonly messageID: SessionMessage.ID
    readonly callID: Tool.CallID
    readonly runID: string
  }) => Effect.Effect<void>
  /**
   * Runs a Code Mode program with no model step over only the Code Mode tools named in `tools` (still subject to
   * whole-tool permission filtering and each tool's own executor policy).
   */
  readonly check: (input: CheckInput) => Effect.Effect<CodeMode.Result>
}

export interface CheckInput {
  readonly code: string
  readonly mode?: CodeModeTool.Mode
  readonly tools: ReadonlyArray<string>
  readonly bindings: Readonly<Record<string, CodeMode.DataValue>>
  readonly policy: PermissionPolicy.Policy
  readonly limits: CodeMode.ExecutionLimits
  readonly services?: Context.Context<CodeModeTool.Services>
  readonly context: Omit<Tool.Context, "id" | "tool">
}

/** A call's context before `tool.call` is bound to it. */
export type Call = Omit<Tool.Context, "tool"> & {
  /**
   * A Code Mode call's `tool.execute.before` outcome. A call run again after a suspend skips the hook and runs with
   * what the first run's hook produced.
   */
  readonly before?: CodeModeTool.Before
}

/** A local execution result after hooks and content normalization. */
export interface NormalizedResult extends Tool.Result {
  readonly content: ReadonlyArray<Tool.Content>
}

export interface Snapshot {
  readonly definitions: ReadonlyArray<ToolDefinition>
  readonly codeModeCatalog?: CodeModeCatalog.Inventory
  readonly execute: (input: {
    readonly sessionID: SessionSchema.ID
    readonly agent: Agent.ID
    readonly messageID: SessionMessage.ID
    readonly call: ToolCallEvent
    readonly progress?: (update: Tool.Metadata) => Effect.Effect<void>
    /** Completes when the user asks the call to stop; see `Tool.Context.cancel`. */
    readonly cancel?: Effect.Effect<void>
    /** Surviving request definitions, keyed by the names advertised after session context hooks. */
    readonly definitions?: ReadonlyMap<string, ToolDefinition>
  }) => Effect.Effect<NormalizedResult, Tool.Error>
  /**
   * A restarted server resumes the execute call saved on its running part. None when no snapshot this build can resume
   * is saved for `runID`. The returned effect waits for the script and settles it like a direct call.
   */
  readonly resume?: (input: {
    readonly sessionID: SessionSchema.ID
    readonly agent: Agent.ID
    readonly messageID: SessionMessage.ID
    readonly callID: Tool.CallID
    readonly runID: string
    /** The execute call's input, which its after hook reports when the resumed run settles. */
    readonly input?: unknown
  }) => Effect.Effect<Option.Option<Effect.Effect<NormalizedResult, Tool.Error>>>
}

export class Service extends Context.Service<Service, Interface>()("@mdevs/mai-Tool") {}

// Hooks can replace event.error with a plain Error or object spread, which is not a yieldable Tool.Error.
export function normalizeToolError(error: unknown): Tool.Error {
  if (error instanceof Tool.Error) return error
  if (isRecord(error) && typeof error.message === "string") {
    return new Tool.Error({
      message: error.message,
      ...(error.error === undefined ? {} : { error: error.error }),
      ...(isRecord(error.metadata) ? { metadata: error.metadata } : {}),
    })
  }
  return new Tool.Error({ message: error instanceof globalThis.Error ? error.message : String(error) })
}

export const cloneOptions = (options: Tool.Options | undefined): Tool.Options | undefined =>
  options && {
    ...options,
    ...(isRecord(options.codemode) ? { codemode: { ...options.codemode } } : {}),
  }

/** Store a valid tool under its effective name, or record why it was skipped. */
export function commit(editor: Data, id: string, input: RegisteredTool) {
  // JavaScript plugins may leave out `input` for a tool that takes none.
  const tool = {
    ...input,
    input: input.input === undefined || input.input === null ? {} : input.input,
    options: cloneOptions(input.options),
  }
  const registered = register(id, tool)
  if (Result.isFailure(registered)) {
    editor.errors.push({
      kind: "tool",
      name: tool.name,
      namespace: tool.options?.namespace,
      error: registered.failure,
    })
    return
  }
  editor.tools.set(id, tool)
  editor.definitions.set(id, registered.success)
}

export function* codeModeTools(registered: Data["tools"], paths: ReadonlyArray<string>) {
  for (const path of paths) {
    const tool = registered.get(path.replaceAll(".", "_"))
    if (tool && defaultCodeMode(tool) && CodeModeTool.qualifiedName(tool) === path) yield [path, tool] as const
  }
}

/** Whether the policy leaves Code Mode's `execute` reachable, as `snapshot` decides it. */
export const codeModeAvailable = (policy: PermissionPolicy.Policy) =>
  !PermissionPolicy.isActionDenied(policy, "execute")

export const CATALOG_CACHE_LIMIT = 32

const formatSchemaIssue = SchemaIssue.makeFormatterDefault()

function schemaMakeError(error: unknown) {
  if (error instanceof Error && SchemaIssue.isIssue(error.cause)) return formatSchemaIssue(error.cause)
  return error instanceof Error ? error.message : String(error)
}

const isSchemaValue = (value: unknown) => (typeof value === "object" && value !== null) || typeof value === "function"

function register(id: string, tool: Tool.Info): Result.Result<ToolDefinition, RegistrationError> {
  const namespace = tool.options?.namespace
  if (namespace !== undefined) {
    const error = namespaceError(namespace)
    if (error) return Result.fail(error)
  }
  const name = normalizedName(tool)
  if (!/^[A-Za-z0-9_-]+$/.test(name))
    return Result.fail(new RegistrationError({ name, message: `Invalid tool name: ${name}` }))
  if (!defaultCodeMode(tool) && id === "execute")
    return Result.fail(new RegistrationError({ name: id, message: 'Tool name "execute" is reserved for CodeMode' }))
  // Standard Schema libraries such as ArkType make schemas that are functions.
  if (!isSchemaValue(tool.input))
    return Result.fail(
      new RegistrationError({ name: id, message: `Invalid tool definition ${id}: input must be a schema` }),
    )
  const direct = Result.try({
    try: () => ToolDefinition.make(definition(tool)),
    catch: (error) =>
      new RegistrationError({ name: id, message: `Invalid tool definition ${id}: ${schemaMakeError(error)}` }),
  })
  if (Result.isFailure(direct)) return Result.fail(direct.failure)
  const codemode = tool.options?.codemode
  if (codemode === undefined || typeof codemode === "boolean") return direct
  if (!isRecord(codemode))
    return Result.fail(
      new RegistrationError({
        name: id,
        message: `Invalid tool definition ${id}: options.codemode must be a boolean or object`,
      }),
    )
  if (codemode.idempotent === true && Tool.durablePhases(tool.execute) !== undefined)
    return Result.fail(
      new RegistrationError({
        name: id,
        message: `Invalid tool definition ${id}: a durable execute can't also be idempotent`,
      }),
    )
  if (codemode.input !== undefined && !isSchemaValue(codemode.input))
    return Result.fail(
      new RegistrationError({ name: id, message: `Invalid tool definition ${id}: input must be a schema` }),
    )
  const overridden = Result.try({
    try: () => ToolDefinition.make(definition(tool, true)),
    catch: (error) =>
      new RegistrationError({ name: id, message: `Invalid tool definition ${id}: ${schemaMakeError(error)}` }),
  })
  if (Result.isFailure(overridden)) return Result.fail(overridden.failure)
  return direct
}

export function namespaceError(name: string) {
  if (name.split(".").every((segment) => /^[A-Za-z0-9_-]+$/.test(segment))) return
  return new RegistrationError({ name, message: `Invalid tool namespace: ${JSON.stringify(name)}` })
}
