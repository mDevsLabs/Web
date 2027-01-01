import { Effect, Schema } from "effect"
import type { Content } from "@mdevs/mai-schema/tool"
import type {
  AIError,
  TextRequest,
  MediaPart,
  NativeMetadata,
  ReasoningPart,
  TextPart,
  ToolCallPart,
  ToolDefinition,
  ToolResultPart,
  UserMessage,
} from "../../schema/index.js"
import { asyncToolsEnabled } from "../../async-tools.js"
import { effortUpdate, resolveEffortUpdates } from "../../effort-updates.js"
import { addsTools, toolsUpdate } from "../../tool-updates.js"
import { OpenAIFreeform } from "../openai-freeform.js"
import { ProviderShared } from "../shared.js"
import { OpenResponsesOptions } from "../utils/open-responses-options.js"
import {
  BASE_ADAPTER,
  HostedToolItem,
  MessageMetadata,
  OpenResponsesInputImage,
  messagePhase,
  metadataKey,
  type CustomTool,
  type HostedTool,
  type InputItem,
  type MediaInput,
  type MessagePhase,
  type OpenResponsesBody,
  type OpenResponsesInputContent,
  type OpenResponsesReasoningInput,
  type ProviderAdapter,
  type Tool,
  type ToolChoice,
} from "./types.js"

// =============================================================================
// Request Lowering
// =============================================================================
export const lowerTool = Effect.fnUntraced(function* (protocolName: string, tool: ToolDefinition) {
  if (tool.native !== undefined)
    return yield* ProviderShared.invalidRequest(`${protocolName} does not support provider-native tool ${tool.name}`)
  return {
    type: "function" as const,
    name: tool.name,
    description: tool.description,
    parameters: tool.inputSchema,
    // The common tool definition does not currently express Responses strict-schema policy.
    strict: false,
    ...asyncFlag(tool),
  }
})

export const lowerCustomTool = (tool: ToolDefinition, custom: OpenAIFreeform.Custom) => {
  const grammar = OpenAIFreeform.grammar(custom)
  return {
    type: "custom" as const,
    name: tool.name,
    description: OpenAIFreeform.description(tool, custom),
    format: grammar ? { type: "grammar" as const, ...grammar } : { type: "text" as const },
    ...asyncFlag(tool),
  }
}

// `applyAsyncTools` drops `async` from tools on routes without async tools.
const asyncFlag = (tool: ToolDefinition) => (tool.async ? { async: true as const } : {})

export const lowerTools = (
  tools: ReadonlyArray<ToolDefinition>,
  adapter: ProviderAdapter,
  custom: ReadonlyMap<string, OpenAIFreeform.Custom>,
) =>
  Effect.forEach(tools, (tool): Effect.Effect<Tool | CustomTool | HostedTool, AIError> => {
    if (tool.native !== undefined && adapter.nativeTool) return adapter.nativeTool(tool.native)
    const definition = custom.get(tool.name)
    return definition ? Effect.succeed(lowerCustomTool(tool, definition)) : lowerTool(adapter.name, tool)
  })

export const namedTool = (name: string, custom: ReadonlyMap<string, OpenAIFreeform.Custom>) => ({
  type: custom.has(name) ? ("custom" as const) : ("function" as const),
  name,
})

export const lowerToolChoice = (
  toolChoice: NonNullable<TextRequest["toolChoice"]>,
  custom: ReadonlyMap<string, OpenAIFreeform.Custom>,
) =>
  ProviderShared.matchToolChoice(toolChoice, {
    auto: () => "auto" as const,
    none: () => "none" as const,
    required: () => "required" as const,
    tool: (toolName) => namedTool(toolName, custom),
  })

// Server-issued item ids need a nonempty prefix and suffix, but the prefix is
// provider-defined and does not necessarily identify the item's semantic type.
const itemID = (native: NativeMetadata | undefined, metadataKey: string) => {
  const metadata = native?.[metadataKey]
  if (!metadata || typeof metadata.itemId !== "string") return undefined
  const separator = metadata.itemId.indexOf("_")
  return separator > 0 && separator < metadata.itemId.length - 1 ? metadata.itemId : undefined
}

// A call replays as the type its tool is declared with now; the item id only survives when that type is unchanged.
// An async call keeps its `async` flag, which lets its output arrive in a later request: one the response marked, or
// one with a running result, such as a call another provider made.
const lowerToolCall = (
  part: ToolCallPart,
  metadataKey: string,
  custom: OpenAIFreeform.Custom | undefined,
  async: boolean,
): InputItem => {
  const id = OpenAIFreeform.keepsItemID(part.native, metadataKey, custom !== undefined)
    ? itemID(part.native, metadataKey)
    : undefined
  const flag = async ? { async: true as const } : {}
  if (custom)
    return {
      type: "custom_tool_call",
      ...(id === undefined ? {} : { id }),
      call_id: part.id,
      name: part.name,
      input: OpenAIFreeform.toRaw(custom, part.input, part.native?.[metadataKey]?.header),
      status: "completed",
      ...flag,
    }
  return {
    type: "function_call",
    ...(id === undefined ? {} : { id }),
    call_id: part.id,
    name: part.name,
    namespace: part.namespace,
    arguments: ProviderShared.encodeJson(part.input === undefined ? {} : part.input),
    // Responses returns calls as completed; replaying them the same way keeps continuation prefixes matching.
    status: "completed",
    ...flag,
  }
}

const lowerReasoning = (part: ReasoningPart, metadataKey: string): OpenResponsesReasoningInput | undefined => {
  const metadata = part.native?.[metadataKey]
  if (!metadata) return undefined
  const id = itemID(part.native, metadataKey)
  const encryptedContent =
    typeof metadata.reasoningEncryptedContent === "string" || metadata.reasoningEncryptedContent === null
      ? metadata.reasoningEncryptedContent
      : undefined
  if (part.text.length === 0 && !encryptedContent) return undefined
  return {
    type: "reasoning",
    ...(id === undefined ? {} : { id }),
    summary: part.text.length > 0 ? [{ type: "summary_text", text: part.text }] : [],
    encrypted_content: encryptedContent,
  }
}

const decodeImageDetail = ProviderShared.validateWith(Schema.decodeUnknownEffect(OpenResponsesInputImage.fields.detail))
const decodeMessageMetadata = ProviderShared.validateWith(Schema.decodeUnknownEffect(MessageMetadata))

const lowerMedia = Effect.fnUntraced(function* (part: MediaPart, request: TextRequest, adapter: ProviderAdapter) {
  const media = part.media.inline()
  const providerMedia = adapter.lowerMedia?.({ part, media, request })
  if (providerMedia) return providerMedia
  const rawDetail = part.native?.[metadataKey(request.model)]?.detail
  const detail = rawDetail === undefined ? undefined : yield* decodeImageDetail(rawDetail)
  const mime = part.media.mediaType.toLowerCase()
  const url = ProviderShared.mediaUrl(part.media)
  const location = url ?? (yield* ProviderShared.requireInlineMedia(adapter.name, part.media)).dataUrl
  if (part.media.kind !== "image") {
    if (part.media.kind === "video") return { type: "input_video" as const, video_url: location }
    if (url) return { type: "input_file" as const, file_url: url, detail }
    return {
      type: "input_file" as const,
      filename: part.filename ?? (mime === "application/pdf" ? "document.pdf" : "file"),
      detail,
      file_data: location,
    }
  }
  return {
    type: "input_image" as const,
    image_url: location,
    detail: detail ?? "auto",
  }
})

const lowerUserContent = Effect.fnUntraced(function* (
  part: UserMessage["content"][number],
  request: TextRequest,
  adapter: ProviderAdapter,
) {
  if (part.type === "text") return { type: "input_text" as const, text: part.text }
  return yield* lowerMedia(part, request, adapter)
})

// Tool results may carry structured text, images, and files. Keep media as provider-native
// content instead of JSON-stringifying base64 into a prompt string.
const lowerToolResultContentItem = Effect.fnUntraced(function* (
  item: Content,
  request: TextRequest,
  adapter: ProviderAdapter,
) {
  if (item.type === "text") return { type: "input_text" as const, text: item.text }
  return yield* lowerMedia(ProviderShared.toolFileMedia(item), request, adapter)
})

const lowerToolResultOutput = Effect.fnUntraced(function* (
  part: ToolResultPart,
  request: TextRequest,
  adapter: ProviderAdapter,
) {
  // Text/json/error results are encoded as a plain string for backward
  // compatibility with existing cassettes and provider expectations.
  if (part.result.type !== "content") return ProviderShared.toolResultText(part)
  // Preserve the narrowed array element type when compiled through a consumer package.
  const content: ReadonlyArray<Content> = part.result.value
  return yield* Effect.forEach(content, (item) => lowerToolResultContentItem(item, request, adapter))
})

const DEFAULT_EFFORT = "medium"

// Meta's Muse models share Meta's Responses quirks directly or through a gateway (mAI Code Zen, OpenRouter). The
// model carries no lab or family, and a gateway's base URL isn't Meta's, so the provider and model ID are the signal.
const servedByMeta = (request: TextRequest) =>
  request.model.provider === "meta" || /(?:^|\/)muse-/i.test(request.model.id)

// Workaround: Meta's Responses API takes media only in user messages and can't see video or audio in a tool output
// (it rejects audio with "input[N].output[M] did not match any supported type";
// https://dev.meta.ai/docs/media-understanding). Moves both to a user message after the complete result batch; the
// output keeps its text.
const attachToolMedia = (items: ReadonlyArray<InputItem>) => {
  const input: InputItem[] = []
  const media: MediaInput[] = []
  const flush = () => {
    if (media.length > 0) input.push({ type: "message", role: "user", content: media.splice(0) })
  }
  for (const item of items) {
    if (!isToolOutput(item)) {
      flush()
      input.push(item)
      continue
    }
    if (typeof item.output === "string") {
      input.push(item)
      continue
    }
    const moved = item.output.filter(isMovedMedia)
    const content = item.output.filter((part) => !isMovedMedia(part))
    media.push(...moved)
    input.push({
      ...item,
      output:
        content.length === 0 && moved.length > 0
          ? `${moved.every((part) => part.type === "input_video") ? "Video" : moved.some((part) => part.type === "input_video") ? "Media" : "Audio"} attached in the following user message.`
          : content,
    })
  }
  flush()
  return input
}

const isMovedMedia = (part: OpenResponsesInputContent): part is MediaInput =>
  part.type === "input_video" ||
  part.type === "input_audio" ||
  (part.type === "input_file" && part.file_data?.toLowerCase().startsWith("data:audio/") === true)

// Hosted replay items have an open `type`, so a plain tag check does not narrow the union.
const isToolOutput = (
  item: InputItem,
): item is Extract<InputItem, { type: "function_call_output" | "custom_tool_call_output" }> =>
  item.type === "function_call_output" || item.type === "custom_tool_call_output"

export const lowerMessages = Effect.fnUntraced(function* (request: TextRequest, adapter: ProviderAdapter) {
  const input: InputItem[] = []
  const key = metadataKey(request.model)
  const custom = OpenAIFreeform.tools(request)
  // A call's output only follows the whole assistant turn, and Meta rejects a commentary message replayed while a
  // call is waiting for it. Text after a call keeps its place without the phase there; other providers keep the phase.
  const pendingCommentaryRejected = servedByMeta(request)
  const asyncTools = asyncToolsEnabled(request)
  const running = new Set(
    request.messages.flatMap((message) =>
      message.role === "tool" ? message.content.flatMap((part) => (part.running ? [part.id] : [])) : [],
    ),
  )
  const asyncCall = (part: ToolCallPart) => asyncTools && (part.native?.[key]?.async === true || running.has(part.id))
  const customTool = (part: ToolCallPart | ToolResultPart) =>
    part.namespace === undefined ? custom.get(part.name) : undefined

  for (const message of request.messages) {
    const rawMetadata = message.role === "user" || message.role === "assistant" ? message.native?.[key] : undefined
    const metadata = rawMetadata === undefined ? undefined : yield* decodeMessageMetadata(rawMetadata)
    if (message.role === "system") {
      const update = effortUpdate(message)
      if (update) {
        // Consecutive updates are rejected, so a newer one replaces its predecessor.
        const last = input.at(-1)
        if (last !== undefined && "type" in last && last.type === "configuration_update") input.pop()
        input.push({ type: "configuration_update", reasoning: { effort: update.effort ?? DEFAULT_EFFORT } })
        continue
      }
      // Planning folds every marker on routes whose protocol has no `toolUpdates`, so only adapters with
      // `lowerToolChanges` see one.
      const tools = toolsUpdate(message)
      if (tools && adapter.lowerToolChanges) {
        input.push(...(yield* adapter.lowerToolChanges(tools)))
        if (message.content.length === 0) continue
      }
      input.push({
        type: "message",
        role: "developer",
        content: ProviderShared.joinText(yield* ProviderShared.systemUpdateText(adapter.name, message)),
      })
      continue
    }

    if (message.role === "user") {
      const content = yield* Effect.forEach(message.content, (part) => lowerUserContent(part, request, adapter))
      if (content.length > 0)
        input.push({ type: "message", role: "user", content, id: metadata?.itemId, status: metadata?.status })
      continue
    }

    if (message.role === "assistant") {
      const content: TextPart[] = []
      const reasoningItems: Record<string, OpenResponsesReasoningInput> = {}
      const hostedToolItems = new Set<string>()
      let calledTool = false
      const flushText = () => {
        if (content.length === 0) return
        const groups = content.reduce<
          Array<{ id: string | undefined; phase: MessagePhase | null | undefined; parts: TextPart[] }>
        >((groups, part) => {
          const partMetadata = part.native?.[key]
          const id = itemID(part.native, key) ?? metadata?.itemId
          const partPhase = messagePhase(partMetadata?.phase)
          const declared = partPhase === undefined ? metadata?.phase : partPhase
          const phase = calledTool && declared === "commentary" && pendingCommentaryRejected ? undefined : declared
          const group = groups.at(-1)
          if (group && group.id === id && group.phase === phase) group.parts.push(part)
          else groups.push({ id, phase, parts: [part] })
          return groups
        }, [])
        input.push(
          ...groups.map((group) => ({
            type: "message" as const,
            ...(group.id === undefined ? {} : { id: group.id }),
            role: "assistant" as const,
            // Replayed text is a finished input item, even if generation was cut short.
            status: "completed",
            content: group.parts.map((part) => ({ type: "output_text" as const, text: part.text })),
            ...(group.phase === undefined ? {} : { phase: group.phase }),
          })),
        )
        content.splice(0, content.length)
      }
      for (const part of message.content) {
        if (part.type === "compaction") {
          flushText()
          if (part.provider !== request.model.provider || part.encrypted === undefined)
            return yield* ProviderShared.invalidRequest(
              "Compaction state must be replayed to its originating provider and API",
            )
          input.push({ type: "compaction", id: part.id, encrypted_content: part.encrypted })
          continue
        }
        if (part.type === "text") {
          content.push(part)
          continue
        }
        if (part.type === "reasoning") {
          flushText()
          const reasoning = lowerReasoning(part, key)
          if (!reasoning) continue
          const existing = reasoning.id === undefined ? undefined : reasoningItems[reasoning.id]
          if (existing) {
            existing.summary.push(...reasoning.summary)
            if (typeof reasoning.encrypted_content === "string")
              existing.encrypted_content = reasoning.encrypted_content
            continue
          }
          if (reasoning.id !== undefined) reasoningItems[reasoning.id] = reasoning
          input.push(reasoning)
          continue
        }
        if (part.type === "tool-call") {
          flushText()
          if (part.providerExecuted === true) continue
          input.push(lowerToolCall(part, key, customTool(part), asyncCall(part)))
          calledTool = true
          continue
        }
        if (part.type === "tool-result" && part.providerExecuted === true) {
          flushText()
          const id = itemID(part.native, key)
          const hosted =
            part.result.type !== "json"
              ? undefined
              : Schema.is(HostedToolItem)(part.result.value)
                ? part.result.value
                : adapter.restoreHostedToolItem?.(part.result.value)
          if (id !== undefined && hosted?.id === id) {
            if (!hostedToolItems.has(id)) {
              input.push(hosted)
              hostedToolItems.add(id)
            }
            continue
          }
          const content: ReadonlyArray<Content> =
            part.result.type === "content"
              ? part.result.value
              : [{ type: "text", text: ProviderShared.toolResultText(part) }]
          input.push({
            type: "message",
            role: "user",
            content: yield* Effect.forEach(content, (item) => lowerToolResultContentItem(item, request, adapter)),
          })
          continue
        }
        if (part.type === "media") {
          flushText()
          // Responses has no assistant-authored image item; replay generated media (e.g. from Gemini) as user input.
          input.push({
            type: "message",
            role: "user",
            content: [yield* lowerMedia(part, request, adapter)],
          })
          continue
        }
        return yield* ProviderShared.unsupportedContent(adapter.name, "assistant", [
          "text",
          "reasoning",
          "tool-call",
          "tool-result",
          "media",
        ])
      }
      flushText()
      continue
    }

    for (const part of message.content) {
      // An async call's running result has no output: the call stays unanswered until its final result.
      if (part.running) continue
      input.push({
        type: customTool(part) ? "custom_tool_call_output" : "function_call_output",
        call_id: part.id,
        output: yield* lowerToolResultOutput(part, request, adapter),
      })
    }
  }

  return input
})

// The system prompt leads `input` as a developer message: GPT-6.2 models never cache top-level `instructions`.
export const lowerConversation = Effect.fnUntraced(function* (request: TextRequest, adapter: ProviderAdapter) {
  const system = ProviderShared.joinText(request.system)
  const messages = yield* lowerMessages(request, adapter)
  return {
    model: request.model.id,
    input: [
      ...(system ? [{ type: "message" as const, role: "developer" as const, content: system }] : []),
      ...(servedByMeta(request) ? attachToolMedia(messages) : messages),
    ],
  }
})

export const lowerGeneration = (request: TextRequest, options = OpenResponsesOptions.resolve(request)) => {
  const cacheKey = ProviderShared.promptCacheKey(request)
  const parallelToolCalls = resolveParallelToolCalls(request, options)
  return {
    stream: true as const,
    max_output_tokens: request.maxTokens,
    temperature: request.temperature,
    top_p: request.topP,
    presence_penalty: request.presencePenalty,
    frequency_penalty: request.frequencyPenalty,
    ...(options.store !== undefined ? { store: options.store } : {}),
    ...(options.metadata ? { metadata: options.metadata } : {}),
    ...(options.safetyIdentifier ? { safety_identifier: options.safetyIdentifier } : {}),
    ...(options.streamOptions?.includeObfuscation !== undefined
      ? { stream_options: { include_obfuscation: options.streamOptions.includeObfuscation } }
      : {}),
    ...(options.topLogprobs !== undefined ? { top_logprobs: options.topLogprobs } : {}),
    ...(cacheKey ? { prompt_cache_key: cacheKey } : {}),
    ...(options.include ? { include: options.include } : {}),
    ...(options.reasoningEffort || options.reasoningSummary
      ? { reasoning: { effort: options.reasoningEffort, summary: options.reasoningSummary } }
      : {}),
    ...(options.textVerbosity ? { text: { verbosity: options.textVerbosity } } : {}),
    ...(options.serviceTier ? { service_tier: options.serviceTier } : {}),
    ...(options.maxToolCalls !== undefined ? { max_tool_calls: options.maxToolCalls } : {}),
    ...(parallelToolCalls !== undefined ? { parallel_tool_calls: parallelToolCalls } : {}),
    ...(options.truncation ? { truncation: options.truncation } : {}),
  }
}

export const resolveParallelToolCalls = (request: TextRequest, options = OpenResponsesOptions.resolve(request)) => {
  const configured = options.parallelToolCalls
  if (configured !== undefined) return configured
  const disabled = request.toolChoice?.disableParallelToolUse
  return disabled === undefined ? undefined : !disabled
}

export const allowedToolChoice = (
  options: OpenResponsesOptions.Resolved,
  custom: ReadonlyMap<string, OpenAIFreeform.Custom>,
) => {
  const allowed = options.allowedTools
  if (!allowed) return undefined
  return {
    type: "allowed_tools" as const,
    mode: allowed.mode,
    tools: allowed.toolNames.map((name) => namedTool(name, custom)),
  }
}

export const lowerChoice = <Choice = ToolChoice>(
  request: TextRequest,
  options: OpenResponsesOptions.Resolved,
  custom: ReadonlyMap<string, OpenAIFreeform.Custom>,
  lower: (choice: NonNullable<TextRequest["toolChoice"]>) => Choice = (choice) =>
    lowerToolChoice(choice, custom) as Choice,
): ToolChoice | Choice | undefined =>
  ProviderShared.flattenTools(request.tools).length === 0 && !addsTools(request)
    ? undefined
    : (allowedToolChoice(options, custom) ?? (request.toolChoice ? lower(request.toolChoice) : undefined))

/** Expects tool namespaces already flattened, as `protocol.body.from` passes it; otherwise run `ProviderShared.flattenRequest` first. */
export const fromRequestWithAdapter = Effect.fn("OpenResponses.fromRequestWithAdapter")(function* (
  request: TextRequest,
  adapter: ProviderAdapter,
): Effect.fn.Return<OpenResponsesBody, AIError> {
  const definitions = ProviderShared.flattenTools(request.tools)
  const options = OpenResponsesOptions.resolve(request)
  const custom = OpenAIFreeform.tools(request)
  const updates = resolveEffortUpdates(request, options.reasoningEffort)
  return {
    ...(yield* lowerConversation(updates.request, adapter)),
    ...lowerGeneration(request, { ...options, reasoningEffort: updates.effort }),
    tools: definitions.length === 0 ? undefined : yield* lowerTools(definitions, adapter, custom),
    tool_choice: lowerChoice(request, options, custom),
  }
})

/** Expects tool namespaces already flattened, as `protocol.body.from` passes it; otherwise run `ProviderShared.flattenRequest` first. */
export const fromRequest = (request: TextRequest) => fromRequestWithAdapter(request, BASE_ADAPTER)

export const nativeKeys = Object.keys(OpenResponsesOptions.Options.fields)
