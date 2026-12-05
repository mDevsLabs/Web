/**
 * Mobilier et identité visuelle complémentaires de Blackowl, générés de façon
 * déterministe par chunk et rendus uniquement dans le LOD détail (`b0`, coupé par
 * `chunkTier` / `visual-lod.ts`) :
 *  - devantures : terrasses de café, vélos, poubelles de tri, bornes anti-stationnement ;
 *  - places & parcs : haies taillées, massifs de fleurs, kiosque ;
 *  - signature par quartier : congères (Givremur), braises (Braise), filets & caisses
 *    (Port-Aigue), échafaudages (Apex), potagers (Sylva).
 * Le placement vit dans `flavor-layout.ts`, qui fournit aussi les colliders exacts :
 * tout ce qui est dessiné ici est solide (sauf le tas de braises, au ras du sol).
 */

import * as T from 'three';
import { seeded } from '../math.ts';
import { type Batch, material } from '../render/primitives.ts';
import { applyFoliageWind } from '../render/vegetation.ts';
import type { ChunkContent } from './city-generator.ts';
import { type FlavorItem, planDistrictFlavor } from './flavor-layout.ts';

let emberMat: T.MeshStandardMaterial | null = null;
let bloomMats: T.MeshStandardMaterial[] | null = null;

function ember(): T.MeshStandardMaterial {
  emberMat ??= new T.MeshStandardMaterial({
    color: 0x5a1a08,
    emissive: new T.Color(0xff5a1a),
    emissiveIntensity: 1.6,
    roughness: 0.9,
  });
  return emberMat;
}

function blooms(): T.MeshStandardMaterial[] {
  bloomMats ??= [0xe8577a, 0xf2c94c, 0xf4f1ea, 0x8e6ccf, 0xff8a4c].map(
    (color) => new T.MeshStandardMaterial({ color, roughness: 0.7, emissive: new T.Color(color), emissiveIntensity: 0.06 })
  );
  return bloomMats;
}

/**
 * Libère les matériaux partagés du décor de quartier.
 *
 * Ils sont créés paresseusement au niveau du module et survivraient sinon au
 * démontage du renderer. Les références sont remises à `null` pour qu'un
 * remontage les recrée proprement.
 */
export function disposeDistrictFlavorMaterials(): void {
  emberMat?.dispose();
  emberMat = null;
  if (bloomMats) {
    for (const m of bloomMats) m.dispose();
    bloomMats = null;
  }
}

function terrace(b0: Batch, x: number, z: number, rand: () => number): void {
  const metal = material(0x2c3236, 0.5, 0.5);
  const top = material(0xd9d2c2, 0, 0.5);
  const china = material(0xf6f6f4, 0.15, 0.2);
  const mugDark = material(0x2a1b12, 0.2, 0.4);
  const carafe = material(0x6ecbe0, 0.1, 0.2);
  const parasol = material(rand() > 0.5 ? 0xb8433a : 0x2f6b5e, 0, 0.75);
  for (let i = 0; i < 2; i++) {
    const tx = x + (i - 0.5) * 1.5;
    b0.cylinder(0.24, 0.04, tx, 0.02, z, metal, 0, 0, 10);
    b0.cylinder(0.36, 0.045, tx, 0.74, z, top, 0, 0, 14);
    b0.cylinder(0.03, 0.72, tx, 0.37, z, metal, 0, 0, 6);
    // Vaisselle posée sur la table (assiette porcelaine, tasse espresso, carafe d'eau)
    b0.cylinder(0.11, 0.02, tx - 0.12, 0.77, z + 0.05, china, 0, 0, 10);
    b0.cylinder(0.035, 0.075, tx + 0.14, 0.79, z - 0.06, mugDark, 0, 0, 8);
    b0.cylinder(0.042, 0.18, tx + 0.04, 0.85, z + 0.1, carafe, 0, 0, 8);
    for (const s of [-1, 1]) {
      b0.box(0.36, 0.04, 0.36, tx + s * 0.48, 0.45, z, metal);
      b0.box(0.36, 0.42, 0.03, tx + s * 0.48, 0.66, z + s * 0.17, metal, 0, 0, false, s * 0.12);
    }
    b0.cylinder(0.025, 2.1, tx, 1.05, z, metal, 0, 0, 6);
    b0.cone(0.95, 0.42, tx, 2.25, z, parasol, 8);
  }
}

function bikeRack(b0: Batch, x: number, z: number, rand: () => number): void {
  const steel = material(0x8a9399, 0.5, 0.5);
  const tyre = material(0x161819, 0, 1);
  b0.box(1.9, 0.05, 0.05, x, 0.55, z, steel);
  const frames = [0x2f6fae, 0xc23b32, 0x3f8a52, 0xe0b23a];
  const count = 1 + Math.floor(rand() * 3);
  for (let i = 0; i < count; i++) {
    const bx = x - 0.6 + i * 0.6;
    const frame = material(frames[Math.floor(rand() * frames.length)], 0.5, 0.5);
    for (const dz of [-0.48, 0.48]) {
      const wheel = new T.TorusGeometry(0.32, 0.03, 6, 16);
      wheel.rotateY(Math.PI / 2);
      wheel.translate(bx, 0.34, z + dz);
      b0.add(wheel, tyre);
    }
    b0.box(0.04, 0.04, 0.9, bx, 0.62, z, frame, 0, 0, false, 0.1);
    b0.box(0.04, 0.5, 0.04, bx, 0.5, z - 0.12, frame, 0, 0, false, -0.25);
    b0.box(0.42, 0.04, 0.04, bx, 0.9, z + 0.42, steel);
  }
}

function sortingBins(b0: Batch, x: number, z: number): void {
  const colors = [0xf2c230, 0x2e7d4f, 0x3a6fb0, 0x7a7f84];
  for (let i = 0; i < colors.length; i++) {
    const bx = x + (i - 1.5) * 0.58;
    b0.box(0.5, 0.92, 0.5, bx, 0.46, z, material(colors[i], 0, 0.75));
    b0.box(0.54, 0.06, 0.54, bx, 0.95, z, material(0x2a2e30, 0, 0.75));
  }
}

function bollards(b0: Batch, x: number, z: number, n: number): void {
  const body = material(0x2b3236, 0.5, 0.5);
  const band = material(0xd8dde0, 0, 0.5);
  for (let i = 0; i < n; i++) {
    const bx = x + (i - (n - 1) / 2) * 1.3;
    b0.cylinder(0.09, 0.85, bx, 0.43, z, body, 0, 0, 8);
    b0.cylinder(0.095, 0.08, bx, 0.72, z, band, 0, 0, 8);
  }
}

let hedgeMats: T.MeshStandardMaterial[] | null = null;

/** Haie taillée réaliste : bordure pierre basse, cœur dense, couronne organique multi-strates. */
function hedge(b0: Batch, it: Extract<FlavorItem, { type: 'hedge' }>): void {
  hedgeMats ??= [0x2b5228, 0x386634, 0x45783c, 0x578742].map((c, i) =>
    i === 0 ? material(c, 0, 1) : applyFoliageWind(material(c, 0, 1).clone(), 0.045, 0.016, 0.55, 1.5)
  );
  const rand = seeded(it.seed);
  const alongX = it.w >= it.d;
  const len = alongX ? it.w : it.d;
  const depth = alongX ? it.d : it.w;
  const curbMat = material(0x7c817d, 0.04, 0.9);
  const mulchMat = material(0x3a2a1c, 0.02, 0.98);
  b0.box(it.w + 0.14, 0.12, it.d + 0.14, it.x, 0.06, it.z, curbMat);
  b0.box(it.w + 0.02, 0.14, it.d + 0.02, it.x, 0.08, it.z, mulchMat);
  b0.box(it.w - 0.1, it.h * 0.72, it.d - 0.1, it.x, it.h * 0.42, it.z, hedgeMats[0]);
  const steps = Math.max(3, Math.round(len / 0.36));
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps - 0.5;
    const r = depth * (0.46 + rand() * 0.16);
    const g = new T.IcosahedronGeometry(r, 1);
    g.scale(alongX ? 0.92 : 1.04, 0.56 + rand() * 0.2, alongX ? 1.04 : 0.92);
    const px = it.x + (alongX ? t * (len - depth * 0.55) : (rand() - 0.5) * 0.08);
    const pz = it.z + (alongX ? (rand() - 0.5) * 0.08 : t * (len - depth * 0.55));
    g.translate(px, it.h * (0.7 + rand() * 0.12), pz);
    b0.add(g, hedgeMats[1 + Math.floor(rand() * 3)]);
    if (i % 2 === 0) {
      const side = new T.IcosahedronGeometry(r * 0.72, 1);
      side.scale(0.95, 0.65, 0.95);
      const off = (rand() > 0.5 ? 1 : -1) * depth * 0.24;
      side.translate(px + (alongX ? 0 : off), it.h * 0.44, pz + (alongX ? off : 0));
      b0.add(side, hedgeMats[1 + ((i + 1) % 3)]);
    }
  }
}

/** Massif fleuri botanique réaliste : margelle pierre biseautée, terreau bombé, feuillage bas et bouquets fins. */
function flowerBed(b0: Batch, x: number, z: number, rand: () => number): void {
  const curb = material(0x949188, 0.04, 0.88);
  const curbCap = material(0xa8a49b, 0.04, 0.82);
  const soil = material(0x362519, 0.02, 0.98);
  const leafDark = material(0x325c2e, 0.02, 0.9);
  const leafFresh = material(0x4b7c3b, 0.02, 0.88);
  const pollen = material(0xf0c742, 0.05, 0.72);
  // Margelle pierre à deux niveaux + terreau légèrement bombé
  b0.cylinder(1.28, 0.28, x, 0.14, z, curb, 0, 0, 20);
  b0.cylinder(1.32, 0.06, x, 0.3, z, curbCap, 0, 0, 20);
  b0.cylinder(1.14, 0.09, x, 0.31, z, soil, 0, 0, 20);
  b0.dome(1.06, x, 0.29, z, soil, 12, 0.14);

  // Tapis végétal bas (touffes feuillues variées)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + rand() * 0.3;
    const rr = 0.28 + rand() * 0.58;
    b0.dome(0.24 + rand() * 0.12, x + Math.cos(a) * rr, 0.37, z + Math.sin(a) * rr, i % 2 === 0 ? leafDark : leafFresh, 7, 0.58);
  }

  // Fleurs réalistes : fines tiges inclinées, feuilles latérales, corolle multi-pétales & cœur doré
  const palette = blooms();
  for (let i = 0; i < 20; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 0.92;
    const fx = x + Math.cos(a) * r;
    const fz = z + Math.sin(a) * r;
    const stemH = 0.16 + rand() * 0.18;
    const tilt = (rand() - 0.5) * 0.24;
    const mat = palette[Math.floor(rand() * palette.length)];
    b0.cylinder(0.011, stemH, fx, 0.34 + stemH * 0.5, fz, leafFresh, tilt, a, 5);
    // Deux feuilles fines à mi-tige
    b0.box(0.09, 0.014, 0.04, fx + Math.cos(a) * 0.035, 0.36 + stemH * 0.45, fz + Math.sin(a) * 0.035, leafDark, a, 0.3);
    // Corolle composée de 3 petits pétales + cœur jaune
    const topY = 0.35 + stemH;
    for (let p = 0; p < 3; p++) {
      const pa = a + (p * Math.PI * 2) / 3;
      b0.dome(0.042, fx + Math.cos(pa) * 0.026, topY, fz + Math.sin(pa) * 0.026, mat, 6, 0.55);
    }
    b0.dome(0.024, fx, topY + 0.016, fz, pollen, 5, 0.7);
  }
}

function kiosk(b0: Batch, x: number, z: number): void {
  const post = material(0x2d3a35, 0.5, 0.5);
  const roof = material(0x3f6f62, 0.5, 0.5);
  const deck = material(0x8a7458, 0, 0.75);
  b0.cylinder(2.1, 0.22, x, 0.11, z, deck, 0, 0, 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b0.cylinder(0.06, 2.6, x + Math.cos(a) * 1.85, 1.4, z + Math.sin(a) * 1.85, post, 0, 0, 6);
  }
  b0.cone(2.5, 1.1, x, 3.25, z, roof, 8);
  b0.cylinder(0.04, 0.5, x, 4.0, z, post, 0, 0, 6);
}

function snowdrift(b0: Batch, x: number, z: number, s: number): void {
  const snow = material(0xeef4f8, 0, 0.75);
  const g = new T.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  g.scale(1.4 * s, 0.45 * s, 0.9 * s);
  g.translate(x, -0.02, z);
  b0.add(g, snow);
}

function emberPile(b0: Batch, x: number, z: number, rand: () => number): void {
  const char = material(0x1f1a18, 0, 1);
  for (let i = 0; i < 4; i++) {
    b0.box(0.9, 0.12, 0.14, x + (rand() - 0.5) * 0.6, 0.08 + i * 0.06, z + (rand() - 0.5) * 0.6, char, rand() * Math.PI);
  }
  const glow = new T.IcosahedronGeometry(0.32, 0);
  glow.scale(1.3, 0.45, 1.1);
  glow.translate(x, 0.12, z);
  b0.add(glow, ember());
}

function dockCrates(b0: Batch, x: number, z: number, rand: () => number): void {
  const wood = material(0x8a6a45, 0, 1);
  const net = material(0x2f4a3f, 0, 1);
  const buoy = material(0xd8542f, 0, 0.5);
  b0.box(1.1, 0.9, 1.1, x, 0.45, z, wood, rand() * 0.3);
  b0.box(0.9, 0.7, 0.9, x + 1.05, 0.35, z + 0.1, wood, rand() * 0.3);
  b0.box(0.8, 0.6, 0.8, x + 0.2, 1.2, z, wood, rand() * 0.5);
  b0.box(1.3, 0.04, 1.4, x + 0.1, 0.93, z, net, 0, 0.12);
  b0.box(0.05, 0.8, 1.3, x - 0.58, 0.5, z, net);
  b0.cylinder(0.16, 0.36, x + 1.05, 0.88, z + 0.1, buoy, 0, 0, 10);
}

function scaffolding(b0: Batch, it: Extract<FlavorItem, { type: 'scaffolding' }>): void {
  const tube = material(0xb0b5b8, 0.5, 0.5);
  const plank = material(0x9c7a4b, 0, 1);
  const net = material(0x2f7d6b, 0, 1);
  const { face, span, levels } = it;
  const b = { x: it.x };
  for (let i = 0; i <= 3; i++) {
    const px = b.x - span / 2 + (span / 3) * i;
    b0.cylinder(0.04, levels * 2.2, px, levels * 1.1, face, tube, 0, 0, 6);
    b0.cylinder(0.04, levels * 2.2, px, levels * 1.1, face + 0.9, tube, 0, 0, 6);
  }
  for (let l = 1; l <= levels; l++) {
    b0.box(span, 0.06, 0.9, b.x, l * 2.2, face + 0.45, plank);
    b0.box(span, 0.04, 0.04, b.x, l * 2.2 + 1, face + 0.9, tube);
  }
  b0.box(span, levels * 1.4, 0.02, b.x, levels * 1.4, face + 0.93, net);
}

function vegetablePlot(b0: Batch, x: number, z: number): void {
  const frame = material(0x7a5a3a, 0, 1);
  const soil = material(0x3a2818, 0, 1);
  const leaf = material(0x5d9a3e, 0, 1);
  const pumpkin = material(0xd9822b, 0, 0.75);
  b0.box(2.6, 0.3, 1.4, x, 0.15, z, frame);
  b0.box(2.45, 0.06, 1.25, x, 0.31, z, soil);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 6; c++) {
      const g = new T.IcosahedronGeometry(0.13, 0);
      g.translate(x - 1.05 + c * 0.42, 0.42, z - 0.4 + r * 0.4);
      b0.add(g, r === 2 && c % 3 === 0 ? pumpkin : leaf);
    }
  }
}

/** Construit tout le décor complémentaire d'un chunk dans le batch de détail. */
export function renderDistrictFlavor(content: ChunkContent, b0: Batch): void {
  for (const it of planDistrictFlavor(content)) {
    switch (it.type) {
      case 'hedge':
        hedge(b0, it);
        break;
      case 'flower_bed':
        flowerBed(b0, it.x, it.z, seeded(it.seed));
        break;
      case 'kiosk':
        kiosk(b0, it.x, it.z);
        break;
      case 'terrace':
        terrace(b0, it.x, it.z, seeded(it.seed));
        break;
      case 'bike_rack':
        bikeRack(b0, it.x, it.z, seeded(it.seed));
        break;
      case 'bins':
        sortingBins(b0, it.x, it.z);
        break;
      case 'bollards':
        bollards(b0, it.x, it.z, it.n);
        break;
      case 'snowdrift':
        snowdrift(b0, it.x, it.z, it.s);
        break;
      case 'ember_pile':
        emberPile(b0, it.x, it.z, seeded(it.seed));
        break;
      case 'dock_crates':
        dockCrates(b0, it.x, it.z, seeded(it.seed));
        break;
      case 'scaffolding':
        scaffolding(b0, it);
        break;
      case 'vegetable_plot':
        vegetablePlot(b0, it.x, it.z);
        break;
      case 'parking_meter': {
        const post = material(0x2d353a, 0.4, 0.6);
        const led = material(0x38d9a9, 0.2, 0.3);
        b0.cylinder(0.05, 0.95, it.x, 0.48, it.z, post, 0, 0, 8);
        b0.box(0.22, 0.34, 0.16, it.x, 1.1, it.z, post);
        b0.box(0.14, 0.1, 0.03, it.x, 1.15, it.z + 0.09, led);
        break;
      }
      case 'manhole': {
        const castIron = material(0x282d30, 0.55, 0.72);
        b0.cylinder(0.42, 0.02, it.x, 0.022, it.z, castIron, 0, 0, 14);
        b0.box(0.56, 0.024, 0.05, it.x, 0.024, it.z, material(0x181c1f, 0.6, 0.5));
        break;
      }
      case 'street_clock': {
        const bronze = material(0x2a3335, 0.35, 0.75);
        const dial = material(0xf6f3e8, 0.12, 0.25);
        b0.cylinder(0.2, 0.35, it.x, 0.18, it.z, bronze, 0, 0, 10);
        b0.cylinder(0.09, 2.4, it.x, 1.5, it.z, bronze, 0, 0, 10);
        b0.box(0.54, 0.54, 0.22, it.x, 2.86, it.z, bronze);
        b0.cylinder(0.2, 0.24, it.x, 2.86, it.z, dial, Math.PI / 2, 0, 12);
        break;
      }
      case 'ac_unit': {
        const shell = material(0xcfd6d8, 0.35, 0.45);
        const fan = material(0x1e2226, 0.5, 0.65);
        b0.box(0.42, 0.56, 0.76, it.x, it.y + 0.28, it.z, shell);
        b0.cylinder(0.18, 0.45, it.x + 0.01, it.y + 0.28, it.z - 0.12, fan, Math.PI / 2, Math.PI / 2, 10);
        break;
      }
      case 'mooring_bollard': {
        const iron = material(0x222629, 0.4, 0.72);
        const rope = material(0xb59563, 0.9, 0.05);
        b0.cylinder(0.22, 0.1, it.x, 0.05, it.z, iron, 0, 0, 10);
        b0.cylinder(0.14, 0.46, it.x, 0.33, it.z, iron, 0, 0, 10);
        b0.cylinder(0.17, 0.12, it.x, 0.22, it.z, rope, 0, 0, 10);
        b0.cylinder(0.19, 0.08, it.x, 0.58, it.z, iron, 0, 0, 10);
        break;
      }
      case 'patio_brazier': {
        const metal = material(0x282b2e, 0.4, 0.75);
        b0.cylinder(0.26, 0.68, it.x, 0.34, it.z, metal, 0, 0, 10);
        b0.cylinder(0.32, 0.2, it.x, 0.76, it.z, metal, 0, 0, 12);
        b0.dome(0.24, it.x, 0.86, it.z, ember(), 8, 0.6);
        break;
      }
      case 'work_floodlight': {
        const steel = material(0x3a4045, 0.45, 0.65);
        const yellow = material(0xe6b432, 0.35, 0.45);
        const lamp = material(0xfff4d4, 0.1, 0.15);
        b0.cylinder(0.04, 1.45, it.x, 0.74, it.z, steel, 0, 0, 6);
        b0.box(0.46, 0.28, 0.16, it.x, 1.62, it.z, yellow, it.rotY);
        b0.box(0.38, 0.2, 0.04, it.x, 1.62, it.z + 0.09, lamp, it.rotY);
        break;
      }
      default:
        break;
    }
  }
}
