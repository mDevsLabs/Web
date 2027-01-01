import { Effect } from "effect"
import { Api } from "../api.js"
import { Framing } from "../route/framing.js"
import { Protocol } from "../route/protocol.js"
import { HttpTransport } from "../route/transport/http.js"
import { OpenAIFreeform } from "./openai-freeform.js"
import { fromRequest, nativeKeys } from "./openai-chat/request.js"
import { finishEvents, step } from "./openai-chat/stream.js"
import {
  ADAPTER,
  DONE,
  OpenAIChatStreamEvent,
  PATH,
  type OpenAIChatBody,
  type ParserState,
} from "./openai-chat/types.js"
import { Lifecycle } from "./utils/lifecycle.js"
import { ToolStream } from "./utils/tool-stream.js"

export {
  DEFAULT_BASE_URL,
  OpenAIChatChoice,
  OpenAIChatDelta,
  OpenAIChatEvent,
  OpenAIChatToolCallDelta,
  OpenAIChatUsage,
  PATH,
  type OpenAIChatAssistantToolCall,
  type OpenAIChatBody,
  type OpenAIChatMessage,
  type ParserState,
} from "./openai-chat/types.js"
export { fromRequest, nativeKeys } from "./openai-chat/request.js"
export { finishEvents } from "./openai-chat/stream.js"

// =============================================================================
// Protocol And OpenAI Route
// =============================================================================
/**
 * The OpenAI Chat protocol — request body construction and the
 * streaming-event state machine. Reused by every route that speaks OpenAI Chat
 * over HTTP+SSE: OpenAI, Azure, DeepSeek, TogetherAI, Cerebras, Baseten,
 * Fireworks, DeepInfra, and compatible hosts.
 */
export const protocol = Protocol.make({
  id: ADAPTER,
  body: {
    from: fromRequest,
  },
  nativeKeys,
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
      toolIndexAliases: new Map(),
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
