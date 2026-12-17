import { type WordmarkEvent } from "./wordmark-machine"
import "./wordmark.css"

// Chaque glyphe de « mAICLI » dans le repère 174×42 (ombre interne, trait principal et pivot bas-centre).

export const LETTERS = [
  {
    cx: 15,
    weak: "M6 18H12V36H6V18ZM18 18H24V36H18V18Z",
    fill: "var(--icon-base)",
    stem: "M0 6H30V36H24V12H18V36H12V12H6V36H0V6Z",
  },
  {
    cx: 51,
    weak: "M42 24H60V36H42V24Z",
    fill: "var(--icon-base)",
    stem: "M36 6H66V36H60V24H42V36H36V6ZM42 12V18H60V12H42Z",
  },
  {
    cx: 81,
    weak: "",
    fill: "var(--icon-base)",
    stem: "M72 6H90V12H84V30H90V36H72V30H78V12H72V6Z",
  },
  {
    cx: 108,
    weak: "M102 12H120V30H102V12Z",
    fill: "var(--icon-strong-base)",
    stem: "M120 12H102V30H120V36H96V6H120V12Z",
  },
  {
    cx: 138,
    weak: "M132 12H150V30H132V12Z",
    fill: "var(--icon-strong-base)",
    stem: "M126 6H132V30H150V36H126V6Z",
  },
  {
    cx: 165,
    weak: "",
    fill: "var(--icon-strong-base)",
    stem: "M156 6H174V12H168V30H174V36H156V30H162V12H156V6Z",
  },
] as const

// Lodger geometry, in the logo's 174×42 viewBox units. The lodger is drawn from its bottom centre.
export const W = 174

export const H = 42

export const HOLE = { x: 170, y: 18 }

export const REST = { x: 170, y: 21 }

export const PIN_SLOT = { x: 170.5, y: 9 }

export const GROUND = 36

export const HOME = 186

export const SLIP = 60

export const HOLE_MAGNET = 24

export const GRAB: WordmarkEvent = { type: "grab" }

export const BALL_DONE: WordmarkEvent = { type: "ball.done" }

export const HOP_LANDED: WordmarkEvent = { type: "cue.step", phase: "hop", cue: 1 }

export const SETTLED = {
  snap: { type: "settled", phase: "snap" },
  show: { type: "settled", phase: "show" },
  hop: { type: "settled", phase: "hop" },
  return: { type: "settled", phase: "return" },
  pack: { type: "settled", phase: "pack" },
} as const

/** The lodger curled up as the brick breaker ball. Positions are the ball's centre, relative to the new session panel. */
export type LodgerBall = {
  radius: () => number
  at: () => { x: number; y: number }
  place: (
    x: number,
    y: number,
    pose: { look: number; lookAngle: number; stretch: number; angle: number; squint: number; curl: number },
  ) => void
  blink: () => void
  /** Uncurls and hops back to its perch beside the pin board. */
  done: () => void
}

export type LetterPose = {
  x: number
  y: number
  sx: number
  sy: number
  opacity: number
}

export type DropTarget = {
  el: HTMLElement | undefined
  l: number
  t: number
  r: number
  b: number
}

export type Parts = {
  box: HTMLDivElement
  stage: HTMLDivElement
  svg: SVGSVGElement
  flat: HTMLDivElement
  notch: SVGRectElement
  letters: SVGGElement[]
  grip: HTMLDivElement
  neck: SVGLineElement
  pin: SVGGElement
  critter: SVGGElement
  body: SVGRectElement
  eyes: SVGGElement
  blink: SVGGElement
}

/**
 * Reserves the wordmark's space. With `pins`, `NewSessionPinBoard` draws the logo into it. Otherwise it shows
 * the flat logo, and something lives in the top counter of the final "e".
 */

// Runs each cue whose time has come, from the first one not yet run, and returns how many have run.
export function runCues(cues: readonly { at: number; run: () => void }[], from: number, t: number) {
  let cue = from

  while (cue < cues.length && t >= cues[cue].at) cues[cue++].run()

  return cue
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

export const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v))

export const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

export const seg = (t: number, from: number, to: number) => clamp01((t - from) / (to - from))

export const easeOut = (t: number) => 1 - (1 - t) ** 3

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
