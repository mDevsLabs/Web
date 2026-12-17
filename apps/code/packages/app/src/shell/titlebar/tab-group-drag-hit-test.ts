import type { TabGroupColor } from "./tab-groups"
import {
  EMPTY_SHIFTS,
  type MeasuredStripRow,
  type MeasuredTopBlock,
  type VerticalDragGeometry,
  type VerticalDragHit,
  type VerticalDragIndicator,
  type VerticalDragRailAdjustment,
  type VerticalDragIntent,
  type VerticalDragSource,
} from "./tab-group-drag-types"

export function hitTestVerticalDrag(
  source: VerticalDragSource,
  geometry: VerticalDragGeometry,
  x: number,
  contentY: number,
  armedCombineKey: string | undefined,
): VerticalDragHit {
  if (source.kind === "group") {
    return hitTestGroupMove(source.groupKey, geometry.blocks, contentY)
  }

  const raw = geometry.freeform
    ? hitTestFreeformTabMove(source, geometry, x, contentY, armedCombineKey)
    : hitTestIntraGroupTabMove(source, geometry.rows, contentY)

  return attachTabSlideShifts(source, geometry, raw.indicator, raw.intent, raw.dwellCandidateKey)
}

function hitTestGroupMove(groupKey: string, blocks: readonly MeasuredTopBlock[], y: number): VerticalDragHit {
  if (blocks.length <= 1) {
    return { indicator: undefined, intent: undefined, shifts: EMPTY_SHIFTS, dwellCandidateKey: undefined }
  }

  const selfIndex = blocks.findIndex((block) => block.kind === "group" && block.groupKey === groupKey)

  if (selfIndex === -1) {
    return { indicator: undefined, intent: undefined, shifts: EMPTY_SHIFTS, dwellCandidateKey: undefined }
  }

  let beforeIndex = blocks.length

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]!
    const height = Math.max(1, block.bottom - block.top)
    const pivot = i < selfIndex ? (block.top + block.bottom) / 2 : block.top + Math.min(height * 0.5, 36)

    if (y < pivot) {
      beforeIndex = i
      break
    }
  }

  if (beforeIndex === selfIndex || beforeIndex === selfIndex + 1) {
    return { indicator: undefined, intent: undefined, shifts: EMPTY_SHIFTS, dwellCandidateKey: undefined }
  }

  const selfBlock = blocks[selfIndex]!

  const groupStride =
    selfIndex < blocks.length - 1
      ? blocks[selfIndex + 1]!.top - selfBlock.top
      : selfIndex > 0
        ? selfBlock.bottom - blocks[selfIndex - 1]!.bottom
        : selfBlock.bottom - selfBlock.top + 5

  const groupShiftY: Record<string, number> = {}
  const tabShiftY: Record<string, number> = {}

  if (beforeIndex < selfIndex) {
    for (let i = beforeIndex; i < selfIndex; i++) {
      const b = blocks[i]!

      if (b.kind === "group") groupShiftY[b.groupKey] = groupStride

      if (b.kind === "tab") tabShiftY[b.tabKey] = groupStride
    }
  }

  if (beforeIndex > selfIndex + 1) {
    for (let i = selfIndex + 1; i < beforeIndex; i++) {
      const b = blocks[i]!

      if (b.kind === "group") groupShiftY[b.groupKey] = -groupStride

      if (b.kind === "tab") tabShiftY[b.tabKey] = -groupStride
    }
  }

  const lineY =
    beforeIndex === 0
      ? Math.max(3, blocks[0]!.top - 2)
      : beforeIndex >= blocks.length
        ? blocks[blocks.length - 1]!.bottom + 3
        : (blocks[beforeIndex - 1]!.bottom + blocks[beforeIndex]!.top) / 2

  const visualY = beforeIndex < selfIndex ? lineY : Math.max(3, blocks[beforeIndex - 1]!.bottom - groupStride + 2.5)

  return {
    indicator: { kind: "line", y: lineY, visualY, indented: false, groupKey: undefined, color: undefined },
    intent: { type: "move-group", groupKey, beforeBlockIndex: beforeIndex },
    dwellCandidateKey: undefined,
    shifts: {
      tabShiftY,
      groupShiftY,
      headerShiftY: EMPTY_SHIFTS.headerShiftY,
      railByGroup: EMPTY_SHIFTS.railByGroup,
      laneShift: undefined,
    },
  }
}

type RawTabHit = {
  readonly indicator: VerticalDragIndicator | undefined
  readonly intent: VerticalDragIntent | undefined
  readonly dwellCandidateKey?: string
}

function attachTabSlideShifts(
  source: Extract<VerticalDragSource, { kind: "tab" }>,
  geometry: VerticalDragGeometry,
  indicator: VerticalDragIndicator | undefined,
  intent: VerticalDragIntent | undefined,
  dwellCandidateKey: string | undefined,
): VerticalDragHit {
  if (!indicator || !intent) {
    return { indicator: undefined, intent: undefined, shifts: EMPTY_SHIFTS, dwellCandidateKey }
  }

  const rows = geometry.rows
  const selfRowIdx = rows.findIndex((row) => row.kind === "tab" && row.tabKey === source.tabKey)

  if (selfRowIdx === -1) {
    return { indicator, intent, shifts: EMPTY_SHIFTS, dwellCandidateKey }
  }

  const sourceRow = rows[selfRowIdx]!
  const prevRow = rows[selfRowIdx - 1]
  const nextRow = rows[selfRowIdx + 1]

  const tabStride =
    nextRow?.kind === "tab" && sourceRow.kind === "tab" && nextRow.groupKey === sourceRow.groupKey
      ? nextRow.top - sourceRow.top
      : prevRow?.kind === "tab" && sourceRow.kind === "tab" && prevRow.groupKey === sourceRow.groupKey
        ? sourceRow.bottom - prevRow.bottom
        : sourceRow.bottom - sourceRow.top + (source.groupKey ? 2 : 3)

  const sourceIndented = source.groupKey !== undefined

  if (indicator.kind === "combine-tab" || indicator.kind === "join-group") {
    const laneShift = sourceIndented ? undefined : "in"
    const tabShiftY: Record<string, number> = {}
    const headerShiftY: Record<string, number> = {}

    const targetRow =
      indicator.kind === "combine-tab"
        ? rows.find((r) => r.kind === "tab" && r.tabKey === indicator.tabKey)
        : rows.find((r) => r.kind === "header" && r.groupKey === indicator.groupKey)

    if (targetRow) {
      const sCenter = (sourceRow.top + sourceRow.bottom) / 2

      // Open the slot on the side the dragged tab arrived from (`before` target when dragging up, `after` target when
      // dragging down) so the target row slides out of the cursor's way and the two tab labels never overlap.
      const slotBoundaryY =
        indicator.kind === "combine-tab" && indicator.sourceOrder === "before"
          ? targetRow.top - 0.5
          : targetRow.bottom + 0.5

      rows.forEach((row) => {
        if (row.kind === "tab" && row.tabKey === source.tabKey) return
        const rCenter = (row.top + row.bottom) / 2

        const shift =
          slotBoundaryY < sCenter
            ? slotBoundaryY < rCenter && rCenter < sCenter
              ? tabStride
              : 0
            : sCenter < rCenter && rCenter < slotBoundaryY
              ? -tabStride
              : 0

        if (shift === 0) return

        if (row.kind === "header") headerShiftY[row.groupKey] = shift

        if (row.kind === "tab") tabShiftY[row.tabKey] = shift
      })
    }

    return {
      indicator,
      intent,
      dwellCandidateKey,
      shifts: {
        tabShiftY,
        groupShiftY: EMPTY_SHIFTS.groupShiftY,
        headerShiftY,
        railByGroup: EMPTY_SHIFTS.railByGroup,
        laneShift,
      },
    }
  }

  const sCenter = (sourceRow.top + sourceRow.bottom) / 2
  const rawY = indicator.y
  const tabShiftY: Record<string, number> = {}
  const headerShiftY: Record<string, number> = {}

  rows.forEach((row) => {
    if (row.kind === "tab" && row.tabKey === source.tabKey) return
    const rCenter = (row.top + row.bottom) / 2

    const shift =
      rawY < sCenter
        ? rawY < rCenter && rCenter < sCenter
          ? tabStride
          : 0
        : sCenter < rCenter && rCenter < rawY
          ? -tabStride
          : 0

    if (shift === 0) return

    if (row.kind === "header") headerShiftY[row.groupKey] = shift

    if (row.kind === "tab") tabShiftY[row.tabKey] = shift
  })

  const visualY = Math.max(3, rawY < sCenter ? rawY + tabStride * 0.5 : rawY - tabStride * 0.5)

  const railByGroup: Record<string, VerticalDragRailAdjustment> = {}
  const groupOrigBounds = new Map<string, { top: number; bottom: number }>()
  const groupShiftedBounds = new Map<string, { top: number; bottom: number }>()

  rows.forEach((row) => {
    if (row.kind !== "tab" || !row.groupKey) return
    const gk = row.groupKey
    const orig = groupOrigBounds.get(gk)
    groupOrigBounds.set(gk, {
      top: orig ? Math.min(orig.top, row.top) : row.top,
      bottom: orig ? Math.max(orig.bottom, row.bottom) : row.bottom,
    })

    if (row.tabKey === source.tabKey) return
    const dy = tabShiftY[row.tabKey] ?? 0
    const cur = groupShiftedBounds.get(gk)
    groupShiftedBounds.set(gk, {
      top: cur ? Math.min(cur.top, row.top + dy) : row.top + dy,
      bottom: cur ? Math.max(cur.bottom, row.bottom + dy) : row.bottom + dy,
    })
  })

  if (indicator.indented && indicator.groupKey) {
    const gk = indicator.groupKey
    const cur = groupShiftedBounds.get(gk)
    const slotTop = visualY - 14
    const slotBottom = visualY + 14
    groupShiftedBounds.set(gk, {
      top: cur ? Math.min(cur.top, slotTop) : slotTop,
      bottom: cur ? Math.max(cur.bottom, slotBottom) : slotBottom,
    })
  }

  groupOrigBounds.forEach((orig, gk) => {
    const shifted = groupShiftedBounds.get(gk)

    if (!shifted) {
      railByGroup[gk] = { top: 0, bottom: 0, empty: true }

      return
    }

    const dTop = Math.round(shifted.top - orig.top)
    const dBottom = Math.round(shifted.bottom - orig.bottom)

    if (dTop !== 0 || dBottom !== 0) {
      railByGroup[gk] = { top: dTop, bottom: dBottom, empty: false }
    }
  })

  const laneShift = indicator.indented === sourceIndented ? undefined : indicator.indented ? "in" : "out"

  return {
    indicator: { ...indicator, visualY },
    intent,
    dwellCandidateKey,
    shifts: {
      tabShiftY,
      groupShiftY: EMPTY_SHIFTS.groupShiftY,
      headerShiftY,
      railByGroup,
      laneShift,
    },
  }
}

function hitTestIntraGroupTabMove(
  source: Extract<VerticalDragSource, { kind: "tab" }>,
  rows: readonly MeasuredStripRow[],
  y: number,
): RawTabHit {
  const peers = rows.flatMap((row) => (row.kind === "tab" && row.groupKey === source.groupKey ? [row] : []))

  if (peers.length <= 1) return { indicator: undefined, intent: undefined }

  const selfIdx = peers.findIndex((row) => row.tabKey === source.tabKey)

  if (selfIdx === -1) return { indicator: undefined, intent: undefined }

  let insertIdx = peers.length

  for (let i = 0; i < peers.length; i++) {
    const mid = (peers[i]!.tabTop + peers[i]!.tabBottom) / 2

    if (y < mid) {
      insertIdx = i
      break
    }
  }

  if (insertIdx === selfIdx || insertIdx === selfIdx + 1) {
    return { indicator: undefined, intent: undefined }
  }

  const color = peers[0]?.color
  const indented = !!source.groupKey

  if (insertIdx === 0) {
    const rawY = Math.max(3, peers[0]!.top - 1.5)

    return {
      indicator: {
        kind: "line",
        y: rawY,
        visualY: rawY,
        indented,
        groupKey: source.groupKey,
        color,
      },
      intent: {
        type: "place-tab",
        tabKey: source.tabKey,
        targetManualId: source.manualId,
        anchorTabKey: peers[0]!.tabKey,
        position: "before",
      },
    }
  }

  if (insertIdx >= peers.length) {
    const last = peers[peers.length - 1]!
    const rawY = last.bottom + 1.5

    return {
      indicator: {
        kind: "line",
        y: rawY,
        visualY: rawY,
        indented,
        groupKey: source.groupKey,
        color,
      },
      intent: {
        type: "place-tab",
        tabKey: source.tabKey,
        targetManualId: source.manualId,
        anchorTabKey: last.tabKey,
        position: "after",
      },
    }
  }

  const prev = peers[insertIdx - 1]!
  const next = peers[insertIdx]!
  const rawY = (prev.bottom + next.top) / 2

  return {
    indicator: {
      kind: "line",
      y: rawY,
      visualY: rawY,
      indented,
      groupKey: source.groupKey,
      color,
    },
    intent: {
      type: "place-tab",
      tabKey: source.tabKey,
      targetManualId: source.manualId,
      anchorTabKey: next.tabKey,
      position: "before",
    },
  }
}

function seamBeforeRow(rows: readonly MeasuredStripRow[], index: number) {
  if (index <= 0) return Math.max(3, rows[0]!.top - 2)

  return (rows[index - 1]!.bottom + rows[index]!.top) / 2
}

function seamAfterRow(rows: readonly MeasuredStripRow[], index: number) {
  if (index >= rows.length - 1) return rows[rows.length - 1]!.bottom + 4

  return (rows[index]!.bottom + rows[index + 1]!.top) / 2
}

function hitTestFreeformTabMove(
  source: Extract<VerticalDragSource, { kind: "tab" }>,
  geometry: VerticalDragGeometry,
  x: number,
  y: number,
  armedCombineKey: string | undefined,
): RawTabHit {
  const rows = geometry.rows

  if (rows.length === 0) return { indicator: undefined, intent: undefined }

  const outdentLane = x < geometry.listLeft + 12
  const sourceRow = rows.find((row) => row.kind === "tab" && row.tabKey === source.tabKey)
  const sourceCenterY = sourceRow ? (sourceRow.top + sourceRow.bottom) / 2 : y

  if (armedCombineKey && !outdentLane) {
    const armedRow = rows.find((row) => row.kind === "tab" && row.tabKey === armedCombineKey)

    if (armedRow && armedRow.kind === "tab" && !armedRow.manualId && armedRow.tabKey !== source.tabKey) {
      const sourceOrder: "before" | "after" = armedRow.top < sourceCenterY ? "before" : "after"

      return {
        indicator: {
          kind: "combine-tab",
          tabKey: armedRow.tabKey,
          color: geometry.nextGroupColor,
          sourceOrder,
        },
        intent: {
          type: "combine-tabs",
          sourceTabKey: source.tabKey,
          targetTabKey: armedRow.tabKey,
          sourceOrder,
        },
      }
    }
  }

  const makePlace = (
    lineY: number,
    targetManualId: string | undefined,
    groupKey: string | undefined,
    color: TabGroupColor | undefined,
    anchorTabKey: string | undefined,
    position: "before" | "after",
    dwellCandidateKey?: string,
  ): RawTabHit => {
    if (isNoOpTabPlacement(source, rows, targetManualId, anchorTabKey, position)) {
      return { indicator: undefined, intent: undefined, dwellCandidateKey }
    }

    const indented = targetManualId !== undefined
    const clampedY = Math.max(3, lineY)

    return {
      indicator: {
        kind: "line",
        y: clampedY,
        visualY: clampedY,
        indented,
        groupKey: indented ? groupKey : undefined,
        color: indented ? color : undefined,
      },
      intent: {
        type: "place-tab",
        tabKey: source.tabKey,
        targetManualId,
        anchorTabKey,
        position,
      },
      dwellCandidateKey,
    }
  }

  const first = rows[0]!

  if (y < first.top) {
    const firstAnchor = first.kind === "tab" ? first.tabKey : first.firstTabKey

    return makePlace(seamBeforeRow(rows, 0), undefined, undefined, undefined, firstAnchor, "before")
  }

  const last = rows[rows.length - 1]!

  if (y > last.bottom) {
    const lastAnchor = last.kind === "tab" ? last.tabKey : last.lastTabKey

    return makePlace(seamAfterRow(rows, rows.length - 1), undefined, undefined, undefined, lastAnchor, "after")
  }

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!

    if (y >= row.top && y <= row.bottom) {
      const height = Math.max(1, row.bottom - row.top)

      if (row.kind === "header") {
        if (y < row.top + height * 0.22) {
          return makePlace(seamBeforeRow(rows, i), undefined, undefined, undefined, row.firstTabKey, "before")
        }

        if (row.collapsed && y > row.bottom - height * 0.22) {
          return makePlace(seamAfterRow(rows, i), undefined, undefined, undefined, row.lastTabKey, "after")
        }

        if (!row.manualId) return { indicator: undefined, intent: undefined }

        if (source.manualId === row.manualId) {
          const next = rows[i + 1]

          const insideTopY =
            next?.kind === "tab" && next.groupKey === row.groupKey ? (row.bottom + next.top) / 2 : row.bottom + 1.5

          return makePlace(insideTopY, row.manualId, row.groupKey, row.color, row.firstTabKey, "before")
        }

        return {
          indicator: { kind: "join-group", groupKey: row.groupKey, color: row.color },
          intent: {
            type: "join-group",
            tabKey: source.tabKey,
            groupKey: row.groupKey,
            manualId: row.manualId,
            prepend: !row.collapsed,
          },
        }
      }

      if (row.tabKey === source.tabKey) {
        if (row.manualId && outdentLane) {
          const lastIdx = findLastTabIndexInGroup(rows, row.manualId)
          const groupLast = lastIdx !== -1 ? rows[lastIdx] : undefined

          return makePlace(
            seamAfterRow(rows, lastIdx !== -1 ? lastIdx : i),
            undefined,
            undefined,
            undefined,
            groupLast?.kind === "tab" ? groupLast.tabKey : row.tabKey,
            "after",
          )
        }

        return { indicator: undefined, intent: undefined }
      }

      if (row.manualId) {
        if (outdentLane) {
          const lastIdx = findLastTabIndexInGroup(rows, row.manualId)
          const groupLast = lastIdx !== -1 ? rows[lastIdx] : undefined

          return makePlace(
            seamAfterRow(rows, lastIdx !== -1 ? lastIdx : i),
            undefined,
            undefined,
            undefined,
            groupLast?.kind === "tab" ? groupLast.tabKey : row.tabKey,
            "after",
          )
        }

        const mid = (row.tabTop + row.tabBottom) / 2

        if (y < mid) {
          return makePlace(seamBeforeRow(rows, i), row.manualId, row.groupKey, row.color, row.tabKey, "before")
        }

        const afterY = row.isLastInGroup ? row.bottom + 1.5 : seamAfterRow(rows, i)

        return makePlace(afterY, row.manualId, row.groupKey, row.color, row.tabKey, "after")
      }

      // Ungrouped peer tab: keep 79% of the row stationary so holding anywhere on the row for 220ms easily arms grouping,
      // while crossing the far 6px edge flips the row immediately for fast dev-style reordering.
      const draggingUp = row.top < sourceCenterY
      const candidate = outdentLane ? undefined : row.tabKey

      if (draggingUp) {
        if (y < row.tabTop + 6) {
          return makePlace(seamBeforeRow(rows, i), undefined, undefined, undefined, row.tabKey, "before")
        }

        return makePlace(seamAfterRow(rows, i), undefined, undefined, undefined, row.tabKey, "after", candidate)
      }

      if (y > row.tabBottom - 6) {
        return makePlace(seamAfterRow(rows, i), undefined, undefined, undefined, row.tabKey, "after")
      }

      return makePlace(seamBeforeRow(rows, i), undefined, undefined, undefined, row.tabKey, "before", candidate)
    }

    const next = rows[i + 1]

    if (next && y > row.bottom && y < next.top) {
      const midGap = (row.bottom + next.top) / 2

      if (row.kind === "header" && next.kind === "tab" && next.groupKey === row.groupKey && row.manualId) {
        return makePlace(midGap, row.manualId, row.groupKey, row.color, next.tabKey, "before")
      }

      if (row.kind === "tab" && next.kind === "tab" && row.manualId && row.manualId === next.manualId) {
        if (outdentLane) {
          const lastIdx = findLastTabIndexInGroup(rows, row.manualId)
          const groupLast = lastIdx !== -1 ? rows[lastIdx] : undefined

          return makePlace(
            seamAfterRow(rows, lastIdx !== -1 ? lastIdx : i),
            undefined,
            undefined,
            undefined,
            groupLast?.kind === "tab" ? groupLast.tabKey : row.tabKey,
            "after",
          )
        }

        return makePlace(midGap, row.manualId, row.groupKey, row.color, next.tabKey, "before")
      }

      const nextAnchor = next.kind === "tab" ? next.tabKey : next.firstTabKey

      if (nextAnchor) {
        return makePlace(midGap, undefined, undefined, undefined, nextAnchor, "before")
      }

      if (row.kind === "tab") {
        return makePlace(midGap, undefined, undefined, undefined, row.tabKey, "after")
      }
    }
  }

  return { indicator: undefined, intent: undefined }
}

function findLastTabIndexInGroup(rows: readonly MeasuredStripRow[], manualId: string) {
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]!

    if (row.kind === "tab" && row.manualId === manualId) return i
  }

  return -1
}

function isNoOpTabPlacement(
  source: Extract<VerticalDragSource, { kind: "tab" }>,
  rows: readonly MeasuredStripRow[],
  targetManualId: string | undefined,
  anchorTabKey: string | undefined,
  position: "before" | "after",
) {
  if (source.manualId !== targetManualId) return false

  if (anchorTabKey === source.tabKey) return true

  const tabRows = rows.flatMap((row) => (row.kind === "tab" ? [row] : []))
  const selfIndex = tabRows.findIndex((row) => row.tabKey === source.tabKey)

  if (selfIndex === -1) return false

  if (position === "before") {
    const nextRow = tabRows[selfIndex + 1]

    return !!nextRow && nextRow.tabKey === anchorTabKey && nextRow.manualId === targetManualId
  }

  const prevRow = tabRows[selfIndex - 1]

  return !!prevRow && prevRow.tabKey === anchorTabKey && prevRow.manualId === targetManualId
}
