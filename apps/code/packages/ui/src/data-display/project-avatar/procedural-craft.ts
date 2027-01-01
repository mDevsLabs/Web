// Project icon styles from craft: textiles, printmaking and twentieth-century art. See procedural.ts for the contract.

import { mulberry32 } from "./generated"
import { ART } from "./procedural-craft-art"
import {
  clamp01,
  colors,
  css,
  dither,
  fbm,
  grain,
  hsl,
  int,
  legible,
  mix,
  multiply,
  palette,
  pick,
  prefixed,
  range,
  retry,
  seed,
  shade,
  shuffle,
  smoothstep,
  tint,
  type Definition,
} from "./procedural-kit"

// Red, navy, green, yellow, white and the like: five threads each, as real setts use.
const TARTANS = [
  [0xb81d2b, 0x1b2a4a, 0x1e5631, 0xf2c230, 0xf4f1ea],
  [0x1b2a4a, 0x1e4d2b, 0x101010, 0x2b3f6b, 0x3d6b3d],
  [0xf4f1ea, 0x1b2a4a, 0x1e5631, 0xf2c230, 0x101010],
  [0xf2c230, 0x1e5631, 0xb81d2b, 0x101010, 0xf4f1ea],
  [0xc9a77c, 0x161616, 0xf4f1ea, 0xa6192e, 0x8a6b4a],
  [0xe8a0b4, 0x6b2d5c, 0xf4f1ea, 0x2a9d8f, 0xffd166],
  [0x7a8c9e, 0x2f3e4f, 0xe6e2d6, 0xc44536, 0x51606f],
]

// Ink, then ground.
const HOUNDSTOOTH = [
  [0x161616, 0xf2efe6],
  [0x4a2f1f, 0xe9dcc3],
  [0x1b2a4a, 0xf4f1ea],
  [0x8f1d21, 0x161616],
  [0x2d3a2e, 0xd9cfb4],
]

const RISO = [0xff48b0, 0x0078bf, 0xffe800, 0x00a95c, 0xff6c2f, 0x765ba7, 0x00838a, 0xf15060, 0x5ec8e5, 0x3255a4]

const PAPERS = [0xf5f0e6, 0xfffcf2, 0xe8dcc2, 0xf3ece0]

const INDIGO = [0x1b2a55, 0x22315e, 0x141c33, 0x7a3f22, 0x2b2b2e]

const POP = [0xff2d6f, 0xffd60a, 0x00b4d8, 0x8338ec, 0x06d6a0, 0xff7b00, 0x111111, 0xf8f4ec, 0x3a86ff]

// Six-by-six motifs for the screenprint, top row in the high bits.
const MOTIFS = [
  [0b010010, 0b111111, 0b111111, 0b111111, 0b011110, 0b001100],
  [0b001100, 0b001100, 0b111111, 0b011110, 0b011110, 0b110011],
  [0b011110, 0b101101, 0b111111, 0b101101, 0b110011, 0b011110],
  [0b000110, 0b001100, 0b011110, 0b001100, 0b011000, 0b010000],
  [0b001100, 0b001100, 0b011110, 0b111111, 0b111111, 0b011110],
  [0b010010, 0b110011, 0b001100, 0b001100, 0b110011, 0b010010],
]

const TEXTILES: Definition[] = [
  {
    id: "tartan",
    name: "Tartan",
    family: "Textiles",
    label: "A mirrored sett of three to five stripes, woven in 2/2 twill; it slides on hover",
    animated: true,
    resolve: (random) => {
      const r = random("tartan")
      const threads = r() < 0.55 ? pick(r, TARTANS) : colors(palette(random("palette")))
      const count = int(r, 3, 5)

      const order = retry(
        () => Array.from({ length: count }, () => Math.floor(r() * 5)),
        (list) => list.every((color, i) => i === 0 || color !== list[i - 1]),
      )

      return {
        grid: r() < 0.6 ? 16 : 24,
        count,
        twill: r() < 0.5 ? 1 : -1,
        ...prefixed(
          "s",
          order.map((i) => threads[i]),
        ),
        ...prefixed(
          "w",
          order.map((_, i) => (i === 0 ? int(r, 3, 6) : r() < 0.35 ? 1 : int(r, 2, 4))),
        ),
      }
    },
    paint: (pixels, p, t) => {
      const stripes = colors(p, "s", p.count)
      const widths = colors(p, "w", p.count)
      const period = widths.reduce((sum, width) => sum + width, 0)
      const shift = Math.floor(t * 4)

      const thread = (i: number) => {
        const k = (((i + shift) % (period * 2)) + period * 2) % (period * 2)
        const along = k < period ? k : period * 2 - 1 - k
        const index = widths.findIndex((_, j) => widths.slice(0, j + 1).reduce((sum, w) => sum + w, 0) > along)

        return stripes[index]
      }

      pixels.each((x, y) => (((x + p.twill * y) & 3) < 2 ? shade(thread(x), 0.9) : thread(y)))
    },
  },
  {
    id: "houndstooth",
    name: "Houndstooth",
    family: "Textiles",
    label: "Four-and-four threads in a 2/2 twill, one and a half to three teeth across, sometimes overchecked",
    animated: true,
    resolve: (random) => {
      const r = random("houndstooth")
      const all = colors(palette(random("palette")))
      const ink = legible(r, all.slice(1), all[0])
      const [color, ground] = r() < 0.5 ? pick(r, HOUNDSTOOTH) : r() < 0.6 ? [ink, all[0]] : [all[0], ink]

      const [grid, unit] = pick(r, [
        [16, 1],
        [24, 1],
        [16, 1],
        [12, 1],
      ])

      return {
        grid,
        unit,
        ink: color,
        ground,
        over: r() < 0.35 ? 1 : 0,
        overColor: pick(
          r,
          all.slice(1).filter((c) => c !== color && c !== ground),
        ),
        dir: r() < 0.5 ? 1 : -1,
        ox: int(r, 0, 7),
        oy: int(r, 0, 7),
      }
    },
    paint: (pixels, p, t) => {
      const shift = Math.floor(t * 3)

      pixels.each((x, y) => {
        const i = Math.floor(x / p.unit) + p.ox + shift
        const j = Math.floor(y / p.unit) + p.oy
        const warp = (i & 7) < 4 ? p.ink : p.ground
        const weft = (j & 7) < 4 ? p.ink : p.ground
        const color = ((i + p.dir * j) & 3) < 2 ? warp : weft

        return p.over && ((i & 15) === 9 || (j & 15) === 9) ? mix(color, p.overColor, 0.7) : color
      })
    },
  },
  {
    id: "gingham",
    name: "Gingham",
    family: "Textiles",
    label: "Even checks with a half-tone where bands cross, or a buffalo check or windowpane",
    resolve: (random) => {
      const r = random("gingham")
      const all = colors(palette(random("palette")))

      return {
        grid: 16,
        size: int(r, 2, 4),
        kind: pick(r, [0, 0, 0, 1, 2]),
        ink: legible(r, all.slice(1), all[0]),
        paper: r() < 0.7 ? all[0] : 0xffffff,
        ox: int(r, 0, 3),
        oy: int(r, 0, 3),
      }
    },
    paint: (pixels, p) => {
      pixels.each((x, y) => {
        const a = Math.floor((x + p.ox) / p.size) % 2 === 0
        const b = Math.floor((y + p.oy) / p.size) % 2 === 0
        const texture = (x + y) % 2 ? 0.93 : 1

        if (p.kind === 1) {
          if (a && b) return shade(mix(0x111111, p.ink, 0.25), 1)

          return a || b ? shade(p.ink, 0.62 * texture) : p.ink
        }

        if (p.kind === 2) {
          const period = p.size * 2 + 2
          const line = (x + p.ox) % period === 0 || (y + p.oy) % period === 0
          const thin = (x + p.ox) % period === p.size + 1 || (y + p.oy) % period === p.size + 1

          return line ? p.ink : thin ? mix(p.paper, p.ink, 0.3) : p.paper
        }

        if (a && b) return p.ink

        return a || b ? shade(mix(p.paper, p.ink, 0.5), texture) : p.paper
      })
    },
  },
  {
    id: "argyle",
    name: "Argyle",
    family: "Textiles",
    label: "Harlequin diamonds with a dashed or solid overcheck through their centres",
    resolve: (random) => {
      const r = random("argyle")
      const all = shuffle(r, colors(palette(random("palette"))))
      const [a, b] = all

      return {
        grid: 16,
        across: pick(r, [1, 2, 2]),
        tall: pick(r, [1, 1.3, 1.6]),
        oy: range(r, 0, 4),
        dashed: r() < 0.6 ? 1 : 0,
        a,
        b,
        line: legible(r, all.slice(2), mix(a, b, 0.5)),
      }
    },
    paint: (pixels, p) => {
      const w = 16 / p.across
      const h = w * p.tall
      const scale = 1 / Math.hypot(1 / w, 1 / h)

      pixels.each((x, y) => {
        const u = (x + 0.5) / w + (y + 0.5 - p.oy) / h + 0.5
        const v = (x + 0.5) / w - (y + 0.5 - p.oy) / h + 0.5
        const base = (Math.floor(u) + Math.floor(v)) & 1 ? p.b : p.a
        const du = Math.abs((((u % 1) + 1) % 1) - 0.5) * scale
        const dv = Math.abs((((v % 1) + 1) % 1) - 0.5) * scale
        const dash = !p.dashed || (x + y) % 3 !== 2

        return (du < 0.55 || dv < 0.55) && dash ? p.line : base
      })
    },
  },
  {
    id: "zigzag",
    name: "Zigzag",
    family: "Textiles",
    label: "Chevron stripes, or bargello flame-stitch peaks in graded shades; they climb on hover",
    animated: true,
    resolve: (random) => {
      const r = random("zigzag")
      const all = colors(palette(random("palette")))
      const flame = r() < 0.4 ? 1 : 0
      const [from, to] = shuffle(r, all.slice(1))
      const count = int(r, 3, 4)

      return {
        grid: 16,
        flame,
        seed: seed(r),
        period: pick(r, [4, 8, 8, 16]),
        width: int(r, 2, 3),
        vertical: r() < 0.25 ? 1 : 0,
        count: flame ? 5 : count,
        ...prefixed(
          "z",
          flame
            ? [shade(from, 0.6), from, mix(from, to, 0.5), to, tint(to, 0.5)]
            : [all[0], ...shuffle(r, all.slice(1))].slice(0, count),
        ),
      }
    },
    paint: (pixels, p, t) => {
      const cycle = colors(p, "z", p.count)
      const rand = mulberry32(p.seed)
      const walk = Array.from({ length: 16 }).reduce<number[]>(
        (list) => [...list, (list[list.length - 1] ?? 0) + pick(rand, [-2, -1, 1, 1, 2, 2])],
        [],
      )
      const shift = t * 4

      pixels.each((cx, cy) => {
        const x = p.vertical ? cy : cx
        const y = p.vertical ? cx : cy
        const k = (x % p.period) / p.period
        const offset = p.flame ? walk[x] : Math.abs(k - 0.5) * p.period
        const band = Math.floor((y + offset + shift) / p.width)

        return cycle[((band % p.count) + p.count) % p.count]
      })
    },
  },
  {
    id: "seigaiha",
    name: "Seigaiha",
    family: "Textiles",
    label: "Overlapping wave scales of three or four rings, one and a half to two across; the rings ripple on hover",
    animated: true,
    resolve: (random) => {
      const r = random("seigaiha")
      const all = colors(palette(random("palette")))
      const classic = r() < 0.35
      const [a, b, c] = shuffle(r, all.slice(1))

      return {
        across: pick(r, [1.5, 2, 2]),
        rings: int(r, 3, 4),
        lines: r() < 0.4 ? 1 : 0,
        accent: r() < 0.4 ? 1 : 0,
        ground: classic ? 0x1d3557 : a,
        ink: classic ? 0xf4efe6 : legible(r, [b, c, all[0]], a),
        third: c,
      }
    },
    vector: (ctx, px, p, t) => {
      const radius = px / p.across / 2
      const step = radius * 0.5
      const phase = (t * 0.8) % 1

      for (let j = -1; j * step < px + radius; j++)
        for (let i = -1; i * radius * 2 < px + radius * 2; i++) {
          const cx = i * radius * 2 + (j % 2 ? radius : 0)
          const cy = j * step

          for (let k = 0; k < p.rings; k++) {
            const ring = Math.max(0, radius * (1 - (k - (k ? phase : 0)) / p.rings))
            ctx.beginPath()
            ctx.arc(cx, cy, ring, 0, Math.PI * 2)

            if (p.lines) {
              ctx.fillStyle = css(p.ground)
              ctx.fill()
              ctx.strokeStyle = css(p.accent && k === p.rings - 1 ? p.third : p.ink)
              ctx.lineWidth = radius * 0.1
              ctx.stroke()
              continue
            }

            ctx.fillStyle = css(k % 2 ? p.ink : p.accent && k === 2 ? p.third : p.ground)
            ctx.fill()
          }
        }
    },
  },
  {
    id: "tie-dye",
    name: "Tie-dye",
    family: "Textiles",
    label: "A dye spiral, bullseye or crumple with bleeding bands and white crinkles",
    resolve: (random) => {
      const r = random("tie-dye")
      const rainbow = r() < 0.55
      const count = int(r, 4, 6)
      const hue = r()
      const inks = shuffle(r, colors(palette(random("palette"))).slice(1))

      return {
        grid: 32,
        kind: pick(r, [0, 0, 1, 2]),
        arms: int(r, 2, 5),
        twist: range(r, 2, 6) * (r() < 0.5 ? -1 : 1),
        cx: range(r, 10, 22),
        cy: range(r, 10, 22),
        seedX: r() * 40,
        seedY: r() * 40,
        count: rainbow ? count : 4,
        ...prefixed("d", rainbow ? Array.from({ length: count }, (_, i) => hsl(hue + i / count, 0.85, 0.55)) : inks),
      }
    },
    paint: (pixels, p) => {
      const dyes = colors(p, "d", p.count)

      pixels.each((x, y) => {
        const dx = x + 0.5 - p.cx
        const dy = y + 0.5 - p.cy
        const d = Math.hypot(dx, dy) / 32
        const wobble = fbm(x * 0.15 + p.seedX, y * 0.15 + p.seedY)
        const angle = Math.atan2(dy, dx) / (Math.PI * 2)

        const value =
          p.kind === 0
            ? angle * p.arms + p.twist * Math.sqrt(d) + wobble * 0.5
            : p.kind === 1
              ? d * 7 + wobble * 1.2 + Math.sin(angle * Math.PI * 2 * p.arms) * 0.15
              : fbm(x * 0.09 + p.seedY, y * 0.09 + p.seedX) * p.count * 1.6

        const band = Math.floor(value * (p.kind === 0 ? 1 : 1))
        const along = value - band
        const a = dyes[((band % p.count) + p.count) % p.count]
        const b = dyes[(((band + 1) % p.count) + p.count) % p.count]
        const color = mix(a, b, smoothstep(0.7, 1, along))
        const crinkle = fbm(x * 0.6 + p.seedX * 2, y * 0.6 + p.seedY)

        return crinkle > 0.74 ? mix(color, 0xffffff, 0.55) : color
      })
    },
  },
  {
    id: "shibori",
    name: "Shibori",
    family: "Textiles",
    label: "Resist-dyed indigo: clamped squares, circles or diamonds, pole-wrapped stripes or spider webs",
    resolve: (random) => {
      const r = random("shibori")

      return {
        grid: 32,
        kind: pick(r, [0, 0, 1, 2]),
        dye: pick(r, INDIGO),
        cloth: pick(r, [0xeef0ee, 0xf2ead8, 0xe3e8ee]),
        cells: pick(r, [2, 3, 4]),
        shape: int(r, 0, 2),
        angle: range(r, 0.3, 1.2) * (r() < 0.5 ? 1 : -1),
        spacing: range(r, 3.5, 6),
        centers: int(r, 1, 3),
        seed: seed(r),
        seedX: r() * 40,
        seedY: r() * 40,
      }
    },
    paint: (pixels, p) => {
      const rand = mulberry32(p.seed)
      const webs = Array.from({ length: p.centers }, () => ({
        x: range(rand, 6, 26),
        y: range(rand, 6, 26),
        r: range(rand, 7, 12),
      }))
      const size = 32 / p.cells

      pixels.each((x, y) => {
        const n = fbm(x * 0.2 + p.seedX, y * 0.2 + p.seedY)
        const kinds = [
          () => {
            const u = ((x + 0.5) % size) / size - 0.5
            const v = ((y + 0.5) % size) / size - 0.5
            const d = [Math.max(Math.abs(u), Math.abs(v)), Math.hypot(u, v), Math.abs(u) + Math.abs(v)][p.shape]

            return smoothstep(0.32, 0.22, d + (n - 0.5) * 0.18)
          },
          () => {
            const v = (x * Math.cos(p.angle) + y * Math.sin(p.angle)) / p.spacing + n * 1.4

            return smoothstep(0.8, 0.97, Math.abs(Math.sin(v * Math.PI))) * smoothstep(0.25, 0.5, n)
          },
          () =>
            Math.max(
              ...webs.map((web) => {
                const d = Math.hypot(x + 0.5 - web.x, y + 0.5 - web.y)
                const spoke = Math.abs(Math.sin(Math.atan2(y + 0.5 - web.y, x + 0.5 - web.x) * 6 + d * 0.15))

                return d < web.r ? smoothstep(0.75, 0.98, spoke) * (1 - d / web.r) + (d < 1.6 ? 1 : 0) : 0
              }),
            ),
          () => {
            const row = Math.round(y / p.spacing) * p.spacing
            const stitch = Math.abs(y - row) < 0.8 && Math.floor(x / 2 + row) % 2 === 0

            return stitch ? 0.85 : 0
          },
        ]

        const resist = clamp01(kinds[p.kind]())
        const dyed = shade(p.dye, 0.85 + n * 0.3)

        return [dyed, mix(dyed, p.cloth, 0.5), p.cloth][dither(resist, 3, x, y)]
      })
    },
  },
]

const PRINT: Definition[] = [
  {
    id: "risograph",
    name: "Risograph",
    family: "Print",
    label: "Two fluorescent inks, each a disc, stripes, half or ring, overprinted out of register with grain",
    resolve: (random) => {
      const r = random("riso")
      const [a, b] = shuffle(r, RISO)

      const layer = (prefix: string) =>
        prefixed(prefix, [int(r, 0, 3), range(r, 0.3, 0.7), range(r, 0.3, 0.7), range(r, 0.3, 0.45), r() * Math.PI])

      return {
        grid: 32,
        paper: pick(r, PAPERS),
        a,
        b,
        ...layer("a"),
        ...layer("b"),
        mx: range(r, 0.8, 1.8) * (r() < 0.5 ? 1 : -1),
        my: range(r, 0.8, 1.8) * (r() < 0.5 ? 1 : -1),
        salt: r() * 100,
      }
    },
    paint: (pixels, p) => {
      const layer = (prefix: string, ox: number, oy: number) => {
        const [kind, cx, cy, size, angle] = colors(p, prefix, 5)
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        const bands = 4 + size * 8

        return (x: number, y: number) => {
          const u = (x + ox) / 32 - cx
          const v = (y + oy) / 32 - cy
          const along = u * cos + v * sin

          if (kind === 1) return Math.floor((along + 2) * bands) % 2
          if (kind === 2) return along > 0 ? 1 : 0
          const d = Math.hypot(u, v)

          return (kind === 0 ? d < size : Math.abs(d - size) < size * 0.4) ? 1 : 0
        }
      }

      const a = layer("a", 0.5, 0.5)
      const b = layer("b", 0.5 + p.mx, 0.5 + p.my)

      // Uneven coverage and speckle are properties of the paper, so both inks share them.
      pixels.each((x, y) => {
        const texture = (0.78 + 0.22 * fbm(x * 0.3 + 7, y * 0.3)) * (grain(x, y, p.salt) < 0.1 ? 0.3 : 1)

        return multiply(multiply(p.paper, mix(0xffffff, p.a, a(x, y) * texture)), mix(0xffffff, p.b, b(x, y) * texture))
      })
    },
  },
  {
    id: "halftone",
    name: "Halftone",
    family: "Print",
    label: "A rotated dot screen of a gradient, sphere or wave, sometimes two screens overprinted",
    resolve: (random) => {
      const r = random("halftone")
      const all = colors(palette(random("palette")))
      const ink = legible(r, all.slice(1), all[0])
      const field = int(r, 0, 3)

      return {
        cells: int(r, 6, 9),
        angle: (pick(r, [15, 45, 75, 0]) * Math.PI) / 180,
        field,
        dir: r() * Math.PI * 2,
        cx: range(r, 0.3, 0.7),
        cy: range(r, 0.3, 0.7),
        paper: all[0],
        ink,
        second: r() < 0.4 ? 1 : 0,
        ink2: pick(
          r,
          all.slice(1).filter((color) => color !== ink),
        ),
      }
    },
    vector: (ctx, px, p) => {
      ctx.fillStyle = css(p.paper)
      ctx.fillRect(0, 0, px, px)

      const tone = (u: number, v: number, screen: number) => {
        const dx = u - p.cx
        const dy = v - p.cy
        const along = dx * Math.cos(p.dir + screen * 2) + dy * Math.sin(p.dir + screen * 2)

        const fields = [
          () => along + 0.5,
          () => 1 - Math.hypot(dx, dy) * 1.6,
          () => {
            const d = Math.hypot(dx, dy) / 0.34

            return d > 1 ? 0.06 : 1 - (Math.sqrt(1 - Math.min(1, d * d)) * 0.6 + 0.25 - (dx + dy) * 0.7)
          },
          () => 0.5 + 0.5 * Math.sin(along * 14),
        ]

        return clamp01(fields[p.field]())
      }

      const screens = p.second ? [0, 1] : [0]
      ctx.globalCompositeOperation = "multiply"
      screens.forEach((screen) => {
        const cell = px / p.cells
        const angle = p.angle + screen * (Math.PI / 6)
        ctx.fillStyle = css(screen ? p.ink2 : p.ink)

        for (let i = -p.cells; i < p.cells * 2; i++)
          for (let j = -p.cells; j < p.cells * 2; j++) {
            const lx = (i + 0.5) * cell
            const ly = (j + 0.5) * cell
            const x = px / 2 + (lx - px / 2) * Math.cos(angle) - (ly - px / 2) * Math.sin(angle)
            const y = px / 2 + (lx - px / 2) * Math.sin(angle) + (ly - px / 2) * Math.cos(angle)

            if (x < -cell || y < -cell || x > px + cell || y > px + cell) continue
            const radius = Math.sqrt(tone(x / px, y / px, screen)) * cell * 0.62

            if (radius < cell * 0.06) continue
            ctx.beginPath()
            ctx.arc(x, y, radius, 0, Math.PI * 2)
            ctx.fill()
          }
      })
      ctx.globalCompositeOperation = "source-over"
    },
  },
  {
    id: "linocut",
    name: "Linocut",
    family: "Print",
    label: "A sun, peak, moon or hill left standing in paper, with gouged lines that shorten away from it",
    resolve: (random) => {
      const r = random("linocut")

      return {
        grid: 24,
        motif: int(r, 0, 3),
        mx: range(r, 8, 16),
        my: range(r, 7, 12),
        size: range(r, 4.5, 6.5),
        spacing: pick(r, [3, 3, 4]),
        horizon: int(r, 16, 19),
        ink: pick(r, [0x161616, 0x1d2b4f, 0x5a1a1a, 0x1f3b2c, 0x3a2a4f]),
        paper: pick(r, [0xf2ead8, 0xf6f1e7, 0xe9d8b4, 0xf0d9c8]),
        seedX: r() * 40,
        seedY: r() * 40,
      }
    },
    paint: (pixels, p) => {
      pixels.each((x, y) => {
        const X = x + 0.5
        const Y = y + 0.5
        const dx = X - p.mx
        const dy = Y - p.my
        const d = Math.hypot(dx, dy)

        const motifs = [
          () => d < p.size,
          () => Y > p.my - p.size && Y < p.horizon && Math.abs(dx) < (Y - (p.my - p.size)) * 0.85,
          () => d < p.size && Math.hypot(dx - p.size * 0.5, dy - p.size * 0.2) > p.size * 0.8,
          () => Y > p.my + 2 + Math.sin(X * 0.3 + p.seedX) * 2.5 && Y < p.horizon,
        ]

        if (motifs[p.motif]()) {
          const gouge =
            p.motif === 1 ? Y > p.my - p.size * 0.2 && (x + y) % 4 === 0 : p.motif === 3 && (x - y * 2) % 6 === 0

          return gouge ? p.ink : p.paper
        }

        const wobble = fbm(X * 0.3 + p.seedX, Y * 0.3 + p.seedY)

        if (Y >= p.horizon) return (y - p.horizon) % 2 === 1 && wobble > 0.35 ? p.paper : p.ink
        const near = 1 - clamp01((d - p.size) / 11)

        return y % p.spacing === 1 && wobble < near * 0.95 ? p.paper : p.ink
      })
    },
  },
  {
    id: "screenprint",
    name: "Screenprint",
    family: "Print",
    label: "A pop motif repeated in clashing colourways with a misregistered shadow, or one big",
    resolve: (random) => {
      const r = random("screenprint")
      const ways = shuffle(r, POP)

      return {
        grid: 16,
        motif: int(r, 0, MOTIFS.length - 1),
        single: r() < 0.5 ? 1 : 0,
        dx: pick(r, [1, -1]),
        dy: pick(r, [1, 0, -1]),
        ...prefixed("g", ways.slice(0, 4)),
        ...prefixed("i", ways.slice(4, 8)),
        ...prefixed("s", ways.slice(1, 5)),
      }
    },
    paint: (pixels, p) => {
      const grounds = colors(p, "g", 4)
      const inks = colors(p, "i", 4)
      const shadows = colors(p, "s", 4)
      const motif = MOTIFS[p.motif]
      const at = (x: number, y: number) => x >= 0 && y >= 0 && x < 6 && y < 6 && ((motif[y] >> (5 - x)) & 1) === 1

      pixels.each((x, y) => {
        if (p.single) {
          const lx = Math.floor((x - 2) / 2)
          const ly = Math.floor((y - 2) / 2)

          if (at(lx, ly)) return inks[0]

          return at(Math.floor((x - 2 - p.dx) / 2), Math.floor((y - 2 - p.dy) / 2)) ? shadows[1] : grounds[0]
        }

        const panel = Math.floor(y / 8) * 2 + Math.floor(x / 8)
        const lx = (x % 8) - 1
        const ly = (y % 8) - 1
        const ink = inks[panel] === grounds[panel] ? shadows[panel] : inks[panel]

        if (at(lx, ly)) return ink

        return at(lx - p.dx, ly - p.dy) ? shadows[(panel + 1) % 4] : grounds[panel]
      })
    },
  },
]

export const CRAFT: Definition[] = [...TEXTILES, ...PRINT, ...ART]
