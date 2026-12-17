import type {
  SessionMessageAssistant,
  SessionMessageIdle,
  SessionMessageInfo,
  SessionMessageUser,
  SessionStatus,
} from "@mdevs/mai-client/promise"
import { Predicate } from "effect"
import { createComputed, createMemo, createSignal, mapArray, untrack, type Accessor } from "solid-js"
import { turnCommentary } from "../timeline/commentary"
import { type TimelineDetail } from "../timeline/detail"
import { TimelineRow } from "../timeline/timeline-row"
import {
  IDLE_TURN_PHASE,
  isInterruptedError,
  sameTurnPhase,
  transitionTurnPhase,
  viewTurnPhase,
  type TurnPhase,
  type TurnPhaseEvent,
  type TurnThinkingPlacement,
} from "../timeline/turn-phase-machine"
import { errorInfo } from "./errors"
import { hidesActivity, placeNotice, placer, scriptChangeItems, type PlaceFactOf } from "../timeline/place"
import { placeFacts } from "../timeline/projection"
import { executeFlattenedSignature, flattenExecuteParts, type FlattenedExecuteResult } from "./codemode"
import { echoesUserShell, liveThinkingShows, movedInPlace, textShows } from "./rules"

import {
  Notice,
  contentEntries,
  Entry,
  Turn,
  Content,
  Input,
  SwitchRun,
  switchRows,
  isFailedIdle,
  groupNotices,
  reuseTimelineRows,
  indexUserContext,
  indexAssistantMessages,
  groupContent,
  isNotice,
} from "./projection-helpers"
export { reuseTimelineRows, resolveContent, contentEntries } from "./projection-helpers"

export function createNextTimelineProjection(input: {
  sessionMessages: Accessor<SessionMessageInfo[]>
  status: Accessor<SessionStatus>
  timelineDetail: Accessor<TimelineDetail>
  pendingInputIDs?: Accessor<ReadonlySet<string>>
  queuedCompactionIDs?: Accessor<readonly string[]>
  /** Summarize each finished turn's changed files after it. */
  turnDiffs?: Accessor<boolean>
  /**
   * The server's `full_codemode` flag, off when left out: with it, each script is one Execute block whose changes show
   * and count (unless `flattenCodeMode` is on); without it, scripts flatten into their calls and their changes neither
   * show nor count.
   */
  scriptDiffs?: Accessor<boolean>
  /**
   * Flatten Code Mode `execute` scripts into native timeline rows even when `full_codemode` (`scriptDiffs`) is on,
   * while keeping script file diff cards and edit deduplication active.
   */
  flattenCodeMode?: Accessor<boolean>
}) {
  const scriptDiffs = () => input.scriptDiffs?.() ?? false
  const flattenCodeMode = () => input.flattenCodeMode?.() ?? false
  const executeBlock = () => scriptDiffs() && !flattenCodeMode()

  const sessionMessageByID = createMemo(
    () => new Map(input.sessionMessages().map((message) => [message.id, message] as const)),
  )

  const userContextByID = createMemo(() => indexUserContext(input.sessionMessages()))
  const assistantMessagesByParent = createMemo(() => indexAssistantMessages(input.sessionMessages()))

  // Row structure depends on the empty/non-empty boundary, not each text delta.
  // Keep the original content objects so row renderers still read live text.
  const textParts = mapArray(
    () =>
      input
        .sessionMessages()
        .flatMap((message) =>
          message.type === "assistant" ? message.content.filter((content) => content.type !== "tool") : [],
        ),
    (content) => {
      // A memo here went stale on every streamed delta, which marked the projection below pending; Solid then
      // re-checked each of its thousands of sources to find nothing changed. A signal set from a computation
      // notifies only when visibility actually flips.
      const [visible, setVisible] = createSignal(false)
      createComputed(() => setVisible(textShows(content)))

      // The signal only says when visibility flips, one computation after the write that flipped it. Rows built from
      // its value in between list a part that no longer shows, so the value comes from the part itself.
      return [content, () => (visible(), untrack(() => textShows(content)))] as const
    },
  )

  const textVisible = createMemo(() => new Map<Content, Accessor<boolean>>(textParts()))
  const factOf = placeFacts(input.sessionMessages, scriptDiffs)

  // Track each execute part's flattening signature through a signal so progress that keeps the same flattened rows
  // (e.g. polling ×N increments or > K fan-out loops) never rebuilds the projection.
  const executeParts = mapArray(
    () =>
      input
        .sessionMessages()
        .flatMap((message) =>
          message.type === "assistant"
            ? message.content.filter(
                (content): content is Extract<Content, { type: "tool" }> =>
                  content.type === "tool" && content.name === "execute",
              )
            : [],
        ),
    (tool) => {
      const signatureOf = () => executeFlattenedSignature(tool, scriptDiffs(), executeBlock())
      const [signature, setSignature] = createSignal(untrack(signatureOf))
      createComputed(() => setSignature(signatureOf()))

      return [
        tool,
        () => (signature(), untrack(() => flattenExecuteParts(tool, scriptDiffs(), executeBlock()))),
      ] as const
    },
  )

  const executeByTool = createMemo(
    () => new Map<Extract<Content, { type: "tool" }>, Accessor<FlattenedExecuteResult>>(executeParts()),
  )

  const projection = createMemo(() => {
    const detail = input.timelineDetail()
    const place = placer(detail, "next", factOf)
    const diffs = scriptDiffs()
    const block = executeBlock()

    const flatten = (tool: Extract<Content, { type: "tool" }>) =>
      executeByTool().get(tool)?.() ?? flattenExecuteParts(tool, diffs, block)

    return constructRows({
      messages: input.sessionMessages(),
      status: input.status(),
      detail,
      pendingInputIDs: input.pendingInputIDs?.(),
      queuedCompactionIDs: input.queuedCompactionIDs?.() ?? [],
      turnDiffs: input.turnDiffs?.() ?? false,
      place,
      factOf,
      flatten,
      shows: (content) =>
        content.type === "tool"
          ? place(content).placement !== "hidden"
          : (content.type === "text" || detail.thinking.placement !== "hidden") && textVisible().get(content)!(),
    })
  })

  const activeMessageID = createMemo(() => projection().activeMessageID)

  // Rows read their turn's phase, so a recomputed projection that leaves every phase as it was notifies none of them.
  const turnPhaseByID = createMemo(() => projection().turnPhaseByID, undefined, {
    equals: (previous, next) =>
      previous.size === next.size &&
      [...next].every(([id, phase]) => {
        const prior = previous.get(id)

        return !!prior && sameTurnPhase(prior, phase)
      }),
  })

  const rows = createMemo((previous: TimelineRow.TimelineRow[] | undefined) =>
    reuseTimelineRows(previous, projection().rows),
  )

  const rowByKey = createMemo(() => new Map(rows().map((row) => [TimelineRow.key(row), row] as const)))

  const messageRowIndex = createMemo(() => {
    const result = new Map<string, number>()
    rows().forEach((row, index) => {
      if (result.has(row.userMessageID)) return
      result.set(row.userMessageID, index)
    })

    return result
  })

  const messageLastRowIndex = createMemo(() => {
    const result = new Map<string, number>()
    rows().forEach((row, index) => result.set(row.userMessageID, index))

    return result
  })

  const lastAssistantGroupKey = createMemo(() => {
    const result = new Map<string, string>()
    rows().forEach((row) => {
      if (Predicate.isTagged(row, "AssistantPart")) result.set(row.userMessageID, row.group.key)
    })

    return result
  })

  return {
    activeMessageID,
    turnPhaseByID,
    assistantMessagesByParent,
    lastAssistantGroupKey,
    messageByID: sessionMessageByID,
    messageRowIndex,
    messageLastRowIndex,
    rowByKey,
    rows,
    sessionMessageByID,
    userContextByID,
  }
}

/**
 * How long a turn the user stopped worked: from its start, the user's message or else the agent's first step, to the end
 * of the step the user stopped. A stopped step may not record its end, so its parts' latest time stands in.
 */
export function workedDuration(user: SessionMessageUser | undefined, steps: readonly SessionMessageAssistant[]) {
  const start = user?.time.created ?? steps[0]?.time.created
  const stopped = steps.find((step) => isInterruptedError(step.error))

  if (start === undefined || !stopped) return undefined

  const end =
    stopped.time.completed ??
    Math.max(
      stopped.time.created,
      ...stopped.content.flatMap((content) =>
        content.type === "text" ? [] : [content.time?.completed ?? content.time?.created ?? stopped.time.created],
      ),
    )

  return Math.max(0, end - start)
}

function constructRows(input: Input) {
  const { turns, leading, openRun } = constructTurns(input)

  const activeMessageID =
    turns.findLast(
      (turn) => !input.pendingInputIDs?.has(turn.id) || turn.entries.some((entry) => entry.type === "idle"),
    )?.id ?? turns.at(-1)?.id

  // The thought the model is writing stands at the end of the turn in place of the status line, wherever thinking
  // shows. Once finished, it settles where the setting puts thoughts.
  const livePlacement = liveThinkingShows(input.detail) ? "separate" : "hidden"

  const turnPhaseByID = new Map(
    turns.map(
      (turn) => [turn.id, turnPhase(turn.entries, turn.id === activeMessageID, input.status, livePlacement)] as const,
    ),
  )

  const phaseOf = (turn: Turn) => turnPhaseByID.get(turn.id) ?? IDLE_TURN_PHASE

  const commentary = new Set(
    input.detail.commentary.placement !== "separate"
      ? turns.flatMap((turn) =>
          turnCommentary(
            turn.entries.filter((entry) => entry.type === "assistant"),
            openRun,
            viewTurnPhase(phaseOf(turn)).settled,
            input.shows,
          ),
        )
      : [],
  )

  const visible = (content: Content) =>
    !(commentary.has(content) && input.place(content, true).placement === "hidden") && input.shows(content)

  const contentVisible = (content: Content) => {
    if (content.type === "tool" && content.name === "execute") {
      const flat = input.flatten(content)

      if (flat.flattened)
        return (
          flat.parts.some((part) => visible(part.content)) ||
          (input.detail.edit.placement !== "hidden" && (input.factOf?.(content).changes ?? 0) > 0)
        )
    }

    return visible(content)
  }

  const noticeShows = (message: Notice) => placeNotice(message, input.detail, "next") !== "hidden"

  // Your messages and the commands you ran always show; any other turn shows when something in it does.
  const visibleTurns = turns.filter(
    (turn) =>
      turn.user ||
      turn.shell ||
      turn.entries.some((entry) =>
        entry.type === "notice"
          ? noticeShows(entry.message)
          : entry.type === "idle" ||
            entry.type === "diff" ||
            !!entry.message.error ||
            !!entry.message.retry ||
            entry.message.content.some(contentVisible),
      ),
  )

  const leadingRows = leading
    .filter(noticeShows)
    .map((message) => new TimelineRow.Notice({ userMessageID: turns[0]?.id ?? message.id, messageID: message.id }))

  // A turn gap holds the gap above its turn. A turn the user started stays a turn when older history loads, so it has
  // its gap unless it is the first row: after leading notices too, which then join the turn that loads above them.
  const gapped = (turn: Turn, index: number) => index > 0 || (leadingRows.length > 0 && !!(turn.user || turn.shell))

  const rows: TimelineRow.TimelineRow[] = [
    ...leadingRows,
    ...visibleTurns.flatMap((turn, index) => {
      if (turn.shell)
        return [
          ...(gapped(turn, index) ? [new TimelineRow.TurnGap({ userMessageID: turn.id })] : []),
          new TimelineRow.Shell({ userMessageID: turn.id, messageID: turn.shell.id }),
          ...turn.entries.flatMap((entry) =>
            entry.type === "notice" && noticeShows(entry.message)
              ? [new TimelineRow.Notice({ userMessageID: turn.id, messageID: entry.message.id })]
              : [],
          ),
        ]

      return turnRows(
        turn,
        gapped(turn, index),
        phaseOf(turn),
        input.detail,
        visible,
        commentary,
        input.place,
        input.flatten,
        input.factOf,
      )
    }),
  ]

  // Like the TUI, a queued compaction waits after the active turn and ahead of every steer still waiting for delivery.
  // Notices waiting for delivery are already in the active turn, since they report what happened.
  const pendingAt = rows.findIndex((row) => input.pendingInputIDs?.has(row.userMessageID))

  rows.splice(
    pendingAt < 0 ? rows.length : pendingAt,
    0,
    // Live status ends the turn, so it stays above the input the user steered in, which waits for the agent to reply.
    ...(input.status.type !== "idle" && activeMessageID && (pendingAt >= 0 || input.queuedCompactionIDs.length > 0)
      ? [new TimelineRow.Activity({ userMessageID: activeMessageID })]
      : []),
    ...input.queuedCompactionIDs.map(
      (inboxID) => new TimelineRow.CompactionQueued({ userMessageID: activeMessageID ?? inboxID, inboxID }),
    ),
  )

  const messageByID = new Map(input.messages.map((message) => [message.id, message]))

  return {
    activeMessageID,
    turnPhaseByID,
    rows: pairSwitches(groupNotices(rows, input.detail, messageByID), messageByID),
  }
}

// Everything since the last idle marker is one turn, including prompts steered in meanwhile. Notices before the first
// turn have none to join, so they lead.
function constructTurns(input: Input) {
  const userShellIDs = new Set(input.messages.flatMap((message) => (message.type === "shell" ? [message.shellID] : [])))
  const turns: Turn[] = []
  const leading: Notice[] = []
  const turnByUserID = new Map<string, Turn>()
  let current: Turn | undefined
  let openRun = 0
  let execution: { opener: string; turn: Turn; files: Set<string> } | undefined

  const appendIdle = (message: SessionMessageIdle) => {
    if (!isFailedIdle(message)) return
    const last = current?.entries.at(-1)

    if (
      last?.type === "notice" &&
      last.message.type === "compaction" &&
      last.message.status === "failed" &&
      !isInterruptedError(last.message.error)
    )
      return

    const lastStep = current?.entries.findLast((entry) => entry.type === "assistant" || entry.type === "idle")

    if (lastStep?.type === "assistant" && lastStep.message.error && !isInterruptedError(lastStep.message.error)) return

    if (current && !current.shell) {
      current.entries.push({ type: "idle", message })

      return
    }

    const turn: Turn = { id: message.id, time: message.time, entries: [{ type: "idle", message }] }
    turns.push(turn)
    current = turn
  }

  input.messages.forEach((message) => {
    if (echoesUserShell(message, userShellIDs) || movedInPlace(message)) return

    if (isNotice(message)) {
      // A notice still waiting for delivery, such as a subagent reporting back, already happened, so it joins the
      // working turn above the status line, even when input the user steered in meanwhile waits below it.
      const turn = input.pendingInputIDs?.has(message.id) ? (execution?.turn ?? current) : current

      if (turn) turn.entries.push({ type: "notice", message })
      else leading.push(message)

      return
    }

    if (message.type === "shell") {
      const turn: Turn = { id: message.id, time: message.time, shell: message, entries: [] }
      turns.push(turn)
      current = turn

      return
    }

    if (message.type === "user") {
      if (turnByUserID.has(message.id)) return
      const turn: Turn = { id: message.id, time: message.time, user: message, entries: [] }
      turns.push(turn)
      turnByUserID.set(message.id, turn)
      current = turn

      // Undelivered input has not joined the turn yet.
      if (!input.pendingInputIDs?.has(message.id))
        execution = { opener: execution?.opener ?? message.id, turn, files: execution?.files ?? new Set() }

      return
    }

    if (message.type === "idle") {
      appendIdle(message)
      openRun++

      // The summary follows the turn's last prompt, after any failure the marker reports.
      // Sorted like the diff route's git order, so the list keeps its order when the diffs arrive.
      if (input.turnDiffs && execution?.files.size)
        execution.turn.entries.push({
          type: "diff",
          message,
          from: execution.opener,
          files: [...execution.files].sort(),
        })
      execution = undefined

      return
    }

    if (message.type !== "assistant") return
    message.snapshot?.files?.forEach((file) => execution?.files.add(file))

    if (current && !current.shell) {
      current.entries.push({ type: "assistant", message, run: openRun })

      return
    }

    const turn: Turn = { id: message.id, time: message.time, entries: [{ type: "assistant", message, run: openRun }] }
    turns.push(turn)
    current = turn
  })

  return { turns, leading, openRun }
}

function turnRows(
  turn: Turn,
  previousTurn: boolean,
  phase: TurnPhase,
  detail: TimelineDetail,
  isVisible: (content: Content) => boolean,
  commentary: ReadonlySet<Content>,
  place: Input["place"],
  flatten: Input["flatten"],
  factOf?: PlaceFactOf,
) {
  const rows: TimelineRow.TimelineRow[] = []
  const assistantMessages = turn.entries.flatMap((entry) => (entry.type === "assistant" ? [entry.message] : []))
  const lastAssistant = assistantMessages.at(-1)
  const lastStep = turn.entries.findLast((entry) => entry.type === "assistant" || entry.type === "idle")
  const view = viewTurnPhase(phase)
  const thinking = view.separateThinkingRef
  const lastAssistantEntry = turn.entries.findLastIndex((entry) => entry.type === "assistant")

  const quietTail = turn.entries
    .slice(lastAssistantEntry + 1)
    .every((entry) => entry.type === "notice" && placeNotice(entry.message, detail, "next") === "hidden")

  if (previousTurn) rows.push(new TimelineRow.TurnGap({ userMessageID: turn.id }))

  if (turn.user) rows.push(new TimelineRow.UserMessage({ userMessageID: turn.id }))

  let assistantGroupIndex = 0
  let previousAssistantTool = false

  // An assistant message can produce several rows because its content parts are rendered separately. Notices end a
  // segment so none of those rows cross it.
  const appendAssistantSegment = (messages: SessionMessageAssistant[]) => {
    const visibleRefs = messages.flatMap((message, messageIndex) =>
      contentEntries(message).flatMap((entry) => {
        if (entry.content.type === "tool" && entry.content.name === "execute") {
          const flat = flatten(entry.content)

          if (flat.flattened) {
            const visibleParts = flat.parts.flatMap((part) =>
              isVisible(part.content)
                ? [{ messageID: message.id, messageIndex, partID: part.partID, content: part.content, script: false }]
                : [],
            )

            const calls = visibleParts.filter((part) => !part.partID.endsWith(":error"))

            const errors = visibleParts.filter((part) => part.partID.endsWith(":error"))

            return [...calls, ...scriptChangeItems(message.id, messageIndex, entry.content, detail, factOf), ...errors]
          }
        }

        return [
          ...(isVisible(entry.content) && !(thinking?.messageID === message.id && thinking.partID === entry.id)
            ? [{ messageID: message.id, messageIndex, partID: entry.id, content: entry.content, script: false }]
            : []),
          // A script's changes follow it, placed by the Edits setting even where the script itself hides.
          ...scriptChangeItems(message.id, messageIndex, entry.content, detail, factOf),
        ]
      }),
    )

    // While the turn runs, the thoughts it ends on read as Thinking until something else shows, since the model may
    // think again in its next step. A notice after them ends the run.
    const tail = messages.at(-1) === lastAssistant && view.live ? trailingThoughts(visibleRefs) : []
    const live = thinking ?? (quietTail ? tail.at(-1) : undefined)
    const settled = !live ? [] : thinking ? tail : tail.slice(0, -1)
    const refs = live ? visibleRefs.slice(0, visibleRefs.length - tail.length) : visibleRefs

    const interruptedAt = messages.findIndex((message) => isInterruptedError(message.error))
    const before = interruptedAt < 0 ? refs : refs.filter((ref) => ref.messageIndex <= interruptedAt)
    const after = interruptedAt < 0 ? [] : refs.filter((ref) => ref.messageIndex > interruptedAt)

    const appendGroups = (items: typeof refs) => {
      let offset = 0
      groupContent(items, place, commentary, detail).forEach((group) => {
        const tool = group.type !== "part" || items[offset]?.content.type !== "text"
        offset += group.type === "part" ? 1 : group.refs.length
        rows.push(
          new TimelineRow.AssistantPart({
            userMessageID: turn.id,
            group,
            previousAssistantPart: assistantGroupIndex > 0,
            spacing: assistantGroupIndex > 0 ? (previousAssistantTool && tool ? "tool" : "content") : undefined,
          }),
        )
        assistantGroupIndex += 1
        previousAssistantTool = tool
      })
    }

    appendGroups(before)

    // The user stopped the turn, so the timeline confirms it whatever the setting. Where the setting hides all of the
    // agent's activity, the work stopped first says how long it ran.
    if (interruptedAt >= 0) {
      if (hidesActivity(detail) && !rows.some((row) => Predicate.isTagged(row, "Worked")))
        rows.push(new TimelineRow.Worked({ userMessageID: turn.id }))
      rows.push(new TimelineRow.TurnDivider({ userMessageID: turn.id }))
      appendGroups(after)
    }

    if (messages.at(-1) !== lastAssistant) return

    // The live thought closes its own step, so notices that arrive meanwhile follow it.
    if (live)
      rows.push(
        new TimelineRow.Thinking({
          userMessageID: turn.id,
          ref: live,
          before: settled.map((ref) => ({ messageID: ref.messageID, partID: ref.partID })),
        }),
      )

    if (lastStep?.type !== "assistant") return

    if (view.retry)
      rows.push(
        new TimelineRow.Retry({
          userMessageID: turn.id,
          attempt: view.retry.attempt,
          message: view.retry.message,
          next: view.retry.next,
        }),
      )

    if (view.error) rows.push(new TimelineRow.Error({ userMessageID: turn.id, ...view.error }))
  }

  let assistantSegment: SessionMessageAssistant[] = []
  turn.entries.forEach((entry) => {
    switch (entry.type) {
      case "assistant":
        assistantSegment.push(entry.message)

        return
      case "idle":
        appendAssistantSegment(assistantSegment)
        assistantSegment = []

        if (entry === lastStep && view.error)
          rows.push(new TimelineRow.Error({ userMessageID: turn.id, ...view.error }))

        return
      case "diff":
        appendAssistantSegment(assistantSegment)
        assistantSegment = []
        rows.push(
          new TimelineRow.TurnDiff({
            userMessageID: turn.id,
            messageID: entry.message.id,
            from: entry.from,
            files: entry.files,
          }),
        )

        return
      case "notice":
        if (placeNotice(entry.message, detail, "next") === "hidden") return
        appendAssistantSegment(assistantSegment)
        assistantSegment = []
        rows.push(new TimelineRow.Notice({ userMessageID: turn.id, messageID: entry.message.id }))
    }
  })
  appendAssistantSegment(assistantSegment)

  return rows
}

// The thoughts a list of parts ends on, oldest first.
function trailingThoughts<T extends { content: Content; script: boolean }>(refs: T[]) {
  const start = refs.findLastIndex((ref) => ref.script || ref.content.type !== "reasoning") + 1

  return refs.slice(start)
}

// Each step replaces the phase the steps before it left, so the turn ends in the phase of its last step.
function turnPhase(entries: Entry[], active: boolean, status: SessionStatus, placement: TurnThinkingPlacement) {
  return entries.reduce(
    (phase, entry) => {
      if (entry.type === "idle")
        return transitionTurnPhase(phase, { type: "idle.failed", error: errorInfo(entry.message) })

      if (entry.type !== "assistant") return phase

      return transitionTurnPhase(phase, stepEvent(entry.message, active, status, placement))
    },
    transitionTurnPhase(IDLE_TURN_PHASE, { type: "started", live: active && status.type !== "idle" }),
  )
}

function stepEvent(
  message: SessionMessageAssistant,
  active: boolean,
  status: SessionStatus,
  placement: TurnThinkingPlacement,
): TurnPhaseEvent {
  const completed = message.time.completed !== undefined
  const last = !completed && active ? contentEntries(message).at(-1) : undefined

  return {
    type: "step",
    active,
    session: status.type,
    completed,
    reasoning:
      last?.content.type === "reasoning" && last.content.time?.completed === undefined
        ? { ref: { messageID: message.id, partID: last.id }, placement }
        : undefined,
    retry: message.retry
      ? { attempt: message.retry.attempt, message: message.retry.error.message, next: message.retry.at }
      : undefined,
    error: !message.error
      ? undefined
      : isInterruptedError(message.error)
        ? { interrupted: true }
        : { interrupted: false, info: errorInfo(message) },
  }
}

// Switches before one prompt, with nothing between, draw as one separator for the agent and the model, and one for a
// move. Only the last switch of each kind runs, and a kind switched back to where the run started draws nothing.
function pairSwitches(rows: TimelineRow.TimelineRow[], messageByID: ReadonlyMap<string, SessionMessageInfo>) {
  const switchOf = (row: TimelineRow.TimelineRow) => {
    const message = Predicate.isTagged(row, "Notice") ? messageByID.get(row.messageID) : undefined

    return message?.type === "agent-switched" ||
      message?.type === "model-switched" ||
      message?.type === "location-switched"
      ? message
      : undefined
  }

  const entries = rows.reduce<(TimelineRow.TimelineRow | SwitchRun)[]>((result, row) => {
    const value = switchOf(row)

    const run = result.at(-1)

    if (value && run && "switches" in run && run.userMessageID === row.userMessageID) {
      run.switches.push(value)

      return result
    }

    result.push(value ? { userMessageID: row.userMessageID, switches: [value] } : row)

    return result
  }, [])

  return entries.flatMap((entry) => ("switches" in entry ? switchRows(entry) : [entry]))
}
