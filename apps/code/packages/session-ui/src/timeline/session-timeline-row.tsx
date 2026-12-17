import type { SessionMessageUser, SessionStatus } from "@mdevs/mai-client/promise"
import { Predicate } from "effect"
import { For, Match, Show, Switch, createEffect, createMemo, untrack, type Accessor } from "solid-js"
import { DiffChanges } from "@mdevs/mai-ui/diff-changes"
import { Icon } from "@mdevs/mai-ui/icon"
import { springStyle } from "@mdevs/mai-ui/motion/solid"
import { Dynamic } from "solid-js/web"
import type { SessionUserActions } from "../actions"
import { createTurnShownMediaCache, TurnShownMediaProvider } from "../media/turn-shown"
import { TimelineSeparator } from "../components/timeline-separator"
import { SessionShellMessage, SessionUserMessage } from "../message/current-message"
import {
  AssistantReasoningContent,
  SessionCompactionMessage,
  SessionCompactionQueued,
} from "../message/message-content"
import { ScriptOutputProvider, ToolRegistry, type ScriptOutputPlacement } from "../tools/tool-renderer"
import { GenericTool } from "../components/basic-tool"
import { SessionRetry } from "../components/session-retry"
import { SessionError } from "../components/session-error"
import type { TimelineDetail } from "./detail"
import { scriptOutputLayout } from "./script-output"
import { userRunSpring } from "./user-runs"
import { Timeline, TimelineRow, unwrapErrorMessage, type ReasoningMode } from "./projection"

import {
  emptyAssistantMessages,
  turnDiffFileLimit,
  type Projection,
  type SessionUserPresentation,
  createSessionTimelineRowRuntime,
  outcomeNoticeColor,
} from "./session-timeline-row-runtime"
export type { SessionUserPresentation }

export function createSessionTimelineRowRenderer(input: {
  sessionID: Accessor<string>
  status: Accessor<SessionStatus>
  projection: Projection
  presentation: (message: SessionMessageUser) => SessionUserPresentation | undefined
  actions?: SessionUserActions
  reasoningMode: Accessor<ReasoningMode>
  shellToolDefaultOpen: Accessor<boolean>
  editToolDefaultOpen: Accessor<boolean>
  timelineDetail?: Accessor<TimelineDetail>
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
}) {
  const {
    i18n,
    data,
    arriving,
    runSnaps,
    latestSent,
    setMenuMessage,
    runHovered,
    hoverZone,
    run,
    padding,
    toolShows,
    renderAssistant,
    notice,
    Frame,
  } = createSessionTimelineRowRuntime(input, { Notice: (p) => <Notice {...p} />, Shell: (p) => <Shell {...p} /> })

  function Notice(props: { messageID: string; grouped?: boolean }) {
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

    const model = createMemo(() => {
      const value = message()

      if (value?.type !== "model-switched") return undefined
      const match = data.store.provider?.all?.get(value.model.providerID)
      const variantOnly = value.previous?.providerID === value.model.providerID && value.previous.id === value.model.id
      const variant = value.model.variant ?? "default"

      // A model's faster and slower speeds are models of their own ("gpt-5.5-fast"), so moving between them is a
      // change of speed.
      const info = match?.models?.[value.model.id]
      const before = value.previous?.providerID === value.model.providerID && match?.models?.[value.previous.id]

      if (
        info &&
        before &&
        !variantOnly &&
        (before.speed?.base ?? value.previous?.id) === (info.speed?.base ?? value.model.id)
      )
        return {
          providerID: value.model.providerID,
          variant: undefined,
          label: info.speed
            ? i18n.t("ui.sessionTimeline.notice.speedSwitched", { speed: info.speed.id })
            : i18n.t("ui.sessionTimeline.notice.speedStandard"),
        }

      return {
        providerID: value.model.providerID,
        variant: variantOnly ? undefined : value.model.variant,
        label: variantOnly
          ? variant === "default"
            ? i18n.t("ui.sessionTimeline.notice.variantDefault")
            : i18n.t("ui.sessionTimeline.notice.variantSwitched", { variant })
          : i18n.t("ui.sessionTimeline.notice.modelSwitched", {
              model: match?.models?.[value.model.id]?.name ?? value.model.id,
            }),
      }
    })

    const content = createMemo(() => {
      const value = message()

      return value ? notice(value) : undefined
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
        <Show when={compaction()}>
          {(message) => (
            <div data-slot="session-turn-message-container" class={`w-full ${inset()}`}>
              <div data-slot="session-turn-compaction">
                <SessionCompactionMessage message={message()} error={compactionError()} />
              </div>
            </div>
          )}
        </Show>
        <Show
          when={moved()}
          fallback={
            <Show
              when={model()}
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
                          class={`block w-full truncate ${props.grouped ? "py-1" : message()?.type === "synthetic" ? "pt-4" : "pt-3 pb-1"} text-13-regular leading-text-compact text-v2-text-text-faint ${inset()}`}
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
                          <bdi
                            dir="auto"
                            class={`font-[530] ${outcomeNoticeColor(content().outcome)}`}
                            classList={{ "text-v2-text-text-faint": message()?.type === "agent-switched" }}
                          >
                            {content().label}
                          </bdi>
                          <Show when={content().data}>
                            {(data) => (
                              <span classList={{ "ms-2": message()?.type === "agent-switched" }}>
                                <Show when={message()?.type !== "agent-switched"}>{" · "}</Show>
                                <bdi dir="auto">{data()}</bdi>
                              </span>
                            )}
                          </Show>
                        </Dynamic>
                      }
                    >
                      <div data-slot="session-timeline-notice" class={`w-full py-1 ${inset()}`}>
                        <div class="flex min-h-5 min-w-0 items-center gap-2 overflow-hidden">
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
              {(model) => (
                <div data-slot="session-timeline-notice" data-type="model-switched" class={`w-full py-2 ${inset()}`}>
                  <TimelineSeparator label={model().label} providerID={model().providerID} variant={model().variant} />
                </div>
              )}
            </Show>
          }
        >
          {(message) => (
            <div data-slot="session-timeline-notice" data-type="location-switched" class={`w-full py-2 ${inset()}`}>
              <TimelineSeparator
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

  function Shell(props: { messageID: string; grouped?: boolean }) {
    const message = createMemo(() => {
      const value = input.projection.messageByID().get(props.messageID)

      return value?.type === "shell" ? value : undefined
    })

    const defaultOpen = createMemo(() => {
      if (!input.timelineDetail) return input.shellToolDefaultOpen()
      const value = message()

      return (
        input.timelineDetail().shell.details === "expanded" ||
        (input.timelineDetail().shell.placement === "hidden" &&
          (value?.status === "timeout" || (value?.status === "exited" && value.exit !== undefined && value.exit !== 0)))
      )
    })

    return (
      <Show when={message()}>
        {(message) => (
          <div data-slot="session-turn-message-container" class={`w-full ${props.grouped ? "" : padding()}`}>
            <SessionShellMessage
              message={message()}
              defaultOpen={defaultOpen()}
              open={input.disclosure.value(message().id) ?? (input.timelineDetail ? defaultOpen() : undefined)}
              onOpenChange={(open) => input.disclosure.set(message().id, open)}
            />
          </div>
        )}
      </Show>
    )
  }

  function TurnDiff(props: { row: TimelineRow.TurnDiff; onSizeChange?: () => void }) {
    const render = ToolRegistry.render("patch") ?? GenericTool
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
        <div data-slot="session-turn-diffs" class="flex flex-col gap-2 pt-4">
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
          <Dynamic
            component={render}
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

  // A run's messages sit as close as the iOS app's (4 px); the gap springs as a message joins or leaves.
  function TurnGap(props: { messageID: string }) {
    let element: HTMLDivElement | undefined
    const joined = run(props.messageID)
    springStyle(
      () => element,
      () => ({ height: joined()?.above ? 4 : 16 }),
      (el, value) => {
        el.style.height = `${value.height}px`
      },
      // Closing up as a message joins is instant; the joining message grows in instead.
      { ...userRunSpring, snap: () => !!joined()?.above && runSnaps() },
    )

    return (
      <div
        ref={element}
        data-timeline-row="TurnGap"
        aria-hidden="true"
        style={{ height: untrack(joined)?.above ? "4px" : "16px" }}
      />
    )
  }

  const render = (row: Accessor<TimelineRow.TimelineRow>, onSizeChange?: () => void) => {
    if (Predicate.isTagged(row(), "TurnGap")) return <TurnGap messageID={row().userMessageID} />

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
          <Notice messageID={current().messageID} />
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
              <div class="py-2">
                <TimelineSeparator label={i18n.t("ui.message.interrupted")} />
              </div>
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
              <SessionCompactionQueued />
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

      const content = createMemo(() => {
        const ref = current().ref
        const content = Timeline.resolveContent(input.projection.messageByID().get(ref.messageID), ref.partID)

        return content?.type === "reasoning" ? content : undefined
      })

      return (
        <Frame row={current()}>
          <div data-slot="session-turn-message-container" class={`w-full ${padding()}`}>
            <div data-slot="session-turn-thinking-row">
              <Show when={content()}>
                {(content) => (
                  <AssistantReasoningContent
                    id={current().ref.partID}
                    content={content()}
                    streaming
                    defaultOpen={
                      input.timelineDetail
                        ? input.timelineDetail().thinking.details === "expanded"
                        : input.reasoningMode() === "full"
                    }
                    open={
                      input.disclosure.value(current().ref.partID) ??
                      (input.timelineDetail ? input.timelineDetail().thinking.details === "expanded" : undefined)
                    }
                    onOpenChange={(open) => input.disclosure.set(current().ref.partID, open)}
                    onContentRendered={onSizeChange}
                  />
                )}
              </Show>
            </div>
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
    scriptOutputLayout(input.projection.rows(), input.projection.messageByID(), data.flag("full_codemode")),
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
        <ScriptOutputProvider value={scriptPlacement}>
          <Show when={TimelineRow.key(props.row())} keyed>
            {(_key) => render(props.row, props.onSizeChange)}
          </Show>
        </ScriptOutputProvider>
      </TurnShownMediaProvider>
    )
  }

  return { Row }
}
