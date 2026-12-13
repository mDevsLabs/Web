import type { ColorInput } from "@opentui/core"
import { RGBA } from "@opentui/core"

// Un thème peut être chargé depuis une autre copie de @opentui/core (pnpm installe
// une variante par contexte de pairs TypeScript). Les couleurs qu'il produit ont donc
// un autre prototype : `instanceof RGBA` échoue et `RGBA.fromHex` reçoit un objet,
// d'où « hex.replace is not a function ». On reconnaît la forme, jamais l'identité.
export function isRgba(value: unknown): value is RGBA {
  if (typeof value !== "object" || value === null) return false
  const color = value as { r?: unknown; g?: unknown; b?: unknown; a?: unknown }
  return (
    typeof color.r === "number" &&
    typeof color.g === "number" &&
    typeof color.b === "number" &&
    typeof color.a === "number"
  )
}

export function toRgba(color: ColorInput): RGBA {
  if (color instanceof RGBA) return color
  if (typeof color === "string") return RGBA.fromHex(color)
  // Le typage dit `RGBA`, mais l'objet peut venir d'une autre copie du paquet.
  const value: unknown = color
  if (isRgba(value)) return RGBA.fromValues(value.r, value.g, value.b, value.a)
  return RGBA.fromValues(0, 0, 0, 1)
}

export function ansiToRgba(code: number): RGBA {
  if (code < 16) {
    const ansiColors = [
      "#000000",
      "#800000",
      "#008000",
      "#808000",
      "#000080",
      "#800080",
      "#008080",
      "#c0c0c0",
      "#808080",
      "#ff0000",
      "#00ff00",
      "#ffff00",
      "#0000ff",
      "#ff00ff",
      "#00ffff",
      "#ffffff",
    ]
    return RGBA.fromHex(ansiColors[code] ?? "#000000")
  }

  if (code < 232) {
    const index = code - 16
    const b = index % 6
    const g = Math.floor(index / 6) % 6
    const r = Math.floor(index / 36)
    const val = (x: number) => (x === 0 ? 0 : x * 40 + 55)
    return RGBA.fromInts(val(r), val(g), val(b))
  }

  if (code < 256) {
    const gray = (code - 232) * 10 + 8
    return RGBA.fromInts(gray, gray, gray)
  }

  return RGBA.fromInts(0, 0, 0)
}

export function tint(base: RGBA, overlay: RGBA, alpha: number): RGBA {
  const r = base.r + (overlay.r - base.r) * alpha
  const g = base.g + (overlay.g - base.g) * alpha
  const b = base.b + (overlay.b - base.b) * alpha
  return RGBA.fromInts(Math.round(r * 255), Math.round(g * 255), Math.round(b * 255))
}
