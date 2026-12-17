import type {
  ModelRef,
  SessionMessageAssistant,
  SessionMessageIdle,
  SessionMessageInfo,
  SessionMessageShell,
  SessionMessageUser,
  SessionStatus,
} from "@mdevs/mai-client/promise"
import { Effect, Option, Predicate, Schema } from "effect"
import { timelineNoticeRequired, type TimelineDetail } from "../timeline/detail"
import { TimelineRow, type PartGroup, type PartRef } from "../timeline/timeline-row"
import { launchOf } from "../timeline/facts"
import { placeNotice, placeScriptChange, type Place, type PlaceFactOf } from "../timeline/place"
import { type FlattenedExecuteResult } from "./codemode"
import { resolveExecutePart } from "./codemode"
import { noticeEvent, workKey, type TimelineEvent } from "./events"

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

export type Turn = {
  id: string
  time: { created: number }
  user?: SessionMessageUser
  shell?: SessionMessageShell
  entries: Entry[]
}

export type Content = SessionMessageAssistant["content"][number]

export type GroupRow = Extract<TimelineRow.TimelineRow, { _tag: "AssistantPart" }>

export type PriorGroup = { index: number; row: GroupRow }

/** Everything the projection reads to build the New timeline's rows. */
export type Input = {
  messages: SessionMessageInfo[]
  status: SessionStatus
  detail: TimelineDetail
  pendingInputIDs?: ReadonlySet<string>
  queuedCompactionIDs: readonly string[]
  turnDiffs: boolean
  /** Whether a part shows. Text and thoughts are read through signals, so a streamed delta does not rebuild the rows. */
  shows: (content: Content) => boolean
  /** Where a part shows, each call placed once per build. */
  place: (content: Content, commentary?: boolean) => Place
  /** What placing a call reads, through a signal per call. */
  factOf?: PlaceFactOf
  /** Flattens a Code Mode execute tool part into normal timeline parts when 1..K calls are present. */
  flatten: (tool: Extract<Content, { type: "tool" }>) => FlattenedExecuteResult
}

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

/**
 * The New timeline's rows. It returns the same shape as the current timeline's projection, so the app scrolls, searches
 * and reveals either the same way.
 */

export type Switch = Extract<SessionMessageInfo, { type: "agent-switched" | "model-switched" | "location-switched" }>

export type SwitchRun = { userMessageID: string; switches: Switch[] }

export function switchRows(run: SwitchRun) {
  const agent = netSwitch(
    run.switches.filter((message) => message.type === "agent-switched"),
    (first, last) => first.previous === last.agent,
  )

  const model = netSwitch(
    run.switches.filter((message) => message.type === "model-switched"),
    (first, last) =>
      first.previous?.providerID === last.model.providerID &&
      first.previous.id === last.model.id &&
      first.previous.variant === last.model.variant,
  )

  const location = netSwitch(
    run.switches.filter((message) => message.type === "location-switched"),
    (first, last) => first.previous?.location.directory === last.location.directory,
  )

  const moved = location
    ? [new TimelineRow.Notice({ userMessageID: run.userMessageID, messageID: location.last.id })]
    : []

  const first = (message: Switch | undefined) => (message ? run.switches.indexOf(message) : run.switches.length)

  // Keyed by whichever of the two came first, so the row keeps its place as later switches arrive.
  const kinds = [agent, model].filter(Predicate.isNotUndefined).toSorted((a, b) => first(a.first) - first(b.first))

  const chose = kinds[0]
    ? [
        new TimelineRow.Notice({
          userMessageID: run.userMessageID,
          messageID: kinds[0].last.id,
          alongside: kinds[1]?.last.id,
          from: model && model.first !== model.last ? model.first.id : undefined,
        }),
      ]
    : []

  return first(location?.first) < Math.min(first(agent?.first), first(model?.first))
    ? [...moved, ...chose]
    : [...chose, ...moved]
}

// The first and last switch of one kind, unless the last one returns to where the first started.
export function netSwitch<T>(switches: T[], unchanged: (first: T, last: T) => boolean) {
  const first = switches.at(0)

  const last = switches.at(-1)

  if (!first || !last || (switches.length > 1 && unchanged(first, last))) return undefined

  return { first, last }
}

export function isFailedIdle(message: SessionMessageInfo): message is FailedIdle {
  return message.type === "idle" && message.outcome === "failed" && !!message.error
}

/**
 * Grouped notices join the activity group, shell reports can share an events row, and each subagent report keeps
 * its own place in the timeline.
 */
export function groupNotices(
  rows: TimelineRow.TimelineRow[],
  detail: TimelineDetail,
  messageByID: ReadonlyMap<string, SessionMessageInfo>,
) {
  return rows.reduce<TimelineRow.TimelineRow[]>((result, row) => {
    const previous = result.at(-1)
    // Live status renders nothing while other feedback shows, so a group below it spaces from the content above it.
    const above = Predicate.isTagged(previous, "Activity") ? result.at(-2) : previous
    const message = Predicate.isTagged(row, "Notice") ? messageByID.get(row.messageID) : undefined
    const event = message && noticeEvent(message)

    // Work that reports back right after the activity group that started it, with nothing between, finishes there.
    if (
      message &&
      event?.kind === "shell" &&
      !event.failed &&
      Predicate.isTagged(previous, "AssistantPart") &&
      previous.group.type === "context" &&
      previous.userMessageID === row.userMessageID &&
      launches(previous.group, event, messageByID)
    ) {
      result[result.length - 1] = new TimelineRow.AssistantPart({
        ...previous,
        group: { ...previous.group, refs: [...previous.group.refs, { messageID: message.id, partID: message.id }] },
      })

      return result
    }

    const type = message ? noticeGroup(detail, message, event) : undefined

    const current =
      Predicate.isTagged(row, "Notice") && type
        ? new TimelineRow.AssistantPart({
            userMessageID: row.userMessageID,
            previousAssistantPart: Predicate.isTagged(above, "AssistantPart"),
            spacing:
              Predicate.isTagged(above, "AssistantPart") || Predicate.isTagged(above, "Error") ? "tool" : undefined,
            group: {
              type,
              key: `${type === "context" ? "message" : "events"}:${row.messageID}`,
              refs: [{ messageID: row.messageID, partID: row.messageID }],
            },
          })
        : row

    if (
      Predicate.isTagged(previous, "AssistantPart") &&
      Predicate.isTagged(current, "AssistantPart") &&
      previous.userMessageID === current.userMessageID &&
      previous.group.type !== "part" &&
      current.group.type !== "part" &&
      joins(previous.group, current.group, messageByID)
    ) {
      result[result.length - 1] = new TimelineRow.AssistantPart({
        ...previous,
        group: { ...previous.group, refs: [...previous.group.refs, ...current.group.refs] },
      })

      return result
    }

    result.push(current)

    return result
  }, [])
}

// Activity groups next to each other read as one, except that notices never join a run of thoughts: the thoughts stay
// thought rows, and the notices a row of their own. Notices reporting back join each other, never the calls that
// started the work, which count separately.
export function joins(
  previous: Exclude<PartGroup, { type: "part" }>,
  current: Exclude<PartGroup, { type: "part" }>,
  messageByID: ReadonlyMap<string, SessionMessageInfo>,
) {
  const notices = (group: Exclude<PartGroup, { type: "part" }>) =>
    group.refs.every((ref) => ref.messageID === ref.partID)

  const thoughts = (group: Exclude<PartGroup, { type: "part" }>) =>
    group.refs.every((ref) => resolveContent(messageByID.get(ref.messageID), ref.partID)?.type === "reasoning")

  if (previous.type === "context" && current.type === "context")
    return !((notices(previous) && thoughts(current)) || (thoughts(previous) && notices(current)))

  return previous.type === "events" && current.type === "events" && notices(previous) && notices(current)
}

// Whether an activity group started the work an event is about.
export function launches(
  group: Exclude<PartGroup, { type: "part" }>,
  event: TimelineEvent,
  messageByID: ReadonlyMap<string, SessionMessageInfo>,
) {
  const key = workKey(event)

  return (
    key !== undefined &&
    group.refs.some((ref) => {
      const content = resolveContent(messageByID.get(ref.messageID), ref.partID)

      return content?.type === "tool" && launchOf(content)?.key === key
    })
  )
}

export function noticeGroup(detail: TimelineDetail, message: SessionMessageInfo, event?: TimelineEvent) {
  if (event) return event.kind === "subagent" ? ("subagent" as const) : ("events" as const)

  return placeNotice(message, detail, "next") === "grouped" ? ("context" as const) : undefined
}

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

export function groupContent(
  items: { messageID: string; partID: string; content: Content; script?: boolean }[],
  place: Input["place"],
  commentary: ReadonlySet<Content>,
  detail: TimelineDetail,
): PartGroup[] {
  const groups: PartGroup[] = []
  let adjacent: { type: "context" | "file" | "read" | "events" | "thought"; refs: PartRef[] } | undefined

  const flush = () => {
    const current = adjacent
    const first = current?.refs[0]

    if (!first) return
    adjacent = undefined

    // A thought alone keeps its own row; thoughts one after another read as one.
    if (current.type === "thought" && current.refs.length === 1) {
      groups.push({ type: "part", key: `part:${first.messageID}:${first.partID}`, ref: first })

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
  }

  const placed = items.map((item) =>
    item.script ? placeScriptChange(detail) : place(item.content, commentary.has(item.content)),
  )

  items.forEach((item, index) => {
    const group = placed[index]!.group
    const type = group !== "part" ? group : item.content.type === "reasoning" && !item.script ? "thought" : undefined

    if (type === "subagent") {
      flush()
      groups.push({
        type,
        key: `subagent:${item.messageID}:${item.partID}`,
        refs: [{ messageID: item.messageID, partID: item.partID }],
      })

      return
    }

    if (type) {
      if (adjacent?.type !== type) flush()
      adjacent ??= { type, refs: [] }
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

export function isNotice(message: SessionMessageInfo): message is Notice {
  if (message.type === "user" || message.type === "assistant" || message.type === "shell" || message.type === "idle")
    return false

  if (message.type !== "synthetic") return true

  return message.metadata?.source === "subagent" || !!message.description?.trim() || timelineNoticeRequired(message)
}

/** A part of an assistant message by its ID: a tool's own ID, a flattened execute call, or `<message>:<text|reasoning>:<n>`. */
export function resolveContent(message: SessionMessageInfo | undefined, partID: string): Content | undefined {
  if (message?.type !== "assistant") return undefined

  return (
    contentEntries(message).find((entry) => entry.id === partID)?.content ?? resolveExecutePart(message.content, partID)
  )
}

export function contentEntries(message: SessionMessageAssistant) {
  const ordinals = { text: 0, reasoning: 0 }

  return message.content.map((content) => ({
    id: content.type === "tool" ? content.id : `${message.id}:${content.type}:${ordinals[content.type]++}`,
    content,
  }))
}
