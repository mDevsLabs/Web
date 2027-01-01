// Twentieth-century art movement project icon styles. Split from procedural-craft.ts.

import { mulberry32 } from "./generated"
import {
  colors,
  css,
  fbm,
  hsl,
  int,
  luma,
  mix,
  pick,
  prefixed,
  range,
  seed,
  shade,
  shuffle,
  smoothstep,
  type Definition,
} from "./procedural-kit"

const DE_STIJL = [0xd7261e, 0x1d3f9a, 0xf6cf1a]

const MEMPHIS_GROUNDS = [0xffe3ec, 0xfff4c2, 0xd9f2ef, 0xe6e1ff, 0x1a1a1a]

const MEMPHIS_INKS = [0xff5fa2, 0xffcd3c, 0x2ec4b6, 0x3a5bff, 0x111111, 0xff7a3d]

const DECO_GROUNDS = [0x101418, 0x0e2a24, 0x1b1f3b, 0x2a0f1a, 0xf1e9d8]

const DECO_METALS = [0xd4af37, 0xc9c9c9, 0xe0a984, 0x7fd1b9]

const KANDINSKY = [0xe0a526, 0xc8323a, 0x24479a, 0x3a8a4f, 0x161616, 0xefe3c8, 0x6b3f8f, 0xe86a2b, 0xe58fb0]

// Ground, then up to three fields.
const ROTHKO = [
  [0x5a1a1a, 0xd9472b, 0x2b0e0e, 0xe8a33d],
  [0x1d2b3a, 0x2f5d62, 0x0d1a24, 0x5e8b7e],
  [0xd96b2b, 0xf2c14e, 0xb3311f, 0xf6e0a6],
  [0x2a1a2e, 0x6b2d5c, 0x111111, 0xa2456b],
  [0x8a8a83, 0x2a2a2a, 0xcfcac0, 0x4a4a4a],
  [0x6e1e2b, 0x1d1d3a, 0xcf3b2c, 0x2b1a14],
  [0x3d5a80, 0x98c1d9, 0x293241, 0xe0fbfc],
]

export const ART: Definition[] = [
  {
    id: "de-stijl",
    name: "De Stijl",
    family: "Art movements",
    label: "Recursive black-lined rectangles with primary fills, sometimes turned 45° like van Doesburg",
    resolve: (random) => {
      const r = random("de-stijl")

      return {
        seed: seed(r),
        depth: int(r, 2, 4),
        weight: range(r, 0.05, 0.085),
        turn: r() < 0.22 ? 1 : 0,
        line: r() < 0.85 ? 0x111111 : 0x5a5a5a,
        white: pick(r, [0xf2efe8, 0xf7f4ee, 0xebe6dc]),
        grey: r() < 0.3 ? 1 : 0,
      }
    },
    vector: (ctx, px, p) => {
      const rand = mulberry32(p.seed)
      const gap = px * p.weight
      const leaves: { x: number; y: number; w: number; h: number }[] = []

      const split = (x: number, y: number, w: number, h: number, depth: number) => {
        if (depth === 0 || (depth < p.depth && rand() < 0.3) || Math.min(w, h) < px * 0.18) {
          leaves.push({ x, y, w, h })

          return
        }

        const k = 0.28 + rand() * 0.44

        if (w > h ? rand() < 0.75 : rand() < 0.25) {
          split(x, y, w * k, h, depth - 1)
          split(x + w * k, y, w * (1 - k), h, depth - 1)

          return
        }

        split(x, y, w, h * k, depth - 1)
        split(x, y + h * k, w, h * (1 - k), depth - 1)
      }

      const extent = p.turn ? px * 1.5 : px
      split(-gap / 2, -gap / 2, extent + gap, extent + gap, p.depth)
      const fills = shuffle(
        rand,
        leaves.map((_, i) => i),
      ).slice(0, Math.max(1, Math.round(leaves.length * 0.4)))

      ctx.save()

      if (p.turn) {
        ctx.translate(px / 2, px / 2)
        ctx.rotate(Math.PI / 4)
        ctx.translate(-extent / 2, -extent / 2)
      }

      ctx.fillStyle = css(p.line)
      ctx.fillRect(-px, -px, extent + px * 2, extent + px * 2)
      leaves.forEach((leaf, i) => {
        const slot = fills.indexOf(i)
        const accent = slot < 0 ? p.white : slot < 3 ? DE_STIJL[(slot + p.seed) % 3] : p.grey ? 0xbdbab3 : p.white
        ctx.fillStyle = css(accent)
        ctx.fillRect(leaf.x + gap / 2, leaf.y + gap / 2, Math.max(0, leaf.w - gap), Math.max(0, leaf.h - gap))
      })
      ctx.restore()
    },
  },
  {
    id: "memphis",
    name: "Memphis",
    family: "Art movements",
    label: "Squiggles, triangles, dot grids and zigzags scattered over a pastel ground",
    resolve: (random) => {
      const r = random("memphis")

      return { seed: seed(r), ground: pick(r, MEMPHIS_GROUNDS), count: int(r, 3, 4) }
    },
    vector: (ctx, px, p) => {
      const rand = mulberry32(p.seed)
      const dark = luma(p.ground) < 0.3
      const inks = MEMPHIS_INKS.filter((ink) => !dark || ink !== 0x111111)
      ctx.fillStyle = css(p.ground)
      ctx.fillRect(0, 0, px, px)
      ctx.lineCap = "round"
      ctx.lineJoin = "round"
      ctx.lineWidth = px * 0.075
      const spots = shuffle(rand, [
        [0.28, 0.28],
        [0.72, 0.3],
        [0.3, 0.72],
        [0.72, 0.72],
      ])
      const kinds = shuffle(rand, [0, 1, 2, 3, 4, 5])

      spots.slice(0, p.count).forEach(([u, v], i) => {
        const x = u * px + (rand() - 0.5) * px * 0.1
        const y = v * px + (rand() - 0.5) * px * 0.1
        const s = px * (0.16 + rand() * 0.08)
        const ink = css(pick(rand, inks))
        ctx.fillStyle = ink
        ctx.strokeStyle = ink
        ctx.beginPath()

        const shapes = [
          () => {
            ctx.moveTo(x - s * 1.2, y)
            Array.from({ length: 13 }, (_, k) =>
              ctx.lineTo(x - s * 1.2 + (k * s * 2.4) / 12, y + Math.sin(k * 1.1) * s * 0.4),
            )
            ctx.stroke()
          },
          () => {
            const turn = rand() * Math.PI * 2
            Array.from({ length: 3 }, (_, k) =>
              ctx.lineTo(
                x + Math.cos(turn + (k * Math.PI * 2) / 3) * s,
                y + Math.sin(turn + (k * Math.PI * 2) / 3) * s,
              ),
            )
            ctx.fill()
          },
          () => {
            Array.from({ length: 9 }, (_, k) => {
              ctx.moveTo(x + ((k % 3) - 1) * s * 0.7 + s * 0.12, y + (Math.floor(k / 3) - 1) * s * 0.7)
              ctx.arc(x + ((k % 3) - 1) * s * 0.7, y + (Math.floor(k / 3) - 1) * s * 0.7, s * 0.12, 0, Math.PI * 2)
            })
            ctx.fill()
          },
          () => {
            ctx.moveTo(x - s * 1.1, y + s * 0.3)
            Array.from({ length: 5 }, (_, k) =>
              ctx.lineTo(x - s * 1.1 + ((k + 1) * s * 2.2) / 5, y + (k % 2 ? 0.3 : -0.3) * s),
            )
            ctx.stroke()
          },
          () => {
            ctx.arc(x, y, s * 0.8, 0, Math.PI * 2)
            ctx.stroke()
          },
          () => {
            ctx.arc(x, y + s * 0.3, s * 0.9, Math.PI, Math.PI * 2)
            ctx.fill()
          },
        ]

        shapes[kinds[i]]()
      })
    },
  },
  {
    id: "deco",
    name: "Art Deco",
    family: "Art movements",
    label: "Metallic sunburst fans, a trio of fans, a ziggurat or a corner fan on a dark lacquer",
    resolve: (random) => {
      const r = random("deco")

      return {
        layout: int(r, 0, 3),
        ground: pick(r, DECO_GROUNDS),
        metal: pick(r, DECO_METALS),
        rays: int(r, 7, 13),
        arcs: int(r, 2, 3),
      }
    },
    vector: (ctx, px, p) => {
      const ground = p.ground === 0xf1e9d8 ? shade(p.metal, 0.45) : p.metal
      ctx.fillStyle = css(p.ground)
      ctx.fillRect(0, 0, px, px)
      ctx.strokeStyle = css(ground)
      ctx.fillStyle = css(ground)
      ctx.lineWidth = px * 0.035

      const fan = (cx: number, cy: number, radius: number, from: number, to: number, filled: boolean) => {
        Array.from({ length: p.rays }, (_, k) => {
          const angle = from + ((to - from) * (k + 0.5)) / p.rays
          ctx.beginPath()
          ctx.moveTo(cx + Math.cos(angle) * radius * 0.3, cy + Math.sin(angle) * radius * 0.3)
          ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius)
          ctx.stroke()
        })
        Array.from({ length: p.arcs }, (_, k) => {
          ctx.beginPath()
          ctx.arc(cx, cy, radius * (1 - k * 0.22), from, to)
          ctx.stroke()
        })
        ctx.beginPath()
        ctx.moveTo(cx, cy)
        ctx.arc(cx, cy, radius * 0.3, from, to)
        ctx.closePath()

        if (filled) ctx.fill()

        if (!filled) ctx.stroke()
      }

      const layouts = [
        () => fan(px / 2, px * 0.92, px * 0.78, Math.PI, Math.PI * 2, true),
        () => {
          fan(px * 0.2, px * 0.95, px * 0.38, Math.PI, Math.PI * 2, false)
          fan(px * 0.8, px * 0.95, px * 0.38, Math.PI, Math.PI * 2, false)
          fan(px / 2, px * 0.95, px * 0.56, Math.PI, Math.PI * 2, true)
        },
        () => {
          const steps = 4
          Array.from({ length: steps }, (_, k) => {
            const w = px * (0.7 - k * 0.15)
            ctx.fillRect((px - w) / 2, px * (0.95 - (k + 1) * 0.1), w, px * 0.1 + 1)
          })
          fan(px / 2, px * 0.55, px * 0.5, Math.PI * 1.08, Math.PI * 1.92, false)
        },
        () => {
          Array.from({ length: p.rays }, (_, k) => {
            if (k % 2) return
            const a = -Math.PI / 2 + ((Math.PI / 2) * k) / p.rays
            const b = -Math.PI / 2 + ((Math.PI / 2) * (k + 1)) / p.rays
            ctx.beginPath()
            ctx.moveTo(0, px)
            ctx.arc(0, px, px * 1.1, a, b)
            ctx.closePath()
            ctx.fill()
          })
          ctx.beginPath()
          ctx.arc(0, px, px * 0.45, -Math.PI / 2, 0)
          ctx.lineTo(0, px)
          ctx.fillStyle = css(p.ground)
          ctx.fill()
          ctx.stroke()
        },
      ]

      layouts[p.layout]()
    },
  },
  {
    id: "kandinsky",
    name: "Kandinsky",
    family: "Art movements",
    label: "Four squares of two to four loose concentric circles in clashing colours",
    resolve: (random) => {
      const r = random("kandinsky")

      return { seed: seed(r), tiles: 2, rings: int(r, 2, 4) }
    },
    vector: (ctx, px, p) => {
      const rand = mulberry32(p.seed)
      const size = px / p.tiles

      for (let i = 0; i < p.tiles; i++)
        for (let j = 0; j < p.tiles; j++) {
          const order = shuffle(rand, KANDINSKY)
          const cx = (i + 0.5) * size
          const cy = (j + 0.5) * size
          ctx.fillStyle = css(order[0])
          ctx.fillRect(i * size - 0.5, j * size - 0.5, size + 1, size + 1)

          for (let k = 0; k < p.rings; k++) {
            const radius = size * 0.44 * (1 - k / (p.rings + 0.4)) * (0.9 + rand() * 0.15)
            ctx.beginPath()
            ctx.arc(cx + (rand() - 0.5) * size * 0.06, cy + (rand() - 0.5) * size * 0.06, radius, 0, Math.PI * 2)
            ctx.fillStyle = css(order[k + 1])
            ctx.fill()
          }
        }
    },
  },
  {
    id: "albers",
    name: "Albers",
    family: "Art movements",
    label: "Homage to the Square: three or four nested squares sinking toward the bottom edge",
    resolve: (random) => {
      const r = random("albers")
      const hue = r()
      const count = int(r, 3, 4)
      const drift = range(r, -0.08, 0.08)
      const rising = r() < 0.6
      const s = range(r, 0.35, 0.8)

      return {
        count,
        ...prefixed(
          "a",
          Array.from({ length: count }, (_, k) => {
            const l = rising ? 0.28 + k * 0.17 : 0.82 - k * 0.15

            return hsl(hue + drift * k, s, l)
          }),
        ),
      }
    },
    vector: (ctx, px, p) => {
      const squares = colors(p, "a", p.count)
      const step = 1 / (p.count + 1)

      squares.forEach((color, k) => {
        const size = px * (1 - k * step)
        const bottom = px * k * step * 0.25
        ctx.fillStyle = css(color)
        ctx.fillRect((px - size) / 2, px - bottom - size, size, size)
      })
    },
  },
  {
    id: "rothko",
    name: "Rothko",
    family: "Art movements",
    label: "Two or three soft-edged colour fields floating on a stained ground",
    resolve: (random) => {
      const r = random("rothko")
      const set =
        r() < 0.75
          ? pick(r, ROTHKO)
          : [shade(hsl(r(), 0.5, 0.3), 1), hsl(r(), 0.6, 0.5), hsl(r(), 0.5, 0.25), hsl(r(), 0.7, 0.6)]
      const count = r() < 0.6 ? 2 : 3

      return {
        grid: 32,
        count,
        split: range(r, 0.38, 0.62),
        margin: range(r, 3, 4.5),
        ...prefixed("f", set),
        seedX: r() * 40,
        seedY: r() * 40,
      }
    },
    paint: (pixels, p) => {
      const [ground, ...fields] = colors(p, "f", 4)
      const gap = 2.2
      const top = p.margin
      const bottom = 32 - p.margin
      const inner = bottom - top - gap * (p.count - 1)
      const heights =
        p.count === 2 ? [inner * p.split, inner * (1 - p.split)] : [inner * 0.3, inner * 0.22, inner * 0.48]

      const bands = heights.map((height, i) => {
        const y0 = top + heights.slice(0, i).reduce((sum, h) => sum + h, 0) + gap * i

        return { y0, y1: y0 + height, color: fields[i] }
      })

      pixels.each((x, y) => {
        const n = fbm(x * 0.25 + p.seedX, y * 0.25 + p.seedY)
        const X = x + 0.5 + (n - 0.5) * 1.6
        const Y = y + 0.5 + (n - 0.5) * 1.6
        const stained = shade(ground, 0.88 + n * 0.22)

        return bands.reduce((color, band) => {
          const edge = Math.min(X - p.margin + 0.6, 32 - p.margin + 0.6 - X, Y - band.y0, band.y1 - Y)

          return mix(color, shade(band.color, 0.9 + n * 0.18), smoothstep(-0.8, 1.4, edge))
        }, stained)
      })
    },
  },
]
