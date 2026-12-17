import { Effect, Schema } from "effect"
import { Api } from "../api.js"
import { Framing } from "../route/framing.js"
import { HttpTransport } from "../route/transport/http.js"
import { Protocol } from "../route/protocol.js"
import {
  AIError,
  AIErrorReason,
  InvalidProviderOutputError,
  StreamEvent,
  ProviderInternalError,
  UnknownProviderError,
  Usage,
} from "../schema/index.js"
import { classifyProviderFailure } from "../provider-error.js"
import { ProviderShared } from "./shared.js"
import { Lifecycle } from "./utils/lifecycle.js"
import { ToolStream } from "./utils/tool-stream.js"
import { OpenAIFreeform } from "./openai-freeform.js"

import {
  ADAPTER,
  PATH,
  decodeExtraContent,
  ReasoningDetail,
  knownReasoningDetails,
  type OpenAIChatBody,
  OpenAIChatDelta,
  OpenAIChatEvent,
  DONE,
  OpenAIChatStreamEvent,
  type ParserState,
} from "./openai-chat-types.js"
import { fromRequest } from "./openai-chat-request.js"
export * from "./openai-chat-types.js"
export * from "./openai-chat-request.js"

// =============================================================================
// Stream Parsing
// =============================================================================
// Streaming parsers are small state machines: every event returns a new state
// plus the common `StreamEvent`s produced by that event. Tool calls are accumulated
// because OpenAI streams JSON arguments across multiple deltas.
const mapFinishReason = Effect.fnUntraced(function* (event: OpenAIChatEvent, reason: string) {
  switch (reason) {
    case "error":
      return yield* new AIError({
        reason: new UnknownProviderError({
          message: "Provider reported an error (finish_reason: error)",
          body: ProviderShared.encodeJson(event),
        }),
      })
    case "network_error":
      return yield* new AIError({
        reason: new ProviderInternalError({
          message: "Provider reported a network error (finish_reason: network_error)",
          body: ProviderShared.encodeJson(event),
        }),
      })
    case "stop":
    case "end":
      return "stop" as const
    case "length":
    // Z.AI stops with this when the prompt plus the generated output fill the context window.
    case "model_context_window_exceeded":
      return "length" as const
    case "content_filter":
    // Z.AI ends a response its safety review blocked with "sensitive".
    case "sensitive":
      return "content-filter" as const
    case "function_call":
    case "tool_calls":
      return "tool-calls" as const
    default:
      return "unknown" as const
  }
})

// OpenAI Chat reports `prompt_tokens` (inclusive total) with a
// cached-read and cache-write subsets, and `completion_tokens` (inclusive
// total) with a `reasoning_tokens` subset. We pass the inclusive totals
// through and derive the non-cached breakdown so the `AI.Usage` contract is
// satisfied on both sides.
// Providers differ on cache-hit location: OpenAI uses
// `prompt_tokens_details.cached_tokens`, DeepSeek uses
// `prompt_cache_hit_tokens`, Zai uses top-level `cached_tokens`, and
// DigitalOcean uses top-level `cache_read_input_tokens` / `cache_created_input_tokens`.
const mapUsage = (usage: OpenAIChatEvent["usage"], metadataKey: string, frame: OpenAIChatEvent): Usage | undefined => {
  if (!usage) return undefined
  const input = usage.prompt_tokens ?? undefined
  const completion = usage.completion_tokens ?? undefined
  const cached =
    usage.prompt_tokens_details?.cached_tokens ??
    usage.prompt_cache_hit_tokens ??
    usage.cached_tokens ??
    usage.cache_read_input_tokens ??
    undefined
  const cacheWrite = usage.prompt_tokens_details?.cache_write_tokens ?? usage.cache_created_input_tokens ?? undefined
  const reasoning = usage.completion_tokens_details?.reasoning_tokens ?? usage.reasoning_tokens ?? undefined
  // Copilot's Gemini counts reasoning beside `completion_tokens` rather than inside it; the total tells which.
  const output =
    completion !== undefined &&
    reasoning !== undefined &&
    usage.total_tokens === ProviderShared.sumTokens(input, completion, reasoning)
      ? completion + reasoning
      : completion
  const nonCached = ProviderShared.subtractTokens(input, ProviderShared.sumTokens(cached, cacheWrite))
  return new Usage({
    inputTokens: input,
    outputTokens: output,
    nonCachedInputTokens: nonCached,
    cacheReadInputTokens: cached,
    cacheWriteInputTokens: cacheWrite,
    reasoningTokens: reasoning,
    totalTokens: ProviderShared.totalTokens(input, output, usage.total_tokens ?? undefined),
    ...ProviderShared.reportedBilling(usage, frame),
    native: { [metadataKey]: usage },
  })
}

const toolIndexByID = (
  tools: ParserState["tools"],
  pendingTools: ParserState["pendingTools"],
  id: string | undefined,
) => {
  if (!id) return undefined
  const entry = Object.entries({ ...pendingTools, ...tools }).find(([, tool]) => tool?.id === id)
  return entry ? Number(entry[0]) : undefined
}

const reasoningDelta = (
  delta: Schema.Schema.Type<typeof OpenAIChatDelta> | null | undefined,
  configuredField?: string,
) => {
  if (!delta) return undefined
  const fields = new Set([configuredField, "reasoning_content", "reasoning", "reasoning_text"])
  for (const field of fields) {
    if (field === undefined) continue
    const text = delta[field]
    if (typeof text === "string" && text.length > 0) return { field, text }
  }
  return undefined
}

const detailText = (details: ReadonlyArray<ReasoningDetail>, hideKimiSummary: boolean) => {
  const text = details.flatMap((detail) => {
    if (detail.type === "reasoning.text") return detail.text ? [detail.text] : []
    if (detail.type === "reasoning.summary") return detail.summary ? [detail.summary] : []
    // Kimi streams the full thinking through `reasoning_content` and a separate
    // summary through details; show the summary only when nothing else does.
    if (detail.type === "summary") return detail.summary && !hideKimiSummary ? [detail.summary] : []
    return []
  })
  if (text.length > 0) return text.join("")
}

const appendReasoningDetails = (result: Array<ReasoningDetail>, details: ReadonlyArray<ReasoningDetail>) => {
  for (const detail of details) {
    const previous = result.at(-1)
    const merged = previous === undefined ? undefined : mergeReasoningDetails(previous, detail)
    if (merged === undefined) {
      result.push(detail)
      continue
    }
    result[result.length - 1] = merged
  }
}

// Consecutive text or summary deltas of the same kind accumulate into one
// entry; encrypted entries are opaque and never merge.
const mergeReasoningDetails = (previous: ReasoningDetail, detail: ReasoningDetail): ReasoningDetail | undefined => {
  if (conflictingReasoningDetails(previous, detail)) return undefined
  if (previous.type === "reasoning.text" && detail.type === "reasoning.text")
    return {
      ...previous,
      ...detail,
      text: `${previous.text ?? ""}${detail.text ?? ""}`,
      ...mergeDetailIdentity(previous, detail),
    }
  if (previous.type === "reasoning.summary" && detail.type === "reasoning.summary")
    return {
      ...previous,
      ...detail,
      summary: `${previous.summary ?? ""}${detail.summary ?? ""}`,
      ...mergeDetailIdentity(previous, detail),
    }
  if (previous.type === "summary" && detail.type === "summary")
    return { ...previous, ...detail, summary: previous.summary + detail.summary }
}

type DetailIdentity = {
  readonly id?: string | null
  readonly index?: number
  readonly format?: string
  readonly signature?: string | null
}

// The first non-empty signature and format win; a later delta may carry the
// signature for text that streamed earlier.
const mergeDetailIdentity = (previous: DetailIdentity, current: DetailIdentity) => {
  const signature = mergeDetailValue(previous.signature, current.signature)
  const format = mergeDetailValue(previous.format, current.format)
  return {
    ...(signature === undefined ? {} : { signature }),
    ...(format === undefined ? {} : { format }),
  }
}

const mergeDetailValue = <T>(previous: T | undefined, current: T | undefined) =>
  previous || current || (previous !== undefined ? previous : current)

const conflictingReasoningDetails = (previous: DetailIdentity, current: DetailIdentity) =>
  conflictingDetailValue(previous.id, current.id) ||
  conflictingDetailValue(previous.index, current.index) ||
  conflictingDetailValue(previous.format, current.format) ||
  (Boolean(previous.signature) && Boolean(current.signature) && previous.signature !== current.signature)

const conflictingDetailValue = (previous: unknown, current: unknown) =>
  previous !== undefined && previous !== null && current !== undefined && current !== null && previous !== current

const reasoningMetadata = (
  metadataKey: string,
  field: ParserState["reasoningField"],
  details?: ReadonlyArray<ReasoningDetail>,
  opaque?: string,
) => ({
  [metadataKey]: {
    ...(field ? { reasoningField: field } : {}),
    ...(details ? { reasoningDetails: details } : {}),
    ...(opaque ? { reasoningOpaque: opaque } : {}),
  },
})

const step = (state: ParserState, event: OpenAIChatEvent) =>
  Effect.gen(function* () {
    if (event.error) {
      const body = ProviderShared.encodeJson(event)
      return yield* new AIError({
        reason: classifyProviderFailure({
          message: event.error.message,
          status: typeof event.error.code === "number" ? event.error.code : undefined,
          rawBody: body,
        }),
      })
    }
    const events: StreamEvent[] = []
    const choice = event.choices?.[0]
    // Moonshot (and a few other OpenAI-compatible providers) attach usage to
    // `choice.usage` instead of the top-level `usage` field.
    const usage =
      mapUsage(event.usage, state.metadataKey, event) ??
      mapUsage(choice?.usage, state.metadataKey, event) ??
      state.usage
    const rawFinishReason = choice?.finish_reason
    const finish = rawFinishReason
      ? {
          reason: yield* mapFinishReason(event, rawFinishReason),
          raw: choice?.native_finish_reason ?? rawFinishReason,
          ...(rawFinishReason === "content_filter"
            ? {
                detail: ProviderShared.contentFilterCategory(
                  choice?.delta?.copilot_annotations,
                  choice?.content_filter_results,
                ),
              }
            : {}),
        }
      : state.finish
    const delta = choice?.delta
    const toolDeltas = delta?.tool_calls ?? []
    let tools = state.tools
    let pendingTools = state.pendingTools
    let customCalls = state.customCalls
    let latestToolIndex = state.latestToolIndex
    let nextToolIndex = state.nextToolIndex

    let lifecycle = state.lifecycle

    const reasoning = reasoningDelta(delta, state.reasoningField)
    if (
      state.finish !== undefined &&
      toolDeltas.some(
        (tool) =>
          Boolean(tool.id) ||
          Boolean(tool.function?.name) ||
          Boolean(tool.function?.arguments) ||
          Boolean(tool.custom?.input),
      )
    )
      return yield* ProviderShared.eventError(
        ADAPTER,
        "OpenAI Chat received content after the finish reason",
        ProviderShared.encodeJson(event),
      )

    const reasoningField = state.reasoningField ?? reasoning?.field
    const reasoningTextObserved = state.reasoningTextObserved || reasoning !== undefined
    const detailDelta = Array.isArray(delta?.reasoning_details)
      ? knownReasoningDetails(delta.reasoning_details)
      : undefined
    if (detailDelta !== undefined) appendReasoningDetails(state.reasoningDetails, detailDelta)
    const reasoningDetailsObserved = state.reasoningDetailsObserved || detailDelta !== undefined
    const reasoningOpaque = delta?.reasoning_opaque || state.reasoningOpaque
    const deltaMetadata = reasoningMetadata(state.metadataKey, reasoningField)
    const text = detailDelta?.length
      ? (detailText(detailDelta, reasoningTextObserved) ?? reasoning?.text)
      : reasoning?.text
    if (text !== undefined) lifecycle = Lifecycle.reasoningDelta(lifecycle, events, "reasoning-0", text, deltaMetadata)
    else if (
      (reasoningDetailsObserved || reasoningOpaque !== undefined) &&
      !lifecycle.reasoning.has("reasoning-0") &&
      (Boolean(delta?.content) || Boolean(delta?.refusal) || toolDeltas.length > 0)
    )
      lifecycle = Lifecycle.reasoningStart(lifecycle, events, "reasoning-0", deltaMetadata)
    const reasoningEmitted = state.reasoningEmitted || lifecycle.reasoning.has("reasoning-0")

    // Reasoning is one response-wide channel: it stays open alongside text and
    // refusal output so late reasoning deltas and details join the same block,
    // and `finishEvents` closes it once with the complete metadata.
    if (delta?.content) lifecycle = Lifecycle.textDelta(lifecycle, events, "text-0", delta.content)

    if (delta?.refusal) lifecycle = Lifecycle.refused(Lifecycle.textDelta(lifecycle, events, "text-0", delta.refusal))

    // Compatible providers may omit indexes. Prefer durable identity, then use
    // batch position for parallel deltas or the latest call for sparse chunks.
    for (const [position, tool] of toolDeltas.entries()) {
      const matched = toolIndexByID(tools, pendingTools, tool.id || undefined)
      const fallback = toolDeltas.length > 1 ? position : (latestToolIndex ?? position)
      const fallbackTool = tools[fallback] ?? pendingTools[fallback]
      const index =
        tool.index ?? matched ?? (tool.id && fallbackTool?.id && fallbackTool.id !== tool.id ? nextToolIndex : fallback)
      const current = tools[index]
      const pending = pendingTools[index]
      const id = current?.id ?? pending?.id ?? (tool.id || undefined)
      const name = current?.name ?? pending?.name ?? (tool.function?.name || tool.custom?.name || undefined)
      // Custom calls stream raw text; re-encode it as JSON arguments for the call's field.
      const opening = Boolean(tool.custom) && !customCalls.has(index)
      if (opening) customCalls = new Set([...customCalls, index])
      const raw = tool.custom?.input ?? ""
      const fragment = tool.custom
        ? opening
          ? OpenAIFreeform.streamStart(state.custom.get(name ?? ""), raw)
          : OpenAIFreeform.streamDelta(raw)
        : (tool.function?.arguments ?? "")
      const text = `${pending?.input ?? ""}${fragment}`
      const extraContent = pending?.extraContent ?? decodeExtraContent(tool.extra_content)
      latestToolIndex = index
      nextToolIndex = Math.max(nextToolIndex, index + 1)
      if (!current && (!id || !name)) {
        pendingTools = {
          ...pendingTools,
          [index]: { id: id || undefined, name: name || undefined, input: text, extraContent },
        }
        continue
      }
      if (pending) {
        pendingTools = { ...pendingTools }
        delete pendingTools[index]
      }
      const result = ToolStream.appendOrStart(
        ADAPTER,
        tools,
        index,
        {
          id: id || undefined,
          name: name || undefined,
          text,
          native: extraContent && { [state.metadataKey]: { extraContent } },
        },
        "OpenAI Chat tool call delta is missing id or name",
      )
      if (ToolStream.isError(result))
        return yield* new AIError({
          reason: AIErrorReason.make({
            ...result.reason,
            message: result.message,
            cause: result.reason.cause,
            body: ProviderShared.encodeJson(event),
          }),
        })
      tools = result.tools
      if (result.events.length) lifecycle = Lifecycle.start(lifecycle)
      events.push(...result.events)
    }

    const incompleteTools = finish?.reason === "content-filter" || finish?.reason === "length"
    if (finish !== undefined && !incompleteTools && state.finish === undefined && Object.keys(pendingTools).length)
      return yield* ProviderShared.eventError(
        ADAPTER,
        "OpenAI Chat tool call delta is missing id or name",
        ProviderShared.encodeJson(event),
      )

    // Filtering or truncation terminates the response without confirming pending tool calls.
    const finished =
      finish !== undefined && !incompleteTools && state.finish === undefined && Object.keys(tools).length > 0
        ? yield* finishTools(state, tools, customCalls)
        : undefined

    return [
      {
        metadataKey: state.metadataKey,
        tools: finished?.tools ?? tools,
        custom: state.custom,
        customCalls,
        pendingTools,
        toolCallEvents: finished?.events ?? state.toolCallEvents,
        usage,
        finish: state.finish ?? finish,
        lifecycle,
        reasoningField,
        reasoningTextObserved,
        reasoningDetails: state.reasoningDetails,
        reasoningDetailsObserved,
        reasoningOpaque,
        reasoningEmitted,
        latestToolIndex,
        nextToolIndex,
        requireFinishReason: state.requireFinishReason,
      },
      events,
    ] as const
  })

// Custom calls close their JSON fragment before every pending call finishes.
const finishTools = Effect.fnUntraced(function* (
  state: ParserState,
  tools: ParserState["tools"],
  customCalls: ReadonlySet<number>,
) {
  const closed = OpenAIFreeform.close(tools, customCalls, state.custom, state.metadataKey)
  const finished = yield* ToolStream.finishAll(ADAPTER, closed.tools)
  return { tools: finished.tools, events: [...closed.events, ...finished.events] }
})

export const finishEvents = Effect.fnUntraced(function* (state: ParserState) {
  if (state.finish === undefined && state.requireFinishReason)
    return yield* new AIError({
      reason: new InvalidProviderOutputError({
        message: "OpenAI Chat stream ended without finish_reason",
        classification: "incomplete-stream",
        route: ADAPTER,
      }),
    })
  const events: StreamEvent[] = []
  const toolCallEvents =
    state.finish === undefined && Object.keys(state.tools).length > 0
      ? (yield* finishTools(state, state.tools, state.customCalls)).events
      : state.toolCallEvents
  const hasToolCalls = toolCallEvents.length > 0
  const finish = state.finish
    ? { ...state.finish, reason: state.finish.reason === "stop" && hasToolCalls ? "tool-calls" : state.finish.reason }
    : { reason: hasToolCalls ? ("tool-calls" as const) : ("stop" as const) }
  // Snapshot details at publish time so the emitted event never observes later
  // mutation of the accumulated `reasoningDetails` array.
  const metadata = reasoningMetadata(
    state.metadataKey,
    state.reasoningField,
    state.reasoningDetailsObserved ? [...state.reasoningDetails] : undefined,
    state.reasoningOpaque,
  )
  const started =
    (state.reasoningDetailsObserved || state.reasoningOpaque !== undefined) && !state.reasoningEmitted
      ? Lifecycle.reasoningStart(
          state.lifecycle,
          events,
          "reasoning-0",
          reasoningMetadata(state.metadataKey, state.reasoningField),
        )
      : state.lifecycle
  const ended = Lifecycle.reasoningEnd(started, events, "reasoning-0", metadata)
  const lifecycle = toolCallEvents.length ? Lifecycle.start(ended) : ended
  events.push(...toolCallEvents)
  Lifecycle.finish(lifecycle, events, { ...finish, usage: state.usage })
  return events
})

// =============================================================================
// Protocol And OpenAI Route
// =============================================================================
/**
 * The OpenAI Chat protocol — request body construction and the
 * streaming-event state machine. Reused by every route that speaks OpenAI Chat
 * over HTTP+SSE: native OpenAI, DeepSeek, TogetherAI, Cerebras, Baseten,
 * Fireworks, DeepInfra, and (once added) Azure OpenAI Chat.
 */
export const protocol = Protocol.make({
  id: ADAPTER,
  body: {
    from: fromRequest,
  },
  stream: {
    event: OpenAIChatStreamEvent,
    initial: (request) => ({
      metadataKey: request.model.api.metadataKey ?? request.model.provider,
      tools: ToolStream.empty<number>(),
      custom: OpenAIFreeform.tools(request),
      customCalls: new Set<number>(),
      pendingTools: {},
      toolCallEvents: [],
      lifecycle: Lifecycle.initial(),
      reasoningField: request.model.compatibility?.reasoningField,
      reasoningTextObserved: false,
      reasoningDetails: [],
      reasoningDetailsObserved: false,
      reasoningEmitted: false,
      nextToolIndex: 0,
      requireFinishReason: request.model.compatibility?.requireFinishReason ?? true,
    }),
    step: (state: ParserState, event) => (event === DONE ? Effect.succeed([state, []] as const) : step(state, event)),
    terminal: (event) => event === DONE,
    onHalt: finishEvents,
  },
})

export const framing = Framing.sseWithDone
export const httpTransport = HttpTransport.sseJson.with<OpenAIChatBody>().with({ framing })

/** The Chat Completions API, which any host binds with its own base URL and auth. */
export const api = Api.http({
  name: "chat-completions",
  kind: "language",
  protocol,
  path: PATH,
  transport: httpTransport,
})

export * as OpenAIChat from "./openai-chat.js"
