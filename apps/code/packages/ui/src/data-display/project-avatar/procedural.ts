// Experimental generators for the default project avatar, compared side by side in the Lab. Each keeps the
// mesh's contract (see generated.ts): the values that define an icon are resolved once from a key, so a stored icon
// never changes, and drawing is a CPU pass on a 2D canvas clipped to the same rounded tile. Most styles paint a small
// grid of pixels that is scaled up nearest-neighbour, with limited palettes and ordered dithering. Only the components
// lab imports this module.

import {
  cyrb53,
  drawProjectIcon,
  generateProjectIcon,
  mulberry32,
  tileMask,
  valueNoise,
  type GeneratedProjectIcon,
} from "./generated"
import { CRAFT } from "./procedural-craft"
import {
  colors,
  css,
  dither,
  ease,
  int,
  legible,
  luma,
  mix,
  normalize,
  palette,
  pick,
  Pixels,
  prefixed,
  ramped,
  retry,
  seed,
  shade,
  shuffle,
  stars,
  tint,
  type Definition,
} from "./procedural-kit"
import { MACHINE } from "./procedural-machine"
import { WORLD } from "./procedural-world"

export type ProjectIconStyle = {
  readonly id: string
  readonly name: string
  readonly label: string
  /** The gallery group the style belongs to. */
  readonly family: string
  /** Whether the style has a hover animation. */
  readonly animated: boolean
  readonly generate: (key: string) => GeneratedProjectIcon
  /** Draws the icon `seconds` into its hover animation (0 is the static frame) into a square `px` × `px` context. */
  readonly draw: (ctx: CanvasRenderingContext2D, px: number, icon: GeneratedProjectIcon, seconds: number) => void
}

// Curated colors for scenes James's paper-and-ink palettes do not cover.
import {
  DEFINITIONS_FIRST,
  SPACE,
  LEAVES,
  SOILS,
  SCENES,
  SYNTH,
  TETROMINOES,
  TETROMINO_COLORS,
  RULES,
  CUBE,
} from "./procedural-defs"

const DEFINITIONS: Definition[] = [
  ...DEFINITIONS_FIRST,
  {
    id: "planet",
    name: "Planet",
    family: "Scenes",
    label: "A banded, dithered planet, sometimes ringed; it turns on hover",
    animated: true,
    resolve: (random) => {
      const r = random("planet")
      const inks = colors(palette(random("palette"))).slice(1)
      const [a, b, ring] = shuffle(r, inks)

      return {
        grid: 16,
        seed: seed(r),
        space: pick(r, SPACE),
        a,
        b,
        ringColor: tint(ring, 0.35),
        ring: r() < 0.4 ? 1 : 0,
        tilt: (r() - 0.5) * 0.8,
        radius: 5.2 + r() * 1.2,
        bands: 2 + r() * 3,
        phase: r() * 6.28,
      }
    },
    paint: (pixels, p, t) => {
      pixels.fill(p.space)
      stars(pixels, mulberry32(p.seed), p.space, 5)
      const [lx, ly, lz] = normalize(-0.55, -0.5, 0.67)
      const cos = Math.cos(p.tilt)
      const sin = Math.sin(p.tilt)

      pixels.each((x, y) => {
        const dx = (x + 0.5 - 8) / p.radius
        const dy = (y + 0.5 - 8) / p.radius
        const rx = dx * cos + dy * sin
        const ry = -dx * sin + dy * cos
        const e = (rx / 1.75) ** 2 + (ry / 0.42) ** 2
        const ring = p.ring === 1 && e > 0.72 && e < 1

        if (dx * dx + dy * dy > 1) return ring ? p.ringColor : undefined

        if (ring && ry > 0) return p.ringColor
        const dz = Math.sqrt(1 - dx * dx - dy * dy)
        const lon = Math.atan2(dx, dz) + t * 1.2
        const base = Math.sin(dy * p.bands * Math.PI + p.phase + 0.6 * Math.sin(lon * 2 + dy * 3)) > 0 ? p.a : p.b

        return [shade(base, 0.5), base, tint(base, 0.3)][dither((dx * lx + dy * ly + dz * lz) * 0.75 + 0.3, 3, x, y)]
      })
    },
  },
  {
    id: "moon",
    name: "Moon",
    family: "Scenes",
    label: "A cratered moon in phase with a faint halo; it waxes on hover",
    animated: true,
    resolve: (random) => {
      const r = random("moon")
      const paper = colors(palette(random("palette")))[0]

      return {
        grid: 16,
        seed: seed(r),
        night: pick(r, SPACE),
        moon: mix(paper, 0xd8dce6, r() * 0.6),
        radius: 5.4 + r(),
        ox: (r() - 0.5) * 1.2,
        oy: (r() - 0.5) * 1.2,
        phase: 0.55 + r() * 0.9,
        side: r() < 0.5 ? -1 : 1,
      }
    },
    paint: (pixels, p, t) => {
      const rand = mulberry32(p.seed)
      const cx = 8 + p.ox
      const cy = 8 + p.oy
      pixels.fill(p.night)
      stars(pixels, rand, p.night, 4)

      const craters = Array.from({ length: 4 }, () => ({
        x: cx + (rand() * 2 - 1) * p.radius * 0.6,
        y: cy + (rand() * 2 - 1) * p.radius * 0.6,
        r: 0.8 + rand() * 1.2,
      }))

      const offset = (p.phase + Math.sin(t * 0.9) * 0.45) * p.radius * p.side

      pixels.each((x, y) => {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)

        if (d > p.radius) return d < p.radius + 1 ? mix(p.night, p.moon, 0.12) : undefined

        const surface = craters.some((crater) => Math.hypot(x + 0.5 - crater.x, y + 0.5 - crater.y) < crater.r)
          ? shade(p.moon, 0.8)
          : p.moon

        return Math.hypot(x + 0.5 - cx - offset, y + 0.5 - cy) < p.radius ? mix(p.night, surface, 0.16) : surface
      })
    },
  },
  {
    id: "starfield",
    name: "Starfield",
    family: "Scenes",
    label: "Stars, two with cross glints, over a dithered nebula; they twinkle on hover",
    animated: true,
    resolve: (random) => {
      const r = random("stars")

      return {
        grid: 16,
        seed: seed(r),
        space: pick(r, SPACE),
        nebula: pick(r, colors(palette(random("palette"))).slice(1)),
        seedX: r() * 40,
        seedY: r() * 40,
      }
    },
    paint: (pixels, p, t) => {
      const bottom = mix(p.space, p.nebula, 0.12)

      pixels.each((x, y) => {
        const base = dither(y / 15, 2, x, y) ? bottom : p.space

        const cloud =
          0.7 * valueNoise(x * 0.22 + p.seedX, y * 0.22 + p.seedY) +
          0.3 * valueNoise(x * 0.5 + p.seedY, y * 0.5 + p.seedX)

        const level = dither((cloud - 0.4) / 0.3, 3, x, y)

        return level ? mix(base, p.nebula, level * 0.18) : base
      })
      const rand = mulberry32(p.seed)
      Array.from({ length: 10 }, (_, i) => {
        const x = i < 2 ? 2 + Math.floor(rand() * 12) : Math.floor(rand() * 16)
        const y = i < 2 ? 2 + Math.floor(rand() * 12) : Math.floor(rand() * 16)
        const level = [0.55, 0.8, 1][Math.floor(rand() * 3)]
        const twinkle = 1 - 0.45 * (1 - Math.cos(t * (2 + rand() * 4)))
        pixels.set(x, y, mix(p.space, i % 3 ? 0xfff6e0 : 0xdfe9ff, (i < 2 ? 1 : level) * twinkle))

        if (i >= 2) return
        const glint = mix(p.space, 0xfff6e0, 0.7 * twinkle)
        pixels.set(x - 1, y, glint)
        pixels.set(x + 1, y, glint)
        pixels.set(x, y - 1, glint)
        pixels.set(x, y + 1, glint)
      })
    },
  },
  {
    id: "horizon",
    name: "Horizon",
    family: "Scenes",
    label: "A dithered sky, a sun and two ridgelines; they drift on hover",
    animated: true,
    resolve: (random) => {
      const r = random("horizon")

      return {
        grid: 16,
        ...prefixed("s", pick(r, SCENES)),
        sunX: 4 + r() * 8,
        sunY: 4.5 + r() * 3.5,
        back: 6 + r() * 2,
        front: 3 + r() * 1.5,
        p1: r() * 6.28,
        p2: r() * 6.28,
        p3: r() * 6.28,
        p4: r() * 6.28,
      }
    },
    paint: (pixels, p, t) => {
      const [top, bottom, sun, far, near] = colors(p, "s", 5)
      const sky = [top, mix(top, bottom, 0.5), bottom]

      pixels.each((x, y) => {
        const front = p.front + 1.3 * (Math.sin(x * 0.7 + p.p3 + t * 1.4) + 0.5 * Math.sin(x * 1.6 + p.p4 + t * 1.4))

        if (y >= 16 - front) return near
        const back = p.back + 1.6 * (Math.sin(x * 0.5 + p.p1 + t * 0.6) + 0.5 * Math.sin(x * 1.1 + p.p2 + t * 0.6))

        if (y >= 16 - back) return far

        if (Math.hypot(x + 0.5 - p.sunX, y + 0.5 - p.sunY) < 2.6) return sun

        return sky[dither(y / 12, 3, x, y)]
      })
    },
  },
  {
    id: "sundown",
    name: "Sundown",
    family: "Scenes",
    label: "A slatted retro sun over a perspective grid; the slats rise on hover",
    animated: true,
    resolve: (random) => {
      const r = random("sundown")

      return { grid: 16, radius: 4.6 + r(), ...prefixed("s", pick(r, SYNTH)) }
    },
    paint: (pixels, p, t) => {
      const [top, bottom, sunTop, sunBottom, ground, line] = colors(p, "s", 6)
      const sky = [top, mix(top, bottom, 0.5), bottom]
      const shift = Math.floor(t * 4)

      pixels.each((x, y) => {
        if (y === 11) return line

        if (y > 11) {
          const depth = (y + 0.5 - 11) / 4.5
          const lane = (x + 0.5 - 8) / depth / 5
          const horizontal = y === 13 || y === 15

          return horizontal || Math.abs(lane - Math.round(lane)) < 0.5 / (5 * depth) ? mix(ground, line, 0.75) : ground
        }

        if (Math.hypot(x + 0.5 - 8, y + 0.5 - 11) < p.radius && !(y >= 7 && (y + shift) % 3 === 0))
          return dither((y - (11 - p.radius)) / p.radius, 2, x, y) ? sunBottom : sunTop

        return sky[dither(y / 11, 3, x, y)]
      })
    },
  },
  {
    id: "sprout",
    name: "Sprout",
    family: "Scenes",
    label: "A plant with leaves and a bloom on a strip of soil; it sways on hover",
    animated: true,
    resolve: (random) => {
      const r = random("sprout")
      const all = colors(palette(random("palette")))
      const bloom = legible(r, all.slice(1), all[0])

      return {
        grid: 16,
        seed: seed(r),
        paper: all[0],
        leaf: pick(r, LEAVES),
        soil: pick(r, SOILS),
        bloom,
        center: luma(bloom) > 0.6 ? shade(bloom, 0.55) : 0xf6c344,
        height: 6 + Math.floor(r() * 3),
        x: 7 + Math.floor(r() * 2),
        flower: Math.floor(r() * 3),
        leafA: 2 + Math.floor(r() * 2),
        leafB: 4 + Math.floor(r() * 2),
        side: r() < 0.5 ? -1 : 1,
      }
    },
    paint: (pixels, p, t) => {
      const top = 12 - p.height
      const sway = (y: number) => Math.round(Math.sin(t * 2.2) * ((12 - y) / p.height) * 1.4 * Math.min(1, t * 2))
      const rand = mulberry32(p.seed)
      pixels.fill(p.paper)
      pixels.rect(0, 13, 16, 3, p.soil)
      pixels.rect(0, 13, 16, 1, tint(p.soil, 0.18))
      Array.from({ length: 3 }, () => pixels.set(Math.floor(rand() * 16), 12, p.leaf))

      for (let y = 12; y > top; y--) pixels.set(p.x + sway(y), y, p.leaf)
      ;[
        [p.leafA, p.side],
        [p.leafB, -p.side],
      ].forEach(([height, side]) => {
        const y = 12 - height
        const x = p.x + sway(y)
        pixels.set(x + side, y, p.leaf)
        pixels.set(x + side * 2, y - 1, p.leaf)
        pixels.set(x + side, y - 1, tint(p.leaf, 0.2))
      })
      const x = p.x + sway(top)

      const flowers = [
        () => {
          ;[
            [0, -1],
            [-1, 0],
            [1, 0],
            [0, 1],
          ].forEach(([dx, dy]) => pixels.set(x + dx, top + dy, p.bloom))
          pixels.set(x, top, p.center)
        },
        () => {
          pixels.rect(x - 1, top - 1, 3, 2, p.bloom)
          pixels.set(x - 1, top - 2, p.bloom)
          pixels.set(x + 1, top - 2, p.bloom)
          pixels.set(x, top - 1, shade(p.bloom, 0.75))
        },
        () => {
          ;[
            [-2, 0],
            [2, 0],
            [0, -2],
            [0, 2],
            [-1, -1],
            [1, -1],
            [-1, 1],
            [1, 1],
          ].forEach(([dx, dy]) => pixels.set(x + dx, top + dy, p.bloom))
          ;[
            [0, 0],
            [-1, 0],
            [1, 0],
            [0, -1],
            [0, 1],
          ].forEach(([dx, dy]) => pixels.set(x + dx, top + dy, p.center))
        },
      ]

      flowers[p.flower]()
    },
  },
  {
    id: "iso",
    name: "Iso blocks",
    family: "Scenes",
    label: "Isometric cubes stacked on a 2×2 footprint, lit from the top left",
    resolve: (random) => {
      const r = random("iso")

      const heights = retry(
        () => Array.from({ length: 4 }, () => Math.floor(r() * 3)),
        (list) => list.reduce((sum, h) => sum + h, 0) >= 3,
      )

      return {
        grid: 16,
        ...prefixed("h", heights),
        ...prefixed(
          "k",
          heights.map(() => Math.floor(r() * 4)),
        ),
        ...palette(random("palette")),
      }
    },
    paint: (pixels, p) => {
      const inks = colors(p).slice(1)

      const cubes = [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ]
        .flatMap(([i, j], index) =>
          Array.from({ length: p[`h${index}`] }, (_, k) => ({ i, j, k, ink: inks[p[`k${index}`]] })),
        )
        .toSorted((a, b) => a.i + a.j - (b.i + b.j) || a.k - b.k)

      const tops = cubes.map((cube) => (cube.i + cube.j) * 2 - cube.k * 4)
      const extent = Math.max(...tops) + 8 - Math.min(...tops)
      const oy = Math.round((16 - extent) / 2) - Math.min(...tops)

      pixels.fill(p.c0)
      cubes.forEach((cube) => {
        const faces = { T: tint(cube.ink, 0.3), L: cube.ink, R: shade(cube.ink, 0.72) }
        const x0 = 4 + (cube.i - cube.j) * 4
        const y0 = oy + (cube.i + cube.j) * 2 - cube.k * 4
        CUBE.forEach((row, dy) =>
          [...row].forEach((face, dx) => {
            if (face === "T" || face === "L" || face === "R") pixels.set(x0 + dx, y0 + dy, faces[face])
          }),
        )
      })
    },
  },
  {
    id: "stack",
    name: "Stack",
    family: "Geometry",
    label: "Tetrominoes dropped into an eight-wide well, with the next piece falling; it lands on hover",
    animated: true,
    resolve: (random) => {
      const r = random("stack")

      return {
        grid: 16,
        seed: seed(r),
        pieces: int(r, 12, 18),
        ...prefixed("t", pick(r, TETROMINO_COLORS)),
        well: pick(r, [0x0b0d14, 0x101010, 0x14102a, 0x0a1a1f]),
      }
    },
    paint: (pixels, p, t) => {
      const tints = colors(p, "t", 7)
      const rand = mulberry32(p.seed)
      const board = Array.from({ length: 64 }, () => -1)
      const filled = (x: number, y: number) => x < 0 || x > 7 || y > 7 || (y >= 0 && board[y * 8 + x] >= 0)
      const fits = (cells: number[][], x: number, y: number) => cells.every(([cx, cy]) => !filled(x + cx, y + cy))

      // Drop each piece where it leaves the fewest holes of six random columns and turns, as a player would, keeping
      // the top three rows clear.
      Array.from({ length: p.pieces }, () => {
        const kind = Math.floor(rand() * 7)

        const [cells, x, y] = Array.from({ length: 6 }, () => {
          const cells = turned(TETROMINOES[kind], Math.floor(rand() * 4))
          const x = Math.floor(rand() * (9 - (Math.max(...cells.map(([cx]) => cx)) + 1)))
          let y = -2

          while (fits(cells, x, y + 1)) y++
          const own = (cx: number, cy: number) => cells.some(([ox, oy]) => ox === cx && oy === cy)
          const holes = cells.filter(([cx, cy]) => !own(cx, cy + 1) && !filled(x + cx, y + cy + 1)).length

          return [cells, x, y, y - holes * 3] as const
        }).toSorted((a, b) => b[3] - a[3])[0]

        if (cells.some(([, cy]) => y + cy < 3)) return
        cells.forEach(([cx, cy]) => (board[(y + cy) * 8 + x + cx] = kind))
      })

      const kind = Math.floor(rand() * 7)
      const falling = turned(TETROMINOES[kind], Math.floor(rand() * 4))
      const fx = Math.floor(rand() * (9 - (Math.max(...falling.map(([x]) => x)) + 1)))
      let landing = 0

      while (fits(falling, fx, landing + 1)) landing++
      const fy = Math.min(landing, Math.floor(t * 4))

      pixels.fill(p.well)

      const block = (bx: number, by: number, color: number) => {
        pixels.set(bx * 2, by * 2, tint(color, 0.45))
        pixels.set(bx * 2 + 1, by * 2, color)
        pixels.set(bx * 2, by * 2 + 1, color)
        pixels.set(bx * 2 + 1, by * 2 + 1, shade(color, 0.6))
      }

      board.forEach((piece, i) => piece >= 0 && block(i % 8, Math.floor(i / 8), tints[piece]))
      falling.forEach(([cx, cy]) => block(fx + cx, fy + cy, tints[kind]))
    },
  },
  {
    id: "maze",
    name: "Maze",
    family: "Geometry",
    label: "A 5×5 backtracker maze with its route marked; a runner walks it on hover",
    animated: true,
    resolve: (random) => {
      const r = random("maze")
      const all = colors(palette(random("palette")))
      const wall = ramped(all.slice(1))[0]

      return {
        grid: 16,
        seed: seed(r),
        wall,
        path: all[0],
        route: legible(
          r,
          all.slice(1).filter((color) => color !== wall),
          all[0],
        ),
      }
    },
    paint: (pixels, p, t) => {
      const rand = mulberry32(p.seed)
      const passages = new Set<string>()
      const visited = new Set([0])
      const stack = [0]
      const link = (a: number, b: number) => `${Math.min(a, b)}-${Math.max(a, b)}`

      const neighbours = (cell: number) =>
        [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].flatMap(([dx, dy]) => {
          const x = (cell % 5) + dx
          const y = Math.floor(cell / 5) + dy

          return x >= 0 && y >= 0 && x < 5 && y < 5 ? [y * 5 + x] : []
        })

      while (stack.length) {
        const cell = stack[stack.length - 1]
        const options = neighbours(cell).filter((next) => !visited.has(next))

        if (!options.length) {
          stack.pop()
          continue
        }

        const next = options[Math.floor(rand() * options.length)]
        visited.add(next)
        passages.add(link(cell, next))
        stack.push(next)
      }

      // The tree has one path between any two cells: walk back from the exit through each cell's parent.
      const parents = new Map([[0, -1]])
      const queue = [0]

      while (queue.length) {
        const cell = queue.shift()!
        neighbours(cell)
          .filter((next) => passages.has(link(cell, next)) && !parents.has(next))
          .forEach((next) => {
            parents.set(next, cell)
            queue.push(next)
          })
      }

      const route = [24]

      while (route[route.length - 1] !== 0) route.push(parents.get(route[route.length - 1])!)

      const open = (a: number, b: number, color: number) => {
        const ax = 1 + 3 * (a % 5)
        const ay = 1 + 3 * Math.floor(a / 5)
        pixels.rect(ax, ay, 2, 2, color)

        if (b < 0) return
        const bx = 1 + 3 * (b % 5)
        const by = 1 + 3 * Math.floor(b / 5)
        pixels.rect(Math.min(ax, bx), Math.min(ay, by), Math.abs(ax - bx) + 2, Math.abs(ay - by) + 2, color)
      }

      pixels.fill(p.wall)
      Array.from({ length: 25 }, (_, cell) => open(cell, -1, p.path))
      passages.forEach((key) => {
        const [a, b] = key.split("-").map(Number)
        open(a, b, p.path)
      })
      route.forEach((cell, i) => open(cell, route[i + 1] ?? -1, p.route))

      if (t <= 0) return
      const runner = route.toReversed()[Math.floor(t * 5) % route.length]
      open(runner, -1, tint(p.route, 0.65))
    },
  },
  {
    id: "rule",
    name: "Rule",
    family: "Geometry",
    label: "An elementary cellular automaton grown from a random first row; it scrolls on hover",
    animated: true,
    resolve: (random) => {
      const r = random("rule")
      const all = colors(palette(random("palette")))
      const a = legible(r, all.slice(1), all[0])

      return {
        grid: 16,
        rule: pick(r, RULES),
        first: Array.from({ length: 1 + Math.floor(r() * 3) }, () => 1 << Math.floor(r() * 16)).reduce(
          (bits, bit) => bits | bit,
          0,
        ),
        ground: all[0],
        a,
        b: legible(
          r,
          all.slice(1).filter((color) => color !== a),
          all[0],
        ),
      }
    },
    paint: (pixels, p, t) => {
      const next = (cells: number[]) =>
        cells.map((cell, i) => (p.rule >> ((cells[(i + 15) % 16] << 2) | (cell << 1) | cells[(i + 1) % 16])) & 1)

      const first = Array.from({ length: 16 }, (_, i) => (p.first >> i) & 1)

      const rows = Array.from({ length: 15 + Math.floor(t * 6) }).reduce<number[][]>(
        (history) => [...history, next(history[history.length - 1])],
        [first],
      )

      const visible = rows.slice(-16)

      pixels.each((x, y) => (visible[y][x] ? (dither(y / 15, 2, x, y) ? p.b : p.a) : p.ground))
    },
  },
  {
    id: "arcs",
    name: "Arcs",
    family: "Geometry",
    label: "Smooth Truchet quarter-circles; tiles turn on hover",
    animated: true,
    resolve: (random) => {
      const r = random("arcs")
      const all = colors(palette(random("palette")))
      const ground = pick(r, all.slice(1))

      return {
        seed: seed(r),
        tiles: r() < 0.5 ? 2 : 3,
        weight: 0.2 + r() * 0.08,
        ground,
        ink: legible(
          r,
          all.filter((color) => color !== ground),
          ground,
        ),
      }
    },
    vector: (ctx, px, p, t) => {
      const size = px / p.tiles
      const rand = mulberry32(p.seed)
      ctx.fillStyle = css(p.ground)
      ctx.fillRect(0, 0, px, px)
      ctx.strokeStyle = css(p.ink)
      ctx.lineWidth = size * p.weight

      for (let i = 0; i < p.tiles; i++)
        for (let j = 0; j < p.tiles; j++) {
          const turn = rand() < 0.5 ? Math.PI / 2 : 0
          const delay = rand()
          ctx.save()
          ctx.translate((i + 0.5) * size, (j + 0.5) * size)
          ctx.rotate(turn + ease(t * 1.2 - delay * 0.8) * (Math.PI / 2))
          ctx.beginPath()
          ctx.arc(-size / 2, -size / 2, size / 2, 0, Math.PI / 2)
          ctx.moveTo(0, size / 2)
          ctx.arc(size / 2, size / 2, size / 2, Math.PI, Math.PI * 1.5)
          ctx.stroke()
          ctx.restore()
        }
    },
  },
  {
    id: "bauhaus",
    name: "Bauhaus",
    family: "Geometry",
    label: "Circles, halves and quarters on a 2×2 grid; forms turn on hover",
    animated: true,
    resolve: (random) => ({ seed: seed(random("bauhaus")), ...palette(random("palette")) }),
    vector: (ctx, px, p, t) => {
      const all = colors(p)
      const rand = mulberry32(p.seed)
      const size = px / 2

      const grounds = retry(
        () => Array.from({ length: 4 }, () => Math.floor(rand() * 5)),
        (list) => list[0] !== list[1] && list[0] !== list[2] && list[3] !== list[1] && list[3] !== list[2],
      )

      grounds.forEach((ground, index) => {
        const inks = all.filter((_, i) => i !== ground)
        const ink = inks[Math.floor(rand() * inks.length)]
        const form = Math.floor(rand() * 4)
        const turn = Math.floor(rand() * 4)
        const delay = rand()
        ctx.save()
        ctx.translate(((index % 2) + 0.5) * size, (Math.floor(index / 2) + 0.5) * size)
        ctx.fillStyle = css(all[ground])
        ctx.fillRect(-size / 2 - 0.5, -size / 2 - 0.5, size + 1, size + 1)
        ctx.rotate((turn + ease(t * 1.1 - delay * 0.6)) * (Math.PI / 2))
        ctx.fillStyle = css(ink)
        ctx.beginPath()

        const forms = [
          () => ctx.arc(0, 0, size * 0.34, 0, Math.PI * 2),
          () => ctx.arc(0, size / 2, size / 2, Math.PI, Math.PI * 2),
          () => {
            ctx.moveTo(-size / 2, -size / 2)
            ctx.arc(-size / 2, -size / 2, size, 0, Math.PI / 2)
          },
          () => {
            ctx.moveTo(-size / 2, -size / 2)
            ctx.lineTo(size / 2, -size / 2)
            ctx.lineTo(-size / 2, size / 2)
          },
        ]

        forms[form]()
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      })
    },
  },
  {
    id: "sweep",
    name: "Sweep",
    family: "Gradients",
    label: "A conic sweep through three inks with a soft highlight; it turns on hover",
    animated: true,
    resolve: (random) => {
      const r = random("sweep")

      return {
        angle: r() * Math.PI * 2,
        cx: 0.25 + r() * 0.5,
        cy: 0.25 + r() * 0.5,
        ...prefixed("s", shuffle(r, colors(palette(random("palette"))).slice(1)).slice(0, 3)),
      }
    },
    vector: (ctx, px, p, t) => {
      const [a, b, c] = colors(p, "s", 3)
      const sweep = ctx.createConicGradient(p.angle + t * 0.8, p.cx * px, p.cy * px)
      sweep.addColorStop(0, css(a))
      sweep.addColorStop(1 / 3, css(b))
      sweep.addColorStop(2 / 3, css(c))
      sweep.addColorStop(1, css(a))
      ctx.fillStyle = sweep
      ctx.fillRect(0, 0, px, px)
      const light = ctx.createRadialGradient(px * 0.3, px * 0.2, 0, px * 0.3, px * 0.2, px * 0.8)
      light.addColorStop(0, "rgba(255, 255, 255, 0.28)")
      light.addColorStop(1, "rgba(255, 255, 255, 0)")
      ctx.fillStyle = light
      ctx.fillRect(0, 0, px, px)
    },
  },
]

const MESH: ProjectIconStyle = {
  id: "mesh",
  name: "Mesh",
  label: "The current default: James's mesh gradient with film grain",
  family: "Gradients",
  animated: true,
  generate: generateProjectIcon,
  draw: drawProjectIcon,
}

/** The gallery's groups, in order: the first set of styles, then the second set from the craft, world and machine files. */
export const PROJECT_ICON_FAMILIES = [
  "Gradients",
  "Pixel and dither",
  "Patterns",
  "Bits and symbols",
  "Characters",
  "Scenes",
  "Geometry",
  "Textiles",
  "Print",
  "Art movements",
  "Nature and materials",
  "Creatures",
  "Objects",
  "Emblems",
  "Retro tech",
  "Tiling and curves",
]

export const PROJECT_ICON_STYLES: readonly ProjectIconStyle[] = [
  MESH,
  ...[...DEFINITIONS, ...CRAFT, ...WORLD, ...MACHINE].map(define),
].toSorted((a, b) => PROJECT_ICON_FAMILIES.indexOf(a.family) - PROJECT_ICON_FAMILIES.indexOf(b.family))

export function projectIconStyle(id: string) {
  return PROJECT_ICON_STYLES.find((style) => style.id === id) ?? MESH
}

// A tetromino's cells after `turns` quarter turns, moved back to the origin.
function turned(cells: number[][], turns: number) {
  const rotated = Array.from({ length: turns }).reduce<number[][]>((list) => list.map(([x, y]) => [-y, x]), cells)

  const minX = Math.min(...rotated.map(([x]) => x))
  const minY = Math.min(...rotated.map(([, y]) => y))

  return rotated.map(([x, y]) => [x - minX, y - minY])
}

function define(definition: Definition): ProjectIconStyle {
  return {
    id: definition.id,
    name: definition.name,
    label: definition.label,
    family: definition.family,
    animated: definition.animated ?? false,
    generate: (key) => ({
      style: definition.id,
      version: 1,
      params: definition.resolve((tag) => mulberry32(cyrb53(`${key}|${definition.id}|${tag}`))),
    }),
    draw: (ctx, px, icon, seconds) => {
      if ("vector" in definition) {
        ctx.clearRect(0, 0, px, px)
        definition.vector(ctx, px, icon.params, seconds)
        clip(ctx, px)

        return
      }

      const pixels = new Pixels(icon.params.grid)
      definition.paint(pixels, icon.params, seconds)
      blit(ctx, px, pixels)
    },
  }
}

// Scales the grid up nearest-neighbour, so every cell stays a hard-edged block, and cuts the rounded tile.
function blit(ctx: CanvasRenderingContext2D, px: number, pixels: Pixels) {
  const image = ctx.createImageData(px, px)

  for (let row = 0; row < px; row++) {
    const y = Math.floor((row * pixels.n) / px)

    for (let column = 0; column < px; column++) {
      const mask = tileMask((column + 0.5) / px, (row + 0.5) / px, px)

      if (mask <= 0) continue
      const color = pixels.cells[y * pixels.n + Math.floor((column * pixels.n) / px)]
      const index = (row * px + column) * 4
      image.data[index] = (color >> 16) & 255
      image.data[index + 1] = (color >> 8) & 255
      image.data[index + 2] = color & 255
      image.data[index + 3] = mask * 255
    }
  }

  ctx.putImageData(image, 0, 0)
}

function clip(ctx: CanvasRenderingContext2D, px: number) {
  const image = ctx.getImageData(0, 0, px, px)

  for (let row = 0; row < px; row++)
    for (let column = 0; column < px; column++)
      image.data[(row * px + column) * 4 + 3] *= tileMask((column + 0.5) / px, (row + 0.5) / px, px)

  ctx.putImageData(image, 0, 0)
}
