import { Effect, Option, Schema } from "effect"
import { classifyProviderFailure } from "../../provider-error.js"
import { AIError, StreamEvent, Usage, type FinishReason } from "../../schema/index.js"
import { reportedCode } from "../../utils/provider-codes.js"
import { OpenAIFreeform } from "../openai-freeform.js"
import { ProviderShared } from "../shared.js"
import { Lifecycle } from "../utils/lifecycle.js"
import { ToolStream } from "../utils/tool-stream.js"
import {
  NO_EVENTS,
  OpenResponsesOutputText,
  OpenResponsesReasoningSummaryText,
  messagePhase,
  nativeMetadata,
  type Event,
  type NormalizedEvent,
  type OpenResponsesUsage,
  type OutputItem,
  type ParserState,
  type ReasoningStreamItem,
  type StepResult,
  type StreamItem,
} from "./types.js"

// =============================================================================
// Stream Parsing
// =============================================================================
// Responses-compatible providers put error details at the top level, under `error`, or under
// `response.error`, and gateways reshape them freely: strings, numeric codes, extra fields. Those
// fields decode as opaque values and `errorDetail` reads them defensively, so an error frame can
// only fail on invalid JSON and otherwise always classifies with the raw body as the fallback.
// https://www.openresponses.org/specification
const asText = (value: unknown) =>
  typeof value === "string" && value.length > 0 ? value : typeof value === "number" ? String(value) : undefined

// Responses APIs report `input_tokens` (inclusive total) with a
// cached-read and cache-write subsets, and `output_tokens` (inclusive total)
// with a `reasoning_tokens` subset. Pass the totals through and derive the
// non-cached breakdown.
export const mapUsage = (
  usage: OpenResponsesUsage | null | undefined,
  metadataKey: string,
  ...frames: ReadonlyArray<unknown>
) => {
  if (!usage) return undefined
  const cached = usage.input_tokens_details?.cached_tokens
  const cacheWrite = usage.input_tokens_details?.cache_write_tokens
  const reasoning = usage.output_tokens_details?.reasoning_tokens
  const nonCached = ProviderShared.subtractTokens(usage.input_tokens, ProviderShared.sumTokens(cached, cacheWrite))
  return new Usage({
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    nonCachedInputTokens: nonCached,
    cacheReadInputTokens: cached,
    cacheWriteInputTokens: cacheWrite,
    reasoningTokens: reasoning,
    totalTokens: ProviderShared.totalTokens(usage.input_tokens, usage.output_tokens, usage.total_tokens),
    ...ProviderShared.reportedBilling(usage, ...frames),
    native: { [metadataKey]: usage },
  })
}

// GitHub Copilot lists the filters that ran; the blocking one names its rule in `content_filter_raw`.
const decodeContentFilters = Schema.decodeUnknownOption(
  Schema.Array(
    Schema.Struct({
      source_type: Schema.optional(Schema.String),
      blocked: Schema.optional(Schema.Boolean),
      content_filter_raw: Schema.optional(
        Schema.Array(
          Schema.Struct({
            action: Schema.optional(Schema.String),
            label: Schema.optional(Schema.String),
            result: Schema.optional(Schema.Unknown),
          }),
        ),
      ),
      content_filter_results: Schema.optional(Schema.Unknown),
    }),
  ),
)

const contentFilterCategory = (raw: unknown) => {
  const blocked = Option.getOrElse(decodeContentFilters(raw), () => []).filter((filter) => filter.blocked)
  const filter = blocked.find((item) => item.source_type === "completion") ?? blocked[0]
  if (!filter) return undefined
  return (
    filter.content_filter_raw?.find((rule) => rule.action === "BLOCK" && rule.result === true)?.label ??
    ProviderShared.contentFilterCategory(filter.content_filter_results)
  )
}

const mapFinishReason = (event: Event, hasFunctionCall: boolean): FinishReason => {
  const reason = event.response?.incomplete_details?.reason
  if (reason === undefined) {
    if (hasFunctionCall) return "tool-calls"
    if (event.type === "response.incomplete") return "unknown"
    return "stop"
  }
  if (reason === "max_output_tokens") return "length"
  if (reason === "content_filter") return "content-filter"
  if (reason === "reasoning_deadline_exceeded") return hasFunctionCall ? "tool-calls" : "stop"
  return hasFunctionCall ? "tool-calls" : "unknown"
}

// `response.completed` / `response.incomplete` are clean finishes that emit a
// `finish` event; `response.failed` and `error` are hard failures. All four end
// the stream, so keep this set aligned with `step` and the protocol's terminal predicate.
const TERMINAL_TYPES = new Set(["error", "response.completed", "response.incomplete", "response.failed"])
export const terminal = (event: Event) => TERMINAL_TYPES.has(event.type)

const onOutputTextDelta = (state: ParserState, event: Event, id: string): StepResult => {
  if (!event.delta || state.message?.id !== id) return [state, NO_EVENTS]
  const events: StreamEvent[] = []
  const phase = state.message.phase
  const metadata = nativeMetadata(state, { itemId: id, ...(phase === undefined ? {} : { phase }) })
  const lifecycle = Lifecycle.textStart(state.lifecycle, events, id, metadata)
  return [{ ...state, lifecycle: Lifecycle.textDelta(lifecycle, events, id, event.delta) }, events]
}

const onOutputTextDone = (state: ParserState, event: Event, id: string): StepResult => {
  if (state.message?.id === id) {
    if (state.lifecycle.text.has(id) || event.text === undefined) return [state, NO_EVENTS]
    return onOutputTextDelta(state, { ...event, delta: event.text }, id)
  }
  const events: StreamEvent[] = []
  return [{ ...state, lifecycle: Lifecycle.textEnd(state.lifecycle, events, id) }, events]
}

const decodeMessagePart = Schema.decodeUnknownOption(
  Schema.Union([OpenResponsesOutputText, Schema.Struct({ type: Schema.tag("refusal"), refusal: Schema.String })]),
)

const decodeSummaryPart = Schema.decodeUnknownOption(OpenResponsesReasoningSummaryText)

const decodeReasoningPart = Schema.decodeUnknownOption(
  Schema.Struct({ type: Schema.tag("reasoning_text"), text: Schema.String }),
)

const joinReasoningText = (parts: ReadonlyArray<string | undefined>) => {
  if (!parts.some((part) => part !== undefined && part.length > 0)) return undefined
  return parts.filter((part) => part !== undefined).join("\n\n")
}

const outputItemID = (state: Pick<ParserState, "outputItems">, event: Event) =>
  event.output_index === undefined ? event.item_id : (state.outputItems[event.output_index] ?? event.item_id)

const ITEM_ID_PREFIX: Readonly<Record<string, string>> = {
  message: "msg",
  reasoning: "rs",
  function_call: "fc",
  custom_tool_call: "ctc",
  compaction: "cmp",
}

// An item adopts the id already open in its output slot, since GitHub Copilot
// sends a different id on every event, including the item's own done event.
// Otherwise it keeps its id or gets a locally minted one.
const resolveItem = (
  state: Pick<ParserState, "outputItems">,
  item: StreamItem,
  index: number | undefined,
): OutputItem => ({
  ...item,
  id:
    (index === undefined ? undefined : state.outputItems[index]) ??
    item.id ??
    `${ITEM_ID_PREFIX[item.type] ?? "item"}_${crypto.randomUUID().replaceAll("-", "")}`,
})

// Registered output slots are authoritative for `item_id` routing, and items
// are resolved here so everything downstream can rely on `item.id`.
export const normalize = (state: Pick<ParserState, "outputItems">, input: Event): NormalizedEvent => {
  const item_id = input.item_id === undefined ? undefined : outputItemID(state, input)
  if (!input.item && item_id === input.item_id) return input as NormalizedEvent
  return { ...input, item_id, item: input.item ? resolveItem(state, input.item, input.output_index) : input.item }
}

const startReasoningSummaryPart = (state: ParserState, itemID: string, index: number): StepResult => {
  const item = state.reasoningItems[itemID]
  if (!item || index === 0 || item.summaryParts[index] !== undefined) return [state, NO_EVENTS]

  const events: StreamEvent[] = []
  const lifecycle = Object.entries(item.summaryParts)
    .filter((entry) => entry[1] !== "concluded")
    .reduce(
      (lifecycle, entry) =>
        Lifecycle.reasoningEnd(
          lifecycle,
          events,
          `${itemID}:${entry[0]}`,
          nativeMetadata(state, { itemId: itemID }),
          item.raw || item.corrected ? (item.summary ?? "") : undefined,
        ),
      state.lifecycle,
    )
  return [
    {
      ...state,
      lifecycle: Lifecycle.reasoningStart(
        lifecycle,
        events,
        `${itemID}:${index}`,
        nativeMetadata(state, { itemId: itemID, reasoningEncryptedContent: item.encryptedContent ?? null }),
      ),
      reasoningItems: {
        ...state.reasoningItems,
        [itemID]: {
          ...item,
          summary: undefined,
          raw: undefined,
          final: undefined,
          corrected: undefined,
          summaryParts: {
            ...Object.fromEntries(
              Object.entries(item.summaryParts).map((entry) =>
                entry[1] === "concluded" ? entry : [entry[0], "concluded" as const],
              ),
            ),
            [index]: "active",
          },
        },
      },
    },
    events,
  ]
}

const onReasoningText = (state: ParserState, event: Event, itemID: string): StepResult => {
  const item = state.reasoningItems[itemID]
  const done = event.type.endsWith(".done")
  const text = done ? event.text : event.delta
  if (!item || text === undefined || (!text && event.type !== "response.reasoning_text.done")) return [state, NO_EVENTS]

  // Raw content indexes share the first live block, but each has its own final.
  const raw = event.type === "response.reasoning_text.delta" || event.type === "response.reasoning_text.done"
  const index = raw ? 0 : (event.summary_index ?? 0)
  if (item.summaryParts[index] === "concluded") return [state, NO_EVENTS]
  const [started, emitted] = startReasoningSummaryPart(state, itemID, index)
  const current = started.reasoningItems[itemID]
  const content = event.content_index ?? 0
  const previous = raw ? current.raw?.[content] : current.summary
  if (!text && previous === undefined) return [started, emitted]
  // Both channels feed one live block. A final for the other channel can
  // correct the saved text, but shouldn't append a second copy to the stream.
  const other = raw ? current.summary : current.raw
  const emit = !done || (previous === undefined && other === undefined)
  const value = done ? text : (previous ?? "") + text
  const next: ReasoningStreamItem = {
    ...current,
    ...(raw ? { raw: { ...current.raw, [content]: value } } : { summary: value }),
    final: !done || current.final === "summary" ? current.final : raw ? "raw" : "summary",
    corrected: current.corrected || (!emit && previous !== text),
  }
  const events: StreamEvent[] = [...emitted]
  const lifecycle =
    emit && text ? Lifecycle.reasoningDelta(started.lifecycle, events, `${itemID}:${index}`, text) : started.lifecycle
  return [{ ...started, lifecycle, reasoningItems: { ...started.reasoningItems, [itemID]: next } }, events]
}

// Completed item fields win. Between channels, a part final beats a draft;
// prefer the summary when both are final or both are drafts.
const reasoningText = (item: ReasoningStreamItem | undefined, content?: string) => {
  if (content !== undefined || !item) return content
  if (!item.raw) return item.corrected ? item.summary : undefined
  if (item.summary && item.final !== "raw") return item.summary
  const parts = Object.values(item.raw)
  return item.summary || item.corrected || parts.length > 1 ? parts.join("\n\n") : undefined
}

const reasoningMetadata = (state: ParserState, item: OutputItem) =>
  nativeMetadata(state, { itemId: item.id, reasoningEncryptedContent: item.encrypted_content ?? null })

// Responses APIs normally stream reasoning items in this order:
//   `output_item.added` (reasoning) →
//     `reasoning_summary_part.added` (index=0) →
//     `reasoning_summary_text.delta` →
//     `reasoning_summary_part.done` (index=0) →
//     (repeat for index>0) →
//   `output_item.done` (reasoning).
// `onOutputItemAdded` seeds the per-item entry, while each later part start is
// also an implicit boundary for the previous part. This keeps the common event
// lifecycle ordered when a compatible provider omits or delays a part-done event.
const onOutputItemAdded = (state: ParserState, event: NormalizedEvent): StepResult => {
  const item = event.item
  if (!item) return [state, NO_EVENTS]
  if (item.type === "message") {
    const phase = messagePhase(item.phase)
    // A new message closes earlier messages, including ones that never streamed.
    const events: StreamEvent[] = []
    const lifecycle = [...state.lifecycle.text]
      .filter((id) => id !== item.id)
      .reduce((lifecycle, id) => {
        const openPhase = state.message?.id === id ? state.message.phase : undefined
        return Lifecycle.textEnd(
          lifecycle,
          events,
          id,
          nativeMetadata(state, { itemId: id, ...(openPhase === undefined ? {} : { phase: openPhase }) }),
        )
      }, state.lifecycle)
    return [
      {
        ...state,
        lifecycle,
        message: {
          id: item.id,
          phase: phase === undefined && state.message?.id === item.id ? state.message.phase : phase,
        },
      },
      events,
    ]
  }
  if (item.type === "reasoning") {
    if (state.reasoningItems[item.id] !== undefined) return [state, NO_EVENTS]
    const events: StreamEvent[] = []
    return [
      {
        ...state,
        lifecycle: Lifecycle.reasoningStart(state.lifecycle, events, `${item.id}:0`, reasoningMetadata(state, item)),
        reasoningItems: {
          ...state.reasoningItems,
          [item.id]: {
            encryptedContent: item.encrypted_content,
            summaryParts: { 0: "active" },
          },
        },
      },
      events,
    ]
  }
  if ((item.type !== "function_call" && item.type !== "custom_tool_call") || !item.call_id) return [state, NO_EVENTS]
  if (state.tools[item.id] !== undefined) return [state, NO_EVENTS]
  const custom = item.type === "custom_tool_call"
  const metadata = callMetadata(state, item, custom)
  const events: StreamEvent[] = []
  const lifecycle = Lifecycle.start(state.lifecycle)
  const tools = ToolStream.start(state.tools, item.id, {
    id: item.call_id,
    name: item.name ?? "",
    namespace: item.namespace,
    input: custom ? "" : (item.arguments ?? ""),
    native: metadata,
  })
  const opened = custom
    ? ToolStream.append(tools, item.id, OpenAIFreeform.streamStart(state.custom.get(item.name ?? ""), rawInput(item)))
    : undefined
  return [
    { ...state, lifecycle, tools: opened?.tools ?? tools },
    [
      ...events,
      StreamEvent.toolInputStart({
        id: item.call_id,
        name: item.name ?? "",
        namespace: item.namespace,
        native: metadata,
      }),
      ...(opened?.events ?? []),
    ],
  ]
}

// An async call's flag is kept for replay.
const callMetadata = (state: ParserState, item: OutputItem, custom: boolean) =>
  nativeMetadata(state, {
    ...OpenAIFreeform.metadata(item.id, custom),
    ...(item.async === true ? { async: true } : {}),
  })

const rawInput = (item: OutputItem) => (typeof item.input === "string" ? item.input : "")

const onReasoningSummaryPartAdded = (state: ParserState, event: Event): StepResult => {
  if (event.item_id === undefined || event.summary_index === undefined) return [state, NO_EVENTS]
  return startReasoningSummaryPart(state, event.item_id, event.summary_index)
}

const onReasoningSummaryPartDone = (state: ParserState, event: Event): StepResult => {
  if (event.item_id === undefined || event.summary_index === undefined) return [state, NO_EVENTS]
  const item = state.reasoningItems[event.item_id]
  if (!item) return [state, NO_EVENTS]
  if (item.summaryParts[event.summary_index] !== "active") return [state, NO_EVENTS]
  return [
    {
      ...state,
      reasoningItems: {
        ...state.reasoningItems,
        [event.item_id]: {
          ...item,
          summaryParts: {
            ...item.summaryParts,
            [event.summary_index]: "can-conclude",
          },
        },
      },
    },
    NO_EVENTS,
  ]
}

const onFunctionCallArgumentsDelta = Effect.fnUntraced(function* (state: ParserState, event: Event) {
  if (event.item_id === undefined) return [state, NO_EVENTS] satisfies StepResult
  const tool = state.tools[event.item_id]
  if (!tool) return [state, NO_EVENTS] satisfies StepResult
  const final = event.type === "response.function_call_arguments.done" ? event.arguments : undefined
  if (event.type === "response.function_call_arguments.done" && final === undefined)
    return [state, NO_EVENTS] satisfies StepResult
  if (final !== undefined && !final.startsWith(tool.input))
    return [
      { ...state, tools: ToolStream.start(state.tools, event.item_id, { ...tool, input: final }) },
      NO_EVENTS,
    ] satisfies StepResult
  const delta = final === undefined ? event.delta : final.slice(tool.input.length)
  if (!delta) return [state, NO_EVENTS] satisfies StepResult
  const result = ToolStream.appendExisting(
    state.id,
    state.tools,
    event.item_id,
    delta,
    `${state.name} tool argument delta is missing its tool call`,
  )
  if (ToolStream.isError(result)) return yield* result
  const events: StreamEvent[] = []
  const lifecycle = result.events.length ? Lifecycle.start(state.lifecycle) : state.lifecycle
  events.push(...result.events)
  return [{ ...state, lifecycle, tools: result.tools }, events] satisfies StepResult
})

const onOutputItemDone = Effect.fnUntraced(function* (state: ParserState, item: NormalizedEvent["item"]) {
  if (!item) return [state, NO_EVENTS] satisfies StepResult

  if (item.type === "compaction") {
    if (typeof item.encrypted_content !== "string")
      return yield* ProviderShared.eventError(state.id, "Compaction output is missing its encrypted content")
    if (state.completedCompactions.has(item.id)) return [state, NO_EVENTS] satisfies StepResult
    const events: StreamEvent[] = []
    const lifecycle = Lifecycle.start(state.lifecycle)
    events.push(
      StreamEvent.compaction({
        provider: state.provider,
        id: item.id,
        encrypted: item.encrypted_content,
      }),
    )
    return [
      { ...state, lifecycle, completedCompactions: new Set([...state.completedCompactions, item.id]) },
      events,
    ] satisfies StepResult
  }

  if (item.type === "message") {
    const active = state.message?.id === item.id
    const itemPhase = messagePhase(item.phase)
    const phase = itemPhase === undefined && active ? state.message?.phase : itemPhase
    const parts: ReadonlyArray<unknown> = Array.isArray(item.content) ? item.content : []
    const decoded = parts.flatMap((part) => Option.toArray(decodeMessagePart(part)))
    const content = decoded.map((part) => (part.type === "output_text" ? part.text : part.refusal))
    const text = content.length > 0 ? content.join("") : undefined
    const metadata = nativeMetadata(state, { itemId: item.id, ...(phase === undefined ? {} : { phase }) })
    const events: StreamEvent[] = []
    const refused = decoded.some((part) => part.type === "refusal" && part.refusal !== "")
    const started = refused ? Lifecycle.refused(state.lifecycle) : state.lifecycle
    const lifecycle = text ? Lifecycle.textStart(started, events, item.id, metadata) : started
    return [
      {
        ...state,
        lifecycle: Lifecycle.textEnd(lifecycle, events, item.id, metadata, text),
        message: active ? undefined : state.message,
      },
      events,
    ] satisfies StepResult
  }

  if (item.type === "function_call" || item.type === "custom_tool_call") {
    if (!item.call_id || !item.name) return [state, NO_EVENTS] satisfies StepResult
    const custom = item.type === "custom_tool_call"
    const metadata = callMetadata(state, item, custom)
    const registered = state.tools[item.id] !== undefined
    const started = registered
      ? state.tools
      : ToolStream.start(state.tools, item.id, {
          id: item.call_id,
          name: item.name,
          namespace: item.namespace,
          native: metadata,
        })
    // A custom call's final raw text sets its input, so it finishes without an override.
    const closed = custom
      ? OpenAIFreeform.close(started, [item.id], state.custom, state.metadataKey, rawInput(item))
      : undefined
    const result = yield* ToolStream.finish(
      state.id,
      closed?.tools ?? started,
      item.id,
      custom ? undefined : item.arguments,
    )
    const events: StreamEvent[] = []
    const finished = [...(closed?.events ?? []), ...(result.events ?? [])]
    // A done-only call never streamed a start event, so open its lifecycle here.
    const resultEvents =
      registered || finished.length === 0
        ? finished
        : [
            StreamEvent.toolInputStart({
              id: item.call_id,
              name: item.name,
              namespace: item.namespace,
              native: metadata,
            }),
            ...finished,
          ]
    const lifecycle = resultEvents.length ? Lifecycle.start(state.lifecycle) : state.lifecycle
    events.push(...resultEvents)
    return [
      {
        ...state,
        lifecycle,
        hasFunctionCall:
          resultEvents.some((event) => event.type === "tool-call" || event.type === "tool-input-error") ||
          state.hasFunctionCall,
        tools: result.tools,
      },
      events,
    ] satisfies StepResult
  }

  if (item.type === "reasoning") {
    const metadata = reasoningMetadata(state, item)
    const summaryParts: ReadonlyArray<unknown> = Array.isArray(item.summary) ? item.summary : []
    const summary: Array<string | undefined> = []
    for (const part of summaryParts) {
      const decoded = Option.getOrUndefined(decodeSummaryPart(part))
      // Keep missing entries so the array still matches the provider's summary indexes.
      summary.push(decoded?.text)
    }
    const reasoningParts: ReadonlyArray<unknown> = Array.isArray(item.content) ? item.content : []
    const content: string[] = []
    for (const part of reasoningParts) {
      const decoded = Option.getOrUndefined(decodeReasoningPart(part))
      if (decoded) content.push(decoded.text)
    }
    const reasoningItem = state.reasoningItems[item.id]
    const itemText = joinReasoningText(summary) ?? reasoningText(reasoningItem, joinReasoningText(content))
    const events: StreamEvent[] = []
    if (reasoningItem) {
      const fragments = Object.entries(reasoningItem.summaryParts)
      let lifecycle = state.lifecycle
      for (const [index, status] of fragments) {
        if (status === "concluded") continue
        // Do not repeat earlier summaries that were already emitted as separate fragments.
        const finalText = fragments.length === 1 ? itemText : summary[Number(index)] || reasoningText(reasoningItem)
        lifecycle = Lifecycle.reasoningEnd(lifecycle, events, `${item.id}:${index}`, metadata, finalText)
      }
      const reasoningItems = { ...state.reasoningItems }
      delete reasoningItems[item.id]
      return [{ ...state, lifecycle, reasoningItems }, events] satisfies StepResult
    }
    const lifecycle = Lifecycle.start(state.lifecycle)
    events.push(StreamEvent.reasoningStart({ id: item.id, native: metadata }))
    events.push(StreamEvent.reasoningEnd({ id: item.id, native: metadata, text: itemText }))
    return [{ ...state, lifecycle }, events] satisfies StepResult
  }

  return [state, NO_EVENTS] satisfies StepResult
})

const onResponseFinish = Effect.fnUntraced(function* (state: ParserState, event: Event) {
  let current = state
  const events: StreamEvent[] = []
  if (event.type === "response.completed") {
    const finalizeTools = ProviderShared.canFinalizeTools(mapFinishReason(event, false))
    // An output item's array position is its output index.
    for (const item of (event.response?.output ?? []).map((item, index) => resolveItem(state, item, index))) {
      // Terminal recovery cannot insert a checkpoint before already-emitted content.
      if (item.type === "compaction" && state.lifecycle.started && !state.completedCompactions.has(item.id))
        return yield* ProviderShared.eventError(
          state.id,
          "Cannot recover a compaction checkpoint after output has been emitted",
        )
      const recoverable =
        item.type === "compaction" ||
        (finalizeTools &&
          (item.type === "function_call" || item.type === "custom_tool_call") &&
          current.tools[item.id] !== undefined)
      if (!recoverable) continue
      const [next, emitted] = yield* onOutputItemDone(current, item)
      current = next
      events.push(...emitted)
    }
    if (finalizeTools) {
      // Some compatible providers omit output_item.done even after completing the response.
      const open = OpenAIFreeform.close(
        current.tools,
        Object.keys(current.tools).filter((key) => current.tools[key]?.native?.[current.metadataKey]?.custom === true),
        current.custom,
        current.metadataKey,
      )
      events.push(...open.events)
      const pending = yield* ToolStream.finishAll(current.id, open.tools)
      current = {
        ...current,
        tools: pending.tools,
        hasFunctionCall:
          current.hasFunctionCall ||
          pending.events.some((event) => event.type === "tool-call" || event.type === "tool-input-error"),
      }
      events.push(...pending.events)
    }
  }
  // Some streams omit output_item.done. Reconcile open fragments before finish closes them.
  for (const [id, item] of Object.entries(current.reasoningItems)) {
    const text = reasoningText(item)
    if (text === undefined) continue
    for (const [index, status] of Object.entries(item.summaryParts)) {
      if (status === "concluded") continue
      current = {
        ...current,
        lifecycle: Lifecycle.reasoningEnd(current.lifecycle, events, `${id}:${index}`, undefined, text),
      }
    }
  }
  const reason = mapFinishReason(event, current.hasFunctionCall)
  const lifecycle = Lifecycle.finish(current.lifecycle, events, {
    reason,
    raw: event.response?.incomplete_details?.reason,
    ...(reason === "content-filter" ? { detail: contentFilterCategory(event.response?.content_filters) } : {}),
    // Copilot reports its billing on the terminal event, beside `response`.
    usage: mapUsage(event.response?.usage, current.metadataKey, event, event.response),
    native:
      event.response?.id || event.response?.service_tier
        ? nativeMetadata(current, {
            responseId: event.response.id,
            serviceTier: event.response.service_tier,
          })
        : undefined,
  })
  return [{ ...current, lifecycle }, events] satisfies StepResult
})

/** Error code and message from wherever the frame put them; top-level fields win over nested ones. */
export const errorDetail = (event: Event) => {
  const raw = event.error ?? event.response?.error
  const nested = typeof raw === "string" ? { message: raw } : ProviderShared.isRecord(raw) ? raw : undefined
  return {
    message: asText(event.message) ?? asText(nested?.message),
    code: asText(event.code) ?? asText(nested?.code),
  }
}

// Prefix the code when both are present (`rate_limit_exceeded: Slow down`) so the failure mode is
// visible; fall back to the raw frame rather than a generic message when neither decodes.
export const providerFailure = (event: Event, fallback: string, body = ProviderShared.encodeJson(event)) => {
  const detail = errorDetail(event)
  const summary = detail.message && detail.code ? `${detail.code}: ${detail.message}` : (detail.message ?? detail.code)
  const message = summary ?? (body === "{}" ? fallback : body)
  const status =
    typeof event.status === "number"
      ? event.status
      : typeof event.status_code === "number"
        ? event.status_code
        : undefined
  const reason =
    event.type === "error" &&
    event.error === undefined &&
    event.response === undefined &&
    summary === undefined &&
    status === undefined
      ? new AIError.Provider({ message, body, code: reportedCode(body, undefined), problem: "internal" })
      : classifyProviderFailure({ message, status, rawBody: body })
  return new AIError({ reason })
}

// Callers must pass events through `normalize` first. The OpenAPI requires
// string IDs but imposes no minLength; empty is not missing.
export const step = (state: ParserState, event: NormalizedEvent) => {
  if (event.type === "response.output_text.delta" || event.type === "response.output_text.done") {
    if (event.item_id === undefined) return ProviderShared.eventError(state.id, `${event.type} is missing item_id`)
    return Effect.succeed(
      event.type === "response.output_text.delta"
        ? onOutputTextDelta(state, event, event.item_id)
        : onOutputTextDone(state, event, event.item_id),
    )
  }
  if (event.type === "response.refusal.delta" || event.type === "response.refusal.done") {
    const value = event.type === "response.refusal.delta" ? event.delta : event.refusal
    if (event.item_id === undefined || typeof value !== "string")
      return ProviderShared.eventError(state.id, `${event.type} is malformed`)
    // Only the active message's refusal reaches its text, as with `output_text`.
    const refused =
      state.message?.id === event.item_id && value !== ""
        ? { ...state, lifecycle: Lifecycle.refused(state.lifecycle) }
        : state
    return Effect.succeed(
      event.type === "response.refusal.delta"
        ? onOutputTextDelta(refused, event, event.item_id)
        : onOutputTextDone(refused, { ...event, text: value }, event.item_id),
    )
  }
  if (
    event.type === "response.reasoning.delta" ||
    event.type === "response.reasoning_summary_text.delta" ||
    event.type === "response.reasoning_text.delta" ||
    event.type === "response.reasoning.done" ||
    event.type === "response.reasoning_summary_text.done" ||
    event.type === "response.reasoning_text.done"
  ) {
    if (event.item_id === undefined) return ProviderShared.eventError(state.id, `${event.type} is missing item_id`)
    return Effect.succeed(onReasoningText(state, event, event.item_id))
  }
  if (event.type === "response.reasoning_summary_part.added")
    return event.item_id !== undefined
      ? Effect.succeed(onReasoningSummaryPartAdded(state, event))
      : ProviderShared.eventError(state.id, `${event.type} is missing item_id`)
  if (event.type === "response.reasoning_summary_part.done")
    return event.item_id !== undefined
      ? Effect.succeed(onReasoningSummaryPartDone(state, event))
      : ProviderShared.eventError(state.id, `${event.type} is missing item_id`)
  if (event.type === "response.output_item.added") {
    if (
      event.item?.type === "reasoning" &&
      state.reasoningItems[event.item.id] === undefined &&
      state.lifecycle.reasoning.size > 0
    )
      return ProviderShared.eventError(state.id, `${event.type} started reasoning before the previous item ended`)
    return Effect.succeed(
      onOutputItemAdded(
        event.output_index !== undefined && event.item
          ? { ...state, outputItems: { ...state.outputItems, [event.output_index]: event.item.id } }
          : state,
        event,
      ),
    )
  }
  if (event.type === "response.function_call_arguments.delta" || event.type === "response.function_call_arguments.done")
    return event.item_id !== undefined
      ? onFunctionCallArgumentsDelta(state, event)
      : ProviderShared.eventError(state.id, `${event.type} is missing item_id`)
  if (event.type === "response.custom_tool_call_input.delta")
    return event.item_id !== undefined
      ? onFunctionCallArgumentsDelta(state, {
          ...event,
          type: "response.function_call_arguments.delta",
          delta: OpenAIFreeform.streamDelta(event.delta ?? ""),
        })
      : ProviderShared.eventError(state.id, `${event.type} is missing item_id`)
  if (event.type === "response.output_item.done") return onOutputItemDone(state, event.item)
  if (event.type === "response.completed" || event.type === "response.incomplete") return onResponseFinish(state, event)
  if (event.type === "response.failed") return providerFailure(event, `${state.name} response failed`)
  if (event.type === "error") return providerFailure(event, `${state.name} stream error`)
  return Effect.succeed<StepResult>([state, NO_EVENTS])
}
