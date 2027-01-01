import { type DiagramDirection } from "../core/geometry.js"
import { SpatialIndex, spatialPathClaim, spatialRectClaim } from "../core/spatial.js"
import { diagramTextWidth, splitDiagramLines } from "../core/text.js"
import type { StateDiagramBoxBounds as BoxBounds, StateDiagramNoteBounds } from "./layout.js"
import { type StateSearchBudget } from "./search.js"
import type { StateDiagram, StateDiagramState, StateDiagramTransition } from "./types.js"
import { isHiddenCompositeMarker, type StateVisibleDiagram, type StateVisibleTransition } from "./visible-model.js"

export interface StateTransitionRoutePlanBase {
  transition: StateVisibleTransition
  from: BoxBounds
  to: BoxBounds
  targetIsChoice: boolean
  targetIsHiddenMarker: boolean
}

export type StateTransitionRoutePlan =
  | (StateTransitionRoutePlanBase & { kind: "self"; lane: number })
  | (StateTransitionRoutePlanBase & { kind: "horizontal-forward"; leftToRight: boolean })
  | (StateTransitionRoutePlanBase & { kind: "bottom-feedback"; railY: number; approachX: number })
  | (StateTransitionRoutePlanBase & { kind: "top-feedback"; railY: number })
  | (StateTransitionRoutePlanBase & { kind: "bottom-parallel"; railY: number; approachX: number })
  | (StateTransitionRoutePlanBase & { kind: "vertical-elbow"; hasReverse: boolean; offsetConnector: boolean })
  | (StateTransitionRoutePlanBase & {
      kind: "side-parallel"
      railX: number
      targetApproach?: "top" | "bottom"
    })
  | (StateTransitionRoutePlanBase & { kind: "vertical" })

export type StateTransitionPathPoint = readonly [number, number]

export interface StateTransitionRenderCellBase {
  x: number
  y: number
}

export type StateTransitionRenderCell = StateTransitionRenderCellBase &
  ({ char: string; arrowDirection?: never } | { char?: never; arrowDirection: DiagramDirection })

export interface StateTransitionRenderLabel {
  x: number
  y: number
  lines: readonly string[]
}

export interface StateTransitionRenderPlan {
  route: StateTransitionRoutePlan
  cells: readonly StateTransitionRenderCell[]
  path: readonly StateTransitionPathPoint[]
  label?: StateTransitionRenderLabel
  pathRepaired?: boolean
}

export interface StateTransitionRenderOptions {
  feedbackTopY?: number
  noteBounds?: readonly StateDiagramNoteBounds[]
  repairRoutes?: boolean
  searchBudget?: StateSearchBudget
}

export interface StateTransitionJunctionPlan {
  state: StateDiagramState
  bounds: BoxBounds
  connections: ReadonlySet<DiagramDirection>
  transitions: readonly StateVisibleTransition[]
  kind: "choice" | "hidden-composite-marker"
}

export interface StateTransitionRenderBuilder {
  route: StateTransitionRoutePlan
  cells: StateTransitionRenderCell[]
  path: StateTransitionPathPoint[]
  label?: StateTransitionRenderLabel
}

export function measureStateTransitionLabel(label: string): { lines: string[]; width: number; height: number } {
  if (!label) return { lines: [], width: 0, height: 0 }
  const lines = splitDiagramLines(label)
  return { lines, width: Math.max(...lines.map(diagramTextWidth)), height: lines.length }
}

export function hasReverseTransition(diagram: StateDiagram, transition: StateDiagramTransition): boolean {
  return diagram.transitions.some((other) => other.from === transition.to && other.to === transition.from)
}

export function isStateHorizontalFeedback(
  diagram: Pick<StateDiagram, "direction">,
  from: BoxBounds,
  to: BoxBounds,
): boolean {
  if (diagram.direction === "RL") return to.centerX > from.centerX
  return to.centerX < from.centerX
}

export interface FeedbackAllocation {
  side: "bottom" | "top"
  railY: number
}

export interface AllocatedFeedbackInterval extends FeedbackAllocation {
  left: number
  right: number
  lane: number
}

export interface FeedbackInterval {
  transition: StateVisibleTransition
  left: number
  right: number
  side?: "bottom" | "top"
}

export function feedbackIntervalsOverlap(
  left: { left: number; right: number },
  right: { left: number; right: number },
): boolean {
  return left.left <= right.right && right.left <= left.right
}

export function feedbackIntervalsCross(
  left: { left: number; right: number },
  right: { left: number; right: number },
): boolean {
  return (
    (left.left < right.left && right.left < left.right && left.right < right.right) ||
    (right.left < left.left && left.left < right.right && right.right < left.right)
  )
}

export function createFeedbackAllocations(
  diagram: StateVisibleDiagram,
  bounds: ReadonlyMap<string, BoxBounds>,
  feedbackLaneY: number,
  laneGap: number,
  feedbackTopY?: number,
): ReadonlyMap<StateVisibleTransition, FeedbackAllocation> {
  if (diagram.direction !== "LR" && diagram.direction !== "RL") return new Map()
  const allocations = new Map<StateVisibleTransition, FeedbackAllocation>()
  const sidedIntervals: Record<"bottom" | "top", FeedbackInterval[]> = { bottom: [], top: [] }
  const canonicalSides = new Map<string, "bottom" | "top">()
  const topLaneY = feedbackTopY ?? Math.min(...[...bounds.values()].map((bound) => bound.top)) - 3
  const intervals: FeedbackInterval[] = []

  for (const transition of diagram.transitions) {
    const from = bounds.get(transition.from)
    const to = bounds.get(transition.to)
    if (!from || !to || transition.from === transition.to || !isStateHorizontalFeedback(diagram, from, to)) continue
    if (from.centerY !== to.centerY && !(from.centerY > to.centerY)) continue

    intervals.push({ transition, left: Math.min(from.centerX, to.centerX), right: Math.max(from.centerX, to.centerX) })
  }

  for (const interval of intervals) {
    const endpointKey = `${interval.transition.from}\u0000${interval.transition.to}`
    const side =
      canonicalSides.get(endpointKey) ??
      (["bottom", "top"] as const).find(
        (candidate) => !sidedIntervals[candidate].some((existing) => feedbackIntervalsCross(existing, interval)),
      )
    if (!side) continue
    canonicalSides.set(endpointKey, side)
    interval.side = side
    sidedIntervals[side].push(interval)
  }

  for (const side of ["bottom", "top"] as const) {
    const occupied: AllocatedFeedbackInterval[] = []
    const intervalsByWidth = [...sidedIntervals[side]].sort(
      (left, right) => left.right - left.left - (right.right - right.left),
    )
    for (const interval of intervalsByWidth) {
      let lane = 0
      while (occupied.some((existing) => existing.lane === lane && feedbackIntervalsOverlap(existing, interval))) lane++
      const railY = side === "bottom" ? feedbackLaneY + lane * laneGap : topLaneY - lane * laneGap
      occupied.push({ ...interval, side, lane, railY })
      allocations.set(interval.transition, { side, railY })
    }
  }

  return allocations
}

export function hasOpposingTopConnector(
  diagram: StateVisibleDiagram,
  transition: StateVisibleTransition,
  bounds: ReadonlyMap<string, BoxBounds>,
): boolean {
  const from = bounds.get(transition.from)
  const to = bounds.get(transition.to)
  if (!from || !to || from.centerY === to.centerY) return false

  const lowerId = from.centerY > to.centerY ? transition.from : transition.to
  const lower = bounds.get(lowerId)!
  const leavesLower = transition.from === lowerId
  return diagram.transitions.some((other) => {
    if (other === transition || (leavesLower ? other.to !== lowerId : other.from !== lowerId)) return false
    const otherFrom = bounds.get(other.from)
    const otherTo = bounds.get(other.to)
    if (!otherFrom || !otherTo || Math.max(otherFrom.centerY, otherTo.centerY) !== lower.centerY) return false
    if (other.from !== lowerId) return true
    return !(
      (diagram.direction === "LR" || diagram.direction === "RL") &&
      isStateHorizontalFeedback(diagram, otherFrom, otherTo)
    )
  })
}

export function verticalCorridorCrossesUnrelatedState(
  diagram: StateVisibleDiagram,
  transition: StateVisibleTransition,
  from: BoxBounds,
  to: BoxBounds,
  bounds: ReadonlyMap<string, BoxBounds>,
): boolean {
  const top = Math.min(from.top + from.height, to.top + to.height)
  const bottom = Math.max(from.top - 1, to.top - 1)
  return diagram.states.some((state) => {
    if (state.id === transition.from || state.id === transition.to || isHiddenCompositeMarker(state)) return false
    const bound = bounds.get(state.id)
    return Boolean(
      bound &&
        from.centerX >= bound.left &&
        from.centerX < bound.left + bound.width &&
        top < bound.top + bound.height &&
        bottom >= bound.top,
    )
  })
}

export function hasVerticalCorridor(from: BoxBounds, to: BoxBounds): boolean {
  if (from.centerY < to.centerY) return from.top + from.height <= to.top - 1
  return from.top - 1 >= to.top + to.height
}

export function horizontalCorridorCrossesUnrelatedState(
  diagram: StateVisibleDiagram,
  transition: StateVisibleTransition,
  from: BoxBounds,
  to: BoxBounds,
  bounds: ReadonlyMap<string, BoxBounds>,
): boolean {
  const leftToRight = from.centerX <= to.centerX
  const startX = leftToRight ? from.left + from.width : from.left - 1
  const endX = leftToRight ? to.left - 1 : to.left + to.width
  const space = SpatialIndex.empty().add(
    ...diagram.states.flatMap((state) => {
      if (state.id === transition.from || state.id === transition.to || isHiddenCompositeMarker(state)) return []
      const bound = bounds.get(state.id)
      return bound ? [spatialRectClaim(`state:${state.id}`, `state:${state.id}`, "body", bound)] : []
    }),
  )
  const corridor = spatialPathClaim(
    `corridor:${transition.from}:${transition.to}`,
    `transition:${transition.from}:${transition.to}`,
    "route",
    [
      { x: startX, y: from.centerY },
      { x: endX, y: from.centerY },
    ],
  )
  return !space.isFree(corridor)
}

export function bottomApproachX(
  diagram: StateVisibleDiagram,
  transition: StateVisibleTransition,
  from: BoxBounds,
  to: BoxBounds,
  bounds: ReadonlyMap<string, BoxBounds>,
  railY: number,
): number {
  const targetX = to.width > 1 ? (from.centerX > to.centerX ? to.left + 1 : to.left + to.width - 2) : to.centerX
  const targetBottomY = to.top + to.height
  const top = Math.min(targetBottomY, railY)
  const bottom = Math.max(targetBottomY, railY)
  const isClear = (x: number): boolean =>
    !diagram.states.some((state) => {
      if (state.id === transition.from || state.id === transition.to || isHiddenCompositeMarker(state)) return false
      const bound = bounds.get(state.id)
      return Boolean(
        bound &&
          x >= bound.left &&
          x < bound.left + bound.width &&
          top < bound.top + bound.height &&
          bottom >= bound.top,
      )
    })

  if (isClear(targetX)) return targetX
  const maxX = Math.max(targetX, ...[...bounds.values()].map((bound) => bound.left + bound.width)) + 1
  for (let distance = 1; distance <= maxX; distance++) {
    const right = targetX + distance
    if (isClear(right)) return right
    const left = targetX - distance
    if (left >= 0 && isClear(left)) return left
  }
  return targetX
}

export function sideParallelTargetApproach(
  diagram: StateVisibleDiagram,
  transition: StateVisibleTransition,
  from: BoxBounds,
  to: BoxBounds,
  bounds: ReadonlyMap<string, BoxBounds>,
  railX: number,
): "top" | "bottom" | undefined {
  const space = SpatialIndex.empty().add(
    ...diagram.states.flatMap((state) => {
      if (state.id === transition.from || state.id === transition.to || isHiddenCompositeMarker(state)) return []
      const bound = bounds.get(state.id)
      return bound ? [spatialRectClaim(`state:${state.id}`, `state:${state.id}`, "body", bound)] : []
    }),
  )
  const targetSideX = to.left + to.width
  const claim = (points: readonly { x: number; y: number }[]) =>
    spatialPathClaim(`side-target:${transition.from}:${transition.to}`, "side-target", "route", points)

  if (
    space.isFree(
      claim([
        { x: railX, y: to.centerY },
        { x: targetSideX, y: to.centerY },
      ]),
    )
  )
    return undefined

  const targetX = innerConnectorX(to, from.centerX)
  const preferred = from.centerY > to.centerY ? "top" : "bottom"
  return ([preferred, preferred === "top" ? "bottom" : "top"] as const).find((side) => {
    const railY = side === "top" ? to.top - 2 : to.top + to.height + 1
    const targetY = side === "top" ? to.top - 1 : to.top + to.height
    return space.isFree(
      claim([
        { x: railX, y: railY },
        { x: targetX, y: railY },
        { x: targetX, y: targetY },
      ]),
    )
  })
}

export function containingCompositeIds(diagram: StateVisibleDiagram, id: string): string[] {
  const statesById = new Map(diagram.states.map((state) => [state.id, state]))
  const compositesById = new Map(diagram.composites.map((composite) => [composite.id, composite]))
  const ids: string[] = []
  let parentId = statesById.get(id)?.parentId ?? compositesById.get(id)?.parentId
  while (parentId) {
    ids.push(parentId)
    parentId = compositesById.get(parentId)?.parentId
  }
  return ids
}

export function innermostCommonComposite(
  diagram: StateVisibleDiagram,
  transition: StateVisibleTransition,
): string | undefined {
  const target = new Set(containingCompositeIds(diagram, transition.to))
  return containingCompositeIds(diagram, transition.from).find((id) => target.has(id))
}

export function createStateTransitionRoutePlans(
  diagram: StateVisibleDiagram,
  bounds: ReadonlyMap<string, BoxBounds>,
  feedbackLaneY: number,
  feedbackTopY?: number,
): StateTransitionRoutePlan[] {
  const statesById = new Map(diagram.states.map((state) => [state.id, state]))
  const endpointOccurrences = new Map<string, number>()
  const selfOccurrences = new Map<string, number>()
  const parallelLaneGap = Math.max(
    3,
    ...diagram.transitions.map((transition) => measureStateTransitionLabel(transition.label).height + 2),
  )
  let nextSideRailX = Math.max(0, ...[...bounds.values()].map((bound) => bound.left + bound.width)) + 3
  const sideRailLanes = new Map<string, number>()
  const feedbackAllocations = createFeedbackAllocations(diagram, bounds, feedbackLaneY, parallelLaneGap, feedbackTopY)
  let nextBottomRailY =
    Math.max(
      feedbackLaneY - parallelLaneGap,
      ...[...feedbackAllocations.values()]
        .filter((allocation) => allocation.side === "bottom")
        .map((allocation) => allocation.railY),
    ) + parallelLaneGap
  const allocateSideRail = (transition: StateVisibleTransition): number => {
    const compositeId = innermostCommonComposite(diagram, transition)
    const composite = compositeId ? bounds.get(compositeId) : undefined
    if (compositeId && composite) {
      const lane = sideRailLanes.get(compositeId) ?? 0
      sideRailLanes.set(compositeId, lane + 1)
      const descendantRight = Math.max(
        composite.left + 1,
        ...diagram.states.flatMap((state) => {
          if (!containingCompositeIds(diagram, state.id).includes(compositeId)) return []
          const bound = bounds.get(state.id)
          return bound ? [bound.left + bound.width] : []
        }),
      )
      return Math.min(descendantRight + 2 + lane * 3, composite.left + composite.width - 2)
    }
    const railX = nextSideRailX
    nextSideRailX += 3
    return railX
  }
  const allocateBottomRail = (): number => {
    const railY = nextBottomRailY
    nextBottomRailY += parallelLaneGap
    return railY
  }

  return diagram.transitions.flatMap((transition): StateTransitionRoutePlan[] => {
    const from = bounds.get(transition.from)
    const to = bounds.get(transition.to)
    if (!from || !to) return []

    const targetState = statesById.get(transition.to)
    const targetIsChoice = targetState?.kind === "choice"
    const targetIsHiddenMarker = isHiddenCompositeMarker(targetState)
    const base = { transition, from, to, targetIsChoice, targetIsHiddenMarker }
    const sideParallel = (): StateTransitionRoutePlan => {
      const railX = allocateSideRail(transition)
      return {
        ...base,
        kind: "side-parallel",
        railX,
        targetApproach: sideParallelTargetApproach(diagram, transition, from, to, bounds, railX),
      }
    }
    if (transition.from === transition.to) {
      const lane = selfOccurrences.get(transition.from) ?? 0
      selfOccurrences.set(transition.from, lane + 1)
      return [{ ...base, kind: "self", lane }]
    }
    const endpointKey = `${transition.from}\u0000${transition.to}`
    const parallelIndex = endpointOccurrences.get(endpointKey) ?? 0
    endpointOccurrences.set(endpointKey, parallelIndex + 1)
    const feedback =
      (diagram.direction === "LR" || diagram.direction === "RL") && isStateHorizontalFeedback(diagram, from, to)
    const feedbackAllocation = feedbackAllocations.get(transition)
    if (feedbackAllocation) {
      if (feedbackAllocation.side === "bottom") {
        return [
          {
            ...base,
            kind: "bottom-feedback",
            railY: feedbackAllocation.railY,
            approachX: bottomApproachX(diagram, transition, from, to, bounds, feedbackAllocation.railY),
          },
        ]
      }
      return [
        {
          ...base,
          kind: "top-feedback",
          railY: feedbackAllocation.railY,
        },
      ]
    }
    if (parallelIndex > 0) {
      if (from.centerY === to.centerY) {
        const railY = allocateBottomRail()
        return [
          {
            ...base,
            kind: "bottom-parallel",
            railY,
            approachX: bottomApproachX(diagram, transition, from, to, bounds, railY),
          },
        ]
      }
      return [sideParallel()]
    }
    if (diagram.direction !== "LR" && diagram.direction !== "RL") {
      const fromParent = statesById.get(transition.from)?.parentId
      const toParent = statesById.get(transition.to)?.parentId
      if (fromParent && toParent && fromParent !== toParent) {
        return [sideParallel()]
      }
      if (verticalCorridorCrossesUnrelatedState(diagram, transition, from, to, bounds)) {
        return [sideParallel()]
      }
      const verticalFeedback = diagram.direction === "BT" ? from.centerY < to.centerY : from.centerY > to.centerY
      if (verticalFeedback) {
        return [sideParallel()]
      }
      if (from.centerY === to.centerY) {
        if (hasReverseTransition(diagram, transition) && from.centerX > to.centerX) {
          const railY = allocateBottomRail()
          return [
            {
              ...base,
              kind: "bottom-parallel",
              railY,
              approachX: bottomApproachX(diagram, transition, from, to, bounds, railY),
            },
          ]
        }
        return [{ ...base, kind: "horizontal-forward", leftToRight: from.centerX <= to.centerX }]
      }
      if (!hasVerticalCorridor(from, to)) {
        return [sideParallel()]
      }
      if (from.centerX !== to.centerX) {
        return [{ ...base, kind: "vertical-elbow", hasReverse: false, offsetConnector: false }]
      }
      return [{ ...base, kind: "vertical" }]
    }

    if (from.centerY !== to.centerY) {
      if (!hasVerticalCorridor(from, to)) {
        return [sideParallel()]
      }
      if (from.centerY > to.centerY && feedback)
        return [
          {
            ...base,
            kind: "bottom-feedback",
            railY: feedbackLaneY,
            approachX: bottomApproachX(diagram, transition, from, to, bounds, feedbackLaneY),
          },
        ]
      const hasReverse = hasReverseTransition(diagram, transition)
      return [
        {
          ...base,
          kind: "vertical-elbow",
          hasReverse,
          offsetConnector: hasReverse || hasOpposingTopConnector(diagram, transition, bounds),
        },
      ]
    }
    if (feedback)
      return [
        {
          ...base,
          kind: "bottom-feedback",
          railY: feedbackLaneY,
          approachX: bottomApproachX(diagram, transition, from, to, bounds, feedbackLaneY),
        },
      ]
    if (horizontalCorridorCrossesUnrelatedState(diagram, transition, from, to, bounds)) {
      const railY = allocateBottomRail()
      return [
        {
          ...base,
          kind: "bottom-parallel",
          railY,
          approachX: bottomApproachX(diagram, transition, from, to, bounds, railY),
        },
      ]
    }
    return [{ ...base, kind: "horizontal-forward", leftToRight: from.centerX <= to.centerX }]
  })
}

export function innerConnectorX(bounds: BoxBounds, preferredX: number): number {
  if (bounds.width <= 2) return bounds.centerX
  return Math.max(bounds.left + 1, Math.min(bounds.left + bounds.width - 2, preferredX))
}
