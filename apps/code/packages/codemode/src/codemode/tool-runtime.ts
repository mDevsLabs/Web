import { Cause, Effect, Exit, Formatter } from "effect"
import { Host, HostFailure, type Json, type Run } from "psychoscript/effect"
import { ToolError, toolError } from "./tool-error.js"
import { decodeInput as decodeToolInput, decodeOutput as decodeToolOutput, stringParameter } from "./tool-schema.js"
import { type Durable, type ExecuteFn, type Tool, type ToolContext } from "./tool.js"
import {
  canonicalSegments,
  lookup,
  makeSearchTool,
  missError,
  namespaceKeys,
  prepare,
  searchSignature,
  toolExpression,
  toolRuntimeError,
  type Prepared,
  type ToolDescription,
} from "./tool-runtime/search.js"

export { prepare, searchSignature, toolExpression, type ToolDescription }

export type Services<T> = ServicesOf<T, []>

type ServicesOf<T, Depth extends ReadonlyArray<unknown>> = Depth["length"] extends 8
  ? never
  : T extends Tool<infer R>
    ? R
    : T extends object
      ? string extends keyof T
        ? ServicesOf<T[string], [...Depth, unknown]>
        : ServicesOf<T[keyof T], [...Depth, unknown]>
      : never

export type ToolCall = {
  readonly name: string
}

/** A tool resolved outside the visible tree (omitted from `catalog`, `search()`, and `Object.keys(tools)`). */
export type Unlisted<R = never> = {
  readonly tool: Tool<R>
  /** When false, fails like an unknown path before decode, count, or hooks. */
  readonly offered?: Effect.Effect<boolean, never, R>
}

/** A tool call the program is making, with its decoded input. */
export type ToolInvocation = {
  readonly name: string
  readonly input: unknown
  /** The call's idempotency key, `<runId>:<callId>`: the same at every hook, and across a suspended run's resumes. */
  readonly key: string
}

/**
 * A call the program is making to an extension global or module function, with its arguments. A module function is
 * named by its path from the module, such as `fs.readFile`.
 */
export type ExtensionInvocation = {
  readonly extension: string
  readonly name: string
  readonly args: ReadonlyArray<unknown>
  /** The call's key, `<runId>:<callId>`: the same at both hooks, and across a suspended run's resumes. */
  readonly key: string
}

/** How a call ended; `after` hooks observe it and cannot change it. */
export type CallResult =
  | { readonly status: "success"; readonly value: unknown }
  | { readonly status: "failure"; readonly error: unknown }
  | { readonly status: "interrupted" }

/** An interrupt is a call being stopped; anything else is a failure. */
const causeResult = (cause: Cause.Cause<unknown>): CallResult =>
  Cause.hasInterruptsOnly(cause) ? { status: "interrupted" } : { status: "failure", error: Cause.squash(cause) }

/** Hooks around every call the program makes into the host. A failing `before` denies the call. */
export type Hooks<R = never> = {
  readonly "tool.before"?: ((call: ToolInvocation) => Effect.Effect<void, unknown, R>) | undefined
  readonly "tool.after"?: ((call: ToolInvocation, result: CallResult) => Effect.Effect<void, never, R>) | undefined
  readonly "extension.before"?: ((call: ExtensionInvocation) => Effect.Effect<void, unknown, R>) | undefined
  readonly "extension.after"?:
    | ((call: ExtensionInvocation, result: CallResult) => Effect.Effect<void, never, R>)
    | undefined
}

/** Runs `before`, then `run`, then `after` with how it ended, including when interrupted (unless `detaching`). */
const hooked = <Call, A, R>(
  call: Call,
  before: ((call: Call) => Effect.Effect<void, unknown, R>) | undefined,
  after: ((call: Call, result: CallResult) => Effect.Effect<void, never, R>) | undefined,
  run: Effect.Effect<A, unknown, R>,
  detaching?: () => boolean,
): Effect.Effect<A, unknown, R> => {
  const observed =
    after === undefined
      ? run
      : Effect.onExit(run, (exit) => {
          if (detaching?.()) return Effect.void
          if (Exit.isSuccess(exit)) return after(call, { status: "success", value: exit.value })
          return after(call, causeResult(exit.cause))
        })
  return before === undefined ? observed : Effect.andThen(before(call), observed)
}

// A ToolError (a tool's failure, or a hook's) is reported as `ToolFailure`.
const diagnosed = <A, R>(effect: Effect.Effect<A, unknown, R>) =>
  Effect.mapError(effect, (error) =>
    error instanceof ToolError ? new HostFailure("ToolFailure", error.message) : error,
  )

/**
 * What a run keeps in `run.metadata`: its tool-call budget, the calls admitted so far, by key, and the keys of the
 * calls whose `before` hook finished, so an idempotent call run again on resume doesn't fire it twice.
 */
type State = {
  readonly maxToolCalls: number | null
  readonly calls: Array<{ readonly name: string; readonly key: string }>
  before?: Array<string>
}

const runOfKey = (key: string): string | undefined => {
  const index = key.lastIndexOf(":")
  return index >= 0 ? key.slice(0, index) : undefined
}

/**
 * Indexes over a run's `calls` and `before` arrays, built lazily so `run.metadata` keeps its saved shape. Entries are
 * only appended through `recordCall` and `recordBefore`; any other change (`takeToolCalls`, `retainRuns`, a restored
 * snapshot) only removes entries or replaces the array, so a length mismatch means the index must be rebuilt.
 */
type CallIndex = { length: number; readonly keys: Set<string>; readonly perRun: Map<string | undefined, number> }
const callIndexes = new WeakMap<State["calls"], CallIndex>()
const beforeIndexes = new WeakMap<Array<string>, { length: number; readonly keys: Set<string> }>()

const indexCalls = (calls: State["calls"]): CallIndex => {
  const cached = callIndexes.get(calls)
  if (cached?.length === calls.length) return cached
  const index: CallIndex = { length: calls.length, keys: new Set(), perRun: new Map() }
  for (const call of calls) countCall(index, call.key)
  callIndexes.set(calls, index)
  return index
}

const countCall = (index: CallIndex, key: string) => {
  index.keys.add(key)
  const run = runOfKey(key)
  index.perRun.set(run, (index.perRun.get(run) ?? 0) + 1)
}

const recordCall = (calls: State["calls"], name: string, key: string) => {
  const index = indexCalls(calls)
  calls.push({ name, key })
  countCall(index, key)
  index.length = calls.length
}

const indexBefore = (before: Array<string>) => {
  const cached = beforeIndexes.get(before)
  if (cached?.length === before.length) return cached
  const index = { length: before.length, keys: new Set(before) }
  beforeIndexes.set(before, index)
  return index
}

const recordBefore = (state: State, key: string) => {
  const before = (state.before ??= [])
  const index = indexBefore(before)
  before.push(key)
  index.keys.add(key)
  index.length = before.length
}

/**
 * Fires a call's `before` once per logical call: skipped when the call's key already finished its `before` in this
 * run, as an idempotent call run again on resume has. The key is recorded only once `before` succeeds, so a `before`
 * that didn't finish fires again.
 */
export const beforeOnce = <Call, R>(
  run: Run,
  key: string,
  before: ((call: Call) => Effect.Effect<void, unknown, R>) | undefined,
): ((call: Call) => Effect.Effect<void, unknown, R>) | undefined => {
  if (before === undefined) return undefined
  return (call) =>
    Effect.suspend(() => {
      const state = run.metadata as unknown as State | null
      if (state?.before !== undefined && indexBefore(state.before).keys.has(key)) return Effect.void
      return Effect.tap(before(call), () =>
        Effect.sync(() => {
          const saved = run.metadata as unknown as State | null
          if (saved === null) return
          recordBefore(saved, key)
        }),
      )
    })
}

/** The tool calls a run admitted, from its `run.metadata`. When `runId` is given, filters to keys owned by `runId`. */
export const toolCalls = (metadata: Json, runId?: string): Array<ToolCall> => {
  if (metadata === null) return []
  const state = metadata as unknown as State
  const items = runId === undefined ? state.calls : state.calls.filter((call) => runOfKey(call.key) === runId)
  return items.map((call) => ({ name: call.name }))
}

/** Reads `runId`'s admitted tool calls and drops its entries from shared session `run.metadata`. */
export const takeToolCalls = (metadata: Json, runId: string): Array<ToolCall> => {
  if (metadata === null) return []
  const state = metadata as unknown as State
  const matched: Array<ToolCall> = []
  const kept: Array<{ readonly name: string; readonly key: string }> = []
  for (const call of state.calls) {
    if (runOfKey(call.key) === runId) matched.push({ name: call.name })
    else kept.push(call)
  }
  state.calls.length = 0
  state.calls.push(...kept)
  if (state.before !== undefined) {
    const remaining = state.before.filter((key) => runOfKey(key) !== runId)
    if (remaining.length === 0) delete state.before
    else state.before = remaining
  }
  return matched
}

/** Keeps only `calls` and `before` entries whose key prefix is in `activeRunIds`. */
export const retainRuns = (metadata: Json, activeRunIds: ReadonlySet<string>): void => {
  if (metadata === null) return
  const state = metadata as unknown as State
  const kept = state.calls.filter((call) => {
    const owner = runOfKey(call.key)
    return owner !== undefined && activeRunIds.has(owner)
  })
  state.calls.length = 0
  state.calls.push(...kept)
  if (state.before !== undefined) {
    const remaining = state.before.filter((key) => {
      const owner = runOfKey(key)
      return owner !== undefined && activeRunIds.has(owner)
    })
    if (remaining.length === 0) delete state.before
    else state.before = remaining
  }
}

/**
 * The `tools` and `search` globals of one run, over tools prepared once for the runtime. The run's budget and its
 * admitted calls live in `run.metadata`, so a resumed run goes on counting where it was saved. Arguments arrive as
 * host values and are converted to JSON here; results leave as JSON.
 */
export const globals = <R>(
  prepared: Prepared<R>,
  hooks: Hooks<R>,
  run: Run,
  maxToolCalls: number | undefined,
  unlisted?: (path: string) => Unlisted<R> | undefined,
): { readonly tools: Host.Namespace<R>; readonly search: Host.Fn<R> } => {
  const state = (run.metadata ??= { maxToolCalls: maxToolCalls ?? null, calls: [] }) as unknown as State
  const runState = run
  // The input of each durable call started in this runtime, for `tool.after` once it ends.
  const invocations = new Map<string, ToolInvocation>()
  const root = prepared.root

  // Counts a call against `maxToolCalls` per logical runId so concurrent session cells keep separate budgets.
  const admit = (name: string, key: string, idempotent: boolean): void => {
    const index = indexCalls(state.calls)
    if (idempotent && index.keys.has(key)) return
    const owner = runOfKey(key) ?? runState.id
    if (state.maxToolCalls !== null) {
      if ((index.perRun.get(owner) ?? 0) >= state.maxToolCalls) {
        throw toolRuntimeError(
          "ToolCallLimitExceeded",
          `Execution exceeded its tool-call limit of ${state.maxToolCalls}.`,
        )
      }
    }
    recordCall(state.calls, name, key)
  }

  // A call's arguments as the tool's decoded input; throws the failure the call fails with.
  const decode = (name: string, tool: Tool<R>, args: ReadonlyArray<unknown>): unknown => {
    const json = args.map(toJson)
    const normalized = json.length === 0 ? [{}] : json
    if (normalized.length !== 1)
      throw toolRuntimeError("InvalidToolInput", `Tool '${name}' expects at most one input object.`)
    const input = normalized[0]
    const field = typeof input === "string" ? stringParameter(tool)?.name : undefined
    try {
      return decodeToolInput(tool, field === undefined ? input : { [field]: input })
    } catch (cause) {
      throw toolRuntimeError(
        "InvalidToolInput",
        `Invalid input for tool '${name}': ${String(cause)}`,
        name === "search"
          ? ['Pass search a query string or an object, such as search("issues") or search({ namespace: "github" }).']
          : ["The signature may have changed. Use search to get the current signature."],
      )
    }
  }

  // A tool's own failure becomes a ToolError; interruption passes through.
  const failure = <A>(effect: Effect.Effect<A, unknown, R>) =>
    effect.pipe(
      Effect.catchCause((cause) => {
        if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt
        return Effect.fail(
          toolError(
            Cause.prettyErrors(cause)
              .map((error) => (error.cause ? Formatter.format(error) : error.message || error.name))
              .join("\n"),
          ),
        )
      }),
    )

  // The same round trip a tool result would take through text: exact JSON.stringify semantics.
  const output = (name: string, tool: Tool<R>, raw: unknown) =>
    Effect.try({
      try: (): Json | undefined => {
        const text = JSON.stringify(decodeToolOutput(tool, raw))
        return text === undefined ? undefined : JSON.parse(text)
      },
      catch: (cause) => toolRuntimeError("InvalidToolOutput", `Invalid output from tool '${name}': ${cause}`),
    })

  const gated =
    (offered?: Effect.Effect<boolean, never, R>, unknown?: () => HostFailure) =>
    <A>(effect: Effect.Effect<A, unknown, R>): Effect.Effect<A, unknown, R> =>
      offered === undefined ? effect : Effect.flatMap(offered, (ok) => (ok ? effect : Effect.fail(unknown!())))

  const executeTool = (
    name: string,
    tool: Tool<R>,
    run: ExecuteFn<unknown, unknown, R>,
    args: ReadonlyArray<unknown>,
    call: Host.Call,
    idempotent: boolean,
    offered?: Effect.Effect<boolean, never, R>,
    unknown?: () => HostFailure,
  ) =>
    diagnosed(
      Effect.suspend(() => {
        const key = call.key
        // An idempotent call the run admitted before a suspend is the same call running again.
        const again = idempotent && indexCalls(state.calls).keys.has(key)
        let input: unknown
        try {
          input = decode(name, tool, args)
          admit(name, key, idempotent)
        } catch (error) {
          return Effect.fail(error)
        }
        return hooked(
          { name, input, key },
          beforeOnce(runState, key, hooks["tool.before"]),
          hooks["tool.after"],
          Effect.flatMap(
            failure(Effect.suspend(() => run(input, { key, again, suspending: call.suspending, idempotent }))),
            (raw) => output(name, tool, raw),
          ),
          call.suspending,
        )
      }).pipe(gated(offered, unknown)),
    )

  const durableFn = (
    name: string,
    tool: Tool<R>,
    durable: Durable<unknown, unknown, R>,
    offered?: Effect.Effect<boolean, never, R>,
    unknown?: () => HostFailure,
  ) =>
    Host.durableFn<Json, R>({
      start: (args, call) => {
        // The data start returned, as soon as it exists: an interrupt before psychoscript saves it leaves the call
        // running with nothing that will wait on or cancel it, since psychoscript only cancels calls that started.
        let data: Json | undefined
        return diagnosed(
          Effect.gen(function* () {
            const key = call.key
            const input = yield* Effect.try({ try: () => decode(name, tool, args), catch: (error) => error })
            yield* Effect.try({ try: () => admit(name, key, false), catch: (error) => error })
            const invocation: ToolInvocation = { name, input, key }
            invocations.set(key, invocation)
            const before = hooks["tool.before"]
            const after = hooks["tool.after"]
            const started = failure(Effect.suspend(() => durable.start(input, { key }))).pipe(
              Effect.flatMap((raw) =>
                Effect.try({
                  try: (): Json => {
                    const text = JSON.stringify(raw)
                    const normalized: Json = text === undefined ? null : JSON.parse(text)
                    data = normalized
                    return normalized
                  },
                  catch: (cause) =>
                    toolRuntimeError("InvalidToolOutput", `Invalid start data from tool '${name}': ${cause}`),
                }),
              ),
            )
            const observed =
              after === undefined
                ? started
                : Effect.onError(started, (cause) => {
                    invocations.delete(key)
                    return after(invocation, causeResult(cause))
                  })
            return yield* before === undefined ? observed : Effect.andThen(before(invocation), observed)
          }).pipe(gated(offered, unknown)),
        ).pipe(
          Effect.onExit((exit) => {
            // A suspend detaches the call and its work is waited on at resume; only a real abort stops it here.
            if (data === undefined || call.suspending() || Exit.isSuccess(exit)) return Effect.void
            if (!Cause.hasInterruptsOnly(exit.cause)) return Effect.void
            return Effect.ignoreCause(
              failure((durable.cancel as (data: Json) => Effect.Effect<void, unknown, R>)(data)),
            )
          }),
        )
      },
      wait: (data, call) => {
        const key = call.key
        const wait = durable.wait as (data: Json, context: ToolContext) => Effect.Effect<unknown, unknown, R>
        const after = hooks["tool.after"]
        const waited = Effect.gen(function* () {
          const raw = yield* failure(Effect.suspend(() => wait(data, { key })))
          return yield* output(name, tool, raw)
        })
        if (after === undefined) return diagnosed(waited)
        const known = invocations.get(key)
        const invocation =
          known !== undefined
            ? Effect.succeed(known)
            : Effect.try({
                try: (): ToolInvocation => ({ name, input: decode(name, tool, call.args), key }),
                catch: (error) => error,
              })
        return diagnosed(
          Effect.flatMap(invocation, (invocation) =>
            Effect.onExit(waited, (exit) => {
              if (call.suspending()) return Effect.void
              invocations.delete(key)
              if (Exit.isSuccess(exit)) return after(invocation, { status: "success", value: exit.value })
              return after(invocation, causeResult(exit.cause))
            }),
          ),
        )
      },
      cancel: (data) => diagnosed(failure((durable.cancel as (data: Json) => Effect.Effect<void, unknown, R>)(data))),
    })

  // Each canonical path's host function, made once per run when it is first called.
  const functions = new Map<string, Host.Fn<R> | Host.DurableFn<R>>()
  const toolFunction = (
    name: string,
    tool: Tool<R>,
    offered?: Effect.Effect<boolean, never, R>,
    unknown?: () => HostFailure,
  ): Host.Fn<R> | Host.DurableFn<R> => {
    const known = functions.get(name)
    if (known !== undefined) return known
    const execute = tool.execute
    const made =
      "_tag" in execute && execute._tag === "CodeModeDurable"
        ? durableFn(name, tool, execute, offered, unknown)
        : Host.fn(
            (args, call) =>
              executeTool(
                name,
                tool,
                "_tag" in execute ? execute.execute : execute,
                args,
                call,
                "_tag" in execute && execute._tag === "CodeModeIdempotent",
                offered,
                unknown,
              ),
            { type: "async", idempotent: "_tag" in execute && execute._tag === "CodeModeIdempotent" },
          )
    functions.set(name, made as Host.Fn<R> | Host.DurableFn<R>)
    return made as Host.Fn<R> | Host.DurableFn<R>
  }

  // `search("notes")` is shorthand for `search({ query: "notes" })`.
  let searchTool: Tool | undefined
  const searchCall = (args: ReadonlyArray<unknown>, call: Host.Call) => {
    const tool = (searchTool ??= makeSearchTool(prepared.searchIndex))
    return executeTool(
      "search",
      tool,
      tool.execute as ExecuteFn<unknown, unknown, R>,
      typeof args[0] === "string" ? [{ query: args[0] }, ...args.slice(1)] : args,
      call,
      false,
    )
  }
  const search = Host.fn(searchCall, { type: "sync-thenable" })
  // Models often write `tools.search(...)` for the bare `search(...)`; it is honored unless a tool owns that path.
  const searchAlias = Host.fn(searchCall, { type: "async" })

  return {
    tools: Host.namespace<R>({
      keys: (path) => namespaceKeys(root, path),
      resolve: (path) => {
        const segments = canonicalSegments(path)
        const canonical = segments.join(".")
        const node = lookup(root, segments)
        if (node?.tool !== undefined) return toolFunction(canonical, node.tool)
        if (segments.length === 1 && segments[0] === "search" && node === undefined) return searchAlias as Host.Fn<R>
        const extra = unlisted?.(canonical)
        if (extra !== undefined) {
          return toolFunction(canonical, extra.tool, extra.offered, () => missError(root, segments, prepared))
        }
        // Tools are async, so a call to a missing one rejects its promise rather than throwing at the call.
        return Host.fn(() => Effect.fail(missError(root, segments, prepared)), { type: "async" })
      },
    }),
    search: search as Host.Fn<R>,
  }
}

/**
 * A tool argument as JSON, as `JSON.stringify` would give it, with a few departures so a mistake is not a silent `{}`:
 * an Error gives its name, message, and own fields, a Set its items, a URLSearchParams its query string, and
 * binary values ask to be encoded first. A `__proto__` key is dropped.
 */
const toJson = (value: unknown): Json | undefined => {
  if (value === undefined || typeof value === "function") return undefined
  if (value === null || typeof value === "string" || typeof value === "boolean") return value
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value !== "object") return undefined
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString() : null
  if (value instanceof URL) return value.href
  if (value instanceof URLSearchParams) return value.toString()
  if (value instanceof Headers) return Object.fromEntries(value)
  if (value instanceof ArrayBuffer) {
    throw new HostFailure(
      "InvalidDataValue",
      "An ArrayBuffer cannot cross to a tool; pass text instead, e.g. `new TextDecoder().decode(buffer)` or `new Uint8Array(buffer).toBase64()`.",
    )
  }
  if (value instanceof Uint8Array) {
    throw new HostFailure(
      "InvalidDataValue",
      "A Uint8Array cannot cross to a tool; pass text instead, e.g. `new TextDecoder().decode(bytes)` or `bytes.toBase64()`.",
    )
  }
  if (ArrayBuffer.isView(value)) {
    const kind = value.constructor.name || "TypedArray"
    const article = /^[AEIO]/.test(kind) ? "An" : "A"
    throw new HostFailure(
      "InvalidDataValue",
      `${article} ${kind} cannot cross to a tool; pass plain values instead, e.g. \`Array.from(values)\`.`,
    )
  }
  const items = Array.isArray(value) ? value : value instanceof Set ? [...value] : undefined
  if (items !== undefined) return Array.from(items, (item) => toJson(item) ?? null)
  const out: Record<string, Json> = {}
  const fields: Array<readonly [string, unknown]> =
    value instanceof Error
      ? [["name", value.name], ["message", value.message], ...Object.entries(value)]
      : value instanceof Map || value instanceof RegExp
        ? []
        : Object.entries(value)
  for (const [key, item] of fields) {
    if (key === "__proto__") continue
    const json = toJson(item)
    if (json !== undefined) out[key] = json
  }
  return out
}

export * as ToolRuntime from "./tool-runtime.js"
