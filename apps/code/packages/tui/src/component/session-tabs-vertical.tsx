import { CliRenderEvents, RGBA, ScrollBoxRenderable, TextAttributes, type MouseEvent } from "@opentui/core"
import { For, Index, Show, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js"
import { useRenderer, useTerminalDimensions } from "@opentui/solid"
import { useConfig } from "../config"
import { useSessionTabs } from "../context/session-tabs"
import { useData } from "../context/data"
import { useTheme } from "../context/theme"
import {
  moveSessionTab,
  NEW_SESSION_TAB_TITLE,
  sessionTabComplete,
  sessionTabDetail,
  sessionTabNumberLabel,
  type SessionTab,
} from "../context/session-tabs-model"
import { createAnimatable, tween } from "../ui/animation"
import { Locale } from "../util/locale"
import { TabPulse } from "./tab-pulse"
import { tint } from "../theme/color"
import { SESSION_SIDEBAR_WIDTH, SESSION_TABS_COMPACT_BREAKPOINT } from "../ui/layout"
import { projectName } from "../util/project"
import { marqueeOverflows, marqueeTextParts } from "../util/marquee"
import "./spinner-renderable"
import { SessionTabsRailControls, SessionTabHalfRow } from "./session-tabs-rail"
import "./title-shimmer"

import {
  FADE_WIDTH,
  MIDDLE_MOUSE_BUTTON,
  RIGHT_MOUSE_BUTTON,
  EMPTY_SESSION_TAB_STATUS,
  glowTextColor,
  tabFeedbackColor,
  TabIndicator,
  createGlowLevel,
  createNumberIgnition,
  fadeTitleColor,
  createTabMarquee,
  TabContextMenu,
  type TabSpinner,
  type TabUnreadMarker,
  type TabContextMenuState,
  type SessionTabsController,
} from "./session-tabs-shared"

export function VerticalSessionTabs(props: {
  controller?: SessionTabsController
  animations?: boolean
  numbers: boolean
  spinner?: TabSpinner
  unreadMarker?: TabUnreadMarker
  width?: number
}) {
  const tabs: SessionTabsController = props.controller ?? useSessionTabs()
  const data = props.controller ? undefined : useData()
  const dimensions = useTerminalDimensions()
  const renderer = useRenderer()
  const theme = useTheme()
  const background = () => theme.background.raised.base
  const actionSelected = () => theme.background.action.primary.selected
  const actionHovered = () => theme.background.raised.high
  const base = useTheme()
  const config = useConfig().data
  const animations = () => props.animations ?? config.animations ?? true
  const width = () => props.width ?? SESSION_SIDEBAR_WIDTH
  const compact = createMemo(() => width() < SESSION_TABS_COMPACT_BREAKPOINT)
  const tooltipWidth = () => Math.min(54, dimensions().width - width())
  const stride = () => (compact() ? 2 : 3)
  const unreadColor = () => theme.hue.accent[200]
  const activeNumber = () => theme.hue.interactive[200]
  const idleNumber = () => tint(theme.text.formfield.base, background(), 0.55)
  const separatorUpperPulseColor = createMemo(() => tint(background(), theme.text.base, 0.04))
  const separatorLowerPulseColor = createMemo(() => tint(background(), theme.text.base, 0.05))
  const [addHovered, setAddHovered] = createSignal(false)
  const marquee = createTabMarquee(animations)
  const hovered = marquee.hovered
  createEffect(() => {
    compact()
    untrack(marquee.reset)
  })
  const [hoverY, setHoverY] = createSignal(0)
  const [scrollTop, setScrollTop] = createSignal(0)
  const detail = (sessionID: string) => {
    const fixture = tabs.detail?.(sessionID)
    if (fixture !== undefined) return fixture
    const session = data?.session.get(sessionID)
    const project = session ? data?.project.get(session.projectID) : undefined
    const vcs = session ? data?.location.vcs.info(session.location) : undefined
    const location = session ? data?.location.info(session.location) : undefined
    return sessionTabDetail(
      projectName(project, session?.location.directory) ?? "",
      vcs?.branch.current,
      vcs?.branch.default,
      !!location && location.project.directory !== location.project.canonical,
    )
  }
  // OpenTUI captures the first drag target, which may differ from the tab pressed on a fast move.
  const [dragging, setDragging] = createSignal<string>()
  const [preview, setPreview] = createSignal<{ sessionID: string; index: number }>()
  const [contextMenu, setContextMenu] = createSignal<TabContextMenuState>()
  const newTab = () => tabs.newTab?.() ?? false
  const activeID = createMemo(() => (newTab() ? undefined : tabs.current()))
  const ordered = createMemo(() => {
    const pending = preview()
    if (!pending) return tabs.tabs()
    return moveSessionTab(tabs.tabs(), pending.sessionID, pending.index)
  })
  const items = ordered
  const highlightColor = createMemo(() => tint(background(), actionHovered(), actionHovered().a))
  const highlighted = (sessionID: string | undefined) =>
    sessionID !== undefined && (activeID() === sessionID || hovered() === sessionID || dragging() === sessionID)
  const addHighlighted = () => newTab() || addHovered()
  const belowHighlighted = createMemo(() => {
    const tab = items()[Math.floor(scrollTop() / stride())]
    return tab ? highlighted(tab.sessionID) : addHighlighted()
  })
  createEffect(() => {
    const active = marquee.active()
    if (active && !items().some((tab) => tab.sessionID === active)) marquee.reset()
  })
  const statuses = createMemo(
    () =>
      new Map(
        items().map((tab) => {
          const status = tabs.status(tab.sessionID)
          return [
            tab.sessionID,
            {
              ...status,
              complete: sessionTabComplete(status.unread, status.busy),
              runs: status.busy && !status.attention,
              glows: Boolean(
                status.attention || (tab.sessionID !== activeID() && !status.busy && status.unread !== undefined),
              ),
            },
          ] as const
        }),
      ),
  )
  const itemStatus = (tab: SessionTab) => statuses().get(tab.sessionID)!
  let rail: { screenX: number; screenY: number } | undefined
  let scroll: ScrollBoxRenderable | undefined
  const updateScroll = () => setScrollTop(scroll?.scrollTop ?? 0)
  onCleanup(() => scroll?.verticalScrollBar.off("change", updateScroll))
  let didDrag = false
  let addPressed = false
  // A captured drag ends with a synthetic up on its drop target; do not turn that into a click.
  let suppressClick = false

  createEffect(() => {
    const pending = preview()
    if (!pending || dragging()) return
    const index = tabs.tabs().findIndex((tab) => tab.sessionID === pending.sessionID)
    if (index === -1 || index === Math.min(pending.index, tabs.tabs().length - 1)) setPreview(undefined)
  })

  createEffect(() => {
    if (!scroll) return
    dimensions()
    const index = newTab() ? items().length : items().findIndex((tab) => tab.sessionID === activeID())
    if (index === -1) return
    const top = index * stride()
    const height = compact() ? 3 : newTab() ? 1 : 2
    // Scroll after layout: newly opened tabs do not contribute to the scroll range yet.
    const reveal = () => {
      if (!scroll) return
      if (top < scroll.scrollTop) return scroll.scrollTo(top)
      if (top + height > scroll.scrollTop + scroll.viewport.height) {
        scroll.scrollTo(top + height - scroll.viewport.height)
      }
    }
    renderer.once(CliRenderEvents.FRAME, reveal)
    renderer.requestRender()
    onCleanup(() => renderer.off(CliRenderEvents.FRAME, reveal))
  })

  const release = () => {
    const source = dragging()
    if (!source) return
    if (didDrag) suppressClick = true
    setDragging(undefined)
    const pending = preview()
    if (pending?.sessionID === source) tabs.move(pending.sessionID, pending.index)
    tabs.select(source)
  }

  const drag = (event: MouseEvent) => {
    if (!rail) return
    const source = dragging()
    if (!source) return
    didDrag = true
    const target = Math.max(
      0,
      Math.min(
        tabs.tabs().length - 1,
        Math.floor(
          (event.y - (scroll?.viewport.screenY ?? rail.screenY + 1) - (compact() ? 1 : 0) + (scroll?.scrollTop ?? 0)) /
            stride(),
        ),
      ),
    )
    const sourceIndex = items().findIndex((item) => item.sessionID === source)
    if (target !== sourceIndex && preview()?.index !== target) setPreview({ sessionID: source, index: target })
  }

  return (
    <box
      ref={(element) => (rail = element)}
      width={width()}
      height="100%"
      flexShrink={0}
      flexDirection="column"
      position="relative"
      paddingTop={1}
      backgroundColor={background()}
      onMouseOut={marquee.leaveHovered}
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
      <Show when={compact()}>
        <SessionTabsRailControls width={width()} tabs={tabs} belowHighlighted={belowHighlighted()} />
      </Show>
      <scrollbox
        ref={(element) => {
          scroll = element
          scroll.verticalScrollBar.on("change", updateScroll)
          updateScroll()
        }}
        flexGrow={1}
        minHeight={0}
        backgroundColor={background()}
        scrollbarOptions={{ visible: false }}
      >
        <box flexShrink={0} flexDirection="column" gap={1} paddingY={compact() ? 1 : 0}>
          <For each={items()}>
            {(tab, index) => {
              const selected = () => activeID() === tab.sessionID
              const status = createMemo(() => itemStatus(tab))
              const [sweepLevel, setSweepLevel] = createSignal(0)
              const [closeHovered, setCloseHovered] = createSignal(false)
              const session = createMemo(() => data?.session.get(tab.sessionID))
              const numberWidth = () => Math.max(2, String(items().length).length)
              const prefixWidth = () => numberWidth() + 1
              const restingTitleWidth = () => Math.max(1, width() - prefixWidth() - 1)
              const hoveredTitleWidth = () => Math.max(1, restingTitleWidth() - 1)
              const titleWidth = () => (hovered() === tab.sessionID ? hoveredTitleWidth() : restingTitleWidth())
              const title = () => (props.controller ? undefined : session()?.title) ?? tab.title ?? "Session sans titre"
              const scrolling = () => marquee.active() === tab.sessionID
              const visibleTitleParts = createMemo(() =>
                scrolling()
                  ? marqueeTextParts(title(), titleWidth(), marquee.offset())
                  : Locale.graphemes(Locale.takeWidth(title(), titleWidth())).map((value) => ({
                      value,
                      separator: false,
                    })),
              )
              const visibleTitle = createMemo(() =>
                visibleTitleParts()
                  .map((part) => part.value)
                  .join(""),
              )
              const titleFades = createMemo(() => marqueeOverflows(title(), titleWidth()) && titleWidth() > FADE_WIDTH)
              const tabDetail = createMemo(() => detail(tab.sessionID))
              const visibleDetail = createMemo(() => Locale.takeWidth(tabDetail(), titleWidth()))
              const visibleDetailParts = createMemo(() => Locale.graphemes(visibleDetail()))
              const detailFades = createMemo(
                () => marqueeOverflows(tabDetail(), titleWidth()) && titleWidth() > FADE_WIDTH,
              )
              const tabBackground = createMemo(() => {
                if (selected() && !compact()) return actionSelected()
                if ((compact() && selected()) || hovered() === tab.sessionID || dragging() === tab.sessionID)
                  return actionHovered()
                return background()
              })
              const pulseBackground = createMemo(() => tint(background(), tabBackground(), tabBackground().a))
              const runs = () => status().runs
              const numberIgnition = createNumberIgnition(runs, () => status().promptPulse, animations)
              const numberColor = () => {
                const base =
                  hovered() === tab.sessionID && !selected()
                    ? foreground()
                    : tint(idleNumber(), tint(theme.text.base, pulseBackground(), 0.25), Number(selected()))
                const color = tabFeedbackColor(status(), theme) ?? tint(base, glowHue(), numberGlow.value().level)
                const runningColor = runs() ? activeNumber() : color
                return sweepLevel() === 0
                  ? tint(runningColor, theme.text.base, numberIgnition.value().level)
                  : tint(runningColor, theme.text.base, Math.max(numberIgnition.value().level, 0.35 * sweepLevel()))
              }
              const foreground = () => {
                if (hovered() === tab.sessionID) return theme.text.base
                return selected() ? theme.text.base : theme.text.muted
              }
              const complete = () => status().complete
              // Latched so a resolving glow fades out in the hue it lit with instead of snapping to the unread color.
              let lastGlowHue: RGBA | undefined
              const glowHue = () => {
                const feedback = tabFeedbackColor(status(), theme)
                if (feedback) return (lastGlowHue = feedback)
                if (status().unread !== undefined) return (lastGlowHue = unreadColor())
                return lastGlowHue ?? unreadColor()
              }
              const pulseColor = createMemo(() => tint(pulseBackground(), theme.text.base, 0.25))
              const flashColor = createMemo(() => tint(pulseBackground(), theme.text.base, 0.7))
              const glowLevel = createGlowLevel(() => selected() && Boolean(status().attention), animations)
              const glowColor = createMemo(() => tint(pulseBackground(), glowHue(), 0.45 * glowLevel()))
              const detailPulseColor = createMemo(() => tint(pulseBackground(), theme.text.base, 0.13))
              const detailFlashColor = createMemo(() => tint(pulseBackground(), theme.text.base, 0.42))
              const detailGlowColor = createMemo(() => tint(pulseBackground(), glowHue(), 0.25 * glowLevel()))
              const detailColor = createMemo(() => tint(theme.text.muted, pulseBackground(), 0.35))
              const detailTextColor = (index: number) =>
                detailFades()
                  ? fadeTitleColor(detailColor(), pulseBackground(), index, visibleDetailParts().length, 0)
                  : detailColor()
              const glows = () => status().glows
              // Text tints ride an eased level so they diffuse away with the background glow instead of snapping.
              const titleGlow = createAnimatable(
                { level: 0 },
                { enabled: animations, transition: tween({ duration: 0.4 }) },
              )
              createEffect(() => titleGlow.animate({ level: glows() ? 1 : 0 }))
              const numberGlow = createAnimatable(
                { level: 0 },
                { enabled: animations, transition: tween({ duration: 0.4 }) },
              )
              createEffect(() =>
                numberGlow.animate({
                  level: status().attention || status().unread === "error" || complete() ? 1 : 0,
                }),
              )
              const previous = createMemo(() => items()[index() - 1])
              const previousStatus = createMemo(() => {
                const tab = previous()
                return tab
                  ? itemStatus(tab)
                  : { ...EMPTY_SESSION_TAB_STATUS, complete: false, runs: false, glows: false }
              })
              const previousGlows = () => previousStatus().glows
              const previousRuns = () => previousStatus().runs
              const previousGlowLevel = createGlowLevel(
                () => previous()?.sessionID === activeID() && Boolean(previousStatus().attention),
                animations,
              )
              let lastPreviousGlowHue: RGBA | undefined
              const previousGlowHue = () => {
                const feedback = tabFeedbackColor(previousStatus(), theme)
                if (feedback) return (lastPreviousGlowHue = feedback)
                if (previousStatus().unread !== undefined) return (lastPreviousGlowHue = unreadColor())
                return lastPreviousGlowHue ?? unreadColor()
              }
              const separatorUpperColor = createMemo(() =>
                tint(background(), previousGlowHue(), 0.1 * previousGlowLevel()),
              )
              const separatorLowerColor = createMemo(() => tint(background(), glowHue(), 0.12 * glowLevel()))
              const titleColor = (index: number, separator: boolean) => {
                const level = titleGlow.value().level
                const color =
                  level === 0
                    ? foreground()
                    : glowTextColor(foreground(), glowColor(), 1 + numberWidth() + index, width(), level)
                const faded = titleFades()
                  ? fadeTitleColor(
                      color,
                      pulseBackground(),
                      index,
                      visibleTitleParts().length,
                      scrolling() ? marquee.leading() : 0,
                    )
                  : color
                return separator ? tint(faded, pulseBackground(), 0.55) : faded
              }
              return (
                <box
                  height={compact() ? 1 : 2}
                  width="100%"
                  position="relative"
                  flexDirection="column"
                  backgroundColor={tabBackground()}
                  onMouseOver={(event) => {
                    setHoverY(event.y)
                    marquee.enter(tab.sessionID, title(), compact() ? Infinity : hoveredTitleWidth())
                  }}
                  onMouseOut={() => marquee.leave(tab.sessionID)}
                  onMouseDown={(event) => {
                    if (event.button === MIDDLE_MOUSE_BUTTON) {
                      didDrag = false
                      setDragging(undefined)
                      tabs.close(tab.sessionID)
                      event.preventDefault()
                      event.stopPropagation()
                      return
                    }
                    if (event.button === RIGHT_MOUSE_BUTTON) {
                      didDrag = false
                      setDragging(undefined)
                      if (!rail) return
                      setContextMenu({
                        x: event.x,
                        y: event.y,
                        sessionID: tab.sessionID,
                        title: tab.title,
                      })
                      event.preventDefault()
                      event.stopPropagation()
                      return
                    }
                    didDrag = false
                    marquee.enter(tab.sessionID, title(), compact() ? Infinity : hoveredTitleWidth())
                    setDragging(tab.sessionID)
                  }}
                >
                  <Show when={compact()}>
                    <Show when={highlighted(tab.sessionID)}>
                      <SessionTabHalfRow
                        top={-1}
                        edge="top"
                        width={width()}
                        color={pulseBackground()}
                        background={highlighted(items()[index() - 1]?.sessionID) ? highlightColor() : background()}
                      />
                      <SessionTabHalfRow
                        top={1}
                        edge="bottom"
                        width={width()}
                        color={pulseBackground()}
                        background={
                          (
                            index() === items().length - 1
                              ? addHighlighted()
                              : highlighted(items()[index() + 1]?.sessionID)
                          )
                            ? highlightColor()
                            : background()
                        }
                      />
                    </Show>
                    <box height={1} flexDirection="row" justifyContent="center">
                      <TabIndicator
                        centered
                        selected={selected()}
                        width={width()}
                        status={status()}
                        label={sessionTabNumberLabel(index())}
                        idleLabel={Locale.graphemes(title().trimStart())[0] ?? "U"}
                        color={
                          selected()
                            ? theme.text.base
                            : props.numbers
                              ? numberColor()
                              : (tabFeedbackColor(status(), theme) ?? (runs() ? activeNumber() : foreground()))
                        }
                        unreadColor={tabFeedbackColor(status(), theme) ?? unreadColor()}
                        backgroundColor={pulseBackground()}
                        flashColor={theme.text.base}
                        animations={animations()}
                        numbers={props.numbers}
                        spinner={props.spinner}
                        unreadMarker={props.unreadMarker}
                        attributes={selected() ? TextAttributes.BOLD : undefined}
                      />
                    </box>
                  </Show>
                  <Show when={!compact()}>
                    <TabPulse
                      top={-1}
                      edge="above"
                      enabled={animations()}
                      active={runs()}
                      outerActive={previousRuns()}
                      promptPulse={status().promptPulse}
                      outerPromptPulse={previousStatus().promptPulse}
                      complete={complete() && !status().attention}
                      outerComplete={previousStatus().complete && !previousStatus().attention}
                      glow={glows()}
                      outerGlow={previousGlows()}
                      color={separatorLowerPulseColor()}
                      outerColor={separatorUpperPulseColor()}
                      flashColor={tint(background(), theme.text.base, 0.22)}
                      outerFlashColor={tint(background(), theme.text.base, 0.18)}
                      flashTail={8}
                      glowColor={separatorLowerColor()}
                      outerGlowColor={separatorUpperColor()}
                      glowTail={8}
                      outerGlowTail={5}
                      completionColor={separatorLowerColor()}
                      outerCompletionColor={separatorUpperColor()}
                      backgroundColor={background()}
                    />
                    <Show when={index() === items().length - 1}>
                      <TabPulse
                        top={2}
                        edge="below"
                        enabled={animations()}
                        active={runs()}
                        outerActive={false}
                        promptPulse={status().promptPulse}
                        outerPromptPulse={0}
                        complete={complete() && !status().attention}
                        outerComplete={false}
                        glow={glows()}
                        outerGlow={false}
                        color={tint(background(), theme.text.base, 0.04)}
                        outerColor={tint(background(), theme.text.base, 0.006)}
                        flashColor={tint(background(), theme.text.base, 0.18)}
                        flashTail={8}
                        glowColor={tint(background(), glowHue(), 0.1 * glowLevel())}
                        outerGlowColor={background()}
                        glowTail={8}
                        outerGlowTail={5}
                        completionColor={tint(background(), glowHue(), 0.1 * glowLevel())}
                        outerCompletionColor={background()}
                        backgroundColor={background()}
                      />
                    </Show>
                    <box height={1} width="100%" flexDirection="row" position="relative">
                      <TabPulse
                        enabled={animations()}
                        active={runs()}
                        promptPulse={status().promptPulse}
                        complete={complete() && !status().attention}
                        glow={glows()}
                        color={pulseColor()}
                        glowColor={glowColor()}
                        flashColor={flashColor()}
                        flashTail={8}
                        completionColor={glowColor()}
                        backgroundColor={pulseBackground()}
                        onLevel={setSweepLevel}
                      />
                      <box zIndex={1} width="100%" flexDirection="row" paddingRight={1}>
                        <TabIndicator
                          status={status()}
                          label={sessionTabNumberLabel(index())}
                          width={numberWidth()}
                          color={numberColor()}
                          unreadColor={tabFeedbackColor(status(), theme) ?? unreadColor()}
                          backgroundColor={pulseBackground()}
                          flashColor={theme.text.base}
                          animations={animations()}
                          numbers={props.numbers}
                          spinner={props.spinner}
                          unreadMarker={props.unreadMarker}
                          attributes={selected() ? TextAttributes.BOLD : undefined}
                        />
                        <title_shimmer
                          width={titleWidth()}
                          height={1}
                          fg={foreground()}
                          rename={{ pending: status().renaming, title: title() }}
                          enabled={animations()}
                          backdrop={pulseBackground()}
                          wrapMode="none"
                          selectable={false}
                          attributes={
                            status().renaming && !animations()
                              ? TextAttributes.DIM
                              : selected()
                                ? TextAttributes.BOLD
                                : undefined
                          }
                        >
                          <Show
                            when={scrolling() || titleGlow.value().level > 0 || titleFades()}
                            fallback={visibleTitle()}
                          >
                            <Index each={visibleTitleParts()}>
                              {(part, index) => (
                                <span style={{ fg: titleColor(index, part().separator) }}>{part().value}</span>
                              )}
                            </Index>
                          </Show>
                        </title_shimmer>
                        <text
                          position="absolute"
                          right={1}
                          zIndex={2}
                          width={1}
                          fg={closeHovered() ? theme.text.base : theme.text.muted}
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
                            if (hovered() !== tab.sessionID) return
                            event.stopPropagation()
                            tabs.close(tab.sessionID)
                          }}
                        >
                          {hovered() === tab.sessionID ? "✕" : ""}
                        </text>
                      </box>
                    </box>
                    <box height={1} width="100%" position="relative" flexDirection="row">
                      <TabPulse
                        enabled={animations()}
                        active={runs()}
                        promptPulse={status().promptPulse}
                        complete={complete() && !status().attention}
                        glow={glows()}
                        color={detailPulseColor()}
                        glowColor={detailGlowColor()}
                        glowTail={10}
                        flashColor={detailFlashColor()}
                        flashTail={8}
                        completionColor={detailGlowColor()}
                        backgroundColor={pulseBackground()}
                      />
                      <box zIndex={1} width="100%" flexDirection="row" paddingLeft={prefixWidth()} paddingRight={2}>
                        <text fg={detailColor()} wrapMode="none" selectable={false}>
                          <Show when={detailFades()} fallback={visibleDetail()}>
                            <For each={visibleDetailParts()}>
                              {(character, index) => <span style={{ fg: detailTextColor(index()) }}>{character}</span>}
                            </For>
                          </Show>
                        </text>
                      </box>
                    </box>
                  </Show>
                </box>
              )
            }}
          </For>
          {/* One slot with two states: a muted affordance that promotes in place into the
              active new-session tab, instead of spawning a separate pseudo tab above itself. */}
          <Show when={tabs.add || newTab()}>
            <box
              height={1}
              width="100%"
              position="relative"
              flexDirection="row"
              paddingLeft={compact() ? 0 : 1}
              justifyContent={compact() ? "center" : "flex-start"}
              alignItems="center"
              backgroundColor={
                newTab() && !compact()
                  ? actionSelected()
                  : addHovered() || (compact() && newTab())
                    ? actionHovered()
                    : background()
              }
              onMouseOver={() => setAddHovered(true)}
              onMouseOut={() => setAddHovered(false)}
              onMouseDown={(event: MouseEvent) => {
                didDrag = false
                setDragging(undefined)
                addPressed = event.button !== RIGHT_MOUSE_BUTTON
                if (addPressed) return
                if (!rail) return
                setContextMenu({ x: event.x, y: event.y })
                event.preventDefault()
                event.stopPropagation()
              }}
              onMouseUp={(event: MouseEvent) => {
                if (event.button === RIGHT_MOUSE_BUTTON) return
                if (suppressClick) return
                if (!addPressed) return
                addPressed = false
                if (!newTab()) tabs.add?.()
              }}
              onMouseDragEnd={() => (addPressed = false)}
            >
              <Show when={compact() && addHighlighted()}>
                <SessionTabHalfRow
                  top={-1}
                  edge="top"
                  width={width()}
                  color={highlightColor()}
                  background={highlighted(items().at(-1)?.sessionID) ? highlightColor() : background()}
                />
                <SessionTabHalfRow
                  top={1}
                  edge="bottom"
                  width={width()}
                  color={highlightColor()}
                  background={background()}
                />
              </Show>
              <text
                width={compact() ? 1 : 2}
                fg={newTab() || addHovered() ? theme.text.base : idleNumber()}
                selectable={false}
                attributes={newTab() ? TextAttributes.BOLD : undefined}
              >
                +
              </text>
              <Show when={!compact()}>
                <text
                  fg={newTab() || addHovered() ? theme.text.base : theme.text.muted}
                  wrapMode="none"
                  selectable={false}
                  attributes={newTab() ? TextAttributes.BOLD : undefined}
                >
                  {NEW_SESSION_TAB_TITLE}
                </text>
              </Show>
              <Show when={newTab() && !compact()}>
                <text
                  position="absolute"
                  right={1}
                  zIndex={2}
                  width={1}
                  fg={theme.text.muted}
                  selectable={false}
                  onMouseUp={(event) => {
                    if (event.button === RIGHT_MOUSE_BUTTON) return
                    if (suppressClick) return
                    if (!addHovered()) return
                    event.stopPropagation()
                    tabs.close()
                  }}
                >
                  {addHovered() ? "×" : ""}
                </text>
              </Show>
            </box>
          </Show>
        </box>
      </scrollbox>
      <Show when={compact() && !dragging() && !contextMenu() && hovered()}>
        {(sessionID) => (
          <box
            position="absolute"
            left={width()}
            top={Math.max(0, Math.min(hoverY() - 1, dimensions().height - 4) - (rail?.screenY ?? 0))}
            width={tooltipWidth()}
            height={4}
            paddingY={1}
            zIndex={2000}
          >
            <SessionTabHalfRow
              top={0}
              edge="top"
              width={tooltipWidth()}
              color={background()}
              background={base.background.base}
            />
            <box height={2} paddingX={1} backgroundColor={background()}>
              <text fg={theme.text.base} wrapMode="none" selectable={false}>
                {Locale.truncateWidth(
                  data?.session.get(sessionID())?.title ??
                    items().find((tab) => tab.sessionID === sessionID())?.title ??
                    "Session sans titre",
                  tooltipWidth() - 2,
                )}
              </text>
              <text fg={theme.text.muted} wrapMode="none" selectable={false}>
                {Locale.takeWidth(detail(sessionID()), tooltipWidth() - 2)}
              </text>
            </box>
            <SessionTabHalfRow
              top={3}
              edge="bottom"
              width={tooltipWidth()}
              color={background()}
              background={base.background.base}
            />
          </box>
        )}
      </Show>
      <Show when={contextMenu()}>
        {(state) => <TabContextMenu state={state()} tabs={tabs} onClose={() => setContextMenu(undefined)} />}
      </Show>
    </box>
  )
}
