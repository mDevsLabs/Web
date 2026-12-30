import { Schema, SchemaGetter } from "effect"
import { Framing } from "../../route/framing.js"
import {
  CacheTTL,
  type FinishDetails,
  type TextRequest,
  type NativeMetadata,
  type NativeOptions,
  type StreamEvent,
  type ToolCallEvent,
  type Usage,
} from "../../schema/index.js"
import { JsonObject, knownString, optionalNull, ProviderShared, withUntypedFrames } from "../shared.js"
import type { Lifecycle } from "../utils/lifecycle.js"
import type { ToolStream } from "../utils/tool-stream.js"

export const ADAPTER = "anthropic-messages"
export const DEFAULT_BASE_URL = "https://api.anthropic.com/v1"
export const PATH = "/messages"
export const DEFAULT_MAX_TOKENS = 32_000
export const MIN_THINKING_BUDGET = 1_024

export const SSE_EVENTS = new Set([
  "message",
  "message_start",
  "message_delta",
  "message_stop",
  "content_block_start",
  "content_block_delta",
  "content_block_stop",
  "ping",
  "error",
])
export const framing = Framing.sseEvents(SSE_EVENTS)

export const ContextManagement = Schema.Struct({
  edits: Schema.Array(
    Schema.Struct({
      type: Schema.Literal("compact_20260112"),
      trigger: Schema.optional(
        Schema.Struct({
          type: Schema.Literal("input_tokens"),
          value: Schema.Int.check(Schema.isGreaterThanOrEqualTo(50000)),
        }),
      ),
      pauseAfterCompaction: Schema.optional(Schema.Boolean),
      instructions: Schema.optional(Schema.String),
    }),
  ),
})
export type ContextManagement = typeof ContextManagement.Type

// =============================================================================
// Request Body
// =============================================================================
const AnthropicCacheControl = Schema.Struct({
  type: Schema.tag("ephemeral"),
  ttl: Schema.optional(CacheTTL),
})
const AnthropicServiceTier = knownString<"auto" | "standard_only">()
const AnthropicSpeed = knownString<"fast" | "standard">()

export type AnthropicCacheControl = typeof AnthropicCacheControl.Type

export type AnthropicTextBlock = {
  readonly type: "text"
  readonly text: string
  readonly cache_control?: AnthropicCacheControl
}

// SDK: Base64ImageSource:201 {type:"base64", media_type:"image/jpeg"|... , data}, URLImageSource:3817 {type:"url", url}, FileImageSource:2350 {type:"file", file_id}
// SDK: ImageBlockParam:2356 {source: Base64|URL|File, cache_control, transformations:2381 {oversized_image?}}
type AnthropicImageSource =
  | { readonly type: "base64"; readonly media_type: string; readonly data: string }
  | { readonly type: "url"; readonly url: string }
  | { readonly type: "file"; readonly file_id: string }
const AnthropicImageTransformations = Schema.Struct({
  oversized_image: Schema.optional(Schema.Literals(["downsize", "error"])),
})

export type AnthropicImageBlock = {
  readonly type: "image"
  readonly source: AnthropicImageSource
  readonly cache_control?: AnthropicCacheControl
  readonly transformations?: typeof AnthropicImageTransformations.Type
}

export type AnthropicVideoBlock = {
  readonly type: "video"
  readonly source: AnthropicImageSource
  readonly cache_control?: AnthropicCacheControl
}

// SDK: Base64PDFSource:209 {type:"base64", media_type:"application/pdf", data}, PlainTextSource:2716 {type:"text", media_type:"text/plain", data},
// SDK: URLPDFSource:3823 {type:"url", url}, FileDocumentSource:2344 {type:"file", file_id}, ContentBlockSource:2266 {type:"content", content}
// SDK: DocumentBlockParam:2297 {source: 5-way union, cache_control, citations, context, title}
export type AnthropicDocumentBlock = {
  readonly type: "document"
  readonly source:
    | { readonly type: "base64"; readonly media_type: "application/pdf"; readonly data: string }
    | { readonly type: "text"; readonly media_type: "text/plain"; readonly data: string }
    | { readonly type: "url"; readonly url: string }
    | { readonly type: "file"; readonly file_id: string }
  readonly cache_control?: AnthropicCacheControl
  readonly title?: string
  readonly context?: string
  readonly citations?: { readonly enabled: boolean }
}

export type AnthropicToolUseBlock = {
  readonly type: "tool_use"
  readonly id: string
  readonly name: string
  readonly input: unknown
  readonly cache_control?: AnthropicCacheControl
}

export type AnthropicServerToolUseBlock = Omit<AnthropicToolUseBlock, "type"> & { readonly type: "server_tool_use" }

// Server tool result blocks: web_search_tool_result, code_execution_tool_result,
// and web_fetch_tool_result. The provider executes the tool and inlines the
// structured result into the assistant turn — there is no client tool_result
// round-trip. We round-trip the structured `content` payload as opaque JSON so
// the next request can echo it back when continuing the conversation.
export type AnthropicServerToolResultType =
  "web_search_tool_result" | "code_execution_tool_result" | "web_fetch_tool_result"

export type AnthropicServerToolResultBlock = {
  readonly type: AnthropicServerToolResultType
  readonly tool_use_id: string
  readonly content: unknown
  readonly cache_control?: AnthropicCacheControl
}

// Anthropic accepts either a plain string or an ordered array of text, image, and
// document blocks inside `tool_result.content`. The array form keeps media as native
// model input instead of JSON-stringifying base64 into prompt text.
export type AnthropicToolResultBlock = {
  readonly type: "tool_result"
  readonly tool_use_id: string
  readonly content:
    | string
    | ReadonlyArray<AnthropicTextBlock | AnthropicImageBlock | AnthropicDocumentBlock | AnthropicVideoBlock>
  readonly is_error?: boolean
  readonly cache_control?: AnthropicCacheControl
}

export type AnthropicUserBlock =
  AnthropicTextBlock | AnthropicImageBlock | AnthropicDocumentBlock | AnthropicVideoBlock | AnthropicToolResultBlock
export const AnthropicCompactionBlock = Schema.Struct({
  type: Schema.Literal("compaction"),
  content: Schema.NullOr(Schema.String),
})
export type AnthropicAssistantBlock =
  | typeof AnthropicCompactionBlock.Type
  | AnthropicTextBlock
  | {
      readonly type: "thinking"
      readonly thinking: string
      readonly signature: string
      readonly cache_control?: AnthropicCacheControl
    }
  // Safety-filtered thinking arrives as an opaque encrypted `data` payload with
  // no visible text. It must round-trip verbatim so multi-turn thinking + tool
  // use conversations keep their reasoning continuity.
  | { readonly type: "redacted_thinking"; readonly data: string; readonly cache_control?: AnthropicCacheControl }
  | AnthropicToolUseBlock
  | AnthropicServerToolUseBlock
  | AnthropicServerToolResultBlock

export type AnthropicTool = {
  readonly name: string
  readonly description: string
  readonly input_schema: JsonObject
  readonly cache_control?: AnthropicCacheControl
}

export type AnthropicMessage =
  | { readonly role: "user"; readonly content: ReadonlyArray<AnthropicUserBlock> }
  | { readonly role: "assistant"; readonly content: ReadonlyArray<AnthropicAssistantBlock> }
  | {
      readonly role: "system"
      readonly content: ReadonlyArray<
        | AnthropicTextBlock
        | {
            readonly type: "tool_addition"
            readonly tool: { readonly type: "tool_definition"; readonly definition: AnthropicTool }
          }
        | { readonly type: "tool_removal"; readonly tool: { readonly type: "tool_reference"; readonly name: string } }
      >
      readonly output_config?: { readonly effort: string }
    }

const AnthropicThinkingBlockBinding = Schema.Struct({
  prefix_mismatch_behavior: Schema.optional(knownString<"error" | "drop_block">()),
})

const AnthropicThinkingFields = {
  display: Schema.optional(knownString<"summarized" | "omitted" | "titles" | "updates">()),
  block_binding: Schema.optional(AnthropicThinkingBlockBinding),
}
const AnthropicThinkingEnabled = Schema.Struct({
  type: Schema.tag("enabled"),
  budget_tokens: Schema.Number,
  ...AnthropicThinkingFields,
})
const AnthropicThinkingAdaptive = Schema.Struct({ type: Schema.tag("adaptive"), ...AnthropicThinkingFields })
const AnthropicThinkingDisabled = Schema.Struct({ type: Schema.Literals(["disabled", "between_tools"]) })
const AnthropicThinking = Schema.Union([AnthropicThinkingEnabled, AnthropicThinkingAdaptive, AnthropicThinkingDisabled])
export type AnthropicThinking = typeof AnthropicThinking.Type
export const isThinkingOff = Schema.is(AnthropicThinkingDisabled)

// SDK OutputConfig:2684 {effort?: "low"|"medium"|"high"|"xhigh"|"max"|null, format?: JSONOutputFormat:2399}
const AnthropicJsonOutputFormat = Schema.Struct({
  type: Schema.Literal("json_schema"),
  schema: JsonObject,
})

// SDK Metadata:2649 {user_id?: string|null}
const AnthropicMetadata = Schema.Struct({ user_id: optionalNull(Schema.String) })

// SDK MessageCreateParamsContainer:2596 ContainerParams|string; ContainerParams:2172 {id?, skills?}
const AnthropicContainer = Schema.Union([
  Schema.String,
  Schema.Struct({
    id: optionalNull(Schema.String),
    skills: optionalNull(Schema.Array(JsonObject)),
  }),
])

// =============================================================================
// Provider Options
// =============================================================================
const ThinkingEnabledInput = Schema.Union([
  Schema.Struct({ type: Schema.tag("enabled"), budgetTokens: Schema.Number, ...AnthropicThinkingFields }),
  Schema.Struct({ type: Schema.tag("enabled"), budget_tokens: Schema.Number, ...AnthropicThinkingFields }),
]).pipe(
  Schema.decodeTo(AnthropicThinkingEnabled, {
    decode: SchemaGetter.transform((input) => ({
      type: "enabled" as const,
      budget_tokens: "budgetTokens" in input ? input.budgetTokens : input.budget_tokens,
      display: input.display,
      block_binding: input.block_binding,
    })),
    encode: SchemaGetter.passthrough({ strict: false }),
  }),
)
const Thinking = Schema.Union([ThinkingEnabledInput, AnthropicThinkingAdaptive, AnthropicThinkingDisabled])

const OutputConfigInput = Schema.Struct({
  effort: optionalNull(Schema.String),
  format: optionalNull(AnthropicJsonOutputFormat),
})

// Both key spellings are accepted; `fromRequest` prefers the snake_case one.
export const Options = Schema.Struct({
  /** Advanced in-band compaction. The caller owns checkpoint persistence and recovery. */
  contextManagement: Schema.optional(ContextManagement),
  thinking: Schema.optional(Thinking),
  effort: Schema.optional(Schema.String),
  service_tier: Schema.optional(AnthropicServiceTier),
  serviceTier: Schema.optional(AnthropicServiceTier),
  speed: Schema.optional(AnthropicSpeed),
  metadata: Schema.optional(AnthropicMetadata),
  container: Schema.optional(AnthropicContainer),
  inference_geo: optionalNull(Schema.String),
  inferenceGeo: optionalNull(Schema.String),
  cache_control: Schema.optional(AnthropicCacheControl),
  cacheControl: Schema.optional(AnthropicCacheControl),
  output_config: Schema.optional(OutputConfigInput),
  outputConfig: Schema.optional(OutputConfigInput),
})
export const decodeOptions = ProviderShared.validateWith(Schema.decodeUnknownEffect(Options))

export type ThinkingInput = typeof Thinking.Encoded
/** Caller-facing provider options; unknown keys are accepted and ignored. `Options.Type` is the wire-ready form. */
export type OptionsInput = NativeOptions & typeof Options.Encoded
export type NativeOptionsInput = OptionsInput

type Edit = ContextManagement["edits"][number]

export type AnthropicMessagesBody = {
  readonly context_management?: {
    readonly edits: ReadonlyArray<{
      readonly type: Edit["type"]
      readonly trigger?: Edit["trigger"]
      readonly pause_after_compaction?: boolean
      readonly instructions?: string
    }>
  }
  readonly model: string
  readonly system?: ReadonlyArray<AnthropicTextBlock>
  readonly messages: ReadonlyArray<AnthropicMessage>
  readonly tools?: ReadonlyArray<AnthropicTool>
  readonly tool_choice?:
    | { readonly type: "auto" | "any" | "none"; readonly disable_parallel_tool_use?: boolean }
    | { readonly type: "tool"; readonly name: string; readonly disable_parallel_tool_use?: boolean }
  readonly stream: true
  readonly max_tokens: number
  readonly temperature?: number
  readonly top_p?: number
  readonly top_k?: number
  readonly stop_sequences?: ReadonlyArray<string>
  readonly thinking?: AnthropicThinking
  readonly output_config?: {
    readonly effort?: string
    readonly format?: typeof AnthropicJsonOutputFormat.Type | null
  }
  // SDK top-level passthrough: cache_control:4638, container:4643, inference_geo:4649, metadata:4654, service_tier:4670
  readonly cache_control?: AnthropicCacheControl
  readonly container?: typeof AnthropicContainer.Type | null
  readonly inference_geo?: string | null
  readonly metadata?: typeof AnthropicMetadata.Type
  readonly service_tier?: typeof AnthropicServiceTier.Type
  readonly speed?: typeof AnthropicSpeed.Type
}

const AnthropicIterationUsage = Schema.StructWithRest(
  Schema.Struct({
    input_tokens: optionalNull(Schema.Number),
    output_tokens: Schema.optional(Schema.Number),
    cache_creation_input_tokens: optionalNull(Schema.Number),
    cache_read_input_tokens: optionalNull(Schema.Number),
    server_tool_use: optionalNull(
      Schema.StructWithRest(Schema.Struct({ web_search_requests: Schema.optional(Schema.Number) }), [
        Schema.Record(Schema.String, Schema.Unknown),
      ]),
    ),
    output_tokens_details: optionalNull(
      Schema.StructWithRest(Schema.Struct({ thinking_tokens: Schema.optional(Schema.Number) }), [
        Schema.Record(Schema.String, Schema.Unknown),
      ]),
    ),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
)
const AnthropicUsage = Schema.StructWithRest(
  Schema.Struct({
    ...AnthropicIterationUsage.schema.fields,
    iterations: optionalNull(Schema.Array(AnthropicIterationUsage)),
  }),
  [JsonObject],
)
export type AnthropicUsage = Schema.Schema.Type<typeof AnthropicUsage>

const AnthropicStreamBlock = Schema.StructWithRest(
  Schema.Struct({
    type: Schema.String,
    id: Schema.optional(Schema.String),
    name: Schema.optional(Schema.String),
    text: Schema.optional(Schema.String),
    thinking: Schema.optional(Schema.String),
    signature: Schema.optional(Schema.String),
    // redacted_thinking blocks arrive whole in content_block_start with the
    // encrypted payload in `data`; there is no streaming delta sequence.
    data: Schema.optional(Schema.String),
    input: Schema.optional(Schema.Unknown),
    // *_tool_result blocks arrive whole as content_block_start (no streaming
    // delta) with the structured payload in `content` and the originating
    // server_tool_use id in `tool_use_id`.
    tool_use_id: Schema.optional(Schema.String),
    content: Schema.optional(Schema.Unknown),
  }),
  [JsonObject],
)
export type AnthropicStreamBlock = Schema.Schema.Type<typeof AnthropicStreamBlock>
export const decodeAnthropicStreamBlock = Schema.decodeUnknownOption(AnthropicStreamBlock)

const AnthropicStreamDelta = Schema.StructWithRest(
  Schema.Struct({
    content: optionalNull(Schema.String),
    type: Schema.optional(Schema.String),
    text: Schema.optional(Schema.String),
    thinking: Schema.optional(Schema.String),
    partial_json: Schema.optional(Schema.String),
    signature: Schema.optional(Schema.String),
    stop_reason: optionalNull(Schema.String),
    stop_sequence: optionalNull(Schema.String),
    stop_details: optionalNull(
      Schema.StructWithRest(
        Schema.Struct({ category: optionalNull(Schema.String), explanation: optionalNull(Schema.String) }),
        [JsonObject],
      ),
    ),
  }),
  [JsonObject],
)
export type AnthropicStreamDelta = Schema.Schema.Type<typeof AnthropicStreamDelta>
export const decodeAnthropicStreamDelta = Schema.decodeUnknownOption(AnthropicStreamDelta)

const TypedAnthropicEvent = Schema.StructWithRest(
  Schema.Struct({
    type: Schema.String,
    index: Schema.optional(Schema.Number),
    incomplete: optionalNull(Schema.Boolean),
    message: Schema.optional(
      Schema.StructWithRest(Schema.Struct({ usage: Schema.optional(AnthropicUsage) }), [JsonObject]),
    ),
    content_block: Schema.optional(Schema.Unknown),
    delta: Schema.optional(Schema.Unknown),
    usage: Schema.optional(AnthropicUsage),
    // `type` and `message` are both required per Anthropic's spec, but
    // OpenAI-compatible proxies and gateway translations occasionally drop one
    // or the other; mark them optional so a partial payload still parses and
    // the parser can fall back to whichever field is populated.
    error: Schema.optional(
      Schema.StructWithRest(
        Schema.Struct({ type: Schema.optional(Schema.String), message: Schema.optional(Schema.String) }),
        [JsonObject],
      ),
    ),
  }),
  [JsonObject],
)
export const AnthropicEvent = withUntypedFrames(TypedAnthropicEvent)
export type AnthropicEvent = Schema.Schema.Type<typeof AnthropicEvent>

export interface ParserState {
  readonly provider: TextRequest["model"]["provider"]
  readonly compactions: Readonly<Record<number, string | null>>
  readonly metadataKey: string
  readonly tools: ToolStream.State<number>
  // `streamed` once a `signature_delta` arrived: the first replaces the `content_block_start` signature, later ones append.
  readonly reasoningSignatures: Readonly<Record<number, { readonly signature: string; readonly streamed: boolean }>>
  readonly usage?: Usage
  readonly pendingFinish?: FinishDetails & { readonly native?: NativeMetadata }
  // Hold the last completed tool-call until the next non-fallback block starts
  // or a safe terminal stop_reason arrives, so refused/truncated replies never
  // dispatch a cut-off tool call that happened to close as valid JSON.
  readonly pendingToolCall?: ToolCallEvent
  readonly lifecycle: Lifecycle.State
}

export type StepResult = readonly [ParserState, ReadonlyArray<StreamEvent>]

export const NO_EVENTS: StepResult["1"] = []

export const invalid = ProviderShared.invalidRequest

export const nativeMetadata = (key: string, metadata: Record<string, unknown>): NativeMetadata => ({ [key]: metadata })

export const nativeKeys = Object.keys(Options.fields)

export { AnthropicImageTransformations }
