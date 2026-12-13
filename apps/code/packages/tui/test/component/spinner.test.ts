import type { ColorInput } from "@opentui/core"
import { RGBA } from "@opentui/core"
import { describe, expect, test } from "bun:test"
import { createColors, createFrames, deriveTrailColors } from "../../src/ui/spinner"

// pnpm installe plusieurs copies de @opentui/core ; une couleur venue du thème a
// le prototype d'une autre copie et n'est donc pas `instanceof RGBA` ici.
const foreign = { r: 0.5, g: 0.25, b: 1, a: 1 } as unknown as ColorInput

describe("spinner", () => {
  test("dérive les couleurs d'un RGBA étranger sans casser sur hex.replace", () => {
    const trail = deriveTrailColors(foreign)
    expect(trail).toHaveLength(6)
    expect(trail[0]!.toInts()).toEqual([128, 64, 255, 255])
  })

  test("génère les trames et les couleurs avec un RGBA étranger", () => {
    const frames = createFrames({ color: foreign })
    expect(frames.length).toBeGreaterThan(0)

    const colors = createColors({ color: foreign })
    const color = colors(0, 0, frames.length, 8)
    expect(color).toBeInstanceOf(RGBA)
  })
})
