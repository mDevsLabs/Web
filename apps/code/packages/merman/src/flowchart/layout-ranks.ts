import {
  diagramBoundsFromBounds,
  diagramBoundsFromPoints,
  segmentBetween,
  segmentSpan,
  translateDiagramBounds,
} from "../core/geometry.js"
import { diagramTextWidth, measureDiagramTextBox, splitDiagramLines } from "../core/text.js"
import {
  flowchartEdgeLabelLayout,
  flowchartHorizontalLabelRankGap,
  flowchartLabelWidth,
  flowchartRouteLabelLayout,
  flowchartVerticalBranchLabelGap,
} from "./labels.js"
import { flowchartSourceConnector } from "./routing.js"
import type {
  FlowchartDiagram,
  FlowchartDirection,
  FlowchartEdge,
  FlowchartEdgeRoute,
  FlowchartNode,
  FlowchartNodeBounds,
  FlowchartNodeSize,
  FlowchartSubgraph,
  FlowchartSubgraphBounds,
} from "./types.js"

export const DEFAULT_MIN_NODE_GAP = 5
export const DEFAULT_MIN_BRANCH_LABEL_GAP = 12
export const DEFAULT_MAX_UNLABELED_RANK_WIDTH = 120
export const DEFAULT_MIN_RANK_GAP = 7
export const DEFAULT_MIN_VERTICAL_RANK_GAP = 4
export const COMPACT_MIN_RANK_GAP = 4
export const COMPACT_MIN_VERTICAL_RANK_GAP = 2
export const SUBGRAPH_PADDING_X = 2
export const SUBGRAPH_PADDING_TOP = 1
export const SUBGRAPH_PADDING_BOTTOM = 1
export const MIN_SUBGRAPH_VERTICAL_EDGE_GAP = 3
export const MIN_SUBGRAPH_HORIZONTAL_EDGE_GAP = 4

export interface FlowchartLayout {
  diagram: FlowchartDiagram
  bounds: Map<string, FlowchartNodeBounds>
  routes: FlowchartEdgeRoute[]
  subgraphBounds: Map<string, FlowchartSubgraphBounds>
  width: number
  height: number
}

export type FlowchartBounds = Pick<FlowchartSubgraphBounds, "left" | "top" | "width" | "height" | "centerX" | "centerY">

export function endpointRankSpan(
  diagram: FlowchartDiagram,
  edge: FlowchartEdge,
  normalizedRanks: ReadonlyMap<string, number>,
  nodeIds: ReadonlySet<string>,
):
  | { startRank: number; endRank: number; hasSubgraphEndpoint: boolean; unsharedSubgraphs: FlowchartSubgraph[] }
  | undefined {
  const fromRanks = (nodeIds.has(edge.from) ? [edge.from] : [...collectSubgraphNodeIds(diagram, edge.from)]).flatMap(
    (id) => {
      const rank = normalizedRanks.get(id)
      return rank === undefined ? [] : [rank]
    },
  )
  const toRanks = (nodeIds.has(edge.to) ? [edge.to] : [...collectSubgraphNodeIds(diagram, edge.to)]).flatMap((id) => {
    const rank = normalizedRanks.get(id)
    return rank === undefined ? [] : [rank]
  })
  if (fromRanks.length === 0 || toRanks.length === 0) return undefined
  const forwardStart = Math.max(...fromRanks)
  const forwardEnd = Math.min(...toRanks)
  const reverseStart = Math.max(...toRanks)
  const reverseEnd = Math.min(...fromRanks)
  const span =
    forwardStart < forwardEnd
      ? { startRank: forwardStart, endRank: forwardEnd }
      : reverseStart < reverseEnd
        ? { startRank: reverseStart, endRank: reverseEnd }
        : undefined
  if (!span) return undefined

  const hasSubgraphEndpoint = !nodeIds.has(edge.from) || !nodeIds.has(edge.to)
  const subgraphs = diagram.subgraphs ?? []
  const unsharedSubgraphs = hasSubgraphEndpoint
    ? subgraphs.filter((subgraph) => {
        const containsFrom = subgraph.id === edge.from || subgraphContainsEndpoint(diagram, subgraph, edge.from)
        const containsTo = subgraph.id === edge.to || subgraphContainsEndpoint(diagram, subgraph, edge.to)
        return containsFrom !== containsTo
      })
    : []
  return { ...span, hasSubgraphEndpoint, unsharedSubgraphs }
}

export function ensureRankSpanGap(gaps: number[], startIndex: number, endIndex: number, required: number): void {
  const low = Math.min(startIndex, endIndex)
  const high = Math.max(startIndex, endIndex)
  if (low === high) return
  if (high - low === 1) {
    gaps[low] = Math.max(gaps[low]!, required)
    return
  }
  const current = gaps.slice(low, high).reduce((sum, gap) => sum + gap, 0)
  if (current < required) gaps[high - 1] = gaps[high - 1]! + (required - current)
}

export function horizontalRankGaps(
  diagram: FlowchartDiagram,
  normalizedRanks: ReadonlyMap<string, number>,
  rankKeys: readonly number[],
  fallback: number,
): number[] {
  const gaps = Array.from({ length: Math.max(0, rankKeys.length - 1) }, () => fallback)
  const rankIndexes = new Map(rankKeys.map((rank, index) => [rank, index]))
  const nodeIds = new Set(diagram.nodes.map((node) => node.id))

  for (const edge of diagram.edges) {
    if (edge.orderOnly) continue
    const hasSubgraphEndpoint = !nodeIds.has(edge.from) || !nodeIds.has(edge.to)
    if (!edge.label && !hasSubgraphEndpoint) continue

    if (!hasSubgraphEndpoint) {
      const fromIndex = rankIndexes.get(normalizedRanks.get(edge.from) ?? -1)
      const toIndex = rankIndexes.get(normalizedRanks.get(edge.to) ?? -1)
      if (fromIndex === undefined || toIndex === undefined || fromIndex === toIndex) continue
      const labelGap = flowchartHorizontalLabelRankGap(flowchartLabelWidth(edge.label, visualLength))
      for (let index = Math.min(fromIndex, toIndex); index < Math.max(fromIndex, toIndex); index++) {
        gaps[index] = Math.max(gaps[index]!, labelGap)
      }
      continue
    }

    const span = endpointRankSpan(diagram, edge, normalizedRanks, nodeIds)
    if (!span) continue
    const startIndex = rankIndexes.get(span.startRank)
    const endIndex = rankIndexes.get(span.endRank)
    if (startIndex === undefined || endIndex === undefined) continue
    const padding = span.unsharedSubgraphs.length * SUBGRAPH_PADDING_X
    const clearance = edge.label
      ? Math.max(
          MIN_SUBGRAPH_HORIZONTAL_EDGE_GAP,
          flowchartHorizontalLabelRankGap(flowchartLabelWidth(edge.label, visualLength)),
        )
      : MIN_SUBGRAPH_HORIZONTAL_EDGE_GAP
    ensureRankSpanGap(gaps, startIndex, endIndex, padding + clearance)
  }

  return gaps
}

export function verticalRankGaps(
  diagram: FlowchartDiagram,
  normalizedRanks: ReadonlyMap<string, number>,
  rankKeys: readonly number[],
  fallback: number,
): number[] {
  const gaps = Array.from({ length: Math.max(0, rankKeys.length - 1) }, () => fallback)
  const rankIndexes = new Map(rankKeys.map((rank, index) => [rank, index]))
  const nodeIds = new Set(diagram.nodes.map((node) => node.id))

  for (const edge of diagram.edges) {
    if (edge.orderOnly) continue
    const hasSubgraphEndpoint = !nodeIds.has(edge.from) || !nodeIds.has(edge.to)
    if (!edge.label && !hasSubgraphEndpoint) continue

    if (!hasSubgraphEndpoint) {
      const fromIndex = rankIndexes.get(normalizedRanks.get(edge.from) ?? -1)
      const toIndex = rankIndexes.get(normalizedRanks.get(edge.to) ?? -1)
      if (fromIndex === undefined || toIndex === undefined || fromIndex === toIndex) continue
      const labelHeight = splitDiagramLines(edge.label).length
      for (let index = Math.min(fromIndex, toIndex); index < Math.max(fromIndex, toIndex); index++) {
        gaps[index] = Math.max(gaps[index]!, labelHeight + 2)
      }
      continue
    }

    const span = endpointRankSpan(diagram, edge, normalizedRanks, nodeIds)
    if (!span) continue
    const startIndex = rankIndexes.get(span.startRank)
    const endIndex = rankIndexes.get(span.endRank)
    if (startIndex === undefined || endIndex === undefined) continue
    const padding = span.unsharedSubgraphs.reduce(
      (sum, subgraph) => sum + Math.max(SUBGRAPH_PADDING_TOP, splitDiagramLines(subgraph.label).length),
      0,
    )
    const clearance = edge.label
      ? Math.max(MIN_SUBGRAPH_VERTICAL_EDGE_GAP, splitDiagramLines(edge.label).length + 2)
      : MIN_SUBGRAPH_VERTICAL_EDGE_GAP
    ensureRankSpanGap(gaps, startIndex, endIndex, padding + clearance)
  }

  return gaps
}

export function isHorizontalDirection(direction: FlowchartDirection): boolean {
  return direction === "LR" || direction === "RL"
}

export function visualLength(value: string): number {
  return diagramTextWidth(value)
}

export function normalizePositiveInt(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback
  return Math.max(1, Math.trunc(value))
}

export function nodeSize(node: FlowchartNode): FlowchartNodeSize {
  const { lines, width } = measureDiagramTextBox(node.label, { paddingX: 2 })
  const innerWidth = width - 4
  if (node.shape === "decision") {
    const width = innerWidth + 6
    return {
      width: width % 2 === 0 ? width + 1 : width,
      height: Math.max(5, lines.length + 4),
      lines,
    }
  }
  if (node.shape === "database") return { width: innerWidth + 4, height: lines.length + 4, lines }
  if (node.shape === "subroutine") return { width: innerWidth + 6, height: lines.length + 2, lines }
  return { width: innerWidth + 4, height: lines.length + 2, lines }
}

export function rankNodes(diagram: FlowchartDiagram): Map<string, number> {
  const ranks = new Map<string, number>()
  const outgoing = new Map<string, string[]>()
  const incoming = new Set<string>()
  const incomingCounts = new Map(diagram.nodes.map((node) => [node.id, 0]))

  const nodeIds = new Set(diagram.nodes.map((node) => node.id))
  const subgraphs = diagram.subgraphs ?? []
  const subgraphById = new Map(subgraphs.map((subgraph) => [subgraph.id, subgraph]))
  const insideSubgraph = (endpointId: string, subgraphId: string): boolean => {
    const subgraph = subgraphById.get(subgraphId)
    return Boolean(subgraph && subgraphContainsEndpoint(diagram, subgraph, endpointId))
  }
  const subgraphExitNodes = (subgraphId: string): string[] => {
    const members = collectSubgraphNodeIds(diagram, subgraphId)
    const hasInternalOutgoing = new Set<string>()
    for (const edge of diagram.edges) {
      if (edge.from === edge.to || !insideSubgraph(edge.from, subgraphId) || !insideSubgraph(edge.to, subgraphId))
        continue
      const sources = nodeIds.has(edge.from) ? [edge.from] : [...collectSubgraphNodeIds(diagram, edge.from)]
      for (const source of sources) hasInternalOutgoing.add(source)
    }
    const exits = [...members].filter((id) => !hasInternalOutgoing.has(id))
    return exits.length > 0 ? exits : [...members]
  }
  const subgraphEntryNodes = (subgraphId: string): string[] => {
    const members = collectSubgraphNodeIds(diagram, subgraphId)
    const hasInternalIncoming = new Set<string>()
    for (const edge of diagram.edges) {
      if (edge.from === edge.to || !insideSubgraph(edge.from, subgraphId) || !insideSubgraph(edge.to, subgraphId))
        continue
      const targets = nodeIds.has(edge.to) ? [edge.to] : [...collectSubgraphNodeIds(diagram, edge.to)]
      for (const target of targets) hasInternalIncoming.add(target)
    }
    const entries = [...members].filter((id) => !hasInternalIncoming.has(id))
    return entries.length > 0 ? entries : [...members]
  }
  const rankEdges = diagram.edges.flatMap((edge) => {
    if (nodeIds.has(edge.from) && nodeIds.has(edge.to)) return [edge]
    const fromIds = nodeIds.has(edge.from) ? [edge.from] : subgraphExitNodes(edge.from)
    const toIds = nodeIds.has(edge.to) ? [edge.to] : subgraphEntryNodes(edge.to)
    return fromIds.flatMap((from) => toIds.map((to) => ({ ...edge, from, to })))
  })

  for (const edge of rankEdges) {
    const list = outgoing.get(edge.from) ?? []
    list.push(edge.to)
    outgoing.set(edge.from, list)
    incoming.add(edge.to)
    incomingCounts.set(edge.to, (incomingCounts.get(edge.to) ?? 0) + 1)
  }

  const starts = diagram.nodes.filter((node) => !incoming.has(node.id))
  if (starts.length === 0 && diagram.nodes[0]) starts.push(diagram.nodes[0])

  const queue = starts.map((node) => node.id)
  for (const node of starts) ranks.set(node.id, 0)

  for (let index = 0; index < queue.length; index++) {
    const id = queue[index]!
    const rank = ranks.get(id) ?? 0
    for (const to of outgoing.get(id) ?? []) {
      const nextRank = rank + 1
      if ((ranks.get(to) ?? Number.POSITIVE_INFINITY) <= nextRank) continue
      ranks.set(to, nextRank)
      queue.push(to)
    }
  }

  for (const node of diagram.nodes) {
    if (!ranks.has(node.id)) ranks.set(node.id, ranks.size)
  }

  const acyclicRanks = new Map<string, number>()
  const acyclicQueue = diagram.nodes.filter((node) => incomingCounts.get(node.id) === 0).map((node) => node.id)
  for (const id of acyclicQueue) acyclicRanks.set(id, 0)
  for (let index = 0; index < acyclicQueue.length; index++) {
    const id = acyclicQueue[index]!
    const rank = acyclicRanks.get(id) ?? 0
    for (const to of outgoing.get(id) ?? []) {
      acyclicRanks.set(to, Math.max(acyclicRanks.get(to) ?? 0, rank + 1))
      const remainingIncoming = (incomingCounts.get(to) ?? 0) - 1
      incomingCounts.set(to, remainingIncoming)
      if (remainingIncoming === 0) acyclicQueue.push(to)
    }
  }
  for (const [id, rank] of acyclicRanks) ranks.set(id, rank)

  return ranks
}

export function translateBounds(bounds: FlowchartBounds, dx: number, dy: number): void {
  translateDiagramBounds(bounds, dx, dy)
}

export function translateRoutes(routes: readonly FlowchartEdgeRoute[], dx: number, dy: number): void {
  for (const route of routes) {
    for (const point of route.points) {
      point.x += dx
      point.y += dy
    }
    if (route.labelPoint) {
      route.labelPoint.x += dx
      route.labelPoint.y += dy
    }
  }
}

export function freezeRouteLabelPoints(routes: readonly FlowchartEdgeRoute[]): void {
  for (const route of routes) {
    if (!route.edge.label || route.labelPoint) continue
    route.labelPoint = flowchartEdgeLabelLayout(route.points, route.edge.label, visualLength, route.labelAxis).point
  }
}

export function boundsFromChildren(children: readonly FlowchartBounds[]): FlowchartBounds | undefined {
  return diagramBoundsFromBounds(children)
}

export function subgraphBoundFromChildren(
  id: string,
  label: string,
  children: readonly FlowchartBounds[],
): FlowchartSubgraphBounds {
  const labelLines = splitDiagramLines(label)
  const labelHeight = labelLines.length
  let left = Math.min(...children.map((child) => child.left)) - SUBGRAPH_PADDING_X
  const top = Math.min(...children.map((child) => child.top)) - Math.max(SUBGRAPH_PADDING_TOP, labelHeight)
  let right = Math.max(...children.map((child) => child.left + child.width)) + SUBGRAPH_PADDING_X
  const bottom =
    Math.max(...children.map((child) => child.top + child.height)) + Math.max(SUBGRAPH_PADDING_BOTTOM, labelHeight)
  const minWidth = Math.max(...labelLines.map(visualLength)) + 5

  if (right - left < minWidth) {
    const extra = minWidth - (right - left)
    left -= Math.floor(extra / 2)
    right += Math.ceil(extra / 2)
  }

  const width = right - left
  const height = Math.max(3, bottom - top)
  return {
    id,
    label,
    left,
    top,
    width,
    height,
    centerX: left + Math.floor(width / 2),
    centerY: top + Math.floor(height / 2),
    labelSide: "top",
  }
}

export function spansOverlap(leftStart: number, leftEnd: number, rightStart: number, rightEnd: number): boolean {
  return leftStart <= rightEnd && rightStart <= leftEnd
}

export function labelSlot(
  bounds: FlowchartSubgraphBounds,
  side: FlowchartSubgraphBounds["labelSide"],
): FlowchartBounds {
  const lines = splitDiagramLines(bounds.label)
  const left = bounds.left + 2
  const height = lines.length
  const top = side === "top" ? bounds.top : bounds.top + bounds.height - height
  const width = Math.max(...lines.map((line) => visualLength(` ${line} `)))
  return { left, top, width, height, centerX: left + Math.floor(width / 2), centerY: top + Math.floor(height / 2) }
}

export function segmentOverlapsSlot(
  from: { x: number; y: number },
  to: { x: number; y: number },
  slot: FlowchartBounds,
): boolean {
  const segment = segmentBetween(from, to)
  if (!segment) return false

  const slotRight = slot.left + slot.width - 1
  const slotBottom = slot.top + slot.height - 1
  const span = segmentSpan(segment)
  if (segment.axis === "x") {
    return (
      segment.from.y >= slot.top &&
      segment.from.y <= slotBottom &&
      spansOverlap(span.start, span.end, slot.left, slotRight)
    )
  }
  return (
    segment.from.x >= slot.left &&
    segment.from.x <= slotRight &&
    spansOverlap(span.start, span.end, slot.top, slotBottom)
  )
}

export function routeOverlapsSlot(
  route: FlowchartEdgeRoute,
  bounds: FlowchartSubgraphBounds,
  slot: FlowchartBounds,
  nodeIds: ReadonlySet<string>,
): boolean {
  if (route.edge.from === bounds.id && !nodeIds.has(bounds.id) && route.points[0]) {
    const connector = flowchartSourceConnector(bounds, route.points[0])
    if (
      connector.x >= slot.left &&
      connector.x < slot.left + slot.width &&
      connector.y >= slot.top &&
      connector.y < slot.top + slot.height
    ) {
      return true
    }
  }
  for (let index = 1; index < route.points.length; index++) {
    if (segmentOverlapsSlot(route.points[index - 1]!, route.points[index]!, slot)) return true
  }

  const routeLabelBounds = labelBounds(route)
  if (
    !routeLabelBounds ||
    !spansOverlap(
      routeLabelBounds.top,
      routeLabelBounds.top + routeLabelBounds.height - 1,
      slot.top,
      slot.top + slot.height - 1,
    )
  ) {
    return false
  }
  return spansOverlap(
    routeLabelBounds.left,
    routeLabelBounds.left + routeLabelBounds.width - 1,
    slot.left,
    slot.left + slot.width - 1,
  )
}

export function chooseSubgraphLabelSide(
  bounds: FlowchartSubgraphBounds,
  routes: readonly FlowchartEdgeRoute[],
  nodeIds: ReadonlySet<string>,
): FlowchartSubgraphBounds["labelSide"] {
  const topSlot = labelSlot(bounds, "top")
  if (!routes.some((route) => routeOverlapsSlot(route, bounds, topSlot, nodeIds))) return "top"

  const bottomSlot = labelSlot(bounds, "bottom")
  return routes.some((route) => routeOverlapsSlot(route, bounds, bottomSlot, nodeIds)) ? "top" : "bottom"
}

export function pathBounds(points: readonly { x: number; y: number }[]): FlowchartBounds | undefined {
  return diagramBoundsFromPoints(points)
}

export function labelBounds(route: FlowchartEdgeRoute): FlowchartBounds | undefined {
  if (!route.edge.label) return undefined
  const label = flowchartRouteLabelLayout(route, visualLength)
  const { point, width, height } = label
  return {
    left: point.x,
    top: point.y,
    width,
    height,
    centerX: point.x + Math.floor(width / 2),
    centerY: point.y + Math.floor(height / 2),
  }
}

export function subgraphRouteBounds(
  subgraphNodeIds: Set<string>,
  routes: readonly FlowchartEdgeRoute[],
): FlowchartBounds[] {
  return routeRenderBounds(
    routes.filter((route) => subgraphNodeIds.has(route.edge.from) && subgraphNodeIds.has(route.edge.to)),
  )
}

export function routeRenderBounds(routes: readonly FlowchartEdgeRoute[]): FlowchartBounds[] {
  const bounds: FlowchartBounds[] = []
  for (const route of routes) {
    const routeBounds = pathBounds(route.points)
    if (routeBounds) bounds.push(routeBounds)
    const routeLabelBounds = labelBounds(route)
    if (routeLabelBounds) bounds.push(routeLabelBounds)
  }
  return bounds
}

export function layoutRankedNodes(
  diagram: FlowchartDiagram,
  direction: FlowchartDirection,
  sizes: ReadonlyMap<string, FlowchartNodeSize>,
  minNodeGap: number,
  requestedMinRankGap: number,
  targetWidth?: number,
): { bounds: Map<string, FlowchartNodeBounds>; wrapped: boolean } {
  const horizontal = isHorizontalDirection(direction)
  const ranks = rankNodes(diagram)
  const maxRank = Math.max(0, ...ranks.values())
  const ranksByIndex = new Map<number, FlowchartNode[]>()
  const normalizedRanks = new Map<string, number>()

  for (const node of diagram.nodes) {
    const rank = ranks.get(node.id) ?? 0
    const normalizedRank = direction === "RL" || direction === "BT" ? maxRank - rank : rank
    normalizedRanks.set(node.id, normalizedRank)
    const nodes = ranksByIndex.get(normalizedRank) ?? []
    nodes.push(node)
    ranksByIndex.set(normalizedRank, nodes)
  }
  reduceRankCrossings(diagram, ranks, normalizedRanks, ranksByIndex)

  const spaciousNodeGap = Math.max(minNodeGap, DEFAULT_MIN_BRANCH_LABEL_GAP)
  const widestUnlabeledRank = Math.max(
    0,
    ...[...ranksByIndex.values()].map(
      (nodes) =>
        nodes.reduce((total, node) => total + sizes.get(node.id)!.width, 0) +
        Math.max(0, nodes.length - 1) * spaciousNodeGap,
    ),
  )
  const verticalNodeGap = (rank: number): number => {
    const widestLabel = Math.max(
      0,
      ...diagram.edges
        .filter(
          (edge) => edge.label && (normalizedRanks.get(edge.from) === rank || normalizedRanks.get(edge.to) === rank),
        )
        .map((edge) => flowchartLabelWidth(edge.label, visualLength)),
    )
    if (widestLabel > 0) return Math.max(spaciousNodeGap, flowchartVerticalBranchLabelGap(widestLabel))
    return widestUnlabeledRank > DEFAULT_MAX_UNLABELED_RANK_WIDTH ? minNodeGap : spaciousNodeGap
  }

  const rankKeys = [...ranksByIndex.keys()].sort((a, b) => a - b)
  const horizontalGaps = horizontal ? horizontalRankGaps(diagram, normalizedRanks, rankKeys, requestedMinRankGap) : []
  const verticalGaps = horizontal ? [] : verticalRankGaps(diagram, normalizedRanks, rankKeys, requestedMinRankGap)
  const bounds = new Map<string, FlowchartNodeBounds>()
  let wrapped = false

  if (horizontal) {
    const columnWidths = rankKeys.map((rank) =>
      Math.max(...ranksByIndex.get(rank)!.map((node) => sizes.get(node.id)!.width)),
    )
    const columnHeights = rankKeys.map((rank) => {
      const nodes = ranksByIndex.get(rank)!
      return (
        nodes.reduce((total, node) => total + sizes.get(node.id)!.height, 0) +
        Math.max(0, nodes.length - 1) * minNodeGap
      )
    })
    const canvasHeight = Math.max(1, ...columnHeights)
    const centerBaseline = Math.floor(canvasHeight / 2)
    let x = 0
    for (let rankIndex = 0; rankIndex < rankKeys.length; rankIndex++) {
      const rank = rankKeys[rankIndex]!
      const nodes = ranksByIndex.get(rank)!
      const columnWidth = columnWidths[rankIndex]!
      let y = centerBaseline - Math.floor(columnHeights[rankIndex]! / 2)
      for (const node of nodes) {
        const size = sizes.get(node.id)!
        const left = x + Math.floor((columnWidth - size.width) / 2)
        bounds.set(node.id, {
          id: node.id,
          ...size,
          left,
          top: y,
          centerX: left + Math.floor(size.width / 2),
          centerY: y + Math.floor(size.height / 2),
        })
        y += size.height + minNodeGap
      }
      x += columnWidth + (horizontalGaps[rankIndex] ?? 0)
    }
  } else {
    const rankBands = rankKeys.map((rank) => {
      const nodes = ranksByIndex.get(rank)!
      const roomyNodeGap = verticalNodeGap(rank)
      const naturalWidth =
        nodes.reduce((total, node) => total + sizes.get(node.id)!.width, 0) +
        Math.max(0, nodes.length - 1) * roomyNodeGap
      const labeledEdges = diagram.edges.filter(
        (edge) => edge.label && (normalizedRanks.get(edge.from) === rank || normalizedRanks.get(edge.to) === rank),
      )
      const needsLabelLanes =
        labeledEdges.length > 1 &&
        labeledEdges.some((edge) => {
          const targets = new Set(
            labeledEdges.filter((candidate) => candidate.from === edge.from).map((candidate) => candidate.to),
          )
          const sources = new Set(
            labeledEdges.filter((candidate) => candidate.to === edge.to).map((candidate) => candidate.from),
          )
          const grouped = (ids: readonly string[]) =>
            !diagram.subgraphs?.length ||
            diagram.subgraphs.some((subgraph) => ids.every((id) => subgraph.nodeIds.includes(id)))
          return (
            (targets.size > 1 && grouped([edge.from, ...targets])) ||
            (sources.size > 1 && grouped([edge.to, ...sources]))
          )
        })
      const nodeGap =
        targetWidth !== undefined && naturalWidth > targetWidth && (!needsLabelLanes || !diagram.subgraphs?.length)
          ? minNodeGap
          : roomyNodeGap
      const bands: { nodes: FlowchartNode[]; width: number; height: number }[] = []
      for (const node of nodes) {
        const size = sizes.get(node.id)!
        const current = bands.at(-1)
        const width = current ? current.width + nodeGap + size.width : size.width
        if (current && targetWidth !== undefined && width > targetWidth) {
          wrapped = true
          bands.push({ nodes: [node], width: size.width, height: size.height })
          continue
        }
        if (!current) {
          bands.push({ nodes: [node], width: size.width, height: size.height })
          continue
        }
        current.nodes.push(node)
        current.width = width
        current.height = Math.max(current.height, size.height)
      }
      return { bands, nodeGap }
    })
    const canvasWidth = Math.max(1, ...rankBands.flatMap((rank) => rank.bands.map((band) => band.width)))
    let y = 0
    for (let rankIndex = 0; rankIndex < rankKeys.length; rankIndex++) {
      const rank = rankBands[rankIndex]!
      for (const [bandIndex, band] of rank.bands.entries()) {
        let x = Math.floor((canvasWidth - band.width) / 2)
        for (const node of band.nodes) {
          const size = sizes.get(node.id)!
          const top = y + Math.floor((band.height - size.height) / 2)
          bounds.set(node.id, {
            id: node.id,
            ...size,
            left: x,
            top,
            centerX: x + Math.floor(size.width / 2),
            centerY: top + Math.floor(size.height / 2),
          })
          x += size.width + rank.nodeGap
        }
        y += band.height + (bandIndex < rank.bands.length - 1 ? minNodeGap : 0)
      }
      y += verticalGaps[rankIndex] ?? 0
    }
  }

  return { bounds, wrapped }
}

const CROSSING_SWEEPS = 8

// Barycenter ordering within ranks. Source order is kept unless a sweep strictly reduces crossings, so
// crossing-free diagrams render exactly as authored.
export function reduceRankCrossings(
  diagram: FlowchartDiagram,
  ranks: ReadonlyMap<string, number>,
  normalizedRanks: ReadonlyMap<string, number>,
  ranksByIndex: Map<number, FlowchartNode[]>,
): void {
  // Reordering could interleave members of different subgraphs and break their frames.
  if (diagram.subgraphs?.length) return
  const rankKeys = [...ranksByIndex.keys()].sort((a, b) => a - b)
  const layerByRank = new Map(rankKeys.map((rank, index) => [rank, index]))
  // Feedback edges route around the diagram, so only forward edges between adjacent ranks can cross.
  const links = diagram.edges.flatMap((edge) => {
    const fromRank = ranks.get(edge.from)
    const toRank = ranks.get(edge.to)
    if (edge.orderOnly || fromRank === undefined || toRank === undefined || toRank !== fromRank + 1) return []
    const from = normalizedRanks.get(edge.from)!
    const to = normalizedRanks.get(edge.to)!
    if (Math.abs(from - to) !== 1) return []
    return [
      from < to
        ? { layer: layerByRank.get(from)!, upper: edge.from, lower: edge.to }
        : { layer: layerByRank.get(to)!, upper: edge.to, lower: edge.from },
    ]
  })
  const original = rankKeys.map((rank) => ranksByIndex.get(rank)!.map((node) => node.id))
  const initialCrossings = layerCrossings(original, links)
  if (initialCrossings === 0) return

  const best = Array.from({ length: CROSSING_SWEEPS }).reduce(
    (state: { current: string[][]; best: string[][]; crossings: number }, _, sweep) => {
      const current = sweepLayers(state.current, links, sweep % 2 === 0)
      const crossings = layerCrossings(current, links)
      return crossings < state.crossings ? { current, best: current, crossings } : { ...state, current }
    },
    { current: original, best: original, crossings: initialCrossings },
  ).best
  if (best === original) return

  const nodeById = new Map(diagram.nodes.map((node) => [node.id, node]))
  for (const [index, rank] of rankKeys.entries()) {
    ranksByIndex.set(
      rank,
      best[index]!.map((id) => nodeById.get(id)!),
    )
  }
}

export function sweepLayers(
  layers: readonly string[][],
  links: readonly { layer: number; upper: string; lower: string }[],
  down: boolean,
): string[][] {
  const next = layers.map((layer) => [...layer])
  const indices = next.map((_, index) => index)
  for (const index of down ? indices.slice(1) : indices.slice(0, -1).reverse()) {
    const fixed = next[down ? index - 1 : index + 1]!
    const keys = new Map(
      next[index]!.map((id, position) => {
        const neighbors = links.flatMap((link) => {
          if (down && link.layer === index - 1 && link.lower === id) return [fixed.indexOf(link.upper)]
          if (!down && link.layer === index && link.upper === id) return [fixed.indexOf(link.lower)]
          return []
        })
        if (neighbors.length === 0) return [id, position]
        return [id, neighbors.reduce((total, neighbor) => total + neighbor, 0) / neighbors.length]
      }),
    )
    next[index] = next[index]!.toSorted((a, b) => keys.get(a)! - keys.get(b)!)
  }
  return next
}

export function layerCrossings(
  layers: readonly string[][],
  links: readonly { layer: number; upper: string; lower: string }[],
): number {
  const position = new Map(layers.flatMap((layer) => layer.map((id, index) => [id, index] as const)))
  return links.reduce(
    (total, link, index) =>
      total +
      links
        .slice(index + 1)
        .filter(
          (other) =>
            other.layer === link.layer &&
            (position.get(link.upper)! - position.get(other.upper)!) *
              (position.get(link.lower)! - position.get(other.lower)!) <
              0,
        ).length,
    0,
  )
}

export function collectDescendantSubgraphIds(diagram: FlowchartDiagram, subgraphId: string): Set<string> {
  const ids = new Set<string>()
  for (const child of diagram.subgraphs ?? []) {
    if (child.parentId !== subgraphId) continue
    ids.add(child.id)
    for (const nested of collectDescendantSubgraphIds(diagram, child.id)) ids.add(nested)
  }
  return ids
}

export function subgraphContainsEndpoint(
  diagram: FlowchartDiagram,
  subgraph: FlowchartSubgraph,
  endpointId: string,
): boolean {
  return (
    collectSubgraphNodeIds(diagram, subgraph.id).has(endpointId) ||
    collectDescendantSubgraphIds(diagram, subgraph.id).has(endpointId)
  )
}

export function edgeDirection(diagram: FlowchartDiagram, edge: FlowchartEdge): FlowchartDirection {
  for (const subgraph of [...(diagram.subgraphs ?? [])].reverse()) {
    if (!subgraph.direction) continue
    if (subgraphContainsEndpoint(diagram, subgraph, edge.from) && subgraphContainsEndpoint(diagram, subgraph, edge.to))
      return subgraph.direction
  }
  return diagram.direction
}

export function collectSubgraphNodeIds(diagram: FlowchartDiagram, subgraphId: string): Set<string> {
  const nodeIds = new Set<string>()
  for (const subgraph of diagram.subgraphs ?? []) {
    if (subgraph.id !== subgraphId && subgraph.parentId !== subgraphId) continue
    for (const nodeId of subgraph.nodeIds) nodeIds.add(nodeId)
    if (subgraph.parentId === subgraphId) {
      for (const nodeId of collectSubgraphNodeIds(diagram, subgraph.id)) nodeIds.add(nodeId)
    }
  }
  return nodeIds
}
