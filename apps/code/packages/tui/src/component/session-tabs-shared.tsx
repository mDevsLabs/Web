import { BoxRenderable, RGBA, type TimerHandle } from "@opentui/core"
import { For, Show, createComputed, createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import { onAnimationTick, Portal, useRenderer, useTerminalDimensions } from "@opentui/solid"
import { useSessionTabs } from "../context/session-tabs"
import { useClipboard } from "../context/clipboard"
import { useTheme } from "../context/theme"
import {
  NEW_SESSION_TAB_TITLE,
  sessionTabOverflowWidth,
  type SessionTab,
  type SessionTabUnread,
} from "../context/session-tabs-model"
import { createAnimatable, tween } from "../ui/animation"
import { unreadGlowIntensity } from "./tab-pulse"
import { tint } from "../theme/color"
import { stringWidth } from "../util/string-width"
import { marqueeCycleWidth, marqueeOverflows } from "../util/marquee"
import { useDialog } from "../ui/dialog"
import { useToast } from "../ui/toast"
import { DialogSessionRename } from "./dialog-session-rename"
import { Keymap } from "../context/keymap"
import "./spinner-renderable"
import { SPINNER_FRAMES } from "./spinner-frames"
import "./title-shimmer"

export const TAB_SPINNERS = {
  dots: { frames: SPINNER_FRAMES, interval: 80 },
  arcs: { frames: ["◜", "◝", "◞", "◟"], interval: 120 },
  quadrants: { frames: ["◴", "◷", "◶", "◵"], interval: 120 },
  line: { frames: ["|", "/", "-", "\\"], interval: 120 },
}
export type TabSpinner = keyof typeof TAB_SPINNERS

export const TAB_UNREAD_MARKERS = {
  "small-dot": "•",
  dot: "●",
  square: "▪",
  "large-square": "■",
}
export type TabUnreadMarker = keyof typeof TAB_UNREAD_MARKERS

// A long title fades out over its last cells instead of cutting hard.
export const FADE_WIDTH = 4
// The add button renders as " + " at the end of the strip, so the tab layout leaves it room.
export const ADD_TAB_WIDTH = 3
export const MARQUEE_DELAY = 600
export const MARQUEE_INTERVAL = 80
export const CONTEXT_MENU_WIDTH = 20
export const MIDDLE_MOUSE_BUTTON = 1
export const RIGHT_MOUSE_BUTTON = 2
export const MOUSE_CLOSE_HOLD_MS = 5_000

export type MouseCloseHold = {
  items: string[]
  ids: string[]
  widths: number[]
  closed: string
  target: string
  x: number
}

export type TabContextMenuState = {
  x: number
  y: number
  sessionID?: string
  title?: string
}

export type ContextController = ReturnType<typeof useSessionTabs>
export type SessionTabsStatus = Omit<ReturnType<ContextController["status"]>, "unread"> & {
  unread: SessionTabUnread | undefined
}
export const EMPTY_SESSION_TAB_STATUS: SessionTabsStatus = {
  unread: undefined,
  promptPulse: 0,
  attention: false,
  busy: false,
  renaming: false,
}
export type SessionTabsController = Pick<ContextController, "tabs" | "current" | "select" | "close" | "move"> & {
  newTab?: () => boolean
  add?: () => void
  recentlyClosed?: ContextController["recentlyClosed"]
  reopen?: ContextController["reopen"]
  detail?: (sessionID: string) => string | undefined
  rename?: (sessionID: string) => void
  search?: () => void
  status(sessionID: string): SessionTabsStatus
}
export const NEW_SESSION_TAB: SessionTab = { sessionID: "new", title: NEW_SESSION_TAB_TITLE }
export const glowTextColor = (base: RGBA, glow: RGBA, index: number, width: number, level = 1) =>
  tint(base, glow, 0.12 * unreadGlowIntensity(index, width) * level)

export function tabFeedbackColor(status: SessionTabsStatus, theme: ReturnType<typeof useTheme>) {
  if (status.attention) return theme.hue.accent[200]
  if (status.unread === "error") return theme.text.feedback.error.base
  return undefined
}

export function TabIndicator(props: {
  status: SessionTabsStatus
  label: string
  idleLabel?: string
  width: number
  centered?: boolean
  color: RGBA
  unreadColor: RGBA
  backgroundColor: RGBA
  flashColor: RGBA
  animations: boolean
  numbers: boolean
  selected?: boolean
  spinner?: TabSpinner
  unreadMarker?: TabUnreadMarker
  attributes?: number
}) {
  const runs = () => props.status.busy && !props.status.attention
  const pending = createMemo(() => props.status.busy || Boolean(props.status.attention))
  const unread = createMemo(() => Boolean(props.status.unread) && !pending())
  const unreadColor = createMemo<RGBA>((previous) => (unread() ? props.unreadColor : previous), props.unreadColor)
  const fade = createAnimatable(
    { opacity: unread() ? 1 : 0 },
    { enabled: () => props.animations, transition: tween({ duration: 0.18 }) },
  )
  createComputed(() => {
    if (unread()) return fade.jump({ opacity: 1 })
    if (pending()) return fade.jump({ opacity: 0 })
    fade.animate({ opacity: 0 })
  })
  const fading = () => !props.status.unread && fade.value().opacity > 0
  const color = () => {
    if (props.numbers || props.selected) return props.color
    if (unread()) return props.unreadColor
    if (!fading()) return props.color
    const opacity = fade.value().opacity
    // Brighten during the first fifth, then dissolve into the tab background.
    const flash = Math.max(0, 1 - Math.abs(opacity - 0.8) / 0.2)
    return tint(props.backgroundColor, tint(unreadColor(), props.flashColor, flash * 0.3), Math.min(1, opacity / 0.8))
  }
  const spinner = () => TAB_SPINNERS[props.spinner ?? "dots"]
  const label = () => {
    if (props.numbers) return props.label
    if (props.status.attention === "permission") return "!"
    if (props.status.attention === "question") return "?"
    if (runs()) return spinner().frames[0]
    if (props.label === "+") return "+"
    if (props.status.unread || fading()) return TAB_UNREAD_MARKERS[props.unreadMarker ?? "small-dot"]
    return props.idleLabel ?? ""
  }
  return (
    <box
      width={props.width + (props.centered ? 0 : 1)}
      height={props.centered ? 1 : undefined}
      flexShrink={0}
      flexDirection="row"
      justifyContent={props.centered ? "center" : "flex-end"}
      paddingRight={props.centered ? 0 : 1}
    >
      <Show
        when={runs() && props.animations && !props.numbers}
        fallback={
          <text fg={color()} selectable={false} attributes={props.attributes}>
            {label()}
          </text>
        }
      >
        <spinner frames={spinner().frames} interval={spinner().interval} color={props.color} />
      </Show>
    </box>
  )
}

export function createGlowLevel(dimmed: () => boolean, animations: () => boolean) {
  const motion = createAnimatable(
    { level: dimmed() ? 0.7 : 1 },
    { enabled: animations, transition: tween({ duration: 0.2 }) },
  )
  createEffect(() => motion.animate({ level: dimmed() ? 0.7 : 1 }))
  return () => motion.value().level
}

export function createNumberIgnition(runs: () => boolean, prompt: () => number, animations: () => boolean) {
  const ignition = createAnimatable({ level: 0 }, { enabled: animations, transition: tween({ duration: 0.7 }) })
  let wasRunning = runs()
  let promptPulse = prompt()
  createEffect(() => {
    const running = runs()
    const nextPromptPulse = prompt()
    if (running !== wasRunning || nextPromptPulse !== promptPulse) {
      ignition.jump({ level: 0.85 })
      ignition.animate({ level: 0 })
    }
    wasRunning = running
    promptPulse = nextPromptPulse
  })
  return ignition
}

export function fadeTitleColor(color: RGBA, background: RGBA, index: number, length: number, leading: number) {
  const fade = (position: number) => (position <= 0 ? 0 : 0.2 + 0.72 * ((position - 1) / Math.max(1, FADE_WIDTH - 1)))
  // Narrow titles shorten both fades so they never overlap and the middle cell stays fully opaque.
  const width = Math.min(FADE_WIDTH, Math.floor((length - 1) / 2))
  const start = index < width ? FADE_WIDTH - index : 0
  const end = index >= length - width ? index - (length - FADE_WIDTH) + 1 : 0
  const opacity = Math.max(fade(start) * leading, fade(end))
  return opacity === 0 ? color : tint(color, background, opacity)
}

export function heldSessionTabLayout(hold: MouseCloseHold, tabs: readonly SessionTab[]) {
  const ids = tabs.map((tab) => tab.sessionID)
  const expected = hold.items.filter((id) => id !== hold.closed)
  const unchanged = ids.length === hold.items.length && ids.every((id, index) => id === hold.items[index])
  const removed = ids.length === expected.length && ids.every((id, index) => id === expected[index])
  if (!unchanged && !removed) return undefined

  const visibleIDs = hold.ids.filter((id) => ids.includes(id))
  if (removed && !visibleIDs.includes(hold.target)) {
    visibleIDs.push(hold.target)
    visibleIDs.sort((a, b) => ids.indexOf(a) - ids.indexOf(b))
  }
  const positions = visibleIDs.map((id) => ids.indexOf(id))
  const start = positions[0]
  if (start === undefined || positions.some((position, index) => position !== start + index)) return undefined
  const visible = visibleIDs.flatMap((id) => tabs.find((tab) => tab.sessionID === id) ?? [])
  if (visible.length !== visibleIDs.length) return undefined

  const widths = visibleIDs.map((id) => hold.widths[hold.ids.indexOf(id)] ?? 1)
  if (removed) {
    const index = visibleIDs.indexOf(hold.target)
    if (index === -1) return undefined
    const leading = start > 0 ? sessionTabOverflowWidth(start) : 0
    const preceding = widths.slice(0, index).reduce((sum, width) => sum + width, 0)
    // The close glyph sits one cell in from the right edge: x = tab start + width - 2.
    const width = hold.x - leading - preceding + 2
    if (width < 1) return undefined
    widths[index] = width
  }
  return {
    tabs: visible,
    widths,
    before: start,
    after: tabs.length - start - visible.length,
    start,
    total: widths.reduce((sum, width) => sum + width, 0),
  }
}

export function createMarquee(animations: () => boolean) {
  const [offset, setOffset] = createSignal(0)
  const [active, setActive] = createSignal<string>()
  const [scrolling, setScrolling] = createSignal(false)
  const leading = createAnimatable({ opacity: 0 }, { enabled: animations, transition: tween({ duration: 0.25 }) })
  const clock = useRenderer().clock
  let delay: TimerHandle | undefined
  let cycleWidth = 0

  const clear = () => {
    if (delay !== undefined) clock.clearTimeout(delay)
    delay = undefined
    setScrolling(false)
  }
  // Not bound to a node's draw; reset() and unmount end the scroll.
  onAnimationTick(
    () => (scrolling() ? 1000 / MARQUEE_INTERVAL : undefined),
    (_deltaTime, ticks) => {
      if (offset() + ticks < cycleWidth) return setOffset(offset() + ticks)
      clear()
      leading.animate({ opacity: 0 })
      setOffset(0)
    },
  )
  const enter = (sessionID: string, title: string, width: number) => {
    if (!marqueeOverflows(title, width)) {
      reset()
      return
    }
    if (active() === sessionID) return
    clear()
    cycleWidth = marqueeCycleWidth(title)
    setActive(sessionID)
    setOffset(0)
    leading.jump({ opacity: 0 })
    delay = clock.setTimeout(() => {
      setOffset(1)
      leading.animate({ opacity: 1 })
      setScrolling(true)
    }, MARQUEE_DELAY)
  }
  const leave = (sessionID: string) => {
    if (active() !== sessionID) return
    reset()
  }
  const reset = () => {
    clear()
    setActive(undefined)
    setOffset(0)
    leading.jump({ opacity: 0 })
  }
  onCleanup(clear)

  return { offset, active, enter, leave, reset, leading: () => leading.value().opacity }
}

export function createTabMarquee(animations: () => boolean) {
  const [hovered, setHovered] = createSignal<string>()
  const marquee = createMarquee(animations)
  let hoverClear: ReturnType<typeof setTimeout> | undefined

  const enter = (sessionID: string, title: string, width: number) => {
    if (hoverClear) clearTimeout(hoverClear)
    setHovered(sessionID)
    marquee.enter(sessionID, title, width)
  }
  const leave = (sessionID: string) => {
    if (hoverClear) clearTimeout(hoverClear)
    hoverClear = setTimeout(() => {
      if (hovered() !== sessionID) return
      setHovered(undefined)
      marquee.leave(sessionID)
    })
  }
  const leaveHovered = () => {
    const sessionID = hovered()
    if (sessionID) leave(sessionID)
  }
  const reset = () => {
    if (hoverClear) clearTimeout(hoverClear)
    hoverClear = undefined
    setHovered(undefined)
    marquee.reset()
  }
  onCleanup(() => {
    if (hoverClear) clearTimeout(hoverClear)
  })

  return { ...marquee, hovered, enter, leave, leaveHovered, reset }
}

export function TabContextMenu(props: {
  state: TabContextMenuState
  tabs: SessionTabsController
  onClose: () => void
}) {
  const dimensions = useTerminalDimensions()
  const theme = useTheme()
  const background = () => theme.background.raised.base
  const actionHovered = () => theme.background.raised.high
  const dialog = useDialog()
  const clipboard = useClipboard()
  const toast = useToast()
  onCleanup(Keymap.use().mode.push("menu"))
  Keymap.createLayer(() => ({
    mode: "menu",
    commands: [{ bind: "escape,ctrl+c", title: "Fermer le menu d’onglet", group: "Tabs", run: props.onClose }],
  }))
  const actions = createMemo<Array<{ title: string; run?: () => void }>>(() => {
    const sessionID = props.state.sessionID
    const title = props.state.title
    const closed = (props.tabs.recentlyClosed?.() ?? []).slice(0, 10)
    return [
      ...(sessionID && props.tabs.add ? [{ title: NEW_SESSION_TAB_TITLE, run: () => props.tabs.add?.() }] : []),
      ...(sessionID
        ? [
            {
              title: "Renommer",
              run: () =>
                props.tabs.rename ? props.tabs.rename(sessionID) : DialogSessionRename.show(dialog, sessionID, title),
            },
            {
              title: "Copier l’ID de session",
              run: () =>
                void clipboard
                  .write(sessionID)
                  .then(() => toast.show({ message: "ID de session copié dans le presse-papiers", variant: "info" }))
                  .catch(toast.error),
            },
            { title: "Fermer", run: () => props.tabs.close(sessionID) },
          ]
        : []),
      ...(!sessionID && props.tabs.reopen
        ? [
            { title: "Onglets récemment fermés" },
            ...closed.map((tab) => ({
              title: tab.title || "Session sans titre",
              run: () => props.tabs.reopen?.(tab.sessionID),
            })),
            ...(closed.length === 0 ? [{ title: "Aucun onglet fermé récemment" }] : []),
          ]
        : []),
    ]
  })
  const [selected, setSelected] = createSignal<number>()
  const width = () =>
    Math.min(
      dimensions().width,
      Math.max(CONTEXT_MENU_WIDTH, ...actions().map((action) => Math.min(50, stringWidth(action.title) + 2))),
    )
  const height = () => Math.min(actions().length, dimensions().height)
  const top = () => Math.max(0, Math.min(props.state.y + 1, dimensions().height - height()))
  const left = () => Math.max(0, Math.min(props.state.x, dimensions().width - width()))
  const run = (index: number) => {
    const action = actions()[index]
    if (!action?.run) return
    props.onClose()
    action.run()
  }

  return (
    <Portal
      ref={(container) => {
        if (!(container instanceof BoxRenderable)) return
        // Portal's wrapper otherwise follows the full-height app in root layout.
        container.position = "absolute"
        container.left = 0
        container.top = 0
        container.zIndex = 2500
      }}
    >
      <box
        position="absolute"
        left={0}
        top={0}
        width={dimensions().width}
        height={dimensions().height}
        zIndex={2500}
        onMouseDown={(event) => {
          props.onClose()
          event.preventDefault()
          event.stopPropagation()
        }}
      >
        <scrollbox
          position="absolute"
          left={left()}
          top={top()}
          height={height()}
          width={width()}
          scrollX={false}
          scrollbarOptions={{ visible: false }}
          backgroundColor={background()}
          onMouseDown={(event) => {
            if (event.button === RIGHT_MOUSE_BUTTON) props.onClose()
            event.preventDefault()
            event.stopPropagation()
          }}
        >
          <For each={actions()}>
            {(action, index) => (
              <box
                width="100%"
                paddingLeft={1}
                paddingRight={1}
                height={1}
                flexShrink={0}
                backgroundColor={action.run && selected() === index() ? actionHovered() : undefined}
                onMouseOver={() => setSelected(action.run ? index() : undefined)}
                onMouseOut={() => setSelected(undefined)}
                onMouseUp={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  if (event.button === RIGHT_MOUSE_BUTTON) return
                  run(index())
                }}
              >
                <text fg={action.run ? theme.text.base : theme.text.muted} selectable={false} truncate>
                  {action.title}
                </text>
              </box>
            )}
          </For>
        </scrollbox>
      </box>
    </Portal>
  )
}
