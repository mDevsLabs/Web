import type { CodeMode } from "@mdevs/mai-codemode"
import { Namespace, type Tool } from "@mdevs/mai-codemode"
import type { Content, Info, Metadata, Result } from "@mdevs/mai-schema/tool"
import { TextBoundary } from "@mdevs/mai-util/text-boundary"
import { Effect, type Schema } from "effect"
import { normalizedName } from "../../tool/runtime.js"
import { CodeModeAgents } from "../agents.js"
import { CodeModeBun } from "../bun.js"
import type { CodeModeCatalog } from "../catalog.js"
import { CodeModeFetch } from "../fetch.js"
import type { ExecuteCall, ExecuteFile, Inventory, Node, ToolNode, Tools } from "./types.js"

/** A value as JSON, or undefined when JSON cannot hold it. */
export function jsonValue(value: unknown): Schema.Json | undefined {
  try {
    const text = JSON.stringify(value)
    return text === undefined ? undefined : JSON.parse(text)
  } catch {
    return undefined
  }
}

// A durable call's input is saved with a suspended run, so a value that isn't JSON is saved as null.
export function jsonClone(value: unknown): Schema.Json {
  return jsonValue(value) ?? null
}

// Rows appear in start order; the same call object arrives at both hooks, so a call finds its row again.
// A call resumed after a suspend arrives as another object with the same key, and finds its row by the key.
export function progressHooks(
  record: <A>(update: (items: Array<ExecuteCall>) => A) => Effect.Effect<A>,
  keys: Map<string, number>,
  shown: { chars: number },
  // psychoscript skips `tool.after` for a call a suspend detached, so a durable call settles from here.
  settled: (call: { readonly key: string }, result: CodeMode.CallResult) => Effect.Effect<void>,
) {
  const start = (call: { readonly key: string }, entry: ExecuteCall) =>
    record((items) => {
      const known = keys.get(call.key)
      if (known !== undefined && known < items.length) {
        items[known] = { ...items[known], status: "running" }
        return
      }
      keys.set(call.key, items.length)
      items.push(entry.input ? { ...entry, input: capInput(entry.input, shown) } : entry)
    })
  const settle = (call: { readonly key: string }, result: CodeMode.CallResult) => {
    const index = keys.get(call.key)
    if (index === undefined) return Effect.void
    const status = result.status === "success" ? "completed" : result.status === "interrupted" ? "interrupted" : "error"
    return record((items) => {
      if (index >= items.length) return
      items[index] = { ...items[index], status }
    })
  }
  return {
    "tool.before": (call) => {
      const input = displayInput(call.input)
      return start(call, { tool: call.name, status: "running", ...(input ? { input } : {}) })
    },
    "tool.after": (call, result) => Effect.andThen(settled(call, result), settle(call, result)),
    // Only listed extension functions get a row; anything else stays out of the TUI.
    "extension.before": (call) => {
      switch (call.name) {
        case "fetch":
          return start(call, { tool: call.name, status: "running", input: CodeModeFetch.display(call.args) })
        case "agent":
        case "agent.start":
        case "llm":
          return start(call, {
            tool: call.name,
            status: "running",
            input: CodeModeAgents.display(call.name, call.args),
          })
        default:
          if (call.extension === "bun")
            return start(call, { status: "running", ...CodeModeBun.display(call.name, call.args) })
          return Effect.void
      }
    },
    "extension.after": settle,
  } satisfies CodeMode.Hooks
}

// A registration's `codemode` option when it holds Code Mode overrides rather than a plain switch.
export const codemodeOverrides = (tool: Info) => {
  const codemode = tool.options?.codemode
  return typeof codemode === "object" && codemode !== null ? codemode : undefined
}

export const isPinned = (registration: Info) =>
  (codemodeOverrides(registration)?.pinned ?? registration.options?.pinned) === true

export type CatalogNode = Node<CodeModeCatalog.Tool>

export function renderCatalog(root: CatalogNode): ReadonlyArray<CodeModeCatalog.Tool | CodeModeCatalog.Namespace> {
  return Array.from(root.children)
    .toSorted(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .flatMap(([name, node]) => {
      const tools = renderCatalog(node)
      const namespace =
        node.namespace === undefined && tools.length === 0
          ? undefined
          : {
              type: "namespace" as const,
              name,
              ...(node.namespace?.description === undefined ? {} : { description: node.namespace.description }),
              tools,
            }
      if (node.tool === undefined) return namespace === undefined ? [] : [namespace]
      if (namespace === undefined) return [node.tool]
      return [node.tool, namespace]
    })
}

export function resultContent(executed: Result) {
  return typeof executed.content === "string"
    ? [{ type: "text" as const, text: executed.content }]
    : (executed.content ?? [])
}

export function resultValue(executed: Result) {
  if (executed.output !== undefined) return executed.output
  const text = resultContent(executed)
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n")
  return text === "" ? null : text
}

export function getNode<T>(root: Node<T>, path: string) {
  return path.split(".").reduce((parent, name) => {
    const child: Node<T> = parent.children.get(name) ?? { children: new Map() }
    parent.children.set(name, child)
    return child
  }, root)
}

export function renderTools(root: ToolNode) {
  const callables = new Map<string, Tool.Tool<never>>()
  const tools = renderChildren(root, [], callables as Map<string, never>)
  for (const [path, tool] of callables) tools[path] = tool as never
  return tools
}

function renderChildren(node: ToolNode, path: ReadonlyArray<string>, callables: Map<string, Tool.Tool<never>>): Tools {
  return Object.fromEntries(
    Array.from(node.children).flatMap(([name, child]) => {
      const next = [...path, name]
      // A record cannot hold both a top-level tool and namespace under the same key.
      if (path.length === 0 && child.tool !== undefined && (child.namespace !== undefined || child.children.size > 0)) {
        const tools: Tools = {}
        flattenTools(child, next, tools)
        return Object.entries(tools)
      }
      return [[name, renderEntry(child, next, callables)]]
    }),
  )
}

function renderEntry(
  node: ToolNode,
  path: ReadonlyArray<string>,
  callables: Map<string, Tool.Tool<never>>,
): Tools[string] {
  const tools = renderChildren(node, path, callables)
  // CodeMode merges this dotted tool path with the nested namespace entry.
  if (node.tool !== undefined && (node.namespace !== undefined || node.children.size > 0))
    callables.set(path.join("."), node.tool as never)
  if (node.namespace !== undefined)
    return Namespace.make({
      description: node.namespace.description,
      tools,
    })
  if (node.tool === undefined) return tools
  if (node.children.size === 0) return node.tool
  return tools
}

function flattenTools(node: ToolNode, path: ReadonlyArray<string>, tools: Tools) {
  if (node.tool !== undefined) tools[path.join(".")] = node.tool
  for (const [name, child] of node.children) flattenTools(child, [...path, name], tools)
}

/** An inventory tool and its registry ID, by registry ID or by the path a program calls it at (`mai.session.search`). */
export const find = (inventory: Inventory, name: string) => {
  const registration = inventory.tools.get(name)
  if (registration) return { id: name, registration }
  const id = name.replaceAll(".", "_")
  const candidate = inventory.tools.get(id)
  if (candidate && qualifiedName(candidate) === name) return { id, registration: candidate }
  const entry = Array.from(inventory.tools).find(([, item]) => qualifiedName(item) === name)
  return entry && { id: entry[0], registration: entry[1] }
}

export function qualifiedName(registration: Info) {
  const normalized = normalizedName(registration)
  if (registration.options?.namespace === undefined) return normalized
  return `${registration.options.namespace}.${normalized}`
}

// Tool inputs arrive as parsed JSON, so the JSON value cast is a boundary fact.
export function displayInput(input: unknown): Record<string, typeof Schema.Json.Type> | undefined {
  if (input === null || input === undefined) return
  if (typeof input !== "object" || Array.isArray(input)) return { input: input as typeof Schema.Json.Type }
  if (Object.keys(input).length === 0) return
  return input as Record<string, typeof Schema.Json.Type>
}

// A call's metadata as its row keeps it. Edits leave out their diffs, which the execute call lists in its own `files`.
export function rowMetadata(metadata: Metadata | undefined) {
  const { files: _, ...rest } = metadata ?? {}
  if (Object.keys(rest).length === 0) return
  // An object stays one through the JSON round trip, so the cast is a boundary fact.
  return jsonValue(rest) as Record<string, typeof Schema.Json.Type> | undefined
}

// Rows are display only, since the tools already got the full input: each string keeps a head, and once one script's
// rows hold the budget, long strings keep a short preview.
const ROW_STRING_CHARS = 16_000
export const ROW_BUDGET_CHARS = 1_000_000
const ROW_PREVIEW_CHARS = 200

export function capInput(input: Record<string, typeof Schema.Json.Type>, shown: { chars: number }) {
  const cap = (value: typeof Schema.Json.Type): typeof Schema.Json.Type => {
    if (typeof value === "string") {
      const limit = shown.chars < ROW_BUDGET_CHARS ? ROW_STRING_CHARS : ROW_PREVIEW_CHARS
      shown.chars += Math.min(value.length, limit)
      return value.length > limit ? `${value.slice(0, limit)}… [${value.length - limit} more chars]` : value
    }
    if (Array.isArray(value)) return value.map(cap)
    if (value !== null && typeof value === "object")
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cap(item)]))
    return value
  }
  return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, cap(value)]))
}

const MISSING_INPUTS_HINT = [
  "No // @input: block was defined in this call; input blocks do not carry over between calls. Define it at the top of `code`:",
  "// @input: name <<'END'",
  "...",
  "END",
].join("\n")

export function formatResult(result: CodeMode.Result, calls: ReadonlyArray<ExecuteCall>, hasInputs = true) {
  const output = result.ok
    ? formatValue(result.value)
    : [
        result.error.message,
        ...(result.error.suggestions ?? []).filter((hint) => !result.error.message.includes(hint)),
        ...(!hasInputs &&
        result.error.kind === "ExecutionFailure" &&
        result.error.message.split("\n", 1)[0] === "ReferenceError: Unknown identifier 'inputs'."
          ? [MISSING_INPUTS_HINT]
          : []),
        ...(result.error.kind === "ToolFailure" ? failedCall(calls) : []),
        ...ranCalls(calls),
      ]
        .join("\n")
        .trim()
  const warnings =
    result.ok && result.warnings && result.warnings.length > 0
      ? `Warnings:\n${result.warnings.map((item) => `- [${item.kind}] ${item.message}`).join("\n")}`
      : undefined
  const logs = result.logs && result.logs.length > 0 ? `Logs:\n${result.logs.join("\n")}` : undefined
  // A program that only logs returns undefined (sent as null); a "null" line before its logs says nothing.
  const value = result.ok && result.value === null && (warnings || logs) ? undefined : output
  return [value, warnings, logs].filter((part) => part !== undefined && part !== "").join("\n\n")
}

// Which call failed, only when one of several calls failed: the row is then the one that stopped the script, and a
// single call needs no pointing out.
function failedCall(calls: ReadonlyArray<ExecuteCall>) {
  const failed = calls.filter((call) => call.status === "error")
  if (failed.length !== 1 || calls.length < 2) return []
  return ["", `Failed call: ${callLine(failed[0], 300)}`]
}

const RAN_CALLS_SHOWN = 10

// What already ran, whatever stopped the script, since a failed script's earlier calls aren't undone and rerunning it
// would repeat them. The latest calls are closest to the failure, so those are the ones listed.
function ranCalls(calls: ReadonlyArray<ExecuteCall>) {
  const ran = calls.filter((call) => call.status === "completed" || call.status === "interrupted")
  if (ran.length === 0) return []
  return [
    "",
    "The following tool calls already ran before the script failed:",
    ...(ran.length > RAN_CALLS_SHOWN ? [`- … ${ran.length - RAN_CALLS_SHOWN} earlier calls`] : []),
    ...ran
      .slice(-RAN_CALLS_SHOWN)
      .map(
        (call) =>
          `- ${callLine(call, 150)}${call.status === "interrupted" ? " (interrupted; it may have partly run)" : ""}`,
      ),
  ]
}

function callLine(call: ExecuteCall, limit: number) {
  const input = JSON.stringify(call.input ?? {})
  return `${call.tool}(${input.length > limit ? `${TextBoundary.head(input, limit)}…` : input})`
}

// Compact JSON: indentation adds tokens on every later step without helping the model. Clients pretty-print it.
function formatValue(value: CodeMode.DataValue) {
  if (typeof value === "string") return value
  return JSON.stringify(value) ?? String(value)
}

export function outputFiles(content: ReadonlyArray<Content>): Array<typeof ExecuteFile.Type> {
  return content.flatMap((part) => {
    if (part.type !== "file") return []
    const prefix = `data:${part.mime};base64,`
    if (!part.uri.startsWith(prefix)) return []
    return [
      {
        data: part.uri.slice(prefix.length),
        mime: part.mime,
        ...(part.name === undefined ? {} : { name: part.name }),
      },
    ]
  })
}
