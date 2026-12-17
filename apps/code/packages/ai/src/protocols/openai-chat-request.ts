import { Effect } from "effect"
import { Tool } from "@mdevs/mai-schema/tool"
import {
  AIError,
  type AssistantMessage,
  type LLMRequest,
  type MediaPart,
  type ReasoningPart,
  type ToolCallPart,
  type ToolDefinition,
  type ToolMessage,
  type UserMessage,
} from "../schema/index.js"
import { ProviderShared } from "./shared.js"
import { placesMarkers, requestTTL } from "../cache-policy.js"
import * as Cache from "./utils/cache.js"
import { resolveParallelToolCalls } from "./open-responses.js"
import { OpenResponsesOptions } from "./utils/open-responses-options.js"
import { OpenAIFreeform } from "./openai-freeform.js"

import {
  RESERVED_REASONING_FIELDS,
  type OpenAIChatCacheControl,
  type OpenAIChatTool,
  decodeExtraContent,
  type OpenAIChatAssistantToolCall,
  ReasoningDetail,
  knownReasoningDetails,
  type OpenAIChatTextContent,
  type OpenAIChatUserContent,
  type OpenAIChatMessage,
  type OpenAIChatBody,
  type LoweringOptions,
  type MessageLoweringOptions,
} from "./openai-chat-types.js"

export const lowerTool = (
  tool: ToolDefinition,
  options: LoweringOptions,
  supportsStrictMode: boolean,
  custom: OpenAIFreeform.Custom | undefined,
): OpenAIChatTool => {
  if (custom) {
    const grammar = OpenAIFreeform.grammar(custom)
    return {
      type: "custom",
      custom: {
        name: tool.name,
        description: OpenAIFreeform.description(tool, custom),
        format: grammar ? { type: "grammar", grammar } : { type: "text" },
      },
      cache_control: options.cacheControl?.(tool.cache),
    }
  }
  return {
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
      ...(supportsStrictMode ? { strict: false } : {}),
    },
    cache_control: options.cacheControl?.(tool.cache),
  }
}

export const lowerToolChoice = (
  toolChoice: NonNullable<LLMRequest["toolChoice"]>,
  custom: ReadonlyMap<string, OpenAIFreeform.Custom>,
) =>
  ProviderShared.matchToolChoice(toolChoice, {
    auto: () => "auto" as const,
    none: () => "none" as const,
    required: () => "required" as const,
    tool: (name) =>
      custom.has(name)
        ? { type: "custom" as const, custom: { name } }
        : { type: "function" as const, function: { name } },
  })

// A call replays as the type its tool is declared with in this request.
export const lowerToolCall = (part: ToolCallPart, options: MessageLoweringOptions): OpenAIChatAssistantToolCall => {
  const custom = options.custom.get(part.name)
  if (custom)
    return {
      id: options.toolCallID?.(part.id) ?? part.id,
      type: "custom",
      custom: {
        name: part.name,
        input: OpenAIFreeform.toRaw(custom, part.input, part.native?.[options.metadataKey]?.header),
      },
    }
  return {
    id: options.toolCallID?.(part.id) ?? part.id,
    type: "function",
    function: {
      name: part.name,
      arguments: ProviderShared.encodeJson(part.input === undefined ? {} : part.input),
    },
    extra_content: decodeExtraContent(part.native?.[options.metadataKey]?.extraContent),
  }
}

export const lowerMedia = Effect.fnUntraced(function* (part: MediaPart) {
  // Chat Completions accepts PDFs, and no other documents, as inline `file` parts; file URLs are not supported.
  if (part.media.mediaType.toLowerCase() === "application/pdf")
    return {
      type: "file" as const,
      file: {
        filename: part.filename ?? "document.pdf",
        file_data: (yield* ProviderShared.requireInlineMedia("OpenAI Chat", part.media)).dataUrl,
      },
    }
  if (part.media.kind !== "image" && part.media.kind !== "video")
    return yield* ProviderShared.invalidRequest(`OpenAI Chat does not support media type ${part.media.mediaType}`)
  const url =
    ProviderShared.mediaUrl(part.media) ?? (yield* ProviderShared.requireInlineMedia("OpenAI Chat", part.media)).dataUrl
  if (part.media.kind === "video") return { type: "video_url" as const, video_url: { url } }
  return { type: "image_url" as const, image_url: { url } }
})

export const reasoningField = (part: ReasoningPart, metadataKey: string) => {
  const field = part.native?.[metadataKey]?.reasoningField
  return typeof field === "string" ? field : undefined
}

export const reasoningDetails = (parts: ReadonlyArray<ReasoningPart>, metadataKey: string) => {
  const observed = parts.flatMap((part) => {
    const details = part.native?.[metadataKey]?.reasoningDetails
    return Array.isArray(details) ? details : []
  })
  if (parts.some((part) => Array.isArray(part.native?.[metadataKey]?.reasoningDetails)))
    return knownReasoningDetails(observed).map(lowerReasoningDetail)
}

// Kimi rejects its stream-only `index` on requests
// ("the reasoning_details ... must not contain streaming index").
export const lowerReasoningDetail = (detail: ReasoningDetail) => {
  if (detail.type === "summary") return { type: detail.type, summary: detail.summary }
  if (detail.type === "encrypted") return { type: detail.type, encrypted: detail.encrypted }
  return detail
}

// Interleaved reasoning yields one opaque value per segment; like the Copilot VS Code
// client, replay the latest one with the concatenated reasoning text.
export const reasoningOpaque = (parts: ReadonlyArray<ReasoningPart>, metadataKey: string) =>
  parts.map((part) => part.native?.[metadataKey]?.reasoningOpaque).findLast((value) => typeof value === "string")

export const isKimiDetail = (detail: { readonly type: string }) =>
  detail.type === "summary" || detail.type === "encrypted"

export const lowerUserMessage = Effect.fnUntraced(function* (message: UserMessage, options: LoweringOptions) {
  const content: OpenAIChatUserContent[] = []
  for (const part of message.content) {
    if (part.type === "text") {
      content.push({ type: "text", text: part.text, cache_control: options.cacheControl?.(part.cache) })
      continue
    }
    if (part.type === "media") {
      content.push(yield* lowerMedia(part))
    }
  }
  if (content.every((part) => part.type === "text" && part.cache_control === undefined))
    return {
      role: "user" as const,
      content: content.map((part) => (part.type === "text" ? part.text : "")).join(""),
    }
  return { role: "user" as const, content }
})

export const lowerAssistantMessage = Effect.fnUntraced(function* (
  message: AssistantMessage,
  configuredField: string | undefined,
  requireReasoning: boolean,
  options: MessageLoweringOptions,
) {
  const content: OpenAIChatTextContent[] = []
  const reasoning: ReasoningPart[] = []
  const toolCalls: OpenAIChatAssistantToolCall[] = []
  for (const part of message.content) {
    if (!ProviderShared.supportsContent(part, ["text", "reasoning", "tool-call"]))
      return yield* ProviderShared.unsupportedContent("OpenAI Chat", "assistant", ["text", "reasoning", "tool-call"])
    if (part.type === "text") {
      content.push({ type: "text", text: part.text, cache_control: options.cacheControl?.(part.cache) })
      continue
    }
    if (part.type === "reasoning") {
      reasoning.push(part)
      continue
    }
    if (part.type === "tool-call") {
      toolCalls.push(lowerToolCall(part, options))
    }
  }
  const text = reasoning.map((part) => part.text).join("")
  const details = reasoningDetails(reasoning, options.metadataKey)
  const observedField = reasoning
    .map((part) => reasoningField(part, options.metadataKey))
    .find((value) => value !== undefined)
  const fullyStructured = reasoning.every((part) => Array.isArray(part.native?.[options.metadataKey]?.reasoningDetails))
  const field = (() => {
    if (configuredField !== undefined && (requireReasoning || reasoning.length > 0)) return configuredField
    if (reasoning.length === 0) return requireReasoning ? "reasoning_content" : undefined
    if (observedField !== undefined) return observedField
    if (!fullyStructured || requireReasoning) return "reasoning_content"
    // Kimi always expects `reasoning_content` on replayed assistant messages,
    // even when thinking arrived only through structured details.
    if (details?.some(isKimiDetail)) return "reasoning_content"
  })()
  const opaque = reasoningOpaque(reasoning, options.metadataKey)
  const reasoningText =
    reasoning.length === 0 || (opaque !== undefined && text === "") ? (requireReasoning ? "" : undefined) : text
  // A model that declares a different reasoning field reads reasoning there, so structured details and opaque values
  // from earlier turns (including another model served under the same provider metadata key) must not be replayed.
  const replaysStructured = configuredField === undefined || configuredField === "reasoning_details"
  const result = {
    role: "assistant" as const,
    content: (() => {
      if (content.some((part) => part.cache_control !== undefined)) return content
      if (content.length === 0 && toolCalls.length > 0) return options.requireAssistantContent ? "" : null
      return content.map((part) => part.text).join("")
    })(),
    ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
    ...(details !== undefined && replaysStructured ? { reasoning_details: details } : {}),
    ...(opaque !== undefined && replaysStructured ? { reasoning_opaque: opaque } : {}),
  }
  // `reasoning_details` is the structured list itself, so scalar text must not be written over it.
  if (field === undefined || reasoningText === undefined || field === "reasoning_details") return result
  return { ...result, [field]: reasoningText }
})

export const lowerToolMessages = Effect.fnUntraced(function* (message: ToolMessage, options: LoweringOptions) {
  const messages: OpenAIChatMessage[] = []
  const attachments: OpenAIChatUserContent[] = []
  for (const part of message.content) {
    if (part.result.type !== "content") {
      messages.push(
        toolMessage(
          options.toolCallID?.(part.id) ?? part.id,
          ProviderShared.toolResultText(part),
          options.cacheControl?.(part.cache),
        ),
      )
      continue
    }
    const content: ReadonlyArray<Tool.Content> = part.result.value
    const text = content.filter((item) => item.type === "text").map((item) => item.text)
    messages.push(
      toolMessage(options.toolCallID?.(part.id) ?? part.id, text.join("\n"), options.cacheControl?.(part.cache)),
    )
    const files = content.filter((item) => item.type === "file")
    attachments.push(...(yield* Effect.forEach(files, (item) => lowerMedia(ProviderShared.toolFileMedia(item)))))
  }
  return { messages, attachments }
})

// Chat cache breakpoints belong on text content parts, not on the message itself.
export const toolMessage = (toolCallID: string, text: string, cacheControl: OpenAIChatCacheControl | undefined) => ({
  role: "tool" as const,
  tool_call_id: toolCallID,
  content: cacheControl === undefined ? text : [{ type: "text" as const, text, cache_control: cacheControl }],
})

export const lowerMessage = Effect.fnUntraced(function* (
  message: UserMessage | AssistantMessage,
  reasoningField: string | undefined,
  requireReasoning: boolean,
  options: MessageLoweringOptions,
) {
  if (message.role === "user") return [yield* lowerUserMessage(message, options)]
  const lowered = yield* lowerAssistantMessage(message, reasoningField, requireReasoning, options)
  return [options.assistant?.(message, lowered) ?? lowered]
})

export const lowerMessages = Effect.fnUntraced(function* (
  request: LLMRequest,
  options: Omit<MessageLoweringOptions, "metadataKey">,
) {
  const system: OpenAIChatMessage[] =
    request.system.length === 0
      ? []
      : request.system.some((part) => part.cache !== undefined) && options.cacheControl !== undefined
        ? [
            {
              role: "system",
              content: request.system.map((part) => ({
                type: "text",
                text: part.text,
                cache_control: options.cacheControl?.(part.cache),
              })),
            },
          ]
        : [{ role: "system", content: ProviderShared.joinText(request.system) }]
  const messages = [...system]
  const modelID = request.model.id.toLowerCase()
  const requireReasoning =
    request.model.compatibility?.requireReasoning ??
    (request.model.compatibility?.reasoningField !== undefined ||
      request.model.provider === "deepseek" ||
      ProviderShared.baseURL(request.model)?.toLowerCase().includes("deepseek.com") ||
      modelID.includes("deepseek"))
  const reasoningField = request.model.compatibility?.reasoningField
  const mistral = ["mistral", "devstral", "codestral", "pixtral", "mixtral"].some((family) => modelID.includes(family))
  const lowering = {
    ...options,
    metadataKey: request.model.api.metadataKey ?? request.model.provider,
    requireAssistantContent: request.model.compatibility?.requireAssistantContent,
    toolCallID: (id: string) => {
      if (mistral)
        return id
          .replace(/[^a-zA-Z0-9]/g, "")
          .slice(0, 9)
          .padEnd(9, "0")
      if (modelID.includes("claude")) return id.replace(/[^a-zA-Z0-9_-]/g, "_")
      if (request.model.provider === "openai" || request.model.provider === "azure" || modelID.startsWith("openai/"))
        return id.slice(0, 40)
      return id
    },
  }
  const requireAssistantAfterTool = request.model.compatibility?.requireAssistantAfterTool ?? mistral
  const bridgeTools = () => {
    if (requireAssistantAfterTool && messages.at(-1)?.role === "tool")
      messages.push({ role: "assistant", content: "Done." })
  }
  const pendingAttachments: OpenAIChatUserContent[] = []
  const flushAttachments = () => {
    if (pendingAttachments.length === 0) return
    bridgeTools()
    messages.push({ role: "user", content: pendingAttachments.splice(0) })
  }
  for (const message of request.messages) {
    if (message.role === "user") bridgeTools()
    if (message.role === "system") {
      const part = yield* ProviderShared.wrappedSystemUpdate("OpenAI Chat", message)
      const cacheControl = options.cacheControl?.(part.cache)
      if (pendingAttachments.length > 0) {
        messages.push({
          role: "user",
          content: [...pendingAttachments.splice(0), { type: "text", text: part.text, cache_control: cacheControl }],
        })
        continue
      }
      const previous = messages.at(-1)
      if (previous?.role === "user" && typeof previous.content === "string")
        messages[messages.length - 1] = cacheControl
          ? {
              role: "user",
              content: [
                { type: "text", text: previous.content },
                { type: "text", text: part.text, cache_control: cacheControl },
              ],
            }
          : { role: "user", content: `${previous.content}\n${part.text}` }
      else if (previous?.role === "user" && Array.isArray(previous.content))
        messages[messages.length - 1] = {
          role: "user",
          content: [...previous.content, { type: "text", text: part.text, cache_control: cacheControl }],
        }
      else
        messages.push(
          cacheControl
            ? {
                role: "user",
                content: [{ type: "text", text: part.text, cache_control: cacheControl }],
              }
            : { role: "user", content: part.text },
        )
      continue
    }
    if (
      message.role === "assistant" &&
      message.content.every((part) => part.type === "text" && part.text.trim() === "")
    )
      continue
    if (message.role === "tool") {
      const lowered = yield* lowerToolMessages(message, lowering)
      messages.push(...lowered.messages)
      pendingAttachments.push(...lowered.attachments)
      continue
    }
    flushAttachments()
    messages.push(...(yield* lowerMessage(message, reasoningField, requireReasoning, lowering)))
  }
  flushAttachments()
  return messages
})

// Anthropic via LiteLLM and Amazon Bedrock require `tools` to be present
// whenever the conversation history contains tool calls/results. Send an
// explicit empty array when we have history but no active tools.
export const hasToolHistory = (messages: ReadonlyArray<LLMRequest["messages"][number]>) => {
  for (const message of messages) {
    if (message.role === "tool") return true
    if (message.role === "assistant" && message.content.some((part) => part.type === "tool-call")) return true
  }
  return false
}

// Derive `max_tokens` vs `max_completion_tokens` from provider/baseURL when
// explicit `compatibility.maxTokensField` is not set. Aligned with
// models.dev provider naming: DeepSeek, Moonshot AI, Together AI, ZAI
// (Zhipu + Coding Plan variants), Nvidia, Cerebras, Chutes, etc. still
// require `max_tokens`.
export const detectMaxTokensField = (
  provider: string,
  baseURL: string | undefined,
): "max_tokens" | "max_completion_tokens" => {
  const p = provider.toLowerCase()
  const url = (baseURL ?? "").toLowerCase()
  if (
    p === "deepseek" ||
    url.includes("deepseek.com") ||
    p === "moonshotai" ||
    url.includes("api.moonshot.ai") ||
    p === "togetherai" ||
    url.includes("api.together.") ||
    p === "zai" ||
    p === "zai-coding-plan" ||
    p === "zhipuai" ||
    p === "zhipuai-coding-plan" ||
    url.includes("api.z.ai") ||
    url.includes("open.bigmodel.cn") ||
    p === "nvidia" ||
    url.includes("integrate.api.nvidia.com") ||
    p === "cerebras" ||
    url.includes("cerebras.ai") ||
    url.includes("llm.chutes.ai") ||
    p === "chutes" ||
    p === "cloudflare-ai-gateway" ||
    url.includes("gateway.ai.cloudflare.com") ||
    p === "cloudflare-workers-ai" ||
    url.includes("api.cloudflare.com")
  )
    return "max_tokens"
  return "max_completion_tokens"
}

// `store` defaults to false on OpenAI and Azure, but org-level logging can still
// store requests that omit it, so send an explicit `store: false` there. Strict
// OpenAI-style APIs reject the field with a 400, so omit it everywhere else.
export const detectSupportsStore = (provider: string, baseURL: string | undefined): boolean => {
  const p = provider.toLowerCase()
  const url = (baseURL ?? "").toLowerCase()
  return (
    p === "openai" ||
    p === "azure" ||
    url.includes("api.openai.com") ||
    url.includes(".openai.azure.com") ||
    url.includes(".cognitiveservices.azure.com") ||
    url.includes(".services.ai.azure.com")
  )
}

export const detectSupportsStrictMode = (provider: string, baseURL: string | undefined): boolean => {
  const p = provider.toLowerCase()
  const url = (baseURL ?? "").toLowerCase()
  const isMoonshot = p === "moonshotai" || p === "moonshotai-cn" || url.includes("api.moonshot.")
  const isTogether = p === "togetherai" || p === "together" || url.includes("api.together.")
  const isCloudflareAiGateway = p === "cloudflare-ai-gateway" || url.includes("gateway.ai.cloudflare.com")
  const isNvidia = p === "nvidia" || url.includes("integrate.api.nvidia.com")
  return !isMoonshot && !isTogether && !isCloudflareAiGateway && !isNvidia
}

export const detectZaiToolStream = (provider: string, baseURL: string | undefined, modelID: string): boolean => {
  const p = provider.toLowerCase()
  const url = (baseURL ?? "").toLowerCase()
  const isZai =
    p === "zai" ||
    p === "zai-coding-plan" ||
    p === "zhipuai" ||
    p === "zhipuai-coding-plan" ||
    url.includes("api.z.ai") ||
    url.includes("open.bigmodel.cn")
  if (!isZai) return false
  const id = modelID.toLowerCase()
  if (id === "glm-4.5" || id === "glm-4.5-air" || id === "glm-4.5-flash" || id === "glm-4.5v") return false
  return true
}

export const lowerOptions = (request: LLMRequest, supportsStore: boolean, hasActiveTools: boolean) => {
  const options = OpenResponsesOptions.resolve(request)
  // OpenAI rejects `parallel_tool_calls` unless tools are present.
  const parallelToolCalls = hasActiveTools ? resolveParallelToolCalls(request, options) : undefined
  // Default off: strict providers 400 on unknown body fields, so only send
  // the key where compatibility explicitly allows it. Header-based affinity
  // (x-session-affinity, x-grok-conv-id, ...) is unaffected.
  const cacheKey =
    (ProviderShared.acceptsAffinity(request.model) ?? false) ? ProviderShared.promptCacheKey(request) : undefined
  return {
    ...(supportsStore ? { store: options.store ?? false } : {}),
    ...(cacheKey ? { prompt_cache_key: cacheKey } : {}),
    // Inline markers carry the lifetime when the policy places them.
    ...(placesMarkers(request) ? {} : Cache.openAIRequestTTL(requestTTL(request))),
    ...(options.reasoningEffort ? { reasoning_effort: options.reasoningEffort } : {}),
    ...(options.textVerbosity ? { verbosity: options.textVerbosity } : {}),
    ...(options.serviceTier ? { service_tier: options.serviceTier } : {}),
    ...(parallelToolCalls !== undefined ? { parallel_tool_calls: parallelToolCalls } : {}),
    ...(options.metadata ? { metadata: options.metadata } : {}),
    ...(options.safetyIdentifier ? { safety_identifier: options.safetyIdentifier } : {}),
  }
}

/** Expects tool namespaces already flattened, as `protocol.body.from` passes it; otherwise run `ProviderShared.flattenRequest` first. */
export const fromRequest = Effect.fn("OpenAIChat.fromRequest")(function* (
  request: LLMRequest,
  options: LoweringOptions = {},
): Effect.fn.Return<OpenAIChatBody, AIError> {
  // `fromRequest` returns the provider body only. Endpoint, auth, framing,
  // and HTTP execution are composed by the text runtime.
  const reasoningField = request.model.compatibility?.reasoningField
  if (reasoningField && RESERVED_REASONING_FIELDS.has(reasoningField))
    return yield* ProviderShared.invalidRequest(
      `OpenAI Chat reasoning field conflicts with reserved field ${reasoningField}`,
    )
  const definitions = ProviderShared.flattenTools(request.tools)
  const provider = request.model.provider
  const baseURL = ProviderShared.baseURL(request.model)
  const detectedMaxTokensField = detectMaxTokensField(provider, baseURL)
  const maxTokensField = request.model.compatibility?.maxTokensField ?? detectedMaxTokensField
  const supportsStore = request.model.capabilities?.store ?? detectSupportsStore(provider, baseURL)
  const supportsStrictMode = request.model.capabilities?.tools?.strict ?? detectSupportsStrictMode(provider, baseURL)
  const zaiToolStream =
    request.model.compatibility?.zaiToolStream ?? detectZaiToolStream(provider, baseURL, request.model.id)
  const hasHistory = hasToolHistory(request.messages)
  const hasActiveTools = definitions.length > 0
  const custom = OpenAIFreeform.tools(request)
  const lowering = { ...options, cacheControl: options.cacheControl ?? declaredCacheControl(request), custom }
  return {
    model: request.model.id,
    messages: yield* lowerMessages(request, lowering),
    tools:
      definitions.length === 0
        ? hasHistory
          ? []
          : undefined
        : definitions.map((tool) => lowerTool(tool, lowering, supportsStrictMode, custom.get(tool.name))),
    tool_choice: hasActiveTools && request.toolChoice ? lowerToolChoice(request.toolChoice, custom) : undefined,
    stream: true as const,
    ...((request.model.capabilities?.streamUsage ?? true) ? { stream_options: { include_usage: true } } : {}),
    ...(zaiToolStream && hasActiveTools ? { tool_stream: true } : {}),
    ...(maxTokensField === "max_completion_tokens"
      ? { max_completion_tokens: request.maxTokens }
      : { max_tokens: request.maxTokens }),
    temperature: request.temperature,
    top_p: request.topP,
    frequency_penalty: request.frequencyPenalty,
    presence_penalty: request.presencePenalty,
    seed: request.seed,
    stop: request.stop,
    ...lowerOptions(request, supportsStore, hasActiveTools),
  }
})

// Provider wrappers that pass their own marker writer keep it; otherwise a declared cache format adds one.
export const declaredCacheControl = (request: LLMRequest) =>
  request.model.compatibility?.cacheFormat === undefined ? undefined : Cache.cacheControl()
