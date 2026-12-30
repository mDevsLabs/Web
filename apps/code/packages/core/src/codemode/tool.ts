export * as CodeModeTool from "./tool.js"

import { isDeepStrictEqual } from "node:util"
import { CodeMode, Tool } from "@mdevs/mai-codemode"
import type { Content, Context as ToolContext, Error, Info, Metadata, Result } from "@mdevs/mai-schema/tool"
import { Identifier } from "@mdevs/mai-schema/identifier"
import {
  CallID,
  Error as ToolError,
  durable as durableExecute,
  type Durable as DurableExecute,
  durablePhases,
  isIdempotent,
} from "@mdevs/mai-schema/tool"
import { Cause, Clock, Context, Deferred, Effect, Exit, Fiber, Option, Ref, Scope, Semaphore } from "effect"
import type { Database } from "../database/database.js"
import { Location } from "../location.js"
import type { Permission } from "../permission.js"
import { definition } from "../tool/runtime.js"
import { CodeModeAgents } from "./agents.js"
import { CodeModeBun } from "./bun.js"
import type { CodeModeCatalog } from "./catalog.js"
import { CodeModeDiffs } from "./diffs.js"
import { CodeModeFetch } from "./fetch.js"
import { CodeModeFile } from "./file.js"
import { ServerHandoff } from "./handoff-signal.js"
import { CodeModeInputBlocks } from "./input-blocks.js"
import { CodeModeJobRun } from "./job-run.js"
import { CodeModeRepl } from "./repl.js"
import { CodeModeSnapshots } from "./snapshots.js"
import {
  ROW_BUDGET_CHARS,
  type CatalogNode,
  capInput,
  codemodeOverrides,
  displayInput,
  find,
  formatResult,
  getNode,
  isPinned,
  jsonClone,
  jsonValue,
  outputFiles,
  progressHooks,
  qualifiedName,
  renderCatalog,
  renderTools,
  resultContent,
  resultValue,
  rowMetadata,
} from "./tool/format-and-catalog.js"
import {
  cancelWork,
  detached,
  discard,
  discardSaved,
  forget,
  parkSaved,
  read,
  runs,
  savedRun,
  suspend,
  suspendAll,
} from "./tool/lifecycle.js"
import {
  type Api,
  type Before,
  type CollectedFiles,
  DEFAULT_TIMEOUT_MS,
  DirectOffers,
  type Durable,
  type DurablePhases,
  type ExecuteCall,
  ExecuteOutput,
  FullInput,
  type Inventory,
  type LiveRun,
  MAX_TIMEOUT_MS,
  type Mode,
  Parent,
  type Resumable,
  Run,
  type RunData,
  type RunServices,
  type RunState,
  type Services,
  type Settled,
  type ToolNode,
  bindings,
  description,
  executionServices,
  formatTimeout,
  lost,
  nestedCall,
  nestedPhases,
  plain,
  prepare,
  prepareSource,
  services,
} from "./tool/types.js"
import { CodeModeExecution } from "./execution.js"

const runExtensions = (mode: Mode) => [
  CodeModeFetch.extension,
  ...(mode.full ? [CodeModeFile.extension, CodeModeBun.extension] : []),
  ...(mode.agents ? [CodeModeAgents.extension] : []),
]
const extensions = runExtensions({ full: true, agents: true })

// CodeMode.warmup memoizes one process-wide promise on a scratch interpreter, so concurrent callers share it;
// `warmed` skips the Effect/Promise wrapper once that first run finishes.
let warmed = false
const warmup = CodeMode.warmup.pipe(
  Effect.ignoreCause,
  Effect.andThen(
    Effect.sync(() => {
      warmed = true
    }),
  ),
)

export {
  DEFAULT_TIMEOUT_MS,
  DirectOffers,
  FullInput,
  MAX_TIMEOUT_MS,
  Parent,
  discard,
  discardSaved,
  find,
  formatTimeout,
  jsonClone,
  jsonValue,
  parkSaved,
  plain,
  prepare,
  qualifiedName,
  savedRun,
  services,
  suspend,
  suspendAll,
  type Api,
  type Before,
  type Durable,
  type Inventory,
  type Mode,
  type Services,
}

export const create = (options: {
  readonly inventory: Inventory
  readonly mode: Mode
  readonly executeTool: (
    name: string,
    tool: Info,
    input: unknown,
    context: ToolContext & { readonly before?: Before },
  ) => Effect.Effect<Result, Error>
  readonly permission: Permission.Interface
  /** The session's services, which full Code Mode's `file` global acts through. */
  readonly services?: Context.Context<Services>
  /** What `mai-code://` fetch sends requests through. Without it, `mai-code://` fails as unavailable. */
  readonly api?: Context.Context<Api>
  /** What runs agent() and llm() with `mode.agents`. */
  readonly agents?: CodeModeAgents.Interface
  /** The registry's runner for durable tools; without it, calling one fails. */
  readonly durable?: Durable
  /** The process's handoff signal: while a handoff is in flight, no new full script starts. */
  readonly handoff?: ServerHandoff.Interface
  /** Database for persisting session REPL state when `mode.repl` is enabled. */
  readonly db?: Database.Interface["db"]
  /** Scoped REPL service when `mode.repl` is enabled. */
  readonly repl?: CodeModeRepl.Interface
  readonly offers?: (id: string) => boolean
  /** Whether the description offers HTTP `fetch`; false when the policy denies every `webfetch`. Defaults to true. */
  readonly fetch?: boolean
}) => {
  const locationInfo =
    (options.services && Option.getOrUndefined(Context.getOption(options.services, Location.Service))) ??
    (options.api && Option.getOrUndefined(Context.getOption(options.api, Location.Service)))
  const location = locationInfo
    ? { directory: locationInfo.directory, workspaceID: locationInfo.workspaceID }
    : undefined
  const cancelTools = options.inventory.registry ?? options.inventory.tools
  // Stops the inner durable work a saved run still had in flight, as its own abort would: through the registry runner,
  // so the tool's cancel runs with the call's ID and span. A failure is dropped, since the run is gone either way.
  const cancelSaved = (state: RunState, context: ToolContext) =>
    cancelWork({ state, context, tools: cancelTools, durable: options.durable })

  // Runs a program, or a saved one resumed with its rows, in a fiber of its own that outlives the call that started it.
  const launch = <E>(
    runID: string,
    context: ToolContext,
    run: CodeMode.Program<RunServices, E>,
    restored?: RunState,
    hasInputs = true,
  ) =>
    Effect.gen(function* () {
      const offers = (yield* DirectOffers) ?? options.offers ?? (() => false)
      const callIndex = yield* Ref.make(restored?.callIndex ?? 0)
      const nextIndex = Ref.getAndUpdate(callIndex, (index) => index + 1)
      const files = yield* Ref.make<Array<CollectedFiles>>(
        restored?.files.map((item) => ({ index: item.index, files: item.files.slice() })) ?? [],
      )
      // Changed only under the lock; each publish and the result take a copy.
      const calls: Array<ExecuteCall> = restored?.toolCalls.slice() ?? []
      const keys = new Map(Object.entries(restored?.rows ?? {}))
      // How much of the rows' budget their inputs and views have used.
      const shown = { chars: 0 }
      const durableCalls = new Map(Object.entries(restored?.durable ?? {}))
      // Each call's before-hook outcome by key, so a call run again on resume fires the hook once and keeps its input.
      const beforeCalls = new Map(Object.entries(restored?.before ?? {}))
      // Durable calls whose wait settled, until the program takes the result. A suspend drops it, and the resumed
      // run waits again, so a result is recorded only then.
      const settledCalls = new Map<string, { name: string; input: unknown; index: number; result: Result }>()
      const lock = Semaphore.makeUnsafe(1)
      // Each update replaces the last, so send at most one per 100 ms; a trailing one carries the latest rows.
      // A success drops a pending one when the scope closes, since the result carries the final rows.
      const scope = yield* Scope.make()
      const publishedAt = yield* Ref.make(Number.NEGATIVE_INFINITY)
      const trailing = yield* Ref.make(false)
      const publish = Effect.gen(function* () {
        yield* Ref.set(trailing, false)
        yield* Ref.set(publishedAt, yield* Clock.currentTimeMillis)
        const changed = diffs.files()
        yield* context.progress({
          toolCalls: calls.slice(),
          ...(changed.length > 0 ? { files: changed } : {}),
        })
      })
      const record = <A>(update: (items: Array<ExecuteCall>) => A) =>
        lock.withPermit(
          Effect.gen(function* () {
            const result = update(calls)
            if (yield* Ref.get(trailing)) return result
            const wait = (yield* Ref.get(publishedAt)) + 100 - (yield* Clock.currentTimeMillis)
            if (wait <= 0) {
              yield* publish
              return result
            }
            yield* Ref.set(trailing, true)
            yield* Effect.sleep(wait).pipe(Effect.andThen(lock.withPermit(publish)), Effect.forkIn(scope))
            return result
          }),
        )
      // The files the program changes, shown under the call as it runs and when it ends in the foreground. A failed
      // or stopped one keeps them too, since they really changed.
      const diffs = CodeModeDiffs.make(
        record(() => {}),
        restored?.diffs,
      )
      // Handle methods returned by extensions (such as file(path).text()) are not wrapped by Host.observe, so they
      // report their own start and finish rows through this hook.
      const track: CodeModeExecution.Track = (row, effect) =>
        Effect.acquireUseRelease(
          record((items) => items.push({ tool: row.tool, status: "running", input: capInput(row.input, shown) }) - 1),
          () => effect,
          (index, exit) =>
            record((items) => {
              if (index >= items.length) return
              const status = Exit.isSuccess(exit)
                ? "completed"
                : Cause.hasInterruptsOnly(exit.cause)
                  ? "interrupted"
                  : "error"
              items[index] = { ...items[index], status }
            }),
        )
      // Durable phases run as nested calls of the execute call. The registry's runner sets their ID, progress and
      // cancel itself, so only the execute call's context is passed on.
      const phases =
        options.durable === undefined ? undefined : nestedPhases(options.durable, { ...context, codemode: true })
      const collect = (index: number, executed: Result) => {
        const outputFileParts = outputFiles(resultContent(executed))
        return outputFileParts.length > 0
          ? Ref.update(files, (items) => [...items, { index, files: outputFileParts }])
          : Effect.void
      }
      const settled = Effect.gen(function* () {
        const executed = yield* run.run().pipe(
          // Only a resume fails: the saved state can't be continued in this runtime, so its inner work is stopped.
          Effect.catch((error) =>
            error instanceof CodeMode.SnapshotError
              ? Effect.andThen(
                  restored === undefined ? Effect.void : cancelSaved(restored, context),
                  Effect.fail(lost(runID)),
                )
              : Effect.die(error),
          ),
          Effect.provideService(Run, {
            offers,
            executeTool: (name, tool, input, callContext) =>
              Effect.gen(function* () {
                const index = yield* nextIndex
                const key = callContext.key
                // A call run again after a suspend reuses its ID and the input its before hook produced.
                const recorded = callContext.again === true ? beforeCalls.get(key) : undefined
                // Its own ID, so plugin hooks and traces can tell the program's calls apart. It has no row, so
                // until the program ends its permission requests show on this call's.
                const id = recorded?.callID ?? CallID.make(`call_${Identifier.ascending()}`)
                yield* options.permission.nested(id, context.id).pipe(Scope.provide(scope))
                const call = nestedCall(
                  context.id,
                  options.executeTool(name, tool, input, {
                    ...context,
                    id,
                    codemode: true,
                    // Progress replaces the execute call's own, so an inner tool's updates would hide the call rows.
                    progress: () => Effect.void,
                    // A stop is the execute call's to handle: a nested call never fails it with its own error.
                    cancel: undefined,
                    before: {
                      ...(recorded === undefined ? {} : { recorded: { tool: recorded.tool, input: recorded.input } }),
                      record: (tool, input) => {
                        // Only an idempotent call runs again after a suspend, so only its outcome is worth keeping.
                        if (callContext.idempotent !== true) return
                        const value = jsonValue(input)
                        // A re-run can't restore a value JSON cannot hold, or one the round trip changes such as a
                        // Date, so it fires the hook again instead.
                        if (value === undefined || !isDeepStrictEqual(value, input)) return
                        beforeCalls.set(key, { callID: id, tool, input: value })
                      },
                    },
                  }),
                )
                // The name the program called, so a namespaced tool that happens to be named edit or write records nothing.
                const executed = yield* CodeModeDiffs.around(diffs, name, input, call).pipe(
                  // A suspend keeps the record for the call's re-run; any other end settles it.
                  Effect.onExit(() => {
                    if (callContext.suspending?.() !== true) beforeCalls.delete(key)
                    return Effect.void
                  }),
                )
                yield* collect(index, executed)
                const metadata = rowMetadata(executed.metadata)
                if (metadata !== undefined)
                  yield* record((items) => {
                    const row = keys.get(key)
                    if (row === undefined || row >= items.length) return
                    // What the metadata drives, such as an MCP App view, reads the call's own input rather than the
                    // row's capped copy. Both count toward the rows' budget, since every update resends them; past
                    // it, the row keeps no metadata.
                    const args = displayInput(input)
                    const size = JSON.stringify(metadata).length + JSON.stringify(args ?? {}).length
                    if (shown.chars + size > ROW_BUDGET_CHARS) return
                    shown.chars += size
                    const entry = { ...items[row], metadata }
                    items[row] = args === undefined ? entry : { ...entry, input: args }
                  })
                return resultValue(executed)
              }),
            durable:
              phases === undefined
                ? undefined
                : {
                    // The call's output-file index, input and name are taken when it starts, and the data its start
                    // returned is added once it does, so a run that can't be resumed can cancel the work.
                    start: (name, tool, input, key) =>
                      Effect.gen(function* () {
                        const index = yield* nextIndex
                        const call = { index, input: jsonClone(input), name }
                        durableCalls.set(key, call)
                        return yield* phases.start(name, tool, input).pipe(
                          Effect.tap((data) => Effect.sync(() => durableCalls.set(key, { ...call, data }))),
                          Effect.tapError(() => Effect.sync(() => durableCalls.delete(key))),
                        )
                      }),
                    wait: (name, tool, data, key) =>
                      Effect.gen(function* () {
                        const started = durableCalls.get(key)
                        const index = started?.index ?? (yield* nextIndex)
                        const waited = yield* phases.wait(name, tool, data)
                        settledCalls.set(key, { name, input: started?.input, index, result: waited })
                        return resultValue(waited)
                      }),
                    cancel: phases.cancel,
                  },
            hooks: progressHooks(record, keys, shown, (call, result) =>
              Effect.gen(function* () {
                const settled = settledCalls.get(call.key)
                settledCalls.delete(call.key)
                // A suspend interrupts the wait, and the saved run still needs the call's entry and data.
                if (result.status !== "interrupted") durableCalls.delete(call.key)
                if (settled === undefined || result.status !== "success") return
                // The name the program called, so a namespaced tool that happens to be named edit or write records nothing.
                yield* CodeModeDiffs.around(diffs, settled.name, settled.input, Effect.succeed(settled.result))
                yield* collect(settled.index, settled.result)
              }),
            ),
          }),
          // A failed or interrupted call keeps its last progress, so send pending rows before it settles.
          Effect.onError(() =>
            lock.withPermit(Ref.get(trailing).pipe(Effect.flatMap((pending) => (pending ? publish : Effect.void)))),
          ),
          // Readers outlive the fetch call that returned them, up to the end of this program's scope.
          Effect.provide(
            yield* executionServices(
              context,
              options.permission,
              options.mode,
              options.services,
              options.api,
              options.agents,
              runID,
              track,
            ),
          ),
          Effect.provideService(CodeModeDiffs.Service, diffs),
        )
        if (executed.ok === "suspended") return undefined
        const toolCalls = calls.slice()
        const collected = (yield* Ref.get(files))
          .toSorted((left, right) => left.index - right.index)
          .flatMap((item) => item.files)
        const value: typeof ExecuteOutput.Type = {
          output: formatResult(executed, toolCalls, hasInputs),
          // A call's metadata is for the app, which reads it from the execute call's metadata.
          toolCalls: toolCalls.map(({ metadata: _, ...call }) => call),
          files: collected,
          ...(executed.ok ? {} : { error: true }),
        }
        const content: Array<Content> = [
          { type: "text", text: value.output },
          ...value.files.map((file) => ({
            type: "file" as const,
            uri: `data:${file.mime};base64,${file.data}`,
            mime: file.mime,
            ...(file.name === undefined ? {} : { name: file.name }),
          })),
        ]
        const changed = diffs.files()
        const metadata: Metadata = {
          toolCalls,
          ...(value.error ? { error: true } : {}),
          ...(changed.length > 0 ? { files: changed } : {}),
        }
        return { output: value, content, metadata }
      }).pipe(Scope.provide(scope), Effect.ensuring(Scope.close(scope, Exit.void)))
      const state = () => ({
        toolCalls: calls.slice(),
        rows: Object.fromEntries(keys),
        files: Ref.getUnsafe(files),
        callIndex: Ref.getUnsafe(callIndex),
        durable: Object.fromEntries(durableCalls),
        before: Object.fromEntries(beforeCalls),
        diffs: diffs.state(),
      })
      // The run stays registered after it ends, until its waiter, a cancel or a suspend takes it.
      const local: LiveRun = {
        status: "live",
        sessionID: context.sessionID,
        full: options.mode.full,
        cancel: discard({
          runID,
          context,
          tools: cancelTools,
          durable: options.durable,
          repl: options.repl,
        }),
        program: run,
        repl: options.repl,
        fiber: yield* Effect.forkDetach(settled),
        state,
      }
      runs.set(runID, local)
      return local
    })

  const join = (runID: string, local: LiveRun, data: RunData): Effect.Effect<Settled, Error> =>
    Effect.flatMap(Fiber.await(local.fiber), (exit) =>
      Effect.gen(function* () {
        if (Exit.isSuccess(exit) && exit.value === undefined) {
          // A save in progress finishes before its waiter learns whether there is a snapshot to leave.
          if (local.saving !== undefined) yield* Deferred.await(local.saving)
          // Suspended into the store: this waiter ends, and its cancel leaves the snapshot for a later wait. A run
          // whose save failed is unsaved, so a cancel ends it like any other.
          if (savedRun(runID)) detached.add(data)
          return yield* Effect.interrupt
        }
        forget(runID, local)
        return yield* exit as Exit.Exit<Settled, Error>
      }).pipe(Effect.uninterruptible),
    )

  // Settles the run here, or resumes it from its snapshot in this fresh process. A caller that already read and
  // validated the snapshot passes it along, so a resume reads its file once.
  const waitSaved = (data: RunData, context: ToolContext, known?: Resumable): Effect.Effect<Settled, Error> =>
    Effect.gen(function* () {
      const runID = data.runID
      // A script that didn't compile has no run to wait on: start returned its error result in the data itself.
      if (data.failed !== undefined)
        return {
          output: { output: data.failed, toolCalls: [], files: [], error: true as const },
          content: [{ type: "text" as const, text: data.failed }],
          metadata: { toolCalls: [], error: true },
        }
      detached.delete(data)
      const local = runs.get(runID)
      if (local?.status === "live" && local.sessionID === context.sessionID) return yield* join(runID, local, data)
      const store = yield* Effect.serviceOption(CodeModeSnapshots.Service)
      if (Option.isNone(store)) return yield* lost(runID)
      const saved =
        known === undefined
          ? yield* read({ store: store.value, runID, context, cancel: cancelSaved })
          : Option.some(known)
      if (Option.isNone(saved)) return yield* lost(runID)
      if (!warmed) yield* warmup
      // The read and warmup above yield, so another wait for this run may have resumed it first. Join that run instead of
      // launching a second copy of the script.
      const resumed = runs.get(runID)
      if (resumed?.status === "live" && resumed.sessionID === context.sessionID)
        return yield* join(runID, resumed, data)
      // Register the resumed run before the snapshot goes, so a restart between the two still finds one of them. It
      // takes the saved entry's place, which is spent along with its snapshot.
      const selected = runExtensions(options.mode)
      const bytes = saved.value.saved.bytes
      const launched = yield* launch(
        runID,
        context,
        options.repl !== undefined && (saved.value.saved.header.repl ?? CodeModeRepl.isSuspendedSession(bytes))
          ? options.repl.resume({
              db: options.db,
              sessionID: context.sessionID,
              messageID: context.messageID,
              runID,
              runtime: runtime(options.inventory),
              extensions: selected,
              modeKey: CodeModeRepl.modeKey(options.mode.agents),
              location,
              subagent: options.mode.subagent,
              state: bytes,
            })
          : runtime(options.inventory).resume(bytes, { extensions: selected }),
        saved.value.state,
      )
      // The snapshot is spent once resumed; a later suspend saves a new one.
      yield* store.value.remove(runID)
      return yield* join(runID, launched, data)
    })

  // Stops this run: a script that didn't compile has nothing to stop, and a wait that saw its run suspend keeps
  // the snapshot a later wait resumes.
  const cancelRun = (data: RunData, context: ToolContext) =>
    data.failed !== undefined || detached.delete(data)
      ? Effect.void
      : discard({
          runID: data.runID,
          context,
          tools: cancelTools,
          durable: options.durable,
          repl: options.repl,
        })

  // Start runs the program in this process; wait settles it, or resumes it from its snapshot in a fresh process.
  const phases: DurableExecute<CodeMode.Input, typeof ExecuteOutput, RunData> = durableExecute({
    start: ({ code }: CodeMode.Input, context) =>
      Effect.gen(function* () {
        if (options.mode.full && options.handoff?.active() === true)
          return yield* new ToolError({ message: ServerHandoff.REFUSED })
        // Inside a Code Mode job the run is the job, so a handoff's snapshot is found again by its ID. Another
        // blocking job (a subagent, say) still gets a fresh run ID.
        const runID = (yield* CodeModeJobRun.RunID) ?? `cmr_${Identifier.ascending()}`
        const blocks = CodeModeInputBlocks.parse(code)
        if (!blocks.ok) return { runID, failed: formatResult({ ok: false, error: blocks.error, toolCalls: [] }, []) }
        if (options.mode.full && options.mode.repl === true && options.repl !== undefined) {
          if (!warmed) yield* warmup
          yield* launch(
            runID,
            context,
            options.repl.program({
              db: options.db,
              sessionID: context.sessionID,
              messageID: context.messageID,
              runID,
              runtime: runtime(options.inventory),
              extensions: runExtensions(options.mode),
              modeKey: CodeModeRepl.modeKey(options.mode.agents),
              location,
              subagent: options.mode.subagent,
              code: blocks.code,
              bindings: bindings(context.sessionID, blocks.inputs),
              onParseError: (error) => CodeModeInputBlocks.explain(blocks, error),
            }),
            undefined,
            blocks.inputs !== undefined,
          )
          return { runID }
        }
        const program = prepareSource(blocks)
        if (!program.ok) return { runID, failed: formatResult({ ok: false, error: program.error, toolCalls: [] }, []) }
        if (!warmed) yield* warmup
        yield* launch(
          runID,
          context,
          runtime(options.inventory).program(program.script, bindings(context.sessionID, program.inputs), {
            extensions: runExtensions(options.mode),
            runId: runID,
          }),
          undefined,
          program.inputs !== undefined,
        )
        return { runID }
      }),
    wait: waitSaved,
    cancel: cancelRun,
  })

  const created = {
    name: "execute",
    description: description(options.mode.full, options.mode.full && options.mode.repl === true, options.fetch ?? true),
    input: options.mode.full ? FullInput : CodeMode.Input,
    freeform: { type: "text", field: "code" },
    output: ExecuteOutput,
    // Typed by what wait settles, which the phases' generic result type widens.
    execute: Object.assign(
      (input: CodeMode.Input, context: ToolContext) => phases(input, context) as Effect.Effect<Settled, Error>,
      phases,
    ) as ((input: CodeMode.Input, context: ToolContext) => Effect.Effect<Settled, Error>) &
      DurableExecute<CodeMode.Input, typeof ExecuteOutput, RunData>,
  } satisfies Info
  return Object.assign(created, {
    /**
     * Reads and checks a run's snapshot for this build and session before a job waits on it, so a missing or foreign
     * snapshot is known now rather than after the job starts. The inner Effect is that wait; it fails having
     * discarded the run when it can't resume.
     */
    resume: (input: {
      readonly store: CodeModeSnapshots.Interface
      readonly runID: string
      readonly context: ToolContext
    }): Effect.Effect<Option.Option<Effect.Effect<Settled, Error>>> =>
      Effect.gen(function* () {
        const saved = yield* read({
          store: input.store,
          runID: input.runID,
          context: input.context,
          cancel: cancelSaved,
        })
        if (Option.isNone(saved)) return Option.none<Effect.Effect<Settled, Error>>()
        return Option.some(
          Effect.suspend(() => {
            // One data object for the wait and its cancel, so a second planned handoff that suspended this run keeps
            // the new snapshot instead of cancelling it.
            const data: RunData = { runID: input.runID }
            return waitSaved(data, input.context, saved.value).pipe(
              // A wait that fails or is interrupted stops the run, except a planned handoff's suspend.
              Effect.onExit((exit) =>
                Exit.isSuccess(exit)
                  ? Effect.void
                  : Effect.ignoreCause(Effect.suspend(() => cancelRun(data, input.context))),
              ),
            )
          }),
        )
      }),
  })
}

export const catalog = (inventory: Inventory) => {
  const pinned = new Set(Array.from(inventory.tools.values()).filter(isPinned).map(qualifiedName))
  const registered = new Map(Array.from(inventory.tools.values(), (tool, index) => [qualifiedName(tool), index]))
  const root: CatalogNode = { children: new Map() }
  for (const namespace of inventory.namespaces?.values() ?? []) getNode(root, namespace.name).namespace = namespace
  for (const tool of runtime(inventory).catalog)
    getNode(root, tool.path).tool = {
      type: "tool",
      name: tool.path.split(".").at(-1) ?? tool.path,
      description: tool.description,
      // Rendered only for the tools the catalog shows.
      get signature() {
        return tool.signature
      },
      pinned: pinned.has(tool.path),
      order: registered.get(tool.path) ?? registered.size,
    }
  return {
    tools: renderCatalog(root),
  } satisfies CodeModeCatalog.Inventory
}

// Inventories are immutable snapshots, so tool definitions, schemas, and the search index are built
// once per inventory and shared by its catalog and every execution.
const runtimes = new WeakMap<Inventory, CodeMode.Runtime<RunServices>>()

function unlisted(inventory: Inventory): ((path: string) => CodeMode.Unlisted<Run> | undefined) | undefined {
  const registry = inventory.registry
  if (registry === undefined) return undefined
  const cache = new Map<string, CodeMode.Unlisted<Run>>()
  return (path) => {
    const id = path.replaceAll(".", "_")
    const registration = registry.get(id)
    if (!registration || inventory.tools.has(id)) return undefined
    if (path !== id && path !== qualifiedName(registration)) return undefined
    let entry = cache.get(id)
    if (entry === undefined) {
      entry = {
        tool: adaptTool(inventory, id, registration),
        offered: Run.use((run) => Effect.succeed(run.offers(id))),
      }
      cache.set(id, entry)
    }
    return entry
  }
}

function runtime(inventory: Inventory) {
  const cached = runtimes.get(inventory)
  if (cached) return cached
  const created = CodeMode.make({
    tools: inventoryTools(inventory),
    unlisted: unlisted(inventory),
    extensions,
    hooks: runHooks,
  })
  runtimes.set(inventory, created)
  return created
}

/**
 * Runs one program over `inventory` with no model step, binding `bindings` as outer globals.
 */
export const check = (
  inventory: Inventory,
  input: {
    readonly code: string
    readonly mode: Mode
    readonly bindings: Readonly<Record<string, CodeMode.DataValue>>
    readonly limits: CodeMode.ExecutionLimits
    readonly context: ToolContext
    readonly permission: Permission.Interface
    readonly services?: Context.Context<Services>
  },
  executeTool: (name: string, tool: Info, input: unknown) => Effect.Effect<Result, Error>,
  durable?: Durable,
) => {
  const program = prepare(input.code)
  if (!program.ok) return Effect.succeed<CodeMode.Result>({ ok: false, error: program.error, toolCalls: [] })
  // Durable phases run as nested calls of the execute call, failing as a direct call would.
  const context = { ...input.context, codemode: true }
  const nested = durable === undefined ? undefined : nestedPhases(durable, context)
  const phases: DurablePhases | undefined = nested && {
    start: nested.start,
    wait: (name, tool, data) => nested.wait(name, tool, data).pipe(Effect.map(resultValue)),
    cancel: nested.cancel,
  }
  return CodeMode.make({
    tools: inventoryTools(inventory),
    extensions,
    hooks: runHooks,
    limits: input.limits,
  })
    .execute(program.script, bindings(context.sessionID, program.inputs, input.bindings), {
      extensions: runExtensions(input.mode),
    })
    .pipe(
      (program) => (warmed ? program : Effect.andThen(warmup, program)),
      Effect.provideService(Run, {
        executeTool: (name, tool, input) => executeTool(name, tool, input).pipe(Effect.map(resultValue)),
        durable: phases,
        hooks: {},
        offers: () => false,
      }),
      (program) =>
        Effect.flatMap(executionServices(input.context, input.permission, input.mode, input.services), (services) =>
          Effect.provide(program, services),
        ),
      Effect.scoped,
    )
}

/** Whether a registered tool's Code Mode call may run again after a suspend. */
export const codeModeIdempotent = (tool: Info): boolean =>
  isIdempotent(tool.execute) || codemodeOverrides(tool)?.idempotent === true

function adaptTool(inventory: Inventory, name: string, registration: Info): Tool.Tool<Run> {
  // Without Code Mode overrides, the Code Mode definition is the direct one.
  const child =
    (codemodeOverrides(registration) === undefined ? inventory.definitions?.get(name) : undefined) ??
    definition(registration, true)
  const execute = (input: unknown, context: Tool.ToolContext) =>
    Run.use((run) => run.executeTool(name, registration, input, context))
  const idempotent = codeModeIdempotent(registration)
  const durable = durablePhases(registration.execute)
  // Without a registry runner there is nothing to start, settle or cancel the work through.
  const phase = <A>(run: (durable: DurablePhases) => Effect.Effect<A, unknown>) =>
    Run.use((service) =>
      service.durable === undefined
        ? Effect.fail(new globalThis.Error(`Durable tool "${name}" is not available in this runtime.`))
        : run(service.durable),
    )
  return Tool.make({
    description: child.description,
    input: child.inputSchema,
    freeform: registration.freeform !== undefined,
    // JSON Schema, which Code Mode renders but does not check: Core has validated the result of the tool that ran,
    // and a plugin may have renamed the call to a tool with another output.
    output: child.outputSchema ?? { type: ["string", "null"] },
    // Durable work keeps running across a suspend and reconnects through its JSON data. An idempotent call may be
    // interrupted at a suspend and run again on resume with the same key.
    execute:
      durable !== undefined
        ? Tool.durable({
            start: (input, { key }) => phase((runner) => runner.start(name, registration, input, key)),
            wait: (data, { key }) => phase((runner) => runner.wait(name, registration, data, key)),
            cancel: (data) => phase((runner) => runner.cancel(name, registration, data)),
          })
        : idempotent
          ? Tool.idempotent(execute)
          : execute,
  })
}

export function inventoryTools(inventory: Inventory) {
  // A path may carry namespace metadata, a callable tool, child tools, or all three.
  const root: ToolNode = { children: new Map() }
  for (const namespace of inventory.namespaces?.values() ?? []) getNode(root, namespace.name).namespace = namespace
  for (const [name, registration] of inventory.tools) {
    getNode(root, qualifiedName(registration)).tool = adaptTool(inventory, name, registration)
  }
  return renderTools(root)
}

const runHooks = {
  "tool.before": (call) => Run.use((run) => run.hooks["tool.before"]?.(call) ?? Effect.void),
  "tool.after": (call, result) => Run.use((run) => run.hooks["tool.after"]?.(call, result) ?? Effect.void),
  "extension.before": (call) => Run.use((run) => run.hooks["extension.before"]?.(call) ?? Effect.void),
  "extension.after": (call, result) => Run.use((run) => run.hooks["extension.after"]?.(call, result) ?? Effect.void),
} satisfies CodeMode.Hooks<Run>
