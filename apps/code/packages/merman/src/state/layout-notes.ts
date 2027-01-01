import { orthogonalPathPoints, type DiagramPoint } from "../core/geometry.js"
import { SpatialIndex, spatialPathClaim, spatialRectClaim } from "../core/spatial.js"
import { diagramTextWidth, splitDiagramLines } from "../core/text.js"
import { DiagramLayoutError } from "../diagnostics.js"
import type { StateDiagramNoteConnector } from "./note.js"
import type { StateTransitionRenderPlan } from "./routing.js"
import {
  createStateSearchSpace,
  findStateManhattanPath,
  type StateSearchBudget,
  type StateSearchSpace,
} from "./search.js"
import type { StateDiagram, StateDiagramCompositeState, StateDiagramNote, StateDiagramState } from "./types.js"

const MAX_STRICT_NOTE_PLACEMENTS = 24

export interface StateDiagramBoxBounds {
  id: string
  left: number
  top: number
  width: number
  height: number
  centerX: number
  centerY: number
}

export interface StateDiagramLayout {
  bounds: Map<string, StateDiagramBoxBounds>
  sizes: Map<string, { width: number; height: number; lines: string[] }>
  compositeBounds: Map<string, StateDiagramBoxBounds>
  noteBounds: StateDiagramNoteBounds[]
}

export interface StateDiagramNoteBounds extends StateDiagramBoxBounds {
  note: StateDiagramNote
  lines: string[]
  connector?: StateDiagramNoteConnector
}

export function belongsToComposite(
  id: string,
  compositeId: string,
  statesById: Map<string, StateDiagramState>,
  compositesById: Map<string, StateDiagramCompositeState>,
): boolean {
  let parentId = statesById.get(id)?.parentId ?? compositesById.get(id)?.parentId

  while (parentId) {
    if (parentId === compositeId) return true
    parentId = compositesById.get(parentId)?.parentId
  }

  return false
}

function noteLines(note: StateDiagramNote): string[] {
  const lines = note.lines.flatMap(splitDiagramLines).map((line) => line.trim())
  return lines.length > 0 ? lines : [""]
}

function noteSize(note: StateDiagramNote): { width: number; height: number; lines: string[] } {
  const lines = noteLines(note)
  const innerWidth = Math.max(...lines.map(diagramTextWidth), 1)
  return { width: innerWidth + 4, height: lines.length + 2, lines }
}

function createNoteBound(
  note: StateDiagramNote,
  index: number,
  left: number,
  top: number,
  size: { width: number; height: number; lines: string[] },
): StateDiagramNoteBounds {
  return {
    id: `${note.target}-note-${index}`,
    left,
    top,
    width: size.width,
    height: size.height,
    centerX: left + Math.floor(size.width / 2),
    centerY: top + Math.floor(size.height / 2),
    note,
    lines: size.lines,
  }
}

function findNoteConnector(
  search: StateSearchSpace,
  bounds: StateDiagramNoteBounds,
  target: StateDiagramBoxBounds,
  budget: StateSearchBudget,
): StateDiagramNoteConnector | undefined {
  const connectorY = Math.max(bounds.top + 1, Math.min(target.centerY, bounds.top + bounds.height - 2))
  const end = {
    x: bounds.note.position === "right" ? bounds.left - 1 : bounds.left + bounds.width,
    y: connectorY,
  }
  const goal = { x: end.x + (bounds.note.position === "right" ? -1 : 1), y: end.y }
  const targetX = bounds.note.position === "right" ? target.left + target.width : target.left - 1
  const preferredStarts = [
    { x: targetX, y: target.centerY },
    { x: targetX, y: target.top - 1 },
    { x: targetX, y: target.top + target.height },
  ]
  const perimeterStarts = [
    ...Array.from({ length: target.height }, (_, offset) => ({ x: target.left - 1, y: target.top + offset })),
    ...Array.from({ length: target.height }, (_, offset) => ({
      x: target.left + target.width,
      y: target.top + offset,
    })),
    ...Array.from({ length: target.width }, (_, offset) => ({ x: target.left + offset, y: target.top - 1 })),
    ...Array.from({ length: target.width }, (_, offset) => ({
      x: target.left + offset,
      y: target.top + target.height,
    })),
  ]
  const starts = [...preferredStarts, ...perimeterStarts]
  const isFree = (point: DiagramPoint): boolean =>
    point.x >= 0 &&
    !search.blocked.has(`${point.x}:${point.y}`) &&
    !(
      point.x >= bounds.left &&
      point.x < bounds.left + bounds.width &&
      point.y >= bounds.top &&
      point.y < bounds.top + bounds.height
    )
  if (!isFree(end) || !isFree(goal)) return undefined

  for (const start of starts.filter(isFree)) {
    const directPaths = [
      [start, { x: start.x, y: goal.y }, goal, end],
      [start, { x: goal.x, y: start.y }, goal, end],
    ]
    const direct = directPaths.find((points) => orthogonalPathPoints(points).every(isFree))
    if (direct) return { connectorY, points: direct }
  }

  const margin = 8
  const minY = Math.min(target.top, bounds.top, search.minY) - margin
  const maxX = Math.max(target.left + target.width, bounds.left + bounds.width, search.maxX) + margin
  const maxY = Math.max(target.top + target.height, bounds.top + bounds.height, search.maxY) + margin
  const path = findStateManhattanPath(starts, goal, search, { minX: 0, minY, maxX, maxY }, budget, isFree)
  return path ? { connectorY, points: [...path, end] } : undefined
}

export function expandCompositeBoundsForNotes(diagram: StateDiagram, layout: StateDiagramLayout): void {
  const statesById = new Map(diagram.states.map((state) => [state.id, state]))
  const compositesById = new Map(diagram.composites.map((composite) => [composite.id, composite]))

  for (const composite of [...diagram.composites].reverse()) {
    const bound = layout.compositeBounds.get(composite.id)
    if (!bound) continue

    const descendantNotes = layout.noteBounds.filter((noteBound) =>
      belongsToComposite(noteBound.note.target, composite.id, statesById, compositesById),
    )
    if (descendantNotes.length === 0) continue

    const connectorPoints = descendantNotes.flatMap((note) => note.connector?.points ?? [])
    const left = Math.min(
      bound.left,
      ...descendantNotes.map((note) => note.left - 2),
      ...connectorPoints.map((point) => point.x - 1),
    )
    const top = Math.min(
      bound.top,
      ...descendantNotes.map((note) => note.top - 1),
      ...connectorPoints.map((point) => point.y - 1),
    )
    const right = Math.max(
      bound.left + bound.width,
      ...descendantNotes.map((note) => note.left + note.width + 2),
      ...connectorPoints.map((point) => point.x + 2),
    )
    const bottom = Math.max(
      bound.top + bound.height,
      ...descendantNotes.map((note) => note.top + note.height + 1),
      ...connectorPoints.map((point) => point.y + 2),
    )

    bound.left = left
    bound.top = top
    bound.width = Math.max(right - left, diagramTextWidth(composite.label) + 5)
    bound.height = bottom - top
    bound.centerX = bound.left + Math.floor(bound.width / 2)
    bound.centerY = bound.top + Math.floor(bound.height / 2)
  }
}

export function placeStateDiagramNotesAroundTransitions(
  diagram: StateDiagram,
  layout: StateDiagramLayout,
  transitionPlans: readonly StateTransitionRenderPlan[],
  budget: StateSearchBudget,
): void {
  if (diagram.notes.length === 0) return
  const compositeIds = new Set(diagram.composites.map((composite) => composite.id))
  let noteSpace = SpatialIndex.empty().add(
    ...[...layout.bounds.values()].flatMap((bound) =>
      compositeIds.has(bound.id) ? [] : [spatialRectClaim(`state:${bound.id}`, `state:${bound.id}`, "body", bound)],
    ),
  )
  let reserved = noteSpace.add(
    ...transitionPlans.flatMap((plan, planIndex) => [
      spatialPathClaim(
        `transition-terminal:${planIndex}:source`,
        `transition-terminal:${planIndex}:source`,
        "route",
        plan.path.slice(0, 2).map(([x, y]) => ({ x, y })),
      ),
      spatialPathClaim(
        `transition-terminal:${planIndex}:target`,
        `transition-terminal:${planIndex}:target`,
        "route",
        plan.path.slice(-2).map(([x, y]) => ({ x, y })),
      ),
    ]),
  )
  let space = reserved.add(
    ...transitionPlans.flatMap((plan, planIndex) => [
      spatialPathClaim(
        `transition:${planIndex}`,
        `transition:${planIndex}`,
        "route",
        plan.path.map(([x, y]) => ({ x, y })),
      ),
      ...(plan.label
        ? [
            spatialRectClaim(`transition-label:${planIndex}`, `transition-label:${planIndex}`, "label", {
              left: plan.label.x,
              top: plan.label.y,
              width: Math.max(...plan.label.lines.map(diagramTextWidth)),
              height: plan.label.lines.length,
            }),
          ]
        : []),
    ]),
  )
  const noteBounds: StateDiagramNoteBounds[] = []

  for (const [index, note] of diagram.notes.entries()) {
    const target = layout.bounds.get(note.target)
    if (!target) continue
    const size = noteSize(note)
    const gap = 4
    const baseLeft = note.position === "right" ? target.left + target.width + gap : target.left - size.width - gap
    const baseTop = target.centerY - Math.floor(size.height / 2)
    const candidates = [
      baseTop,
      target.top - size.height - 2,
      target.top + target.height + 2,
      ...Array.from({ length: 12 }, (_, distance) => [baseTop - distance - 1, baseTop + distance + 1]).flat(),
    ]
    const candidateBounds = Array.from({ length: 5 }, (_, outward) =>
      candidates.map((top) =>
        createNoteBound(
          note,
          index,
          baseLeft + (note.position === "right" ? 1 : -1) * outward * (size.width + 2),
          top,
          size,
        ),
      ),
    ).flat()
    const findPlacement = (candidateSpace: SpatialIndex, limit: number) => {
      const connectorSearch = createStateSearchSpace(candidateSpace, (role) => (role === "label" ? 1 : 0))
      for (const bound of candidateBounds.slice(0, limit)) {
        if (bound.left < 0) continue
        const owner = `note:${index}`
        if (!candidateSpace.isFree(spatialRectClaim(`${owner}:body`, owner, "body", bound), { clearance: 1 })) continue
        const connector = findNoteConnector(connectorSearch, bound, target, budget)
        if (connector) return { bound: { ...bound, connector }, connector }
      }
      return undefined
    }
    const placement =
      findPlacement(space, 1) ??
      findPlacement(noteSpace, 1) ??
      findPlacement(space, MAX_STRICT_NOTE_PLACEMENTS) ??
      findPlacement(reserved, candidateBounds.length) ??
      outsideNotePlacement(noteSpace, note, index, target, size)
    const owner = `note:${index}`
    const claims = [
      spatialRectClaim(`${owner}:body`, owner, "body", placement.bound),
      spatialPathClaim(`${owner}:connector`, owner, "boundary", placement.connector.points),
    ] as const
    noteBounds.push(placement.bound)
    noteSpace = noteSpace.add(...claims)
    reserved = reserved.add(...claims)
    space = space.add(...claims)
  }

  layout.noteBounds.splice(0, layout.noteBounds.length, ...noteBounds)
}

function outsideNotePlacement(
  space: SpatialIndex,
  note: StateDiagramNote,
  index: number,
  target: StateDiagramBoxBounds,
  size: { width: number; height: number; lines: string[] },
): { bound: StateDiagramNoteBounds; connector: StateDiagramNoteConnector } {
  const search = createStateSearchSpace(space)
  const top = search.maxY + 4
  const owner = `note:${index}:outside`

  for (const position of [note.position, note.position === "left" ? "right" : "left"] as const) {
    const aligned = createNoteBound(
      { ...note, position },
      index,
      position === "left" ? search.minX - size.width - 4 : search.maxX + 4,
      target.centerY - Math.floor(size.height / 2),
      size,
    )
    const alignedNoteX = position === "left" ? aligned.left + aligned.width : aligned.left - 1
    const alignedConnectorY = Math.max(aligned.top + 1, Math.min(target.centerY, aligned.top + aligned.height - 2))
    const alignedTargetX = position === "left" ? target.left - 1 : target.left + target.width
    const alignedConnector = {
      connectorY: alignedConnectorY,
      points: [
        { x: alignedTargetX, y: target.centerY },
        { x: alignedNoteX, y: alignedConnectorY },
      ],
    }
    if (
      space.isFree(spatialRectClaim(`${owner}:body`, owner, "body", aligned), { clearance: 1 }) &&
      space.isFree(spatialPathClaim(`${owner}:connector`, owner, "boundary", alignedConnector.points))
    )
      return { bound: { ...aligned, connector: alignedConnector }, connector: alignedConnector }

    const railX = position === "left" ? search.minX - 2 : search.maxX + 2
    const bound = createNoteBound(
      { ...note, position },
      index,
      position === "left" ? railX - size.width - 2 : railX + 3,
      top,
      size,
    )
    const noteX = position === "left" ? bound.left + bound.width : bound.left - 1
    const connectorY = bound.top + 1
    const sideX = position === "left" ? target.left - 1 : target.left + target.width
    const escapes = [
      ...[target.top, target.centerY, target.top + target.height - 1].map((y) => [
        { x: sideX, y },
        { x: railX, y },
      ]),
      [
        { x: target.centerX, y: target.top - 1 },
        { x: railX, y: target.top - 1 },
      ],
      [
        { x: target.centerX, y: target.top + target.height },
        { x: railX, y: target.top + target.height },
      ],
    ]

    for (const escape of escapes) {
      const connector = {
        connectorY,
        points: [...escape, { x: railX, y: connectorY }, { x: noteX, y: connectorY }],
      }
      if (
        space.isFree(spatialRectClaim(`${owner}:body`, owner, "body", bound), { clearance: 1 }) &&
        space.isFree(spatialPathClaim(`${owner}:connector`, owner, "boundary", connector.points))
      )
        return { bound: { ...bound, connector }, connector }
    }
  }

  for (const vertical of ["below", "above"] as const) {
    const railY = vertical === "below" ? search.maxY + 2 : search.minY - 2
    const bound = createNoteBound(
      note,
      index,
      note.position === "left" ? search.minX - size.width - 4 : search.maxX + 4,
      vertical === "below" ? railY + 2 : railY - size.height - 2,
      size,
    )
    const noteX = note.position === "left" ? bound.left + bound.width : bound.left - 1
    const connectorY = bound.top + 1
    const targetY = vertical === "below" ? target.top + target.height : target.top - 1
    const escapes = [
      ...[target.left, target.centerX, target.left + target.width - 1].map((x) => [
        { x, y: targetY },
        { x, y: railY },
      ]),
      [
        { x: target.left, y: targetY },
        { x: target.left - 1, y: targetY },
        { x: target.left - 1, y: railY },
      ],
      [
        { x: target.left + target.width - 1, y: targetY },
        { x: target.left + target.width, y: targetY },
        { x: target.left + target.width, y: railY },
      ],
    ]

    for (const escape of escapes) {
      const connector = {
        connectorY,
        points: [...escape, { x: noteX, y: railY }, { x: noteX, y: connectorY }],
      }
      if (
        space.isFree(spatialRectClaim(`${owner}:body`, owner, "body", bound), { clearance: 1 }) &&
        space.isFree(spatialPathClaim(`${owner}:connector`, owner, "boundary", connector.points))
      )
        return { bound: { ...bound, connector }, connector }
    }
  }

  throw new DiagramLayoutError(`State ${note.target} has no exterior note corridor`)
}
