import { RGBA } from "@opentui/core"

// pnpm peut charger plusieurs copies de @opentui/core (une par contexte de
// pairs TypeScript). Une couleur issue d'une autre copie a donc un prototype
// différent : `instanceof RGBA` échoue alors qu'il s'agit bien d'un RGBA.
export function isRgbaLike(value: unknown): value is RGBA {
  if (value instanceof RGBA) return true
  if (typeof value !== "object" || value === null) return false
  const color = value as { r?: unknown; g?: unknown; b?: unknown; a?: unknown; toInts?: unknown }
  return (
    typeof color.r === "number" &&
    typeof color.g === "number" &&
    typeof color.b === "number" &&
    typeof color.a === "number" &&
    typeof color.toInts === "function"
  )
}
