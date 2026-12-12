import { RGBA } from "@opentui/core"
import { describe, expect, test } from "bun:test"
import { computeLogoShimmerColor, shouldAnimateTerminal } from "../../src/ui/shimmer-wave"

describe("shimmer-wave", () => {
  test("désactive les animations lorsque NO_COLOR, MAI_NO_ANIMATIONS ou config=false est actif", () => {
    expect(shouldAnimateTerminal(true, {})).toBe(true)
    expect(shouldAnimateTerminal(false, {})).toBe(false)
    expect(shouldAnimateTerminal(true, { NO_COLOR: "1" })).toBe(false)
    expect(shouldAnimateTerminal(true, { MAI_NO_ANIMATIONS: "1" })).toBe(false)
    expect(shouldAnimateTerminal(true, { MAI_NO_ANIMATIONS: "true" })).toBe(false)
    expect(shouldAnimateTerminal(true, { TERM: "dumb" })).toBe(false)
  })

  test("retourne la couleur de base sans modification lorsque animated=false", () => {
    const base = RGBA.fromHex("#94A3B8")
    const result = computeLogoShimmerColor({ base, col: 4, row: 1, phase: 0.25, animated: false })
    expect(result.equals(base)).toBe(true)
  })

  test("teinte le caractère au sommet de l’onde prismatique lorsque animated=true", () => {
    const base = RGBA.fromHex("#94A3B8")
    const crest = computeLogoShimmerColor({ base, col: 0, row: 0, phase: 0, animated: true, strength: 0.6 })
    const far = computeLogoShimmerColor({ base, col: 0, row: 0, phase: 0.5, animated: true, strength: 0.6 })
    expect(crest.equals(base)).toBe(false)
    expect(far.equals(base)).toBe(true)
  })
})
