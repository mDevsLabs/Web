import {
  boundsSidePoint,
  lane,
  orthogonalPathPoints,
  pathThrough,
  pathViaLane,
  segmentBetween,
  segmentSpan,
  shiftPoint,
  type DiagramLane,
  type DiagramSide,
} from "../core/geometry.js"
import { diagramTextWidth } from "../core/text.js"
import { flowchartEdgeLabelLayout, flowchartRouteLabelLayout, type FlowchartEdgeLabelLayout } from "./labels.js"
import type {
  FlowchartDiagram,
  FlowchartDirection,
  FlowchartEdge,
  FlowchartEdgeRoute,
  FlowchartEndpointBounds,
  FlowchartNodeBounds,
  FlowchartPoint,
  FlowchartSubgraph,
  FlowchartSubgraphBounds,
} from "./types.js"

import {
  BUS_CLEARANCE,
  NODE_CLEARANCE,
  ROUTING_CANDIDATE_BUDGET,
  endpointSidePoint,
  edgePath,
  subgraphContainsMember,
  horizontalForwardRecords,
  verticalForwardRecords,
  routeHorizontalFanOut,
  routeHorizontalFanIn,
  routeVerticalFanOut,
  routeVerticalFanIn,
  routeParallelEdges,
  routeHorizontalSubgraphExitFanIn,
  routeHorizontalSubgraphEntries,
  subgraphTitleBounds,
  sideForOutsidePoint,
  flowchartSourceConnector,
} from "./routing-lanes.js"

export { flowchartSourceConnector }
export { directionBetween as flowchartDirectionBetween } from "../core/geometry.js"

function pathIntersectsBounds(
  points: readonly FlowchartPoint[],
  bounds: { left: number; top: number; width: number; height: number },
  allowedContact: "source" | "target" | "both" | undefined = undefined,
): boolean {
  const right = bounds.left + bounds.width - 1
  const bottom = bounds.top + bounds.height - 1
  for (let index = 1; index < points.length; index++) {
    const from = points[index - 1]!
    const to = points[index]!
    if (from.x === to.x) {
      if (from.x < bounds.left || from.x > right) continue
      const overlapTop = Math.max(Math.min(from.y, to.y), bounds.top)
      const overlapBottom = Math.min(Math.max(from.y, to.y), bottom)
      if (overlapTop > overlapBottom) continue
      const sourceContact =
        (allowedContact === "source" || allowedContact === "both") &&
        index === 1 &&
        overlapTop === overlapBottom &&
        from.x === points[0]!.x &&
        overlapTop === points[0]!.y
      const targetContact =
        (allowedContact === "target" || allowedContact === "both") &&
        index === points.length - 1 &&
        overlapTop === overlapBottom &&
        to.x === points.at(-1)!.x &&
        overlapTop === points.at(-1)!.y
      if (!sourceContact && !targetContact) return true
      continue
    }
    if (from.y < bounds.top || from.y > bottom) continue
    const overlapLeft = Math.max(Math.min(from.x, to.x), bounds.left)
    const overlapRight = Math.min(Math.max(from.x, to.x), right)
    if (overlapLeft > overlapRight) continue
    const sourceContact =
      (allowedContact === "source" || allowedContact === "both") &&
      index === 1 &&
      overlapLeft === overlapRight &&
      overlapLeft === points[0]!.x &&
      from.y === points[0]!.y
    const targetContact =
      (allowedContact === "target" || allowedContact === "both") &&
      index === points.length - 1 &&
      overlapLeft === overlapRight &&
      overlapLeft === points.at(-1)!.x &&
      to.y === points.at(-1)!.y
    if (!sourceContact && !targetContact) return true
  }
  return false
}

function labelIntersectsBounds(
  label: FlowchartEdgeLabelLayout | undefined,
  bounds: { left: number; top: number; width: number; height: number },
): boolean {
  if (!label) return false
  return (
    label.point.x <= bounds.left + bounds.width - 1 &&
    label.point.x + label.width - 1 >= bounds.left &&
    label.point.y <= bounds.top + bounds.height - 1 &&
    label.point.y + label.height - 1 >= bounds.top
  )
}

function labelIntersectsSubgraphFrame(
  label: FlowchartEdgeLabelLayout | undefined,
  bounds: FlowchartSubgraphBounds,
): boolean {
  if (!label) return false
  const labelRight = label.point.x + label.width - 1
  const labelBottom = label.point.y + label.height - 1
  const right = bounds.left + bounds.width - 1
  const bottom = bounds.top + bounds.height - 1
  return (
    (label.point.x <= right &&
      labelRight >= bounds.left &&
      ((label.point.y <= bounds.top && labelBottom >= bounds.top) ||
        (label.point.y <= bottom && labelBottom >= bottom))) ||
    (label.point.y <= bottom &&
      labelBottom >= bounds.top &&
      ((label.point.x <= bounds.left && labelRight >= bounds.left) || (label.point.x <= right && labelRight >= right)))
  )
}

function routeLength(route: FlowchartEdgeRoute): number {
  let length = 0
  for (let index = 1; index < route.points.length; index++) {
    const from = route.points[index - 1]!
    const to = route.points[index]!
    length += Math.abs(to.x - from.x) + Math.abs(to.y - from.y)
  }
  return length
}

function labelIntersectsLabels(
  label: FlowchartEdgeLabelLayout | undefined,
  otherLabels: readonly FlowchartEdgeLabelLayout[],
): boolean {
  if (!label) return false
  return otherLabels.some((otherLabel) =>
    labelIntersectsBounds(label, {
      left: otherLabel.point.x,
      top: otherLabel.point.y,
      width: otherLabel.width,
      height: otherLabel.height,
    }),
  )
}

function labelIntersectsRoutePaths(
  label: FlowchartEdgeLabelLayout | undefined,
  routes: readonly FlowchartEdgeRoute[],
): boolean {
  if (!label) return false
  return label.lines.some((line, lineIndex) => {
    const width = diagramTextWidth(line) - 2
    if (width <= 0) return false
    return routes.some((route) =>
      pathIntersectsBounds(route.points, {
        left: label.point.x + 1,
        top: label.point.y + lineIndex,
        width,
        height: 1,
      }),
    )
  })
}

function routeIntersectsLabels(route: FlowchartEdgeRoute, labels: readonly FlowchartEdgeLabelLayout[]): boolean {
  return labels.some((label) =>
    label.lines.some((line, lineIndex) => {
      const width = diagramTextWidth(line) - 2
      return (
        width > 0 &&
        pathIntersectsBounds(route.points, {
          left: label.point.x + 1,
          top: label.point.y + lineIndex,
          width,
          height: 1,
        })
      )
    }),
  )
}

function pathsIntersect(left: readonly FlowchartPoint[], right: readonly FlowchartPoint[]): boolean {
  const occupied = new Set(orthogonalPathPoints(left).map((point) => `${point.x}:${point.y}`))
  return orthogonalPathPoints(right).some((point) => occupied.has(`${point.x}:${point.y}`))
}

function endpointDisjoint(left: FlowchartEdge, right: FlowchartEdge): boolean {
  return left.from !== right.from && left.from !== right.to && left.to !== right.from && left.to !== right.to
}

function endpointConflictsWithRoutes(route: FlowchartEdgeRoute, otherRoutes: readonly FlowchartEdgeRoute[]): boolean {
  const source = route.points[0]
  const target = route.points.at(-1)
  if (!source || !target) return false
  return otherRoutes.some((other) => {
    const otherSource = other.points[0]
    const otherTarget = other.points.at(-1)
    return (
      (otherSource && target.x === otherSource.x && target.y === otherSource.y) ||
      (otherTarget && source.x === otherTarget.x && source.y === otherTarget.y)
    )
  })
}

function pathRunsAlongFrame(points: readonly FlowchartPoint[], bounds: FlowchartSubgraphBounds): boolean {
  const right = bounds.left + bounds.width - 1
  const bottom = bounds.top + bounds.height - 1
  for (let index = 1; index < points.length; index++) {
    const segment = segmentBetween(points[index - 1]!, points[index]!)
    if (!segment) continue
    const span = segmentSpan(segment)
    if (
      segment.axis === "x" &&
      (segment.from.y === bounds.top || segment.from.y === bottom) &&
      Math.min(span.end, right) > Math.max(span.start, bounds.left)
    ) {
      return true
    }
    if (
      segment.axis === "y" &&
      (segment.from.x === bounds.left || segment.from.x === right) &&
      Math.min(span.end, bottom) > Math.max(span.start, bounds.top)
    ) {
      return true
    }
  }
  return false
}

function avoidNodeObstacles(
  route: FlowchartEdgeRoute,
  routes: readonly FlowchartEdgeRoute[],
  bounds: ReadonlyMap<string, FlowchartNodeBounds>,
  endpoints: ReadonlyMap<string, FlowchartEndpointBounds>,
  subgraphBounds: ReadonlyMap<string, FlowchartSubgraphBounds> | undefined,
  routeIndex: number,
  diagram: FlowchartDiagram,
): FlowchartEdgeRoute {
  const allNodeBounds = [...bounds.values()]
  const allSubgraphBounds = [...(subgraphBounds?.values() ?? [])]
  const subgraphs = diagram.subgraphs ?? []
  const contains = (subgraph: FlowchartSubgraph, endpointId: string): boolean =>
    subgraphContainsMember(subgraphs, subgraph, endpointId)
  const owner = [...subgraphs].reverse().find((subgraph) => {
    if (!contains(subgraph, route.edge.from) || !contains(subgraph, route.edge.to)) return false
    const children = subgraphs.filter((child) => child.parentId === subgraph.id)
    return (
      children.some((child) => child.id === route.edge.from || contains(child, route.edge.from)) &&
      children.some((child) => child.id === route.edge.to || contains(child, route.edge.to)) &&
      !children.some(
        (child) =>
          (child.id === route.edge.from || contains(child, route.edge.from)) &&
          (child.id === route.edge.to || contains(child, route.edge.to)),
      )
    )
  })
  const ownerBounds = owner ? subgraphBounds?.get(owner.id) : undefined
  const leavesOwner = (candidate: FlowchartEdgeRoute): boolean =>
    Boolean(
      ownerBounds &&
        candidate.points.some(
          (point) =>
            point.x <= ownerBounds.left ||
            point.x >= ownerBounds.left + ownerBounds.width - 1 ||
            point.y <= ownerBounds.top ||
            point.y >= ownerBounds.top + ownerBounds.height - 1,
        ),
    )
  const otherRoutes = routes.filter((_, index) => index !== routeIndex)
  const otherLabels = otherRoutes.flatMap((otherRoute) =>
    otherRoute.edge.label ? [flowchartRouteLabelLayout(otherRoute, diagramTextWidth)] : [],
  )
  const intersectsNode = (candidate: FlowchartEdgeRoute): boolean =>
    allNodeBounds.some((bound) => {
      const isSource = bound.id === route.edge.from
      const isTarget = bound.id === route.edge.to
      const allowedContact = isSource && isTarget ? "both" : isSource ? "source" : isTarget ? "target" : undefined
      return pathIntersectsBounds(candidate.points, bound, allowedContact)
    })
  const sourceSubgraph = bounds.has(route.edge.from) ? undefined : subgraphBounds?.get(route.edge.from)
  const intersectsSourceTitle = (candidate: FlowchartEdgeRoute): boolean => {
    if (!sourceSubgraph || sourceSubgraph.label.length === 0 || !candidate.points[0]) return false
    const connector = flowchartSourceConnector(sourceSubgraph, candidate.points[0])
    const title = subgraphTitleBounds(sourceSubgraph)
    return (
      connector.y >= title.top &&
      connector.y < title.top + title.height &&
      connector.x >= title.left &&
      connector.x < title.left + title.width
    )
  }
  const intersectsStructuralObstacle = (candidate: FlowchartEdgeRoute): boolean =>
    intersectsNode(candidate) ||
    intersectsSourceTitle(candidate) ||
    allSubgraphBounds.some(
      (bound) =>
        pathRunsAlongFrame(candidate.points, bound) ||
        (bound.label.length > 0 && pathIntersectsBounds(candidate.points, subgraphTitleBounds(bound))),
    )
  const intersectsRoutingObstacle = (candidate: FlowchartEdgeRoute): boolean =>
    intersectsStructuralObstacle(candidate) ||
    endpointConflictsWithRoutes(candidate, otherRoutes) ||
    otherRoutes.some(
      (other) => endpointDisjoint(candidate.edge, other.edge) && pathsIntersect(candidate.points, other.points),
    )
  const intersectsObstacle = (candidate: FlowchartEdgeRoute): boolean => {
    const label = candidate.edge.label ? flowchartRouteLabelLayout(candidate, diagramTextWidth) : undefined
    return (
      leavesOwner(candidate) ||
      intersectsRoutingObstacle(candidate) ||
      allNodeBounds.some((bound) => labelIntersectsBounds(label, bound)) ||
      allSubgraphBounds.some((bound) => labelIntersectsSubgraphFrame(label, bound)) ||
      labelIntersectsLabels(label, otherLabels) ||
      labelIntersectsRoutePaths(label, otherRoutes) ||
      routeIntersectsLabels(candidate, otherLabels)
    )
  }
  if (!intersectsObstacle(route)) return route

  const from = endpoints.get(route.edge.from)
  const to = endpoints.get(route.edge.to)
  if (!from || !to) return route
  const routingBounds = [...allNodeBounds, ...allSubgraphBounds]
  const rightBusX = Math.max(...routingBounds.map((bound) => bound.left + bound.width - 1)) + BUS_CLEARANCE
  const leftBusX = Math.min(...routingBounds.map((bound) => bound.left)) - BUS_CLEARANCE
  const topBusY = Math.min(...routingBounds.map((bound) => bound.top)) - BUS_CLEARANCE
  const bottomBusY = Math.max(...routingBounds.map((bound) => bound.top + bound.height - 1)) + BUS_CLEARANCE
  const rightBusXs = [
    ...new Set([
      rightBusX,
      ...(ownerBounds ? [ownerBounds.left + ownerBounds.width - 2] : []),
      ...otherLabels.map((label) => Math.max(rightBusX, label.point.x + label.width - 1 + NODE_CLEARANCE)),
    ]),
  ].sort((left, right) => left - right)
  const leftBusXs = [
    ...new Set([
      leftBusX,
      ...(ownerBounds ? [ownerBounds.left + 1] : []),
      ...otherLabels.map((label) => Math.min(leftBusX, label.point.x - NODE_CLEARANCE)),
    ]),
  ].sort((left, right) => right - left)
  const topBusYs = [
    ...new Set([
      topBusY,
      ...(ownerBounds ? [ownerBounds.top + 1] : []),
      ...otherLabels.map((label) => Math.min(topBusY, label.point.y - NODE_CLEARANCE)),
    ]),
  ].sort((left, right) => right - left)
  const bottomBusYs = [
    ...new Set([
      bottomBusY,
      ...(ownerBounds ? [ownerBounds.top + ownerBounds.height - 2] : []),
      ...otherLabels.map((label) => Math.max(bottomBusY, label.point.y + label.height - 1 + NODE_CLEARANCE)),
    ]),
  ].sort((left, right) => left - right)
  const busLimit = Math.max(1, Math.floor(Math.sqrt(ROUTING_CANDIDATE_BUDGET / 4)))
  const candidateLeftBusXs = leftBusXs.length > busLimit ? leftBusXs.slice(0, busLimit) : leftBusXs
  const candidateRightBusXs = rightBusXs.length > busLimit ? rightBusXs.slice(0, busLimit) : rightBusXs
  const candidateTopBusYs = topBusYs.length > busLimit ? topBusYs.slice(0, busLimit) : topBusYs
  const candidateBottomBusYs = bottomBusYs.length > busLimit ? bottomBusYs.slice(0, busLimit) : bottomBusYs
  const buses = [
    ...candidateLeftBusXs.map((coordinate) => lane("x", coordinate)),
    ...candidateRightBusXs.map((coordinate) => lane("x", coordinate)),
    ...candidateTopBusYs.map((coordinate) => lane("y", coordinate)),
    ...candidateBottomBusYs.map((coordinate) => lane("y", coordinate)),
  ]
  const routeViaBus = (start: FlowchartPoint, targetSide: DiagramSide, bus: DiagramLane): FlowchartEdgeRoute => {
    const end = boundsSidePoint(to, targetSide)
    const approach = shiftPoint(
      end,
      targetSide === "left" ? "left" : targetSide === "right" ? "right" : targetSide === "top" ? "up" : "down",
    )
    return {
      ...route,
      labelAxis: route.labelAxis === undefined ? undefined : bus.axis === "x" ? "y" : "x",
      points:
        bus.axis === "x"
          ? pathThrough([start, { x: bus.coordinate, y: start.y }, { x: bus.coordinate, y: approach.y }, approach, end])
          : pathThrough([
              start,
              { x: start.x, y: bus.coordinate },
              { x: approach.x, y: bus.coordinate },
              approach,
              end,
            ]),
    }
  }
  const selfLoops =
    from.id !== to.id
      ? []
      : [
          ...candidateRightBusXs.flatMap((busX) =>
            candidateBottomBusYs.map(
              (busY): FlowchartEdgeRoute => ({
                ...route,
                points: pathThrough([
                  boundsSidePoint(from, "right"),
                  { x: busX, y: from.centerY },
                  { x: busX, y: busY },
                  { x: from.centerX, y: busY },
                  boundsSidePoint(from, "bottom"),
                ]),
              }),
            ),
          ),
          ...candidateBottomBusYs.flatMap((busY) =>
            candidateLeftBusXs.map(
              (busX): FlowchartEdgeRoute => ({
                ...route,
                points: pathThrough([
                  boundsSidePoint(from, "bottom"),
                  { x: from.centerX, y: busY },
                  { x: busX, y: busY },
                  { x: busX, y: from.centerY },
                  boundsSidePoint(from, "left"),
                ]),
              }),
            ),
          ),
          ...candidateLeftBusXs.flatMap((busX) =>
            candidateTopBusYs.map(
              (busY): FlowchartEdgeRoute => ({
                ...route,
                points: pathThrough([
                  boundsSidePoint(from, "left"),
                  { x: busX, y: from.centerY },
                  { x: busX, y: busY },
                  { x: from.centerX, y: busY },
                  boundsSidePoint(from, "top"),
                ]),
              }),
            ),
          ),
          ...candidateTopBusYs.flatMap((busY) =>
            candidateRightBusXs.map(
              (busX): FlowchartEdgeRoute => ({
                ...route,
                points: pathThrough([
                  boundsSidePoint(from, "top"),
                  { x: from.centerX, y: busY },
                  { x: busX, y: busY },
                  { x: busX, y: from.centerY },
                  boundsSidePoint(from, "right"),
                ]),
              }),
            ),
          ),
        ]
  const targetSides = ["left", "right", "top", "bottom"] satisfies DiagramSide[]
  const shortest = (candidates: FlowchartEdgeRoute[], accept: (candidate: FlowchartEdgeRoute) => boolean) =>
    candidates.filter(accept).sort((left, right) => routeLength(left) - routeLength(right))[0]
  if (from.id === to.id)
    return (
      shortest(selfLoops, (candidate) => !intersectsObstacle(candidate)) ??
      shortest(selfLoops, (candidate) => !intersectsStructuralObstacle(candidate)) ??
      route
    )
  const currentTargetSide = sideForOutsidePoint(to, route.points.at(-1)!)
  const preservedTargets = buses.map((bus) => routeViaBus(route.points[0]!, currentTargetSide, bus))
  const sameSides: FlowchartEdgeRoute[] = [
    ...candidateRightBusXs.map(
      (busX): FlowchartEdgeRoute => ({
        ...route,
        labelAxis: route.labelAxis === undefined ? undefined : "y",
        points: pathViaLane(
          endpointSidePoint(from, "right", "source"),
          lane("x", busX),
          endpointSidePoint(to, "right", "target"),
        ),
      }),
    ),
    ...candidateLeftBusXs.map(
      (busX): FlowchartEdgeRoute => ({
        ...route,
        labelAxis: route.labelAxis === undefined ? undefined : "y",
        points: pathViaLane(
          endpointSidePoint(from, "left", "source"),
          lane("x", busX),
          endpointSidePoint(to, "left", "target"),
        ),
      }),
    ),
    ...candidateTopBusYs.map(
      (busY): FlowchartEdgeRoute => ({
        ...route,
        labelAxis: route.labelAxis === undefined ? undefined : "x",
        points: pathViaLane(
          endpointSidePoint(from, "top", "source"),
          lane("y", busY),
          endpointSidePoint(to, "top", "target"),
        ),
      }),
    ),
    ...candidateBottomBusYs.map(
      (busY): FlowchartEdgeRoute => ({
        ...route,
        labelAxis: route.labelAxis === undefined ? undefined : "x",
        points: pathViaLane(
          endpointSidePoint(from, "bottom", "source"),
          lane("y", busY),
          endpointSidePoint(to, "bottom", "target"),
        ),
      }),
    ),
  ]
  const preservedSources = targetSides.flatMap((targetSide) =>
    buses.map((bus) => routeViaBus(route.points[0]!, targetSide, bus)),
  )
  const attachments = targetSides.flatMap((sourceSide) =>
    targetSides.flatMap((targetSide) =>
      buses.map((bus) => routeViaBus(endpointSidePoint(from, sourceSide, "source"), targetSide, bus)),
    ),
  )
  if (subgraphBounds) {
    return (
      shortest(preservedTargets, (candidate) => !intersectsObstacle(candidate)) ??
      shortest(sameSides, (candidate) => !intersectsObstacle(candidate)) ??
      shortest(preservedSources, (candidate) => !intersectsObstacle(candidate)) ??
      shortest(attachments, (candidate) => !intersectsObstacle(candidate)) ??
      shortest(preservedSources, (candidate) => !intersectsStructuralObstacle(candidate)) ??
      shortest(attachments, (candidate) => !intersectsStructuralObstacle(candidate)) ??
      route
    )
  }
  return (
    sameSides.find((candidate) => !intersectsObstacle(candidate)) ??
    shortest(preservedTargets, (candidate) => !intersectsObstacle(candidate)) ??
    attachments.find((candidate) => !intersectsObstacle(candidate)) ??
    shortest(preservedSources, (candidate) => !intersectsObstacle(candidate)) ??
    shortest(attachments, (candidate) => !intersectsStructuralObstacle(candidate)) ??
    shortest(preservedSources, (candidate) => !intersectsStructuralObstacle(candidate)) ??
    route
  )
}

function avoidLabelOverlap(
  route: FlowchartEdgeRoute,
  otherRoutes: readonly FlowchartEdgeRoute[],
  bounds: ReadonlyMap<string, FlowchartNodeBounds>,
  endpoints: ReadonlyMap<string, FlowchartEndpointBounds>,
  subgraphBounds: ReadonlyMap<string, FlowchartSubgraphBounds> | undefined,
  targetWidth?: number,
  includeLabelWidth = true,
): FlowchartEdgeRoute {
  if (!route.edge.label) return route
  const nodeBounds = [...bounds.values()]
  const frameBounds = [...(subgraphBounds?.values() ?? [])]
  const otherLabels = otherRoutes.flatMap((other) =>
    other.edge.label ? [flowchartRouteLabelLayout(other, diagramTextWidth)] : [],
  )
  const otherConnectorBounds = otherRoutes.flatMap((other) => {
    const source = endpoints.get(other.edge.from)
    const sourcePoint = other.points[0]
    if (!source || !sourcePoint) return []
    const connector = flowchartSourceConnector(source, sourcePoint)
    return [
      { left: connector.x, top: connector.y, width: 1, height: 1 },
      { left: sourcePoint.x, top: sourcePoint.y, width: 1, height: 1 },
    ]
  })
  const hasParallelRoute = otherRoutes.some(
    (other) => other.edge.from === route.edge.from && other.edge.to === route.edge.to,
  )
  const intersectsObstacle = (label: FlowchartEdgeLabelLayout): boolean =>
    (targetWidth !== undefined &&
      (hasParallelRoute || !includeLabelWidth
        ? label.point.x > targetWidth
        : label.point.x + label.width > targetWidth)) ||
    nodeBounds.some((bound) => labelIntersectsBounds(label, bound)) ||
    frameBounds.some((bound) => labelIntersectsSubgraphFrame(label, bound)) ||
    labelIntersectsLabels(label, otherLabels) ||
    labelIntersectsRoutePaths(label, otherRoutes) ||
    otherConnectorBounds.some((bound) => labelIntersectsBounds(label, bound))
  const current = flowchartRouteLabelLayout(route, diagramTextWidth)
  if (!intersectsObstacle(current)) return route

  const seen = new Set<string>()
  let remaining = ROUTING_CANDIDATE_BUDGET
  const available = (candidate: FlowchartPoint) => {
    remaining--
    const key = `${candidate.x}:${candidate.y}`
    if (seen.has(key)) return false
    seen.add(key)
    return !intersectsObstacle({ ...current, point: candidate })
  }
  for (let index = 1; index < route.points.length && remaining > 0; index++) {
    const segment = segmentBetween(route.points[index - 1]!, route.points[index]!)
    if (!segment) continue
    const label = flowchartEdgeLabelLayout(route.points, route.edge.label, diagramTextWidth, route.labelAxis, index - 1)
    const fixed =
      segment.axis === "y"
        ? [label.point, { x: segment.from.x - label.width, y: label.point.y }]
        : [
            label.point,
            { x: label.point.x, y: segment.from.y - label.height },
            { x: label.point.x, y: segment.from.y + 1 },
          ]
    for (const candidate of fixed) {
      if (remaining <= 0) return route
      if (available(candidate)) return { ...route, labelPoint: candidate }
    }
    if (segment.axis === "y") {
      const bottom = Math.max(segment.from.y, segment.to.y) - label.height + 1
      for (let y = Math.min(segment.from.y, segment.to.y); y <= bottom && remaining > 0; y++) {
        for (const x of [segment.from.x + 1, segment.from.x - label.width]) {
          const candidate = { x, y }
          if (available(candidate)) return { ...route, labelPoint: candidate }
          if (remaining <= 0) return route
        }
      }
      continue
    }
    const right = Math.max(segment.from.x, segment.to.x) - label.width + 1
    for (let x = Math.min(segment.from.x, segment.to.x); x <= right && remaining > 0; x++) {
      for (const y of [segment.from.y, segment.from.y - label.height, segment.from.y + 1]) {
        const candidate = { x, y }
        if (available(candidate)) return { ...route, labelPoint: candidate }
        if (remaining <= 0) return route
      }
    }
  }
  if (targetWidth !== undefined && includeLabelWidth && current.point.x + current.width > targetWidth) {
    const x = Math.max(0, targetWidth - current.width)
    for (let distance = 0; distance < 100; distance++) {
      for (const y of distance === 0 ? [current.point.y] : [current.point.y - distance, current.point.y + distance]) {
        if (y < 0 || intersectsObstacle({ ...current, point: { x, y } })) continue
        return { ...route, labelPoint: { x, y } }
      }
    }
  }
  return route
}

export function routeFlowchartEdges(
  diagram: FlowchartDiagram,
  bounds: Map<string, FlowchartNodeBounds>,
  directionForEdge: (edge: FlowchartEdge) => FlowchartDirection = () => diagram.direction,
  subgraphBounds?: ReadonlyMap<string, FlowchartSubgraphBounds>,
  targetWidth?: number,
  directionAligned = false,
  lockedRoutes?: ReadonlyMap<FlowchartEdge, FlowchartEdgeRoute>,
): FlowchartEdgeRoute[] {
  const routedDiagram = { ...diagram, edges: diagram.edges.filter((edge) => !edge.orderOnly) }
  const endpoints = new Map<string, FlowchartEndpointBounds>([
    ...(subgraphBounds ? [...subgraphBounds] : []),
    ...bounds,
  ])
  const handled = new Set<FlowchartEdge>()
  const routes: FlowchartEdgeRoute[] = []
  if (lockedRoutes) {
    for (const [edge, route] of lockedRoutes) {
      routes.push(route)
      handled.add(edge)
    }
  }
  const leftBoundary = subgraphBounds
    ? Math.min(...[...bounds.values(), ...subgraphBounds.values()].map((bound) => bound.left))
    : undefined

  routeParallelEdges(routedDiagram, endpoints, directionForEdge, directionAligned, handled, routes)

  for (const direction of ["LR", "RL"] satisfies FlowchartDirection[]) {
    const horizontalEdges = routedDiagram.edges.filter(
      (edge) => !handled.has(edge) && directionForEdge(edge) === direction,
    )
    if (horizontalEdges.length === 0) continue
    const records = horizontalForwardRecords(horizontalEdges, endpoints, direction)
    routeHorizontalFanOut(records, endpoints, direction, handled, routes)
    routeHorizontalFanIn(records, direction, handled, routes)
  }

  routeHorizontalSubgraphExitFanIn(routedDiagram, endpoints, subgraphBounds, handled, routes)
  routeHorizontalSubgraphEntries(routedDiagram, endpoints, subgraphBounds, handled, routes)

  for (const direction of ["TD", "TB", "BT"] satisfies FlowchartDirection[]) {
    const verticalEdges = routedDiagram.edges.filter(
      (edge) => !handled.has(edge) && directionForEdge(edge) === direction,
    )
    if (verticalEdges.length === 0) continue
    const records = verticalForwardRecords(verticalEdges, endpoints, direction)
    routeVerticalFanOut(records, direction, handled, routes)
    routeVerticalFanIn(records, direction, handled, routes)
  }

  for (const edge of routedDiagram.edges) {
    if (handled.has(edge)) continue
    const from = endpoints.get(edge.from)
    const to = endpoints.get(edge.to)
    if (!from || !to) continue
    routes.push({ edge, points: edgePath(from, to, directionForEdge(edge), leftBoundary) })
  }
  for (let index = routes.length - 1; index >= 0; index--) {
    if (lockedRoutes?.has(routes[index]!.edge)) continue
    routes[index] = avoidNodeObstacles(routes[index]!, routes, bounds, endpoints, subgraphBounds, index, routedDiagram)
  }
  const subgraphs = diagram.subgraphs ?? []
  const subgraphById = new Map(subgraphs.map((subgraph) => [subgraph.id, subgraph]))
  const containers = (id: string) => {
    const ids = new Set<string>()
    const directSubgraph = subgraphById.get(id)
    let current = directSubgraph
      ? directSubgraph.parentId
        ? subgraphById.get(directSubgraph.parentId)
        : undefined
      : subgraphs.find((subgraph) => subgraph.nodeIds.includes(id))
    while (current) {
      ids.add(current.id)
      current = current.parentId ? subgraphById.get(current.parentId) : undefined
    }
    return ids
  }
  const groupedLabelEdge = (edge: FlowchartEdge) => {
    const fromContainers = containers(edge.from)
    if (![...containers(edge.to)].some((id) => fromContainers.has(id))) return false
    const targets = new Set(
      routedDiagram.edges
        .filter((candidate) => candidate.label && candidate.from === edge.from)
        .map((candidate) => candidate.to),
    )
    const sources = new Set(
      routedDiagram.edges
        .filter((candidate) => candidate.label && candidate.to === edge.to)
        .map((candidate) => candidate.from),
    )
    return targets.size > 1 || sources.size > 1
  }
  return routes.reduce<FlowchartEdgeRoute[]>((resolved, route, index) => {
    if (lockedRoutes?.has(route.edge)) return [...resolved, route]
    const grouped = groupedLabelEdge(route.edge)
    return [
      ...resolved,
      avoidLabelOverlap(
        route,
        [...resolved, ...routes.slice(index + 1)],
        bounds,
        endpoints,
        subgraphBounds,
        targetWidth !== undefined && subgraphs.length > 0 && grouped ? Math.max(1, targetWidth - 5) : targetWidth,
        subgraphs.length === 0 || grouped,
      ),
    ]
  }, [])
}

export function avoidFlowchartFrameBorders(
  routes: readonly FlowchartEdgeRoute[],
  bounds: ReadonlyMap<string, FlowchartNodeBounds>,
  subgraphBounds: ReadonlyMap<string, FlowchartSubgraphBounds>,
): void {
  const endpoints = new Map<string, FlowchartEndpointBounds>([...subgraphBounds, ...bounds])
  const inside = (node: FlowchartEndpointBounds, frame: FlowchartSubgraphBounds) =>
    node.id !== frame.id &&
    node.left >= frame.left &&
    node.top >= frame.top &&
    node.left + node.width <= frame.left + frame.width &&
    node.top + node.height <= frame.top + frame.height

  for (const route of routes) {
    const source = endpoints.get(route.edge.from)
    const target = endpoints.get(route.edge.to)
    for (const frame of subgraphBounds.values()) {
      const inward = Boolean(source && target && inside(source, frame) && inside(target, frame))
      const right = frame.left + frame.width - 1
      const bottom = frame.top + frame.height - 1
      const points: FlowchartPoint[] = [route.points[0]!]
      for (let index = 1; index < route.points.length; index++) {
        const from = route.points[index - 1]!
        const to = route.points[index]!
        const segment = segmentBetween(from, to)
        if (!segment) continue
        const span = segmentSpan(segment)
        const horizontalSide =
          segment.axis === "x" && Math.min(span.end, right) > Math.max(span.start, frame.left)
            ? segment.from.y === frame.top
              ? "top"
              : segment.from.y === bottom
                ? "bottom"
                : undefined
            : undefined
        const verticalSide =
          segment.axis === "y" && Math.min(span.end, bottom) > Math.max(span.start, frame.top)
            ? segment.from.x === frame.left
              ? "left"
              : segment.from.x === right
                ? "right"
                : undefined
            : undefined
        if (!horizontalSide && !verticalSide) {
          points.push(to)
          continue
        }

        const offset = horizontalSide
          ? horizontalSide === "top"
            ? frame.top + (inward ? 1 : -1)
            : bottom + (inward ? -1 : 1)
          : verticalSide === "left"
            ? frame.left + (inward ? 1 : -1)
            : right + (inward ? -1 : 1)
        if (horizontalSide) points.push({ x: from.x, y: offset }, { x: to.x, y: offset }, to)
        else points.push({ x: offset, y: from.y }, { x: offset, y: to.y }, to)
      }
      route.points = pathThrough(points)
    }
  }
}
