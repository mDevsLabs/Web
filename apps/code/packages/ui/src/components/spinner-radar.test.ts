import { expect, test } from "bun:test"
import { inflateSync } from "node:zlib"
import { spinnerCss } from "../../script/generate-spinner"
import { radarDots, radarOpacity } from "./spinner-radar"

function extractPngChunks(css: string) {
  const match = css.match(/data:image\/png;base64,([^"]+)/)
  if (!match?.[1]) throw new Error("APNG introuvable dans spinner-frames.css")
  const buf = Buffer.from(match[1], "base64")
  const out: Array<{ type: string; data: Buffer }> = []
  let offset = 8
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset)
    const type = buf.subarray(offset + 4, offset + 8).toString("ascii")
    out.push({ type, data: buf.subarray(offset + 8, offset + 8 + length) })
    offset += 12 + length
  }
  return out
}

test("the radar's dots fit the viewBox and light within one loop", () => {
  const dots = radarDots()

  expect(dots).toHaveLength(25)
  dots.forEach((dot) => {
    expect(dot.x).toBeGreaterThanOrEqual(0)
    expect(dot.x + dot.size).toBeLessThanOrEqual(16)
    expect(dot.at).toBeGreaterThanOrEqual(0)
    expect(dot.at).toBeLessThan(1)
    expect(radarOpacity(dot, 0.22)).toBeGreaterThanOrEqual(0.2)
    expect(radarOpacity(dot, 0.22)).toBeLessThanOrEqual(1)
  })
})

test("the radar's brightest dot is never more than half a dot from its head", () => {
  const dots = radarDots()
  const centre = dots.find((dot) => dot.steady)!

  const ring = dots
    .filter((dot) => !dot.steady)
    .map((dot) => ({
      ...dot,
      ring: Math.round(Math.max(Math.abs(dot.x + dot.size / 2 - 8), Math.abs(dot.y + dot.size / 2 - 8))),
    }))

  const wrap = (turns: number) => turns - Math.round(turns)

  Array.from({ length: 360 }, (_, step) => step / 360).forEach((head) => {
    const lit = ring.map((dot) => radarOpacity(dot, head))
    const top = Math.max(...lit)
    const brightest = ring.filter((_, index) => lit[index]! > top - 1e-9)

    expect(top).toBeGreaterThan(radarOpacity(centre, head))
    brightest.forEach((dot) => {
      const offset = wrap(dot.at - head)

      // The gap to the neighbour on the head's side, on the dot's own ring.
      const gap = Math.min(
        ...ring
          .filter(
            (other) =>
              other.ring === dot.ring && other !== dot && Math.sign(wrap(other.at - dot.at)) === -Math.sign(offset),
          )
          .map((other) => Math.abs(wrap(other.at - dot.at))),
      )

      expect(Math.abs(offset)).toBeLessThanOrEqual(gap / 2 + 0.003)
    })
  })
})

// The committed frames must match the radar's output: compare grid SVG and decoded APNG chunks so zlib version
// differences do not cause false failures.
test("spinner-frames.css is what generate-spinner.ts writes", async () => {
  const committed = (await Bun.file(new URL("./spinner-frames.css", import.meta.url)).text()).replaceAll("\r\n", "\n")
  const generated = spinnerCss()

  expect(committed.split("--spinner-grid:")[1]).toBe(generated.split("--spinner-grid:")[1])

  const committedChunks = extractPngChunks(committed)
  const generatedChunks = extractPngChunks(generated)
  expect(committedChunks.length).toBe(generatedChunks.length)
  for (let i = 0; i < committedChunks.length; i++) {
    const a = committedChunks[i]!
    const b = generatedChunks[i]!
    expect(a.type).toBe(b.type)
    if (a.type === "IDAT") {
      expect(inflateSync(a.data)).toEqual(inflateSync(b.data))
    } else if (a.type === "fdAT") {
      expect(a.data.subarray(0, 4)).toEqual(b.data.subarray(0, 4))
      expect(inflateSync(a.data.subarray(4))).toEqual(inflateSync(b.data.subarray(4)))
    } else {
      expect(a.data).toEqual(b.data)
    }
  }
})
