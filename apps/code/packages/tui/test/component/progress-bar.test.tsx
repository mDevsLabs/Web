import { describe, expect, test } from "bun:test"
import { formatProgressCells } from "../../src/component/progress-bar"
import { pickSpinnerFrames, type SpinnerStyle } from "../../src/component/spinner-frames"

describe("progress-bar & spinner-frames", () => {
  test("computes exact subcell segments across boundaries and non-finite inputs", () => {
    expect(formatProgressCells({ ratio: 0, width: 10 })).toEqual({
      full: 0,
      partial: "",
      empty: 10,
      clampedRatio: 0,
    })

    expect(formatProgressCells({ ratio: 1, width: 10 })).toEqual({
      full: 10,
      partial: "",
      empty: 0,
      clampedRatio: 1,
    })

    expect(formatProgressCells({ ratio: 0.5, width: 10 })).toEqual({
      full: 5,
      partial: "",
      empty: 5,
      clampedRatio: 0.5,
    })

    const subcell = formatProgressCells({ ratio: 0.55, width: 10 })
    expect(subcell.full).toBe(5)
    expect(subcell.partial).not.toBe("")
    expect(subcell.empty).toBe(4)

    expect(formatProgressCells({ ratio: Number.NaN, width: 2 }).empty).toBe(4)
    expect(formatProgressCells({ ratio: 2.5, width: 8 }).full).toBe(8)
    expect(formatProgressCells({ ratio: -0.4, width: 8 }).empty).toBe(8)
  })

  test("returns distinct frame sequences for every spinner style", () => {
    const styles: SpinnerStyle[] = ["braille", "pulse", "orbit", "wave", "prism", "sparkle", "bounce", "blocks"]
    const signatures = styles.map((style) => pickSpinnerFrames(style).join(""))
    expect(new Set(signatures).size).toBe(styles.length)
    for (const style of styles) {
      expect(pickSpinnerFrames(style).length).toBeGreaterThanOrEqual(4)
    }
  })
})
