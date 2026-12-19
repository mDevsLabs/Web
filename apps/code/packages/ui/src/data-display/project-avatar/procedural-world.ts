// Project icon styles of the world: landscapes and materials, creatures, small objects and emblems. See procedural.ts
// for the contract.

import { mulberry32 } from "./generated"
import {
  colors,
  css,
  dither,
  grain,
  int,
  luma,
  mix,
  palette,
  pick,
  Pixels,
  prefixed,
  range,
  retry,
  seed,
  shade,
  tint,
  type Definition,
} from "./procedural-kit"

import {
  SEAS,
  POTIONS,
  GEMS,
  VELVETS,
  DAYS,
  WALLS,
  ROOFS,
  PIPS,
  DICE,
  FELTS,
  METAL_TINCTURES,
  COLOUR_TINCTURES,
  CHARTS,
  ROSES,
  TABLETS,
  NATURE,
  CREATURES,
} from "./procedural-world-life"

const OBJECTS: Definition[] = [
  {
    id: "potion",
    name: "Potion",
    family: "Objects",
    label: "A round, conical, vial or square flask of glowing liquid with a cork; it bubbles on hover",
    animated: true,
    resolve: (random) => {
      const r = random("potion")
      const all = colors(palette(random("palette")))

      return {
        grid: 16,
        flask: int(r, 0, 3),
        liquid: pick(r, POTIONS),
        level: range(r, 0.35, 0.8),
        ground: r() < 0.6 ? pick(r, [0x1a1626, 0x14231f, 0x231a14, 0x161c2a]) : all[0],
        seed: seed(r),
      }
    },
    paint: (pixels, p, t) => {
      const flasks = [
        (x: number, y: number) => Math.hypot(x + 0.5 - 8, y + 0.5 - 10) < 4.6 || (y >= 2 && y <= 6 && x >= 7 && x <= 8),
        (x: number, y: number) =>
          (y >= 2 && y <= 6 && x >= 7 && x <= 8) || (y > 6 && y <= 13 && Math.abs(x + 0.5 - 8) < 1 + (y - 6) * 0.75),
        (x: number, y: number) => y >= 2 && y <= 13 && x >= 6 && x <= 9 && !(y === 13 && (x === 6 || x === 9)),
        (x: number, y: number) =>
          (y >= 2 && y <= 4 && x >= 7 && x <= 8) ||
          (y === 5 && x >= 5 && x <= 10) ||
          (y >= 6 && y <= 13 && x >= 4 && x <= 11),
      ]

      const inside = flasks[p.flask]
      const rows = Array.from({ length: 16 }, (_, y) => y).filter((y) =>
        Array.from({ length: 16 }, (_, x) => x).some((x) => inside(x, y)),
      )
      const top = rows[0]
      const bottom = rows[rows.length - 1]
      const surface = Math.round(bottom - (bottom - top - 2) * p.level)
      const dark = luma(p.ground) < 0.3
      const glass = dark ? mix(p.ground, 0xffffff, 0.16) : mix(p.ground, 0x6a7a8a, 0.18)
      const rim = dark ? mix(p.ground, 0xffffff, 0.5) : shade(p.ground, 0.45)

      pixels.each((x, y) => {
        if (inside(x, y)) {
          if (y <= top) return 0x9c6b3e

          if (y < surface) return x === 6 || x === 7 ? mix(glass, 0xffffff, 0.2) : glass

          return y === surface ? tint(p.liquid, 0.35) : x <= 6 && y === surface + 1 ? tint(p.liquid, 0.2) : p.liquid
        }

        const edge = inside(x - 1, y) || inside(x + 1, y) || inside(x, y + 1)

        if (edge) return rim

        const near = [-2, -1, 1, 2].some((d) => inside(x + d, y) || inside(x, y + d))

        return dark && near && dither(0.4, 2, x, y) ? mix(p.ground, p.liquid, 0.22) : p.ground
      })

      const rand = mulberry32(p.seed)
      Array.from({ length: 3 }, () => {
        const x = 6 + Math.floor(rand() * 4)
        const span = bottom - surface - 1
        const y = bottom - 1 - Math.floor((rand() * span + t * 6) % Math.max(1, span))

        if (inside(x, y) && y > surface) pixels.set(x, y, tint(p.liquid, 0.6))
      })
    },
  },
  {
    id: "gem",
    name: "Gem",
    family: "Objects",
    label: "A faceted brilliant, emerald, cushion, trillion or marquise cut, lit from the top left",
    animated: true,
    resolve: (random) => {
      const r = random("gem")

      return {
        grid: 16,
        cut: int(r, 0, 4),
        stone: pick(r, GEMS),
        ground: pick(r, VELVETS),
        facets: pick(r, [6, 8, 8, 10]),
        turn: r() * Math.PI,
      }
    },
    paint: (pixels, p, t) => {
      const cuts = [
        (dx: number, dy: number) => Math.max(Math.abs(dx), Math.abs(dy), (Math.abs(dx) + Math.abs(dy)) / 1.35) < 6,
        (dx: number, dy: number) => Math.abs(dx) < 6.2 && Math.abs(dy) < 4.6 && Math.abs(dx) + Math.abs(dy) < 9,
        (dx: number, dy: number) => (dx / 6) ** 4 + (dy / 6) ** 4 < 1,
        (dx: number, dy: number) => dy > -4.5 && dy < 6 - Math.abs(dx) * 1.7 - 0.5 && Math.abs(dx) < 6.5,
        (dx: number, dy: number) =>
          Math.hypot(dx - 4.5, dy) < 7.8 && Math.hypot(dx + 4.5, dy) < 7.8 && Math.abs(dy) < 6.4,
      ]

      const cut = cuts[p.cut]
      const flip = p.cut === 3 ? -1 : 1
      const [lx, ly] = [-0.6, -0.8]
      const dark = luma(p.ground) < 0.4

      pixels.each((x, y) => {
        const dx = x + 0.5 - 8
        const dy = (y + 0.5 - 8) * flip
        const rotated =
          p.cut === 4
            ? [
                dx * Math.cos(p.turn * 0.3) - dy * Math.sin(p.turn * 0.3),
                dx * Math.sin(p.turn * 0.3) + dy * Math.cos(p.turn * 0.3),
              ]
            : [dx, dy]

        if (!cut(rotated[0], rotated[1])) {
          const halo = dark && cut(rotated[0] * 0.8, rotated[1] * 0.8)

          return halo ? mix(p.ground, p.stone, 0.15) : p.ground
        }

        if (!cut(rotated[0] * 1.2, rotated[1] * 1.2)) return shade(p.stone, 0.45)

        if (cut(rotated[0] * 2.1, rotated[1] * 2.1)) return dx + dy < -1 ? tint(p.stone, 0.45) : tint(p.stone, 0.22)
        const sector = Math.floor(((Math.atan2(dy, dx) + Math.PI) / (Math.PI * 2)) * p.facets)
        const middle = ((sector + 0.5) / p.facets) * Math.PI * 2 - Math.PI
        const lit = Math.cos(middle) * lx + Math.sin(middle) * ly

        return lit > 0.35 ? tint(p.stone, 0.3) : lit > -0.3 ? p.stone : shade(p.stone, 0.68)
      })

      const glint = Math.floor(t * 2.5) % 3
      const spots = [
        [5, 5],
        [10, 6],
        [6, 10],
      ]
      const [sx, sy] = spots[t > 0 ? glint : 0]
      pixels.set(sx, sy, 0xffffff)
      pixels.set(sx - 1, sy, tint(p.stone, 0.7))
      pixels.set(sx + 1, sy, tint(p.stone, 0.7))
      pixels.set(sx, sy - 1, tint(p.stone, 0.7))
      pixels.set(sx, sy + 1, tint(p.stone, 0.7))
    },
  },
  {
    id: "house",
    name: "Tiny house",
    family: "Objects",
    label: "A little house with a gable, A-frame, flat, mansard or dome roof; its chimney smokes on hover",
    animated: true,
    resolve: (random) => {
      const r = random("house")
      const wall = pick(r, WALLS)

      return {
        grid: 16,
        ...prefixed("d", pick(r, DAYS)),
        wall,
        roofColor: pick(
          r,
          ROOFS.filter((roof) => Math.abs(luma(roof) - luma(wall)) > 0.15),
        ),
        width: pick(r, [8, 9, 10, 11]),
        height: int(r, 4, 5),
        x: int(r, 2, 4),
        roof: int(r, 0, 4),
        door: r(),
        chimney: r() < 0.6 ? 1 : 0,
        tree: r() < 0.5 ? 1 : 0,
        moonX: int(r, 2, 13),
      }
    },
    paint: (pixels, p, t) => {
      const [top, bottom, ground, light] = colors(p, "d", 4)
      const night = luma(top) < 0.2
      const sky = [top, mix(top, bottom, 0.5), bottom]
      const base = 13
      const x0 = Math.min(p.x, 15 - p.width)
      const x1 = x0 + p.width - 1
      const y0 = base - p.height
      const center = (x0 + x1) / 2
      const roofShade = shade(p.roofColor, 0.75)

      pixels.each((x, y) => (y >= base ? (y === base ? tint(ground, 0.12) : ground) : sky[dither(y / 12, 3, x, y)]))
      pixels.disc(p.moonX + 0.5, 2.5, 1.5, light)

      if (p.tree) {
        const tx = x1 + 2 < 15 ? x1 + 2 : x0 - 2
        pixels.rect(tx, base - 2, 1, 2, 0x6b4423)
        pixels.disc(tx + 0.5, base - 3.5, 1.8, night ? 0x1f3b2c : 0x3f7d3a)
      }

      const roofs = [
        () => {
          const peak = Math.ceil(p.width / 2)
          Array.from({ length: peak }, (_, k) =>
            pixels.rect(x0 - 1 + k, y0 - 1 - k, p.width + 2 - k * 2, 1, k % 2 ? roofShade : p.roofColor),
          )

          return y0 - peak
        },
        () => {
          pixels.each((x, y) =>
            y < base &&
            y >= base - p.height - 5 &&
            Math.abs(x + 0.5 - (center + 0.5)) < (y - (base - p.height - 6)) * 0.62
              ? p.roofColor
              : undefined,
          )

          return base - p.height - 5
        },
        () => {
          pixels.rect(x0 - 1, y0 - 1, p.width + 2, 1, p.roofColor)
          pixels.rect(x0, y0 - 2, 1, 1, p.roofColor)
          pixels.rect(x1, y0 - 2, 1, 1, p.roofColor)

          return y0 - 2
        },
        () => {
          pixels.rect(x0 - 1, y0 - 1, p.width + 2, 1, roofShade)
          pixels.rect(x0, y0 - 2, p.width, 1, p.roofColor)
          pixels.rect(x0 + 1, y0 - 3, p.width - 2, 1, p.roofColor)

          return y0 - 3
        },
        () => {
          pixels.disc(center + 0.5, y0, p.width / 2, p.roofColor)

          return y0 - Math.floor(p.width / 2)
        },
      ]

      if (p.roof !== 1) pixels.rect(x0, y0, p.width, p.height, p.wall)
      const roofTop = roofs[p.roof]()

      if (p.roof === 1) pixels.rect(Math.round(center) - 1, base - 3, 3, 3, p.wall)

      const window = night ? light : mix(top, 0xffffff, 0.5)
      const doorX = p.roof === 1 ? Math.round(center) : x0 + 1 + Math.floor(p.door * (p.width - 3))
      pixels.rect(doorX, base - 3, p.roof === 1 ? 1 : 2, 3, shade(p.roofColor, 0.6))

      if (p.roof !== 1) {
        ;[x0 + 1, x1 - 2].forEach((wx) => {
          if (Math.abs(wx - doorX) < 3) return
          pixels.rect(wx, y0 + 1, 2, 2, window)
        })
      }

      if (!p.chimney || p.roof === 1 || p.roof === 4) return
      const cx = x1 - 2
      pixels.rect(cx, roofTop, 1, Math.max(1, y0 - roofTop), shade(p.roofColor, 0.55))
      const puff = Math.floor(t * 3)
      ;[0, 1, 2].forEach((k) =>
        pixels.set(
          cx + ((k + puff) % 2),
          roofTop - 1 - k - (t > 0 ? puff % 2 : 0),
          mix(sky[0], 0xffffff, 0.6 - k * 0.15),
        ),
      )
    },
  },
  {
    id: "lighthouse",
    name: "Lighthouse",
    family: "Objects",
    label: "A banded or spiral tower on a rock in the sea, by day or with a beam at night; the beam turns on hover",
    animated: true,
    resolve: (random) => {
      const r = random("lighthouse")

      return {
        grid: 16,
        ...prefixed("s", pick(r, SEAS)),
        x: int(r, 5, 10),
        bands: int(r, 0, 3),
        tower: pick(r, [0xc8102e, 0x1a1a1a, 0x1f4fa0, 0x2a9d8f]),
        beam: r() < 0.5 ? 1 : -1,
        rock: pick(r, [0x5c5c66, 0x6b4a32, 0x3d3d48]),
        birds: r() < 0.4 ? 1 : 0,
      }
    },
    paint: (pixels, p, t) => {
      const [sky, deep, middle, light, foam, sun] = colors(p, "s", 6)
      const night = luma(sky) < 0.25
      const white = 0xf4f1ea
      const lamp = 3

      pixels.each((x, y) => {
        if (y >= 12) return (x + y * 3) % 7 === 0 ? foam : y === 12 ? light : y > 13 ? deep : middle

        return sky
      })

      const sweep = Math.sin(t * 1.6) * 0.5
      const reach = p.beam + (t > 0 ? sweep : 0)

      if (night || t > 0) {
        pixels.each((x, y) => {
          const dx = (x + 0.5 - (p.x + 0.5)) * Math.sign(reach)

          if (dx < 1 || y >= 12) return undefined
          const spread = Math.abs(y + 0.5 - (lamp + 0.5)) / dx

          return spread < 0.28
            ? mix(pixels.get(x, y), sun, 0.55 * (1 - dx / 16) * Math.min(1, Math.abs(reach)))
            : undefined
        })
      }

      pixels.each((x, y) =>
        y >= 11 && y <= 13 && Math.abs(x + 0.5 - (p.x + 0.5)) < 4 - (y - 11) * -0.6 - (y === 11 ? 1.4 : 0)
          ? p.rock
          : undefined,
      )

      for (let y = 4; y <= 10; y++) {
        const half = 1 + (y >= 8 ? 1 : 0)

        for (let x = p.x - half + 1; x <= p.x + half; x++) {
          const stripes = [y % 4 < 2, (x + y) % 4 < 2, y >= 8 || y === 4, Math.floor((y - 4) / 3) % 2 === 0]
          pixels.set(x, y, stripes[p.bands] ? p.tower : white)
        }
      }

      pixels.rect(p.x - 1, 3, 3, 1, 0x2b2b2b)
      pixels.rect(p.x, 2, 2, 2, sun)
      pixels.rect(p.x, lamp, 1, 1, tint(sun, 0.5))
      pixels.rect(p.x - 1, 1, 4, 1, shade(p.tower, 0.7))

      if (p.birds && !night) {
        ;[
          [3, 3],
          [12, 2],
        ].forEach(([bx, by]) => {
          pixels.set(bx, by, shade(sky, 0.4))
          pixels.set(bx + 2, by, shade(sky, 0.4))
          pixels.set(bx + 1, by + 1, shade(sky, 0.4))
        })
      }
    },
  },
  {
    id: "dice",
    name: "Dice",
    family: "Objects",
    label: "One big die or an overlapping pair in six finishes on felt, wood or leather; they roll on hover",
    animated: true,
    resolve: (random) => {
      const r = random("dice")
      const [body, pip] = pick(r, DICE)

      return {
        grid: 16,
        layout: int(r, 0, 1),
        body,
        pip,
        felt: pick(r, FELTS),
        a: int(r, 1, 6),
        b: int(r, 1, 6),
      }
    },
    paint: (pixels, p, t) => {
      const roll = Math.floor(t * 6)
      const face = (n: number) => ((n - 1 + roll) % 6) + 1
      pixels.fill(p.felt)
      pixels.each((x, y) => (grain(x, y, 2) < 0.12 ? shade(p.felt, 0.88) : undefined))

      const die = (x0: number, y0: number, size: number, value: number, pipSize: number) => {
        pixels.rect(x0 + 1, y0 + size, size, 1, shade(p.felt, 0.6))
        pixels.rect(x0 + size, y0 + 1, 1, size, shade(p.felt, 0.6))
        pixels.rect(x0, y0, size, size, p.body)
        pixels.rect(x0, y0 + size - 1, size, 1, shade(p.body, 0.8))
        pixels.rect(x0 + size - 1, y0, 1, size, shade(p.body, 0.8))
        pixels.set(x0, y0, p.felt)
        pixels.set(x0 + size - 1, y0, p.felt)
        pixels.set(x0, y0 + size - 1, p.felt)
        pixels.set(x0 + size - 1, y0 + size - 1, p.felt)
        const step = (size - pipSize) / 2
        PIPS[value - 1].forEach((spot) => {
          const color = value === 1 && p.pip === 0x1a1a1a ? 0xc8102e : p.pip
          pixels.rect(
            Math.round(x0 + (spot % 3) * step * 0.78 + step * 0.22),
            Math.round(y0 + Math.floor(spot / 3) * step * 0.78 + step * 0.22),
            pipSize,
            pipSize,
            color,
          )
        })
      }

      const layouts = [
        () => die(2, 2, 12, face(p.a), 2),
        () => {
          die(1, 2, 8, face(p.a), 1)
          die(7, 6, 8, face(p.b), 1)
        },
      ]

      layouts[p.layout]()
    },
  },
]

const EMBLEMS: Definition[] = [
  {
    id: "shield",
    name: "Shield",
    family: "Emblems",
    label: "A heater shield with one of thirteen heraldic divisions and ordinaries, by the rule of tincture",
    resolve: (random) => {
      const r = random("shield")
      const metal = pick(r, METAL_TINCTURES)
      const colour = pick(r, COLOUR_TINCTURES)
      const metalFirst = r() < 0.5
      const all = colors(palette(random("palette")))

      return {
        grid: 16,
        field: metalFirst ? metal : colour,
        charge: metalFirst ? colour : metal,
        third: pick(
          r,
          [...METAL_TINCTURES, ...COLOUR_TINCTURES].filter((c) => c !== metal && c !== colour),
        ),
        ordinary: int(r, 0, 12),
        roundel: r() < 0.4 ? 1 : 0,
        ground: r() < 0.5 ? all[0] : 0x1f2228,
      }
    },
    paint: (pixels, p) => {
      const inside = (x: number, y: number) => {
        if (y < 1 || y > 14 || x < 2 || x > 13) return false

        if (y <= 7) return true

        return Math.abs(x + 0.5 - 8) < 6 * Math.sqrt(Math.max(0, 1 - ((y + 0.5 - 7.5) / 7.2) ** 2))
      }

      const ordinaries = [
        (x: number) => x >= 6 && x <= 9,
        (_: number, y: number) => y >= 6 && y <= 9,
        (x: number, y: number) => Math.abs(x - y) <= 1.5,
        (x: number, y: number) => Math.abs(y - (12 - Math.abs(x + 0.5 - 8) * 1)) <= 1.2,
        (x: number, y: number) => (x >= 7 && x <= 8) || (y >= 6 && y <= 7),
        (x: number, y: number) => Math.abs(x - y) <= 0.8 || Math.abs(x + y - 15) <= 0.8,
        (_: number, y: number) => y <= 4,
        (x: number) => x >= 8,
        (x: number, y: number) => x >= 8 !== y >= 8,
        (x: number, y: number) => x < y,
        (x: number, y: number) => !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y + 1) || y <= 2,
        (x: number) => Math.floor((x - 2) / 2) % 2 === 1,
        (x: number, y: number) => (Math.floor((x - 2) / 3) + Math.floor((y - 1) / 3)) % 2 === 1,
      ]

      pixels.fill(p.ground)
      pixels.each((x, y) => {
        if (!inside(x, y)) return inside(x - 1, y) || inside(x + 1, y) || inside(x, y - 1) ? 0x2a2a2a : undefined

        return ordinaries[p.ordinary](x, y) ? p.charge : p.field
      })

      if (!p.roundel) return
      const spot = p.ordinary === 6 ? [8, 2.6] : [8, 10]
      pixels.disc(spot[0], spot[1], 1.6, p.third)
    },
  },
  {
    id: "constellation",
    name: "Constellation",
    family: "Emblems",
    label:
      "Four to seven stars joined by their shortest links, on a night sky or a parchment chart; they twinkle on hover",
    animated: true,
    resolve: (random) => {
      const r = random("constellation")
      const count = int(r, 4, 7)

      const points = retry(
        () => Array.from({ length: count }, () => [range(r, 0.14, 0.86), range(r, 0.14, 0.86)]),
        (list) => list.every(([x, y], i) => list.every(([u, v], j) => i === j || Math.hypot(x - u, y - v) > 0.2)),
      )

      return {
        count,
        seed: seed(r),
        ...prefixed("k", pick(r, CHARTS)),
        ...prefixed(
          "x",
          points.map(([x]) => x),
        ),
        ...prefixed(
          "y",
          points.map(([, y]) => y),
        ),
        ...prefixed(
          "m",
          points.map(() => r()),
        ),
      }
    },
    vector: (ctx, px, p, t) => {
      const [top, bottom, line, star] = colors(p, "k", 4)
      const xs = colors(p, "x", p.count)
      const ys = colors(p, "y", p.count)
      const sizes = colors(p, "m", p.count)
      const gradient = ctx.createLinearGradient(0, 0, 0, px)
      gradient.addColorStop(0, css(top))
      gradient.addColorStop(1, css(bottom))
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, px, px)
      const rand = mulberry32(p.seed)
      ctx.fillStyle = css(star, 0.35)
      Array.from({ length: 18 }, () => ctx.fillRect(rand() * px, rand() * px, px / 64 + 0.5, px / 64 + 0.5))

      const linked = [0]
      ctx.strokeStyle = css(line, 0.75)
      ctx.lineWidth = Math.max(1, px * 0.025)

      while (linked.length < p.count) {
        const [a, b] = linked
          .flatMap((i) => xs.map((_, j) => [i, j]))
          .filter(([, j]) => !linked.includes(j))
          .toSorted(
            ([i, j], [k, l]) => Math.hypot(xs[i] - xs[j], ys[i] - ys[j]) - Math.hypot(xs[k] - xs[l], ys[k] - ys[l]),
          )[0]
        ctx.beginPath()
        ctx.moveTo(xs[a] * px, ys[a] * px)
        ctx.lineTo(xs[b] * px, ys[b] * px)
        ctx.stroke()
        linked.push(b)
      }

      xs.forEach((x, i) => {
        const twinkle = 1 - 0.35 * (1 - Math.cos(t * (3 + sizes[i] * 4)))
        const radius = px * (0.03 + sizes[i] * 0.035) * twinkle
        ctx.fillStyle = css(star, 0.25)
        ctx.beginPath()
        ctx.arc(x * px, ys[i] * px, radius * 2.2, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = css(star)
        ctx.beginPath()
        ctx.arc(x * px, ys[i] * px, radius, 0, Math.PI * 2)
        ctx.fill()
      })
    },
  },
  {
    id: "compass",
    name: "Compass rose",
    family: "Emblems",
    label: "A four-, eight- or sixteen-point rose with split points, a ring and ticks; the needle swings on hover",
    animated: true,
    resolve: (random) => {
      const r = random("compass")

      return {
        ...prefixed("k", pick(r, ROSES)),
        points: pick(r, [4, 8, 8, 16]),
        ring: r() < 0.7 ? 1 : 0,
        ticks: pick(r, [0, 16, 32]),
        turn: pick(r, [0, 0, 0, Math.PI / 8, Math.PI / 4]),
        north: r() < 0.6 ? 1 : 0,
      }
    },
    vector: (ctx, px, p, t) => {
      const [ground, dark, light, accent] = colors(p, "k", 4)
      const c = px / 2
      ctx.fillStyle = css(ground)
      ctx.fillRect(0, 0, px, px)
      ctx.save()
      ctx.translate(c, c)
      ctx.rotate(p.turn + Math.sin(t * 3) * 0.25 * Math.exp(-t * 0.4))

      if (p.ring) {
        ctx.strokeStyle = css(dark)
        ctx.lineWidth = px * 0.03
        ctx.beginPath()
        ctx.arc(0, 0, px * 0.36, 0, Math.PI * 2)
        ctx.stroke()
      }

      Array.from({ length: p.ticks }, (_, k) => {
        const angle = (k / p.ticks) * Math.PI * 2
        ctx.beginPath()
        ctx.moveTo(Math.cos(angle) * px * 0.4, Math.sin(angle) * px * 0.4)
        ctx.lineTo(Math.cos(angle) * px * 0.45, Math.sin(angle) * px * 0.45)
        ctx.strokeStyle = css(dark)
        ctx.lineWidth = px * 0.02
        ctx.stroke()
      })

      const order = Array.from({ length: p.points }, (_, k) => k).toSorted(
        (a, b) => (b % 2) - (a % 2) || (b % 4) - (a % 4),
      )
      order.forEach((k) => {
        const angle = (k / p.points) * Math.PI * 2 - Math.PI / 2
        const level = k % 4 === 0 ? 1 : k % 2 === 0 ? 0.68 : 0.46
        const length = px * 0.46 * (p.points === 4 ? 1 : level)
        const width = px * (p.points === 4 ? 0.14 : 0.1) * (level < 1 ? 0.8 : 1)
        const tip = [Math.cos(angle) * length, Math.sin(angle) * length]
        const side = [Math.cos(angle + Math.PI / 2) * width, Math.sin(angle + Math.PI / 2) * width]
        ;[1, -1].forEach((s) => {
          ctx.beginPath()
          ctx.moveTo(0, 0)
          ctx.lineTo(tip[0], tip[1])
          ctx.lineTo(side[0] * s, side[1] * s)
          ctx.closePath()
          ctx.fillStyle = css(k === 0 && p.north ? (s > 0 ? accent : shade(accent, 0.7)) : s > 0 ? dark : light)
          ctx.fill()
          ctx.strokeStyle = css(dark)
          ctx.lineWidth = px * 0.012
          ctx.stroke()
        })
      })
      ctx.fillStyle = css(light)
      ctx.beginPath()
      ctx.arc(0, 0, px * 0.035, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    },
  },
  {
    id: "sigil",
    name: "Sigil",
    family: "Emblems",
    label:
      "A bind-rune of staves and branches cut into slate, sandstone, wood or vellum, or glowing; the glow pulses on hover",
    animated: true,
    resolve: (random) => {
      const r = random("sigil")
      const [stone, mark, glows] = pick(r, TABLETS)
      const lattice = Array.from({ length: 15 }, (_, i) => i)
      const branches = int(r, 2, 4)

      const segments = Array.from({ length: branches }, () => {
        const a = pick(r, lattice)
        const options = lattice.filter((b) => {
          const dx = Math.abs((b % 3) - (a % 3))
          const dy = Math.abs(Math.floor(b / 3) - Math.floor(a / 3))

          return b !== a && dx <= 1 && dy <= 1
        })

        return [a, pick(r, options)]
      })

      return {
        grid: 16,
        stone,
        mark,
        glows,
        staves: r() < 0.7 ? 1 : 2,
        mirror: r() < 0.5 ? 1 : 0,
        branches,
        ...prefixed(
          "a",
          segments.map(([a]) => a),
        ),
        ...prefixed(
          "b",
          segments.map(([, b]) => b),
        ),
        salt: r() * 50,
      }
    },
    paint: (pixels, p, t) => {
      const point = (i: number) => [3 + (i % 3) * 4.5, 1.5 + Math.floor(i / 3) * 3.2].map(Math.round)
      const marks = new Pixels(16)
      marks.fill(-1)

      const stroke = (a: number, b: number) => {
        const [x0, y0] = point(a)
        const [x1, y1] = point(b)
        marks.line(x0, y0, x1, y1, 1)
        marks.line(x0 + 1, y0, x1 + 1, y1, 1)

        if (!p.mirror) return
        marks.line(15 - x0, y0, 15 - x1, y1, 1)
        marks.line(14 - x0, y0, 14 - x1, y1, 1)
      }

      if (p.staves === 1) stroke(1, 13)

      if (p.staves === 2) {
        stroke(0, 12)
        stroke(2, 14)
      }

      Array.from({ length: p.branches }, (_, i) => stroke(p[`a${i}`], p[`b${i}`]))
      const pulse = p.glows ? 0.5 + 0.5 * Math.sin(t * 4) * Math.min(1, t * 2) : 0

      pixels.each((x, y) => {
        const textured = shade(p.stone, 0.9 + grain(x, y, p.salt) * 0.2)

        if (marks.cells[y * 16 + x] === 1) return p.glows ? tint(p.mark, pulse * 0.4) : p.mark

        if (!p.glows) return marks.get(x - 1, y - 1) === 1 ? tint(p.stone, 0.2) : textured
        const near = [-1, 1].some((d) => marks.get(x + d, y) === 1 || marks.get(x, y + d) === 1)

        return near ? mix(textured, p.mark, 0.3 + pulse * 0.2) : textured
      })
    },
  },
]

export const WORLD: Definition[] = [...NATURE, ...CREATURES, ...OBJECTS, ...EMBLEMS]
