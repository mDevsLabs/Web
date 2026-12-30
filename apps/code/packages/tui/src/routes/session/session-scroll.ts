import type { ScrollBoxRenderable } from "@opentui/core"
import { batch, createMemo, createSignal, type Accessor } from "solid-js"
import type { useData } from "../../context/data"
import type { useDialog } from "../../ui/dialog"
import type { useSessionTabs, ScrollAnchor } from "../../context/session-tabs"
import { containsAnchor, type createTimelineAnchors } from "./anchors"
import { NAVIGATION_SLACK_ID, TRANSCRIPT_BACKFILL_CHUNK, TRANSCRIPT_TAIL_ROWS } from "./constants"
import type { GroupKind } from "./grouping/session"
import { createHistoryPrepend } from "./history"
import { findMessageBoundary, messageNavigationSlack } from "./message-navigation"
import { rowsAfter, rowsBefore, rowWeight } from "./mount-budget"
import { completeGroupBoundary, type SessionRow } from "./rows"

export type SessionScrollInput = {
  sessionID: string
  routeSessionID: Accessor<string>
  data: ReturnType<typeof useData>
  rows: SessionRow[]
  anchors: ReturnType<typeof createTimelineAnchors>
  sessionTabs: ReturnType<typeof useSessionTabs>
  renderer: {
    height: number
    getSelection: () => unknown
  }
  getScroll: () => ScrollBoxRenderable | undefined
  isRestored: () => boolean
  getFindActivePattern: () => RegExp | undefined
  groupExpanded: (groupID: string, kind: GroupKind | "compaction") => boolean
  groupedKind: (kind: GroupKind) => boolean
  dialog: ReturnType<typeof useDialog>
  hasMoreHistory?: (id: string) => boolean
}

/** Tail-first transcript windowing, scroll anchor persistence, and message navigation. */
export function createSessionScroll(input: SessionScrollInput) {
  const moreHistory = input.hasMoreHistory ?? ((id: string) => input.data.session.message.more(id))
  const [hiddenRows, setHiddenRows] = createSignal<number>()
  const [visibleRowsEnd, setVisibleRowsEnd] = createSignal<number>()
  const [navigationMessage, setNavigationMessage] = createSignal<string>()
  const [navigationSlack, setNavigationSlack] = createSignal(0)
  const [firstJump, setFirstJump] = createSignal<() => void>()
  const [awayFromBottom, setAwayFromBottom] = createSignal(false)
  let ensureAllRowsPending: (() => void)[] | undefined
  let awayTimer: ReturnType<typeof setTimeout> | undefined
  let revealingOlderRows = false
  let revealingNewerRows = false

  const activeScroll = () => {
    const scroll = input.getScroll()
    return scroll && !scroll.isDestroyed ? scroll : undefined
  }

  /** Runs after the next frame's layout and before it paints, unless the transcript was torn down. */
  const afterLayout = (continuation: () => void) => {
    const scroll = activeScroll()
    if (!scroll) return
    scroll.afterLayout(() => {
      if (!scroll.isDestroyed) continuation()
    })
  }

  // Pin an existing row before publication. Total height also counts streamed output below the
  // reader, which must not move their viewport when it arrives alongside the older rows.
  const pinAbove = () => {
    const scroll = activeScroll()
    if (!scroll) return
    if (scroll.stickyScroll && scroll.scrollTop >= scroll.scrollHeight - scroll.viewport.height) return
    const node = scroll.getChildren().find((node) => node.height > 0 && node.y + node.height > scroll.viewport.y)
    if (node) afterLayout(scroll.anchor(node))
  }

  // Tail-first transcript mounting: only the newest rows mount when the session opens. Older rows
  // mount on demand near the top, keeping inactive tabs cheap to tear down. While the reader stays
  // at the bottom the hidden span follows appends; leaving the bottom pins it to preserve the viewport.
  const weights = createMemo(() =>
    input.rows.map((row) =>
      rowWeight(row, {
        expanded: input.groupExpanded,
        grouped: input.groupedKind,
      }),
    ),
  )
  const hidden = createMemo(() =>
    Math.min(hiddenRows() ?? Infinity, rowsBefore(weights(), input.rows.length, TRANSCRIPT_TAIL_ROWS)),
  )
  const visibleEnd = createMemo(() =>
    Math.max(hidden(), Math.min(visibleRowsEnd() ?? input.rows.length, input.rows.length)),
  )
  const visibleRows = createMemo(() => input.rows.slice(hidden(), visibleEnd()))

  const prependHistory = createHistoryPrepend({
    sessionID: input.routeSessionID,
    more: moreHistory,
    loadMore: async (id) => {
      const beforePublish = () => {
        if (input.routeSessionID() === id) pinAbove()
      }
      await input.data.session.message.loadMore(id, { beforePublish })
      await completeGroupBoundary({
        rows: input.rows,
        messages: () => input.data.session.message.list(id).length,
        more: () => moreHistory(id),
        loadMore: () => input.data.session.message.loadMore(id, { beforePublish }),
        active: () => input.routeSessionID() === id,
      })
    },
    afterLayout,
    active: (id) => input.routeSessionID() === id && Boolean(activeScroll()),
    scrollBy: (amount) => {
      activeScroll()?.scrollBy(amount)
      updateAwayFromBottom()
    },
  })

  const clearMessageNavigation = () => {
    ensureAllRowsPending?.splice(0)
    prependHistory.cancel()
    firstJump()?.()
    setFirstJump(undefined)
    setNavigationSlack(0)
    setNavigationMessage(undefined)
  }

  const revealOlderRows = (scrollBy = 0) => {
    const scroll = activeScroll()
    const current = hidden()
    if (revealingOlderRows || !scroll || scroll.scrollTop > scroll.viewport.height) return false
    if (current === 0) return prependHistory(scrollBy)
    revealingOlderRows = true
    scroll.stickyScroll = false
    pinAbove()
    setHiddenRows(rowsBefore(weights(), current, TRANSCRIPT_BACKFILL_CHUNK))
    afterLayout(() => {
      scroll.scrollBy(scrollBy)
      scroll.stickyScroll = !navigationMessage()
      revealingOlderRows = false
    })
    return true
  }

  const revealNewerRows = (scrollBy = 0) => {
    const scroll = activeScroll()
    const current = visibleEnd()
    if (
      revealingNewerRows ||
      current === input.rows.length ||
      !scroll ||
      scroll.scrollTop + scroll.viewport.height < scroll.scrollHeight - scroll.viewport.height
    )
      return false
    revealingNewerRows = true
    const next = rowsAfter(weights(), current, TRANSCRIPT_BACKFILL_CHUNK)
    setVisibleRowsEnd(next === input.rows.length ? undefined : next)
    afterLayout(() => {
      revealingNewerRows = false
      scroll.scrollBy(scrollBy)
      updateAwayFromBottom()
    })
    return true
  }

  /** Message navigation needs the full transcript mounted before walking or jumping. */
  const ensureAllRows = (continuation: () => void) => {
    if (firstJump()) clearMessageNavigation()
    if (!ensureAllRowsPending && hidden() === 0 && visibleEnd() === input.rows.length) return continuation()
    if (ensureAllRowsPending) {
      ensureAllRowsPending.push(continuation)
      return
    }
    const pending = [continuation]
    ensureAllRowsPending = pending
    setHiddenRows(0)
    setVisibleRowsEnd(undefined)
    afterLayout(() => {
      if (ensureAllRowsPending === pending) ensureAllRowsPending = undefined
      pending.forEach((item) => item())
      updateAwayFromBottom()
    })
  }

  /**
   * A resize re-wraps and re-lays out every mounted row. Backfill and message navigation can leave the
   * whole transcript mounted, so a reader away from the bottom keeps only the rows around the viewport,
   * the same window a restored scroll position mounts. At the bottom only the tail is mounted already.
   */
  function windowTranscript() {
    const scroll = activeScroll()
    if (!scroll || !isAwayFromBottom()) return
    if (revealingOlderRows || revealingNewerRows || ensureAllRowsPending || firstJump()) return
    // Find counts matches in every mounted part, and unmounting a selected row would drop the selection.
    if (input.getFindActivePattern() || input.renderer.getSelection()) return
    const offset = scroll.getChildren().findIndex((node) => node.height > 0 && node.y + node.height > scroll.viewport.y)
    if (offset === -1 || offset >= visibleRows().length) return
    const index = hidden() + offset
    const start = Math.max(hidden(), rowsBefore(weights(), index, TRANSCRIPT_BACKFILL_CHUNK))
    // Every entry is at least a line tall, so the rows below fill the viewport at any new height.
    const end = Math.min(
      visibleEnd(),
      rowsAfter(weights(), index, TRANSCRIPT_BACKFILL_CHUNK + Math.max(input.renderer.height, scroll.viewport.height)),
    )
    if (start === hidden() && end === visibleEnd()) return
    pinAbove()
    batch(() => {
      setHiddenRows(start)
      setVisibleRowsEnd(end === input.rows.length ? undefined : end)
    })
  }

  function isAwayFromBottom() {
    const scroll = input.getScroll()
    if (
      revealingOlderRows ||
      revealingNewerRows ||
      ensureAllRowsPending ||
      navigationMessage() ||
      navigationSlack() ||
      firstJump()
    )
      return true
    if (visibleEnd() < input.rows.length) return true
    if (!scroll) return false
    return scroll.scrollTop < Math.max(0, scroll.scrollHeight - scroll.viewport.height)
  }

  // Content that shrinks under a reader at the top, like a collapsed group, scrolls nothing, so no scroll event
  // clears "Jump to latest".
  function contentResized() {
    if (awayFromBottom()) updateAwayFromBottom()
  }

  function updateAwayFromBottom() {
    const preserveWindow = revealingOlderRows || revealingNewerRows || !!ensureAllRowsPending || !!firstJump()
    if (isAwayFromBottom()) setHiddenRows((current) => current ?? hidden())
    if (awayTimer) clearTimeout(awayTimer)
    awayTimer = setTimeout(() => {
      awayTimer = undefined
      const scroll = activeScroll()
      if (!scroll) return
      const away = preserveWindow || isAwayFromBottom()
      setAwayFromBottom(away)
      if (!away) {
        if (!input.renderer.getSelection()) setHiddenRows(undefined)
        scroll.stickyScroll = true
      }
      saveScrollAnchor()
    })
  }

  function saveScrollAnchor(unmounting = false) {
    // Initial layout must not overwrite the saved position before synchronization restores it.
    if (!input.isRestored()) return
    const scroll = input.getScroll()
    if (!scroll) return
    const mounted = input.anchors.list()
    // Solid disposes child registrations before the route's cleanup. Keep the
    // last scroll-event anchor once those children have gone away.
    if (unmounting && !mounted.length) return
    if (!isAwayFromBottom()) {
      input.sessionTabs.setScrollAnchor(input.sessionID, undefined)
      return
    }
    let first: ScrollAnchor | undefined
    let anchor: ScrollAnchor | undefined
    for (const child of mounted) {
      const item = {
        target: child.target,
        screenY: child.node.y - scroll.viewport.y,
      }
      first ??= item
      const inset =
        item.target.type === "group" ||
        input.data.session.message.get(input.sessionID, item.target.ref.messageID)?.type === "assistant"
          ? 1
          : 0
      if (item.screenY <= inset && (!anchor || item.screenY > anchor.screenY)) anchor = item
    }
    anchor ??= first
    if (anchor) input.sessionTabs.setScrollAnchor(input.sessionID, anchor)
    else input.sessionTabs.setScrollAnchor(input.sessionID, undefined)
  }

  function restoreScrollPosition() {
    const scroll = input.getScroll()
    if (!scroll) return
    const anchor = input.sessionTabs.scrollAnchor(input.sessionID)
    const index = anchor ? input.rows.findIndex((row) => containsAnchor(row, anchor.target)) : -1
    if (!anchor || index === -1) {
      scroll.scrollTo(scroll.scrollHeight)
      setAwayFromBottom(false)
      return
    }
    setHiddenRows(rowsBefore(weights(), index, TRANSCRIPT_BACKFILL_CHUNK))
    const end = rowsAfter(weights(), index, TRANSCRIPT_BACKFILL_CHUNK)
    setVisibleRowsEnd(end === input.rows.length ? undefined : end)
    scroll.stickyScroll = false
    const restore = () =>
      afterLayout(() => {
        const boundary = input.anchors.get(anchor.target)
        if (!boundary) {
          input.sessionTabs.setScrollAnchor(input.sessionID, undefined)
          scroll.stickyScroll = true
          scroll.scrollTo(scroll.scrollHeight)
          setAwayFromBottom(false)
          return
        }
        const contentY = scroll.scrollTop + boundary.node.y - scroll.viewport.y
        const target = contentY - anchor.screenY
        const maximum = Math.max(0, scroll.scrollHeight - scroll.viewport.height)
        if (target > maximum && visibleEnd() < input.rows.length) {
          const next = rowsAfter(weights(), visibleEnd(), TRANSCRIPT_BACKFILL_CHUNK)
          setVisibleRowsEnd(next === input.rows.length ? undefined : next)
          restore()
          return
        }
        if (target > maximum) {
          setNavigationSlack(
            messageNavigationSlack({
              top: target,
              viewportHeight: scroll.viewport.height,
              scrollHeight: scroll.scrollHeight,
              currentSlack: scroll.getRenderable(NAVIGATION_SLACK_ID)?.height ?? 0,
            }),
          )
          restore()
          return
        }
        scroll.scrollTo(target)
        updateAwayFromBottom()
      })
    restore()
  }

  const alignMessage = (messageID: string, top: number) => {
    const scroll = input.getScroll()
    if (!scroll) return
    scroll.stickyScroll = false
    setNavigationMessage(messageID)
    updateAwayFromBottom()
    setNavigationSlack(
      messageNavigationSlack({
        top,
        viewportHeight: scroll.viewport.height,
        scrollHeight: scroll.scrollHeight,
        currentSlack: scroll.getRenderable(NAVIGATION_SLACK_ID)?.height ?? 0,
      }),
    )
    afterLayout(() => {
      if (navigationMessage() !== messageID) return
      scroll.scrollTo(top)
    })
  }

  const jumpToMessage = (messageID: string) =>
    ensureAllRows(() => {
      const scroll = input.getScroll()
      if (!scroll) return
      const child = input.anchors.forMessage(messageID)
      if (!child) return
      const y = scroll.scrollTop + child.node.y - scroll.viewport.y
      const message = input.data.session.message.get(input.routeSessionID(), messageID)
      alignMessage(messageID, Math.max(0, y - (message?.type === "assistant" ? 1 : 0)))
    })

  const scrollToMessage = (direction: "next" | "prev", dialog: ReturnType<typeof useDialog>, userOnly = false) =>
    ensureAllRows(() => {
      const scroll = input.getScroll()
      if (!scroll) return
      const target = findMessageBoundary({
        direction,
        children: input.anchors.messagePositions(),
        messages: input.data.session.message.list(input.routeSessionID()),
        scrollTop: scroll.scrollTop,
        viewportY: scroll.viewport.y,
        currentID: navigationMessage(),
        userOnly,
      })

      if (target) {
        jumpToMessage(target.id)
        dialog.clear()
        return
      }
      if (direction === "prev" && moreHistory(input.routeSessionID())) {
        prependHistory(0, () => scrollToMessage(direction, dialog, userOnly))
        return
      }
      dialog.clear()
    })

  function toBottom() {
    clearMessageNavigation()
    ensureAllRowsPending = undefined
    if (awayTimer) clearTimeout(awayTimer)
    awayTimer = undefined
    setAwayFromBottom(false)
    input.sessionTabs.setScrollAnchor(input.routeSessionID(), undefined)
    setHiddenRows(undefined)
    setVisibleRowsEnd(undefined)
    setTimeout(() => {
      const scroll = activeScroll()
      if (!scroll) return
      scroll.stickyScroll = true
      scroll.scrollTo(scroll.scrollHeight)
    }, 50)
  }

  function moveTranscript(delta: number) {
    clearMessageNavigation()
    if (delta < 0 && revealOlderRows(delta)) {
      input.dialog.clear()
      return
    }
    if (delta > 0 && revealNewerRows(delta)) {
      input.dialog.clear()
      return
    }
    input.getScroll()?.scrollBy(delta)
    updateAwayFromBottom()
    input.dialog.clear()
  }

  const cleanup = () => {
    if (awayTimer) clearTimeout(awayTimer)
    awayTimer = undefined
    prependHistory.cancel()
    firstJump()?.()
  }

  return {
    hiddenRows,
    setHiddenRows,
    visibleRowsEnd,
    setVisibleRowsEnd,
    hidden,
    visibleEnd,
    visibleRows,
    navigationMessage,
    navigationSlack,
    firstJump,
    setFirstJump,
    awayFromBottom,
    afterLayout,
    pinAbove,
    prependHistory,
    revealOlderRows,
    revealNewerRows,
    ensureAllRows,
    windowTranscript,
    isAwayFromBottom,
    contentResized,
    updateAwayFromBottom,
    saveScrollAnchor,
    restoreScrollPosition,
    clearMessageNavigation,
    alignMessage,
    scrollToMessage,
    jumpToMessage,
    toBottom,
    moveTranscript,
    isWindowPending: () => revealingOlderRows || revealingNewerRows || !!ensureAllRowsPending,
    cleanup,
  }
}
