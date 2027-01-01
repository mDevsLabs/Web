import { Effect, Option, Schema } from "effect"
import { classifyProviderFailure } from "../../provider-error.js"
import {
  AIError,
  StreamEvent,
  Usage,
  mergeJsonRecords,
  type FinishDetails,
  type FinishReason,
  type ToolCallEvent,
} from "../../schema/index.js"
import { ProviderShared } from "../shared.js"
import { Lifecycle } from "../utils/lifecycle.js"
import { ToolStream } from "../utils/tool-stream.js"
import {
  ADAPTER,
  AnthropicCompactionBlock,
  NO_EVENTS,
  SSE_EVENTS,
  decodeAnthropicStreamBlock,
  decodeAnthropicStreamDelta,
  nativeMetadata,
  type AnthropicEvent,
  type AnthropicServerToolResultType,
  type AnthropicStreamBlock,
  type AnthropicStreamDelta,
  type AnthropicUsage,
  type ParserState,
  type StepResult,
} from "./types.js"

// =============================================================================
// Stream Parsing
// =============================================================================
const mapFinishReason = (reason: string | null | undefined): FinishReason => {
  if (reason === "end_turn" || reason === "stop_sequence" || reason === "pause_turn") return "stop"
  if (reason === "max_tokens" || reason === "model_context_window_exceeded") return "length"
  if (reason === "tool_use") return "tool-calls"
  if (reason === "refusal") return "content-filter"
  if (reason === "schema_enforcement_failed") return "error"
  return "unknown"
}

const allowsAnthropicToolRelease = (finish: FinishDetails) =>
  ProviderShared.canFinalizeTools(finish.reason) && finish.raw !== "pause_turn"

// Anthropic reports the non-overlapping breakdown natively — its
// `input_tokens` is the *non-cached* count per the Messages API docs, with
// cache reads and writes as separate fields. We sum them to derive the
// inclusive `inputTokens` the rest of the contract expects. Extended
// thinking tokens are included in `output_tokens`; newer responses also
// expose that subset through `output_tokens_details.thinking_tokens`.
const mapUsage = (
  usage: AnthropicUsage | undefined,
  metadataKey: string,
  frame?: AnthropicEvent,
): Usage | undefined => {
  if (!usage) return undefined
  const iterations = usage.iterations?.length ? usage.iterations : [usage]
  const last = usage.iterations?.at(-1)
  const nonCached = ProviderShared.sumTokens(...iterations.map((item) => item.input_tokens ?? undefined))
  const cacheRead = ProviderShared.sumTokens(...iterations.map((item) => item.cache_read_input_tokens ?? undefined))
  const cacheWrite = ProviderShared.sumTokens(
    ...iterations.map((item) => item.cache_creation_input_tokens ?? undefined),
  )
  const inputTokens = ProviderShared.sumTokens(nonCached, cacheRead, cacheWrite)
  const outputTokens = ProviderShared.sumTokens(...iterations.map((item) => item.output_tokens))
  return new Usage({
    inputTokens,
    outputTokens,
    contextTokens:
      last?.type === "message" || last?.type === "fallback_message"
        ? ProviderShared.sumTokens(
            last.input_tokens ?? undefined,
            last.cache_read_input_tokens ?? undefined,
            last.cache_creation_input_tokens ?? undefined,
          )
        : undefined,
    nonCachedInputTokens: nonCached,
    cacheReadInputTokens: cacheRead,
    cacheWriteInputTokens: cacheWrite,
    reasoningTokens:
      ProviderShared.sumTokens(...iterations.map((item) => item.output_tokens_details?.thinking_tokens)) ??
      usage.output_tokens_details?.thinking_tokens,
    webSearches:
      ProviderShared.sumTokens(...iterations.map((item) => item.server_tool_use?.web_search_requests)) ??
      usage.server_tool_use?.web_search_requests,
    totalTokens: ProviderShared.totalTokens(inputTokens, outputTokens, undefined),
    ...ProviderShared.reportedBilling(usage, frame),
    native: { [metadataKey]: usage },
  })
}

// Anthropic emits usage on `message_start` and again on `message_delta` — the
// final delta carries the authoritative totals. Right-biased merge: each
// field prefers `right` when defined, falls back to `left`. `inputTokens` is
// recomputed from the merged breakdown so the inclusive total stays
// consistent with `nonCached + cacheRead + cacheWrite`.
const mergeUsage = (left: Usage | undefined, right: Usage | undefined, metadataKey: string) => {
  if (!left) return right
  if (!right) return left
  const nonCachedInputTokens = right.nonCachedInputTokens ?? left.nonCachedInputTokens
  const cacheReadInputTokens = right.cacheReadInputTokens ?? left.cacheReadInputTokens
  const cacheWriteInputTokens = right.cacheWriteInputTokens ?? left.cacheWriteInputTokens
  const inputTokens = ProviderShared.sumTokens(nonCachedInputTokens, cacheReadInputTokens, cacheWriteInputTokens)
  const outputTokens = right.outputTokens ?? left.outputTokens
  const reasoningTokens = right.reasoningTokens ?? left.reasoningTokens
  return new Usage({
    inputTokens,
    outputTokens,
    contextTokens: right.contextTokens ?? left.contextTokens,
    nonCachedInputTokens,
    cacheReadInputTokens,
    cacheWriteInputTokens,
    reasoningTokens,
    webSearches: right.webSearches ?? left.webSearches,
    totalTokens: ProviderShared.totalTokens(inputTokens, outputTokens, undefined),
    cost: right.cost ?? left.cost,
    native: {
      [metadataKey]: mergeJsonRecords(left.native?.[metadataKey], right.native?.[metadataKey]) ?? {},
    },
  })
}

// Server tool result blocks come whole in `content_block_start` (no streaming
// delta sequence). We convert the payload to a `tool-result` event with
// `providerExecuted: true`. The runtime appends it to the assistant message
// for round-trip; downstream consumers can inspect `result.value` for the
// structured payload.
const SERVER_TOOL_RESULT_NAMES: Record<AnthropicServerToolResultType, string> = {
  web_search_tool_result: "web_search",
  code_execution_tool_result: "code_execution",
  web_fetch_tool_result: "web_fetch",
}

const isServerToolResultType = (type: string): type is AnthropicServerToolResultType => type in SERVER_TOOL_RESULT_NAMES

const serverToolResultEvent = (block: AnthropicStreamBlock, metadataKey: string): StreamEvent | undefined => {
  if (!block.type || !isServerToolResultType(block.type)) return undefined
  const content = block.content ?? null
  const errorPayload = ProviderShared.isRecord(content) && "type" in content ? String(content.type) : ""
  const isError = errorPayload.endsWith("_tool_result_error")
  return StreamEvent.toolResult({
    id: block.tool_use_id ?? "",
    name: SERVER_TOOL_RESULT_NAMES[block.type],
    result: isError ? { type: "error", value: content } : { type: "json", value: content },
    providerExecuted: true,
    // The complete payload is irreducible provider replay state: subsequent
    // stateless requests must round-trip the typed result block verbatim.
    native: nativeMetadata(metadataKey, { blockType: block.type, result: content }),
  })
}

const onMessageStart = (state: ParserState, event: AnthropicEvent): StepResult => {
  const usage = mapUsage(event.message?.usage, state.metadataKey)
  return [usage ? { ...state, usage: mergeUsage(state.usage, usage, state.metadataKey) } : state, NO_EVENTS]
}

const onContentBlockStart = (
  state: ParserState,
  event: AnthropicEvent & { readonly content_block: AnthropicStreamBlock },
): StepResult => {
  const block = event.content_block
  const released = state.pendingToolCall ? [state.pendingToolCall] : NO_EVENTS
  const nextState: ParserState = state.pendingToolCall ? { ...state, pendingToolCall: undefined } : state

  if (block.type === "tool_use" || block.type === "server_tool_use") {
    if (event.index === undefined || !block.id) return [nextState, released]
    const lifecycle = Lifecycle.start(nextState.lifecycle)
    return [
      {
        ...nextState,
        lifecycle,
        tools: ToolStream.start(nextState.tools, event.index, {
          id: block.id,
          name: block.name ?? "",
          input:
            block.input !== undefined && (!ProviderShared.isRecord(block.input) || Object.keys(block.input).length > 0)
              ? ProviderShared.encodeJson(block.input)
              : undefined,
          providerExecuted: block.type === "server_tool_use",
        }),
      },
      [
        ...released,
        StreamEvent.toolInputStart({
          id: block.id,
          name: block.name ?? "",
          providerExecuted: block.type === "server_tool_use" ? true : undefined,
        }),
      ],
    ]
  }

  if (block.type === "text" && block.text !== undefined) {
    const events: StreamEvent[] = [...released]
    const id = `text-${event.index ?? 0}`
    const lifecycle = Lifecycle.textStart(nextState.lifecycle, events, id)
    return [
      { ...nextState, lifecycle: block.text ? Lifecycle.textDelta(lifecycle, events, id, block.text) : lifecycle },
      events,
    ]
  }

  if (block.type === "thinking" && block.thinking !== undefined) {
    const events: StreamEvent[] = [...released]
    const id = `reasoning-${event.index ?? 0}`
    const metadata =
      block.signature === undefined ? undefined : nativeMetadata(nextState.metadataKey, { signature: block.signature })
    const lifecycle = Lifecycle.reasoningStart(nextState.lifecycle, events, id, metadata)
    return [
      {
        ...nextState,
        lifecycle: block.thinking
          ? Lifecycle.reasoningDelta(lifecycle, events, id, block.thinking, metadata)
          : lifecycle,
        reasoningSignatures:
          event.index === undefined || block.signature === undefined
            ? nextState.reasoningSignatures
            : { ...nextState.reasoningSignatures, [event.index]: { signature: block.signature, streamed: false } },
      },
      events,
    ]
  }

  // Redacted thinking surfaces as an empty reasoning part carrying the opaque
  // payload as `redactedData` metadata (same model as Vercel's
  // @ai-sdk/anthropic). The existing content_block_stop closes the part.
  if (block.type === "redacted_thinking" && block.data !== undefined) {
    const events: StreamEvent[] = [...released]
    return [
      {
        ...nextState,
        lifecycle: Lifecycle.reasoningStart(
          nextState.lifecycle,
          events,
          `reasoning-${event.index ?? 0}`,
          nativeMetadata(nextState.metadataKey, { redactedData: block.data }),
        ),
      },
      events,
    ]
  }

  const result = serverToolResultEvent(block, nextState.metadataKey)
  if (!result) return [nextState, released]
  return [{ ...nextState, lifecycle: Lifecycle.start(nextState.lifecycle) }, [...released, result]]
}

const onContentBlockDelta = Effect.fnUntraced(function* (
  state: ParserState,
  event: AnthropicEvent & { readonly delta: AnthropicStreamDelta },
) {
  const delta = event.delta

  if (delta.type === "compaction_delta") {
    if (event.index === undefined || !(event.index in state.compactions) || delta.content === undefined)
      return yield* ProviderShared.eventError(ADAPTER, "Compaction delta is missing its block or content")
    return [
      { ...state, compactions: { ...state.compactions, [event.index]: delta.content } },
      NO_EVENTS,
    ] satisfies StepResult
  }

  if (delta.type === "text_delta" && delta.text) {
    if (!state.lifecycle.text.has(`text-${event.index ?? 0}`)) return [state, NO_EVENTS] satisfies StepResult
    const events: StreamEvent[] = []
    return [
      { ...state, lifecycle: Lifecycle.textDelta(state.lifecycle, events, `text-${event.index ?? 0}`, delta.text) },
      events,
    ] satisfies StepResult
  }

  if (delta.type === "thinking_delta" && delta.thinking) {
    if (!state.lifecycle.reasoning.has(`reasoning-${event.index ?? 0}`)) return [state, NO_EVENTS] satisfies StepResult
    const events: StreamEvent[] = []
    return [
      {
        ...state,
        lifecycle: Lifecycle.reasoningDelta(state.lifecycle, events, `reasoning-${event.index ?? 0}`, delta.thinking),
      },
      events,
    ] satisfies StepResult
  }

  if (delta.type === "signature_delta" && delta.signature !== undefined) {
    const index = event.index ?? 0
    if (!state.lifecycle.reasoning.has(`reasoning-${index}`)) return [state, NO_EVENTS] satisfies StepResult
    return [
      {
        ...state,
        reasoningSignatures: {
          ...state.reasoningSignatures,
          [index]: {
            signature: state.reasoningSignatures[index]?.streamed
              ? state.reasoningSignatures[index].signature + delta.signature
              : delta.signature,
            streamed: true,
          },
        },
      },
      NO_EVENTS,
    ] satisfies StepResult
  }

  if (delta.type === "input_json_delta" && event.index !== undefined) {
    if (!delta.partial_json) return [state, NO_EVENTS] satisfies StepResult
    if (!state.tools[event.index]) return [state, NO_EVENTS] satisfies StepResult
    const result = ToolStream.appendExisting(
      ADAPTER,
      state.tools,
      event.index,
      delta.partial_json,
      "Anthropic Messages tool argument delta is missing its tool call",
    )
    if (ToolStream.isError(result)) return yield* result
    const events: StreamEvent[] = []
    const lifecycle = result.events.length ? Lifecycle.start(state.lifecycle) : state.lifecycle
    events.push(...result.events)
    return [{ ...state, lifecycle, tools: result.tools }, events] satisfies StepResult
  }

  return [state, NO_EVENTS] satisfies StepResult
})

const onContentBlockStop = Effect.fnUntraced(function* (state: ParserState, event: AnthropicEvent) {
  if (event.index === undefined) return [state, NO_EVENTS] satisfies StepResult
  if (event.incomplete) {
    if (event.index in state.compactions) {
      const compactions = { ...state.compactions }
      delete compactions[event.index]
      return [{ ...state, compactions }, NO_EVENTS] satisfies StepResult
    }
    if (state.tools[event.index] !== undefined) {
      return [{ ...state, tools: ToolStream.discard(state.tools, event.index) }, NO_EVENTS] satisfies StepResult
    }
    const events: StreamEvent[] = []
    const lifecycle = Lifecycle.reasoningEnd(
      Lifecycle.textEnd(state.lifecycle, events, `text-${event.index}`),
      events,
      `reasoning-${event.index}`,
    )
    const reasoningSignatures = { ...state.reasoningSignatures }
    delete reasoningSignatures[event.index]
    return [{ ...state, lifecycle, reasoningSignatures }, events] satisfies StepResult
  }
  if (event.index in state.compactions) {
    const { [event.index]: content, ...compactions } = state.compactions
    const events: StreamEvent[] = []
    const lifecycle = Lifecycle.start(state.lifecycle)
    events.push(
      StreamEvent.compaction({
        provider: state.provider,
        text: content,
      }),
    )
    return [{ ...state, compactions, lifecycle }, events] satisfies StepResult
  }
  const result = yield* ToolStream.finish(ADAPTER, state.tools, event.index)
  const events: StreamEvent[] = []
  const resultEvents = result.events ?? []
  const heldCall = resultEvents.find((item): item is ToolCallEvent => item.type === "tool-call")
  const emittedToolEvents = heldCall ? resultEvents.filter((item) => item.type !== "tool-call") : resultEvents
  const releasedPrior = heldCall && state.pendingToolCall ? [state.pendingToolCall] : NO_EVENTS
  const pendingToolCall = heldCall ?? state.pendingToolCall
  const signature = state.reasoningSignatures[event.index]?.signature
  const lifecycle =
    releasedPrior.length || emittedToolEvents.length
      ? Lifecycle.start(state.lifecycle)
      : heldCall
        ? state.lifecycle
        : Lifecycle.reasoningEnd(
            Lifecycle.textEnd(state.lifecycle, events, `text-${event.index}`),
            events,
            `reasoning-${event.index}`,
            signature === undefined ? undefined : nativeMetadata(state.metadataKey, { signature }),
          )
  events.push(...releasedPrior, ...emittedToolEvents)
  const reasoningSignatures = { ...state.reasoningSignatures }
  delete reasoningSignatures[event.index]
  return [
    { ...state, lifecycle, tools: result.tools, reasoningSignatures, pendingToolCall },
    events,
  ] satisfies StepResult
})

const onMessageDelta = (
  state: ParserState,
  event: AnthropicEvent & { readonly delta?: AnthropicStreamDelta },
): StepResult => {
  const usage = mergeUsage(state.usage, mapUsage(event.usage, state.metadataKey, event), state.metadataKey)
  const stopReason = event.delta?.stop_reason
  const hasStopReason = stopReason !== null && stopReason !== undefined
  const pendingFinish = (() => {
    if (!hasStopReason) return state.pendingFinish

    const stopSequence = event.delta?.stop_sequence
    const finishMetadata =
      stopSequence === null || stopSequence === undefined
        ? state.pendingFinish?.native
        : nativeMetadata(state.metadataKey, { stopSequence })
    const category = event.delta?.stop_details?.category
    const explanation = event.delta?.stop_details?.explanation
    const detail = explanation && category ? `${explanation} (${category})` : explanation || category
    return {
      reason: mapFinishReason(stopReason),
      raw: stopReason,
      ...(detail ? { detail } : {}),
      native: finishMetadata,
    }
  })()
  const released =
    hasStopReason && pendingFinish && allowsAnthropicToolRelease(pendingFinish) && state.pendingToolCall
      ? [state.pendingToolCall]
      : NO_EVENTS
  const pendingToolCall = hasStopReason ? undefined : state.pendingToolCall
  return [
    {
      ...state,
      usage,
      pendingFinish,
      pendingToolCall,
    },
    released,
  ]
}

const onMessageStop = Effect.fnUntraced(function* (state: ParserState) {
  if (Object.keys(state.compactions).length)
    return yield* ProviderShared.eventError(ADAPTER, "Response ended with an incomplete compaction block")
  const finish = state.pendingFinish ?? { reason: "unknown" as const }
  const events: StreamEvent[] =
    allowsAnthropicToolRelease(finish) && state.pendingToolCall ? [state.pendingToolCall] : []
  const lifecycle = events.length ? Lifecycle.start(state.lifecycle) : state.lifecycle
  const closed = Object.entries(state.reasoningSignatures).reduce(
    (current, [index, reasoning]) =>
      Lifecycle.reasoningEnd(
        current,
        events,
        `reasoning-${index}`,
        nativeMetadata(state.metadataKey, { signature: reasoning.signature }),
      ),
    lifecycle,
  )
  const finished = Lifecycle.finish(closed, events, {
    ...finish,
    usage: state.usage,
  })
  return [
    { ...state, lifecycle: finished, tools: ToolStream.empty<number>(), pendingToolCall: undefined },
    events,
  ] satisfies StepResult
})

// Prefix `error.type` so overloads, rate limits, and quota errors are visible
// even when the provider message is generic or empty.
const providerErrorMessage = (event: AnthropicEvent): string => {
  const type = event.error?.type
  const message = event.error?.message
  if (type && message) return `${type}: ${message}`
  return message || type || "Anthropic Messages stream error"
}

const onError = (event: AnthropicEvent) => {
  const message = providerErrorMessage(event)
  const body = ProviderShared.encodeJson(event)
  return Effect.fail(
    new AIError({
      reason: classifyProviderFailure({ message, rawBody: body }),
    }),
  )
}

const STREAM_BLOCK_TYPES = new Set([
  "compaction",
  "text",
  "thinking",
  "redacted_thinking",
  "tool_use",
  "server_tool_use",
])
const STREAM_DELTA_TYPES = new Set([
  "compaction_delta",
  "text_delta",
  "thinking_delta",
  "signature_delta",
  "input_json_delta",
])

const invalidStreamEvent = (event: AnthropicEvent) =>
  Effect.fail(
    ProviderShared.eventError(ADAPTER, "Invalid anthropic/messages stream event", ProviderShared.encodeJson(event)),
  )

export const step = (state: ParserState, event: AnthropicEvent) => {
  if (!SSE_EVENTS.has(event.type)) return Effect.succeed<StepResult>([state, NO_EVENTS])
  if (
    event.type !== "content_block_start" &&
    event.content_block !== undefined &&
    Option.isNone(decodeAnthropicStreamBlock(event.content_block))
  )
    return invalidStreamEvent(event)
  if (
    event.type !== "content_block_delta" &&
    event.delta !== undefined &&
    Option.isNone(decodeAnthropicStreamDelta(event.delta))
  )
    return invalidStreamEvent(event)
  if (event.type === "message_start") return Effect.succeed(onMessageStart(state, event))
  if (event.type === "content_block_start") {
    if (!ProviderShared.isRecord(event.content_block) || typeof event.content_block.type !== "string")
      return invalidStreamEvent(event)
    if (event.content_block.type === "fallback")
      return Effect.succeed<StepResult>([
        state.pendingToolCall ? { ...state, pendingToolCall: undefined } : state,
        NO_EVENTS,
      ])
    if (event.content_block.type === "compaction") {
      const decoded = Schema.decodeUnknownOption(AnthropicCompactionBlock)(event.content_block)
      if (event.index === undefined || Option.isNone(decoded)) return invalidStreamEvent(event)
      const released = state.pendingToolCall ? [state.pendingToolCall] : NO_EVENTS
      return Effect.succeed<StepResult>([
        {
          ...state,
          pendingToolCall: undefined,
          compactions: { ...state.compactions, [event.index]: decoded.value.content },
        },
        released,
      ])
    }
    if (!STREAM_BLOCK_TYPES.has(event.content_block.type) && !isServerToolResultType(event.content_block.type)) {
      const released = state.pendingToolCall ? [state.pendingToolCall] : NO_EVENTS
      return Effect.succeed<StepResult>([
        state.pendingToolCall ? { ...state, pendingToolCall: undefined } : state,
        released,
      ])
    }
    const decoded = decodeAnthropicStreamBlock(event.content_block)
    if (Option.isNone(decoded)) return invalidStreamEvent(event)
    const block = decoded.value
    if (block.type === "tool_use" || block.type === "server_tool_use") {
      if (event.index === undefined)
        return Effect.fail(ProviderShared.eventError(ADAPTER, `Anthropic ${block.type} missing index`))
      if (!block.id)
        return Effect.fail(ProviderShared.eventError(ADAPTER, `Anthropic tool_use missing id at index ${event.index}`))
    }
    return Effect.succeed(onContentBlockStart(state, { ...event, content_block: block }))
  }
  if (event.type === "content_block_delta") {
    if (!ProviderShared.isRecord(event.delta)) return invalidStreamEvent(event)
    if (typeof event.delta.type === "string" && !STREAM_DELTA_TYPES.has(event.delta.type))
      return Effect.succeed<StepResult>([state, NO_EVENTS])
    const decoded = decodeAnthropicStreamDelta(event.delta)
    if (Option.isNone(decoded)) return invalidStreamEvent(event)
    return onContentBlockDelta(state, { ...event, delta: decoded.value })
  }
  if (event.type === "content_block_stop") return onContentBlockStop(state, event)
  if (event.type === "message_delta") {
    const decoded = decodeAnthropicStreamDelta(event.delta)
    if (Option.isNone(decoded)) return invalidStreamEvent(event)
    if (decoded.value.stop_reason === "schema_enforcement_failed") {
      return Effect.fail(
        new AIError({
          reason: new AIError.Provider({
            message: "Anthropic Messages stopped with schema_enforcement_failed",
            body: ProviderShared.encodeJson(event),
            code: "schema_enforcement_failed",
            problem: "incomplete-stream",
          }),
        }),
      )
    }
    return Effect.succeed(onMessageDelta(state, { ...event, delta: decoded.value }))
  }
  if (event.type === "message_stop") return onMessageStop(state)
  if (event.type === "error") return onError(event)
  return Effect.succeed<StepResult>([state, NO_EVENTS])
}
