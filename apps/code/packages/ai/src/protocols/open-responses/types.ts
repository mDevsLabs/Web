import { Schema, type Effect } from "effect"
import { Protocol } from "../../route/protocol.js"
import type {
  AIError,
  TextRequest,
  MediaPart,
  NativeMetadata,
  StreamEvent,
  ToolChanges,
  ToolDefinition,
} from "../../schema/index.js"
import type { Media } from "../../media.js"
import { JsonObject, lenient, optionalNull, optionalNullish, withUntypedFrames } from "../shared.js"
import type { OpenResponsesOptions } from "../utils/open-responses-options.js"
import type { Lifecycle } from "../utils/lifecycle.js"
import type { ToolStream } from "../utils/tool-stream.js"
import type { OpenAIFreeform } from "../openai-freeform.js"

export const ADAPTER = "open-responses"
export const NAME = "Open Responses"
export const PATH = "/responses"

// =============================================================================
// Request Body
// =============================================================================
export const OpenResponsesInputText = Schema.Struct({
  type: Schema.tag("input_text"),
  text: Schema.String,
})
export const OpenResponsesInputImage = Schema.Struct({
  type: Schema.tag("input_image"),
  image_url: Schema.String,
  detail: Schema.optional(Schema.String),
})
export const OpenResponsesInputFile = Schema.Struct({
  type: Schema.tag("input_file"),
  filename: Schema.optional(Schema.String),
  detail: Schema.optional(Schema.String),
  file_data: Schema.optional(Schema.String),
  file_url: Schema.optional(Schema.String),
})
export type MediaInput =
  | typeof OpenResponsesInputImage.Type
  | typeof OpenResponsesInputFile.Type
  | { readonly type: "input_video"; readonly video_url: string }
  // OpenAI's `video_read` tool reads a video uploaded through the Files API.
  | { readonly type: "input_video_reference"; readonly execution: "server"; readonly file_id: string }
  | {
      readonly type: "input_audio"
      readonly audio_url: string
      readonly format?: { readonly type: "audio/pcm"; readonly sample_rate?: number }
    }
export type OpenResponsesInputContent = typeof OpenResponsesInputText.Type | MediaInput

export const OpenResponsesOutputText = Schema.Struct({
  type: Schema.tag("output_text"),
  text: Schema.String,
})

// Intentionally strict: do not loosen without asking the owner.
export const MessagePhase = Schema.NullOr(Schema.Literals(["commentary", "final_answer"]))
export type MessagePhase = Schema.Schema.Type<typeof MessagePhase>

export const MessageMetadata = Schema.Struct({
  itemId: Schema.optional(Schema.String),
  status: Schema.optional(Schema.String),
  phase: Schema.optional(MessagePhase),
})

export const messagePhase = (value: unknown): MessagePhase | undefined => {
  if (value === null || value === "commentary" || value === "final_answer") return value
  return undefined
}

const OpenResponsesReasoningSummaryText = Schema.Struct({
  type: Schema.tag("summary_text"),
  text: Schema.String,
})

export const OpenResponsesReasoningItem = Schema.Struct({
  type: Schema.tag("reasoning"),
  id: Schema.optionalKey(Schema.String),
  summary: Schema.Array(OpenResponsesReasoningSummaryText),
  encrypted_content: optionalNull(Schema.String),
})

const OpenResponsesWebSearchCall = Schema.StructWithRest(
  Schema.Struct({
    type: Schema.tag("web_search_call"),
    id: Schema.String,
    status: Schema.optional(Schema.String),
    action: optionalNull(JsonObject),
  }),
  [JsonObject],
)

const OpenResponsesFileSearchCall = Schema.StructWithRest(
  Schema.Struct({
    type: Schema.tag("file_search_call"),
    id: Schema.String,
    status: Schema.optional(Schema.String),
    queries: Schema.optional(Schema.Array(Schema.String)),
    results: optionalNull(Schema.Array(JsonObject)),
  }),
  [JsonObject],
)

const OpenResponsesCodeInterpreterCall = Schema.StructWithRest(
  Schema.Struct({
    type: Schema.tag("code_interpreter_call"),
    id: Schema.String,
    status: Schema.optional(Schema.String),
    code: optionalNull(Schema.String),
    container_id: optionalNull(Schema.String),
    outputs: optionalNull(Schema.Array(JsonObject)),
  }),
  [JsonObject],
)

const OpenResponsesMCPCall = Schema.StructWithRest(
  Schema.Struct({
    type: Schema.tag("mcp_call"),
    id: Schema.String,
    status: Schema.optional(Schema.String),
    server_label: Schema.optional(Schema.String),
    name: Schema.optional(Schema.String),
    arguments: Schema.optional(Schema.String),
    output: optionalNull(Schema.String),
    error: Schema.optional(Schema.Unknown),
  }),
  [JsonObject],
)

export const HostedToolItem = Schema.Union([
  OpenResponsesWebSearchCall,
  OpenResponsesFileSearchCall,
  OpenResponsesCodeInterpreterCall,
  OpenResponsesMCPCall,
])
export type HostedToolItem = Schema.Schema.Type<typeof HostedToolItem>

export const CompactionItem = Schema.Struct({
  type: Schema.Literal("compaction"),
  id: optionalNull(Schema.String),
  encrypted_content: Schema.String,
})

// Kept out of the baseline `InputItem` union: only the OpenAI extension accepts it.
export type ConfigurationUpdate = {
  readonly type: "configuration_update"
  readonly reasoning: { readonly effort: OpenResponsesOptions.ReasoningEffort }
}

export type HostedToolReplayItem = { readonly type: string; readonly id: string; readonly [key: string]: unknown }

export type Tool = {
  readonly type: "function"
  readonly name: string
  readonly description: string
  readonly parameters: JsonObject
  readonly strict?: boolean
  readonly async?: true
}

export type CustomTool = {
  readonly type: "custom"
  readonly name: string
  readonly description: string
  readonly format:
    | { readonly type: "text" }
    | { readonly type: "grammar"; readonly syntax: "lark" | "regex"; readonly definition: string }
  readonly async?: true
}

export type HostedTool = { readonly type: string; readonly [key: string]: unknown }

export type NamedTool = { readonly type: "function" | "custom"; readonly name: string }

// `function_call_output.output` accepts either a plain string or an ordered
// array of content items so tools can return images and files in addition to text.
// https://www.openresponses.org/reference
export type InputItem =
  | typeof CompactionItem.Type
  | ConfigurationUpdate
  // Tools added mid-conversation. Only the OpenAI extension lowers it; other hosts fold tool updates.
  | {
      readonly type: "additional_tools"
      readonly role: "developer"
      readonly tools: ReadonlyArray<Tool | CustomTool | HostedTool>
    }
  | { readonly type: "message"; readonly role: "system" | "developer"; readonly content: string }
  | {
      readonly type: "message"
      readonly role: "user"
      readonly content: ReadonlyArray<OpenResponsesInputContent>
      readonly id?: string
      readonly status?: string
    }
  | {
      readonly type: "message"
      readonly id?: string
      readonly role: "assistant"
      readonly content: ReadonlyArray<typeof OpenResponsesOutputText.Type>
      readonly phase?: MessagePhase
      readonly status?: string
    }
  | typeof OpenResponsesReasoningItem.Type
  | {
      readonly type: "function_call"
      readonly id?: string
      readonly call_id: string
      readonly name: string
      readonly namespace?: string
      readonly arguments: string
      readonly status?: string
      readonly async?: true
    }
  | {
      readonly type: "function_call_output" | "custom_tool_call_output"
      readonly call_id: string
      readonly output: string | ReadonlyArray<OpenResponsesInputContent>
    }
  | {
      readonly type: "custom_tool_call"
      readonly id?: string
      readonly call_id: string
      readonly name: string
      readonly input: string
      readonly status?: string
      readonly async?: true
    }
  | HostedToolItem
  | HostedToolReplayItem

// Mutable counterpart of the schema reasoning item so `lowerMessages` can fold
// multiple streamed summary parts into the same item before flushing.
export type OpenResponsesReasoningInput = {
  type: "reasoning"
  id?: string
  summary: Array<{ type: "summary_text"; text: string }>
  encrypted_content?: string | null
}
export type ToolChoice =
  | "auto"
  | "none"
  | "required"
  | NamedTool
  | {
      readonly type: "allowed_tools"
      readonly mode: "auto" | "none" | "required"
      readonly tools: ReadonlyArray<NamedTool>
    }

// Fields shared between the HTTP body and the WebSocket `response.create`
// message. The HTTP body adds `stream: true`; the WebSocket message adds
// `type: "response.create"`.
export type CoreBody = {
  readonly model: string
  readonly input: ReadonlyArray<InputItem>
  readonly instructions?: string
  readonly tools?: ReadonlyArray<Tool | CustomTool | HostedTool>
  readonly tool_choice?: ToolChoice
  readonly store?: boolean
  readonly metadata?: Readonly<Record<string, string>>
  readonly safety_identifier?: string
  readonly stream_options?: { readonly include_obfuscation?: boolean }
  readonly top_logprobs?: number
  readonly truncation?: typeof OpenResponsesOptions.TruncationSchema.Type
  readonly service_tier?: OpenResponsesOptions.ServiceTier
  readonly prompt_cache_key?: string
  readonly include?: ReadonlyArray<OpenResponsesOptions.ResponseIncludable>
  readonly reasoning?: {
    readonly effort?: OpenResponsesOptions.ReasoningEffort
    readonly summary?: "auto" | "concise" | "detailed"
  }
  readonly text?: { readonly verbosity?: OpenResponsesOptions.TextVerbosity }
  readonly max_output_tokens?: number
  readonly max_tool_calls?: number
  readonly parallel_tool_calls?: boolean
  readonly temperature?: number
  readonly top_p?: number
  readonly presence_penalty?: number
  readonly frequency_penalty?: number
}

export type OpenResponsesBody = CoreBody & { readonly stream: true }

export const OpenResponsesUsage = Schema.StructWithRest(
  Schema.Struct({
    input_tokens: lenient(Schema.Number),
    input_tokens_details: optionalNull(
      Schema.StructWithRest(
        Schema.Struct({
          cached_tokens: lenient(Schema.Number),
          cache_write_tokens: lenient(Schema.Number),
        }),
        [JsonObject],
      ),
    ),
    output_tokens: lenient(Schema.Number),
    output_tokens_details: optionalNull(
      Schema.StructWithRest(Schema.Struct({ reasoning_tokens: lenient(Schema.Number) }), [JsonObject]),
    ),
    total_tokens: lenient(Schema.Number),
  }),
  [JsonObject],
)
export type OpenResponsesUsage = Schema.Schema.Type<typeof OpenResponsesUsage>

// The spec requires `id` on every output item, but some gateways drop it from
// later item events (Bedrock Mantle renames it to `item_id` on
// `output_item.done` and `response.completed.output`). Decode it as optional
// and let `normalize` recover or mint it once before the parser runs.
// https://www.openresponses.org/specification#extending-items
export const StreamItem = Schema.StructWithRest(
  Schema.Struct({
    type: Schema.String,
    id: optionalNullish(Schema.String),
    call_id: optionalNullish(Schema.String),
    name: optionalNullish(Schema.String),
    namespace: optionalNullish(Schema.String),
    arguments: optionalNullish(Schema.String),
    encrypted_content: optionalNull(Schema.String),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
)
export type StreamItem = Schema.Schema.Type<typeof StreamItem>
export type OutputItem = StreamItem & { readonly id: string }

const TypedEvent = Schema.StructWithRest(
  Schema.Struct({
    type: Schema.String,
    delta: optionalNullish(Schema.String),
    arguments: optionalNullish(Schema.String),
    text: optionalNullish(Schema.String),
    // Kept strict: item-scoped events always carry an id, so null means a broken stream.
    item_id: Schema.optional(Schema.String),
    output_index: optionalNullish(Schema.Number),
    summary_index: optionalNullish(Schema.Number),
    content_index: optionalNullish(Schema.Number),
    // OutputItemAdded/Done permit a null item in the Open Responses OpenAPI schema.
    item: optionalNull(StreamItem),
    response: optionalNullish(
      Schema.StructWithRest(
        Schema.Struct({
          id: optionalNullish(Schema.String),
          service_tier: optionalNull(Schema.String),
          incomplete_details: optionalNull(Schema.Struct({ reason: optionalNullish(Schema.String) })),
          output: optionalNullish(Schema.Array(StreamItem)),
          usage: optionalNull(OpenResponsesUsage),
          error: Schema.optional(Schema.Unknown),
        }),
        [Schema.Record(Schema.String, Schema.Unknown)],
      ),
    ),
    code: Schema.optional(Schema.Unknown),
    message: Schema.optional(Schema.Unknown),
    error: Schema.optional(Schema.Unknown),
    status: Schema.optional(Schema.Unknown),
    status_code: Schema.optional(Schema.Unknown),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
)
export const Event = withUntypedFrames(TypedEvent)
export type Event = Schema.Schema.Type<typeof Event>
export type NormalizedEvent = Event & { readonly item?: OutputItem | null }

/** Decodes one WebSocket frame. */
export const decodeChannelEvent = Schema.decodeUnknownEffect(Protocol.jsonEvent(Event))

export interface ProviderAdapter {
  readonly id: string
  readonly name: string
  readonly nativeTool?: (native: NonNullable<ToolDefinition["native"]>) => Effect.Effect<HostedTool, AIError>
  readonly lowerMedia?: (input: {
    readonly part: MediaPart
    readonly media: Media.Inline | undefined
    readonly request: TextRequest
  }) => MediaInput | undefined
  readonly restoreHostedToolItem?: (item: unknown) => HostedToolReplayItem | undefined
  /** Lowers a `Message.tools(...)` marker sent in place; routes without it must fold tool updates. */
  readonly lowerToolChanges?: (changes: ToolChanges) => Effect.Effect<ReadonlyArray<InputItem>, AIError>
}

export const BASE_ADAPTER: ProviderAdapter = { id: ADAPTER, name: NAME }

export interface ParserState {
  readonly provider: TextRequest["model"]["provider"]
  readonly completedCompactions: ReadonlySet<string>
  readonly id: string
  readonly name: string
  readonly metadataKey: string
  readonly tools: ToolStream.State<string>
  readonly custom: ReadonlyMap<string, OpenAIFreeform.Custom>
  readonly hasFunctionCall: boolean
  readonly lifecycle: Lifecycle.State
  readonly outputItems: Readonly<Record<number, string>>
  readonly message: { readonly id: string; readonly phase: MessagePhase | null | undefined } | undefined
  readonly reasoningItems: Readonly<Record<string, ReasoningStreamItem>>
}

type ReasoningSummaryStatus = "active" | "can-conclude" | "concluded"

export interface ReasoningStreamItem {
  readonly encryptedContent: string | null | undefined
  // Keyed by the wire protocol's numeric `summary_index`. JS object keys coerce to
  // strings, but typing the map as `Record<number, ...>` documents intent
  // and matches the wire field.
  readonly summaryParts: Readonly<Record<number, ReasoningSummaryStatus>>
  // Only one summary fragment is open at a time. Raw content shares :0 on screen.
  readonly summary?: string
  readonly raw?: Readonly<Record<number, string>>
  readonly final?: "raw" | "summary"
  readonly corrected?: boolean
}

export type StepResult = readonly [ParserState, ReadonlyArray<StreamEvent>]

export const NO_EVENTS: StepResult["1"] = []

export const metadataKey = (model: TextRequest["model"]) => model.api.metadataKey ?? "openresponses"

export const nativeMetadata = (state: ParserState, metadata: Record<string, unknown>): NativeMetadata => ({
  [state.metadataKey]: metadata,
})

export { OpenResponsesReasoningSummaryText }
