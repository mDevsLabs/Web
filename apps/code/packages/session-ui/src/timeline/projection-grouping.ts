import type {
  ModelRef,
  SessionMessageAssistant,
  SessionMessageIdle,
  SessionMessageInfo,
  SessionMessageUser,
} from "@mdevs/mai-client/promise"
import { Effect, Option, Predicate, Schema } from "effect"
import { createComputed, createMemo, createSignal, mapArray, untrack, type Accessor } from "solid-js"
import { currentContentDefaultOpen, currentToolHasLoadedFiles } from "../message/current-tool-state"
import { TimelineRow, type PartGroup, type PartRef } from "./timeline-row"
import { timelineNoticeRequired, type TimelineDetail } from "./detail"
import { placeFactOf, type PlaceFact } from "./facts"
import { placeContent, placeScriptChange, type Place, type PlaceFactOf } from "./place"

export type Notice = Exclude<SessionMessageInfo, { type: "user" | "assistant" | "shell" | "idle" }>

export type FailedIdle = SessionMessageIdle & {
  outcome: "failed"
  error: NonNullable<SessionMessageIdle["error"]>
}

export type Entry =
  | { type: "assistant"; message: SessionMessageAssistant; run: number }
  | { type: "notice"; message: Notice }
  | { type: "idle"; message: FailedIdle }
  | { type: "diff"; message: SessionMessageIdle; from: string; files: string[] }

export type Content = SessionMessageAssistant["content"][number]

export type Tool = Extract<Content, { type: "tool" }>

export type GroupRow = Extract<TimelineRow.TimelineRow, { _tag: "AssistantPart" }>

export type PriorGroup = { index: number; row: GroupRow }

export const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))

export const decodeString = Schema.decodeUnknownOption(Schema.String)

// A field of the wrong type decodes as absent, so one bad field does not discard its neighbours.
export function lenient<S extends Schema.Top>(schema: S) {
  return Schema.optionalKey(schema.pipe(Schema.catchDecoding(() => Effect.succeedNone)))
}

export const decodeLocalAgent = Schema.decodeUnknownOption(Schema.Struct({ agent: Schema.String }))

export const decodeLocalModel = Schema.decodeUnknownOption(
  Schema.Struct({
    model: Schema.Struct({
      id: lenient(Schema.String),
      modelID: lenient(Schema.String),
      providerID: Schema.String,
      variant: lenient(Schema.String),
    }),
  }),
)

export const decodeErrorEnvelope = Schema.decodeUnknownOption(
  Schema.Struct({ error: Schema.optionalKey(Schema.Unknown), message: lenient(Schema.String) }),
)

export const decodeErrorDetails = Schema.decodeUnknownOption(
  Schema.Struct({ type: lenient(Schema.String), message: lenient(Schema.String), code: lenient(Schema.String) }),
)

export function reuseTimelineRows(previous: TimelineRow.TimelineRow[] | undefined, rows: TimelineRow.TimelineRow[]) {
  if (!previous?.length) return rows
  const byKey = new Map(previous.map((row) => [TimelineRow.key(row), row] as const))
  const groupByPart = new Map<string, PriorGroup>()
  previous.forEach((row, index) => {
    if (!Predicate.isTagged(row, "AssistantPart") || row.group.type === "part") return
    row.group.refs.forEach((ref) => groupByPart.set(groupPartKey(ref), { index, row }))
  })
  const reserved = new Map<string, number>()
  rows.forEach((row, index) => {
    if (!Predicate.isTagged(row, "AssistantPart") || row.group.type === "part") return
    const key = TimelineRow.key(row)

    if (byKey.has(key) && !reserved.has(key)) reserved.set(key, index)
  })
  const claimed = new Set<string>()

  const next = rows.map((input, index) => {
    const row = stabilizeGroupKey(groupByPart, reserved, input, index, claimed)
    const existing = byKey.get(TimelineRow.key(row))

    if (!existing) return row

    return TimelineRow.equals(existing, row) ? existing : row
  })

  if (previous.length === next.length && previous.every((row, index) => row === next[index])) return previous

  return next
}

export type UserSelection = { agent: string; model: ModelRef }

/** The agent and model a user message's metadata names, when it names them. */
export function localSelection(message: SessionMessageUser): Partial<UserSelection> {
  const localModel = Option.getOrUndefined(decodeLocalModel(message.metadata))?.model
  const localModelID = localModel?.id ?? localModel?.modelID

  return {
    agent: Option.getOrUndefined(decodeLocalAgent(message.metadata))?.agent,
    model:
      localModel && localModelID
        ? { id: localModelID, providerID: localModel.providerID, variant: localModel.variant }
        : undefined,
  }
}

export function indexUserContext(messages: SessionMessageInfo[]) {
  const result = new Map<string, UserSelection>()
  let agent = ""
  let model: ModelRef = { id: "", providerID: "" }
  let userID: string | undefined

  messages.forEach((message) => {
    if (message.type === "agent-switched") agent = message.agent

    if (message.type === "model-switched") model = message.model

    if (message.type === "user") {
      userID = message.id
      const local = localSelection(message)
      result.set(message.id, { agent: local.agent ?? agent, model: local.model ?? model })
    }

    if (message.type === "shell") userID = undefined

    if (message.type !== "assistant") return
    agent = message.agent
    model = message.model

    if (userID) result.set(userID, { agent, model })
  })

  return result
}

export function indexAssistantMessages(messages: SessionMessageInfo[]) {
  const result = new Map<string, SessionMessageAssistant[]>()
  let userID: string | undefined

  messages.forEach((message) => {
    if (message.type === "user") userID = message.id

    if (message.type === "shell") userID = undefined

    if (message.type !== "assistant") return

    if (!userID) userID = message.id
    const existing = result.get(userID)

    if (existing) {
      existing.push(message)

      return
    }

    result.set(userID, [message])
  })

  return result
}

export function stabilizeGroupKey(
  groupByPart: Map<string, PriorGroup>,
  reserved: Map<string, number>,
  row: TimelineRow.TimelineRow,
  rowIndex: number,
  claimed: Set<string>,
) {
  if (!Predicate.isTagged(row, "AssistantPart") || row.group.type === "part") return row

  const existing = row.group.refs.reduce<PriorGroup | undefined>((result, ref) => {
    const candidate = groupByPart.get(groupPartKey(ref))

    if (!candidate) return result
    const key = TimelineRow.key(candidate.row)

    if (claimed.has(key)) return result
    const owner = reserved.get(key)

    if (owner !== undefined && owner !== rowIndex) return result

    return !result || candidate.index < result.index ? candidate : result
  }, undefined)

  if (!existing) return row
  const key = TimelineRow.key(existing.row)
  claimed.add(key)

  if (row.group.key === existing.row.group.key) return row

  return new TimelineRow.AssistantPart({
    userMessageID: row.userMessageID,
    previousAssistantPart: row.previousAssistantPart,
    spacing: row.spacing,
    group: { ...row.group, key: existing.row.group.key },
  })
}

// Part refs are globally unique; keying by the turn would break reuse when a
// page-boundary turn regroups under its real user message after a history prepend.
export function groupPartKey(ref: PartRef) {
  return `${ref.messageID}:${ref.partID}`
}

export function renderable(
  content: Content,
  showReasoning: boolean,
  detail?: TimelineDetail,
  placeOf?: (content: Content) => Place,
) {
  if (content.type === "text") return !!content.text.trim()

  if (content.type === "reasoning")
    return (detail ? detail.thinking.placement !== "hidden" : showReasoning) && !!content.text.trim()

  if (detail) return (placeOf?.(content) ?? placeContent(content, detail, "current")).placement !== "hidden"

  if (content.name === "todowrite") return false

  if (content.name === "request_secret") return true

  if (content.name === "question") return content.state.status !== "streaming" && content.state.status !== "running"

  return true
}

export function groupContent(
  items: { messageID: string; partID: string; content: Content; script?: boolean }[],
  shellToolDefaultOpen: boolean,
  editToolDefaultOpen: boolean,
  commentary: ReadonlySet<Content>,
  detail?: TimelineDetail,
  placeOf?: (content: Content, commentary?: boolean) => Place,
): PartGroup[] {
  const groups: PartGroup[] = []
  let adjacent: { type: "context" | "file" | "read"; refs: PartRef[]; tools: boolean } | undefined

  const flush = () => {
    const current = adjacent
    const first = current?.refs[0]

    if (!first) return

    if (!current.tools && !detail) {
      groups.push(
        ...current.refs.map((ref) => ({ type: "part" as const, key: `part:${ref.messageID}:${ref.partID}`, ref })),
      )
      adjacent = undefined

      return
    }

    groups.push({
      type: current.type,
      key:
        current.type !== "context"
          ? `part:${first.messageID}:${first.partID}`
          : `context:${first.messageID}:${first.partID}`,
      refs: current.refs,
    })
    adjacent = undefined
  }

  const placed =
    placeOf && detail
      ? items.map((item) =>
          item.script ? placeScriptChange(detail) : placeOf(item.content, commentary.has(item.content)),
        )
      : undefined

  items.forEach((item, index) => {
    const group = placed?.[index]?.group

    const type = placed
      ? group === "context" || group === "read" || group === "file"
        ? group
        : undefined
      : contentGroupType(
          item.content,
          shellToolDefaultOpen,
          editToolDefaultOpen,
          adjacent?.type === "context" && adjacent.tools,
          commentary,
        )

    if (type) {
      if (adjacent?.type !== type) flush()
      adjacent ??= { type, refs: [], tools: false }
      adjacent.tools ||= item.content.type === "tool"
      adjacent.refs.push({ messageID: item.messageID, partID: item.partID })

      return
    }

    flush()
    groups.push({
      type: "part",
      key: `part:${item.messageID}:${item.partID}`,
      ref: { messageID: item.messageID, partID: item.partID },
    })
  })
  flush()

  return groups
}

// Without a detail setting, as in pages and embeds, groups follow the older shell and edit toggles.
export function contentGroupType(
  content: Content,
  shellExpanded: boolean,
  editExpanded: boolean,
  hasContextGroup: boolean,
  commentary: ReadonlySet<Content>,
) {
  if (content.type === "tool") return toolGroupType(content, shellExpanded, editExpanded, hasContextGroup)

  if (content.type === "text") return commentary.has(content) ? "context" : undefined

  return "context"
}

export function toolGroupType(
  content: Extract<Content, { type: "tool" }>,
  shellExpanded: boolean,
  editExpanded: boolean,
  hasContextGroup: boolean,
) {
  if (content.name === "request_secret" || content.name === "question" || currentToolHasLoadedFiles(content))
    return undefined

  if (content.state.status === "error") {
    if ((content.name === "shell" || content.name === "execute") && shellExpanded) return undefined

    if ((content.name === "edit" || content.name === "write" || content.name === "patch") && editExpanded)
      return undefined

    return "context"
  }

  if (
    !hasContextGroup &&
    (content.state.status !== "completed" ||
      ("metadata" in content.state && content.state.metadata?.status === "running")) &&
    (content.name === "shell" || content.name === "execute" || content.name === "subagent")
  )
    return undefined

  if (currentContentDefaultOpen(content, shellExpanded, editExpanded) !== true) return "context"

  if (content.name === "patch" || content.name === "edit" || content.name === "write") return "file"

  return undefined
}

export function reasoningHeading(text: string): string | undefined {
  const markdown = text.replace(/\r\n?/g, "\n")
  const html = lastHeading(markdown, /<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, (value) => value.replace(/<[^>]+>/g, " "))
  const atx = lastHeading(markdown, /^\s{0,3}#{1,6}[ \t]+(.+?)(?:[ \t]+#+[ \t]*)?$/gm)
  const setext = lastHeading(markdown, /^([^\n]+)\n(?:=+|-+)\s*$/gm)
  const strong = lastHeading(markdown, /^\s*(?:\*\*((?:(?!\*\*).)+)\*\*|__((?:(?!__).)+)__)\s*$/gm)

  const latest = [html, atx, strong].reduce<HeadingMatch | undefined>(
    (best, current) => (!best || (current && current.index >= best.index) ? current : best),
    undefined,
  )

  return (latest ?? setext)?.value
}

export type HeadingMatch = { index: number; value: string }

export function lastHeading(
  markdown: string,
  pattern: RegExp,
  transform?: (value: string) => string,
): HeadingMatch | undefined {
  return Array.from(markdown.matchAll(pattern)).reduce<HeadingMatch | undefined>((best, match) => {
    const raw = match[1] ?? match[2] ?? ""
    const value = cleanHeading(transform ? transform(raw) : raw)

    return value ? { index: match.index, value } : best
  }, undefined)
}

export function cleanHeading(value: string) {
  return value
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_~]+/g, "")
    .trim()
}

export function unwrapErrorMessage(message: string) {
  const text = message.replace(/^Error:\s*/, "").trim()
  const parse = (value: string) => Option.getOrUndefined(decodeJson(value))

  // A JSON string that itself holds JSON is unwrapped once.
  const read = (value: string) => {
    const first = parse(value)

    return Option.match(decodeString(first), { onNone: () => first, onSome: (inner) => parse(inner.trim()) })
  }

  const whole = read(text)
  const start = text.indexOf("{")
  const end = text.lastIndexOf("}")
  const json = whole === undefined && start !== -1 && end > start ? read(text.slice(start, end + 1)) : whole
  const envelope = Option.getOrUndefined(decodeErrorEnvelope(json))

  if (!envelope) return message
  const error = Option.getOrUndefined(decodeErrorDetails(envelope.error))

  if (error?.type && error.message) return `${error.type}: ${error.message}`

  if (error?.message) return error.message

  if (error?.type) return error.type

  if (error?.code) return error.code

  if (envelope.message) return envelope.message

  return Option.getOrUndefined(decodeString(envelope.error)) || message
}

export function isNotice(message: SessionMessageInfo): message is Notice {
  if (message.type === "user" || message.type === "assistant" || message.type === "shell" || message.type === "idle")
    return false

  if (message.type !== "synthetic") return true

  return !!message.description?.trim() || timelineNoticeRequired(message)
}

/**
 * The picked parts of every message, in order. A message is read again only when it changes, so a history page that
 * lands reads its own messages and not the loaded transcript.
 */
export function messageParts<Part>(
  messages: Accessor<SessionMessageInfo[]>,
  pick: (message: SessionMessageInfo) => Part[],
): Accessor<Part[]> {
  const each = mapArray(messages, (message) => createMemo(() => pick(message)))

  return createMemo(() => each().flatMap((parts) => parts()))
}

/**
 * Reads what placing each call needs through a signal per call. Streamed input and progress reports change a call many
 * times a second without moving it, and a signal notifies the rows only when what they read of it changes.
 */
export function placeFacts(
  messages: Accessor<SessionMessageInfo[]>,
  /** The server's `full_codemode` flag: without it, a script places no changes. */
  scriptDiffs: Accessor<boolean> = () => true,
): PlaceFactOf {
  const parts = mapArray(
    messageParts(messages, (message) =>
      message.type === "assistant" ? message.content.filter((content): content is Tool => content.type === "tool") : [],
    ),
    (tool) => {
      const [fact, setFact] = createSignal(
        untrack(() => placeFactOf(tool, tool.id, scriptDiffs())),
        { equals: samePlaceFact },
      )

      createComputed(() => setFact(placeFactOf(tool, tool.id, scriptDiffs())))

      // The signal only says when the fact changes, one computation after the write that changed it, so the value
      // comes from the part itself.
      return [tool, () => (fact(), untrack(() => placeFactOf(tool, tool.id, scriptDiffs())))] as const
    },
  )

  const byTool = createMemo(() => new Map<Tool, Accessor<PlaceFact>>(parts()))

  return (tool) => byTool().get(tool)?.() ?? placeFactOf(tool, tool.id, scriptDiffs())
}

export const placeFactKeys = [
  "name",
  "tool",
  "mode",
  "status",
  "failed",
  "stopped",
  "called",
  "groupedRead",
  "background",
  "changes",
] as const

export function samePlaceFact(previous: PlaceFact, next: PlaceFact) {
  return placeFactKeys.every((key) => previous[key] === next[key])
}
