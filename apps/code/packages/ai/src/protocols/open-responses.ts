import { Api } from "../api.js"
import { Protocol } from "../route/protocol.js"
import { HttpTransport } from "../route/transport/http.js"
import type { TextRequest } from "../schema/index.js"
import { OpenAIFreeform } from "./openai-freeform.js"
import { fromRequest, nativeKeys } from "./open-responses/request.js"
import { normalize, step, terminal } from "./open-responses/stream.js"
import {
  ADAPTER,
  BASE_ADAPTER,
  Event,
  PATH,
  metadataKey,
  type OpenResponsesBody,
  type ParserState,
  type ProviderAdapter,
} from "./open-responses/types.js"
import { Lifecycle } from "./utils/lifecycle.js"
import { ToolStream } from "./utils/tool-stream.js"

export {
  CompactionItem,
  Event,
  HostedToolItem,
  MessageMetadata,
  MessagePhase,
  OpenResponsesInputFile,
  OpenResponsesInputImage,
  OpenResponsesInputText,
  OpenResponsesOutputText,
  OpenResponsesReasoningItem,
  OpenResponsesUsage,
  PATH,
  StreamItem,
  decodeChannelEvent,
  metadataKey,
  nativeMetadata,
  type CoreBody,
  type ConfigurationUpdate,
  type CustomTool,
  type HostedTool,
  type HostedToolReplayItem,
  type InputItem,
  type MediaInput,
  type NormalizedEvent,
  type OpenResponsesBody,
  type OutputItem,
  type ParserState,
  type ProviderAdapter,
  type StepResult,
  type Tool,
  type ToolChoice,
} from "./open-responses/types.js"
export {
  allowedToolChoice,
  fromRequest,
  fromRequestWithAdapter,
  lowerChoice,
  lowerConversation,
  lowerCustomTool,
  lowerGeneration,
  lowerMessages,
  lowerTool,
  lowerToolChoice,
  lowerTools,
  namedTool,
  nativeKeys,
  resolveParallelToolCalls,
} from "./open-responses/request.js"
export { errorDetail, mapUsage, normalize, providerFailure, step, terminal } from "./open-responses/stream.js"

// =============================================================================
// Protocol
// =============================================================================
/**
 * The provider-neutral Open Responses protocol. Provider-specific Responses
 * implementations compose this baseline with their own tools and event variants.
 */
export const initial = (request: TextRequest, adapter: ProviderAdapter = BASE_ADAPTER): ParserState => ({
  provider: request.model.provider,
  completedCompactions: new Set<string>(),
  id: adapter.id,
  name: adapter.name,
  metadataKey: metadataKey(request.model),
  hasFunctionCall: false,
  tools: ToolStream.empty<string>(),
  custom: OpenAIFreeform.tools(request),
  lifecycle: Lifecycle.initial(),
  outputItems: {},
  message: undefined,
  reasoningItems: {},
})

export const protocol = Protocol.make({
  id: ADAPTER,
  body: {
    from: fromRequest,
  },
  nativeKeys,
  stream: {
    event: Protocol.jsonEvent(Event),
    initial,
    step: (state: ParserState, event: Event) => step(state, normalize(state, event)),
    terminal,
  },
  // Not every Open Responses server accepts `configuration_update`, so only models that opt in get it.
  supportsEffortUpdates: (request) => request.model.capabilities?.reasoning?.updates === true,
})

export const httpTransport = HttpTransport.sseJson.with<OpenResponsesBody>()

/** The provider-neutral Responses baseline that Responses-compatible hosts serve. */
export const api = Api.http({
  name: "responses",
  kind: "language",
  protocol,
  path: PATH,
  transport: httpTransport,
})

export * as OpenResponses from "./open-responses.js"
