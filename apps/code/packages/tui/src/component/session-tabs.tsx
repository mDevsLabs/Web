import { TextAttributes, type MouseEvent } from "@opentui/core"
import {
  For,
  Index,
  Match,
  Show,
  Switch,
  createComputed,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from "solid-js"
import { useTerminalDimensions } from "../util/terminal-dimensions"
import { useConfig } from "../config"
import { useSessionTabs } from "../context/session-tabs"
import { useData } from "../context/data"
import { useTheme } from "../context/theme"
import {
  adaptiveSessionTabLayout,
  moveSessionTab,
  sessionTabComplete,
  sessionTabNumberLabel,
  seedSessionTabMotion,
  sessionTabOverflowWidth,
} from "../context/session-tabs-model"
import { createAnimatable, spring } from "../ui/animation"
import { Locale } from "../util/locale"
import { TabPulse } from "./tab-pulse"
import { tint } from "../theme/color"
import { marqueeOverflows, marqueeTextParts } from "../util/marquee"
import "./spinner-renderable"
import "./title-shimmer"

import {
  FADE_WIDTH,
  ADD_TAB_WIDTH,
  MIDDLE_MOUSE_BUTTON,
  RIGHT_MOUSE_BUTTON,
  MOUSE_CLOSE_HOLD_MS,
  EMPTY_SESSION_TAB_STATUS,
  NEW_SESSION_TAB,
  glowTextColor,
  tabFeedbackColor,
  TabIndicator,
  createGlowLevel,
  createNumberIgnition,
  fadeTitleColor,
  heldSessionTabLayout,
  createTabMarquee,
  TabContextMenu,
  type TabSpinner,
  type TabUnreadMarker,
  type MouseCloseHold,
  type TabContextMenuState,
  type SessionTabsController,
} from "./session-tabs-shared"
import { VerticalSessionTabs } from "./session-tabs-vertical"

export {
  TAB_SPINNERS,
  TAB_UNREAD_MARKERS,
  EMPTY_SESSION_TAB_STATUS,
  fadeTitleColor,
  createMarquee,
  createTabMarquee,
  type TabSpinner,
  type TabUnreadMarker,
  type SessionTabsStatus,
  type SessionTabsController,
} from "./session-tabs-shared"

export function SessionTabs(
  props: {
    controller?: SessionTabsController
    animations?: boolean
    spinner?: TabSpinner
    unreadMarker?: TabUnreadMarker
    indicators?: "status" | "numbers"
    orientation?: "horizontal" | "vertical"
    width?: number
  } = {},
) {
  const config = useConfig().data

  return (
    <Switch>
      <Match when={props.orientation === "vertical"}>
        <VerticalSessionTabs
          controller={props.controller}
          animations={props.animations}
          spinner={props.spinner}
          unreadMarker={props.unreadMarker}
          numbers={(props.indicators ?? config.tabs.indicators) === "numbers"}
          width={props.width}
        />
      </Match>
      <Match when={true}>
        <HorizontalSessionTabs
          controller={props.controller}
          animations={props.animations}
          spinner={props.spinner}
          unreadMarker={props.unreadMarker}
          numbers={(props.indicators ?? config.tabs.indicators) === "numbers"}
        />
      </Match>
    </Switch>
  )
}

function HorizontalSessionTabs(props: {
  controller?: SessionTabsController
  animations?: boolean
  spinner?: TabSpinner
  unreadMarker?: TabUnreadMarker
  numbers: boolean
}) {
  const tabs = props.controller ?? useSessionTabs()
  const data = props.controller ? undefined : useData()
  const dimensions = useTerminalDimensions()
  const theme = useTheme()
  const config = useConfig().data
  const animations = () => props.animations ?? config.animations ?? true
  const [addHovered, setAddHovered] = createSignal(false)
  const marquee = createTabMarquee(animations)
  const hovered = marquee.hovered
  // OpenTUI captures the first drag target, which may differ from the tab pressed on a fast move.
  const [dragging, setDragging] = createSignal<string>()
  // A drag reorders a local preview and persists one move on release instead of writing
  // per slot crossing; the preview holds after release until the store reflects the move,
  // so the strip never flashes the pre-drag order while the write is in flight.
  const [preview, setPreview] = createSignal<{ sessionID: string; index: number }>()
  const [contextMenu, setContextMenu] = createSignal<TabContextMenuState>()
  const [closeHold, setCloseHold] = createSignal<MouseCloseHold>()
  let strip: { screenX: number; screenY: number; width: number; height: number } | undefined
  let didDrag = false
  let addPressed = false
  let closeHoldTimer: ReturnType<typeof setTimeout> | undefined
  let releasingCloseHold = false
  const clearCloseHold = () => {
    setCloseHold(undefined)
    if (closeHoldTimer) clearTimeout(closeHoldTimer)
    closeHoldTimer = undefined
  }
  const releaseCloseHold = () => {
    if (!closeHold()) return
    releasingCloseHold = true
    clearCloseHold()
  }
  onCleanup(clearCloseHold)
  // A captured drag ends with a synthetic up on its drop target; do not turn that into a click.
  let suppressClick = false
  const unreadColor = () => theme.hue.accent[200]
  const activeNumber = () => theme.hue.interactive[200]
  const idleNumber = () => tint(theme.text.formfield.base, theme.background.base, 0.55)
  const newTab = () => tabs.newTab?.() ?? false
  const activeID = createMemo(() => (newTab() ? NEW_SESSION_TAB.sessionID : tabs.current()))
  const ordered = createMemo(() => {
    const pending = preview()
    if (!pending) return tabs.tabs()
    return moveSessionTab(tabs.tabs(), pending.sessionID, pending.index)
  })
  // The promoted new-session slot joins the strip as the active tab; the idle plus affordance
  // and the promoted slot are mutually exclusive states of one control.
  const items = createMemo(() => (newTab() ? [...ordered(), NEW_SESSION_TAB] : ordered()))
  const showPlus = () => Boolean(tabs.add) && !newTab()
  createEffect(() => {
    const pending = preview()
    if (!pending || dragging()) return
    const index = tabs.tabs().findIndex((tab) => tab.sessionID === pending.sessionID)
    if (index === -1 || index === Math.min(pending.index, tabs.tabs().length - 1)) setPreview(undefined)
  })
  const heldLayout = createMemo(() => {
    const hold = closeHold()
    return hold ? heldSessionTabLayout(hold, items()) : undefined
  })
  const layout = createMemo(
    (previous: ReturnType<typeof adaptiveSessionTabLayout> | undefined) =>
      heldLayout() ??
      adaptiveSessionTabLayout(
        items(),
        activeID(),
        dimensions().width - (showPlus() ? ADD_TAB_WIDTH : 0),
        previous?.start,
      ),
  )
  createEffect(() => {
    if (closeHold() && !heldLayout()) clearCloseHold()
  })
  createEffect(() => {
    const active = marquee.active()
    if (active && !layout().tabs.some((tab) => tab.sessionID === active)) marquee.reset()
  })
  const statuses = createMemo(
    () =>
      new Map(
        layout().tabs.map((tab) => {
          const status = tab === NEW_SESSION_TAB ? EMPTY_SESSION_TAB_STATUS : tabs.status(tab.sessionID)
          return [
            tab.sessionID,
            {
              ...status,
              complete: sessionTabComplete(status.unread, status.busy),
            },
          ] as const
        }),
      ),
  )
  const targets = createMemo(() => ({
    widths: layout().widths,
    selections: layout().tabs.map((tab) => Number(tab.sessionID === activeID())),
    activities: layout().tabs.map((tab) => Number(statuses().get(tab.sessionID)!.complete)),
  }))
  const motion = createAnimatable(targets(), {
    enabled: animations,
    transition: spring({ visualDuration: 0.1 }),
  })
  const identity = createMemo(() =>
    layout()
      .tabs.map((tab) => tab.sessionID)
      .join(":"),
  )
  let signature = ""
  let total = 0
  let terminalWidth = dimensions().width

  // createComputed runs before render effects, so seeded widths are visible on the first frame
  // of a membership change instead of flashing the final layout.
  createComputed(() => {
    const next = targets()
    const nextSignature = identity()
    const changed = Boolean(signature) && signature !== nextSignature
    const resized = Boolean(total) && total !== layout().total
    const terminalResized = terminalWidth !== dimensions().width
    const previous = signature
    signature = nextSignature
    total = layout().total
    terminalWidth = dimensions().width
    const releasing = releasingCloseHold
    releasingCloseHold = false
    if (terminalResized && closeHold()) {
      clearCloseHold()
      return
    }
    if (closeHold() && heldLayout()) {
      const current = untrack(motion.value)
      const seeded = changed
        ? seedSessionTabMotion(
            previous.split(":"),
            layout().tabs.map((tab) => tab.sessionID),
            current,
            next,
          )
        : current
      if (!seeded) return motion.jump(next)
      motion.jump({ ...seeded, widths: next.widths })
      return motion.animate(next)
    }
    if (!changed && !resized) return motion.animate(next)
    // Identity-stable total changes are terminal resizes and still jump.
    if (!changed) return releasing ? motion.animate(next) : motion.jump(next)
    const seeded = seedSessionTabMotion(
      previous.split(":"),
      layout().tabs.map((tab) => tab.sessionID),
      untrack(motion.value),
      next,
    )
    if (!seeded) return motion.jump(next)
    motion.jump(seeded)
    motion.animate(next)
  })

  const activeIndex = createMemo(() => layout().tabs.findIndex((tab) => tab.sessionID === activeID()))
  const visuals = createMemo(() => {
    const current = signature === identity() && total === layout().total ? motion.value() : targets()
    const widths = current.widths.map((width) => Math.max(1, Math.round(width)))
    const active = activeIndex()
    const remainder = layout().total - widths.reduce((sum, width) => sum + width, 0)
    // Absorb only rounding slack; membership animations leave a real gap while widths grow into place.
    if (active !== -1 && Math.abs(remainder) <= layout().tabs.length) widths[active] += remainder
    return new Map(
      layout().tabs.map((tab, index) => [
        tab.sessionID,
        {
          width: widths[index],
          selection: current.selections[index] ?? Number(tab.sessionID === activeID()),
          activity: current.activities[index] ?? Number(statuses().get(tab.sessionID)!.complete),
        },
      ]),
    )
  })

  const holdCloseCell = (sessionID: string, x: number) => {
    if (!strip) return clearCloseHold()
    const current = layout()
    const index = current.tabs.findIndex((tab) => tab.sessionID === sessionID)
    const all = items()
    const itemIndex = all.findIndex((tab) => tab.sessionID === sessionID)
    const target = all[itemIndex + 1] ?? all[itemIndex - 1]
    if (index === -1 || itemIndex === -1 || !target) return clearCloseHold()
    const ids = current.tabs.map((tab) => tab.sessionID)
    const values = ids.map((id) => visuals().get(id))
    if (values.some((value) => !value)) return clearCloseHold()
    setCloseHold({
      items: all.map((tab) => tab.sessionID),
      ids,
      widths: values.map((value) => value!.width),
      closed: sessionID,
      target: target.sessionID,
      x: x - strip.screenX,
    })
    if (closeHoldTimer) clearTimeout(closeHoldTimer)
    closeHoldTimer = setTimeout(releaseCloseHold, MOUSE_CLOSE_HOLD_MS)
  }

  // Map an absolute pointer column to the items index of the visible slot beneath it.
  const slotAt = (x: number) => {
    if (!strip) return undefined
    const stripX = x - strip.screenX
    let edge = layout().before > 0 ? sessionTabOverflowWidth(layout().before) : 0
    for (const [index, width] of layout().widths.entries()) {
      edge += width
      if (stripX < edge) return layout().before + index
    }
    return layout().before + layout().widths.length - 1
  }

  const release = () => {
    const source = dragging()
    if (!source) return
    if (didDrag) suppressClick = true
    setDragging(undefined)
    const pending = preview()
    if (pending?.sessionID === source) tabs.move(pending.sessionID, pending.index)
    if (source === NEW_SESSION_TAB.sessionID) return
    tabs.select(source)
  }

  const drag = (event: MouseEvent) => {
    const source = dragging()
    if (!source || source === NEW_SESSION_TAB.sessionID) return
    didDrag = true
    const slot = slotAt(event.x)
    const target = slot === undefined ? undefined : Math.min(slot, tabs.tabs().length - 1)
    const sourceIndex = items().findIndex((item) => item.sessionID === source)
    if (target !== undefined && target !== sourceIndex && preview()?.index !== target) {
      setPreview({ sessionID: source, index: target })
    }
  }

  return (
    <box
      ref={(element) => (strip = element)}
      height={1}
      flexShrink={0}
      position="relative"
      flexDirection="row"
      zIndex={1}
      onMouseOut={(event) => {
        marquee.leaveHovered()
        if (!strip) return
        if (
          event.x < strip.screenX ||
          event.x >= strip.screenX + strip.width ||
          event.y < strip.screenY ||
          event.y >= strip.screenY + strip.height
        )
          releaseCloseHold()
      }}
      onMouseUp={(event) => {
        if (event.button === RIGHT_MOUSE_BUTTON) return
        release()
        if (!didDrag) return
        didDrag = false
        queueMicrotask(() => (suppressClick = false))
      }}
      onMouseDrag={drag}
      onMouseDragEnd={release}
    >
      <Show when={layout().before > 0}>
        <text width={sessionTabOverflowWidth(layout().before)} fg={theme.text.muted} selectable={false}>
          ‹{layout().before}
        </text>
      </Show>
      <For each={layout().tabs}>
        {(tab) => {
          const selected = () => activeID() === tab.sessionID
          const status = () => statuses().get(tab.sessionID)!
          const width = () => visuals().get(tab.sessionID)?.width ?? 1
          const selection = () => visuals().get(tab.sessionID)?.selection ?? Number(selected())
          const activity = () => visuals().get(tab.sessionID)?.activity ?? Number(status().complete)
          const dragged = () => dragging() === tab.sessionID
          const background = createMemo(() => {
            const lifted = (hovered() === tab.sessionID || dragged()) && !selected()
            const base = lifted ? theme.background.action.primary.hovered : theme.background.base
            // A dragged tab lifts to full selected elevation while it is held.
            return tint(base, theme.decrease(theme.background.raised.base), dragged() ? 1 : selection())
          })
          const pulseColor = () => tint(background(), theme.text.base, 0.45)
          // The edge flash washes toward a brighter stop on the same background-to-text ramp,
          // so it reads as a lift of the pulse color rather than a different hue.
          const flashColor = () => tint(background(), theme.text.base, 0.65)
          const feedbackColor = () => tabFeedbackColor(status(), theme)
          const glowLevel = createGlowLevel(() => selected() && Boolean(status().attention), animations)
          const glowColor = createMemo(() => tint(background(), feedbackColor() ?? unreadColor(), glowLevel()))
          const glows = () =>
            Boolean(status().attention || (!selected() && !status().busy && status().unread !== undefined))
          const title = () => data?.session.get(tab.sessionID)?.title ?? tab.title ?? "Session sans titre"
          const tabNumber = createMemo(() => items().findIndex((item) => item.sessionID === tab.sessionID) + 1)
          const numberWidth = () => Math.max(2, String(items().length).length)
          // Hovering reveals the close mark, so the title's right bound shifts left of it.
          const restingTitleWidth = () => Math.max(1, width() - 1 - numberWidth())
          const hoveredTitleWidth = () => Math.max(1, restingTitleWidth() - 2)
          const availableTitleWidth = () => (hovered() === tab.sessionID ? hoveredTitleWidth() : restingTitleWidth())
          const scrolling = () => marquee.active() === tab.sessionID
          const visibleTitleParts = createMemo(() =>
            scrolling()
              ? marqueeTextParts(title(), availableTitleWidth(), marquee.offset())
              : Locale.graphemes(Locale.takeWidth(title(), availableTitleWidth())).map((value) => ({
                  value,
                  separator: false,
                })),
          )
          const visibleTitle = createMemo(() =>
            visibleTitleParts()
              .map((part) => part.value)
              .join(""),
          )
          const titleFades = createMemo(
            () => marqueeOverflows(title(), availableTitleWidth()) && availableTitleWidth() > FADE_WIDTH,
          )
          const runs = () => status().busy && !status().attention
          const numberIgnition = createNumberIgnition(runs, () => status().promptPulse, animations)
          const foreground = () => {
            if (hovered() === tab.sessionID) return theme.text.base
            return tint(theme.text.muted, theme.text.base, selection())
          }
          // Title characters sitting over the glow tinge toward its color, following the same
          // spatial falloff as the glow itself; characters beyond the tail stay neutral.
          const characterColor = (index: number, separator: boolean) => {
            const base = foreground()
            const color = glows() ? glowTextColor(base, glowColor(), 1 + numberWidth() + index, width()) : base
            const faded = titleFades()
              ? fadeTitleColor(
                  color,
                  background(),
                  index,
                  visibleTitleParts().length,
                  scrolling() ? marquee.leading() : 0,
                )
              : color
            return separator ? tint(faded, background(), 0.55) : faded
          }
          // The running sweep's level under the number cell, reported by the pulse renderable.
          const [sweepLevel, setSweepLevel] = createSignal(0)
          const [closeHovered, setCloseHovered] = createSignal(false)
          const numberColor = () => {
            const feedback = feedbackColor()
            const base =
              hovered() === tab.sessionID && !selected()
                ? foreground()
                : tint(idleNumber(), tint(theme.text.base, background(), 0.25), selection())
            const color = runs() ? activeNumber() : (feedback ?? tint(base, unreadColor(), activity()))
            // The number brightens faintly as the running sweep passes beneath it.
            return tint(color, theme.text.base, Math.max(numberIgnition.value().level, 0.15 * sweepLevel()))
          }
          const bold = () => (selected() || dragged() ? TextAttributes.BOLD : undefined)
          const closeColor = () => tint(theme.text.muted, theme.text.base, 0.6)
          return (
            <box
              width={width()}
              position="relative"
              flexDirection="row"
              backgroundColor={background()}
              onMouseOver={() => marquee.enter(tab.sessionID, title(), hoveredTitleWidth())}
              onMouseOut={() => marquee.leave(tab.sessionID)}
              onMouseDown={(event) => {
                if (event.button === MIDDLE_MOUSE_BUTTON) {
                  releaseCloseHold()
                  didDrag = false
                  setDragging(undefined)
                  tabs.close(tab === NEW_SESSION_TAB ? undefined : tab.sessionID)
                  event.preventDefault()
                  event.stopPropagation()
                  return
                }
                if (event.button === RIGHT_MOUSE_BUTTON) {
                  releaseCloseHold()
                  didDrag = false
                  setDragging(undefined)
                  setContextMenu({
                    x: event.x,
                    y: event.y,
                    sessionID: tab === NEW_SESSION_TAB ? undefined : tab.sessionID,
                    title: tab === NEW_SESSION_TAB ? undefined : tab.title,
                  })
                  event.preventDefault()
                  event.stopPropagation()
                  return
                }
                didDrag = false
                releaseCloseHold()
                marquee.enter(tab.sessionID, title(), hoveredTitleWidth())
                setDragging(tab.sessionID)
              }}
            >
              <TabPulse
                enabled={animations()}
                active={status().busy && !status().attention}
                promptPulse={status().promptPulse}
                complete={status().complete && !status().attention}
                glow={glows()}
                color={pulseColor()}
                glowColor={glowColor()}
                flashColor={flashColor()}
                completionColor={unreadColor()}
                backgroundColor={background()}
                onLevel={setSweepLevel}
              />
              <box zIndex={1} width="100%" flexDirection="row">
                <TabIndicator
                  status={status()}
                  label={tab === NEW_SESSION_TAB ? "+" : sessionTabNumberLabel(tabNumber() - 1)}
                  width={numberWidth()}
                  color={numberColor()}
                  unreadColor={feedbackColor() ?? unreadColor()}
                  backgroundColor={background()}
                  flashColor={theme.text.base}
                  animations={animations()}
                  numbers={props.numbers}
                  spinner={props.spinner}
                  unreadMarker={props.unreadMarker}
                  attributes={bold()}
                />
                <title_shimmer
                  width={availableTitleWidth()}
                  height={1}
                  fg={foreground()}
                  rename={{ pending: status().renaming, title: title() }}
                  enabled={animations()}
                  backdrop={background()}
                  wrapMode="none"
                  selectable={false}
                  attributes={status().renaming && !animations() ? TextAttributes.DIM : bold()}
                >
                  <Show when={scrolling() || glows() || titleFades()} fallback={visibleTitle()}>
                    <Index each={visibleTitleParts()}>
                      {(part, index) => (
                        <span style={{ fg: characterColor(index, part().separator) }}>{part().value}</span>
                      )}
                    </Index>
                  </Show>
                </title_shimmer>
                <text
                  position="absolute"
                  right={1}
                  zIndex={2}
                  width={1}
                  fg={closeHovered() ? theme.text.base : closeColor()}
                  selectable={false}
                  onMouseOver={() => setCloseHovered(true)}
                  onMouseOut={() => setCloseHovered(false)}
                  onMouseDown={(event) => {
                    if (event.button === RIGHT_MOUSE_BUTTON || hovered() !== tab.sessionID) return
                    didDrag = false
                    event.stopPropagation()
                  }}
                  onMouseUp={(event) => {
                    if (event.button === RIGHT_MOUSE_BUTTON) return
                    if (suppressClick) return
                    // The close mark only renders while hovered; without motion events a click can
                    // land here first, and must select the tab instead of closing it invisibly.
                    if (hovered() !== tab.sessionID) return
                    event.stopPropagation()
                    holdCloseCell(tab.sessionID, event.x)
                    tabs.close(tab === NEW_SESSION_TAB ? undefined : tab.sessionID)
                  }}
                >
                  {hovered() === tab.sessionID ? "✕" : ""}
                </text>
              </box>
            </box>
          )
        }}
      </For>
      <Show when={layout().after > 0}>
        <text width={sessionTabOverflowWidth(layout().after)} fg={theme.text.muted} selectable={false}>
          {" " + layout().after}›
        </text>
      </Show>
      <Show when={showPlus()}>
        <text
          width={ADD_TAB_WIDTH}
          fg={addHovered() ? theme.text.base : theme.text.muted}
          bg={addHovered() ? theme.background.action.primary.hovered : undefined}
          selectable={false}
          onMouseOver={() => setAddHovered(true)}
          onMouseOut={() => setAddHovered(false)}
          onMouseDown={(event) => {
            releaseCloseHold()
            didDrag = false
            setDragging(undefined)
            addPressed = event.button !== RIGHT_MOUSE_BUTTON
            if (addPressed) return
            setContextMenu({ x: event.x, y: event.y })
            event.preventDefault()
            event.stopPropagation()
          }}
          onMouseUp={(event) => {
            if (event.button === RIGHT_MOUSE_BUTTON) return
            if (suppressClick) return
            if (!addPressed) return
            addPressed = false
            tabs.add?.()
          }}
          onMouseDragEnd={() => (addPressed = false)}
        >
          {" + "}
        </text>
      </Show>
      <Show when={contextMenu()}>
        {(state) => <TabContextMenu state={state()} tabs={tabs} onClose={() => setContextMenu(undefined)} />}
      </Show>
    </box>
  )
}
