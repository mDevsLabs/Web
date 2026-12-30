import type { ContentPart, Message, TextRequest, ToolEntry } from "@mdevs/mai-ai/effect"
import { Effect } from "effect"
import type { Database } from "../../database/database.js"
import { Token } from "../../util/token.js"
import type { SessionContext } from "../context.js"
import { SessionHistory } from "../history.js"
import type { SessionMessage } from "../message.js"
import { SessionModelRequest } from "../model-request.js"
import { SessionRecentText } from "../recent-text.js"
import { toLLMMessages } from "../runner/to-llm-message.js"
import type { SessionSchema } from "../schema.js"
import {
  AUDIO_BASE64_PER_TOKEN,
  CACHE_LIFETIME,
  DURATION_UNITS,
  type Estimate,
  IMAGE_TOKEN_ESTIMATE,
  OMITTED,
  OUTPUTS_CLIPPED,
  OUTPUTS_REMOVED,
  PDF_TOKEN_ESTIMATE,
  PRECOMPUTED_TAIL_SHARE,
  type Precomputed,
  RESERVE_MIN,
  RESERVE_SHARE,
  SUMMARY_OUTPUT_FLOOR,
  type Settings,
  TRANSCRIPT_CLIP,
  USER_ONLY,
  VIDEO_BASE64_PER_TOKEN,
} from "./types.js"

/**
 * Where the messages kept beside a held summary start, or -1 when the summary no longer describes this
 * conversation: a compaction or revert since replaced its start.
 */
export const heldIndex = (held: Precomputed, context: SessionContext.Loaded) => {
  if (held.firstID !== context.messages[0]?.id) return -1
  return context.messages.findIndex((message) => message.id === held.keepID)
}

/** Estimated text a swapped-in summary keeps verbatim: every message from `index` on. */
export const tailTokens = (context: SessionContext.Loaded, index: number) =>
  Token.estimate(context.messages.slice(index).map(SessionRecentText.messageToText).filter(Boolean).join("\n\n"))

export const tailLimit = (budget: number) => Math.floor(budget * PRECOMPUTED_TAIL_SHARE)

export const promptTokens = (tokens: { input: number; cache: { read: number; write: number } }) =>
  tokens.input + tokens.cache.read + tokens.cache.write

/** Milliseconds a prompt cache entry lives, from a `cache.ttl` such as "5m" or "1h". */
export const cacheLifetime = (ttl: string | undefined) => {
  const match = ttl?.match(/^(\d+)(ms|s|m|h|d)$/)
  return match ? Number(match[1]) * DURATION_UNITS[match[2] as keyof typeof DURATION_UNITS] : CACHE_LIFETIME
}

/** History loads from the latest completed compaction, so a previous one is always the first message. */
export const previousCompaction = (messages: ReadonlyArray<SessionMessage.Info>) => {
  const [first] = messages
  return first?.type === "compaction" && first.status === "completed" ? first : undefined
}

export const transcript = (context: SessionContext.Loaded, messages: ReadonlyArray<SessionMessage.Info>) =>
  SessionModelRequest.baseTranscript({
    agent: context.agent.info,
    model: context.model,
    tools: context.tools,
    initial: context.initial,
    messages,
    attachmentPaths: context.attachmentPaths,
  })

/**
 * The newest messages within `keep` tokens, from `keepID` on, are kept verbatim beside the summary.
 * Undefined when there is nothing to compact.
 */
export const splitConversation = (messages: ReadonlyArray<SessionMessage.Info>, keep: number) => {
  const entries = messages.flatMap((message) => {
    const text = SessionRecentText.messageToText(message)
    return text ? [{ message, text }] : []
  })
  if (entries.length === 0) return undefined

  const first = entries[recentStart(entries, keep, previousCompaction(messages))]
  return {
    keepID: first?.message.id,
  }
}

/** The request without the retained tail, which starts at the message with ID `from`. */
export const withoutTail = (request: TextRequest, from: SessionMessage.ID | undefined): TextRequest => {
  const index = from === undefined ? -1 : request.messages.findIndex((message) => message.id === from)
  if (index < 0) return request
  return { ...request, messages: request.messages.slice(0, index) }
}

const isTaskInput = (message: SessionMessage.Info) =>
  message.type === "user" || (message.type === "synthetic" && message.metadata?.source === "automation")

const recentStart = (
  entries: ReadonlyArray<{ readonly message: SessionMessage.Info; readonly text: string }>,
  keep: number,
  previous: SessionMessage.CompactionCompleted | undefined,
) => {
  // The tail is sent as text and each message carries its own tool calls and results, so it can start at any
  // message. One token more per message covers the separator between them and rounding, so the joined text stays
  // within `keep`. A newest message larger than `keep` on its own is summarized with the rest.
  const start = oldestToDrop(entries, (entry) => Token.estimate(entry.text) + 1, keep)
  if (start > 0) return start

  // Everything fits. Keep only the latest exchange rather than duplicating the whole conversation beside the summary.
  const latestInput = entries.findLastIndex((entry) => isTaskInput(entry.message))
  if (latestInput > 0) return latestInput

  // One exchange, nothing older. Summarize it all and keep nothing, unless a previous summary already
  // kept recent text, in which case keep everything and summarize only the summary before it.
  return previous && SessionRecentText.kept(previous) ? 0 : entries.length
}

const oldestToDrop = <T>(items: ReadonlyArray<T>, size: (item: T) => number, budget: number) => {
  let total = 0
  let start = items.length
  while (start > 0) {
    const next = total + size(items[start - 1])
    if (next > budget) break
    total = next
    start--
  }
  return start
}

/** One request message as transcript lines at a shortening level. Empty for what that level leaves out. */
export const flattenMessage = (message: Message, level: number) => {
  if (message.role === "system" || level === OMITTED) return ""
  if (level >= USER_ONLY && message.role !== "user") return ""
  return message.content
    .flatMap((part) => {
      if (part.type === "text") {
        if (!part.text) return []
        const text = level >= USER_ONLY ? clip(part.text) : part.text
        return [`[${message.role === "user" ? "User" : "Assistant"}]: ${text}`]
      }
      if (level >= USER_ONLY) return []
      if (part.type === "media") return [`[${part.media.mediaType} omitted]`]
      if (part.type === "tool-call") {
        const input = JSON.stringify(part.input) ?? ""
        return [`[Assistant tool call]: ${part.name}(${level >= OUTPUTS_REMOVED ? clip(input) : input})`]
      }
      if (part.type !== "tool-result") return []
      const result = part.result
      const label = result.type === "error" ? "Tool error" : "Tool result"
      if (level >= OUTPUTS_REMOVED) return [`[${label} omitted]`]
      const output =
        result.type === "content"
          ? SessionRecentText.serializeToolContent(result.value)
          : typeof result.value === "string"
            ? result.value
            : (JSON.stringify(result.value) ?? "")
      return [`[${label}]: ${level >= OUTPUTS_CLIPPED ? clip(output) : output}`]
    })
    .join("\n")
}

/** `value` cut to `TRANSCRIPT_CLIP` characters from its start and end, never splitting a surrogate pair. */
const clip = (value: string) => {
  if (value.length <= TRANSCRIPT_CLIP) return value
  const chars = Array.from(value)
  if (chars.length <= TRANSCRIPT_CLIP) return value
  const half = TRANSCRIPT_CLIP / 2
  const omitted = chars.length - TRANSCRIPT_CLIP
  return `${chars.slice(0, half).join("")}\n[… ${omitted} characters omitted …]\n${chars.slice(-half).join("")}`
}

/** Keep whole user messages and automation tasks within the token budget, excluding other synthetic context. */
export const recentUserMessages = (
  messages: ReadonlyArray<SessionMessage.Info>,
  model: Pick<SessionContext.Loaded["model"], "ref" | "capabilities" | "model">,
  keep: number,
) => {
  if (keep <= 0) return []
  const sendable = SessionModelRequest.boundMedia(taskInputMessages(messages, model))
  return sendable.slice(oldestToDrop(sendable, estimateMessage, keep))
}

/**
 * {@link recentUserMessages} over the session's original transcript, read newest first only until older messages
 * would fall outside `keep`, so a long session is not loaded whole.
 */
export const retainedUserMessages = Effect.fnUntraced(function* (
  db: Database.Interface["db"],
  sessionID: SessionSchema.ID,
  model: Pick<SessionContext.Loaded["model"], "ref" | "capabilities" | "model">,
  keep: number,
) {
  if (keep <= 0) return []
  let converted: ReadonlyArray<Message> = []
  let cursor: SessionHistory.TaskInputsCursor | undefined
  // Pages double, so a few large messages read little and many small ones take few queries;
  // capping at 128 limits how many extra attachments one page hydrates before `keep` is checked.
  for (let limit = 8; ; limit = Math.min(limit * 2, 128)) {
    const page = yield* SessionHistory.taskInputs(db, sessionID, limit, cursor).pipe(Effect.orDie)
    // `toLLMMessages` and `unsupportedParts` are per-message, so convert only the new page before bounding media.
    converted = [...taskInputMessages(page.messages, model), ...converted]
    const sendable = SessionModelRequest.boundMedia(converted)
    const start = oldestToDrop(sendable, estimateMessage, keep)
    if (start > 0 || page.next === undefined) return sendable.slice(start)
    cursor = page.next
  }
})

const taskInputMessages = (
  messages: ReadonlyArray<SessionMessage.Info>,
  model: Pick<SessionContext.Loaded["model"], "ref" | "capabilities" | "model">,
) => {
  const users = messages.filter(isTaskInput).map((message) => ({ ...message, skills: undefined }))
  return SessionModelRequest.unsupportedParts(
    toLLMMessages(users, model.ref),
    model.capabilities,
    model.model.provider,
    model.model.api.name,
  )
}

export const total = (estimate: Estimate) => estimate.measured + estimate.estimated

export const estimateContext = (context: SessionContext.Loaded) => total(estimatePrompt(context))

/** The size of the prompt `context` sends. */
export const estimatePrompt = (context: SessionContext.Loaded): Estimate => {
  const anchorIndex = context.messages.findLastIndex((message) => hasMeasuredPrompt(message, context.model.ref))
  const anchor = context.messages[anchorIndex]
  const base = transcript(context, context.messages.slice(Math.max(0, anchorIndex)))
  // TODO: Pass compaction history the runner has already shaped. This and `recentUserMessages` repeat the
  // runner's unsupported-media and image-budget passes; here the image budget only sees images since the anchor,
  // so image-heavy sessions can estimate high.
  const sent = SessionModelRequest.boundMedia(
    SessionModelRequest.unsupportedParts(
      base.messages,
      context.model.capabilities,
      context.model.model.provider,
      context.model.model.api.name,
    ),
  )
  // The anchor's usage covers its own output, but not its local tool results, which the provider never saw.
  const unmeasured = sent.filter((message) => message.role !== "assistant" || message.id !== anchor?.id)

  if (anchor?.type !== "assistant" || !anchor.tokens)
    return {
      measured: 0,
      estimated: estimateRequest({ system: base.system, tools: context.tools.definitions, messages: unmeasured }),
    }

  const tokens = anchor.tokens
  return {
    measured: tokens.input + tokens.cache.read + tokens.cache.write + tokens.output + tokens.reasoning,
    estimated: unmeasured.reduce((sum, message) => sum + estimateMessage(message), 0),
  }
}

/**
 * The largest request the model takes while leaving room for its reply: `RESERVE_SHARE` of the window, or
 * `RESERVE_MIN` when that is more. A summary request that must be shrunk is aimed at the same size. A window too small
 * to give up `RESERVE_MIN` keeps `RESERVE_SHARE`.
 */
export const calculateCeiling = (limit: SessionContext.Loaded["model"]["limit"], buffer: Settings["buffer"]) => {
  // With no window at all, only a provider rejection can limit the request.
  const window = inputWindow(limit)
  if (window <= 0) return Number.POSITIVE_INFINITY
  const tokens = typeof buffer === "string" ? Math.round((window * Number.parseFloat(buffer)) / 100) : buffer
  // A buffer that leaves no room, such as one set for a larger model, is ignored.
  if (tokens !== undefined && tokens < window) return window - tokens
  return window - Math.max(Math.floor(window * RESERVE_SHARE), window >= 2 * RESERVE_MIN ? RESERVE_MIN : 0)
}

/**
 * The largest summary request that leaves `RESERVE_MIN` of the window for the summary, or less when the request
 * cannot generate that much. Zero for an unknown window.
 */
export const summaryRoom = (limit: SessionContext.Loaded["model"]["limit"], output = RESERVE_MIN) =>
  Math.max(0, inputWindow(limit) - Math.min(RESERVE_MIN, output))

/**
 * The largest prompt the model takes, or 0 when unknown. Unknown limits are reported as 0, and an unknown input limit
 * falls back to the context window. The context window also holds the reply, so an input limit above it, as some
 * catalogs and config overrides report, cannot be used in full.
 */
export const inputWindow = (limit: SessionContext.Loaded["model"]["limit"]) =>
  limit.input && limit.context ? Math.min(limit.input, limit.context) : limit.input || limit.context

/**
 * Another provider's count may describe a native window this model cannot replay. History then holds the original
 * messages that window stood for, which the count leaves out, so only the current provider's counts are trusted.
 */
export const hasMeasuredPrompt = (message: SessionMessage.Info, model: SessionContext.Loaded["model"]["ref"]) =>
  message.type === "assistant" &&
  message.model.providerID === model.providerID &&
  !message.error &&
  message.tokens !== undefined &&
  promptTokens(message.tokens) > 0

/** The prompt size, only while the model, variant and agent that were measured still match; they shape the request. */
export const measuredPrompt = (context: SessionContext.Loaded) => {
  const anchor = context.messages.findLast((message) => hasMeasuredPrompt(message, context.model.ref))
  if (
    anchor?.type !== "assistant" ||
    anchor.model.id !== context.model.ref.id ||
    anchor.model.variant !== context.model.ref.variant ||
    anchor.agent !== context.agent.id
  )
    return undefined
  return estimatePrompt(context)
}

/**
 * `prepare` sizes the output limit for a request of `budget` tokens, but `deliver` can send a larger one when it
 * cannot shrink the conversation further. Lower the limit to the room the request being sent leaves in the window,
 * so the input and the requested output never exceed the window by our own estimate.
 *
 * The limit leaves the same margin for a low estimate that primary requests do. `deliver` aims at about 90% of the
 * window, so that margin alone would cut a summary near its target to the minimum; there it still gets up to
 * `SUMMARY_OUTPUT_FLOOR` of the room left without the margin.
 */
export const fitOutput = (
  request: TextRequest,
  limit: SessionContext.Loaded["model"]["limit"],
  size?: Estimate,
): TextRequest => {
  const current = request.maxTokens
  if (current === undefined) return request
  const input = size ?? { measured: 0, estimated: estimateRequest(request) }
  const maxTokens = Math.min(
    current,
    Math.max(
      SessionModelRequest.outputLimit(limit, input),
      Math.min(SUMMARY_OUTPUT_FLOOR, SessionModelRequest.outputLimit(limit, { measured: total(input), estimated: 0 })),
    ),
  )
  if (maxTokens === current) return request
  return { ...request, maxTokens }
}

export const estimateRequest = (request: Pick<TextRequest, "system" | "tools" | "messages">) =>
  request.system.reduce((sum, part) => sum + Token.estimate(part.text), 0) +
  request.tools.reduce((sum, tool) => sum + estimateTool(tool), 0) +
  request.messages.reduce((sum, message) => sum + estimateMessage(message), 0)

/** Only what providers receive; `metadata` and `native` stay local. */
const estimateTool = (tool: ToolEntry): number => {
  if (tool.type === "tool") return Token.estimate(tool.name + tool.description + JSON.stringify(tool.inputSchema))
  return (
    Token.estimate(tool.name + (tool.description ?? "")) +
    tool.tools.reduce((sum, entry) => sum + estimateTool(entry), 0)
  )
}

const estimateMessage = (message: Message) => message.content.reduce((sum, part) => sum + estimatePart(part), 0)

export const estimatePart = (part: ContentPart): number => {
  // An encrypted native compaction has no locally measurable size.
  if (part.type === "compaction") return Token.estimate(part.text ?? "")
  if (part.type === "effort") return 0
  if (part.type === "text" || part.type === "reasoning") return Token.estimate(part.text)
  if (part.type === "media") return estimateMedia(part.media.mediaType, SessionModelRequest.mediaBytes(part.media))
  if (part.type === "tool-call") return Token.estimate(part.name + (JSON.stringify(part.input) ?? ""))

  if (part.result.type === "content")
    return part.result.value.reduce(
      (sum, content) =>
        sum +
        (content.type === "text" ? Token.estimate(content.text) : estimateMedia(content.mime, content.uri.length)),
      0,
    )
  const value = part.result.value
  return Token.estimate(typeof value === "string" ? value : (JSON.stringify(value) ?? ""))
}

// Audio and video are counted by their size; a video costs at least what one frame, an image, does.
export const estimateMedia = (mime: string, base64Length: number) => {
  const type = mime.toLowerCase()
  if (type.startsWith("image/")) return IMAGE_TOKEN_ESTIMATE
  if (type === "application/pdf") return PDF_TOKEN_ESTIMATE
  if (type.startsWith("video/")) return Math.max(IMAGE_TOKEN_ESTIMATE, Math.ceil(base64Length / VIDEO_BASE64_PER_TOKEN))
  if (type.startsWith("audio/")) return Math.ceil(base64Length / AUDIO_BASE64_PER_TOKEN)
  return 0
}
