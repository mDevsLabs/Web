import type { SessionMessageUser, SessionStatus } from "@mdevs/mai-client/promise"
import { Predicate } from "effect"
import { For, Match, Show, Switch, createEffect, createMemo, untrack, type Accessor } from "solid-js"
import { DiffChanges } from "@mdevs/mai-ui/diff-changes"
import { Icon } from "@mdevs/mai-ui/icon"
import { springStyle } from "@mdevs/mai-ui/motion/solid"
import { Dynamic } from "solid-js/web"
import type { SessionUserActions } from "../actions"
import { createTurnShownMediaCache, TurnShownMediaProvider } from "../media/turn-shown"
import { SessionUserMessage } from "../message/current-message"
import { ScriptOutputProvider, type ScriptOutputPlacement } from "../tools/tool-renderer"
import { SessionRetry } from "../components/session-retry"
import { SessionError } from "../components/session-error"
import type { TimelineDetail } from "../timeline/detail"
import { scriptOutputLayout } from "../timeline/script-output"
import { TimelineRow } from "../timeline/timeline-row"
import { userRunSpring } from "../timeline/user-runs"
import { sameRef } from "../timeline/turn-phase-machine"
import { Badge } from "@mdevs/mai-ui/badge"
import { CompactionMessage, CompactionQueued } from "./compaction"
import { unwrapErrorMessage } from "./errors"
import { resolveContent, workedDuration } from "./projection"
import { goal as goalMessage, thoughtOpens } from "./rules"
import { Separator } from "./separator"
import { type TimelineGap } from "./spacing"
import { PatchTool } from "./tools/patch"
import { ShellMessage } from "./tools/shell"
import { ThoughtRow } from "./tools/thought"

import {
  emptyAssistantMessages,
  turnDiffFileLimit,
  type Projection,
  type SessionUserPresentation,
  createNextTimelineRowRuntime,
  capitalizeAgent,
  outcomeNoticeColor,
} from "./row-runtime"
export type { SessionUserPresentation }

export function createNextTimelineRowRenderer(input: {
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
  /** Scrolls to and expands the tool call named by its ID or by the shell ID a backgrounded shell call reports. */
  revealPart?: (target: string) => boolean
  /** Flatten Code Mode scripts into native rows even when `full_codemode` is on. */
  flattenCodeMode?: Accessor<boolean>
}) {
  const {
    i18n,
    data,
    flattenCodeMode,
    flatExecuteBlock,
    arriving,
    runSnaps,
    latestSent,
    setMenuMessage,
    runHovered,
    hoverZone,
    run,
    phase,
    padding,
    toolShows,
    renderAssistant,
    notice,
    gap,
    Frame,
  } = createNextTimelineRowRuntime(input, { Notice: (p) => <Notice {...p} /> })

  function Notice(props: { messageID: string; alongside?: string; from?: string; grouped?: boolean }) {
    const inset = () => (props.grouped ? "" : padding())
    const message = createMemo(() => input.projection.messageByID().get(props.messageID))

    const compaction = createMemo(() => {
      const value = message()

      return value?.type === "compaction" ? value : undefined
    })

    const compactionError = createMemo(() => {
      const value = compaction()

      if (value?.status !== "failed") return ""

      return unwrapErrorMessage(value.error.message)
    })

    const moved = createMemo(() => {
      const value = message()

      return value?.type === "location-switched" ? value : undefined
    })

    // Switching the agent or the model changes who answers next, so both draw as the same separator. Switching both
    // before one prompt draws one, naming the agent and then the model the next turn runs with. After several model
    // switches, the change is the one since the first of them.
    const switched = createMemo(() => {
      const messages = [message(), props.alongside ? input.projection.messageByID().get(props.alongside) : undefined]
      const agent = messages.find((value) => value?.type === "agent-switched")
      const model = messages.find((value) => value?.type === "model-switched")

      const lead =
        agent?.type === "agent-switched"
          ? i18n.t("ui.timeline.notice.agentSwitched", { agent: capitalizeAgent(agent.agent) })
          : undefined

      if (model?.type !== "model-switched")
        return lead ? { label: lead, lead: undefined, providerID: undefined, variant: undefined } : undefined
      const match = data.store.provider?.all?.get(model.model.providerID)
      const info = match?.models?.[model.model.id]

      if (lead)
        return {
          lead,
          label: info?.name ?? model.model.id,
          providerID: model.model.providerID,
          variant: model.model.variant,
        }
      const start = props.from ? input.projection.messageByID().get(props.from) : model
      const previous = start?.type === "model-switched" ? start.previous : undefined
      const variantOnly = previous?.providerID === model.model.providerID && previous.id === model.model.id
      const variant = model.model.variant ?? "default"

      // A model's faster and slower speeds are models of their own ("gpt-5.5-fast"), so moving between them is a
      // change of speed.
      const before = previous?.providerID === model.model.providerID && match?.models?.[previous.id]

      if (
        info &&
        before &&
        !variantOnly &&
        (before.speed?.base ?? previous?.id) === (info.speed?.base ?? model.model.id)
      )
        return {
          lead: undefined,
          providerID: model.model.providerID,
          variant: undefined,
          label: info.speed
            ? i18n.t("ui.sessionTimeline.notice.speedSwitched", { speed: info.speed.id })
            : i18n.t("ui.sessionTimeline.notice.speedStandard"),
        }

      return {
        lead: undefined,
        providerID: model.model.providerID,
        variant: variantOnly ? undefined : model.model.variant,
        label: variantOnly
          ? variant === "default"
            ? i18n.t("ui.sessionTimeline.notice.variantDefault")
            : i18n.t("ui.sessionTimeline.notice.variantSwitched", { variant })
          : i18n.t("ui.sessionTimeline.notice.modelSwitched", {
              model: info?.name ?? model.model.id,
            }),
      }
    })

    // The goal the user set shows as their own message. Core describes it as "Goal: <objective>".
    const goal = createMemo(() => {
      const value = message()

      if (!goalMessage(value)) return

      return value.description?.replace(/^Goal: /, "") || undefined
    })

    const content = createMemo(() => {
      const value = message()

      return value && !goal() ? notice(value) : undefined
    })

    const childID = createMemo(() => {
      const value = message()

      if (value?.type !== "synthetic" || value.metadata?.source !== "subagent") return
      const id = value.metadata.childID

      if (Predicate.isString(id) && id) return id
    })

    const href = createMemo(() => {
      const id = childID()

      if (id) return data.sessionHref?.(id)
    })

    // A finished background shell jumps to its call, as its activity pill does.
    const shellID = createMemo(() => {
      const value = message()

      if (!input.revealPart || value?.type !== "synthetic" || value.metadata?.source !== "shell") return
      const id = value.metadata.shellID

      if (Predicate.isString(id) && id) return id
    })

    const clickable = createMemo(() => !!shellID() || !!(childID() && (data.navigateToSession || href())))

    const open = () => {
      const shell = shellID()

      if (shell) return void input.revealPart?.(shell)
      const id = childID()

      if (id) data.navigateToSession?.(id)
    }

    const navigate = (event: MouseEvent) => {
      if (!shellID() && (!childID() || !data.navigateToSession)) return

      if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      event.preventDefault()
      open()
    }

    const navigateKey = (event: KeyboardEvent) => {
      if (!clickable() || href()) return

      if (event.key !== "Enter" && event.key !== " ") return
      event.preventDefault()
      open()
    }

    return (
      <>
        <Show when={goal()}>
          {(objective) => (
            <div data-slot="session-turn-message-container" class={`w-full ${inset()}`}>
              <div data-component="user-message" data-goal="">
                <div data-slot="user-message-body">
                  <div data-slot="user-message-text" dir="auto">
                    <Badge data-slot="user-message-goal-badge" dir="ltr">
                      /goal
                    </Badge>
                    <bdi>{objective()}</bdi>
                  </div>
                </div>
              </div>
            </div>
          )}
        </Show>
        <Show when={!goal() && compaction()}>
          {(message) => (
            <div data-slot="session-turn-message-container" class={`w-full ${inset()}`}>
              <div data-slot="session-turn-compaction">
                <CompactionMessage message={message()} error={compactionError()} />
              </div>
            </div>
          )}
        </Show>
        <Show
          when={moved()}
          fallback={
            <Show
              when={switched()}
              fallback={
                <Show when={content()}>
                  {(content) => (
                    <Show
                      when={content().items?.length}
                      fallback={
                        <Dynamic
                          component={href() ? "a" : "div"}
                          data-slot="session-timeline-notice"
                          data-outcome={content().outcome}
                          class={`block w-full truncate text-13-regular leading-text-compact text-v2-text-text-faint ${inset()}`}
                          classList={{ "cursor-pointer hover:text-v2-text-text-base": clickable() }}
                          href={href()}
                          role={clickable() && !href() ? (shellID() ? "button" : "link") : undefined}
                          tabIndex={clickable() && !href() ? 0 : undefined}
                          onClick={navigate}
                          onKeyDown={navigateKey}
                        >
                          <Show when={content().icon}>
                            {(icon) => (
                              <Icon
                                name={icon()}
                                size="normal"
                                class={`inline-block align-top me-1.5 ${outcomeNoticeColor(content().outcome)}`}
                              />
                            )}
                          </Show>
                          <bdi dir="auto" class={`font-[530] ${outcomeNoticeColor(content().outcome)}`}>
                            {content().label}
                          </bdi>
                          <Show when={content().data}>
                            {(data) => (
                              <span>
                                {" · "}
                                <bdi dir="auto">{data()}</bdi>
                              </span>
                            )}
                          </Show>
                        </Dynamic>
                      }
                    >
                      <div data-slot="session-timeline-notice" class={`w-full ${inset()}`}>
                        <div class="flex min-h-4 min-w-0 items-center gap-2 overflow-hidden">
                          <bdi
                            dir="auto"
                            class="shrink-0 text-[13px] font-[530] leading-text-compact tracking-[-0.04px] text-v2-text-text-faint"
                          >
                            {content().label}
                          </bdi>
                          <For each={content().items}>
                            {(item) => (
                              <bdi
                                dir="auto"
                                class="min-w-0 truncate text-[13px] font-[440] leading-text-compact tracking-[-0.04px] text-v2-text-text-faint"
                              >
                                {item}
                              </bdi>
                            )}
                          </For>
                        </div>
                      </div>
                    </Show>
                  )}
                </Show>
              }
            >
              {(switched) => (
                <div data-slot="session-timeline-notice" data-type={message()?.type} class={`w-full ${inset()}`}>
                  <Separator
                    lead={switched().lead}
                    label={switched().label}
                    providerID={switched().providerID}
                    variant={switched().variant}
                  />
                </div>
              )}
            </Show>
          }
        >
          {(message) => (
            <div data-slot="session-timeline-notice" data-type="location-switched" class={`w-full ${inset()}`}>
              <Separator
                label={i18n.t("ui.sessionTimeline.notice.movedTo")}
                value={message().location.directory}
                tooltip={i18n.t("ui.sessionTimeline.notice.movedTooltip")}
              />
            </div>
          )}
        </Show>
      </>
    )
  }

  function Shell(props: { messageID: string }) {
    const message = createMemo(() => {
      const value = input.projection.messageByID().get(props.messageID)

      return value?.type === "shell" ? value : undefined
    })

    return (
      <Show when={message()}>
        {(message) => (
          <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
            <ShellMessage message={message()} />
          </div>
        )}
      </Show>
    )
  }

  function TurnDiff(props: { row: TimelineRow.TurnDiff; onSizeChange?: () => void }) {
    // Until the diff loads, and if it fails, list the paths the turn's steps recorded, without change counts.
    const turn = () => ({ sessionID: input.sessionID(), from: props.row.from })
    const state = createMemo(() => data.turnDiff?.state(turn()))

    const diffs = () => {
      const current = state()

      return current?.status === "ready" ? current.diffs : undefined
    }

    const failed = () => state()?.status === "failed"
    const paths = () => diffs()?.map((diff) => diff.file) ?? props.row.files
    const showAllKey = () => `turn-diff:${props.row.messageID}`
    const showAll = () => input.disclosure.value(showAllKey()) === true
    const limit = <T,>(items: readonly T[]) => (showAll() ? items : items.slice(0, turnDiffFileLimit))
    const overflow = () => paths().length > turnDiffFileLimit
    const fileKey = (path: string) => `turn-diff:${props.row.messageID}:file:${path}`

    // Loads once per turn. A failure settles until the row remounts or the reader retries.
    createEffect(() => data.turnDiff?.load(turn()))

    return (
      <Show when={data.turnDiff && paths().length > 0}>
        <div data-slot="session-turn-diffs" class="flex flex-col gap-2">
          <div class="flex h-6 min-w-0 items-center gap-2">
            <span class="shrink-0 text-14-medium text-v2-text-text-base tabular-nums">
              {i18n.plural("ui.sessionTurn.diffs.changed", paths().length)}
            </span>
            <DiffChanges changes={[...(diffs() ?? [])]} />
            <Show when={failed()}>
              <span
                data-slot="session-turn-diffs-error"
                class="min-w-0 truncate text-13-regular leading-text-compact text-v2-text-text-faint"
              >
                {i18n.t("ui.sessionTurn.diffs.failed")}
              </span>
            </Show>
            <Show when={failed() || overflow()}>
              <div class="ms-auto flex shrink-0 items-center gap-3">
                <Show when={failed()}>
                  <button
                    type="button"
                    data-slot="session-turn-diffs-retry"
                    class="text-14-regular text-v2-text-text-accent"
                    onClick={() => data.turnDiff?.load(turn())}
                  >
                    {i18n.t("ui.sessionTurn.diffs.retry")}
                  </button>
                </Show>
                <Show when={overflow()}>
                  <button
                    type="button"
                    class="text-14-regular text-v2-text-text-accent"
                    onClick={() => input.disclosure.set(showAllKey(), !showAll())}
                  >
                    {showAll() ? i18n.t("ui.sessionTurn.diffs.showLess") : i18n.t("ui.sessionTurn.diffs.showAll")}
                  </button>
                </Show>
              </div>
            </Show>
          </div>
          <PatchTool
            tool="patch"
            input={{}}
            metadata={{ files: limit(diffs() ?? []) }}
            pendingFiles={diffs() ? undefined : limit(props.row.files)}
            status="completed"
            fileOpen={(path: string) => input.disclosure.value(fileKey(path))}
            onFileOpenChange={(path: string, open: boolean) => input.disclosure.set(fileKey(path), open)}
            deferContent
            virtualizeDiff={false}
            onContentRendered={props.onSizeChange}
          />
        </div>
      </Show>
    )
  }

  // Holds the gap above its turn's first row, so the gap arrives and leaves with the turn and no row beside it
  // changes. A run's messages sit as close as the iOS app's (4 px) instead; that gap springs as a message joins or
  // leaves.
  function TurnGap(props: { messageID: string; gap?: TimelineGap }) {
    let element: HTMLDivElement | undefined
    const joined = run(props.messageID)
    springStyle(
      () => element,
      () => ({ height: joined()?.above ? 4 : 0 }),
      (el, value) => {
        el.style.height = `${value.height}px`
      },
      // Closing up as a message joins is instant; the joining message grows in instead.
      { ...userRunSpring, snap: () => !!joined()?.above && runSnaps() },
    )

    return (
      <div
        ref={element}
        data-timeline="next"
        data-timeline-row="TurnGap"
        data-timeline-gap={props.gap}
        aria-hidden="true"
        style={{ height: untrack(joined)?.above ? "4px" : "0px" }}
      />
    )
  }

  const render = (row: Accessor<TimelineRow.TimelineRow>, onSizeChange?: () => void) => {
    if (Predicate.isTagged(row(), "TurnGap")) return <TurnGap messageID={row().userMessageID} gap={gap(row())} />

    // The host owns live status and renders this slot itself.
    if (Predicate.isTagged(row(), "Activity")) return null

    if (Predicate.isTagged(row(), "UserMessage")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "UserMessage")) throw new Error("Expected a user-message timeline row")

        return value
      }

      const message = createMemo(() => {
        const value = input.projection.messageByID().get(current().userMessageID)

        return value?.type === "user" ? value : undefined
      })

      const context = createMemo(() => input.projection.userContextByID().get(current().userMessageID))
      const joined = run(current().userMessageID)
      const grow = arriving(current().userMessageID)

      return (
        <Frame row={current()} grow={grow}>
          <Show when={message()}>
            {(message) => {
              const presentation = () => input.presentation(message())

              return (
                <div
                  data-slot="session-turn-message-container"
                  class={`w-full ${padding()}`}
                  {...hoverZone(message().id)}
                >
                  <div data-slot="session-turn-message-content" aria-live="off">
                    <SessionUserMessage
                      sessionID={input.sessionID()}
                      message={message()}
                      displayText={presentation()?.displayText}
                      comments={presentation()?.comments}
                      references={presentation()?.references}
                      voice={presentation()?.voice}
                      historicalAgent={context()?.agent ?? ""}
                      historicalModel={context()?.model ?? { id: "", providerID: "" }}
                      actions={input.actions}
                      run={joined()}
                      latest={latestSent() === message().id}
                      runSnaps={runSnaps}
                      runHovered={runHovered(message().id)}
                      onMenuOpenChange={(open) =>
                        setMenuMessage((current) =>
                          open ? message().id : current === message().id ? undefined : current,
                        )
                      }
                      fold={input.foldUserMessages?.()}
                      expanded={input.disclosure.value(`user-expanded:${message().id}`)}
                      onExpandedChange={(open) => input.disclosure.set(`user-expanded:${message().id}`, open)}
                    />
                  </div>
                </div>
              )
            }}
          </Show>
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "Shell")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "Shell")) throw new Error("Expected a shell timeline row")

        return value
      }

      return (
        <Frame row={current()}>
          <Shell messageID={current().messageID} />
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "Notice")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "Notice")) throw new Error("Expected a notice timeline row")

        return value
      }

      return (
        <Frame row={current()}>
          <Notice messageID={current().messageID} alongside={current().alongside} from={current().from} />
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "TurnDivider")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "TurnDivider")) throw new Error("Expected a turn-divider timeline row")

        return value
      }

      return (
        <Frame row={current()}>
          <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
            <div data-slot="session-turn-compaction">
              <Separator label={i18n.t("ui.message.interrupted")} />
            </div>
          </div>
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "CompactionQueued")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "CompactionQueued")) throw new Error("Expected a queued-compaction timeline row")

        return value
      }

      return (
        <Frame row={current()}>
          <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
            <div data-slot="session-turn-compaction">
              <CompactionQueued />
            </div>
          </div>
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "AssistantPart")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "AssistantPart")) throw new Error("Expected an assistant-part timeline row")

        return value
      }

      // Construct once per row key, not inside JSX that reruns when group refs change.
      const content = renderAssistant(current, onSizeChange)

      return (
        <Frame row={current()}>
          <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
            <div data-slot="session-turn-assistant-content">{content}</div>
          </div>
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "Thinking")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "Thinking")) throw new Error("Expected a thinking timeline row")

        return value
      }

      const parts = createMemo(() => {
        const streaming = phase(current().userMessageID).streamingReasoningRef

        return [...(current().before ?? []), current().ref].flatMap((ref) => {
          const content = resolveContent(input.projection.messageByID().get(ref.messageID), ref.partID)

          return content?.type === "reasoning"
            ? [{ ...content, id: ref.partID, streaming: sameRef(streaming, ref) }]
            : []
        })
      })

      const disclosureKey = () => (current().before?.[0] ?? current().ref).partID

      // The live thought stands in for the status line, with the thoughts it follows. It reads as Thinking until
      // something else shows, and the row it settles into starts closed.

      return (
        <Frame row={current()}>
          <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
            <div data-slot="session-turn-thinking-row" data-live-slot="">
              <Show when={parts().length > 0}>
                <ThoughtRow
                  parts={parts()}
                  streaming
                  defaultOpen={thoughtOpens(input.timelineDetail(), true)}
                  open={input.disclosure.value(disclosureKey()) ?? thoughtOpens(input.timelineDetail(), true)}
                  onOpenChange={(open) => input.disclosure.set(disclosureKey(), open)}
                  onContentRendered={onSizeChange}
                />
              </Show>
            </div>
          </div>
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "Worked")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "Worked")) throw new Error("Expected a worked timeline row")

        return value
      }

      const label = createMemo(() => {
        const id = current().userMessageID
        const user = input.projection.messageByID().get(id)

        const ms = workedDuration(
          user?.type === "user" ? user : undefined,
          input.projection.assistantMessagesByParent().get(id) ?? emptyAssistantMessages,
        )

        if (ms === undefined) return i18n.t("ui.timeline.activity.workedUnknown")
        const total = Math.round(ms / 1000)
        const numfmt = new Intl.NumberFormat(i18n.locale())

        return i18n.t("ui.timeline.activity.worked", {
          duration:
            total < 60
              ? i18n.t("ui.message.duration.seconds", { count: numfmt.format(total) })
              : i18n.t("ui.message.duration.minutesSeconds", {
                  minutes: numfmt.format(Math.floor(total / 60)),
                  seconds: numfmt.format(total % 60),
                }),
        })
      })

      return (
        <Frame row={current()}>
          <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
            <div class="text-13-regular leading-text-compact text-v2-text-text-muted">{label()}</div>
          </div>
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "TurnDiff")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "TurnDiff")) throw new Error("Expected a turn-diff timeline row")

        return value
      }

      return (
        <Frame row={current()}>
          <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
            <TurnDiff row={current()} onSizeChange={onSizeChange} />
          </div>
        </Frame>
      )
    }

    if (Predicate.isTagged(row(), "Retry")) {
      const current = () => {
        const value = row()

        if (!Predicate.isTagged(value, "Retry")) throw new Error("Expected a retry timeline row")

        return value
      }

      return (
        <Frame row={current()}>
          <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
            <SessionRetry
              status={{ type: "retry", attempt: current().attempt, message: current().message, next: current().next }}
              show={input.projection.activeMessageID() === current().userMessageID}
            />
          </div>
        </Frame>
      )
    }

    const current = () => {
      const value = row()

      if (!Predicate.isTagged(value, "Error")) throw new Error("Expected an error timeline row")

      return value
    }

    const usageLimit = createMemo(() => {
      const kind = current().kind

      if (kind !== "free-limit" && kind !== "go-limit") return

      const keys =
        kind === "go-limit"
          ? ({ title: "ui.sessionTurn.goLimit.title", lineReset: "ui.sessionTurn.goLimit.lineReset" } as const)
          : ({ title: "ui.sessionTurn.freeLimit.title", lineReset: "ui.sessionTurn.freeLimit.lineReset" } as const)

      const at = current().resetAt

      if (at === undefined || !Number.isFinite(at) || Number.isNaN(new Date(at).getTime())) return i18n.t(keys.title)

      const now = Date.now()
      const sameDay = new Date(at).toDateString() === new Date(now).toDateString() && at - now < 86_400_000

      const time = new Intl.DateTimeFormat(
        i18n.locale(),
        sameDay ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" },
      ).format(at)

      return i18n.t(keys.lineReset, { time })
    })

    // A budget pauses paid models, or only the ones it covers, until it resets at the start of a month.
    const budgetLimit = createMemo(() => {
      const kind = current().kind

      if (kind !== "budget-limit" && kind !== "model-budget-limit") return
      const at = current().resetAt

      const time =
        at === undefined
          ? undefined
          : new Intl.DateTimeFormat(i18n.locale(), {
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
              timeZoneName: "shortOffset",
            }).format(at)

      if (kind === "budget-limit")
        return {
          text: time
            ? i18n.t("ui.sessionTurn.budgetLimit.all", { time })
            : i18n.t("ui.sessionTurn.budgetLimit.allUntilReset"),
          action: i18n.t("ui.sessionTurn.budgetLimit.useFreeModel"),
        }

      return {
        text: time
          ? i18n.t("ui.sessionTurn.budgetLimit.models", { time })
          : i18n.t("ui.sessionTurn.budgetLimit.modelsUntilReset"),
        action: i18n.t("ui.sessionTurn.budgetLimit.switchModel"),
      }
    })

    return (
      <Frame row={current()}>
        <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
          <Switch fallback={<SessionError message={current().text} />}>
            <Match when={budgetLimit()}>
              {(notice) => (
                <div
                  role="status"
                  class="text-[13px] font-[440] leading-text-compact tracking-[-0.04px] text-v2-text-text-muted"
                >
                  {notice().text}
                  <Show when={input.actions?.chooseModel}>
                    {(choose) => (
                      <>
                        <span aria-hidden="true">{" · "}</span>
                        <button
                          type="button"
                          class="font-[530] text-v2-text-text-base hover:underline focus-visible:underline focus-visible:outline-none"
                          onClick={() => choose()()}
                        >
                          {notice().action}
                        </button>
                      </>
                    )}
                  </Show>
                </div>
              )}
            </Match>
            <Match when={usageLimit()}>
              {(text) => (
                <div
                  role="status"
                  class="text-[13px] font-[440] leading-text-compact tracking-[-0.04px] text-v2-text-text-muted"
                >
                  {text()}
                </div>
              )}
            </Match>
          </Switch>
        </div>
      </Frame>
    )
  }

  // Where each script's Output row goes, from the rows: after its changes when they are drawn right after it.
  const scriptOutput = createMemo(() =>
    scriptOutputLayout(input.projection.rows(), input.projection.messageByID(), flatExecuteBlock(), "next"),
  )

  // What each turn already shows, worked out once per turn however many of its rows are mounted.
  const turnShownMedia = createTurnShownMediaCache(
    (turnID) => input.projection.assistantMessagesByParent().get(turnID) ?? emptyAssistantMessages,
    toolShows,
  )

  const scriptPlacement: ScriptOutputPlacement = {
    afterChanges: (partID) => scriptOutput().afterChanges.has(partID),
    outputAfter: (fileID) => scriptOutput().outputAfter.get(fileID),
  }

  function Row(props: { row: Accessor<TimelineRow.TimelineRow>; onSizeChange?: () => void }) {
    // A file a tool call shows and a reply names stays with one of the two.
    const shown = turnShownMedia(() => props.row().userMessageID)

    return (
      <TurnShownMediaProvider value={shown}>
        <Show
          when={!flattenCodeMode()}
          fallback={
            <Show when={TimelineRow.key(props.row())} keyed>
              {(_key) => render(props.row, props.onSizeChange)}
            </Show>
          }
        >
          <ScriptOutputProvider value={scriptPlacement}>
            <Show when={TimelineRow.key(props.row())} keyed>
              {(_key) => render(props.row, props.onSizeChange)}
            </Show>
          </ScriptOutputProvider>
        </Show>
      </TurnShownMediaProvider>
    )
  }

  return { Row, gap }
}
