export * as Tool from "./tool.js"
export {
  CallID,
  Content,
  durable,
  durablePhases,
  Error,
  FileContent,
  idempotent,
  isIdempotent,
  RegistrationError,
  TextContent,
} from "@mdevs/mai-schema/tool"
export type {
  Calls,
  Context,
  Durable,
  DurableOptions,
  Execute,
  Idempotent,
  Info,
  Metadata,
  Namespace,
  Options,
  Result,
} from "@mdevs/mai-schema/tool"

import type { ToolDefinition } from "@mdevs/mai-ai/effect"
import type { CodeMode } from "@mdevs/mai-codemode"
import { Tool } from "@mdevs/mai-schema/tool"
import { Identifier } from "@mdevs/mai-schema/identifier"
import { Effect, Exit, Layer, Option, Ref, Result, Schema, Stream, type Types } from "effect"
import { isRecord } from "@mdevs/mai-util/record"
import { makeLocationNode } from "@mdevs/mai-util/effect/app-node"
import { App } from "./app.js"
import { Bus } from "./bus.js"
import type { CodeModeCatalog } from "./codemode/catalog.js"
import { ServerHandoff } from "./codemode/handoff-signal.js"
import { CodeModeRepl } from "./codemode/repl.js"
import { CodeModeJob } from "./codemode/job.js"
import { CodeModeSnapshotFile } from "./codemode/snapshot-file.js"
import { CodeModeSnapshots } from "./codemode/snapshots.js"
import { Database } from "./database/database.js"
import { CodeModeTool } from "./codemode/tool.js"
import { Flag } from "./flag.js"
import { Image } from "./image.js"
import { Mime } from "./mime.js"
import { Permission } from "./permission.js"
import { PermissionPolicy } from "./permission/policy.js"
import { PluginHooks } from "./plugin/hooks.js"
import { SessionEvent } from "./session/event.js"
import { State } from "./state.js"
import {
  CATALOG_CACHE_LIMIT,
  Service,
  cloneOptions,
  codeModeAvailable,
  codeModeTools,
  commit,
  namespaceError,
  normalizeToolError,
  type Call,
  type Data,
  type Editor,
  type NormalizedResult,
  type RegisteredTool,
  type Snapshot,
} from "./tool/registry-helpers.js"
import {
  decode,
  defaultCodeMode,
  definition,
  effectiveName,
  encodeMetadata,
  execute,
  normalizeContent,
  settle,
  settleError,
} from "./tool/runtime.js"

export {
  Service,
  codeModeAvailable,
  type CheckInput,
  type Editor,
  type Interface,
  type NormalizedResult,
  type Policy,
  type Snapshot,
  type SnapshotOptions,
} from "./tool/registry-helpers.js"

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const hooks = yield* PluginHooks.Service
    const image = yield* Image.Service
    const permission = yield* Permission.Service
    const flags = yield* Flag.Service
    const bus = yield* Bus.Service
    const snapshots = yield* CodeModeSnapshots.Service
    const handoff = yield* ServerHandoff.Service
    const repl = yield* CodeModeRepl.Service
    const database = Option.getOrUndefined(yield* Effect.serviceOption(Database.Service))

    type NormalizedItem = Tool.Content | "decode" | "size"
    const normalizeImages = Effect.fnUntraced(function* (content: ReadonlyArray<Tool.Content>) {
      const normalized = yield* Effect.forEach(content, (item): Effect.Effect<NormalizedItem> => {
        if (item.type !== "file") return Effect.succeed(item)
        const declared = Mime.essence(item.mime)
        if (!declared.startsWith("image/")) return Effect.succeed(item)
        const base64 = /^data:[^,]*;base64,(.*)$/s.exec(item.uri)?.[1]
        if (base64 === undefined) return Effect.succeed(item)
        if (!Mime.isValidBase64(base64)) return Effect.succeed("decode" as const)
        const detected = Mime.detectMediaFromBase64(base64)
        if (detected !== undefined && !detected.startsWith("image/")) return Effect.succeed("decode" as const)
        const mime = detected ?? declared
        const fallback = mime === item.mime ? item : { ...item, uri: `data:${mime};base64,${base64}`, mime }
        const resource = item.name ?? `${mime} tool output`
        return image.normalize(resource, { uri: resource, content: base64, encoding: "base64", mime }).pipe(
          Effect.map((result) => ({
            ...item,
            uri: `data:${result.mime};base64,${result.content}`,
            mime: result.mime,
          })),
          Effect.catchTag("Image.ResizerUnavailableError", () => Effect.succeed(fallback)),
          Effect.catchTag("Image.DecodeError", () => Effect.succeed("decode" as const)),
          Effect.catchTag("Image.SizeError", () => Effect.succeed("size" as const)),
        )
      })
      const note = (reason: "decode" | "size", text: string) => {
        const count = normalized.filter((item) => item === reason).length
        if (count === 0) return []
        return [{ type: "text" as const, text: `[${count} image${count === 1 ? "" : "s"} omitted: ${text}]` }]
      }
      return [
        ...normalized.filter((item) => typeof item !== "string"),
        ...note("decode", "could not be decoded."),
        ...note("size", "could not be resized below the image size limit."),
      ]
    })

    const toResult = <A, R>(effect: Effect.Effect<A, Tool.Error, R>) =>
      effect.pipe(
        Effect.map((value) => Result.succeed(value)),
        Effect.catchTag("Tool.Error", (failure) => Effect.succeed(Result.fail(failure))),
      )

    const hookEvent = (name: string, info: Tool.Info | undefined, input: unknown, context: Call) => ({
      tool: name,
      ...(info === undefined ? {} : { info }),
      codemode: context.codemode === true,
      sessionID: context.sessionID,
      agent: context.agent,
      messageID: context.messageID,
      id: context.id,
      input,
    })

    const beforeExecute = (name: string, info: Tool.Info | undefined, input: unknown, context: Call) =>
      hooks.trigger("tool", "execute.before", hookEvent(name, info, input, context))

    // Reports a failed call through the plugin after hook, giving it the same normalized error a direct call gets.
    const fail = Effect.fnUntraced(function* (
      tool: Tool.Info,
      name: string,
      input: unknown,
      context: Call,
      failure: Tool.Error,
    ): Effect.fn.Return<never, Tool.Error> {
      const afterEvent: PluginHooks.Domains["tool"]["execute.after"] = {
        ...hookEvent(name, tool, input, context),
        status: "error",
        error: failure,
      }
      yield* hooks.trigger("tool", "execute.after", afterEvent)
      return yield* normalizeToolError(afterEvent.error)
    })

    // Settles a call once its result is known: the plugin after hook and image normalization. A durable call's
    // `wait` settles here too, since it may finish in another process.
    const complete = Effect.fnUntraced(function* (
      tool: Tool.Info,
      name: string,
      input: unknown,
      context: Call,
      execution: Result.Result<NormalizedResult, Tool.Error>,
    ) {
      if (Result.isFailure(execution)) return yield* fail(tool, name, input, context, execution.failure)
      const afterEvent: PluginHooks.Domains["tool"]["execute.after"] = {
        ...hookEvent(name, tool, input, context),
        status: "completed",
        result: {
          ...(execution.success.output === undefined ? {} : { output: execution.success.output }),
          content: execution.success.content,
          ...(execution.success.metadata === undefined ? {} : { metadata: execution.success.metadata }),
        },
      }
      yield* hooks.trigger("tool", "execute.after", afterEvent)
      const afterContent = yield* normalizeImages(normalizeContent(afterEvent.result.content, afterEvent.result.output))
      // Re-normalize metadata so an execute.after hook cannot reintroduce undefined or non-JSON values.
      const afterMetadata =
        afterEvent.result.metadata === undefined ? undefined : yield* encodeMetadata(afterEvent.result.metadata)
      return {
        ...(afterEvent.result.output === undefined ? {} : { output: afterEvent.result.output }),
        content: afterContent,
        ...(afterMetadata === undefined ? {} : { metadata: afterMetadata }),
      }
    })

    const annotateCall = (name: string, id: Tool.CallID, context: Pick<Call, "sessionID" | "agent">) =>
      Effect.annotateCurrentSpan({
        "gen_ai.tool.name": name,
        "gen_ai.tool.call.id": id,
        "session.id": context.sessionID,
        "gen_ai.agent.name": context.agent,
      })

    const executeTool = Effect.fn("Tool.execute")(function* (
      tool: Tool.Info,
      name: string,
      input: unknown,
      context: Call,
      reachable: ReadonlyMap<string, Tool.Info>,
    ) {
      yield* annotateCall(name, context.id, context)
      const phases = Tool.durablePhases(tool.execute)
      // Only execute saves its run ID on the running part for a restarted server to wait on; any other durable call
      // runs the durable execute itself, which always cancels on failure.
      const runnable =
        phases === undefined ||
        tool.name !== "execute" ||
        context.codemode === true ||
        !flags.current().full_codemode.enabled
          ? tool
          : { ...tool, execute: (decoded: unknown, call: Tool.Context) => runDurable(phases, decoded, call) }
      const execution = yield* execute(runnable, input, { ...context, tool: calls(reachable, context) }).pipe(toResult)
      return yield* complete(tool, name, input, context, execution)
    })

    // Nothing between start returning and wait running can be interrupted, so started work is always waited on or
    // cancelled. The run ID stays on the running part so a restarted server can wait on the saved script again.
    const runDurable = (phases: Tool.DurableOptions<unknown>, input: unknown, context: Tool.Context) =>
      Effect.uninterruptibleMask((restore) =>
        Effect.flatMap(restore(Effect.suspend(() => phases.start(input, context))), (data) =>
          Effect.andThen(
            // A failed write must not orphan the started work: the wait still runs and cancels on failure.
            Effect.exit(
              bus.publish(SessionEvent.Tool.Durable, {
                sessionID: context.sessionID,
                assistantMessageID: context.messageID,
                id: context.id,
                data,
              }),
            ),
            restore(Effect.suspend(() => phases.wait(data, context))).pipe(
              Effect.onExit((exit) =>
                Exit.isSuccess(exit)
                  ? Effect.void
                  : Effect.ignoreCause(Effect.suspend(() => phases.cancel(data, context))),
              ),
            ),
          ),
        ),
      )

    // A plugin may rename a call in a Code Mode program, as it may a direct call, to another of the program's tools.
    const run = Effect.fnUntraced(function* (
      tools: ReadonlyMap<string, Tool.Info>,
      tool: Tool.Info,
      name: string,
      input: unknown,
      context: Call,
      reachable: ReadonlyMap<string, Tool.Info> = tools,
    ) {
      // A call run again after a suspend uses its first run's before-hook outcome instead of firing the hook again.
      const recorded = context.before?.recorded
      const event =
        recorded === undefined
          ? yield* beforeExecute(name, tool, input, context)
          : { tool: recorded.tool, input: recorded.input }
      const selected = event.tool === name ? tool : tools.get(event.tool)
      // A recorded tool may be missing after a handoff; that yields "Tool is not available" like any missing tool.
      if (!selected) return yield* new Tool.Error({ message: `Tool is not available for this request: ${event.tool}` })
      // Only an idempotent call runs again after a suspend, and a redirect may pick a tool that must not run again, so
      // only the call's own idempotent outcome is kept. Anything else fires the hook again on a re-run.
      if (recorded === undefined && event.tool === name && CodeModeTool.codeModeIdempotent(selected))
        context.before?.record(event.tool, event.input)
      return yield* executeTool(selected, event.tool, event.input, context, reachable)
    })

    // `tool.call` for a call: runs another of the tools it may reach as a nested call, whose permission requests show
    // on the call the model made.
    const calls = (tools: ReadonlyMap<string, Tool.Info>, parent: Call): Tool.Calls => ({
      call: (name, input) =>
        Effect.gen(function* () {
          const found = CodeModeTool.find({ tools }, name)
          if (!found) return yield* new Tool.Error({ message: `No tool named "${name}" is available to this call.` })
          const id = Tool.CallID.make(`call_${Identifier.ascending()}`)
          yield* permission.nested(id, parent.id)
          // The call the transcript shows, which tools such as shell record their work under, as in Code Mode.
          const outer = (yield* CodeModeTool.Parent) ?? parent.id
          return yield* run(tools, found.registration, found.id, input, {
            ...parent,
            id,
            // A nested call is its own call, with its own before hook.
            before: undefined,
            // Progress belongs to the outer call, and a stop is its to handle.
            progress: () => Effect.void,
            cancel: undefined,
          }).pipe(Effect.provideService(CodeModeTool.Parent, outer))
        }).pipe(Effect.scoped),
    })

    // A durable Code Mode call's phases, run through the same input handling, permission state and plugin hooks as
    // a direct call. The JSON saved in a suspended script holds the call's nested call ID, its input for the after
    // hook, and the tool's own data. A plugin may repair the input, and may rename the call: the renamed tool runs
    // directly, as on dev, and its whole result is saved for `wait` instead.
    const Settled = Schema.Struct({
      output: Schema.optionalKey(Schema.Json),
      content: Schema.Array(Tool.Content),
      metadata: Schema.optionalKey(Schema.Record(Schema.String, Schema.Json)),
    })
    const saved = Schema.Union([
      Schema.Struct({ callID: Tool.CallID, input: Schema.optionalKey(Schema.Json), data: Schema.Json }),
      Schema.Struct({ callID: Tool.CallID, result: Settled }),
    ])
    const decodeSaved = Schema.decodeUnknownOption(saved)
    // The input a resumed call reports to execute.after: the hook's input as JSON, the decoded input where JSON
    // cannot hold it, or none.
    const jsonInput = (input: unknown, decoded: unknown): Schema.Json | undefined => {
      if (input === undefined) return undefined
      const value = CodeModeTool.jsonValue(input)
      return value !== undefined ? value : CodeModeTool.jsonValue(decoded)
    }
    const durableSpec = (tool: Tool.Info) => Tool.durablePhases(tool.execute)
    const phaseContext = (context: Tool.Context, id: Tool.CallID) => ({
      ...context,
      id,
      codemode: true,
      progress: () => Effect.void,
      cancel: undefined,
    })
    const durableRunner = (
      tools: ReadonlyMap<string, Tool.Info>,
      // An automation's own call IDs, which are not nested under a permission parent, as for its other calls.
      callID?: Effect.Effect<Tool.CallID>,
    ): CodeModeTool.Durable => ({
      start: Effect.fn("Tool.durable.start")(function* (name, tool, input, context) {
        // One nested call for the whole durable call: its start, wait and cancel all report the same ID, and it is
        // saved so a wait in another process keeps it.
        return yield* Effect.scoped(
          Effect.gen(function* () {
            const id = callID === undefined ? Tool.CallID.make(`call_${Identifier.ascending()}`) : yield* callID
            yield* annotateCall(name, id, context)
            if (callID === undefined) yield* permission.nested(id, context.id)
            const phase = phaseContext(context, id)
            const event = yield* beforeExecute(name, tool, input, phase)
            const selected = event.tool === name ? tool : tools.get(event.tool)
            // A renamed call to a missing tool fails as it does on dev, before the after hook.
            if (!selected)
              return yield* new Tool.Error({ message: `Tool is not available for this request: ${event.tool}` })
            // A rename runs the other tool directly, as a direct call does. Its result is saved whole, so `wait`
            // returns it without reconnecting: a renamed call need not survive a suspend.
            if (event.tool !== name) {
              const execution = yield* executeTool(selected, event.tool, event.input, phase, tools)
              const result = Schema.decodeUnknownOption(Settled)(CodeModeTool.jsonValue(execution))
              if (Option.isNone(result))
                return yield* new Tool.Error({
                  message: `Tool "${event.tool}" returned a result that is not JSON.`,
                })
              return { callID: id, result: result.value }
            }
            const spec = durableSpec(tool)
            if (spec === undefined) return yield* new Tool.Error({ message: `Tool "${name}" cannot run durably.` })
            // The data start returns, remembered as soon as it exists: a failure after this point leaves work nothing
            // will wait on, so it has to be stopped here.
            let data: Schema.Json | undefined
            const started = yield* Effect.gen(function* () {
              const decoded = yield* decode(tool, event.input, true)
              // Saved before the work begins: a value JSON cannot hold would otherwise only fail after it started.
              const savedInput = jsonInput(event.input, decoded)
              data = yield* Effect.suspend(() => spec.start(decoded, { ...phase, tool: calls(tools, phase) })).pipe(
                Effect.mapError(settleError),
              )
              // The data is saved into the script, so it must be JSON before the call returns it.
              const stored = yield* Effect.suspend(() => {
                const stored = CodeModeTool.jsonValue(data)
                return stored === undefined
                  ? Effect.fail(new Tool.Error({ message: `Tool "${name}" returned data that is not JSON.` }))
                  : Effect.succeed(stored)
              })
              return { callID: id, ...(savedInput === undefined ? {} : { input: savedInput }), data: stored }
            }).pipe(
              // Once start returned its data, a failure or interrupt while saving the call strands the work.
              Effect.onExit((exit) => {
                if (data === undefined || Exit.isSuccess(exit)) return Effect.void
                const work = data
                return Effect.ignoreCause(spec.cancel(work, phase))
              }),
              toResult,
            )
            // A start that failed after its before hook still reports through the after hook, like a direct call.
            if (Result.isFailure(started)) return yield* fail(tool, name, event.input, phase, started.failure)
            return started.success
          }),
        )
      }),
      wait: Effect.fn("Tool.durable.wait")(function* (name, tool, data, context) {
        const stored = decodeSaved(data)
        if (Option.isNone(stored))
          return yield* new Tool.Error({ message: `Tool "${name}" cannot resume its durable call.` })
        const record = stored.value
        // A renamed call already ran to completion: its saved result is the outcome, not work to reconnect to.
        if ("result" in record) return record.result
        const spec = durableSpec(tool)
        if (spec === undefined)
          return yield* new Tool.Error({ message: `Tool "${name}" cannot resume its durable call.` })
        yield* annotateCall(name, record.callID, context)
        return yield* Effect.scoped(
          Effect.gen(function* () {
            const id = record.callID
            if (callID === undefined) yield* permission.nested(id, context.id)
            const phase = phaseContext(context, id)
            const execution = yield* Effect.suspend(() =>
              spec.wait(record.data, { ...phase, tool: calls(tools, phase) }),
            ).pipe(
              Effect.flatMap((result) => settle(tool, result, true)),
              Effect.mapError(settleError),
              toResult,
            )
            return yield* complete(tool, name, record.input, phase, execution)
          }),
        )
      }),
      cancel: Effect.fn("Tool.durable.cancel")(function* (name, tool, data, context) {
        const stored = decodeSaved(data)
        if (Option.isNone(stored)) return
        const record = stored.value
        if ("result" in record) return
        const spec = durableSpec(tool)
        if (spec === undefined) return
        yield* annotateCall(name, record.callID, context)
        yield* Effect.suspend(() => spec.cancel(record.data, context)).pipe(Effect.mapError(settleError))
      }),
    })

    type CachedCatalog = {
      readonly inventory: CodeModeTool.Inventory
      readonly value: CodeModeCatalog.Inventory
      readonly definition: ToolDefinition
    }
    let catalogData: Data | undefined
    const catalogs = new Map<string, CachedCatalog>()
    const state = State.create<Data, Editor>({
      name: "tool",
      initial: () => ({
        tools: new Map(),
        definitions: new Map(),
        namespaces: new Map(),
        errors: [],
      }),
      editor: (editor) => ({
        list: () => Array.from(editor.tools.values()),
        get: (id) => editor.tools.get(id),
        namespace: (namespace) => {
          const error = namespaceError(namespace.name)
          if (error) {
            editor.errors.push({ kind: "namespace", name: namespace.name, namespace: namespace.name, error })
            return
          }
          editor.namespaces.set(namespace.name, { ...namespace })
        },
        add: (tool) => {
          const id = effectiveName(tool)
          commit(editor, id, { ...tool, id })
        },
        update: (id, update) => {
          const current = editor.tools.get(id)
          if (!current) return
          const draft: Types.Mutable<RegisteredTool> = {
            ...current,
            options: cloneOptions(current.options),
          }
          update(draft)
          draft.name = current.name
          draft.id = id
          if (draft.options?.namespace !== current.options?.namespace)
            draft.options = { ...draft.options, namespace: current.options?.namespace }
          commit(editor, id, draft)
        },
        remove: (id) => {
          editor.tools.delete(id)
          editor.definitions.delete(id)
        },
      }),
      notify: (value) => {
        catalogData = undefined
        catalogs.clear()
        return Effect.forEach(
          value.errors,
          ({ kind, name, namespace, error }) =>
            Effect.logError(`Skipping invalid ${kind} registration`, {
              name,
              namespace,
              error: error.message,
            }),
          { discard: true },
        )
      },
    })

    yield* flags.changes().pipe(
      Stream.runForEach(() => state.reload()),
      Effect.forkScoped({ startImmediately: true }),
    )

    return Service.of({
      transform: state.transform,
      reload: state.reload,
      list: () => Effect.sync(() => Array.from(state.get().tools.values())),
      codeModeTools: (paths) => Effect.sync(() => new Map(codeModeTools(state.get().tools, paths))),
      snapshot: Effect.fn("Tool.snapshot")((input, options) =>
        Effect.gen(function* () {
          const policy = input ?? PermissionPolicy.empty
          // Without Code Mode its tools would be unreachable, so expose them as direct tools instead.
          const codeModeEnabled = codeModeAvailable(policy)
          const mode = options?.mode ?? CodeModeTool.plain
          const data = state.get()
          if (catalogData !== data) {
            catalogData = data
            catalogs.clear()
          }
          const hidden = options?.tools?.hidden
          const only = options?.tools?.only
          const keepDirect = options?.tools?.direct
          const direct = new Map<string, Tool.Info>()
          const codemodeEntries: Array<[string, Tool.Info]> = []
          for (const [name, tool] of data.tools) {
            if (hidden?.has(name)) continue
            if (only && !only.has(name)) continue
            if (PermissionPolicy.isActionDenied(policy, tool.options?.permission ?? name)) continue
            if (codeModeEnabled && defaultCodeMode(tool) && !keepDirect?.has(name)) {
              codemodeEntries.push([name, tool])
              continue
            }
            direct.set(name, tool)
          }
          // Every tool this request offers, directly or inside Code Mode, which a call's `tool.call` may reach.
          const reachable = new Map([...direct, ...codemodeEntries])
          const codemode = !codeModeEnabled
            ? undefined
            : (() => {
                const fetch = !PermissionPolicy.isActionDenied(policy, "webfetch")
                const key = `${mode.full ? "1" : "0"}${mode.repl ? "1" : "0"}${fetch ? "1" : "0"}\0${codemodeEntries.map(([name]) => name).join("\0")}`
                // Discovery is immutable for a registry revision and visible tool set. Keep executors
                // fresh, but share the inventory, whose prepared runtime and much larger rendered catalog
                // are cached by identity, and the execute tool's definition across steps.
                const cached = catalogs.get(key)
                if (cached) {
                  catalogs.delete(key)
                  catalogs.set(key, cached)
                }
                const inventory: CodeModeTool.Inventory = cached?.inventory ?? {
                  tools: new Map(codemodeEntries),
                  registry: data.tools,
                  namespaces: data.namespaces,
                  definitions: data.definitions,
                }
                const tool = CodeModeTool.create({
                  inventory,
                  mode,
                  executeTool: (name, item, input, context) => run(reachable, item, name, input, context, reachable),
                  permission,
                  services: options?.services,
                  api: options?.api,
                  agents: options?.agents,
                  durable: durableRunner(reachable),
                  handoff,
                  db: database?.db,
                  repl,
                  offers: (id) => direct.has(id),
                  fetch,
                })
                const entry = cached ?? {
                  inventory,
                  value: CodeModeTool.catalog(inventory),
                  definition: definition(tool),
                }
                if (!cached) {
                  if (catalogs.size >= CATALOG_CACHE_LIMIT) {
                    const oldest = catalogs.keys().next().value
                    if (oldest !== undefined) catalogs.delete(oldest)
                  }
                  catalogs.set(key, entry)
                }
                return { tool, inventory, catalog: entry.value, definition: entry.definition }
              })()
          return {
            ...(codemode === undefined ? {} : { codeModeCatalog: codemode.catalog }),
            definitions: [
              ...Array.from(direct)
                .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
                .map(([name]) => data.definitions.get(name)!),
              ...(codemode ? [codemode.definition] : []),
            ],
            execute: Effect.fnUntraced(function* (input: Parameters<Snapshot["execute"]>[0]) {
              const call: Call = {
                sessionID: input.sessionID,
                agent: input.agent,
                messageID: input.messageID,
                id: Tool.CallID.make(input.call.id),
                progress: input.progress ?? (() => Effect.void),
                cancel: input.cancel,
              }
              const context: Tool.Context = { ...call, tool: calls(reachable, call) }
              const initialName = input.definitions?.get(input.call.name)?.name ?? input.call.name
              const initial = initialName === "execute" && codemode ? codemode.tool : direct.get(initialName)
              let executeOffered: boolean | undefined
              const offersExecute = () =>
                (executeOffered ??=
                  !input.definitions || Array.from(input.definitions.values()).some((item) => item.name === "execute"))
              const initialCodemode =
                codemode !== undefined && initialName !== "execute" && !direct.has(initialName) && offersExecute()
              const event = yield* beforeExecute(
                input.call.name,
                initial,
                input.call.input,
                initialCodemode ? { ...context, codemode: true } : context,
              )
              const requested = input.definitions?.get(event.tool)
              // Preserve session context removal and alias resolution, now after the repair hook.
              if (!requested && input.definitions && (direct.has(event.tool) || codemode?.tool.name === event.tool))
                return yield* new Tool.Error({ message: `Tool is not available for this request: ${event.tool}` })
              const name = requested?.name ?? event.tool
              // A tool this request only offers inside Code Mode, called by the model at the top level or renamed there by
              // a plugin, runs as a Code Mode call when the request offered execute.
              const found =
                codemode && name !== "execute" && !direct.has(name) && offersExecute()
                  ? CodeModeTool.find(codemode.inventory, name)
                  : undefined
              if (codemode && (name === "execute" || found)) {
                // A planned handoff saves every running script and blocks new ones. Refuse this on the call, before a
                // background receipt could start a job its script would never get to run.
                if (mode.full && handoff.active()) return yield* new Tool.Error({ message: ServerHandoff.REFUSED })
                // Like an execute program, it moves to the background when it runs long.
                let advertised: Set<string> | undefined
                const directOffers =
                  found || !input.definitions
                    ? undefined
                    : (id: string) => {
                        if (!direct.has(id)) return false
                        advertised ??= new Set(Array.from(input.definitions!.values(), (item) => item.name))
                        return advertised.has(id)
                      }
                const run = (ctx: Tool.Context) =>
                  (found
                    ? executeTool(found.registration, found.id, event.input, { ...ctx, codemode: true }, reachable)
                    : executeTool(codemode.tool, name, event.input, ctx, reachable)
                  ).pipe(
                    Effect.provideService(CodeModeSnapshots.Service, snapshots),
                    Effect.provideService(CodeModeTool.DirectOffers, directOffers),
                  )
                const background = yield* CodeModeJob.Current
                if (!background) return yield* run(context)
                if (found)
                  return yield* background(
                    context,
                    run,
                    // Repair strips `background` against shell's Code Mode schema, so read the original call input.
                    mode.full &&
                      found.id === "shell" &&
                      isRecord(input.call.input) &&
                      input.call.input.background === true
                      ? { background: true }
                      : undefined,
                  )
                // Decoded as the tool will and prepared before a job starts, so bad code fails on this call.
                const call: Option.Option<CodeMode.Input & CodeModeJob.Options> = Schema.decodeUnknownOption(
                  codemode.tool.input,
                )(event.input)
                if (Option.isNone(call) || !CodeModeTool.prepare(call.value.code).ok) return yield* run(context)
                return yield* background(context, run, mode.full ? call.value : undefined)
              }
              const tool = direct.get(name)
              if (tool) return yield* executeTool(tool, name, event.input, context, reachable)
              return yield* new Tool.Error({
                message: `No tool named "${name}" is currently available. Please use a tool from the available tool list.`,
              })
            }),
            ...(codemode === undefined
              ? {}
              : {
                  resume: (input: Parameters<NonNullable<Snapshot["resume"]>>[0]) =>
                    Effect.gen(function* () {
                      const app = yield* Effect.serviceOption(App.Service)
                      const call: Call = {
                        sessionID: input.sessionID,
                        agent: input.agent,
                        messageID: input.messageID,
                        id: input.callID,
                        progress: () => Effect.void,
                      }
                      const context: Tool.Context = { ...call, tool: calls(reachable, call) }
                      // Read and validate once, before this call's job starts; a missing snapshot is reported now.
                      const waiting = yield* codemode.tool.resume({ store: snapshots, runID: input.runID, context })
                      if (Option.isNone(waiting)) return Option.none()
                      const job = waiting.value.pipe(
                        // The outer execute's after hook runs once, when the resumed script settles.
                        Effect.flatMap((result) => settle(codemode.tool, result)),
                        Effect.mapError(settleError),
                        // Report a failed wait through the after hook too, as a direct call does.
                        toResult,
                        Effect.flatMap((result) => complete(codemode.tool, "execute", input.input, context, result)),
                        Effect.provideService(CodeModeSnapshots.Service, snapshots),
                      )
                      // The job that runs this wait is outside the session's services, so hand it the version this
                      // snapshot was checked against instead of letting it resolve one from its own context.
                      return Option.some(Option.isSome(app) ? Effect.provideService(job, App.Service, app.value) : job)
                    }),
                }),
          }
        }),
      ),
      check: Effect.fn("Tool.check")(function* (input) {
        if (PermissionPolicy.isActionDenied(input.policy, "execute")) {
          return {
            ok: false,
            error: { kind: "ExecutionFailure", message: "Code Mode is disabled for this agent" },
            toolCalls: [],
          } satisfies CodeMode.Result
        }
        const data = state.get()
        const tools = new Map(
          codeModeTools(data.tools, input.tools)
            .filter(([, tool]) => !PermissionPolicy.isActionDenied(input.policy, tool.options?.permission ?? tool.id))
            .map(([, tool]) => [tool.id, tool] as const),
        )
        const callSeq = yield* Ref.make(0)
        return yield* CodeModeTool.check(
          { tools, namespaces: data.namespaces, definitions: data.definitions },
          {
            ...input,
            mode: input.mode ?? CodeModeTool.plain,
            context: (() => {
              const call = { ...input.context, id: Tool.CallID.make(`call_${input.context.messageID}_execute`) }
              return { ...call, tool: calls(tools, call) }
            })(),
            permission,
          },
          (name, tool, toolInput) =>
            Effect.gen(function* () {
              const index = yield* Ref.getAndUpdate(callSeq, (value) => value + 1)
              const context: Call = {
                ...input.context,
                id: Tool.CallID.make(`call_${input.context.messageID}_${index}`),
                codemode: true,
              }
              return yield* run(tools, tool, name, toolInput, context)
            }),
          durableRunner(
            tools,
            Ref.getAndUpdate(callSeq, (value) => value + 1).pipe(
              Effect.map((index) => Tool.CallID.make(`call_${input.context.messageID}_${index}`)),
            ),
          ),
        )
      }),
      discard: Effect.fn("Tool.discard")(function* (input) {
        const data = state.get()
        const call: Call = {
          sessionID: input.sessionID,
          agent: input.agent,
          messageID: input.messageID,
          id: input.callID,
          progress: () => Effect.void,
        }
        const context: Tool.Context = { ...call, tool: calls(data.tools, call) }
        yield* CodeModeTool.discard({
          runID: input.runID,
          context,
          store: snapshots,
          // Every registered tool, not this request's filtered inventory: an inner shell or durable tool still runs
          // when full_codemode is off or a policy hides it.
          tools: data.tools,
          durable: durableRunner(data.tools),
          repl,
        })
      }),
    })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [
    PluginHooks.node,
    Image.node,
    Permission.node,
    Flag.node,
    Bus.node,
    CodeModeSnapshotFile.node,
    ServerHandoff.node,
    CodeModeRepl.node,
  ],
})
