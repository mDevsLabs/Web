import { type ManualTabGroup, type TabGroupColor, type TabGroupsState } from "./tab-groups"

export const TAB_COMBINE_DWELL_MS = 220

export type MeasuredTopBlock =
  | {
      readonly kind: "group"
      readonly groupKey: string
      readonly manualId: string | undefined
      readonly tabKeys: readonly string[]
      readonly top: number
      readonly bottom: number
    }
  | {
      readonly kind: "tab"
      readonly tabKey: string
      readonly top: number
      readonly bottom: number
    }

export type MeasuredStripRow =
  | {
      readonly kind: "header"
      readonly groupKey: string
      readonly manualId: string | undefined
      readonly color: TabGroupColor
      readonly collapsed: boolean
      readonly firstTabKey: string | undefined
      readonly lastTabKey: string | undefined
      readonly top: number
      readonly bottom: number
    }
  | {
      readonly kind: "tab"
      readonly tabKey: string
      readonly groupKey: string | undefined
      readonly manualId: string | undefined
      readonly color: TabGroupColor | undefined
      readonly isFirstInGroup: boolean
      readonly isLastInGroup: boolean
      readonly top: number
      readonly bottom: number
      readonly tabTop: number
      readonly tabBottom: number
    }

export type VerticalDragGeometry = {
  readonly listLeft: number
  readonly freeform: boolean
  readonly nextGroupColor: TabGroupColor
  readonly blocks: readonly MeasuredTopBlock[]
  readonly rows: readonly MeasuredStripRow[]
}

export type VerticalDragSource =
  | {
      readonly kind: "group"
      readonly groupKey: string
      readonly label: string
      readonly color: TabGroupColor
      readonly count: number
    }
  | {
      readonly kind: "tab"
      readonly tabKey: string
      readonly label: string
      readonly groupKey: string | undefined
      readonly manualId: string | undefined
    }

export type VerticalDragIndicator =
  | {
      readonly kind: "line"
      readonly y: number
      readonly visualY: number
      readonly indented: boolean
      readonly groupKey: string | undefined
      readonly color: TabGroupColor | undefined
    }
  | {
      readonly kind: "combine-tab"
      readonly tabKey: string
      readonly color: TabGroupColor
      readonly sourceOrder: "before" | "after"
    }
  | {
      readonly kind: "join-group"
      readonly groupKey: string
      readonly color: TabGroupColor
    }

export type VerticalDragIntent =
  | {
      readonly type: "move-group"
      readonly groupKey: string
      readonly beforeBlockIndex: number
    }
  | {
      readonly type: "place-tab"
      readonly tabKey: string
      readonly targetManualId: string | undefined
      readonly anchorTabKey: string | undefined
      readonly position: "before" | "after"
    }
  | {
      readonly type: "join-group"
      readonly tabKey: string
      readonly groupKey: string
      readonly manualId: string
      readonly prepend: boolean
    }
  | {
      readonly type: "combine-tabs"
      readonly sourceTabKey: string
      readonly targetTabKey: string
      readonly sourceOrder: "before" | "after"
    }

export type VerticalDragRailAdjustment = {
  readonly top: number
  readonly bottom: number
  readonly empty: boolean
}

export type VerticalDragShifts = {
  readonly tabShiftY: Readonly<Record<string, number>>
  readonly groupShiftY: Readonly<Record<string, number>>
  readonly headerShiftY: Readonly<Record<string, number>>
  readonly railByGroup: Readonly<Record<string, VerticalDragRailAdjustment>>
  readonly laneShift: "in" | "out" | undefined
}

export type VerticalDragState =
  | { readonly status: "idle" }
  | {
      readonly status: "pending"
      readonly pointerId: number
      readonly pointerType: string
      readonly startX: number
      readonly startY: number
      readonly source: VerticalDragSource
    }
  | {
      readonly status: "dragging"
      readonly pointerId: number
      readonly startX: number
      readonly startY: number
      readonly currentX: number
      readonly currentY: number
      readonly contentY: number
      readonly dragOffsetY: number
      readonly source: VerticalDragSource
      readonly geometry: VerticalDragGeometry
      readonly dwellAttempt: number
      readonly dwellCandidateKey: string | undefined
      readonly armedCombineKey: string | undefined
      readonly indicator: VerticalDragIndicator | undefined
      readonly intent: VerticalDragIntent | undefined
      readonly shifts: VerticalDragShifts
    }

export type VerticalDragEvent =
  | {
      readonly type: "pointer.down"
      readonly pointerId: number
      readonly pointerType: string
      readonly x: number
      readonly y: number
      readonly source: VerticalDragSource
    }
  | {
      readonly type: "pointer.move"
      readonly pointerId: number
      readonly x: number
      readonly y: number
      readonly contentY: number
      readonly geometry?: VerticalDragGeometry
    }
  | {
      readonly type: "dwell.elapsed"
      readonly attempt: number
    }
  | {
      readonly type: "scroll.changed"
      readonly contentY: number
    }
  | { readonly type: "pointer.up"; readonly pointerId: number }
  | { readonly type: "cancel" }
  | { readonly type: "disposed" }

export type VerticalDragEffect =
  | { readonly type: "capture-pointer"; readonly pointerId: number }
  | { readonly type: "dwell.start"; readonly attempt: number; readonly delayMs: number }
  | { readonly type: "dwell.clear" }
  | { readonly type: "suppress-click" }
  | {
      readonly type: "commit"
      readonly blocks: readonly MeasuredTopBlock[]
      readonly intent: VerticalDragIntent
    }

export type VerticalDragTransition = {
  readonly state: VerticalDragState
  readonly effects: readonly VerticalDragEffect[]
}

export type VerticalDragHit = {
  readonly indicator: VerticalDragIndicator | undefined
  readonly intent: VerticalDragIntent | undefined
  readonly shifts: VerticalDragShifts
  readonly dwellCandidateKey: string | undefined
}

export type VerticalDragCommitResult = {
  readonly tabKeys: string[]
  readonly mode: TabGroupsState["mode"]
  readonly groupOrder: string[]
  readonly collapsed: Record<string, boolean>
  readonly manualGroups: ManualTabGroup[]
  readonly manualAssignments: Record<string, string>
}

export const INITIAL_VERTICAL_DRAG_STATE: VerticalDragState = Object.freeze({ status: "idle" })

export const EMPTY_SHIFTS: VerticalDragShifts = Object.freeze({
  tabShiftY: Object.freeze({}),
  groupShiftY: Object.freeze({}),
  headerShiftY: Object.freeze({}),
  railByGroup: Object.freeze({}),
  laneShift: undefined,
})

export const NONE: readonly never[] = Object.freeze([])

export const CLEAR_DWELL: readonly VerticalDragEffect[] = Object.freeze([{ type: "dwell.clear" }])

export const SUPPRESS_CLICK: readonly VerticalDragEffect[] = Object.freeze([{ type: "suppress-click" }])

export function unchanged(state: VerticalDragState): VerticalDragTransition {
  return { state, effects: NONE }
}

export function sameIndicator(a: VerticalDragIndicator | undefined, b: VerticalDragIndicator | undefined) {
  if (a === b) return true

  if (!a || !b || a.kind !== b.kind) return false

  if (a.kind === "line" && b.kind === "line") {
    return (
      a.y === b.y &&
      a.visualY === b.visualY &&
      a.indented === b.indented &&
      a.groupKey === b.groupKey &&
      a.color === b.color
    )
  }

  if (a.kind === "combine-tab" && b.kind === "combine-tab") {
    return a.tabKey === b.tabKey && a.color === b.color && a.sourceOrder === b.sourceOrder
  }

  if (a.kind === "join-group" && b.kind === "join-group") {
    return a.groupKey === b.groupKey && a.color === b.color
  }

  return false
}

export function sameIntent(a: VerticalDragIntent | undefined, b: VerticalDragIntent | undefined) {
  if (a === b) return true

  if (!a || !b || a.type !== b.type) return false

  if (a.type === "move-group" && b.type === "move-group") {
    return a.groupKey === b.groupKey && a.beforeBlockIndex === b.beforeBlockIndex
  }

  if (a.type === "place-tab" && b.type === "place-tab") {
    return (
      a.tabKey === b.tabKey &&
      a.targetManualId === b.targetManualId &&
      a.anchorTabKey === b.anchorTabKey &&
      a.position === b.position
    )
  }

  if (a.type === "join-group" && b.type === "join-group") {
    return a.tabKey === b.tabKey && a.groupKey === b.groupKey && a.manualId === b.manualId && a.prepend === b.prepend
  }

  if (a.type === "combine-tabs" && b.type === "combine-tabs") {
    return a.sourceTabKey === b.sourceTabKey && a.targetTabKey === b.targetTabKey && a.sourceOrder === b.sourceOrder
  }

  return false
}
