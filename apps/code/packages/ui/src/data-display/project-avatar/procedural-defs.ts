// Experimental generators for the default project avatar, compared side by side in the Lab. Each keeps the
// mesh's contract (see generated.ts): the values that define an icon are resolved once from a key, so a stored icon
// never changes, and drawing is a CPU pass on a 2D canvas clipped to the same rounded tile. Most styles paint a small
// grid of pixels that is scaled up nearest-neighbour, with limited palettes and ordered dithering. Only the components
// lab imports this module.

import { mulberry32, valueNoise } from "./generated"
import {
  clamp01,
  colors,
  dither,
  legible,
  luma,
  mix,
  ones,
  palette,
  pick,
  prefixed,
  ramped,
  retry,
  seed,
  shade,
  shuffle,
  smoothstep,
  threshold,
  tint,
  type Definition,
} from "./procedural-kit"

export const SPACE = [0x0e1027, 0x111827, 0x1a1033, 0x071a26, 0x14121f]

export const LEAVES = [0x4c956c, 0x2a9d8f, 0x606c38, 0x81b29a, 0x419d78, 0x3f7d3a]

export const SOILS = [0x6b4423, 0x5c3d2e, 0x3d2b1f, 0x7a5230]

export const PHOSPHORS = [0x39ff7a, 0xffb43a, 0x6fe3ff, 0xd6e4ff, 0xff6fb5]

// Sky top, sky bottom, sun, far ridge, near ridge.
export const SCENES = [
  [0x2b1b4a, 0xf28c5a, 0xffe08a, 0x7a3d6b, 0x3a1f3d],
  [0x5fb4e8, 0xd9f1ff, 0xfff3b0, 0x6aa56a, 0x2f6b4f],
  [0x0b1030, 0x2a3a7a, 0xf0f0d0, 0x1f2a55, 0x0a0f24],
  [0xf2a65a, 0xfbe7c2, 0xfff8e0, 0xc4703f, 0x7a3e28],
  [0x8fc7e6, 0xeaf6fb, 0xffffff, 0x9fb8c8, 0x5c7488],
  [0xe89aa8, 0xfde2c8, 0xfff1d6, 0x6d8f71, 0x33503c],
]

// Sky top, sky bottom, sun top, sun bottom, ground, grid lines.
export const SYNTH = [
  [0x1b0b3b, 0xe8467c, 0xffd166, 0xff5f7e, 0x13072e, 0xff4fd8],
  [0x0b132b, 0x5b4b8a, 0xfff07a, 0xff8c42, 0x0a0f1f, 0x3ad6ff],
  [0x2d1e4f, 0xff9a62, 0xfff3b0, 0xff6b6b, 0x24133b, 0xffb0d9],
  [0x08263b, 0x1f8a9e, 0xf9f871, 0xf2a65a, 0x061a26, 0x7af5d1],
]

// Classic 8 × 8 one-bit fills, one byte per row.
export const PATTERNS = [
  [0xff, 0x80, 0x80, 0x80, 0xff, 0x08, 0x08, 0x08],
  [0xcc, 0xcc, 0x33, 0x33, 0xcc, 0xcc, 0x33, 0x33],
  [0xc1, 0x83, 0x07, 0x0e, 0x1c, 0x38, 0x70, 0xe0],
  [0x80, 0x80, 0x41, 0x3e, 0x08, 0x08, 0x14, 0xe3],
  [0x00, 0x66, 0x66, 0x00, 0x00, 0x66, 0x66, 0x00],
  [0x81, 0x42, 0x24, 0x18, 0x81, 0x42, 0x24, 0x18],
  [0x00, 0x18, 0x18, 0x7e, 0x7e, 0x18, 0x18, 0x00],
  [0xff, 0x88, 0x88, 0x88, 0xff, 0x88, 0x88, 0x88],
  [0x18, 0x3c, 0x7e, 0xff, 0x7e, 0x3c, 0x18, 0x00],
  [0x33, 0x66, 0xcc, 0x99, 0x33, 0x66, 0xcc, 0x99],
]

// 3 × 3 runes, top row in the high bits.
export const GLYPHS = [
  0b010111010, 0b101010101, 0b111101111, 0b100100111, 0b111010010, 0b111000111, 0b101101101, 0b100010001, 0b110011001,
  0b101101111, 0b111100111, 0b010101010, 0b011010110, 0b111001001,
]

// The seven tetrominoes as cells, and their colors: the guideline set, a handheld's greys, an 8-bit set and pastels.
export const TETROMINOES = [
  [
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 0],
  ],
  [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ],
  [
    [0, 0],
    [1, 0],
    [2, 0],
    [1, 1],
  ],
  [
    [1, 0],
    [2, 0],
    [0, 1],
    [1, 1],
  ],
  [
    [0, 0],
    [1, 0],
    [1, 1],
    [2, 1],
  ],
  [
    [0, 0],
    [0, 1],
    [1, 1],
    [2, 1],
  ],
  [
    [2, 0],
    [0, 1],
    [1, 1],
    [2, 1],
  ],
]

export const TETROMINO_COLORS = [
  [0x2ad4e6, 0xf2d230, 0xa64ce0, 0x46d04a, 0xe8413c, 0x3a64e8, 0xf0902a],
  [0x9bbc0f, 0x8bac0f, 0x306230, 0x8bac0f, 0x306230, 0x9bbc0f, 0x306230],
  [0x3cbcfc, 0xf8b800, 0xd800cc, 0x58d854, 0xf83800, 0x0058f8, 0xfca044],
  [0x9ad8e8, 0xf6e3a1, 0xc9b1e8, 0xb5e3b0, 0xf2a7a7, 0xa7b8f2, 0xf5c09a],
]

export const RULES = [18, 22, 30, 60, 86, 90, 102, 110, 126, 150, 182]

// An isometric cube eight pixels wide: top, left and right faces.
export const CUBE = ["...TT...", ".TTTTTT.", "LTTTTTTR", "LLLTTRRR", "LLLLRRRR", "LLLLRRRR", ".LLLRRR.", "...LR..."]

export const DEFINITIONS_FIRST: Definition[] = [
  {
    id: "pixel-mesh",
    name: "Pixel mesh",
    family: "Gradients",
    label: "James's mesh waves on a 16 grid, dithered to its four inks",
    animated: true,
    resolve: (random) => {
      const position = random("mesh")

      return { grid: 16, seedX: position() * 40, seedY: position() * 40, ...palette(random("palette")) }
    },
    paint: (pixels, p, t) => {
      const inks = colors(p).slice(1)

      pixels.each((x, y) => {
        const u = (x + 0.5) / pixels.n
        const v = 1 - (y + 0.5) / pixels.n
        const mx = u * 3.6 + p.seedX
        const my = (v - u * 0.02) * 2.4 + p.seedY

        return [0, 1, 2].reduce((color, i) => {
          const sx = mx * (0.35 + 0.12 * i) + t * 0.2 * (i + 1)
          const sy = my * 0.6 + i * 3.7
          const k = smoothstep(0.35, 0.75, 0.65 * valueNoise(sx, sy) + 0.35 * valueNoise(sx * 2.1 + 7, sy * 2.1 + 7))

          return k > threshold(x, y) ? inks[i + 1] : color
        }, inks[0])
      })
    },
  },
  {
    id: "dither",
    name: "Dither ramp",
    family: "Pixel and dither",
    label: "A three-step gradient through a 4×4 Bayer matrix",
    animated: true,
    resolve: (random) => {
      const r = random("dither")
      const all = colors(palette(random("palette")))
      const ramp = ramped(shuffle(r, all).slice(0, 3))

      return {
        grid: 16,
        mode: r() < 0.6 ? 0 : 1,
        angle: r() * Math.PI * 2,
        cx: 0.15 + r() * 0.7,
        cy: 0.15 + r() * 0.7,
        ...prefixed("r", ramp),
      }
    },
    paint: (pixels, p, t) => {
      const ramp = colors(p, "r", 3)
      const angle = p.angle + t * 0.9
      const cx = p.cx + Math.sin(t * 1.3) * 0.2
      const cy = p.cy + Math.sin(t * 1.1) * 0.2

      pixels.each((x, y) => {
        const u = (x + 0.5) / pixels.n
        const v = (y + 0.5) / pixels.n

        const value =
          p.mode === 0
            ? ((u - 0.5) * Math.cos(angle) + (v - 0.5) * Math.sin(angle)) * 1.1 + 0.5
            : Math.hypot(u - cx, v - cy)

        return ramp[dither(value, 3, x, y)]
      })
    },
  },
  {
    id: "plasma",
    name: "Plasma",
    family: "Pixel and dither",
    label: "Demoscene sine plasma posterised to a five-step ramp",
    animated: true,
    resolve: (random) => {
      const r = random("plasma")

      return {
        grid: 16,
        a: 0.5 + r() * 0.7,
        b: 0.5 + r() * 0.7,
        c: 0.3 + r() * 0.5,
        d: 0.6 + r() * 0.8,
        p1: r() * 6.28,
        p2: r() * 6.28,
        p3: r() * 6.28,
        cx: r(),
        cy: r(),
        ...prefixed("r", ramped(colors(palette(random("palette"))))),
      }
    },
    paint: (pixels, p, t) => {
      const ramp = colors(p, "r", 5)

      pixels.each((x, y) => {
        const X = ((x + 0.5) / pixels.n) * 6.28
        const Y = ((y + 0.5) / pixels.n) * 6.28

        const value =
          (Math.sin(X * p.a + p.p1 + t * 1.6) +
            Math.sin(Y * p.b + p.p2 - t * 1.1) +
            Math.sin((X + Y) * p.c + p.p3 + t * 0.8) +
            Math.sin(Math.hypot(X - p.cx * 6.28, Y - p.cy * 6.28) * p.d - t * 2)) /
          4

        return ramp[Math.min(4, Math.floor(clamp01(value * 0.6 + 0.5) * 5))]
      })
    },
  },
  {
    id: "contour",
    name: "Contours",
    family: "Pixel and dither",
    label: "Topographic bands of value noise with darker iso-lines",
    animated: true,
    resolve: (random) => {
      const r = random("contour")

      return {
        grid: 16,
        seedX: r() * 40,
        seedY: r() * 40,
        scale: 1.6 + r(),
        ...prefixed("r", ramped(colors(palette(random("palette"))))),
      }
    },
    paint: (pixels, p, t) => {
      const ramp = colors(p, "r", 5)
      const n = pixels.n

      const band = (x: number, y: number) => {
        const X = (x / n) * p.scale + p.seedX + t * 0.3
        const Y = (y / n) * p.scale + p.seedY
        const h = 0.65 * valueNoise(X, Y) + 0.35 * valueNoise(X * 2.1 + 5, Y * 2.1 + 5)

        return Math.max(0, Math.min(4, Math.floor(((h - 0.2) / 0.6) * 5)))
      }

      const bands = Array.from({ length: (n + 2) * (n + 2) }, (_, i) =>
        band((i % (n + 2)) - 1, Math.floor(i / (n + 2)) - 1),
      )

      const at = (x: number, y: number) => bands[(y + 1) * (n + 2) + x + 1]

      pixels.each((x, y) => {
        const b = at(x, y)
        const edge = at(x + 1, y) < b || at(x - 1, y) < b || at(x, y + 1) < b || at(x, y - 1) < b

        return edge ? shade(ramp[b], 0.7) : ramp[b]
      })
    },
  },
  {
    id: "cells",
    name: "Cells",
    family: "Pixel and dither",
    label: "Voronoi cells from four to six seeds, with one-pixel seams",
    animated: true,
    resolve: (random) => ({ grid: 16, seed: seed(random("cells")), ...palette(random("palette")) }),
    paint: (pixels, p, t) => {
      const all = colors(p)
      const rand = mulberry32(p.seed)
      const offset = Math.floor(rand() * 5)

      const sites = Array.from({ length: 4 + Math.floor(rand() * 3) }, (_, i) => {
        const phase = rand() * 6.28

        return {
          x: rand() * pixels.n + Math.sin(t * 1.2 + phase) * 1.5 * Math.min(1, t),
          y: rand() * pixels.n + Math.cos(t * 1.2 + phase) * 1.5 * Math.min(1, t),
          color: all[(i + offset) % 5],
        }
      })

      const seam = shade(ramped(all)[0], 0.55)

      pixels.each((x, y) => {
        const distances = sites
          .map((site) => ({ color: site.color, d: Math.hypot(x + 0.5 - site.x, y + 0.5 - site.y) }))
          .toSorted((a, b) => a.d - b.d)

        return distances[1].d - distances[0].d < 1 ? seam : distances[0].color
      })
    },
  },
  {
    id: "rings",
    name: "Rings",
    family: "Patterns",
    label: "Off-centre concentric rings stepping through three inks",
    animated: true,
    resolve: (random) => {
      const r = random("rings")

      return {
        grid: 16,
        cx: 3 + r() * 10,
        cy: 3 + r() * 10,
        width: 1.5 + r(),
        ...prefixed("r", shuffle(r, colors(palette(random("palette")))).slice(0, 3)),
      }
    },
    paint: (pixels, p, t) => {
      const cycle = colors(p, "r", 3)

      pixels.each((x, y) => {
        const ring = Math.floor((Math.hypot(x + 0.5 - p.cx, y + 0.5 - p.cy) - t * 3) / p.width)

        return cycle[((ring % 3) + 3) % 3]
      })
    },
  },
  {
    id: "kilim",
    name: "Kilim",
    family: "Patterns",
    label: "Stepped diamonds or squares, mirrored like a woven rug",
    animated: true,
    resolve: (random) => {
      const r = random("kilim")

      const [period, band] = pick(r, [
        [16, 2],
        [8, 1],
        [16, 3],
      ])

      return {
        grid: 16,
        period,
        band,
        metric: r() < 0.7 ? 0 : 1,
        ...prefixed("r", shuffle(r, colors(palette(random("palette")))).slice(0, 4)),
      }
    },
    paint: (pixels, p, t) => {
      const cycle = colors(p, "r", 4)
      const center = (p.period - 1) / 2
      const shift = Math.floor(t * 3)

      pixels.each((x, y) => {
        const dx = Math.abs((x % p.period) - center)
        const dy = Math.abs((y % p.period) - center)
        const band = Math.floor((p.metric === 0 ? dx + dy : Math.max(dx, dy)) / p.band) - shift

        return cycle[((band % 4) + 4) % 4]
      })
    },
  },
  {
    id: "triangles",
    name: "Triangles",
    family: "Patterns",
    label: "Four diagonal Truchet tiles; they flip one by one on hover",
    animated: true,
    resolve: (random) => {
      const r = random("triangles")
      const all = colors(palette(random("palette")))
      const ground = pick(r, all)

      return {
        grid: 16,
        seed: seed(r),
        ground,
        ink: legible(
          r,
          all.filter((color) => color !== ground),
          ground,
        ),
      }
    },
    paint: (pixels, p, t) => {
      const rand = mulberry32(p.seed)
      const tiles = Array.from({ length: 4 }, () => ({ o: Math.floor(rand() * 4), r: rand() }))

      pixels.each((x, y) => {
        const tile = tiles[Math.floor(y / 8) * 2 + Math.floor(x / 8)]
        const o = (tile.o + Math.floor(t * 1.2 + tile.r)) % 4
        const lx = o & 1 ? 7 - (x % 8) : x % 8
        const ly = o & 2 ? 7 - (y % 8) : y % 8

        return lx + ly < 7 || (lx + ly === 7 && lx < 4) ? p.ink : p.ground
      })
    },
  },
  {
    id: "quilt",
    name: "Quilt",
    family: "Patterns",
    label: "Half-square triangles mirrored into a four-patch block",
    resolve: (random) => {
      const r = random("quilt")
      const all = colors(palette(random("palette")))

      return { grid: 16, seed: seed(r), ...prefixed("q", [all[0], ...shuffle(r, all.slice(1)).slice(0, 2)]) }
    },
    paint: (pixels, p) => {
      const fabric = colors(p, "q", 3)
      const rand = mulberry32(p.seed)

      const blocks = Array.from({ length: 4 }, () => {
        const a = Math.floor(rand() * 3)

        return { o: Math.floor(rand() * 4), a, b: (a + 1 + Math.floor(rand() * 2)) % 3 }
      })

      pixels.each((x, y) => {
        const X = x < 8 ? x : 15 - x
        const Y = y < 8 ? y : 15 - y
        const block = blocks[Math.floor(Y / 4) * 2 + Math.floor(X / 4)]
        const lx = block.o & 1 ? 3 - (X % 4) : X % 4
        const ly = block.o & 2 ? 3 - (Y % 4) : Y % 4

        return fabric[lx + ly < 3 || (lx + ly === 3 && lx < 2) ? block.a : block.b]
      })
    },
  },
  {
    id: "weave",
    name: "Weave",
    family: "Patterns",
    label: "Basket or twill weave of flat two-pixel strands, each lit along one edge",
    resolve: (random) => {
      const r = random("weave")
      const all = shuffle(r, colors(palette(random("palette"))))

      return {
        grid: 16,
        twill: r() < 0.35 ? 1 : 0,
        strands: r() < 0.5 ? 2 : 1,
        warp: all[0],
        weft: legible(r, all.slice(1), all[0]),
        accent: all[1],
        stripe: r() < 0.4 ? 1 : 0,
      }
    },
    paint: (pixels, p) => {
      pixels.each((x, y) => {
        const cell = 4
        const i = Math.floor(x / cell)
        const j = Math.floor(y / cell)
        const across = p.twill ? (i + j) % 4 < 2 : (i + j) % 2 === 0
        const along = across ? y % cell : x % cell
        const strand = Math.floor(along / (cell / p.strands))
        const edge = along % (cell / p.strands)
        const base = across ? p.weft : p.stripe && i % 3 === 1 ? p.accent : p.warp
        const lit = edge === 0 ? tint(base, 0.18) : edge === cell / p.strands - 1 ? shade(base, 0.62) : base

        return strand % 2 && p.strands === 2 ? shade(lit, 0.9) : lit
      })
    },
  },
  {
    id: "one-bit",
    name: "1-bit",
    family: "Bits and symbols",
    label: "A classic 8×8 fill pattern in one ink; it scrolls on hover",
    animated: true,
    resolve: (random) => {
      const r = random("bits")
      const all = colors(palette(random("palette")))
      const ink = legible(r, all.slice(1), all[0])
      const invert = r() < 0.5

      return {
        grid: 8,
        pattern: Math.floor(r() * PATTERNS.length),
        ox: Math.floor(r() * 8),
        oy: Math.floor(r() * 8),
        ink: invert ? all[0] : ink,
        ground: invert ? ink : all[0],
      }
    },
    paint: (pixels, p, t) => {
      const shift = Math.floor(t * 3)
      const rows = PATTERNS[p.pattern]

      pixels.each((x, y) => ((rows[(y + p.oy + shift) & 7] >> (7 - ((x + p.ox + shift) & 7))) & 1 ? p.ink : p.ground))
    },
  },
  {
    id: "glyphs",
    name: "Glyphs",
    family: "Bits and symbols",
    label: "Four 3×3 runes on coloured tiles; they cycle on hover",
    animated: true,
    resolve: (random) => ({ grid: 16, seed: seed(random("glyphs")), ...palette(random("palette")) }),
    paint: (pixels, p, t) => {
      const all = colors(p)
      const rand = mulberry32(p.seed)

      const grounds = retry(
        () => Array.from({ length: 4 }, () => Math.floor(rand() * 5)),
        (list) => list[0] !== list[1] && list[0] !== list[2] && list[3] !== list[1] && list[3] !== list[2],
      )

      const tiles = grounds.map((ground) => ({
        ground: all[ground],
        ink: legible(
          rand,
          all.filter((_, i) => i !== ground),
          all[ground],
        ),
        glyph: Math.floor(rand() * GLYPHS.length),
        r: rand(),
      }))

      pixels.each((x, y) => {
        const tile = tiles[Math.floor(y / 8) * 2 + Math.floor(x / 8)]
        const lx = (x % 8) - 1
        const ly = (y % 8) - 1

        if (lx < 0 || ly < 0 || lx > 5 || ly > 5) return tile.ground
        const glyph = GLYPHS[(tile.glyph + Math.floor(t * 2 + tile.r)) % GLYPHS.length]

        return (glyph >> (8 - (Math.floor(ly / 2) * 3 + Math.floor(lx / 2)))) & 1 ? tile.ink : tile.ground
      })
    },
  },
  {
    id: "flag",
    name: "Flag",
    family: "Bits and symbols",
    label: "Stripe, cross and canton compositions, like an invented flag",
    resolve: (random) => {
      const r = random("flag")

      return {
        grid: 16,
        layout: Math.floor(r() * 9),
        ...prefixed("f", shuffle(r, colors(palette(random("palette")))).slice(0, 3)),
      }
    },
    paint: (pixels, p) => {
      const [a, b, c] = colors(p, "f", 3)

      const layouts = [
        (x: number, y: number) => (y < 5 ? a : y < 11 ? b : c),
        (x: number, _: number) => (x < 5 ? a : x < 11 ? b : c),
        (x: number, y: number) =>
          (x >= 5 && x <= 6) || (y >= 7 && y <= 8) ? c : (x >= 4 && x <= 7) || (y >= 6 && y <= 9) ? b : a,
        (x: number, y: number) => (x + y < 14 ? a : x + y > 16 ? b : c),
        (x: number, y: number) => (x < 7 && y < 7 ? c : Math.floor(y / 2) % 2 ? b : a),
        (x: number, y: number) => (x < 8 - Math.abs(y - 7.5) ? c : y < 8 ? a : b),
        (x: number, y: number) => (Math.hypot(x - 7.5, y - 7.5) < 4.6 ? b : a),
        (x: number, y: number) => (x < 8 !== y < 8 ? b : a),
        (x: number, y: number) => (Math.abs(x - y) <= 1 || Math.abs(x + y - 15) <= 1 ? b : a),
      ]

      pixels.each(layouts[p.layout])
    },
  },
  {
    id: "identicon",
    name: "Identicon",
    family: "Characters",
    label: "A mirrored 6×6 sprite on a tinted ground",
    resolve: (random) => {
      const r = random("sprite")
      const all = colors(palette(random("palette")))
      const ink = legible(r, all.slice(1), all[0])
      const invert = r() < 0.3

      return {
        grid: 8,
        bits: retry(
          () => Math.floor(r() * 2 ** 18),
          (bits) => ones(bits) >= 7 && ones(bits) <= 12,
        ),
        ink: invert ? all[0] : ink,
        ground: invert ? ink : mix(all[0], ink, 0.14),
      }
    },
    paint: (pixels, p) => {
      pixels.fill(p.ground)

      for (let row = 0; row < 6; row++)
        for (let column = 0; column < 3; column++) {
          if (!((p.bits >> (row * 3 + column)) & 1)) continue
          pixels.set(1 + column, 1 + row, p.ink)
          pixels.set(6 - column, 1 + row, p.ink)
        }
    },
  },
  {
    id: "critter",
    name: "Critter",
    family: "Characters",
    label: "A mirrored little creature with see-through eyes; it walks and blinks on hover",
    animated: true,
    resolve: (random) => {
      const r = random("critter")
      const all = colors(palette(random("palette")))
      const body = pick(r, all.slice(1))

      return {
        grid: 8,
        w1: 1 + Math.floor(r() * 2),
        w3: 2 + Math.floor(r() * 2),
        w4: 1 + Math.floor(r() * 3),
        antenna: Math.floor(r() * 3),
        arms: r() < 0.5 ? 1 : 0,
        legs: 1 + Math.floor(r() * 7),
        feet: Math.floor(r() * 3),
        cyclops: r() < 0.25 ? 1 : 0,
        mouth: r() < 0.35 ? 1 : 0,
        body,
        ground: luma(body) > 0.45 ? mix(0x14151a, body, 0.15) : mix(all[0], body, 0.1),
      }
    },
    paint: (pixels, p, t) => {
      // Rows: antenna, head, eyes, body, belly, legs, feet, and an empty bottom row.
      const widths = [0, p.w1, 3, p.w3, p.w4]
      const step = Math.floor(t * 5) % 2
      const blink = t % 2.2 > 2

      const put = (dc: number, row: number, color: number) => {
        pixels.set(3 - dc, row, color)
        pixels.set(4 + dc, row, color)
      }

      pixels.fill(p.ground)
      widths.forEach((width, row) => {
        for (let dc = 0; dc < width; dc++) put(dc, row, p.body)
      })

      if (p.antenna) put(p.antenna, 0, p.body)

      if (p.arms) put(3, 3, p.body)

      for (let dc = 0; dc < 3; dc++) {
        if (!((p.legs >> dc) & 1)) continue
        put(dc, 5, p.body)
        const shifted = Math.max(0, Math.min(3, dc + (p.feet === 1 ? 1 : p.feet === 2 ? -1 : 0)))
        put(step ? dc : shifted, 6, p.body)
      }

      if (!blink) put(p.cyclops ? 0 : 1, 2, p.ground)

      if (p.mouth && p.w4 > 1) put(0, 4, p.ground)
    },
  },
  {
    id: "phosphor",
    name: "Phosphor",
    family: "Characters",
    label: "A glowing sprite on a dark tube with scanlines; the roll bar passes on hover",
    animated: true,
    resolve: (random) => {
      const r = random("phosphor")

      return {
        grid: 16,
        phosphor: pick(r, PHOSPHORS),
        bits: retry(
          () => Math.floor(r() * 2 ** 15),
          (bits) => ones(bits) >= 7 && ones(bits) <= 11 && (bits & 0b100100100100100) !== 0,
        ),
      }
    },
    paint: (pixels, p, t) => {
      const ground = mix(0x060807, p.phosphor, 0.06)

      const lit = (x: number, y: number) => {
        if (x < 3 || y < 3 || x > 12 || y > 12) return false
        const gx = Math.floor((x - 3) / 2)
        const gy = Math.floor((y - 3) / 2)

        return ((p.bits >> (gy * 3 + (gx < 3 ? gx : 4 - gx))) & 1) === 1
      }

      const bar = ((t * 7) % 24) - 4

      pixels.each((x, y) => {
        const on = lit(x, y)
        const glow = !on && (lit(x - 1, y) || lit(x + 1, y) || lit(x, y - 1) || lit(x, y + 1))
        const base = on ? p.phosphor : glow ? mix(ground, p.phosphor, 0.3) : ground
        const roll = t > 0 ? Math.max(0, 1 - Math.abs(y - bar) / 2.5) : 0
        const scan = y % 2 ? 0.62 : 1
        const vignette = Math.hypot(x - 7.5, y - 7.5) > 7.5 ? 0.8 : 1

        return shade(mix(base, tint(p.phosphor, 0.5), roll * 0.35), scan * vignette)
      })
    },
  },
]
