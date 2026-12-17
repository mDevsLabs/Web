import type {
  SessionMessageAssistant,
  SessionMessageAssistantTool,
  SessionMessageInfo,
  SessionMessageUser,
  SessionStatus,
} from "@mdevs/mai-client/promise"
import { useI18n } from "@mdevs/mai-ui/context/i18n"
import { SessionTurn } from "@mdevs/mai-util/session-turn"
import { Predicate } from "effect"
import { Show, createComputed, createMemo, createSignal, onCleanup, untrack, type Accessor, type JSX } from "solid-js"
import { Spring, frameLoop, prefersReducedMotion } from "@mdevs/mai-ui/motion"
import type { SessionUserActions, SessionUserAttachmentReference, SessionUserComment } from "../actions"
import { useData } from "../context"
import { useSources } from "../context/sources"
import { turnSources } from "../sources/sources"
import { mediaExperiment } from "../media/experiment"
import { sameTurnMedia, turnGalleryMedia } from "../media/turn-media"
import { SessionReadToolGroup } from "../message/current-message"
import { FileChangeRuns, fileRuns, runDisclosureKey, ScriptChanges, taskAgentName } from "../tools/tool-renderer"
import type { TimelineDetail } from "../timeline/detail"
import { changesAfter } from "../timeline/script-output"
import { TimelineRow, type PartRef } from "../timeline/timeline-row"
import { userMessageRuns } from "../timeline/user-runs"
import { IDLE_TURN_PHASE, sameRef, viewTurnPhase } from "../timeline/turn-phase-machine"
import {
  DISPOSED_STEER_ARRIVAL_EVENT,
  INITIAL_STEER_ARRIVAL_STATE,
  shouldGrowUserMessage,
  shouldSnapUserRun,
  transitionSteerArrival,
} from "../timeline/steer-arrival-machine"
import { attached } from "../components/message-file"
import { findSourceExecute } from "./codemode"
import { TimelineEventItem, TimelineEventRow } from "./event-row"
import { noticeEvent, toolEvent } from "./events"
import { trackNestedRails } from "./nested-rail"
import { contentEntries, createNextTimelineProjection, resolveContent } from "./projection"
import { scriptFileFact, type FileFact } from "../timeline/facts"
import { diffOpens, placeContent } from "../timeline/place"
import { movedInPlace, thoughtOpens, toolRule } from "./rules"
import { timelineGaps } from "./spacing"
import { AssistantContent } from "./tools/assistant-content"
import { ContextGroup, type ActivityGroupPart } from "./tools/context-group"
import { FileGroup } from "./tools/file-group"
import { PatchTool } from "./tools/patch"
import { ThoughtRow } from "./tools/thought"

export const emptyAssistantMessages: SessionMessageAssistant[] = []

// Past this many files, the rest of a turn's changes wait behind "Show all".
export const turnDiffFileLimit = 5

export type Projection = ReturnType<typeof createNextTimelineProjection>

export type FramedTimelineRow = Exclude<TimelineRow.TimelineRow, TimelineRow.TurnGap>

export type Outcome = "completed" | "error" | "cancelled"

export type SessionUserPresentation = {
  displayText?: string
  comments?: SessionUserComment[]
  references?: SessionUserAttachmentReference[]
  /** A voice call's agent sent it on the user's behalf. */
  voice?: boolean
}

/** Draws the New timeline's rows. */

export function createNextTimelineRowRuntime(
  input: {
    sessionID: Accessor<string>
    status: Accessor<SessionStatus>
    projection: Projection
    presentation: (message: SessionMessageUser) => SessionUserPresentation | undefined
    actions?: SessionUserActions
    timelineDetail: Accessor<TimelineDetail>
    foldUserMessages?: Accessor<boolean>
    disclosure: {
      value: (key: string) => boolean | undefined
      set: (key: string, open: boolean) => void
      patchGroupKeys?: Map<string, string>
    }
    centered?: Accessor<boolean>
    padding?: Accessor<string>
    anchor?: (messageID: string) => string | undefined
    revealPart?: (target: string) => boolean
    flattenCodeMode?: Accessor<boolean>
  },
  hooks: {
    Notice: (props: { messageID: string; alongside?: string; from?: string; grouped?: boolean }) => JSX.Element
  },
) {
  const i18n = useI18n()
  const data = useData()
  const sourcesHost = useSources()
  const flattenCodeMode = () => input.flattenCodeMode?.() ?? false
  const flatExecuteBlock = () => data.flag("full_codemode") && !flattenCodeMode()
  // Cached timelines retain file-change subgroup identities alongside their disclosure choices.
  const patchGroupKeys = input.disclosure.patchGroupKeys ?? new Map<string, string>()
  const patchPartKeys = new WeakMap<SessionMessageAssistant["content"][number], string>()
  const executeSourceByTool = new WeakMap<SessionMessageAssistantTool, SessionMessageAssistantTool>()

  const turns = createMemo(() => {
    const messages = [...input.projection.messageByID().values()]

    return {
      toolShows,
      messages,
      legacy: SessionTurn.legacy(messages),
      indexes: new Map(messages.map((message, index) => [message.id, index])),
    }
  })

  const patchOwners = createMemo(() => {
    const owners = new Map<string, string>()
    const rows = input.projection.rows()
    // Track status changes before a group is first opened: a failed file change can
    // split an existing group without changing the projection's row identities.
    rows.forEach((row) => {
      if (!Predicate.isTagged(row, "AssistantPart") || row.group.type !== "context") return
      row.group.refs.forEach((ref) => {
        const content = resolveContent(input.projection.messageByID().get(ref.messageID), ref.partID)

        if (content?.type !== "tool" || toolRule(content).layout !== "file" || content.state.status === "error") return
        const part = `${ref.messageID}:${ref.partID}`
        const key = patchGroupKeys.get(part)

        if (key && !owners.has(key)) owners.set(key, part)
      })
    })

    return owners
  })

  const runs = createMemo(() => {
    const messages = input.projection.messageByID()
    const context = input.projection.userContextByID()

    const boundaries = [...messages.values()].filter((message) => !movedInPlace(message))

    return userMessageRuns(input.projection.rows(), boundaries, (id) => {
      const message = messages.get(id)
      const user = context.get(id)

      if (message?.type !== "user" || !user) return undefined
      const status = input.actions?.pending?.status(id)
      const presentation = input.presentation(message)

      return {
        kind: status === "steering" || status === "stranded" || status === "sending" ? "pending" : "sent",
        agent: user.agent,
        model: user.model,
        text: !!(presentation?.displayText ?? message.text),
        attachments: (message.files ?? []).some(attached) || !!presentation?.references?.length,
      }
    })
  })

  // A steer sent while the timeline is open grows in. Messages already there when a session loads, history loaded
  // above them, and rows the virtualizer remounts appear as they are. Every row change syncs here, so the driver reuses
  // its events and skips a sync whose inputs did not change.
  let arrivals = INITIAL_STEER_ARRIVAL_STATE
  const arrivalRendered = { type: "rendered" as const, messageID: "" }

  const noRows: readonly TimelineRow.TimelineRow[] = []
  const arrivalSync = { type: "sync" as const, sessionID: "", rows: noRows, busy: false }
  const arrivalGrown = { type: "grown" as const, messageID: "" }

  const syncArrivals = () => {
    const sessionID = input.sessionID()
    const rows = input.projection.rows()
    // The input's pending status lands after its row, so a message sent while the session works counts as a steer.
    const busy = input.status().type !== "idle"

    if (sessionID === arrivalSync.sessionID && rows === arrivalSync.rows && busy === arrivalSync.busy) return
    arrivalSync.sessionID = sessionID
    arrivalSync.rows = rows
    arrivalSync.busy = busy
    arrivals = transitionSteerArrival(arrivals, arrivalSync)
  }

  createComputed(syncArrivals)
  onCleanup(() => {
    arrivals = transitionSteerArrival(arrivals, DISPOSED_STEER_ARRIVAL_EVENT)
  })

  // A row can render before the sync for the rows that hold it, so it syncs first.
  const arriving = (messageID: string) =>
    untrack(() => {
      syncArrivals()

      if (!shouldGrowUserMessage(arrivals, messageID)) return false
      arrivalRendered.messageID = messageID
      arrivals = transitionSteerArrival(arrivals, arrivalRendered)

      return true
    })

  const grown = (messageID: string) => {
    arrivalGrown.messageID = messageID
    arrivals = transitionSteerArrival(arrivals, arrivalGrown)
  }

  // A run's gaps and meta lines snap while a steer arrives, because the arriving row grows in. Any other change, such
  // as a steer delivered into the run above, springs every gap and meta line together, so the bubbles below hold still.
  // Springs read this on every frame, so it holds for exactly as long as the grow runs.
  const runSnaps = () =>
    untrack(() => {
      syncArrivals()

      return shouldSnapUserRun(arrivals)
    })

  // The newest delivered prompt; reverting it undoes the last turn, so its menu calls the action Undo.
  const latestSent = createMemo(
    () =>
      [...input.projection.messageByID().values()].findLast(
        (message) => message.type === "user" && input.actions?.pending?.status(message.id) === undefined,
      )?.id,
  )

  // Hovering a run's bubbles, or the gaps between them, shows the meta line its last bubble carries. Each bubble's
  // body bridges the gaps to its neighbors, so moving between bubbles never hides the line, and an open menu keeps it
  // while the pointer is on the menu.
  const [hoveredMessage, setHoveredMessage] = createSignal<string>()
  const [menuMessage, setMenuMessage] = createSignal<string>()

  const runEnds = createMemo(() => {
    const ends = new Map<string, string>()
    const group: string[] = []
    input.projection.rows().forEach((row) => {
      if (!Predicate.isTagged(row, "UserMessage")) return
      group.push(row.userMessageID)

      if (runs().get(row.userMessageID)?.below) return
      group.splice(0).forEach((id) => ends.set(id, row.userMessageID))
    })

    return ends
  })

  const runHovered = (messageID: string) => {
    const ends = runEnds()

    return [hoveredMessage(), menuMessage()].some((id) => !!id && ends.get(id) === messageID)
  }

  const bubble = (target: EventTarget | null) =>
    target instanceof Element ? target.closest('[data-slot="user-message-body"]') : null

  const hoverZone = (messageID: string) => ({
    onPointerOver: (event: PointerEvent) => {
      if (bubble(event.target)) setHoveredMessage(messageID)
    },
    onPointerOut: (event: PointerEvent) => {
      const next = bubble(event.relatedTarget)

      if (next && event.currentTarget instanceof Element && event.currentTarget.contains(next)) return
      setHoveredMessage((current) => (current === messageID ? undefined : current))
    },
  })

  const run = (messageID: string) =>
    createMemo(() => runs().get(messageID), undefined, {
      equals: (a, b) => a?.above === b?.above && a?.below === b?.below,
    })

  const phase = (messageID: string) => viewTurnPhase(input.projection.turnPhaseByID().get(messageID) ?? IDLE_TURN_PHASE)

  const duration = (messageID: string) => {
    const user = input.projection.messageByID().get(messageID)

    if (user?.type !== "user") return null

    const message = input.projection
      .assistantMessagesByParent()
      .get(messageID)
      ?.findLast((message) => message.time.completed !== undefined)

    if (message?.time.completed === undefined || message.time.completed < user.time.created) return undefined

    return SessionTurn.duration(turns().messages, message, {
      index: turns().indexes.get(message.id),
      legacy: turns().legacy,
    })
  }

  const copyContentID = (messageID: string) => {
    if (phase(messageID).hideCopy) return null

    const message = input.projection
      .assistantMessagesByParent()
      .get(messageID)
      ?.findLast((message) => message.content.some((content) => content.type === "text" && !!content.text.trim()))

    return message
      ? contentEntries(message).findLast((entry) => entry.content.type === "text" && !!entry.content.text.trim())?.id
      : undefined
  }

  const latestCopyTurn = createMemo(() =>
    Array.from(input.projection.assistantMessagesByParent().keys()).findLast((id) => !!copyContentID(id)),
  )

  const padding = () => input.padding?.() ?? "px-4 md:px-6"

  const indexGroupContents = (refs: PartRef[]) => {
    const result = new Map<string, Map<string, SessionMessageAssistant["content"][number]>>()
    refs.forEach((ref) => {
      if (result.has(ref.messageID)) return
      const contents = new Map<string, SessionMessageAssistant["content"][number]>()
      const message = input.projection.messageByID().get(ref.messageID)

      if (message?.type === "assistant") {
        contentEntries(message).forEach((entry) => {
          // Match resolveContent's first entry when content IDs repeat.
          if (!contents.has(entry.id)) contents.set(entry.id, entry.content)
        })
      }

      result.set(ref.messageID, contents)
    })

    // Also resolve synthetic flattened execute calls and script errors referenced in this group.
    refs.forEach((ref) => {
      const contents = result.get(ref.messageID)

      if (!contents || contents.has(ref.partID)) return
      const resolved = resolveContent(input.projection.messageByID().get(ref.messageID), ref.partID)

      if (resolved) contents.set(ref.partID, resolved)
    })

    return result
  }

  const toolShows = (content: SessionMessageAssistant["content"][number]) =>
    placeContent(content, input.timelineDetail(), "next").placement !== "hidden"

  const renderAssistant = (row: Accessor<TimelineRow.AssistantPart>, onSizeChange?: () => void) => {
    if (row().group.type === "context") {
      const parts = createMemo(() => {
        const group = row().group

        if (group.type !== "context") return []
        const contents = indexGroupContents(group.refs)
        const streaming = phase(row().userMessageID).streamingReasoningRef

        return group.refs.flatMap<ActivityGroupPart>((ref) => {
          const content = contents.get(ref.messageID)?.get(ref.partID)

          if (content?.type === "tool") {
            patchPartKeys.set(content, `${ref.messageID}:${ref.partID}`)
            const message = input.projection.messageByID().get(ref.messageID)
            const source = message?.type === "assistant" ? findSourceExecute(message.content, content) : undefined

            if (source) executeSourceByTool.set(content, source)

            return [content]
          }

          if (content?.type === "reasoning")
            return [
              {
                ...content,
                id: ref.partID,
                streaming: sameRef(streaming, ref),
              },
            ]
          const message = input.projection.messageByID().get(ref.messageID)

          if (content?.type === "text" && message?.type === "assistant")
            return [
              {
                type: "text",
                id: ref.partID,
                render: () => <AssistantContent message={message} content={content} contentID={ref.partID} />,
              },
            ]

          const script =
            message?.type === "assistant" ? scriptFileFact(message.content, ref.messageID, ref.partID) : undefined

          if (script)
            return [
              {
                type: "file",
                id: ref.partID,
                file: script,
                render: () => (
                  <ScriptChanges
                    files={[script]}
                    render={PatchTool}
                    fileOpen={(path) => input.disclosure.value(`patch:${path}`) ?? diffOpens(input.timelineDetail())}
                    onFileOpenChange={(path, open) => input.disclosure.set(`patch:${path}`, open)}
                    onSizeChange={onSizeChange}
                  />
                ),
              },
            ]

          if (ref.messageID !== ref.partID || !message) return []
          const event = noticeEvent(message)

          if (event) return [{ type: "event", id: ref.partID, event }]

          if (message.type !== "assistant" && message.type !== "user")
            return [
              {
                type: "notice",
                id: ref.partID,
                render: () => hooks.Notice({ messageID: ref.messageID, grouped: true }),
              },
            ]

          return []
        })
      })

      const key = () => `context:${row().group.key}`

      return (
        <div class="contents" data-notices-only={parts().every((part) => part.type === "notice") ? "" : undefined}>
          <ContextGroup
            parts={parts()}
            patchGroupKey={(tools) => {
              const parts = tools.map((tool) => patchPartKeys.get(tool)!)

              // After a split, only the subgroup with the earliest surviving member keeps the old anchor.
              const key =
                parts
                  .map((part) => patchGroupKeys.get(part))
                  .find((key) => key !== undefined && parts.includes(patchOwners().get(key)!)) ?? parts[0]!

              parts.forEach((part) => patchGroupKeys.set(part, key))

              return key
            }}
            reasoningDefaultOpen={thoughtOpens(input.timelineDetail(), false)}
            reasoningOpen={(id) => input.disclosure.value(id)}
            onReasoningOpenChange={(id, open) => input.disclosure.set(id, open)}
            toolDefaultOpen={(tool) => placeContent(tool, input.timelineDetail(), "next").opens}
            toolOpen={(id) => input.disclosure.value(`${row().group.key}:tool:${id}`)}
            onToolOpenChange={(id, open) => input.disclosure.set(`${row().group.key}:tool:${id}`, open)}
            fileOpen={(path) => input.disclosure.value(`patch:${path}`) ?? diffOpens(input.timelineDetail())}
            onFileOpenChange={(path, open) => input.disclosure.set(`patch:${path}`, open)}
            open={input.disclosure.value(key()) === true}
            onOpenChange={(open) => input.disclosure.set(key(), open)}
            onSizeChange={onSizeChange}
            onRevealShell={input.revealPart}
            flattenCodeMode={flattenCodeMode()}
            sourceExecute={(tool) => executeSourceByTool.get(tool)}
          />
        </div>
      )
    }

    if (row().group.type === "thought") {
      const parts = createMemo(() => {
        const group = row().group

        if (group.type !== "thought") return []
        const contents = indexGroupContents(group.refs)

        return group.refs.flatMap((ref) => {
          const content = contents.get(ref.messageID)?.get(ref.partID)

          return content?.type === "reasoning" ? [{ ...content, id: ref.partID }] : []
        })
      })

      // Opening the thoughts is remembered by the first one, as it was while they were live.
      const key = () => {
        const group = row().group

        return group.type === "thought" ? group.refs[0]!.partID : group.key
      }

      return (
        <ThoughtRow
          parts={parts()}
          streaming={false}
          defaultOpen={thoughtOpens(input.timelineDetail(), false)}
          open={input.disclosure.value(key())}
          onOpenChange={(open) => input.disclosure.set(key(), open)}
          onContentRendered={onSizeChange}
        />
      )
    }

    if (row().group.type === "events" || row().group.type === "subagent") {
      const events = createMemo(() => {
        const group = row().group

        if (group.type !== "events" && group.type !== "subagent") return []
        const contents = indexGroupContents(group.refs)

        // A call starts the work; a notice under its message's own ID reports it back.
        return group.refs.flatMap((ref) => {
          const message = input.projection.messageByID().get(ref.messageID)
          const content = contents.get(ref.messageID)?.get(ref.partID)

          const event =
            ref.messageID === ref.partID
              ? message && noticeEvent(message)
              : content?.type === "tool"
                ? toolEvent(content)
                : undefined

          return event ? [event] : []
        })
      })

      if (row().group.type === "subagent") {
        return (
          <Show when={events()[0]}>
            {(event) => (
              <div data-component="timeline-subagent">
                <TimelineEventItem event={event()} />
              </div>
            )}
          </Show>
        )
      }

      return (
        <TimelineEventRow
          events={events()}
          open={input.disclosure.value(`events:${row().group.key}`) === true}
          onOpenChange={(open) => {
            input.disclosure.set(`events:${row().group.key}`, open)
            onSizeChange?.()
          }}
          onRevealShell={input.revealPart}
        />
      )
    }

    if (row().group.type === "read") {
      const tools = createMemo(() => {
        const group = row().group

        if (group.type !== "read") return []
        const contents = indexGroupContents(group.refs)

        return group.refs.flatMap((ref) => {
          const content = contents.get(ref.messageID)?.get(ref.partID)

          return content?.type === "tool" ? [content] : []
        })
      })

      return (
        <SessionReadToolGroup
          tools={tools()}
          names={2}
          open={input.disclosure.value(row().group.key)}
          onOpenChange={(open) => input.disclosure.set(row().group.key, open)}
          onSizeChange={onSizeChange}
        />
      )
    }

    if (row().group.type === "file") {
      const tools = createMemo(() => {
        const group = row().group

        if (group.type !== "file") return []
        const contents = indexGroupContents(group.refs)

        return group.refs.flatMap((ref) => {
          const content = contents.get(ref.messageID)?.get(ref.partID)

          return content?.type === "tool" ? [content] : []
        })
      })

      // Direct changes and a script's changes in the order they happened.
      const runs = createMemo(() => {
        const group = row().group

        if (group.type !== "file") return []
        const contents = indexGroupContents(group.refs)

        return fileRuns(
          group.refs.flatMap<Extract<SessionMessageAssistant["content"][number], { type: "tool" }> | FileFact>(
            (ref) => {
              const content = contents.get(ref.messageID)?.get(ref.partID)

              if (content?.type === "tool") return [content]
              const message = input.projection.messageByID().get(ref.messageID)

              const file =
                message?.type === "assistant" ? scriptFileFact(message.content, ref.messageID, ref.partID) : undefined

              return file ? [file] : []
            },
          ),
        )
      })

      return (
        <Show
          when={runs().some((run) => run.type === "script")}
          fallback={
            <FileGroup
              tools={tools()}
              fileOpen={(path) =>
                input.disclosure.value(`${row().group.key}:file:${path}`) ?? diffOpens(input.timelineDetail())
              }
              onFileOpenChange={(path, open) => input.disclosure.set(`${row().group.key}:file:${path}`, open)}
              onSizeChange={onSizeChange}
            />
          }
        >
          <FileChangeRuns
            runs={runs()}
            render={PatchTool}
            tools={(run) => (
              <FileGroup
                tools={run()}
                fileOpen={(path) =>
                  input.disclosure.value(`${runDisclosureKey(row().group.key, run(), tools()[0])}:file:${path}`) ??
                  diffOpens(input.timelineDetail())
                }
                onFileOpenChange={(path, open) =>
                  input.disclosure.set(`${runDisclosureKey(row().group.key, run(), tools()[0])}:file:${path}`, open)
                }
                onSizeChange={onSizeChange}
              />
            )}
            fileOpen={(path) =>
              input.disclosure.value(`${row().group.key}:file:${path}`) ?? diffOpens(input.timelineDetail())
            }
            onFileOpenChange={(path, open) => input.disclosure.set(`${row().group.key}:file:${path}`, open)}
            onSizeChange={onSizeChange}
          />
        </Show>
      )
    }

    const ref = createMemo(() => {
      const group = row().group

      return group.type === "part" ? group.ref : undefined
    })

    const message = createMemo(() => {
      const current = ref()
      const message = current ? input.projection.messageByID().get(current.messageID) : undefined

      return message?.type === "assistant" ? message : undefined
    })

    const content = createMemo(() => {
      const current = ref()

      return current ? resolveContent(message(), current.partID) : undefined
    })

    const defaultOpen = createMemo(() => {
      const item = content()

      return item ? placeContent(item, input.timelineDetail(), "next").opens : undefined
    })

    // Only the finished turn's footer part derives them, and only while the host shows sources.
    const turnSourcesValue = createMemo(() => {
      const current = ref()

      if (!sourcesHost?.enabled || !current || copyContentID(row().userMessageID) !== current.partID) return undefined

      const value = turnSources(
        input.projection.assistantMessagesByParent().get(row().userMessageID) ?? emptyAssistantMessages,
      )

      return value.steps.length > 0 ? value : undefined
    })

    // Only the finished turn's footer part derives them, and only while the experiment shows a turn's gallery.
    const turnMediaValue = createMemo(
      () => {
        const current = ref()

        if (!mediaExperiment.enabled || !mediaExperiment.turn) return undefined

        if (!current || copyContentID(row().userMessageID) !== current.partID) return undefined

        const item = content()

        return turnGalleryMedia(
          row().userMessageID,
          input.projection.assistantMessagesByParent().get(row().userMessageID) ?? emptyAssistantMessages,
          item?.type === "text" ? item.text : "",
          toolShows,
        )
      },
      undefined,
      { equals: sameTurnMedia },
    )

    const turnTokensPerSecond = createMemo(() => {
      const current = ref()

      if (!current || copyContentID(row().userMessageID) !== current.partID) return undefined

      const messages = input.projection.assistantMessagesByParent().get(row().userMessageID) ?? emptyAssistantMessages

      const last = messages.at(-1)

      if (!last) return undefined

      return SessionTurn.tokensPerSecond(turns().messages, last, {
        index: turns().indexes.get(last.id),
        legacy: turns().legacy,
      })
    })

    const disclosureKey = () => (content()?.type === "reasoning" ? ref()!.partID : row().group.key)

    return (
      <Show when={message()}>
        {(message) => (
          <Show when={content()}>
            {(content) => (
              <AssistantContent
                message={message()}
                content={content()}
                contentID={ref()!.partID}
                showAssistantCopyPartID={copyContentID(row().userMessageID)}
                keepCopyVisible={latestCopyTurn() === row().userMessageID}
                turnDurationMs={duration(row().userMessageID)}
                turnTokensPerSecond={turnTokensPerSecond()}
                sources={turnSourcesValue()}
                onOpenSources={() => sourcesHost?.open(row().userMessageID)}
                media={turnMediaValue()}
                defaultOpen={defaultOpen()}
                toolOpen={input.disclosure.value(disclosureKey()) ?? defaultOpen()}
                onToolOpenChange={(open) => input.disclosure.set(disclosureKey(), open)}
                onContentRendered={onSizeChange}
                flattenCodeMode={flattenCodeMode()}
              />
            )}
          </Show>
        )}
      </Show>
    )
  }

  const notice = (message: SessionMessageInfo) => {
    if (message.type === "agent-switched" || message.type === "model-switched") return undefined

    if (message.type === "skill") return { label: i18n.t("ui.tool.skill"), data: message.name }

    if (message.type === "system") {
      const sources = Array.isArray(message.metadata?.instructionSources)
        ? message.metadata.instructionSources.filter(Predicate.isString)
        : undefined

      if (message.metadata?.notice === "instructions" && sources?.length)
        return { label: i18n.t("ui.sessionTimeline.notice.instructionsUpdated"), items: sources }
      const prefix = "Instructions updated: "

      if (message.description?.startsWith(prefix)) {
        const keys = message.description
          .slice(prefix.length)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)

        return {
          label: i18n.t("ui.sessionTimeline.notice.instructionsUpdated"),
          items: keys,
        }
      }

      return { label: message.description ?? message.text }
    }

    if (message.type !== "synthetic") return undefined

    if (message.metadata?.notice === "restart") return { label: i18n.t("ui.sessionTimeline.notice.restart") }

    if (message.description === "Continuing after restart")
      return { label: i18n.t("ui.sessionTimeline.notice.restart") }
    const source = message.metadata?.source

    if (source === "subagent" || source === "shell") {
      const agent = message.metadata?.agent

      const actor =
        source === "shell"
          ? i18n.t("ui.tool.shell")
          : ((Predicate.isString(agent) ? taskAgentName(agent, data.store.agent) : undefined) ??
            i18n.t("ui.tool.agent.default"))

      const state = message.metadata?.state
      const outcome: Outcome = state === "error" || state === "cancelled" ? state : "completed"

      return {
        label: i18n.t(outcomeNoticeKey(outcome), { actor }),
        data: message.description,
        outcome,
        icon: outcomeNoticeIcon(outcome),
      }
    }

    if (source === "codemode") {
      const state = message.metadata?.state
      const outcome: Outcome = state === "error" || state === "cancelled" ? state : "completed"
      const jobID = message.metadata?.jobID

      return {
        label: i18n.t(outcomeNoticeKey(outcome), { actor: "Script" }),
        data: Predicate.isString(jobID) ? jobID : undefined,
        outcome,
        icon: outcomeNoticeIcon(outcome),
      }
    }

    return { label: message.description ?? message.text }
  }

  const gaps = createMemo(() => timelineGaps(input.projection.rows(), input.projection.messageByID()))

  // Each row's only space is the gap below it, which sets the row below apart. A message joining the user's message
  // above sits its run's 4 px below it instead, which its turn gap springs to.
  // Scripts' rows, by key, whose own changes are drawn as cards in the row right after them (only with flat Execute).
  const beforeChanges = createMemo(
    () => {
      if (!flatExecuteBlock()) return new Set<string>()
      const rows = input.projection.rows()

      return new Set(
        rows.flatMap((row, index) => (changesAfter(row, rows[index + 1]).length > 0 ? [TimelineRow.key(row)] : [])),
      )
    },
    new Set<string>(),
    { equals: (a, b) => a.size === b.size && [...a].every((key) => b.has(key)) },
  )

  // Blocks stand a step further apart than a script stands from its own changes, which keep the small gap.
  const gap = (row: TimelineRow.TimelineRow) => {
    if (Predicate.isTagged(row, "TurnGap") && runs().get(row.userMessageID)?.above) return undefined
    const value = gaps().get(TimelineRow.key(row))

    if (value !== "s" || !Predicate.isTagged(row, "AssistantPart")) return value

    if (row.group.type === "part" && beforeChanges().has(TimelineRow.key(row))) return value

    return "m"
  }

  const Frame = (props: { row: FramedTimelineRow; grow?: boolean; children: JSX.Element }) => (
    <div
      ref={(el) => {
        if (props.grow) growIn(el, () => grown(props.row.userMessageID))
        onCleanup(trackNestedRails(el))
      }}
      id={Predicate.isTagged(props.row, "UserMessage") ? input.anchor?.(props.row.userMessageID) : undefined}
      data-message-id={props.row.userMessageID}
      data-timeline="next"
      data-timeline-row={props.row._tag}
      data-timeline-gap={gap(props.row)}
      classList={{
        "min-w-0 w-full max-w-full": true,
        "md:max-w-session md:mx-auto": input.centered?.(),
      }}
    >
      <div data-component="session-turn" class="min-w-0 w-full relative" style={{ height: "auto" }}>
        {props.children}
      </div>
    </div>
  )

  return {
    input,
    i18n,
    data,
    flattenCodeMode,
    flatExecuteBlock,
    runs,
    arriving,
    runSnaps,
    latestSent,
    setMenuMessage,
    runHovered,
    hoverZone,
    run,
    phase,
    duration,
    padding,
    toolShows,
    renderAssistant,
    notice,
    gap,
    Frame,
  }
}

export function capitalizeAgent(agent: string) {
  return agent.slice(0, 1).toUpperCase() + agent.slice(1)
}

export function outcomeNoticeIcon(outcome: Outcome) {
  if (outcome === "error") return "warning"

  if (outcome === "cancelled") return "circle-ban-sign"
}

export function outcomeNoticeColor(outcome: Outcome | undefined) {
  if (!outcome) return ""

  if (outcome === "error") return "text-v2-state-fg-danger"

  if (outcome === "cancelled")
    return "text-[var(--v2-yellow-900)] [[data-color-scheme=dark]_&]:text-v2-state-fg-warning"

  return "text-v2-text-text-code-accent"
}

export function outcomeNoticeKey(state: string | undefined) {
  if (state === "error") return "ui.sessionTimeline.notice.failed"

  if (state === "cancelled") return "ui.sessionTimeline.notice.cancelled"

  return "ui.sessionTimeline.notice.finished"
}

/**
 * Grows a row from nothing to its natural height while its bubble fades in; rows below follow its edge. A pending
 * steer's meta line stays in view: a steer that starts a pending run shows its line once the row has settled, and one
 * that joins a pending run carries the run's line down along the growing edge while the bubble fades into the space.
 */
export function growIn(el: HTMLElement, onDone: () => void) {
  if (prefersReducedMotion()) return onDone()
  const height = Spring.fromDuration(0, { duration: 0.2, bounce: 0 })
  const opacity = Spring.fromDuration(0, { duration: 0.3, bounce: 0 }).set(1)
  const content = el.firstElementChild instanceof HTMLElement ? el.firstElementChild : undefined
  // The row's children mount after its ref runs, so the whole row starts hidden and hands its fade to the bubble on the
  // first frame.
  let faded = content ? [content] : []
  let meta: HTMLElement | undefined
  let carried = false
  let natural = 0
  let line = 0
  el.style.height = "0px"
  el.toggleAttribute("data-timeline-grow", true)
  faded.forEach((element) => (element.style.opacity = "0"))

  const remove = frameLoop.addMeasured(
    () => {
      if (content && !meta) {
        meta = content.querySelector<HTMLElement>('[data-slot="user-message-copy-wrapper"]') ?? undefined

        const bubbles = [
          ...content.querySelectorAll<HTMLElement>(
            '[data-slot="user-message-attachments"], [data-slot="user-message-body"]',
          ),
        ]

        if (meta && bubbles.length > 0) {
          carried = !!content.querySelector('[data-component="user-message"][data-pending][data-run-above]')

          if (!carried) meta.style.visibility = "hidden"
          content.style.opacity = ""
          faded = bubbles
        }
      }

      natural = content ? content.offsetHeight : 0
      line = meta ? meta.offsetHeight + parseFloat(getComputedStyle(meta).marginTop) : 0
    },
    (dt) => {
      if (!el.isConnected) return true

      height.set(natural)
      const value = height.step(dt)
      const progress = natural > 0 ? value / natural : 1
      const shown = Math.min(1, Math.max(0, opacity.step(dt)))

      // A carried line passes over the bubble's place, so the bubble shows only as the line clears it.
      faded.forEach((element) => (element.style.opacity = `${carried ? shown * progress : shown}`))

      // The line starts exactly where the run's line just was, just above this row, and settles below the bubble.
      if (meta && carried) meta.style.transform = `translateY(${-(natural - line + 8) * (1 - progress)}px)`

      if (!height.resting || !opacity.resting) {
        el.style.height = height.resting ? "" : `${value}px`

        return true
      }

      el.style.height = ""
      faded.forEach((element) => (element.style.opacity = ""))

      if (meta) {
        meta.style.visibility = ""
        meta.style.transform = ""
      }

      el.toggleAttribute("data-timeline-grow", false)
      onDone()

      return false
    },
  )

  // A row that unmounts mid-grow, as the virtualizer recycles it, ends its grow too; a second report is a no-op.
  onCleanup(() => {
    remove()
    onDone()
  })
}
