import {
  canonicalizeManualTabOrder,
  nextManualGroupColor,
  nextManualGroupNumber,
  pruneEmptyManualGroups,
  type ComputedTabGroup,
  type TabGroupColor,
  type TabGroupsState,
} from "./tab-groups"
import {
  TAB_COMBINE_DWELL_MS,
  INITIAL_VERTICAL_DRAG_STATE,
  NONE,
  CLEAR_DWELL,
  SUPPRESS_CLICK,
  unchanged,
  sameIndicator,
  sameIntent,
  type MeasuredTopBlock,
  type VerticalDragGeometry,
  type VerticalDragSource,
  type VerticalDragIntent,
  type VerticalDragState,
  type VerticalDragEvent,
  type VerticalDragEffect,
  type VerticalDragTransition,
  type VerticalDragCommitResult,
} from "./tab-group-drag-types"
import { hitTestVerticalDrag } from "./tab-group-drag-hit-test"
export * from "./tab-group-drag-types"
export { hitTestVerticalDrag } from "./tab-group-drag-hit-test"

function computeClampedDragOffsetY(source: VerticalDragSource, geometry: VerticalDragGeometry, rawDeltaY: number) {
  if (source.kind === "group") {
    const block = geometry.blocks.find((item) => item.kind === "group" && item.groupKey === source.groupKey)

    if (!block) return rawDeltaY
    const firstTop = geometry.blocks[0]?.top ?? 0
    const lastBottom = geometry.blocks[geometry.blocks.length - 1]?.bottom ?? 0
    const minDelta = firstTop - block.top - 4
    const maxDelta = Math.max(0, lastBottom - block.bottom + 14)

    return Math.round(Math.max(minDelta, Math.min(maxDelta, rawDeltaY)))
  }

  const row = geometry.rows.find((item) => item.kind === "tab" && item.tabKey === source.tabKey)

  if (!row) return rawDeltaY
  const firstTop = geometry.rows[0]?.top ?? 0
  const lastBottom = geometry.rows[geometry.rows.length - 1]?.bottom ?? 0
  const minDelta = firstTop - row.top - 6
  const maxDelta = Math.max(0, lastBottom - row.bottom + 26)

  return Math.round(Math.max(minDelta, Math.min(maxDelta, rawDeltaY)))
}

function isArmedCombineLocked(
  armedKey: string | undefined,
  geometry: VerticalDragGeometry,
  x: number,
  contentY: number,
) {
  if (!armedKey || !geometry.freeform || x < geometry.listLeft + 12) return false
  const target = geometry.rows.find((row) => row.kind === "tab" && row.tabKey === armedKey)

  if (target?.kind !== "tab" || target.manualId) return false

  // Generous 60px lock-on hysteresis band once dwell has armed grouping, so finger release never slips out.
  return contentY >= target.tabTop - 16 && contentY <= target.tabBottom + 16
}

export function selectNeedsDragMeasurement(state: VerticalDragState, pointerId: number, x: number, y: number) {
  if (state.status !== "pending" || state.pointerId !== pointerId) return false
  const threshold = state.pointerType === "touch" ? 8 : 4

  return Math.hypot(x - state.startX, y - state.startY) >= threshold
}

export function transitionVerticalDrag(state: VerticalDragState, event: VerticalDragEvent): VerticalDragTransition {
  if (event.type === "cancel" || event.type === "disposed") {
    if (state.status === "idle") return unchanged(state)

    return {
      state: INITIAL_VERTICAL_DRAG_STATE,
      effects: state.status === "dragging" && state.dwellCandidateKey ? CLEAR_DWELL : NONE,
    }
  }

  if (event.type === "pointer.down") {
    return {
      state: {
        status: "pending",
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startX: event.x,
        startY: event.y,
        source: event.source,
      },
      effects: NONE,
    }
  }

  if (event.type === "dwell.elapsed") {
    if (state.status !== "dragging" || state.dwellAttempt !== event.attempt || !state.dwellCandidateKey) {
      return unchanged(state)
    }

    const armed = state.dwellCandidateKey
    const hit = hitTestVerticalDrag(state.source, state.geometry, state.currentX, state.contentY, armed)

    return {
      state: {
        ...state,
        dwellCandidateKey: undefined,
        armedCombineKey: armed,
        indicator: hit.indicator,
        intent: hit.intent,
        shifts: hit.shifts,
      },
      effects: NONE,
    }
  }

  if (event.type === "pointer.move") {
    if (state.status === "pending" && state.pointerId === event.pointerId) {
      if (!selectNeedsDragMeasurement(state, event.pointerId, event.x, event.y) || !event.geometry) {
        return unchanged(state)
      }

      const hit = hitTestVerticalDrag(state.source, event.geometry, event.x, event.contentY, undefined)
      const dragOffsetY = computeClampedDragOffsetY(state.source, event.geometry, event.y - state.startY)
      const attempt = hit.dwellCandidateKey ? 1 : 0

      const effects: VerticalDragEffect[] = hit.dwellCandidateKey
        ? [
            { type: "capture-pointer", pointerId: state.pointerId },
            { type: "dwell.start", attempt, delayMs: TAB_COMBINE_DWELL_MS },
          ]
        : [{ type: "capture-pointer", pointerId: state.pointerId }]

      return {
        state: {
          status: "dragging",
          pointerId: state.pointerId,
          startX: state.startX,
          startY: state.startY,
          currentX: event.x,
          currentY: event.y,
          contentY: event.contentY,
          dragOffsetY,
          source: state.source,
          geometry: event.geometry,
          dwellAttempt: attempt,
          dwellCandidateKey: hit.dwellCandidateKey,
          armedCombineKey: undefined,
          indicator: hit.indicator,
          intent: hit.intent,
          shifts: hit.shifts,
        },
        effects,
      }
    }

    if (state.status === "dragging" && state.pointerId === event.pointerId) {
      const nextArmed = isArmedCombineLocked(state.armedCombineKey, state.geometry, event.x, event.contentY)
        ? state.armedCombineKey
        : undefined

      const hit = hitTestVerticalDrag(state.source, state.geometry, event.x, event.contentY, nextArmed)
      const dragOffsetY = computeClampedDragOffsetY(state.source, state.geometry, event.y - state.startY)
      const unchangedHit = sameIndicator(state.indicator, hit.indicator) && sameIntent(state.intent, hit.intent)
      const sameCandidate = state.dwellCandidateKey === hit.dwellCandidateKey

      if (
        state.currentX === event.x &&
        state.currentY === event.y &&
        state.contentY === event.contentY &&
        state.dragOffsetY === dragOffsetY &&
        state.armedCombineKey === nextArmed &&
        sameCandidate &&
        unchangedHit
      ) {
        return unchanged(state)
      }

      const nextAttempt = sameCandidate ? state.dwellAttempt : state.dwellAttempt + 1

      const effects: readonly VerticalDragEffect[] = sameCandidate
        ? NONE
        : hit.dwellCandidateKey
          ? [{ type: "dwell.start", attempt: nextAttempt, delayMs: TAB_COMBINE_DWELL_MS }]
          : state.dwellCandidateKey
            ? CLEAR_DWELL
            : NONE

      return {
        state: {
          ...state,
          currentX: event.x,
          currentY: event.y,
          contentY: event.contentY,
          dragOffsetY,
          dwellAttempt: nextAttempt,
          dwellCandidateKey: hit.dwellCandidateKey,
          armedCombineKey: nextArmed,
          indicator: unchangedHit ? state.indicator : hit.indicator,
          intent: unchangedHit ? state.intent : hit.intent,
          shifts: unchangedHit ? state.shifts : hit.shifts,
        },
        effects,
      }
    }

    return unchanged(state)
  }

  if (event.type === "scroll.changed") {
    if (state.status !== "dragging") return unchanged(state)

    const nextArmed = isArmedCombineLocked(state.armedCombineKey, state.geometry, state.currentX, event.contentY)
      ? state.armedCombineKey
      : undefined

    const hit = hitTestVerticalDrag(state.source, state.geometry, state.currentX, event.contentY, nextArmed)
    const sameCandidate = state.dwellCandidateKey === hit.dwellCandidateKey

    if (
      state.contentY === event.contentY &&
      state.armedCombineKey === nextArmed &&
      sameCandidate &&
      sameIndicator(state.indicator, hit.indicator) &&
      sameIntent(state.intent, hit.intent)
    ) {
      return unchanged(state)
    }

    const nextAttempt = sameCandidate ? state.dwellAttempt : state.dwellAttempt + 1

    const effects: readonly VerticalDragEffect[] = sameCandidate
      ? NONE
      : hit.dwellCandidateKey
        ? [{ type: "dwell.start", attempt: nextAttempt, delayMs: TAB_COMBINE_DWELL_MS }]
        : state.dwellCandidateKey
          ? CLEAR_DWELL
          : NONE

    return {
      state: {
        ...state,
        contentY: event.contentY,
        dwellAttempt: nextAttempt,
        dwellCandidateKey: hit.dwellCandidateKey,
        armedCombineKey: nextArmed,
        indicator: hit.indicator,
        intent: hit.intent,
        shifts: hit.shifts,
      },
      effects,
    }
  }

  if (event.type === "pointer.up") {
    if (state.status === "idle" || state.pointerId !== event.pointerId) return unchanged(state)

    if (state.status === "dragging") {
      const effects: VerticalDragEffect[] = []

      if (state.dwellCandidateKey) effects.push({ type: "dwell.clear" })
      effects.push({ type: "suppress-click" })

      if (state.intent) {
        effects.push({ type: "commit", blocks: state.geometry.blocks, intent: state.intent })
      }

      return {
        state: INITIAL_VERTICAL_DRAG_STATE,
        effects: effects.length === 1 && effects[0]?.type === "suppress-click" ? SUPPRESS_CLICK : effects,
      }
    }

    return { state: INITIAL_VERTICAL_DRAG_STATE, effects: NONE }
  }

  return unchanged(state)
}

export function selectIsDraggingStrip(state: VerticalDragState) {
  return state.status === "dragging"
}

export function selectDraggingTabKey(state: VerticalDragState) {
  return state.status === "dragging" && state.source.kind === "tab" ? state.source.tabKey : undefined
}

export function selectDraggingGroupKey(state: VerticalDragState) {
  return state.status === "dragging" && state.source.kind === "group" ? state.source.groupKey : undefined
}

export function selectDraggedOffsetY(state: VerticalDragState) {
  return state.status === "dragging" ? state.dragOffsetY : 0
}

export function selectDraggedLaneShift(state: VerticalDragState) {
  return state.status === "dragging" ? state.shifts.laneShift : undefined
}

export function selectTabShiftY(state: VerticalDragState, tabKey: string) {
  return state.status === "dragging" ? (state.shifts.tabShiftY[tabKey] ?? 0) : 0
}

export function selectGroupShiftY(state: VerticalDragState, groupKey: string) {
  return state.status === "dragging" ? (state.shifts.groupShiftY[groupKey] ?? 0) : 0
}

export function selectHeaderShiftY(state: VerticalDragState, groupKey: string) {
  return state.status === "dragging" ? (state.shifts.headerShiftY[groupKey] ?? 0) : 0
}

export function selectGroupRailAdjustment(state: VerticalDragState, groupKey: string) {
  return state.status === "dragging" ? state.shifts.railByGroup[groupKey] : undefined
}

export function selectCombineOfTab(
  state: VerticalDragState,
  tabKey: string,
): { readonly color: TabGroupColor; readonly sourceOrder: "before" | "after" } | undefined {
  if (state.status !== "dragging" || state.indicator?.kind !== "combine-tab") return undefined

  return state.indicator.tabKey === tabKey
    ? { color: state.indicator.color, sourceOrder: state.indicator.sourceOrder }
    : undefined
}

export function selectJoinGroupKey(state: VerticalDragState) {
  if (state.status !== "dragging" || state.indicator?.kind !== "join-group") return undefined

  return state.indicator.groupKey
}

export function selectDropInsideGroupKey(state: VerticalDragState) {
  if (state.status !== "dragging" || state.indicator?.kind !== "line" || !state.indicator.indented) return undefined

  return state.indicator.groupKey
}

export function applyVerticalDragCommit(input: {
  allTabKeys: readonly string[]
  groups: readonly ComputedTabGroup[] | undefined
  blocks: readonly MeasuredTopBlock[]
  state: TabGroupsState
  intent: VerticalDragIntent
  createGroupId: () => string
  createGroupName: (number: number) => string
}): VerticalDragCommitResult {
  const { allTabKeys, blocks, state, intent } = input
  let nextMode = state.mode
  const nextCollapsed = { ...state.collapsed }
  let nextManualGroups = [...state.manualGroups]
  const nextAssignments = { ...state.manualAssignments }
  let nextGroupOrder = [...(state.groupOrder ?? [])]
  let nextTabKeys = [...allTabKeys]

  if (intent.type === "move-group") {
    const fromIdx = blocks.findIndex((block) => block.kind === "group" && block.groupKey === intent.groupKey)

    if (fromIdx !== -1) {
      const targetIdx = intent.beforeBlockIndex > fromIdx ? intent.beforeBlockIndex - 1 : intent.beforeBlockIndex
      const copy = [...blocks]
      const [moved] = copy.splice(fromIdx, 1)

      if (moved) {
        copy.splice(Math.max(0, Math.min(targetIdx, copy.length)), 0, moved)
        const orderedFromBlocks = copy.flatMap((block) => (block.kind === "group" ? block.tabKeys : [block.tabKey]))
        const seen = new Set(orderedFromBlocks)
        nextTabKeys = [...orderedFromBlocks, ...allTabKeys.filter((key) => !seen.has(key))]
        nextGroupOrder = copy.flatMap((block) => (block.kind === "group" ? [block.groupKey] : []))

        if (nextManualGroups.length > 1) {
          const manualRank = new Map(
            nextGroupOrder
              .flatMap((key) => (key.startsWith("manual:") ? [key.slice("manual:".length)] : []))
              .map((id, idx) => [id, idx]),
          )

          nextManualGroups.sort((a, b) => (manualRank.get(a.id) ?? 999) - (manualRank.get(b.id) ?? 999))
        }
      }
    }

    return {
      tabKeys: nextTabKeys,
      mode: nextMode,
      groupOrder: nextGroupOrder,
      collapsed: nextCollapsed,
      manualGroups: nextManualGroups,
      manualAssignments: nextAssignments,
    }
  }

  if (intent.type === "combine-tabs") {
    nextMode = "none"
    const id = input.createGroupId()
    const color = nextManualGroupColor(nextManualGroups)
    const number = nextManualGroupNumber(nextManualGroups, input.createGroupName)
    const name = input.createGroupName(number)
    nextManualGroups.push({ id, name, color })
    nextAssignments[intent.targetTabKey] = id
    nextAssignments[intent.sourceTabKey] = id
    nextTabKeys = placeKeyRelativeTo(allTabKeys, intent.sourceTabKey, intent.targetTabKey, intent.sourceOrder)
    nextManualGroups = pruneEmptyManualGroups(nextManualGroups, nextAssignments)
    nextTabKeys = canonicalizeManualTabOrder(
      nextTabKeys,
      nextAssignments,
      intent.sourceOrder === "before" ? intent.sourceTabKey : intent.targetTabKey,
    )

    return {
      tabKeys: nextTabKeys,
      mode: nextMode,
      groupOrder: nextGroupOrder,
      collapsed: nextCollapsed,
      manualGroups: nextManualGroups,
      manualAssignments: nextAssignments,
    }
  }

  if (intent.type === "join-group") {
    nextMode = "none"
    nextAssignments[intent.tabKey] = intent.manualId
    nextCollapsed[`manual:${intent.manualId}`] = false

    const groupMembers = allTabKeys.filter((key) => key !== intent.tabKey && nextAssignments[key] === intent.manualId)

    const anchor = intent.prepend ? groupMembers[0] : groupMembers[groupMembers.length - 1]

    if (anchor) {
      nextTabKeys = placeKeyRelativeTo(allTabKeys, intent.tabKey, anchor, intent.prepend ? "before" : "after")
    }

    nextManualGroups = pruneEmptyManualGroups(nextManualGroups, nextAssignments)
    nextTabKeys = canonicalizeManualTabOrder(nextTabKeys, nextAssignments, intent.prepend ? intent.tabKey : undefined)

    return {
      tabKeys: nextTabKeys,
      mode: nextMode,
      groupOrder: nextGroupOrder,
      collapsed: nextCollapsed,
      manualGroups: nextManualGroups,
      manualAssignments: nextAssignments,
    }
  }

  if (state.mode === "none" || nextManualGroups.length > 0 || intent.targetManualId !== undefined) {
    if (intent.targetManualId) {
      nextMode = "none"
      nextAssignments[intent.tabKey] = intent.targetManualId
    }

    if (!intent.targetManualId && nextAssignments[intent.tabKey]) {
      delete nextAssignments[intent.tabKey]
    }

    nextManualGroups = pruneEmptyManualGroups(nextManualGroups, nextAssignments)
  }

  if (intent.anchorTabKey) {
    nextTabKeys = placeKeyRelativeTo(allTabKeys, intent.tabKey, intent.anchorTabKey, intent.position)
  }

  if (nextMode === "none" && nextManualGroups.length > 0) {
    nextTabKeys = canonicalizeManualTabOrder(nextTabKeys, nextAssignments, intent.tabKey)
  }

  return {
    tabKeys: nextTabKeys,
    mode: nextMode,
    groupOrder: nextGroupOrder,
    collapsed: nextCollapsed,
    manualGroups: nextManualGroups,
    manualAssignments: nextAssignments,
  }
}

function placeKeyRelativeTo(
  keys: readonly string[],
  movedKey: string,
  anchorKey: string,
  position: "before" | "after",
): string[] {
  if (movedKey === anchorKey) return [...keys]
  const without = keys.filter((key) => key !== movedKey)
  const anchorIdx = without.indexOf(anchorKey)

  if (anchorIdx === -1) return [...keys]
  const insertAt = position === "before" ? anchorIdx : anchorIdx + 1
  const out = [...without]
  out.splice(insertAt, 0, movedKey)

  return out
}
