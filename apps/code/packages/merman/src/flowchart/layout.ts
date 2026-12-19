import { splitDiagramLines } from "../core/text.js"
import { flowchartHorizontalLabelRankGap, flowchartLabelWidth } from "./labels.js"
import type { FlowchartDiagramRenderOptions } from "./options.js"
import { avoidFlowchartFrameBorders, routeFlowchartEdges } from "./routing.js"
import { DiagramLayoutError } from "../diagnostics.js"
import type {
  FlowchartDiagram,
  FlowchartDirection,
  FlowchartEdge,
  FlowchartEdgeRoute,
  FlowchartNode,
  FlowchartNodeBounds,
  FlowchartPoint,
  FlowchartSubgraphBounds,
} from "./types.js"

import {
  DEFAULT_MIN_NODE_GAP,
  DEFAULT_MIN_RANK_GAP,
  DEFAULT_MIN_VERTICAL_RANK_GAP,
  COMPACT_MIN_RANK_GAP,
  COMPACT_MIN_VERTICAL_RANK_GAP,
  SUBGRAPH_PADDING_X,
  MIN_SUBGRAPH_VERTICAL_EDGE_GAP,
  MIN_SUBGRAPH_HORIZONTAL_EDGE_GAP,
  type FlowchartLayout,
  type FlowchartBounds,
  isHorizontalDirection,
  visualLength,
  normalizePositiveInt,
  nodeSize,
  translateBounds,
  translateRoutes,
  freezeRouteLabelPoints,
  boundsFromChildren,
  subgraphBoundFromChildren,
  labelSlot,
  routeOverlapsSlot,
  chooseSubgraphLabelSide,
  subgraphRouteBounds,
  routeRenderBounds,
  layoutRankedNodes,
  collectDescendantSubgraphIds,
  edgeDirection,
  collectSubgraphNodeIds,
} from "./layout-ranks.js"
export {
  DEFAULT_MIN_NODE_GAP,
  DEFAULT_MIN_BRANCH_LABEL_GAP,
  DEFAULT_MIN_RANK_GAP,
  DEFAULT_MIN_VERTICAL_RANK_GAP,
  COMPACT_MIN_RANK_GAP,
  COMPACT_MIN_VERTICAL_RANK_GAP,
  visualLength,
  normalizePositiveInt,
  type FlowchartLayout,
} from "./layout-ranks.js"

function layoutLocalSubgraphDirections(
  diagram: FlowchartDiagram,
  nodeBounds: Map<string, FlowchartNodeBounds>,
  minNodeGap: number,
  requestedMinRankGap: number,
  targetWidth?: number,
): boolean {
  let wrapped = false
  const subgraphs = diagram.subgraphs ?? []
  const subgraphById = new Map(subgraphs.map((subgraph) => [subgraph.id, subgraph]))
  for (const subgraph of [...subgraphs].reverse()) {
    let parent = subgraph.parentId ? subgraphById.get(subgraph.parentId) : undefined
    while (parent && !parent.direction) parent = parent.parentId ? subgraphById.get(parent.parentId) : undefined
    const direction =
      subgraph.direction ??
      (parent && subgraphs.filter((child) => child.parentId === parent.id).length > 1 ? parent.direction : undefined)
    if (!direction || direction === diagram.direction) continue
    const childSubgraphs = subgraphs.filter((child) => child.parentId === subgraph.id)
    const coveredNodeIds = new Set(childSubgraphs.flatMap((child) => [...collectSubgraphNodeIds(diagram, child.id)]))
    const items = [
      ...childSubgraphs.flatMap((child) => {
        const nodeIds = [...collectSubgraphNodeIds(diagram, child.id)]
        const content = boundsFromChildren(nodeIds.flatMap((id) => nodeBounds.get(id) ?? []))
        const bounds = content ? subgraphBoundFromChildren(child.id, child.label, [content]) : undefined
        return bounds ? [{ id: `subgraph:${child.id}`, nodeIds, bounds, childId: child.id }] : []
      }),
      ...subgraph.nodeIds.flatMap((id) => {
        if (coveredNodeIds.has(id)) return []
        const bounds = nodeBounds.get(id)
        return bounds ? [{ id, nodeIds: [id], bounds, childId: undefined }] : []
      }),
    ]
    if (items.length === 0) continue

    const currentBounds = boundsFromChildren(items.map((item) => item.bounds))
    if (!currentBounds) continue

    const itemByEndpoint = new Map<string, string>()
    for (const item of items) {
      for (const nodeId of item.nodeIds) itemByEndpoint.set(nodeId, item.id)
      if (item.childId) {
        itemByEndpoint.set(item.childId, item.id)
        for (const nestedId of collectDescendantSubgraphIds(diagram, item.childId)) {
          itemByEndpoint.set(nestedId, item.id)
        }
      }
    }
    const nodes = items.map((item): FlowchartNode => ({ id: item.id, label: item.id, shape: "box" }))
    const localDiagram: FlowchartDiagram = {
      direction,
      nodes,
      edges: diagram.edges.flatMap((edge) => {
        const from = itemByEndpoint.get(edge.from)
        const to = itemByEndpoint.get(edge.to)
        return from && to && from !== to ? [{ ...edge, from, to }] : []
      }),
      subgraphs: [],
    }
    const itemSizes = new Map(
      items.map((item) => [item.id, { width: item.bounds.width, height: item.bounds.height, lines: [item.id] }]),
    )
    const localLayout = layoutRankedNodes(
      localDiagram,
      direction,
      itemSizes,
      Math.max(minNodeGap, SUBGRAPH_PADDING_X * 2 + 1),
      requestedMinRankGap,
      targetWidth,
    )
    const localBounds = localLayout.bounds
    wrapped ||= localLayout.wrapped
    const localExtent = boundsFromChildren([...localBounds.values()])
    if (!localExtent) continue

    const targetLeft = currentBounds.left + Math.floor((currentBounds.width - localExtent.width) / 2)
    const targetTop = currentBounds.top + Math.floor((currentBounds.height - localExtent.height) / 2)
    const dx = targetLeft - localExtent.left
    const dy = targetTop - localExtent.top

    const translations = new Map<string, { dx: number; dy: number }>()
    for (const item of items) {
      const bound = localBounds.get(item.id)!
      const itemDx = bound.left + dx - item.bounds.left
      const itemDy = bound.top + dy - item.bounds.top
      for (const nodeId of item.nodeIds) translations.set(nodeId, { dx: itemDx, dy: itemDy })
    }

    let groupOffset = { x: 0, y: 0 }
    if (targetWidth !== undefined) {
      const localNodeIds = new Set(translations.keys())
      const external = [...nodeBounds.entries()].filter(([id]) => !localNodeIds.has(id)).map(([, bound]) => bound)
      const overlaps = (offset: FlowchartPoint) =>
        [...translations].some(([id, translation]) => {
          const bound = nodeBounds.get(id)!
          const left = bound.left + translation.dx + offset.x
          const top = bound.top + translation.dy + offset.y
          return external.some(
            (other) =>
              left < other.left + other.width + minNodeGap &&
              left + bound.width + minNodeGap > other.left &&
              top < other.top + other.height + minNodeGap &&
              top + bound.height + minNodeGap > other.top,
          )
        })
      if (overlaps(groupOffset)) {
        const vertical = !isHorizontalDirection(diagram.direction)
        const sign = diagram.direction === "RL" || diagram.direction === "BT" ? -1 : 1
        let found = false
        search: for (let distance = 1; distance < 1_000; distance++) {
          const candidates = vertical
            ? [
                { x: 0, y: sign * distance },
                { x: 0, y: -sign * distance },
                { x: distance, y: 0 },
                { x: -distance, y: 0 },
              ]
            : [
                { x: sign * distance, y: 0 },
                { x: -sign * distance, y: 0 },
                { x: 0, y: distance },
                { x: 0, y: -distance },
              ]
          for (const candidate of candidates) {
            if (overlaps(candidate)) continue
            groupOffset = candidate
            found = true
            break search
          }
        }
        if (!found) throw new DiagramLayoutError(`Subgraph ${subgraph.id} has no collision-free responsive position`)
      }
    }

    for (const [nodeId, translation] of translations) {
      const nodeBound = nodeBounds.get(nodeId)
      if (nodeBound) translateBounds(nodeBound, translation.dx + groupOffset.x, translation.dy + groupOffset.y)
    }
  }
  return wrapped
}

function rankGraphComponents(
  ids: readonly string[],
  outgoing: ReadonlyMap<string, ReadonlySet<string>>,
): Map<string, number> {
  const reachable = new Map<string, Set<string>>()
  for (const id of ids) {
    const seen = new Set<string>()
    const queue = [id]
    for (let index = 0; index < queue.length; index++) {
      const current = queue[index]!
      if (seen.has(current)) continue
      seen.add(current)
      queue.push(...(outgoing.get(current) ?? []))
    }
    reachable.set(id, seen)
  }

  const componentById = new Map<string, number>()
  const components: string[][] = []
  for (const id of ids) {
    if (componentById.has(id)) continue
    const component = ids.filter(
      (candidate) =>
        !componentById.has(candidate) && reachable.get(id)!.has(candidate) && reachable.get(candidate)!.has(id),
    )
    const componentIndex = components.length
    components.push(component)
    for (const member of component) componentById.set(member, componentIndex)
  }

  const componentOutgoing = new Map(components.map((_, index) => [index, new Set<number>()]))
  const incoming = new Map(components.map((_, index) => [index, 0]))
  for (const [from, targets] of outgoing) {
    const fromComponent = componentById.get(from)!
    for (const to of targets) {
      const toComponent = componentById.get(to)!
      if (fromComponent === toComponent || componentOutgoing.get(fromComponent)!.has(toComponent)) continue
      componentOutgoing.get(fromComponent)!.add(toComponent)
      incoming.set(toComponent, incoming.get(toComponent)! + 1)
    }
  }

  const componentRanks = new Map<number, number>()
  const queue = components.map((_, index) => index).filter((index) => incoming.get(index) === 0)
  for (const component of queue) componentRanks.set(component, 0)
  for (let index = 0; index < queue.length; index++) {
    const component = queue[index]!
    for (const to of componentOutgoing.get(component)!) {
      componentRanks.set(to, Math.max(componentRanks.get(to) ?? 0, componentRanks.get(component)! + 1))
      incoming.set(to, incoming.get(to)! - 1)
      if (incoming.get(to) === 0) queue.push(to)
    }
  }

  return new Map(ids.map((id) => [id, componentRanks.get(componentById.get(id)!) ?? 0]))
}

function separateTopLevelItems(
  diagram: FlowchartDiagram,
  nodeBounds: Map<string, FlowchartNodeBounds>,
  subgraphBounds: ReadonlyMap<string, FlowchartSubgraphBounds>,
  gap: number,
  targetWidth?: number,
): boolean {
  const hasLocalDirection = (diagram.subgraphs ?? []).some(
    (subgraph) => subgraph.direction && subgraph.direction !== diagram.direction,
  )
  const coveredNodeIds = new Set<string>()
  const items: {
    id: string
    bounds: FlowchartBounds
    nodeIds: Set<string>
    rank: number
  }[] = []
  const itemByEndpoint = new Map<string, string>()
  const subgraphs = diagram.subgraphs ?? []
  const topLevelIds = new Set(subgraphs.filter((subgraph) => !subgraph.parentId).map((subgraph) => subgraph.id))
  const subgraphById = new Map(subgraphs.map((subgraph) => [subgraph.id, subgraph]))
  const topLevelSubgraphId = (id: string): string => {
    let current = subgraphById.get(id)
    while (current?.parentId) current = subgraphById.get(current.parentId)
    return current?.id ?? id
  }
  for (const subgraph of subgraphs) {
    if (subgraph.parentId) continue
    const bounds = subgraphBounds.get(subgraph.id)
    const nodeIds = collectSubgraphNodeIds(diagram, subgraph.id)
    if (!bounds || nodeIds.size === 0) continue
    items.push({ id: subgraph.id, bounds, nodeIds, rank: 0 })
    itemByEndpoint.set(subgraph.id, subgraph.id)
    for (const nodeId of nodeIds) {
      coveredNodeIds.add(nodeId)
      itemByEndpoint.set(nodeId, subgraph.id)
    }
  }
  for (const subgraph of subgraphs) itemByEndpoint.set(subgraph.id, topLevelSubgraphId(subgraph.id))

  for (const node of diagram.nodes) {
    if (coveredNodeIds.has(node.id)) continue
    const bounds = nodeBounds.get(node.id)
    if (!bounds) continue
    items.push({ id: node.id, bounds, nodeIds: new Set([node.id]), rank: 0 })
    itemByEndpoint.set(node.id, node.id)
  }
  if (items.length < 2) return false

  const horizontal = isHorizontalDirection(diagram.direction)
  const moveItem = (item: (typeof items)[number], dx: number, dy: number): void => {
    for (const nodeId of item.nodeIds) {
      const bounds = nodeBounds.get(nodeId)
      if (bounds) translateBounds(bounds, dx, dy)
    }
    if (!topLevelIds.has(item.id)) return
    for (const subgraph of subgraphs) {
      if (topLevelSubgraphId(subgraph.id) !== item.id) continue
      const bounds = subgraphBounds.get(subgraph.id)
      if (bounds) translateBounds(bounds, dx, dy)
    }
  }
  const nodeIds = new Set(diagram.nodes.map((node) => node.id))
  const minSubgraphEdgeGap = (fromItemId: string, toItemId: string): number => {
    const matching = diagram.edges.filter(
      (edge) =>
        !edge.orderOnly &&
        (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) &&
        itemByEndpoint.get(edge.from) === fromItemId &&
        itemByEndpoint.get(edge.to) === toItemId,
    )
    if (matching.length === 0) return gap
    const labelRequirements = matching.map((edge) =>
      !edge.label
        ? 0
        : horizontal
          ? flowchartHorizontalLabelRankGap(flowchartLabelWidth(edge.label, visualLength))
          : splitDiagramLines(edge.label).length + 2,
    )
    return Math.max(
      gap,
      horizontal ? MIN_SUBGRAPH_HORIZONTAL_EDGE_GAP : MIN_SUBGRAPH_VERTICAL_EDGE_GAP,
      ...labelRequirements,
    )
  }
  if (hasLocalDirection) {
    const outgoing = new Map(items.map((item) => [item.id, new Set<string>()]))
    for (const edge of diagram.edges) {
      const from = itemByEndpoint.get(edge.from)
      const to = itemByEndpoint.get(edge.to)
      if (from && to && from !== to) outgoing.get(from)?.add(to)
    }
    const ranks = rankGraphComponents(
      items.map((item) => item.id),
      outgoing,
    )
    items.sort(
      (a, b) =>
        ranks.get(a.id)! - ranks.get(b.id)! ||
        (horizontal ? a.bounds.centerX - b.bounds.centerX : a.bounds.centerY - b.bounds.centerY),
    )
    let cursor: number | undefined
    let previousId: string | undefined
    let moved = false
    for (const item of items) {
      const start = horizontal ? item.bounds.left : item.bounds.top
      const size = horizontal ? item.bounds.width : item.bounds.height
      if (cursor === undefined) {
        cursor = start + size
        previousId = item.id
        continue
      }
      const pairGap = previousId
        ? Math.max(minSubgraphEdgeGap(previousId, item.id), minSubgraphEdgeGap(item.id, previousId))
        : gap
      const shift = cursor + pairGap - start
      moved ||= shift !== 0
      moveItem(item, horizontal ? shift : 0, horizontal ? 0 : shift)
      cursor = start + shift + size
      previousId = item.id
    }
    return moved
  }

  const rankedItems = items.filter((item) => topLevelIds.has(item.id))
  const reversed = diagram.direction === "RL" || diagram.direction === "BT"
  const primaryStart = (bound: FlowchartBounds): number => {
    const start = horizontal ? bound.left : bound.top
    const size = horizontal ? bound.width : bound.height
    return reversed ? -(start + size) : start
  }
  const primaryEnd = (bound: FlowchartBounds): number => primaryStart(bound) + (horizontal ? bound.width : bound.height)
  const ensureSubgraphEdgeItemClearance = (): boolean => {
    const allItemById = new Map(items.map((item) => [item.id, item]))
    const endpoints = new Map<string, FlowchartBounds>([...subgraphBounds, ...nodeBounds])
    let adjusted = false
    for (const edge of diagram.edges) {
      if (edge.orderOnly || (nodeIds.has(edge.from) && nodeIds.has(edge.to))) continue
      const fromItem = allItemById.get(itemByEndpoint.get(edge.from) ?? "")
      const toItem = allItemById.get(itemByEndpoint.get(edge.to) ?? "")
      const fromBound = endpoints.get(edge.from)
      const toBound = endpoints.get(edge.to)
      if (!fromItem || !toItem || fromItem === toItem || !fromBound || !toBound) continue
      if (primaryStart(toBound) <= primaryStart(fromBound)) continue
      const required = minSubgraphEdgeGap(fromItem.id, toItem.id)
      const deficit = primaryEnd(fromBound) + required - primaryStart(toBound)
      if (deficit <= 0) continue
      adjusted = true
      const toStart = primaryStart(toItem.bounds)
      const offset = reversed ? -deficit : deficit
      for (const candidate of items) {
        if (candidate !== toItem && primaryStart(candidate.bounds) < toStart) continue
        if (candidate === fromItem) continue
        moveItem(candidate, horizontal ? offset : 0, horizontal ? 0 : offset)
      }
    }
    return adjusted
  }
  if (rankedItems.length < 2) return ensureSubgraphEdgeItemClearance()

  const itemById = new Map(rankedItems.map((item) => [item.id, item]))
  const outgoing = new Map(rankedItems.map((item) => [item.id, new Set<string>()]))
  for (const edge of diagram.edges) {
    const from = itemByEndpoint.get(edge.from)
    const to = itemByEndpoint.get(edge.to)
    if (!from || !to || from === to || !itemById.has(from) || !itemById.has(to) || outgoing.get(from)!.has(to)) continue
    outgoing.get(from)!.add(to)
  }

  const ranks = rankGraphComponents(
    rankedItems.map((item) => item.id),
    outgoing,
  )
  for (const item of rankedItems) item.rank = ranks.get(item.id)!

  const itemsByRank = Map.groupBy(rankedItems, (item) => item.rank)
  const rankKeys = [...itemsByRank.keys()].sort((a, b) => a - b)
  let previousEnd: number | undefined
  let previousRankItems: (typeof items)[number][] = []
  let moved = false
  for (const rank of rankKeys) {
    const rankItems = itemsByRank.get(rank)!
    const start = Math.min(...rankItems.map((item) => primaryStart(item.bounds)))
    const end = Math.max(...rankItems.map((item) => primaryEnd(item.bounds)))
    if (previousEnd === undefined) {
      previousEnd = end
      previousRankItems = rankItems
      continue
    }
    const rankGap = Math.max(
      gap,
      ...previousRankItems.flatMap((prev) => rankItems.map((curr) => minSubgraphEdgeGap(prev.id, curr.id))),
    )
    const shift = Math.max(0, previousEnd + rankGap - start)
    if (shift > 0) {
      moved = true
      for (const item of rankItems) {
        const offset = reversed ? -shift : shift
        moveItem(item, horizontal ? offset : 0, horizontal ? 0 : offset)
      }
    }
    previousEnd = end + shift
    previousRankItems = rankItems
  }

  for (const rank of rankKeys) {
    const rankItems = itemsByRank
      .get(rank)!
      .toSorted((a, b) => (horizontal ? a.bounds.top - b.bounds.top : a.bounds.left - b.bounds.left))
    let crossCursor: number | undefined
    for (const item of rankItems) {
      const start = horizontal ? item.bounds.top : item.bounds.left
      const size = horizontal ? item.bounds.height : item.bounds.width
      if (crossCursor === undefined) {
        crossCursor = start + size + gap
        continue
      }
      const shift = Math.max(0, crossCursor - start)
      if (shift > 0) {
        moved = true
        moveItem(item, horizontal ? 0 : shift, horizontal ? shift : 0)
      }
      crossCursor = start + shift + size + gap
    }
  }
  if (targetWidth !== undefined && !horizontal) {
    const intersects = (left: (typeof items)[number], right: (typeof items)[number]): boolean =>
      [...left.nodeIds].some((leftId) => {
        const leftBounds = nodeBounds.get(leftId)!
        return [...right.nodeIds].some((rightId) => {
          const rightBounds = nodeBounds.get(rightId)!
          return (
            leftBounds.left <= rightBounds.left + rightBounds.width - 1 &&
            leftBounds.left + leftBounds.width - 1 >= rightBounds.left &&
            leftBounds.top <= rightBounds.top + rightBounds.height - 1 &&
            leftBounds.top + leftBounds.height - 1 >= rightBounds.top
          )
        })
      })
    for (let rightIndex = 1; rightIndex < items.length; rightIndex++) {
      const right = items[rightIndex]!
      for (let leftIndex = 0; leftIndex < rightIndex; leftIndex++) {
        const left = items[leftIndex]!
        if (!intersects(left, right)) continue
        const leftBounds = boundsFromChildren([...left.nodeIds].map((id) => nodeBounds.get(id)!))!
        const rightBounds = boundsFromChildren([...right.nodeIds].map((id) => nodeBounds.get(id)!))!
        const shift = reversed
          ? leftBounds.top - gap - (rightBounds.top + rightBounds.height)
          : leftBounds.top + leftBounds.height + gap - rightBounds.top
        moved ||= shift !== 0
        moveItem(right, 0, shift)
      }
    }
  }
  moved = ensureSubgraphEdgeItemClearance() || moved
  return moved
}

function layoutSubgraphs(
  diagram: FlowchartDiagram,
  nodeBounds: Map<string, FlowchartNodeBounds>,
  routes: readonly FlowchartEdgeRoute[],
): Map<string, FlowchartSubgraphBounds> {
  const subgraphBounds = new Map<string, FlowchartSubgraphBounds>()
  const subgraphs = diagram.subgraphs ?? []
  const nodeIds = new Set(diagram.nodes.map((node) => node.id))

  for (const subgraph of [...subgraphs].reverse()) {
    const children: FlowchartBounds[] = []
    for (const nodeId of subgraph.nodeIds) {
      const bound = nodeBounds.get(nodeId)
      if (bound) children.push(bound)
    }
    children.push(...subgraphRouteBounds(new Set(subgraph.nodeIds), routes))
    for (const childSubgraph of subgraphs) {
      if (childSubgraph.parentId !== subgraph.id) continue
      const bound = subgraphBounds.get(childSubgraph.id)
      if (bound) children.push(bound)
    }
    if (children.length > 0) {
      const bound = subgraphBoundFromChildren(subgraph.id, subgraph.label, children)
      bound.labelSide = chooseSubgraphLabelSide(bound, routes, nodeIds)
      subgraphBounds.set(subgraph.id, bound)
    }
  }

  return subgraphBounds
}

function layoutFlowchartWithDirection(
  sourceDiagram: FlowchartDiagram,
  options: FlowchartDiagramRenderOptions,
  direction: FlowchartDirection,
  responsiveFallback = false,
): FlowchartLayout {
  const diagram = direction === sourceDiagram.direction ? sourceDiagram : { ...sourceDiagram, direction }
  const horizontal = isHorizontalDirection(direction)
  const minNodeGap = normalizePositiveInt(options.minNodeGap, DEFAULT_MIN_NODE_GAP)
  const requestedMinRankGap = normalizePositiveInt(
    options.minRankGap,
    options.compact
      ? horizontal
        ? COMPACT_MIN_RANK_GAP
        : COMPACT_MIN_VERTICAL_RANK_GAP
      : horizontal
        ? DEFAULT_MIN_RANK_GAP
        : DEFAULT_MIN_VERTICAL_RANK_GAP,
  )
  const sizes = new Map(diagram.nodes.map((node) => [node.id, nodeSize(node)]))
  const targetWidth =
    !horizontal && options.layoutMaxWidth !== undefined && Number.isFinite(options.layoutMaxWidth)
      ? Math.max(1, Math.trunc(options.layoutMaxWidth))
      : undefined
  const ranked = layoutRankedNodes(diagram, direction, sizes, minNodeGap, requestedMinRankGap, targetWidth)
  const bounds = ranked.bounds
  const responsive = layoutLocalSubgraphDirections(diagram, bounds, minNodeGap, requestedMinRankGap, targetWidth)
  const directionAligned = responsiveFallback || responsive || ranked.wrapped
  const nodeIds = new Set(diagram.nodes.map((node) => node.id))
  const hasSubgraphEndpoints = diagram.edges.some(
    (edge) => !edge.orderOnly && (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)),
  )
  const memberDiagram = hasSubgraphEndpoints
    ? { ...diagram, edges: diagram.edges.filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to)) }
    : diagram
  const route = (
    frames?: ReadonlyMap<string, FlowchartSubgraphBounds>,
    targetDiagram: FlowchartDiagram = memberDiagram,
    lockedRoutes?: ReadonlyMap<FlowchartEdge, FlowchartEdgeRoute>,
  ) =>
    routeFlowchartEdges(
      targetDiagram,
      bounds,
      (edge) => edgeDirection(diagram, edge),
      frames,
      targetWidth,
      directionAligned,
      lockedRoutes,
    )

  const subgraphs = diagram.subgraphs ?? []
  let subgraphBounds = new Map<string, FlowchartSubgraphBounds>()
  let routes: FlowchartEdgeRoute[]
  if (subgraphs.length === 0) {
    routes = route(undefined, diagram)
  } else {
    routes = route()
    subgraphBounds = layoutSubgraphs(diagram, bounds, routes)
    const moved = separateTopLevelItems(
      diagram,
      bounds,
      subgraphBounds,
      Math.max(1, Math.floor(requestedMinRankGap / 2)),
      targetWidth,
    )
    if (moved) {
      routes = route()
      subgraphBounds = layoutSubgraphs(diagram, bounds, routes)
    }
    routes = route(subgraphBounds)
    subgraphBounds = layoutSubgraphs(diagram, bounds, routes)
    // Frame-aware routes can expand a group after initial separation. Move the expanded frame rigidly
    // before rerouting so external edges cannot grow it back across neighboring top-level items.
    const expanded = separateTopLevelItems(
      diagram,
      bounds,
      subgraphBounds,
      Math.max(1, Math.floor(requestedMinRankGap / 2)),
      targetWidth,
    )
    if (expanded) routes = route(subgraphBounds)
    if (hasSubgraphEndpoints) {
      const locked = new Map(routes.map((memberRoute) => [memberRoute.edge, memberRoute]))
      for (const edge of diagram.edges) {
        if (edge.orderOnly || nodeIds.has(edge.from)) continue
        const sourceFrame = subgraphBounds.get(edge.from)
        const targetBound = bounds.get(edge.to) ?? subgraphBounds.get(edge.to)
        if (!sourceFrame || !targetBound || sourceFrame.labelSide !== "top") continue
        if (!isHorizontalDirection(edgeDirection(diagram, edge)) && targetBound.centerY < sourceFrame.centerY) {
          const bottomSlot = labelSlot(sourceFrame, "bottom")
          if (!routes.some((route) => routeOverlapsSlot(route, sourceFrame, bottomSlot, nodeIds))) {
            sourceFrame.labelSide = "bottom"
          }
        }
      }
      routes = route(subgraphBounds, diagram, locked)
      let labelSideChanged = false
      for (const bound of subgraphBounds.values()) {
        const nextSide = chooseSubgraphLabelSide(bound, routes, nodeIds)
        if (nextSide !== bound.labelSide) {
          bound.labelSide = nextSide
          labelSideChanged = true
        }
      }
      if (labelSideChanged) routes = route(subgraphBounds, diagram, locked)
    }
    avoidFlowchartFrameBorders(routes, bounds, subgraphBounds)
  }
  freezeRouteLabelPoints(routes)
  const allBounds = [...bounds.values(), ...subgraphBounds.values(), ...routeRenderBounds(routes)]
  const dx = Math.max(0, -Math.min(0, ...allBounds.map((bound) => bound.left)))
  const dy = Math.max(0, -Math.min(0, ...allBounds.map((bound) => bound.top)))
  if (dx > 0 || dy > 0) {
    for (const bound of allBounds) translateBounds(bound, dx, dy)
    translateRoutes(routes, dx, dy)
  }

  const maxX = Math.max(0, ...allBounds.map((bound) => bound.left + bound.width))
  const maxY = Math.max(0, ...allBounds.map((bound) => bound.top + bound.height))
  return { diagram, bounds, routes, subgraphBounds, width: maxX + 4, height: maxY + 4 }
}

export function layoutFlowchartDiagram(
  sourceDiagram: FlowchartDiagram,
  options: FlowchartDiagramRenderOptions = {},
): FlowchartLayout {
  const direction = options.direction ?? sourceDiagram.direction
  const layout = layoutFlowchartWithDirection(sourceDiagram, options, direction)
  const maxWidth = options.layoutMaxWidth
  if (!isHorizontalDirection(direction) || maxWidth === undefined || !Number.isFinite(maxWidth)) return layout
  if (layout.width <= Math.max(1, Math.trunc(maxWidth))) return layout

  return layoutFlowchartWithDirection(sourceDiagram, options, direction === "RL" ? "BT" : "TD", true)
}
