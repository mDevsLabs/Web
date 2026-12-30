import { Headers } from "effect/http"
import { Api } from "../api.js"
import type { EndpointInput } from "../route/endpoint.js"
import { Protocol } from "../route/protocol.js"
import { HttpTransport } from "../route/transport/http.js"
import { fromRequest, supportsEffortUpdates, toolUpdates } from "./anthropic-messages/request.js"
import { step } from "./anthropic-messages/stream.js"
import {
  ADAPTER,
  AnthropicEvent,
  PATH,
  framing,
  isThinkingOff,
  nativeKeys,
  type AnthropicMessagesBody,
  type ParserState,
} from "./anthropic-messages/types.js"
import { THINKING_BINDING_BETA, THINKING_TITLES_BETA, THINKING_UPDATES_BETA } from "./utils/claude-model.js"
import { Lifecycle } from "./utils/lifecycle.js"
import { ToolStream } from "./utils/tool-stream.js"

export {
  ContextManagement,
  DEFAULT_BASE_URL,
  DEFAULT_MAX_TOKENS,
  PATH,
  framing,
  nativeKeys,
  type AnthropicMessagesBody,
  type NativeOptionsInput,
  type OptionsInput,
  type ThinkingInput,
} from "./anthropic-messages/types.js"

// =============================================================================
// Protocol And Anthropic Route
// =============================================================================
/**
 * The Anthropic Messages protocol — request body construction
 * and the streaming-event state machine shared by Anthropic-compatible and
 * Vertex-hosted Messages routes.
 */
export const protocol = Protocol.make({
  id: ADAPTER,
  body: {
    from: fromRequest,
  },
  nativeKeys,
  stream: {
    event: Protocol.jsonEvent(AnthropicEvent),
    initial: (request) => ({
      provider: request.model.provider,
      compactions: {},
      metadataKey: request.model.api.metadataKey ?? request.model.provider,
      tools: ToolStream.empty<number>(),
      reasoningSignatures: {},
      lifecycle: Lifecycle.initial(),
    }),
    step,
  },
  supportsEffortUpdates,
  toolUpdates,
})

export const transport = <
  Body extends Pick<AnthropicMessagesBody, "messages" | "context_management" | "thinking" | "speed">,
>() => {
  const http = HttpTransport.httpJson<Body, string>({ framing })
  return {
    ...http,
    prepare: (input: Parameters<typeof http.prepare>[0]) => {
      const requiredBetas = requiredBetaHeaders(input.body)
      if (requiredBetas.length === 0) return http.prepare(input)
      const headers = Headers.fromInput(input.request.http?.headers)
      const existingBetas = (headers["anthropic-beta"] ?? "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
      const betas = new Set([...existingBetas, ...requiredBetas])
      return http.prepare({
        ...input,
        request: {
          ...input.request,
          http: { ...input.request.http, headers: { ...headers, "anthropic-beta": [...betas].join(",") } },
        },
      })
    },
  }
}

function requiredBetaHeaders(
  body: Pick<AnthropicMessagesBody, "messages" | "context_management" | "thinking" | "speed">,
) {
  // Always request interleaved thinking. The API accepts the header on any
  // model and ignores it where unsupported, while manual-thinking models need
  // it for thinking between tool calls.
  const betas: string[] = ["interleaved-thinking-2025-05-14"]
  const requestsCompaction = (body.context_management?.edits.length ?? 0) > 0
  const replaysCompaction = body.messages.some((message) =>
    message.content.some((block) => block.type === "compaction"),
  )
  if (requestsCompaction || replaysCompaction) betas.push("compact-2026-01-12")

  if (body.messages.some((message) => message.role === "system" && message.output_config !== undefined))
    betas.push("mid-conversation-output-config-2026-07-01")
  if (
    body.messages.some(
      (message) =>
        message.role === "system" &&
        message.content.some((block) => block.type === "tool_addition" || block.type === "tool_removal"),
    )
  )
    betas.push("inline-tools-2026-09-15")

  // Opus 5.5 accepts `speed` without this header; earlier fast-mode models reject `speed` without it.
  if (body.speed !== undefined) betas.push("fast-mode-2026-02-01")

  const thinking = body.thinking
  if (thinking && !isThinkingOff(thinking)) {
    if (thinking.block_binding) betas.push(THINKING_BINDING_BETA)
    if (thinking.display === "titles") betas.push(THINKING_TITLES_BETA)
    if (thinking.display === "updates") betas.push(THINKING_UPDATES_BETA)
  }
  return betas
}

const path = (input: EndpointInput<AnthropicMessagesBody>) =>
  input.request.model.provider === "anthropic" ? `${PATH}?beta=true` : PATH

const VERSION_HEADER = () => ({ "anthropic-version": "2023-06-01" })

/** The Anthropic Messages API, which any host binds with its own base URL and auth. */
export const api = Api.http({
  name: "messages",
  kind: "language",
  protocol,
  path,
  transport: transport<AnthropicMessagesBody>(),
  headers: VERSION_HEADER,
  capabilities: { cache: { explicit: true } },
})

/** Anthropic Messages over plain HTTP+SSE (without Anthropic's beta-header transport), for compatible hosts. */
export const compatibleApi = <Body = AnthropicMessagesBody, Event = AnthropicEvent, State = ParserState>(
  options: {
    readonly protocol?: Protocol<Body, string, Event, State>
    readonly headers?: (() => Record<string, string>) | undefined
  } = {},
) =>
  Api.http({
    name: "messages",
    kind: "language",
    protocol: (options.protocol ?? protocol) as Protocol<Body, string, Event, State>,
    path: PATH,
    framing,
    headers: "headers" in options ? options.headers : VERSION_HEADER,
    capabilities: { cache: { explicit: true } },
  })

export * as AnthropicMessages from "./anthropic-messages.js"
