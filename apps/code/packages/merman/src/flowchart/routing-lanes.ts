import {
  advanceCoordinate,
  afterFarthestCoordinate,
  beforeNearestCoordinate,
  boundsCenter,
  boundsSidePoint,
  centerCoordinate,
  coordinate,
  keepAfter,
  keepBefore,
  lane,
  oppositeSide,
  orthogonalPath,
  pathThrough,
  pathViaLane,
  sideForDirection,
  snapCoordinate,
  shiftPoint,
  withCoordinate,
  type DiagramAxis,
  type DiagramDirection,
  type DiagramLane,
  type DiagramSide,
} from "../core/geometry.js"
import { diagramTextWidth, splitDiagramLines } from "../core/text.js"
import { flowchartRouteLabelLayout } from "./labels.js"
import type {
  FlowchartDiagram,
  FlowchartDirection,
  FlowchartEdge,
  FlowchartEdgeRoute,
  FlowchartEndpointBounds,
  FlowchartPoint,
  FlowchartSubgraph,
  FlowchartSubgraphBounds,
} from "./types.js"

export { directionBetween as flowchartDirectionBetween } from "../core/geometry.js"

export const BUS_CLEARANCE = 3
export const NODE_CLEARANCE = 2
export const ROUTING_CANDIDATE_BUDGET = 1024
export type HorizontalTravel = Extract<DiagramDirection, "left" | "right">
export type VerticalTravel = Extract<DiagramDirection, "up" | "down">
export type PortRole = "source" | "target"

export interface EdgeRecord {
  edge: FlowchartEdge
  sourcePort: FlowchartPoint
  targetPort: FlowchartPoint
}

export function isVerticalDirection(direction: FlowchartDirection): boolean {
  return direction === "TB" || direction === "TD" || direction === "BT"
}

export function verticalTravel(from: FlowchartEndpointBounds, to: FlowchartEndpointBounds): VerticalTravel {
  return centerCoordinate(to, "y") >= centerCoordinate(from, "y") ? "down" : "up"
}

export function isVerticalBackEdge(
  from: FlowchartEndpointBounds,
  to: FlowchartEndpointBounds,
  direction: FlowchartDirection,
): boolean {
  return direction === "BT"
    ? centerCoordinate(to, "y") > centerCoordinate(from, "y")
    : centerCoordinate(to, "y") < centerCoordinate(from, "y")
}

export function isHorizontalBackEdge(
  from: FlowchartEndpointBounds,
  to: FlowchartEndpointBounds,
  direction: FlowchartDirection,
): boolean {
  return direction === "RL"
    ? centerCoordinate(to, "x") > centerCoordinate(from, "x")
    : centerCoordinate(to, "x") < centerCoordinate(from, "x")
}

export function horizontalTravel(
  from: FlowchartEndpointBounds,
  to: FlowchartEndpointBounds,
  direction: FlowchartDirection,
): HorizontalTravel {
  const targetIsRight = centerCoordinate(to, "x") > centerCoordinate(from, "x")
  const targetIsSameOrRight = centerCoordinate(to, "x") >= centerCoordinate(from, "x")
  return direction === "RL" ? (targetIsRight ? "right" : "left") : targetIsSameOrRight ? "right" : "left"
}

export function isSubgraphBounds(bounds: FlowchartEndpointBounds): bounds is FlowchartSubgraphBounds {
  return "labelSide" in bounds
}

export function clearSubgraphTitlePort(
  bounds: FlowchartEndpointBounds,
  port: FlowchartPoint,
  role: PortRole,
): FlowchartPoint {
  if (role !== "source" || !isSubgraphBounds(bounds) || bounds.label.length === 0) return port
  const connector = flowchartSourceConnector(bounds, port)
  const title = subgraphTitleBounds(bounds)
  const overlapsTitle =
    connector.y >= title.top &&
    connector.y < title.top + title.height &&
    connector.x >= title.left &&
    connector.x < title.left + title.width
  if (!overlapsTitle) return port
  const afterTitleX = title.left + title.width
  if (afterTitleX <= bounds.left + bounds.width - 2) return { x: afterTitleX, y: port.y }
  if (title.left - 1 >= bounds.left + 1) return { x: title.left - 1, y: port.y }
  return port
}

export function endpointSidePoint(bounds: FlowchartEndpointBounds, side: DiagramSide, role: PortRole): FlowchartPoint {
  return clearSubgraphTitlePort(bounds, boundsSidePoint(bounds, side), role)
}

export function verticalBackEdgePath(
  from: FlowchartEndpointBounds,
  to: FlowchartEndpointBounds,
  leftBoundary?: number,
): FlowchartPoint[] {
  const start = endpointSidePoint(from, "left", "source")
  const end = endpointSidePoint(to, "left", "target")
  const busX = Math.min(
    afterFarthestCoordinate([start, end], "x", "left", BUS_CLEARANCE),
    leftBoundary === undefined ? Number.POSITIVE_INFINITY : leftBoundary - BUS_CLEARANCE * 2,
  )
  return pathViaLane(start, lane("x", busX), end)
}

export function verticalForwardEdgePath(from: FlowchartEndpointBounds, to: FlowchartEndpointBounds): FlowchartPoint[] {
  const travel = verticalTravel(from, to)
  const startSide = sideForDirection(travel)
  const endSide = oppositeSide(startSide)
  const sourceCenter = boundsCenter(from)
  const targetCenter = boundsCenter(to)
  const snapped = withCoordinate(
    boundsSidePoint(from, startSide),
    "x",
    snapCoordinate(sourceCenter.x, targetCenter.x, 1),
  )
  const start = clearSubgraphTitlePort(from, snapped, "source")
  const end = endpointSidePoint(to, endSide, "target")
  return orthogonalPath(start, end, { preferredAxis: "y" })
}

export function horizontalBackEdgePath(from: FlowchartEndpointBounds, to: FlowchartEndpointBounds): FlowchartPoint[] {
  const start = endpointSidePoint(from, "top", "source")
  const end = endpointSidePoint(to, "top", "target")
  const busY = afterFarthestCoordinate([start, end], "y", "up", BUS_CLEARANCE)
  return pathViaLane(start, lane("y", busY), end)
}

export function horizontalEdgePath(
  from: FlowchartEndpointBounds,
  to: FlowchartEndpointBounds,
  direction: FlowchartDirection,
): FlowchartPoint[] {
  const overlapsHorizontally = from.left < to.left + to.width && to.left < from.left + from.width
  if (overlapsHorizontally) return verticalForwardEdgePath(from, to)

  if (isHorizontalBackEdge(from, to, direction)) return horizontalBackEdgePath(from, to)

  const travel = horizontalTravel(from, to, direction)
  const startSide = sideForDirection(travel)
  return orthogonalPath(
    endpointSidePoint(from, startSide, "source"),
    endpointSidePoint(to, oppositeSide(startSide), "target"),
    {
      preferredAxis: "x",
    },
  )
}

export function selfEdgePath(bounds: FlowchartEndpointBounds, laneOffset = 0): FlowchartPoint[] {
  const start = endpointSidePoint(bounds, "right", "source")
  const end = endpointSidePoint(bounds, "bottom", "target")
  const rightLaneX = bounds.left + bounds.width + BUS_CLEARANCE + laneOffset
  const bottomLaneY = bounds.top + bounds.height + 1 + laneOffset
  return [start, { x: rightLaneX, y: start.y }, { x: rightLaneX, y: bottomLaneY }, { x: end.x, y: bottomLaneY }, end]
}

export function parallelEdgePath(
  from: FlowchartEndpointBounds,
  to: FlowchartEndpointBounds,
  axis: DiagramAxis,
  laneCoordinate: number,
): FlowchartPoint[] {
  if (axis === "y") {
    const start = endpointSidePoint(from, "bottom", "source")
    const end = endpointSidePoint(to, "bottom", "target")
    return pathViaLane(start, lane("y", laneCoordinate), end)
  }

  const start = endpointSidePoint(from, "right", "source")
  const end = endpointSidePoint(to, "right", "target")
  return pathViaLane(start, lane("x", laneCoordinate), end)
}

export function labelHeight(edge: FlowchartEdge): number {
  return edge.label ? splitDiagramLines(edge.label).length : 0
}

export function rightRenderExtent(route: FlowchartEdgeRoute): number {
  let right = Math.max(...route.points.map((point) => point.x))
  if (route.edge.label) {
    const label = flowchartRouteLabelLayout(route, diagramTextWidth)
    right = Math.max(right, label.point.x + label.width - 1)
  }
  return right
}

export function parallelLaneAxis(from: FlowchartEndpointBounds, to: FlowchartEndpointBounds): DiagramAxis {
  return Math.abs(to.centerX - from.centerX) >= Math.abs(to.centerY - from.centerY) ? "y" : "x"
}

export function edgePath(
  from: FlowchartEndpointBounds,
  to: FlowchartEndpointBounds,
  direction: FlowchartDirection,
  leftBoundary?: number,
): FlowchartPoint[] {
  if (from.id === to.id) return selfEdgePath(from)
  if (!isVerticalDirection(direction)) return horizontalEdgePath(from, to, direction)
  const overlapsVertically = from.top < to.top + to.height && to.top < from.top + from.height
  if (overlapsVertically) {
    const travel: HorizontalTravel = centerCoordinate(to, "x") >= centerCoordinate(from, "x") ? "right" : "left"
    return orthogonalPath(
      endpointSidePoint(from, sideForDirection(travel), "source"),
      endpointSidePoint(to, oppositeSide(sideForDirection(travel)), "target"),
    )
  }
  return isVerticalBackEdge(from, to, direction)
    ? verticalBackEdgePath(from, to, leftBoundary)
    : verticalForwardEdgePath(from, to)
}

export function sourceFanOutLane(
  sourcePort: FlowchartPoint,
  targetPorts: readonly FlowchartPoint[],
  axis: DiagramAxis,
  travel: DiagramDirection,
): number {
  const sourceCoordinate = coordinate(sourcePort, axis)
  const unclamped = keepBefore(
    advanceCoordinate(coordinate(sourcePort, axis), travel, BUS_CLEARANCE),
    beforeNearestCoordinate(targetPorts, axis, travel, NODE_CLEARANCE),
    travel,
  )
  return keepAfter(unclamped, sourceCoordinate, travel)
}

export function reserveFanOutLane(
  sourcePort: FlowchartPoint,
  targetPorts: readonly FlowchartPoint[],
  axis: DiagramAxis,
  travel: DiagramDirection,
  reserved: Set<number>,
): number {
  const preferred = sourceFanOutLane(sourcePort, targetPorts, axis, travel)
  const boundary = beforeNearestCoordinate(targetPorts, axis, travel, NODE_CLEARANCE)
  const source = coordinate(sourcePort, axis)
  const available = (() => {
    let checked = 0
    for (let offset = 0; offset <= Math.abs(boundary - preferred) && checked < ROUTING_CANDIDATE_BUDGET; offset++) {
      checked++
      const candidate = advanceCoordinate(preferred, travel, offset)
      if (
        keepBefore(candidate, boundary, travel) === candidate &&
        keepAfter(candidate, source, travel) === candidate &&
        !reserved.has(candidate)
      ) {
        return candidate
      }
    }
    for (let offset = 1; offset <= Math.abs(preferred - source) && checked < ROUTING_CANDIDATE_BUDGET; offset++) {
      checked++
      const candidate = advanceCoordinate(preferred, travel, -offset)
      if (
        keepBefore(candidate, boundary, travel) === candidate &&
        keepAfter(candidate, source, travel) === candidate &&
        !reserved.has(candidate)
      ) {
        return candidate
      }
    }
  })()
  const routeLane = available ?? preferred
  reserved.add(routeLane)
  return routeLane
}

export function targetFanInLane(
  sourcePorts: readonly FlowchartPoint[],
  targetPort: FlowchartPoint,
  axis: DiagramAxis,
  travel: DiagramDirection,
): number {
  const targetCoordinate = coordinate(targetPort, axis)
  const unclamped = keepAfter(
    advanceCoordinate(coordinate(targetPort, axis), travel, -BUS_CLEARANCE),
    afterFarthestCoordinate(sourcePorts, axis, travel, NODE_CLEARANCE),
    travel,
  )
  return keepBefore(unclamped, advanceCoordinate(targetCoordinate, travel, -1), travel)
}

export function portForTravel(
  bounds: FlowchartEndpointBounds,
  travel: DiagramDirection,
  role: PortRole,
): FlowchartPoint {
  const side = role === "source" ? sideForDirection(travel) : oppositeSide(sideForDirection(travel))
  return endpointSidePoint(bounds, side, role)
}

export function subgraphContainsMember(
  subgraphs: readonly FlowchartSubgraph[],
  subgraph: FlowchartSubgraph,
  endpointId: string,
): boolean {
  return (
    subgraph.nodeIds.includes(endpointId) ||
    subgraphs.some(
      (child) =>
        child.parentId === subgraph.id &&
        (child.id === endpointId || subgraphContainsMember(subgraphs, child, endpointId)),
    )
  )
}

export function horizontalForwardRecords(
  edges: FlowchartEdge[],
  endpoints: ReadonlyMap<string, FlowchartEndpointBounds>,
  direction: FlowchartDirection,
): EdgeRecord[] {
  const travel = direction === "RL" ? "left" : "right"
  const records: EdgeRecord[] = []
  for (const edge of edges) {
    const source = endpoints.get(edge.from)
    const target = endpoints.get(edge.to)
    if (!source || !target) continue
    const forward =
      direction === "RL"
        ? centerCoordinate(target, "x") < centerCoordinate(source, "x")
        : centerCoordinate(target, "x") > centerCoordinate(source, "x")
    if (!forward) continue
    records.push({
      edge,
      sourcePort: portForTravel(source, travel, "source"),
      targetPort: portForTravel(target, travel, "target"),
    })
  }
  return records
}

export function verticalForwardRecords(
  edges: FlowchartEdge[],
  endpoints: ReadonlyMap<string, FlowchartEndpointBounds>,
  direction: FlowchartDirection,
): EdgeRecord[] {
  const travel = direction === "BT" ? "up" : "down"
  const records: EdgeRecord[] = []
  for (const edge of edges) {
    const source = endpoints.get(edge.from)
    const target = endpoints.get(edge.to)
    if (!source || !target) continue
    const forward =
      direction === "BT"
        ? centerCoordinate(target, "y") < centerCoordinate(source, "y")
        : centerCoordinate(target, "y") > centerCoordinate(source, "y")
    if (!forward) continue
    records.push({
      edge,
      sourcePort: portForTravel(source, travel, "source"),
      targetPort: portForTravel(target, travel, "target"),
    })
  }
  return records
}

export function horizontalExitSubgraph(diagram: FlowchartDiagram, edge: FlowchartEdge): FlowchartSubgraph | undefined {
  const subgraphs = diagram.subgraphs ?? []
  for (const subgraph of [...subgraphs].reverse()) {
    if (subgraph.direction !== "LR" && subgraph.direction !== "RL") continue
    if (subgraph.id === edge.from || subgraph.id === edge.to) continue
    if (subgraphContainsMember(subgraphs, subgraph, edge.from) && !subgraphContainsMember(subgraphs, subgraph, edge.to))
      return subgraph
  }
  return undefined
}

export function horizontalEntrySubgraph(diagram: FlowchartDiagram, edge: FlowchartEdge): FlowchartSubgraph | undefined {
  const subgraphs = diagram.subgraphs ?? []
  for (const subgraph of [...subgraphs].reverse()) {
    if (subgraph.direction !== "LR" && subgraph.direction !== "RL") continue
    if (subgraph.id === edge.from || subgraph.id === edge.to) continue
    if (subgraphContainsMember(subgraphs, subgraph, edge.to) && !subgraphContainsMember(subgraphs, subgraph, edge.from))
      return subgraph
  }
  return undefined
}

export function horizontalSubgraphEntryTravel(subgraph: FlowchartSubgraph): HorizontalTravel {
  return subgraph.direction === "RL" ? "left" : "right"
}

export function horizontalSubgraphEntryLane(
  subgraph: FlowchartSubgraph,
  subgraphBound: FlowchartSubgraphBounds,
): number {
  return subgraph.direction === "RL"
    ? subgraphBound.left + subgraphBound.width + BUS_CLEARANCE
    : subgraphBound.left - BUS_CLEARANCE
}

export function horizontalSubgraphJoinY(
  from: FlowchartSubgraphBounds,
  targetSubgraphBound: FlowchartSubgraphBounds,
): number {
  if (from.centerY <= targetSubgraphBound.centerY) {
    const start = from.top + from.height
    const end = targetSubgraphBound.top - 1
    return start <= end ? Math.floor((start + end) / 2) : start
  }

  const start = targetSubgraphBound.top + targetSubgraphBound.height
  const end = from.top - 1
  return start <= end ? Math.floor((start + end) / 2) : end
}

export function horizontalSubgraphExitJoinY(
  from: FlowchartSubgraphBounds,
  targetPort: FlowchartPoint,
  targetBelow: boolean,
): number {
  if (targetBelow) {
    const outside = from.top + from.height
    const beforeTarget = targetPort.y - 1
    const preferred = targetPort.y - BUS_CLEARANCE
    return outside <= beforeTarget ? Math.min(Math.max(outside, preferred), beforeTarget) : beforeTarget
  }

  const outside = from.top - 1
  const afterTarget = targetPort.y + 1
  const preferred = targetPort.y + BUS_CLEARANCE
  return afterTarget <= outside ? Math.max(Math.min(outside, preferred), afterTarget) : afterTarget
}

export function groupRecords<Record>(
  records: readonly Record[],
  key: (record: Record) => string,
): Map<string, Record[]> {
  const groups = new Map<string, Record[]>()
  for (const record of records) {
    const groupKey = key(record)
    const group = groups.get(groupKey) ?? []
    group.push(record)
    groups.set(groupKey, group)
  }
  return groups
}

export function fanRoute(
  edge: FlowchartEdge,
  sourcePort: FlowchartPoint,
  targetPort: FlowchartPoint,
  routeLane: DiagramLane,
): FlowchartEdgeRoute {
  return { edge, points: pathViaLane(sourcePort, routeLane, targetPort) }
}

export function alignClusteredVerticalSources(records: readonly EdgeRecord[]): EdgeRecord[] {
  const xs = records.map((record) => record.sourcePort.x)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  if (maxX - minX > 1) return [...records]

  const x = Math.round(xs.reduce((total, value) => total + value, 0) / xs.length)
  return records.map((record) => ({ ...record, sourcePort: { ...record.sourcePort, x } }))
}

export function routeHorizontalFanOut(
  records: readonly EdgeRecord[],
  endpoints: ReadonlyMap<string, FlowchartEndpointBounds>,
  direction: FlowchartDirection,
  handled: Set<FlowchartEdge>,
  routes: FlowchartEdgeRoute[],
): void {
  const reservedBusLanes = new Set<number>()
  const targetOwners = new Map<string, string>()
  for (const [sourceId, sourceRecords] of groupRecords(records, (record) => record.edge.from)) {
    if (sourceRecords.length < 2) continue
    const travel = direction === "RL" ? "left" : "right"
    const sourcePort = sourceRecords[0]!.sourcePort
    const targetPorts = sourceRecords.map((record) => record.targetPort)

    const busX = reserveFanOutLane(sourcePort, targetPorts, "x", travel, reservedBusLanes)
    for (const record of sourceRecords) {
      const targetOwner = targetOwners.get(record.edge.to)
      targetOwners.set(record.edge.to, targetOwner ?? sourceId)
      const target = endpoints.get(record.edge.to)
      if (!targetOwner || targetOwner === sourceId || !target) {
        routes.push(fanRoute(record.edge, sourcePort, record.targetPort, lane("x", busX)))
        handled.add(record.edge)
        continue
      }

      const targetSide = sourcePort.y < record.targetPort.y ? "top" : "bottom"
      const targetPoint = endpointSidePoint(target, targetSide, "target")
      const approach = shiftPoint(targetPoint, targetSide === "top" ? "up" : "down")
      routes.push({
        edge: record.edge,
        points: pathThrough([
          sourcePort,
          { x: busX, y: sourcePort.y },
          { x: busX, y: approach.y },
          approach,
          targetPoint,
        ]),
      })
      handled.add(record.edge)
    }
  }
}

export function routeHorizontalFanIn(
  records: readonly EdgeRecord[],
  direction: FlowchartDirection,
  handled: Set<FlowchartEdge>,
  routes: FlowchartEdgeRoute[],
): void {
  const unhandledRecords = records.filter((record) => !handled.has(record.edge))
  for (const targetRecords of groupRecords(unhandledRecords, (record) => record.edge.to).values()) {
    if (targetRecords.length < 2) continue
    const travel = direction === "RL" ? "left" : "right"
    const targetPort = targetRecords[0]!.targetPort
    const sourcePorts = targetRecords.map((record) => record.sourcePort)

    const busX = targetFanInLane(sourcePorts, targetPort, "x", travel)
    for (const record of targetRecords) {
      routes.push(fanRoute(record.edge, record.sourcePort, targetPort, lane("x", busX)))
      handled.add(record.edge)
    }
  }
}

export function routeVerticalFanOut(
  records: readonly EdgeRecord[],
  direction: FlowchartDirection,
  handled: Set<FlowchartEdge>,
  routes: FlowchartEdgeRoute[],
): void {
  for (const sourceRecords of groupRecords(records, (record) => record.edge.from).values()) {
    if (sourceRecords.length < 2) continue
    const travel = direction === "BT" ? "up" : "down"
    const sourcePort = sourceRecords[0]!.sourcePort
    const targetPorts = sourceRecords.map((record) => record.targetPort)

    const busY = sourceFanOutLane(sourcePort, targetPorts, "y", travel)
    for (const record of sourceRecords) {
      routes.push(fanRoute(record.edge, sourcePort, record.targetPort, lane("y", busY)))
      handled.add(record.edge)
    }
  }
}

export function routeVerticalFanIn(
  records: readonly EdgeRecord[],
  direction: FlowchartDirection,
  handled: Set<FlowchartEdge>,
  routes: FlowchartEdgeRoute[],
): void {
  const unhandledRecords = records.filter((record) => !handled.has(record.edge))
  for (const unalignedTargetRecords of groupRecords(unhandledRecords, (record) => record.edge.to).values()) {
    const targetRecords = alignClusteredVerticalSources(unalignedTargetRecords)
    if (targetRecords.length < 2) continue
    const travel = direction === "BT" ? "up" : "down"
    const targetPort = targetRecords[0]!.targetPort
    const sourcePorts = targetRecords.map((record) => record.sourcePort)

    const busY = targetFanInLane(sourcePorts, targetPort, "y", travel)
    for (const record of targetRecords) {
      routes.push(fanRoute(record.edge, record.sourcePort, targetPort, lane("y", busY)))
      handled.add(record.edge)
    }
  }
}

export function routeParallelEdges(
  diagram: FlowchartDiagram,
  endpoints: ReadonlyMap<string, FlowchartEndpointBounds>,
  directionForEdge: (edge: FlowchartEdge) => FlowchartDirection,
  directionAligned: boolean,
  handled: Set<FlowchartEdge>,
  routes: FlowchartEdgeRoute[],
): void {
  const groups = groupRecords(diagram.edges, (edge) => `${edge.from}:${edge.to}`)
  for (const edges of groups.values()) {
    if (edges.length < 2) continue
    const from = endpoints.get(edges[0]!.from)
    const to = endpoints.get(edges[0]!.to)
    if (!from || !to) continue
    if (from.id === to.id) {
      let laneOffset = 0
      for (const edge of edges) {
        routes.push({ edge, points: selfEdgePath(from, laneOffset) })
        handled.add(edge)
        laneOffset++
      }
      continue
    }
    const parallelAxis =
      directionAligned && isVerticalDirection(directionForEdge(edges[0]!)) ? "x" : parallelLaneAxis(from, to)
    let previousRoute: FlowchartEdgeRoute | undefined
    for (const edge of edges) {
      const height = labelHeight(edge)
      const laneCoordinate =
        parallelAxis === "x"
          ? previousRoute
            ? rightRenderExtent(previousRoute) + NODE_CLEARANCE
            : Math.max(boundsSidePoint(from, "right").x, boundsSidePoint(to, "right").x) + (directionAligned ? 1 : 0)
          : previousRoute
            ? Math.max(...previousRoute.points.map((point) => point.y)) + (height > 1 ? height + 1 : 1)
            : Math.max(boundsSidePoint(from, "bottom").y, boundsSidePoint(to, "bottom").y) + (height > 1 ? height : 0)
      const route: FlowchartEdgeRoute = {
        edge,
        points: parallelEdgePath(from, to, parallelAxis, laneCoordinate),
        labelAxis: parallelAxis === "x" ? "y" : "x",
      }
      routes.push(route)
      handled.add(edge)
      previousRoute = route
    }
  }
}

export function routeHorizontalSubgraphExitFanIn(
  diagram: FlowchartDiagram,
  endpoints: ReadonlyMap<string, FlowchartEndpointBounds>,
  subgraphBounds: ReadonlyMap<string, FlowchartSubgraphBounds> | undefined,
  handled: Set<FlowchartEdge>,
  routes: FlowchartEdgeRoute[],
): void {
  if (!subgraphBounds) return

  const groups = new Map<
    string,
    { edge: FlowchartEdge; subgraph: FlowchartSubgraph; source: FlowchartEndpointBounds }[]
  >()
  for (const edge of diagram.edges) {
    if (handled.has(edge)) continue
    const subgraph = horizontalExitSubgraph(diagram, edge)
    const source = endpoints.get(edge.from)
    const target = endpoints.get(edge.to)
    if (!subgraph || !source || !target) continue

    const key = `${subgraph.id}:${edge.to}`
    const group = groups.get(key) ?? []
    group.push({ edge, subgraph, source })
    groups.set(key, group)
  }

  for (const group of groups.values()) {
    const subgraph = group[0]!.subgraph
    const subgraphBound = subgraphBounds.get(subgraph.id)
    const target = endpoints.get(group[0]!.edge.to)
    if (!subgraphBound || !target) continue

    const travel: HorizontalTravel = subgraph.direction === "RL" ? "left" : "right"
    const busX =
      subgraph.direction === "RL"
        ? subgraphBound.left - BUS_CLEARANCE
        : subgraphBound.left + subgraphBound.width + BUS_CLEARANCE
    const targetSubgraph = horizontalEntrySubgraph(diagram, group[0]!.edge)
    const targetSubgraphBound = targetSubgraph ? subgraphBounds.get(targetSubgraph.id) : undefined
    const targetBelow = target.centerY >= subgraphBound.centerY
    const targetPort = targetSubgraph
      ? portForTravel(target, horizontalSubgraphEntryTravel(targetSubgraph), "target")
      : endpointSidePoint(target, targetBelow ? "top" : "bottom", "target")
    const joinY = targetSubgraphBound
      ? horizontalSubgraphJoinY(subgraphBound, targetSubgraphBound)
      : horizontalSubgraphExitJoinY(subgraphBound, targetPort, targetBelow)
    const entryX =
      targetSubgraph && targetSubgraphBound
        ? horizontalSubgraphEntryLane(targetSubgraph, targetSubgraphBound)
        : targetPort.x

    for (const record of group) {
      const sourcePort = portForTravel(record.source, travel, "source")
      routes.push({
        edge: record.edge,
        points: pathThrough([
          sourcePort,
          { x: busX, y: sourcePort.y },
          { x: busX, y: joinY },
          { x: entryX, y: joinY },
          { x: entryX, y: targetPort.y },
          targetPort,
        ]),
      })
      handled.add(record.edge)
    }
  }
}

export function routeHorizontalSubgraphEntries(
  diagram: FlowchartDiagram,
  endpoints: ReadonlyMap<string, FlowchartEndpointBounds>,
  subgraphBounds: ReadonlyMap<string, FlowchartSubgraphBounds> | undefined,
  handled: Set<FlowchartEdge>,
  routes: FlowchartEdgeRoute[],
): void {
  if (!subgraphBounds) return

  for (const edge of diagram.edges) {
    if (handled.has(edge)) continue
    const subgraph = horizontalEntrySubgraph(diagram, edge)
    const subgraphBound = subgraph ? subgraphBounds.get(subgraph.id) : undefined
    const from = endpoints.get(edge.from)
    const to = endpoints.get(edge.to)
    if (!subgraph || !subgraphBound || !from || !to) continue

    const targetPort = portForTravel(to, horizontalSubgraphEntryTravel(subgraph), "target")
    const entryX = horizontalSubgraphEntryLane(subgraph, subgraphBound)
    const travel = verticalTravel(from, to)
    const sourcePort = portForTravel(from, travel, "source")
    routes.push({
      edge,
      points: pathThrough([sourcePort, { x: entryX, y: sourcePort.y }, { x: entryX, y: targetPort.y }, targetPort]),
    })
    handled.add(edge)
  }
}

export function subgraphTitleBounds(bounds: FlowchartSubgraphBounds): {
  left: number
  top: number
  width: number
  height: number
} {
  const lines = splitDiagramLines(bounds.label)
  return {
    left: bounds.left + 2,
    top: bounds.labelSide === "top" ? bounds.top : bounds.top + bounds.height - lines.length,
    width: Math.max(...lines.map((line) => diagramTextWidth(` ${line} `))),
    height: lines.length,
  }
}

export function sideForOutsidePoint(bounds: FlowchartEndpointBounds, sourcePoint: FlowchartPoint): DiagramSide {
  if (sourcePoint.x < bounds.left) return "left"
  if (sourcePoint.x >= bounds.left + bounds.width) return "right"
  if (sourcePoint.y < bounds.top) return "top"
  return "bottom"
}

function connectorChar(side: DiagramSide): string {
  switch (side) {
    case "left":
      return "┤"
    case "right":
      return "├"
    case "top":
      return "┴"
    case "bottom":
      return "┬"
  }
}

export function flowchartSourceConnector(
  from: FlowchartEndpointBounds,
  sourcePoint: FlowchartPoint,
): { x: number; y: number; char: string } {
  const side = sideForOutsidePoint(from, sourcePoint)
  const connector = boundsSidePoint(from, side, "border")
  return {
    x: side === "top" || side === "bottom" ? sourcePoint.x : connector.x,
    y: side === "left" || side === "right" ? sourcePoint.y : connector.y,
    char: connectorChar(side),
  }
}
