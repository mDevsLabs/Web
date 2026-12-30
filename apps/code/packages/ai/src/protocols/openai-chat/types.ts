import { Effect, Option, Schema, SchemaGetter, SchemaIssue } from "effect"
import type { AssistantMessage, CacheHint, FinishDetails, StreamEvent, Usage } from "../../schema/index.js"
import { type JsonObject, optionalNull } from "../shared.js"
import type { OpenResponsesOptions } from "../utils/open-responses-options.js"
import type { Lifecycle } from "../utils/lifecycle.js"
import type { ToolStream } from "../utils/tool-stream.js"
import type { OpenAIFreeform } from "../openai-freeform.js"

export const ADAPTER = "openai-chat"
export const RESERVED_REASONING_FIELDS = new Set(["role", "content", "refusal", "tool_calls"])
export const DEFAULT_BASE_URL = "https://api.openai.com/v1"
export const PATH = "/chat/completions"

// =============================================================================
// Request Body
// =============================================================================
export type OpenAIChatCacheControl = { readonly type: "ephemeral"; readonly ttl?: string }

export type OpenAIChatTool =
  | {
      readonly type: "function"
      readonly function: {
        readonly name: string
        readonly description: string
        readonly parameters: JsonObject
        readonly strict?: boolean
      }
      readonly cache_control?: OpenAIChatCacheControl
    }
  | {
      readonly type: "custom"
      readonly custom: {
        readonly name: string
        readonly description: string
        readonly format:
          | { readonly type: "text" }
          | {
              readonly type: "grammar"
              readonly grammar: { readonly syntax: "lark" | "regex"; readonly definition: string }
            }
      }
      readonly cache_control?: OpenAIChatCacheControl
    }

// Gemini's OpenAI-compatible surface carries thought signatures in tool call
// `extra_content` and rejects replayed parallel calls without them:
// https://ai.google.dev/gemini-api/docs/thinking#signatures
const ExtraContent = Schema.Struct({
  google: Schema.Struct({ thought_signature: Schema.String }),
})
export const decodeExtraContent = (value: unknown) =>
  Option.getOrUndefined(Schema.decodeUnknownOption(ExtraContent)(value))

export type OpenAIChatAssistantToolCall =
  | {
      readonly id: string
      readonly type: "function"
      readonly function: { readonly name: string; readonly arguments: string }
      readonly extra_content?: typeof ExtraContent.Type
    }
  | { readonly id: string; readonly type: "custom"; readonly custom: { readonly name: string; readonly input: string } }

// `reasoning_details` carries two dialects. OpenRouter's `reasoning.*` entries
// must be replayed unmodified (`index` included), so they keep every field they
// arrived with. Kimi's OpenAI-compatible surface streams preserved thinking as
// bare `summary` / `encrypted` entries keyed by a stream-only `index`; Kimi does
// not document this publicly, so the handling follows Kimi Code (Kimi's own
// client): merge summary deltas by `index`, replay without `index`, and always
// send `reasoning_content` alongside. Anything else is dropped at the boundary.
const OpenRouterDetailFields = {
  id: Schema.optional(Schema.NullOr(Schema.String)),
  format: Schema.optional(Schema.String),
  index: Schema.optional(Schema.Number),
  signature: Schema.optional(Schema.NullOr(Schema.String)),
}
const ReasoningDetail = Schema.Union([
  Schema.StructWithRest(
    Schema.Struct({
      type: Schema.Literal("reasoning.text"),
      text: Schema.optional(Schema.String),
      ...OpenRouterDetailFields,
    }),
    [Schema.Record(Schema.String, Schema.Unknown)],
  ),
  Schema.StructWithRest(
    Schema.Struct({
      type: Schema.Literal("reasoning.summary"),
      summary: Schema.optional(Schema.String),
      ...OpenRouterDetailFields,
    }),
    [Schema.Record(Schema.String, Schema.Unknown)],
  ),
  Schema.StructWithRest(
    Schema.Struct({ type: Schema.Literal("reasoning.encrypted"), data: Schema.String, ...OpenRouterDetailFields }),
    [Schema.Record(Schema.String, Schema.Unknown)],
  ),
  Schema.Struct({ type: Schema.Literal("summary"), summary: Schema.String, index: Schema.optional(Schema.Number) }),
  Schema.Struct({ type: Schema.Literal("encrypted"), encrypted: Schema.String, index: Schema.optional(Schema.Number) }),
])
export type ReasoningDetail = Schema.Schema.Type<typeof ReasoningDetail>
const decodeReasoningDetail = Schema.decodeUnknownOption(ReasoningDetail)
export const knownReasoningDetails = (details: ReadonlyArray<unknown>) =>
  details.flatMap((detail) => Option.toArray(decodeReasoningDetail(detail)))

export type OpenAIChatTextContent = {
  readonly type: "text"
  readonly text: string
  readonly cache_control?: OpenAIChatCacheControl
}

export type OpenAIChatUserContent =
  | OpenAIChatTextContent
  | { readonly type: "image_url"; readonly image_url: { readonly url: string } }
  | { readonly type: "video_url"; readonly video_url: { readonly url: string } }
  | { readonly type: "input_audio"; readonly input_audio: { readonly data: string; readonly format: string } }
  | { readonly type: "file"; readonly file: { readonly filename: string; readonly file_data: string } }

export type OpenAIChatMessage =
  | { readonly role: "system" | "user"; readonly content: string | ReadonlyArray<OpenAIChatUserContent> }
  | {
      readonly role: "assistant"
      readonly content: string | ReadonlyArray<OpenAIChatTextContent> | null
      readonly tool_calls?: ReadonlyArray<OpenAIChatAssistantToolCall>
      readonly reasoning_content?: string
      readonly reasoning?: string
      readonly reasoning_text?: string
      readonly reasoning_details?: unknown
      readonly reasoning_opaque?: string
      readonly [key: string]: unknown
    }
  | {
      readonly role: "tool"
      readonly tool_call_id: string
      readonly content: string | ReadonlyArray<OpenAIChatTextContent>
    }

export type OpenAIChatBody = {
  readonly model: string
  readonly messages: ReadonlyArray<OpenAIChatMessage>
  readonly tools?: ReadonlyArray<OpenAIChatTool>
  readonly tool_choice?:
    | "auto"
    | "none"
    | "required"
    | { readonly type: "function"; readonly function: { readonly name: string } }
    | { readonly type: "custom"; readonly custom: { readonly name: string } }
  readonly stream: true
  readonly stream_options?: { readonly include_usage: boolean }
  readonly store?: boolean
  readonly prompt_cache_key?: string
  readonly prompt_cache_retention?: string
  readonly prompt_cache_options?: { readonly ttl?: string }
  readonly reasoning_effort?: OpenResponsesOptions.ReasoningEffort
  readonly verbosity?: OpenResponsesOptions.TextVerbosity
  readonly service_tier?: OpenResponsesOptions.ServiceTier
  readonly parallel_tool_calls?: boolean
  readonly metadata?: Readonly<Record<string, string>>
  readonly safety_identifier?: string
  readonly tool_stream?: boolean
  readonly max_completion_tokens?: number
  readonly max_tokens?: number
  readonly temperature?: number
  readonly top_p?: number
  readonly frequency_penalty?: number
  readonly presence_penalty?: number
  readonly seed?: number
  readonly stop?: ReadonlyArray<string>
}

// =============================================================================
// Streaming Event Schema
// =============================================================================
export const OpenAIChatUsage = Schema.StructWithRest(
  Schema.Struct({
    prompt_tokens: optionalNull(Schema.Number),
    completion_tokens: optionalNull(Schema.Number),
    total_tokens: optionalNull(Schema.Number),
    // Provider-specific cache accounting fields.
    cached_tokens: optionalNull(Schema.Number),
    prompt_cache_hit_tokens: optionalNull(Schema.Number),
    cache_read_input_tokens: optionalNull(Schema.Number),
    cache_created_input_tokens: optionalNull(Schema.Number),
    // GitHub Copilot reports reasoning at the top level instead of in `completion_tokens_details`.
    reasoning_tokens: optionalNull(Schema.Number),
    prompt_tokens_details: optionalNull(
      Schema.StructWithRest(
        Schema.Struct({
          cached_tokens: optionalNull(Schema.Number),
          cache_write_tokens: optionalNull(Schema.Number),
        }),
        [Schema.Record(Schema.String, Schema.Unknown)],
      ),
    ),
    completion_tokens_details: optionalNull(
      Schema.StructWithRest(
        Schema.Struct({
          reasoning_tokens: optionalNull(Schema.Number),
          accepted_prediction_tokens: optionalNull(Schema.Number),
          rejected_prediction_tokens: optionalNull(Schema.Number),
        }),
        [Schema.Record(Schema.String, Schema.Unknown)],
      ),
    ),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
)

const OpenAIChatToolCallDeltaFunction = Schema.Struct({
  name: optionalNull(Schema.String),
  arguments: optionalNull(Schema.String),
})

export const OpenAIChatToolCallDelta = Schema.Struct({
  index: optionalNull(Schema.Number),
  id: optionalNull(Schema.String),
  function: optionalNull(OpenAIChatToolCallDeltaFunction),
  custom: optionalNull(Schema.Struct({ name: optionalNull(Schema.String), input: optionalNull(Schema.String) })),
  extra_content: optionalNull(Schema.Unknown),
})

export const OpenAIChatDelta = Schema.StructWithRest(
  Schema.Struct({
    content: optionalNull(Schema.String),
    refusal: optionalNull(Schema.String),
    reasoning_content: optionalNull(Schema.String),
    reasoning: optionalNull(Schema.String),
    reasoning_text: optionalNull(Schema.String),
    reasoning_details: optionalNull(Schema.Unknown),
    // GitHub Copilot's opaque reasoning state, which must be replayed for multi-turn reasoning.
    reasoning_opaque: optionalNull(Schema.String),
    tool_calls: optionalNull(Schema.Array(OpenAIChatToolCallDelta)),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
)

export const OpenAIChatChoice = Schema.StructWithRest(
  Schema.Struct({
    delta: optionalNull(OpenAIChatDelta),
    finish_reason: optionalNull(Schema.String),
    native_finish_reason: optionalNull(Schema.String),
    // Moonshot streams usage on `choice.usage` instead of top-level `usage`.
    usage: optionalNull(OpenAIChatUsage),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
)

const OpenAIChatError = Schema.StructWithRest(
  Schema.Struct({
    code: optionalNull(Schema.Union([Schema.String, Schema.Number])),
    message: optionalNull(Schema.String),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
)

export const OpenAIChatEvent = Schema.StructWithRest(
  Schema.Struct({
    choices: optionalNull(Schema.Array(OpenAIChatChoice)),
    usage: optionalNull(OpenAIChatUsage),
    error: optionalNull(Schema.Union([Schema.String, OpenAIChatError])),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
)
export type OpenAIChatEvent = Schema.Schema.Type<typeof OpenAIChatEvent>
export const DONE = "[DONE]" as const
const decodeOpenAIChatEventEffect = Schema.decodeUnknownEffect(OpenAIChatEvent)

const isNullableString = (v: unknown) => v === undefined || v === null || typeof v === "string"

// Fast-path validation for the 99% streaming delta chunk shape (text/reasoning chunks without usage/error/tool_calls),
// bypassing nested StructWithRest unknown-key cloning on every token while falling back to the full schema for anything else.
const isFastDeltaEvent = (value: unknown): value is OpenAIChatEvent => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false
  const obj = value as Record<string, unknown>
  if (obj.usage != null || obj.error != null) return false
  const choices = obj.choices
  if (choices === undefined || choices === null) return true
  if (!Array.isArray(choices)) return false
  for (let i = 0; i < choices.length; i++) {
    const choice = choices[i]
    if (choice === null || typeof choice !== "object" || Array.isArray(choice)) return false
    const c = choice as Record<string, unknown>
    if (c.usage != null) return false
    if (!isNullableString(c.finish_reason) || !isNullableString(c.native_finish_reason)) return false
    const delta = c.delta
    if (delta === undefined || delta === null) continue
    if (typeof delta !== "object" || Array.isArray(delta)) return false
    const d = delta as Record<string, unknown>
    if (d.tool_calls != null) return false
    if (
      !isNullableString(d.content) ||
      !isNullableString(d.refusal) ||
      !isNullableString(d.reasoning_content) ||
      !isNullableString(d.reasoning) ||
      !isNullableString(d.reasoning_text) ||
      !isNullableString(d.reasoning_opaque)
    )
      return false
  }
  return true
}

const OpenAIChatStreamEventTarget = Schema.declare<OpenAIChatEvent | typeof DONE>(
  (input): input is OpenAIChatEvent | typeof DONE =>
    input === DONE || (typeof input === "object" && input !== null && !Array.isArray(input)),
)

export const OpenAIChatStreamEvent: Schema.Codec<OpenAIChatEvent | typeof DONE, string> = Schema.String.pipe(
  Schema.decodeTo(OpenAIChatStreamEventTarget, {
    decode: SchemaGetter.transformEffect(
      (frame: string): Effect.Effect<OpenAIChatEvent | typeof DONE, SchemaIssue.Issue> => {
        if (frame === DONE) return Effect.succeed(DONE)
        let parsed: unknown
        try {
          parsed = JSON.parse(frame)
        } catch (cause) {
          return Effect.fail(new SchemaIssue.InvalidValue({ message: String(cause) }, frame))
        }
        if (isFastDeltaEvent(parsed)) return Effect.succeed(parsed)
        return decodeOpenAIChatEventEffect(parsed).pipe(Effect.mapError((error) => error.issue))
      },
    ),
    encode: SchemaGetter.transform((event) => (event === DONE ? DONE : JSON.stringify(event))),
  }),
)

export interface PendingToolDelta {
  readonly id?: string
  readonly name?: string
  readonly input: string
  readonly extraContent?: Schema.Schema.Type<typeof ExtraContent>
}

export interface ParserState {
  readonly metadataKey: string
  readonly tools: ToolStream.State<number>
  readonly custom: ReadonlyMap<string, OpenAIFreeform.Custom>
  /** Stream indexes of custom tool calls, whose JSON fragment closes when the call finishes. */
  readonly customCalls: ReadonlySet<number>
  readonly pendingTools: Partial<Record<number, PendingToolDelta>>
  readonly toolCallEvents: ReadonlyArray<StreamEvent>
  readonly usage?: Usage
  readonly finish?: FinishDetails
  readonly lifecycle: Lifecycle.State
  readonly reasoningField?: string
  /** A scalar reasoning field (`reasoning_content`, ...) has carried text in this stream. */
  readonly reasoningTextObserved: boolean
  readonly reasoningDetails: Array<ReasoningDetail>
  readonly reasoningDetailsObserved: boolean
  /** Latest `reasoning_opaque`; interleaved reasoning sends a new one before each tool call. */
  readonly reasoningOpaque?: string
  readonly reasoningEmitted: boolean
  readonly latestToolIndex?: number
  readonly nextToolIndex: number
  /** Where a wire `index` reused by a call with a new `id` now points, so its later chunks follow that call. */
  readonly toolIndexAliases: ReadonlyMap<number, number>
  readonly requireFinishReason: boolean
}

export interface LoweringOptions {
  readonly audioData?: "base64" | "data-url"
  readonly replayReasoningDetails?: boolean
  readonly cacheControl?: (cache: CacheHint | undefined) => OpenAIChatCacheControl | undefined
  readonly toolCallID?: (id: string) => string
  /** Project provider-specific fields from the exact source, even when other messages are dropped during lowering. */
  readonly assistant?: (source: AssistantMessage, message: OpenAIChatMessage) => OpenAIChatMessage
}

export type MessageLoweringOptions = LoweringOptions & {
  readonly metadataKey: string
  readonly requireAssistantContent?: boolean
  readonly custom: ReadonlyMap<string, OpenAIFreeform.Custom>
}
