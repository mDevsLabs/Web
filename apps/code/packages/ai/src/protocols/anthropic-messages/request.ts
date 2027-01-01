import { Buffer } from "node:buffer"
import { Effect, Schema } from "effect"
import type { Tool } from "@mdevs/mai-schema/tool"
import { effortUpdate, resolveEffortUpdates } from "../../effort-updates.js"
import type {
  AIError,
  CacheHint,
  TextRequest,
  MediaPart,
  NativeMetadata,
  ToolCallPart,
  ToolChanges,
  ToolDefinition,
  ToolResultPart,
} from "../../schema/index.js"
import { addsTools, toolsUpdate, type ToolUpdateEncoding } from "../../tool-updates.js"
import { ProviderShared } from "../shared.js"
import * as Cache from "../utils/cache.js"
import { claudeVersion, defaultClaudeEffort, supportsThinkingBlockBinding } from "../utils/claude-model.js"
import {
  AnthropicImageTransformations,
  DEFAULT_MAX_TOKENS,
  MIN_THINKING_BUDGET,
  decodeOptions,
  invalid,
  isThinkingOff,
  type AnthropicAssistantBlock,
  type AnthropicDocumentBlock,
  type AnthropicImageBlock,
  type AnthropicMessage,
  type AnthropicMessagesBody,
  type AnthropicServerToolResultBlock,
  type AnthropicServerToolResultType,
  type AnthropicServerToolUseBlock,
  type AnthropicTextBlock,
  type AnthropicThinking,
  type AnthropicTool,
  type AnthropicToolResultBlock,
  type AnthropicToolUseBlock,
  type AnthropicUserBlock,
  type AnthropicVideoBlock,
} from "./types.js"

// =============================================================================
// Request Lowering
// =============================================================================
// Anthropic accepts at most 4 explicit cache_control breakpoints per request,
// across `tools`, `system`, and `messages`. Beyond the cap the API returns a
// 400 — so the lowering layer counts emitted markers and drops (with a warning)
// any that exceed it.
const ANTHROPIC_BREAKPOINT_CAP = 4

const cacheControl = (breakpoints: Cache.Breakpoints, cache: CacheHint | undefined) => {
  if (cache?.type !== "ephemeral" && cache?.type !== "persistent") return undefined
  if (!Cache.take(breakpoints)) return undefined
  return { type: "ephemeral" as const, ...(cache.ttl === undefined ? {} : { ttl: cache.ttl }) }
}

const signatureFromMetadata = (metadata: NativeMetadata | undefined, key: string): string | undefined => {
  const provider = metadata?.[key]
  if (!provider) return undefined
  return typeof provider.signature === "string" ? provider.signature : undefined
}

const redactedDataFromMetadata = (metadata: NativeMetadata | undefined, key: string): string | undefined => {
  const provider = metadata?.[key]
  if (!provider) return undefined
  return typeof provider.redactedData === "string" ? provider.redactedData : undefined
}

const lowerTool = (breakpoints: Cache.Breakpoints, tool: ToolDefinition): AnthropicTool => ({
  name: tool.name,
  description: tool.description,
  input_schema: tool.inputSchema,
  cache_control: cacheControl(breakpoints, tool.cache),
})

const lowerToolChoice = (toolChoice: NonNullable<TextRequest["toolChoice"]>) =>
  ProviderShared.matchToolChoice(toolChoice, {
    auto: () => ({
      type: "auto" as const,
      ...(toolChoice.disableParallelToolUse === undefined
        ? {}
        : { disable_parallel_tool_use: toolChoice.disableParallelToolUse }),
    }),
    none: () => ({ type: "none" as const }),
    required: () => ({
      type: "any" as const,
      ...(toolChoice.disableParallelToolUse === undefined
        ? {}
        : { disable_parallel_tool_use: toolChoice.disableParallelToolUse }),
    }),
    tool: (name) => ({
      type: "tool" as const,
      name,
      ...(toolChoice.disableParallelToolUse === undefined
        ? {}
        : { disable_parallel_tool_use: toolChoice.disableParallelToolUse }),
    }),
  })

const scrubToolCallID = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, "_")

const lowerToolCall = (part: ToolCallPart, breakpoints: Cache.Breakpoints): AnthropicToolUseBlock => ({
  type: "tool_use",
  id: scrubToolCallID(part.id),
  name: part.name,
  input: part.input === undefined ? {} : part.input,
  cache_control: cacheControl(breakpoints, part.cache),
})

const lowerServerToolCall = (part: ToolCallPart): AnthropicServerToolUseBlock => ({
  type: "server_tool_use",
  id: scrubToolCallID(part.id),
  name: part.name,
  input: part.input === undefined ? {} : part.input,
})

// Server tool result blocks are typed by name. Anthropic ships three today;
// extend this list when new server tools land. The block content is the
// structured payload returned by the provider, which we round-trip as-is.
const serverToolResultType = (name: string): AnthropicServerToolResultType | undefined => {
  if (name === "web_search") return "web_search_tool_result"
  if (name === "code_execution") return "code_execution_tool_result"
  if (name === "web_fetch") return "web_fetch_tool_result"
  return undefined
}

const lowerServerToolResult = Effect.fnUntraced(function* (part: ToolResultPart, metadataKey: string) {
  const wireType = serverToolResultType(part.name)
  if (!wireType)
    return yield* invalid(`Anthropic Messages does not know how to round-trip server tool result for ${part.name}`)
  // Prefer the provider-owned replay payload; fall back to the result value for
  // histories constructed directly from provider events.
  const payload = part.native?.[metadataKey]?.["result"] ?? part.result.value
  return {
    type: wireType,
    tool_use_id: scrubToolCallID(part.id),
    content: payload,
  } satisfies AnthropicServerToolResultBlock
})

// Per-part Anthropic block fields, read from `native[metadataKey]` with Anthropic's wire names.
const MediaOptions = Schema.Struct({
  file_id: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  context: Schema.optional(Schema.String),
  citations: Schema.optional(Schema.Struct({ enabled: Schema.Boolean })),
  transformations: Schema.optional(AnthropicImageTransformations),
})
const decodeMediaOptions = ProviderShared.validateWith(Schema.decodeUnknownEffect(MediaOptions))

const isHttpUrl = (value: string) => /^https?:\/\//i.test(value.trim())

const lowerMedia = Effect.fnUntraced(function* (
  part: MediaPart,
  request: TextRequest,
  breakpoints?: Cache.Breakpoints,
) {
  const mime = part.media.mediaType.toLowerCase()
  const cacheControlValue = breakpoints ? cacheControl(breakpoints, part.cache) : undefined
  if (mime.startsWith("video/")) {
    const inline = part.media.inline()
    const source = inline
      ? { type: "base64" as const, media_type: mime, data: inline.base64 }
      : yield* ProviderShared.mediaReference(part.media, request.model.provider, "Messages video").pipe(
          Effect.map((reference) =>
            reference.type === "ref" && !reference.value.includes("://")
              ? { type: "file" as const, file_id: reference.value }
              : { type: "url" as const, url: reference.value },
          ),
        )
    return {
      type: "video" as const,
      source,
      ...(cacheControlValue === undefined ? {} : { cache_control: cacheControlValue }),
    } satisfies AnthropicVideoBlock
  }
  const options = yield* decodeMediaOptions(
    part.native?.[request.model.api.metadataKey ?? request.model.provider] ?? {},
  )
  const image = (source: AnthropicImageBlock["source"]): AnthropicImageBlock => ({
    type: "image",
    source,
    ...(cacheControlValue === undefined ? {} : { cache_control: cacheControlValue }),
    ...(options.transformations === undefined ? {} : { transformations: options.transformations }),
  })
  const document = (source: AnthropicDocumentBlock["source"]): AnthropicDocumentBlock => {
    const title = options.title ?? (part.filename ? part.filename : undefined)
    return {
      type: "document",
      source,
      ...(cacheControlValue === undefined ? {} : { cache_control: cacheControlValue }),
      ...(title === undefined ? {} : { title }),
      ...(options.context === undefined ? {} : { context: options.context }),
      ...(options.citations === undefined ? {} : { citations: options.citations }),
    }
  }

  // SDK file sources: FileImageSource:2350 / FileDocumentSource:2344 {type:"file", file_id}
  if (options.file_id) {
    if (mime.startsWith("image/")) return image({ type: "file", file_id: options.file_id })
    return document({ type: "file", file_id: options.file_id })
  }

  const rawString = ProviderShared.mediaUrl(part.media)?.trim()
  // SDK URL sources: URLImageSource:3817 / URLPDFSource:3823 {type:"url", url}
  if (rawString && isHttpUrl(rawString)) {
    if (mime.startsWith("image/")) return image({ type: "url", url: rawString })
    if (mime === "application/pdf") return document({ type: "url", url: rawString })
  }

  const media = yield* ProviderShared.requireInlineMedia("Anthropic Messages", part.media)

  // SDK PlainTextSource:2716 {type:"text", media_type:"text/plain", data}
  if (mime === "text/plain")
    return document({
      type: "text",
      media_type: "text/plain",
      data: Buffer.from(media.base64, "base64").toString("utf8"),
    })

  if (media.mediaType === "application/pdf")
    return document({ type: "base64", media_type: "application/pdf", data: media.base64 })
  if (!media.mediaType.startsWith("image/"))
    return yield* invalid(`Anthropic Messages does not support media type ${part.media.mediaType}`)
  return image({ type: "base64", media_type: media.mediaType, data: media.base64 })
})

// Tool results may carry structured text, images, and documents. Keep media as provider-native
// content instead of JSON-stringifying base64 into a prompt string.
const lowerToolResultContentItem = Effect.fnUntraced(function* (item: Tool.Content, request: TextRequest) {
  if (item.type === "text") return { type: "text" as const, text: item.text } satisfies AnthropicTextBlock
  return yield* lowerMedia(ProviderShared.toolFileMedia(item), request)
})

const lowerToolResultContent = Effect.fnUntraced(function* (part: ToolResultPart, request: TextRequest) {
  // Text / json / error results stay as a string for backward compatibility
  // with existing cassettes and provider expectations.
  if (part.result.type !== "content") return ProviderShared.toolResultText(part)
  // Preserve the narrowed array element type when compiled through a consumer package.
  const content: ReadonlyArray<Tool.Content> = part.result.value
  return yield* Effect.forEach(content, (item) => lowerToolResultContentItem(item, request))
})

const requireThinkingSignature = (request: TextRequest, signature: string | undefined) => {
  if (request.model.compatibility?.requireSignature !== undefined) return request.model.compatibility.requireSignature
  // This route streamed the block with an empty signature, so it takes one back. Anthropic only leaves the
  // signature empty on a block cut off mid-stream, which callers must not replay.
  if (signature === "") return false
  const provider = request.model.provider.toLowerCase()
  const model = request.model.id.toLowerCase()
  const baseURL = (request.model.api.baseURL ?? "").toLowerCase()
  if (
    provider === "kimi-for-coding" ||
    provider === "moonshotai" ||
    provider === "moonshotai-cn" ||
    model.startsWith("kimi-") ||
    baseURL.includes("api.kimi.com/coding") ||
    baseURL.includes("api.moonshot.ai/anthropic") ||
    baseURL.includes("api.moonshot.cn/anthropic")
  )
    return false
  if (provider.includes("xiaomi") || model.includes("mimo") || baseURL.includes("xiaomimimo.com")) return false
  if (model.startsWith("qwen") || model.startsWith("minimax-")) return false
  return true
}

// Opus 4.8 and every Claude 5 model accept mid-conversation system messages; later versions inherit support.
const supportsNativeSystemUpdates = (request: TextRequest) => {
  const override = request.model.capabilities?.systemUpdates
  if (override !== undefined) return override
  const version = claudeVersion(request.model.id)
  if (version === undefined) return false
  if (version.family === "opus" && version.major === 4) return version.minor >= 8
  return version.major >= 5
}

// Native system messages must follow a user turn (tool results count) or a paused server-tool turn.
const acceptsNativeSystemAfter = (message: AnthropicMessage | undefined) =>
  message?.role === "user" || (message?.role === "assistant" && message.content.at(-1)?.type === "server_tool_use")

const splitsLocalToolResults = (messages: TextRequest["messages"], index: number) => {
  const pending = new Set<string>()
  for (const message of messages.slice(0, index)) {
    for (const part of message.content) {
      if (message.role === "assistant" && part.type === "tool-call" && part.providerExecuted !== true)
        pending.add(part.id)
      if (message.role === "tool" && part.type === "tool-result") pending.delete(part.id)
    }
  }
  return pending.size > 0
}

const lowerNativeSystemUpdate = Effect.fnUntraced(function* (
  message: TextRequest["messages"][number],
  breakpoints: Cache.Breakpoints,
) {
  const content = yield* ProviderShared.systemUpdateText("Anthropic Messages", message)
  return {
    role: "system" as const,
    content: content.map((part) => ({
      type: "text" as const,
      text: part.text,
      cache_control: cacheControl(breakpoints, part.cache),
    })),
  }
})

const lowerWrappedSystemUpdate = Effect.fnUntraced(function* (
  message: TextRequest["messages"][number],
  breakpoints: Cache.Breakpoints,
) {
  const part = yield* ProviderShared.wrappedSystemUpdate("Anthropic Messages", message)
  return { type: "text" as const, text: part.text, cache_control: cacheControl(breakpoints, part.cache) }
})

const lowerToolsUpdate = Effect.fnUntraced(function* (
  message: TextRequest["messages"][number],
  update: ToolChanges,
  breakpoints: Cache.Breakpoints,
) {
  const text = message.content.length === 0 ? [] : (yield* lowerNativeSystemUpdate(message, breakpoints)).content
  return {
    role: "system" as const,
    content: [
      ...ProviderShared.flattenTools(update.add).map((tool) => ({
        type: "tool_addition" as const,
        tool: { type: "tool_definition" as const, definition: lowerTool(breakpoints, tool) },
      })),
      ...update.remove.map((name) => ({
        type: "tool_removal" as const,
        tool: { type: "tool_reference" as const, name },
      })),
      ...text,
    ],
  }
})

const appendToUserTurn = (messages: AnthropicMessage[], block: AnthropicUserBlock) => {
  const last = messages.at(-1)
  if (last?.role === "user") messages[messages.length - 1] = { role: "user", content: [...last.content, block] }
  else messages.push({ role: "user", content: [block] })
}

const lowerMessages = Effect.fnUntraced(function* (request: TextRequest, breakpoints: Cache.Breakpoints) {
  const messages: AnthropicMessage[] = []
  const metadataKey = request.model.api.metadataKey ?? request.model.provider
  // Text updates stay where they are unless a user turn follows them; then they move after the latest
  // user turn, the nearest spot where Anthropic accepts a native system message.
  const holdUpdates = supportsNativeSystemUpdates(request)
  const held: Array<TextRequest["messages"][number]> = []
  const releaseHeld = Effect.fnUntraced(function* () {
    const native = acceptsNativeSystemAfter(messages.findLast((message) => message.role !== "system"))
    for (const update of held.splice(0)) {
      const tools = toolsUpdate(update)
      if (tools !== undefined) {
        if (!native) return yield* invalid("Anthropic Messages tool updates must follow a user message or tool result")
        const lowered = yield* lowerToolsUpdate(update, tools, breakpoints)
        if (lowered.content.length > 0) messages.push(lowered)
        continue
      }
      if (native) messages.push(yield* lowerNativeSystemUpdate(update, breakpoints))
      else appendToUserTurn(messages, yield* lowerWrappedSystemUpdate(update, breakpoints))
    }
  })

  for (const [index, message] of request.messages.entries()) {
    if (message.role === "system") {
      const update = effortUpdate(message)
      if (update) {
        // Accepted at any position, so the text-update placement rules do not apply.
        messages.push({
          role: "system",
          content: [],
          output_config: { effort: update.effort ?? defaultClaudeEffort(request.model) },
        })
        continue
      }
      // Held like text updates, so one between a tool call and its result lands after the result. Planning keeps a
      // marker in place only on models that take native system messages.
      if (toolsUpdate(message) !== undefined) {
        held.push(message)
        continue
      }
      if (splitsLocalToolResults(request.messages, index))
        return yield* invalid("Anthropic Messages system updates cannot split a local tool call from its tool result")
      if (holdUpdates) held.push(message)
      else appendToUserTurn(messages, yield* lowerWrappedSystemUpdate(message, breakpoints))
      continue
    }

    if (message.role === "user") {
      const content: AnthropicUserBlock[] = []
      for (const part of message.content) {
        if (part.type === "text") {
          if (part.text.trim().length === 0) continue
          content.push({ type: "text", text: part.text, cache_control: cacheControl(breakpoints, part.cache) })
          continue
        }
        if (part.type === "media") {
          content.push(yield* lowerMedia(part, request, breakpoints))
        }
      }
      if (content.length > 0) messages.push({ role: "user", content })
      continue
    }

    if (message.role === "assistant") {
      const content: AnthropicAssistantBlock[] = []
      for (const part of message.content) {
        if (part.type === "compaction") {
          if (part.provider !== request.model.provider || part.text === undefined)
            return yield* invalid("Compaction state must be replayed to its originating provider and API")
          content.push({ type: "compaction", content: part.text })
          continue
        }
        if (part.type === "text") {
          if (part.text.trim().length === 0) continue
          content.push({ type: "text", text: part.text, cache_control: cacheControl(breakpoints, part.cache) })
          continue
        }
        if (part.type === "reasoning") {
          // A signature marks visible thinking; only signature-less parts carrying
          // redactedData round-trip as opaque redacted_thinking blocks.
          const signature = part.encrypted ?? signatureFromMetadata(part.native, metadataKey)
          const redactedData = redactedDataFromMetadata(part.native, metadataKey)
          if (signature === undefined && redactedData !== undefined) {
            content.push({ type: "redacted_thinking", data: redactedData })
            continue
          }
          if (!signature || signature.trim().length === 0) {
            if (part.text.trim().length > 0 && !requireThinkingSignature(request, signature)) {
              content.push({ type: "thinking", thinking: part.text, signature: "" })
            }
            continue
          }
          content.push({ type: "thinking", thinking: part.text, signature })
          continue
        }
        if (part.type === "tool-call") {
          content.push(part.providerExecuted ? lowerServerToolCall(part) : lowerToolCall(part, breakpoints))
          continue
        }
        if (part.type === "tool-result" && part.providerExecuted) {
          content.push(yield* lowerServerToolResult(part, metadataKey))
          continue
        }
        return yield* invalid(
          `Anthropic Messages assistant messages only support text, reasoning, and tool-call content for now`,
        )
      }
      if (content.length === 0) continue
      yield* releaseHeld()
      messages.push({ role: "assistant", content })
      continue
    }

    const content: AnthropicToolResultBlock[] = []
    for (const part of message.content) {
      content.push({
        type: "tool_result",
        tool_use_id: scrubToolCallID(part.id),
        content: yield* lowerToolResultContent(part, request),
        is_error: part.result.type === "error" ? true : undefined,
        cache_control: cacheControl(breakpoints, part.cache),
      })
    }
    const previous = messages.at(-1)
    if (previous?.role === "user" && previous.content.every((block) => block.type === "tool_result"))
      messages[messages.length - 1] = { role: "user", content: [...previous.content, ...content] }
    else messages.push({ role: "user", content })
  }
  yield* releaseHeld()

  return messages
})

// Per-turn effort started with Claude Opus 5 and every Claude 5.1 model; later versions of any family inherit it.
export const supportsEffortUpdates = (request: TextRequest) => {
  if (isThinkingOff(request.native?.thinking)) return false
  const override = request.model.capabilities?.reasoning?.updates
  if (override !== undefined) return override
  const version = claudeVersion(request.model.id)
  if (version === undefined) return false
  if (version.family === "opus" && version.major >= 5) return true
  return version.major > 5 || (version.major === 5 && version.minor >= 1)
}

const emitsMessage = (request: TextRequest, message: TextRequest["messages"][number]): boolean => {
  if (message.role === "system") return false
  if (message.role === "tool") return true
  if (message.role === "user") {
    return message.content.some((part) => (part.type === "text" ? part.text.trim().length > 0 : part.type === "media"))
  }
  const metadataKey = request.model.api.metadataKey ?? request.model.provider
  return message.content.some((part) => {
    if (part.type === "text") return part.text.trim().length > 0
    if (part.type !== "reasoning") return true
    const signature = part.encrypted ?? signatureFromMetadata(part.native, metadataKey)
    if (signature === undefined && redactedDataFromMetadata(part.native, metadataKey) !== undefined) return true
    if (signature && signature.trim().length > 0) return true
    return part.text.trim().length > 0 && !requireThinkingSignature(request, signature)
  })
}

// `tool_addition` adds a tool, or redefines one with the same name; `tool_removal` removes one. A held marker is
// released just before the next assistant message, where Anthropic only accepts a native system message after a
// user message or tool result; a marker that would land elsewhere folds.
export const toolUpdates = {
  kinds: ["add", "remove", "replace"],
  placeable: (request, index) => {
    if (!supportsNativeSystemUpdates(request)) return false
    const end = request.messages.findIndex(
      (next, at) => at > index && next.role === "assistant" && emitsMessage(request, next),
    )
    const role = request.messages
      .slice(0, end === -1 ? undefined : end)
      .findLast((next) => emitsMessage(request, next))?.role
    return role === "user" || role === "tool"
  },
} satisfies ToolUpdateEncoding

const applyThinkingBindingDefault = (model: TextRequest["model"], thinking: AnthropicThinking | undefined) => {
  if (isThinkingOff(thinking)) return thinking
  if (!supportsThinkingBlockBinding(model)) return thinking
  return {
    ...(thinking ?? { type: "adaptive" as const }),
    block_binding: {
      prefix_mismatch_behavior: "drop_block",
      ...thinking?.block_binding,
    },
  }
}

// Anthropic also requires an explicit thinking budget below `max_tokens` and at or above its minimum.
const fitThinking = (thinking: AnthropicThinking | undefined, maxTokens: number) =>
  thinking?.type === "enabled"
    ? {
        ...thinking,
        budget_tokens: ProviderShared.fitThinkingBudget(thinking.budget_tokens, maxTokens, MIN_THINKING_BUDGET),
      }
    : thinking

export const fromRequest = Effect.fn("AnthropicMessages.fromRequest")(function* (
  request: TextRequest,
): Effect.fn.Return<AnthropicMessagesBody, AIError> {
  const options = yield* decodeOptions(request.native ?? {})
  const management = options.contextManagement
  const outputConfig = options.output_config ?? options.outputConfig
  const format = outputConfig?.format ?? undefined
  const updates = resolveEffortUpdates(request, options.effort ?? outputConfig?.effort ?? undefined)
  const topLevelCacheControl = options.cache_control ?? options.cacheControl
  // Allocate the 4-breakpoint budget in invalidation order: tools → system →
  // messages. Tools live highest in the cache hierarchy, so when callers
  // over-mark we keep their tool hints and shed the message-tail ones first.
  // Top-level cache_control counts against the same 4-breakpoint limit.
  const breakpoints = Cache.newBreakpoints(
    topLevelCacheControl === undefined ? ANTHROPIC_BREAKPOINT_CAP : ANTHROPIC_BREAKPOINT_CAP - 1,
  )
  const definitions = ProviderShared.flattenTools(updates.request.tools)
  const tools = definitions.length === 0 ? undefined : definitions.map((tool) => lowerTool(breakpoints, tool))
  // Anthropic rejects tool_choice when no tool is declared; "none" is only meaningful with tools present.
  const declared = tools !== undefined || addsTools(request)
  const toolChoice = !declared || !request.toolChoice ? undefined : lowerToolChoice(request.toolChoice)
  const systemParts = request.system.filter((part) => part.text.length > 0)
  const system =
    systemParts.length === 0
      ? undefined
      : systemParts.map((part) => ({
          type: "text" as const,
          text: part.text,
          cache_control: cacheControl(breakpoints, part.cache),
        }))
  const messages = yield* lowerMessages(updates.request, breakpoints)
  yield* Cache.warnDropped(breakpoints, "Anthropic Messages", ANTHROPIC_BREAKPOINT_CAP)
  const output_config =
    updates.effort === undefined && format === undefined ? undefined : { effort: updates.effort, format }
  const maxTokens = request.maxTokens ?? DEFAULT_MAX_TOKENS
  const body = {
    model: request.model.id,
    system,
    messages,
    tools,
    tool_choice: toolChoice,
    stream: true as const,
    max_tokens: maxTokens,
    temperature: request.temperature,
    top_p: request.topP,
    top_k: request.topK,
    stop_sequences: request.stop,
    thinking: applyThinkingBindingDefault(request.model, fitThinking(options.thinking, maxTokens)),
    output_config,
    // top-level passthrough per SDK MessageCreateParamsBase:4638,4643,4649,4654,4670
    cache_control: topLevelCacheControl,
    container: options.container,
    inference_geo: options.inference_geo ?? options.inferenceGeo ?? undefined,
    metadata: options.metadata,
    service_tier: options.service_tier ?? options.serviceTier,
    speed: options.speed,
  }
  if (!management) return body
  return {
    ...body,
    context_management: {
      edits: management.edits.map((edit) => ({
        type: edit.type,
        trigger: edit.trigger,
        pause_after_compaction: edit.pauseAfterCompaction,
        instructions: edit.instructions,
      })),
    },
  }
})
