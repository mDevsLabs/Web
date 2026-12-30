import { Effect } from "effect"
import type { Tool } from "@mdevs/mai-schema/tool"
import { explicitCache, placesMarkers, requestTTL } from "../../cache-policy.js"
import type {
  AIError,
  AssistantMessage,
  TextRequest,
  MediaPart,
  ReasoningPart,
  ToolCallPart,
  ToolDefinition,
  ToolMessage,
  UserMessage,
} from "../../schema/index.js"
import { resolveParallelToolCalls } from "../open-responses.js"
import { OpenAIFreeform } from "../openai-freeform.js"
import { ProviderShared } from "../shared.js"
import * as Cache from "../utils/cache.js"
import { OpenResponsesOptions } from "../utils/open-responses-options.js"
import {
  RESERVED_REASONING_FIELDS,
  decodeExtraContent,
  knownReasoningDetails,
  type LoweringOptions,
  type MessageLoweringOptions,
  type OpenAIChatAssistantToolCall,
  type OpenAIChatBody,
  type OpenAIChatCacheControl,
  type OpenAIChatMessage,
  type OpenAIChatTextContent,
  type OpenAIChatTool,
  type OpenAIChatUserContent,
  type ReasoningDetail,
} from "./types.js"

// =============================================================================
// Request Lowering
// =============================================================================
const lowerTool = (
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

const lowerToolChoice = (
  toolChoice: NonNullable<TextRequest["toolChoice"]>,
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
const lowerToolCall = (part: ToolCallPart, options: MessageLoweringOptions): OpenAIChatAssistantToolCall => {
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

const lowerMedia = Effect.fnUntraced(function* (part: MediaPart, options: LoweringOptions) {
  if (part.media.kind === "audio") {
    const media = yield* ProviderShared.requireInlineMedia("OpenAI Chat", part.media)
    const data = options.audioData === "data-url" ? media.dataUrl : media.base64
    return { type: "input_audio" as const, input_audio: { data, format: audioFormat(media.mediaType) } }
  }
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

// Chat uses format names, not MIME types. Compatible hosts accept additional formats beyond WAV and MP3.
const audioFormat = (mime: string) => {
  const subtype = mime.slice("audio/".length).split(";", 1)[0].trim().replace(/^x-/, "")
  if (subtype === "mpeg") return "mp3"
  if (subtype === "wave" || subtype === "vnd.wave") return "wav"
  return subtype
}

const reasoningField = (part: ReasoningPart, metadataKey: string) => {
  const field = part.native?.[metadataKey]?.reasoningField
  return typeof field === "string" ? field : undefined
}

const reasoningDetails = (parts: ReadonlyArray<ReasoningPart>, metadataKey: string) => {
  const observed = parts.flatMap((part) => {
    const details = part.native?.[metadataKey]?.reasoningDetails
    return Array.isArray(details) ? details : []
  })
  if (parts.some((part) => Array.isArray(part.native?.[metadataKey]?.reasoningDetails)))
    return knownReasoningDetails(observed).map(lowerReasoningDetail)
}

// Kimi rejects its stream-only `index` on requests
// ("the reasoning_details ... must not contain streaming index").
const lowerReasoningDetail = (detail: ReasoningDetail) => {
  if (detail.type === "summary") return { type: detail.type, summary: detail.summary }
  if (detail.type === "encrypted") return { type: detail.type, encrypted: detail.encrypted }
  return detail
}

// Interleaved reasoning yields one opaque value per segment; like the Copilot VS Code
// client, replay the latest one with the concatenated reasoning text.
const reasoningOpaque = (parts: ReadonlyArray<ReasoningPart>, metadataKey: string) =>
  parts.map((part) => part.native?.[metadataKey]?.reasoningOpaque).findLast((value) => typeof value === "string")

const isKimiDetail = (detail: { readonly type: string }) => detail.type === "summary" || detail.type === "encrypted"

const lowerUserMessage = Effect.fnUntraced(function* (message: UserMessage, options: LoweringOptions) {
  const content: OpenAIChatUserContent[] = []
  for (const part of message.content) {
    if (part.type === "text") {
      content.push({ type: "text", text: part.text, cache_control: options.cacheControl?.(part.cache) })
      continue
    }
    if (part.type === "media") {
      content.push(yield* lowerMedia(part, options))
    }
  }
  if (content.every((part) => part.type === "text" && part.cache_control === undefined))
    return {
      role: "user" as const,
      content: content.map((part) => (part.type === "text" ? part.text : "")).join(""),
    }
  return { role: "user" as const, content }
})

const lowerAssistantMessage = Effect.fnUntraced(function* (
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
  // A model switch can keep the same metadata key. Only replay details alongside a configured scalar field
  // when the provider explicitly accepts them; opaque values still follow the model field.
  const replaysStructured = configuredField === undefined || configuredField === "reasoning_details"
  const result = {
    role: "assistant" as const,
    content: (() => {
      if (content.some((part) => part.cache_control !== undefined)) return content
      if (content.length === 0 && toolCalls.length > 0) return options.requireAssistantContent ? "" : null
      return content.map((part) => part.text).join("")
    })(),
    ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
    ...(details !== undefined && (replaysStructured || options.replayReasoningDetails)
      ? { reasoning_details: details }
      : {}),
    ...(opaque !== undefined && replaysStructured ? { reasoning_opaque: opaque } : {}),
  }
  // `reasoning_details` is the structured list itself, so scalar text must not be written over it.
  if (field === undefined || reasoningText === undefined || field === "reasoning_details") return result
  return { ...result, [field]: reasoningText }
})

const lowerToolMessages = Effect.fnUntraced(function* (message: ToolMessage, options: LoweringOptions) {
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
    // Image, video, and audio parts have no wire filename field, so label hoisted attachments with their name;
    // PDFs already carry file.filename.
    const media = yield* Effect.forEach(files, (item) =>
      Effect.map(lowerMedia(ProviderShared.toolFileMedia(item), options), (lowered): OpenAIChatUserContent[] =>
        item.name && lowered.type !== "file" ? [{ type: "text", text: item.name }, lowered] : [lowered],
      ),
    )
    attachments.push(...media.flat())
  }
  return { messages, attachments }
})

const userParts = (content: string | ReadonlyArray<OpenAIChatUserContent>): ReadonlyArray<OpenAIChatUserContent> =>
  typeof content === "string" ? [{ type: "text", text: content }] : content

// Chat cache breakpoints belong on text content parts, not on the message itself.
const toolMessage = (toolCallID: string, text: string, cacheControl: OpenAIChatCacheControl | undefined) => ({
  role: "tool" as const,
  tool_call_id: toolCallID,
  content: cacheControl === undefined ? text : [{ type: "text" as const, text, cache_control: cacheControl }],
})

const lowerMessage = Effect.fnUntraced(function* (
  message: UserMessage | AssistantMessage,
  reasoningField: string | undefined,
  requireReasoning: boolean,
  options: MessageLoweringOptions,
) {
  if (message.role === "user") return [yield* lowerUserMessage(message, options)]
  const lowered = yield* lowerAssistantMessage(message, reasoningField, requireReasoning, options)
  return [options.assistant?.(message, lowered) ?? lowered]
})

const lowerMessages = Effect.fnUntraced(function* (
  request: TextRequest,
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
      request.model.api.baseURL?.toLowerCase().includes("deepseek.com") ||
      modelID.includes("deepseek"))
  const reasoningField = request.model.compatibility?.reasoningField
  const mistral = ["mistral", "devstral", "codestral", "pixtral", "mixtral"].some((family) => modelID.includes(family))
  const nativeMidTurnSystem = request.model.capabilities?.systemUpdates === true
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
  // Templates that need an assistant turn after a tool (Mistral's) also reject two user messages in a row, which a
  // turn that failed before answering leaves behind, so those merge.
  const pushUser = (next: OpenAIChatMessage) => {
    const previous = messages.at(-1)
    if (!requireAssistantAfterTool || previous?.role !== "user" || next.role !== "user") return void messages.push(next)
    messages[messages.length - 1] = {
      role: "user",
      content:
        typeof previous.content === "string" && typeof next.content === "string"
          ? `${previous.content}\n${next.content}`
          : [...userParts(previous.content), ...userParts(next.content)],
    }
  }
  const pendingAttachments: OpenAIChatUserContent[] = []
  const pendingToolCalls = new Set<string>()
  const pendingSystemUpdates: OpenAIChatMessage[] = []
  const flushAttachments = () => {
    if (pendingAttachments.length === 0) return
    bridgeTools()
    messages.push({ role: "user", content: pendingAttachments.splice(0) })
  }
  const flushSystemUpdates = () => {
    if (pendingSystemUpdates.length === 0) return
    flushAttachments()
    bridgeTools()
    messages.push(...pendingSystemUpdates.splice(0))
  }
  for (const message of request.messages) {
    if (message.role !== "tool" && message.role !== "system") {
      pendingToolCalls.clear()
      flushSystemUpdates()
    }
    if (message.role === "user") bridgeTools()
    if (message.role === "system") {
      if (nativeMidTurnSystem) {
        const parts = yield* ProviderShared.systemUpdateText("OpenAI Chat", message)
        const lowered: OpenAIChatMessage =
          parts.some((part) => part.cache !== undefined) && options.cacheControl !== undefined
            ? {
                role: "system",
                content: parts.map((part) => ({
                  type: "text",
                  text: part.text,
                  cache_control: options.cacheControl?.(part.cache),
                })),
              }
            : { role: "system", content: ProviderShared.joinText(parts) }
        if (pendingToolCalls.size > 0) {
          pendingSystemUpdates.push(lowered)
        } else {
          flushAttachments()
          bridgeTools()
          messages.push(lowered)
        }
        continue
      }
      const part = yield* ProviderShared.wrappedSystemUpdate("OpenAI Chat", message)
      const cacheControl = options.cacheControl?.(part.cache)
      // Sent as a user message, the update needs the same bridge after a tool result as a prompt.
      bridgeTools()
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
      message.content.every((part) => part.type === "reasoning" || (part.type === "text" && part.text.trim() === ""))
    )
      continue
    if (message.role === "tool") {
      const lowered = yield* lowerToolMessages(message, lowering)
      messages.push(...lowered.messages)
      pendingAttachments.push(...lowered.attachments)
      for (const part of message.content) {
        if (part.type === "tool-result") pendingToolCalls.delete(part.id)
      }
      if (pendingToolCalls.size === 0) flushSystemUpdates()
      continue
    }
    flushAttachments()
    if (message.role === "assistant") {
      for (const part of message.content) {
        if (part.type === "tool-call") pendingToolCalls.add(part.id)
      }
    }
    for (const lowered of yield* lowerMessage(message, reasoningField, requireReasoning, lowering)) pushUser(lowered)
  }
  flushSystemUpdates()
  flushAttachments()
  return messages
})

// Anthropic via LiteLLM and Amazon Bedrock require `tools` to be present
// whenever the conversation history contains tool calls/results. Send an
// explicit empty array when we have history but no active tools.
const hasToolHistory = (messages: ReadonlyArray<TextRequest["messages"][number]>) => {
  for (const message of messages) {
    if (message.role === "tool") return true
    if (message.role === "assistant" && message.content.some((part) => part.type === "tool-call")) return true
  }
  return false
}

// Fallback `max_tokens` vs `max_completion_tokens` from provider/baseURL when
// explicit `compatibility.maxTokensField` is not set (for custom or compatible
// routes; built-in providers set `compatibility.maxTokensField` directly).
const detectMaxTokensField = (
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
const detectSupportsStore = (provider: string, baseURL: string | undefined): boolean => {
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

const detectSupportsStrictMode = (provider: string, baseURL: string | undefined): boolean => {
  const p = provider.toLowerCase()
  const url = (baseURL ?? "").toLowerCase()
  const isMoonshot = p === "moonshotai" || p === "moonshotai-cn" || url.includes("api.moonshot.")
  const isTogether = p === "togetherai" || p === "together" || url.includes("api.together.")
  const isCloudflareAiGateway = p === "cloudflare-ai-gateway" || url.includes("gateway.ai.cloudflare.com")
  const isNvidia = p === "nvidia" || url.includes("integrate.api.nvidia.com")
  return !isMoonshot && !isTogether && !isCloudflareAiGateway && !isNvidia
}

const detectZaiToolStream = (provider: string, baseURL: string | undefined, modelID: string): boolean => {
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

/** The typed OpenAI options: `lowerOptions` maps some, and drops Responses-only ones like `reasoningSummary` and `include`. */
export const nativeKeys = [
  ...Object.keys(OpenResponsesOptions.Options.fields),
  "contextManagement",
  "reasoningMode",
  "reasoningContext",
]

const lowerOptions = (request: TextRequest, supportsStore: boolean, hasActiveTools: boolean) => {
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
  request: TextRequest,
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
  const baseURL = request.model.api.baseURL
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

// Provider wrappers that pass their own marker writer keep it; otherwise a model that takes markers adds one.
const declaredCacheControl = (request: TextRequest) =>
  explicitCache(request) === undefined ? undefined : Cache.cacheControl()
