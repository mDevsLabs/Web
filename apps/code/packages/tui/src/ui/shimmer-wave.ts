import { RGBA } from "@opentui/core"
import { tint } from "../theme/color"

/** Stops chromatiques inspirés du prisme mAICLI pour le reflet du logo TUI. */
export const PRISM_ACCENT_STOPS = [
  RGBA.fromHex("#38BDF8"),
  RGBA.fromHex("#818CF8"),
  RGBA.fromHex("#E879F9"),
  RGBA.fromHex("#34D399"),
] as const

export interface TerminalAnimationEnv {
  readonly [key: string]: string | undefined
  readonly NO_COLOR?: string
  readonly MAI_NO_ANIMATIONS?: string
  readonly TERM?: string
}

/**
 * Détermine si les animations terminales doivent s’exécuter.
 * Respecte le réglage utilisateur, `NO_COLOR`, `MAI_NO_ANIMATIONS` et `TERM=dumb`.
 */
export function shouldAnimateTerminal(
  configAnimations: boolean | undefined,
  env: TerminalAnimationEnv = process.env,
): boolean {
  if (configAnimations === false) return false
  if (typeof env.NO_COLOR === "string" && env.NO_COLOR.length > 0) return false
  const disabled = env.MAI_NO_ANIMATIONS?.trim().toLowerCase()
  if (disabled === "1" || disabled === "true") return false
  if (env.TERM?.trim().toLowerCase() === "dumb") return false
  return true
}

function samplePrism(phase: number): RGBA {
  const count = PRISM_ACCENT_STOPS.length
  const normalized = ((phase % 1) + 1) % 1
  const scaled = normalized * count
  const index = Math.floor(scaled) % count
  const next = (index + 1) % count
  const local = scaled - Math.floor(scaled)
  return tint(PRISM_ACCENT_STOPS[index]!, PRISM_ACCENT_STOPS[next]!, local)
}

/**
 * Calcule la couleur d’une cellule (`col`, `row`) le long d’une onde diagonale douce.
 * L’intensité forme une bande gaussienne qui traverse le logo sans scintillement brutal.
 */
export function computeLogoShimmerColor(input: {
  base: RGBA
  col: number
  row: number
  phase: number
  animated: boolean
  strength?: number
}): RGBA {
  if (!input.animated) return input.base
  const waveCenter = ((input.phase % 1) + 1) % 1
  const coord = (input.col * 0.045 + input.row * 0.08) % 1
  const rawDistance = Math.abs(coord - waveCenter)
  const wrappedDistance = Math.min(rawDistance, 1 - rawDistance)
  const band = Math.exp(-((wrappedDistance / 0.14) ** 2))
  const strength = (input.strength ?? 0.42) * band
  if (strength < 0.015) return input.base
  const accent = samplePrism(input.phase + coord * 0.35)
  return tint(input.base, accent, strength)
}

/**
 * Calcule une onde d’entrée prismatique lors de l’apparition du logo TUI.
 * Retourne un facteur de révélation progressif [0..1] et une teinte lumineuse sur le front.
 */
export function computeLogoRevealColor(input: {
  base: RGBA
  backdrop: RGBA
  col: number
  row: number
  totalCols: number
  revealProgress: number
  animated: boolean
}): RGBA {
  if (!input.animated || input.revealProgress >= 1) return input.base
  const p = Math.max(0, Math.min(1, input.revealProgress))
  const eased = 1 - (1 - p) ** 3
  const width = Math.max(1, input.totalCols)
  const front = eased * (width + 6)
  const dist = input.col + input.row * 1.4 - front
  if (dist > 2) return tint(input.backdrop, input.base, 0.12)
  if (dist > -4) {
    const crest = 1 - Math.abs(dist + 1) / 3
    const accent = samplePrism((input.col / width + eased) % 1)
    return tint(input.base, accent, Math.max(0.15, Math.min(0.85, crest)))
  }
  return input.base
}
