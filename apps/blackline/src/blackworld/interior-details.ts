/**
 * Détails intérieurs supplémentaires (LOD 0 uniquement).
 *
 * Complète `renderInteriorDecor` avec du mobilier propre à chaque archétype :
 * signalétique, mobilier mural, accessoires de métier. Tout est placé le long
 * du mur droit, du mur du fond ou dans les angles pour ne jamais gêner les
 * comptoirs, les rayonnages existants ni le passage du joueur.
 */

import type { Batch } from '../render/primitives.ts';
import { material } from '../render/primitives.ts';
import type { BuildingMaterials } from './buildings.ts';
import { buildingHeight, FLOOR_HEIGHT, type BuildingSpec } from './buildings-data.ts';

interface Room {
  /** Abscisse intérieure du mur gauche / droit, profondeur du mur du fond / de la façade. */
  left: number;
  right: number;
  back: number;
  front: number;
}

const ART_COLORS = [0xd9594c, 0x4f9cd9, 0xe6be5c, 0x67bf78, 0xb87ee6, 0x52c7b8];

/** Tableau encadré accroché au mur droit (face vers l'intérieur). */
function wallArt(lod0: Batch, wallX: number, y: number, z: number, width: number, height: number, seed: number): void {
  const frame = material(0x2b2420, 0.2, 0.6);
  lod0.box(0.06, height + 0.14, width + 0.14, wallX, y, z, frame);
  lod0.box(0.04, height, width, wallX - 0.03, y, z, material(ART_COLORS[seed % ART_COLORS.length], 0.05, 0.8));
  lod0.box(0.03, height * 0.38, width * 0.42, wallX - 0.05, y + height * 0.12, z - width * 0.12, material(ART_COLORS[(seed + 2) % ART_COLORS.length], 0.05, 0.8));
}

/** Horloge murale ronde sur le mur du fond. */
function wallClock(lod0: Batch, x: number, y: number, wallZ: number, mats: BuildingMaterials): void {
  lod0.cylinder(0.32, 0.06, x, y, wallZ, mats.trim, 0, 0, 16, 0.32);
  lod0.cylinder(0.27, 0.07, x, y, wallZ + 0.01, material(0xf2efe6, 0.05, 0.6), 0, 0, 16, 0.27);
  lod0.box(0.03, 0.2, 0.02, x, y + 0.08, wallZ + 0.05, mats.trim);
  lod0.box(0.15, 0.03, 0.02, x + 0.06, y, wallZ + 0.05, mats.trim);
}

/** Extincteur rouge fixé près de l'entrée. */
function extinguisher(lod0: Batch, x: number, z: number): void {
  const red = material(0xc4302b, 0.35, 0.45);
  lod0.cylinder(0.11, 0.52, x, 0.5, z, red, 0, 0, 10);
  lod0.box(0.08, 0.1, 0.18, x, 0.82, z, material(0x2a2a2a, 0.6, 0.4));
}

/** Poubelle cylindrique avec couvercle. */
function bin(lod0: Batch, x: number, z: number, mats: BuildingMaterials): void {
  lod0.cylinder(0.22, 0.62, x, 0.38, z, mats.steel, 0, 0, 12);
  lod0.cylinder(0.24, 0.05, x, 0.71, z, mats.trim, 0, 0, 12);
}

/** Banc ou rangée de sièges orienté le long de l'axe Z. */
function benchAlongZ(lod0: Batch, x: number, z: number, length: number, seatMat: ReturnType<typeof material>, mats: BuildingMaterials): void {
  lod0.box(0.5, 0.08, length, x, 0.46, z, seatMat);
  lod0.box(0.08, 0.5, length, x + 0.22, 0.75, z, seatMat);
  for (const dz of [-length / 2 + 0.2, length / 2 - 0.2]) {
    lod0.box(0.42, 0.42, 0.06, x, 0.21, z + dz, mats.steel);
  }
}

/** Lampadaire d'intérieur avec abat-jour lumineux. */
function floorLamp(lod0: Batch, x: number, z: number, mats: BuildingMaterials, glow: ReturnType<BuildingMaterials['getAccent']>): void {
  lod0.cylinder(0.2, 0.04, x, 0.1, z, mats.trim, 0, 0, 12);
  lod0.cylinder(0.025, 1.5, x, 0.85, z, mats.steel, 0, 0, 6);
  lod0.cylinder(0.24, 0.3, x, 1.68, z, glow, 0, 0, 12, 0.14);
}

/** Casiers métalliques alignés contre le mur du fond. */
function lockers(lod0: Batch, x: number, wallZ: number, count: number, color: number): void {
  const body = material(color, 0.55, 0.45);
  const slot = material(0x1d2226, 0.4, 0.6);
  for (let i = 0; i < count; i++) {
    const lx = x + (i - (count - 1) / 2) * 0.52;
    lod0.box(0.48, 1.85, 0.48, lx, 0.93, wallZ + 0.24, body);
    lod0.box(0.32, 0.03, 0.02, lx, 1.62, wallZ + 0.49, slot);
    lod0.box(0.32, 0.03, 0.02, lx, 1.54, wallZ + 0.49, slot);
  }
}

/** Écran mural lumineux (face vers l'intérieur depuis le mur droit). */
function wallScreen(lod0: Batch, wallX: number, y: number, z: number, width: number, height: number, mats: BuildingMaterials, glow: ReturnType<BuildingMaterials['getAccent']>): void {
  lod0.box(0.08, height + 0.1, width + 0.1, wallX, y, z, mats.trim);
  lod0.box(0.03, height, width, wallX - 0.05, y, z, glow);
}

/** Palette de chargement avec cartons. */
function pallet(lod0: Batch, x: number, z: number, mats: BuildingMaterials, seed: number): void {
  lod0.box(1.2, 0.14, 1.0, x, 0.07, z, mats.wood);
  const carton = material(0xa8804f, 0.04, 0.9);
  lod0.box(0.55, 0.42, 0.45, x - 0.28, 0.35, z - 0.2, carton, seed * 0.1);
  lod0.box(0.55, 0.42, 0.45, x + 0.28, 0.35, z + 0.2, carton, -seed * 0.07);
  lod0.box(0.5, 0.36, 0.42, x, 0.74, z, carton, seed * 0.05);
}

/** Bureau avec écran, clavier et chaise. */
function desk(lod0: Batch, x: number, z: number, mats: BuildingMaterials, screen: ReturnType<BuildingMaterials['getAccent']>): void {
  lod0.box(1.4, 0.06, 0.7, x, 0.76, z, mats.wood);
  lod0.box(0.06, 0.74, 0.6, x - 0.64, 0.38, z, mats.trim);
  lod0.box(0.06, 0.74, 0.6, x + 0.64, 0.38, z, mats.trim);
  lod0.box(0.55, 0.34, 0.04, x, 1.04, z - 0.2, screen);
  lod0.box(0.42, 0.02, 0.14, x, 0.8, z + 0.08, mats.trim);
  const chair = material(0x2e3338, 0.2, 0.7);
  lod0.box(0.48, 0.08, 0.48, x, 0.48, z + 0.62, chair);
  lod0.box(0.48, 0.5, 0.06, x, 0.78, z + 0.86, chair);
  lod0.cylinder(0.04, 0.42, x, 0.24, z + 0.62, mats.steel, 0, 0, 6);
}

/** Bac de culture avec rangées de pousses. */
function plantBed(lod0: Batch, x: number, z: number, length: number, mats: BuildingMaterials, leaf: number): void {
  lod0.box(0.9, 0.5, length, x, 0.25, z, mats.wood);
  lod0.box(0.8, 0.06, length - 0.1, x, 0.5, z, material(0x3b2b1f, 0.02, 0.95));
  const leafMat = material(leaf, 0.02, 0.8);
  for (let k = 0; k < Math.floor(length / 0.45); k++) {
    const pz = z - length / 2 + 0.25 + k * 0.45;
    lod0.cone(0.13, 0.32, x - 0.2, 0.68, pz, leafMat, 6, k);
    lod0.cone(0.13, 0.28, x + 0.2, 0.66, pz + 0.2, leafMat, 6, k + 1);
  }
}

/** Distributeur automatique lumineux (boissons / encas) contre le mur gauche. */
function vendingMachine(
  lod0: Batch,
  x: number,
  z: number,
  mats: BuildingMaterials,
  glow: ReturnType<BuildingMaterials['getAccent']>,
  bodyColor = 0x2d3b46
): void {
  const body = material(bodyColor, 0.35, 0.48);
  lod0.box(0.88, 1.92, 0.72, x, 0.96, z, body);
  lod0.box(0.06, 1.18, 0.56, x + 0.44, 1.18, z, glow);
  lod0.box(0.08, 0.28, 0.52, x + 0.43, 0.32, z, mats.trim);
  lod0.box(0.06, 0.36, 0.14, x + 0.44, 1.05, z + 0.24, mats.steel);
}

/** Porte-parapluies + présentoir à brochures près de l'entrée. */
function entryWelcomeStand(lod0: Batch, x: number, z: number, mats: BuildingMaterials, accentColor: number): void {
  // Porte-parapluies cylindrique
  lod0.cylinder(0.16, 0.54, x, 0.32, z, mats.steel, 0, 0, 10);
  lod0.cylinder(0.02, 0.78, x + 0.05, 0.46, z, material(0x284e75, 0.1, 0.7), 0.12, 0, 6);
  // Présentoir à brochures / plans de quartier
  lod0.box(0.46, 1.16, 0.32, x, 0.62, z - 0.58, mats.trim);
  lod0.box(0.36, 0.26, 0.06, x + 0.18, 0.92, z - 0.58, material(accentColor, 0.08, 0.75));
  lod0.box(0.36, 0.26, 0.06, x + 0.18, 0.58, z - 0.58, material(0xf2efe6, 0.05, 0.7));
}

/** Coin machine à café + gobelets sur desserte. */
function coffeeStation(lod0: Batch, x: number, z: number, mats: BuildingMaterials): void {
  lod0.box(0.72, 0.86, 1.12, x, 0.43, z, mats.wood);
  lod0.box(0.38, 0.48, 0.42, x, 1.1, z - 0.22, material(0x23292e, 0.55, 0.38));
  lod0.box(0.08, 0.08, 0.12, x + 0.18, 1.22, z - 0.22, mats.getAccent(0x5ef0a8, 1.8));
  lod0.cylinder(0.05, 0.12, x + 0.08, 0.92, z + 0.28, material(0xf0ece0, 0.05, 0.6), 0, 0, 8);
}

/** Canapé d'accueil confortable (aligné avec le système d'assise). */
function lobbySofa(lod0: Batch, x: number, z: number, seatColor: number, mats: BuildingMaterials): void {
  const fabric = material(seatColor, 0.05, 0.88);
  lod0.box(0.84, 0.42, 2.15, x, 0.26, z, fabric);
  lod0.box(0.24, 0.66, 2.15, x - 0.32, 0.62, z, fabric);
  for (const dz of [-1.02, 1.02]) {
    lod0.box(0.84, 0.52, 0.18, x, 0.44, z + dz, fabric);
  }
  lod0.box(0.76, 0.06, 2.0, x, 0.04, z, mats.wood);
}

/**
 * Ajoute les détails intérieurs propres à l'archétype du bâtiment (LOD 0).
 */
export function renderInteriorDetails(spec: BuildingSpec, lod0: Batch, mats: BuildingMaterials): void {
  const { x, z, w, d, accent } = spec;
  const h = buildingHeight(spec);
  const room: Room = { left: x - w / 2 + 0.4, right: x + w / 2 - 0.4, back: z - d / 2 + 0.35, front: z + d / 2 - 0.35 };
  const seed = Math.abs(Math.round(x * 3 + z * 5)) % 61;
  const glow = mats.getAccent(accent, 1.6);
  const warm = mats.getAccent(0xffd9a0, 1.4);
  const ceilY = Math.min(FLOOR_HEIGHT, h) - 0.3;
  const open = spec.archetype === 'gas_station' || spec.archetype === 'construction' || spec.archetype === 'skyscraper';

  // Détails communs : horloge, extincteur, poubelle et présentoir d'accueil près de l'entrée.
  if (!open) {
    wallClock(lod0, x + w * 0.2, Math.min(2.7, ceilY - 0.4), room.back - 0.25, mats);
    extinguisher(lod0, room.right - 0.05, room.front - 0.3);
    bin(lod0, room.right - 0.1, room.front - 1.0, mats);
    entryWelcomeStand(lod0, room.left + 0.35, room.front - 0.45, mats, accent);

    // Distributeur automatique dans les lieux publics et halls de transit
    if (
      spec.archetype === 'metro_station' ||
      spec.archetype === 'clinic' ||
      spec.archetype === 'hotel' ||
      spec.archetype === 'cinema' ||
      spec.archetype === 'arcade_club' ||
      spec.archetype === 'office'
    ) {
      vendingMachine(lod0, room.left + 0.48, z - 0.3, mats, glow);
    }

    // Coin café dans les halls d'hôtels, bureaux, QG et postes
    if (
      spec.archetype === 'hotel' ||
      spec.archetype === 'office' ||
      spec.archetype === 'hq_tower' ||
      spec.archetype === 'police_hq'
    ) {
      coffeeStation(lod0, room.left + 0.48, room.back + 1.35, mats);
    }

    // Canapé de hall ou banquette d'attente aligné avec le système d'assise
    if (spec.archetype === 'hotel' || spec.archetype === 'residential' || spec.archetype === 'hq_tower') {
      lobbySofa(lod0, x - Math.min(w / 2 - 2.2, 4.4), z + Math.min(d / 2 - 2.6, 2.2), 0x3b4d5c, mats);
    } else if (
      spec.archetype === 'clinic' ||
      spec.archetype === 'pharmacy' ||
      spec.archetype === 'bank_bw' ||
      spec.archetype === 'metro_station' ||
      spec.archetype === 'museum_library' ||
      spec.archetype === 'fashion_shop'
    ) {
      benchAlongZ(
        lod0,
        x + Math.min(w / 2 - 2.1, 3.8),
        z + 1.2,
        2.0,
        material(0x52616b, 0.08, 0.8),
        mats
      );
    }
  }

  switch (spec.archetype) {
    case 'shop': {
      // Caméra de surveillance, panneaux de prix lumineux, pile de paniers.
      lod0.box(0.32, 0.18, 0.18, room.right - 0.2, ceilY - 0.2, room.back + 0.2, mats.trim, 0.6);
      lod0.box(0.06, 0.1, 0.06, room.right - 0.35, ceilY - 0.2, room.back + 0.32, mats.getAccent(0xff3b3b, 2.2));
      for (let k = 0; k < 3; k++) lod0.box(1.2, 0.18, 0.05, room.left + 0.4, 2.3, z - 2.2 + k * 1.2, glow, Math.PI / 2);
      for (let k = 0; k < 4; k++) lod0.box(0.5, 0.12, 0.36, room.right - 0.5, 0.1 + k * 0.1, room.front - 1.7, mats.getAccent(accent, 0.6));
      wallArt(lod0, room.right + 0.3, 1.9, z - 0.6, 1.4, 0.9, seed);
      break;
    }

    case 'armory': {
      // Cible de tir au mur, établi d'entretien et casiers.
      const target = material(0xf1ede2, 0.05, 0.8);
      const ring = material(0xb22a2a, 0.05, 0.7);
      lod0.box(0.05, 1.3, 0.95, room.right + 0.3, 1.7, z - 0.4, target);
      lod0.cylinder(0.32, 0.03, room.right + 0.26, 1.7, z - 0.4, ring, Math.PI / 2, 0, 14);
      lod0.cylinder(0.12, 0.04, room.right + 0.25, 1.7, z - 0.4, ring, Math.PI / 2, 0, 12);
      lod0.box(0.8, 0.08, 2.2, room.right - 0.3, 0.9, z + 1.4, mats.wood);
      lod0.box(0.7, 0.82, 0.06, room.right - 0.3, 0.45, z + 0.4, mats.trim);
      lod0.box(0.7, 0.82, 0.06, room.right - 0.3, 0.45, z + 2.4, mats.trim);
      lod0.box(0.3, 0.12, 0.5, room.right - 0.35, 1.0, z + 1.0, mats.steel);
      lod0.box(0.12, 0.08, 0.6, room.right - 0.25, 0.99, z + 1.8, material(0x3a3a3a, 0.7, 0.35));
      lockers(lod0, x + w * 0.28, room.back, 3, 0x4b5c42);
      break;
    }

    case 'fashion_shop': {
      // Deux cabines d'essayage à rideau + porte-chapeaux + banc velours.
      const curtainMat = material(0x7a2e45, 0.04, 0.9);
      for (const cz of [z - d * 0.2, z + d * 0.02]) {
        lod0.box(1.3, 2.3, 0.06, room.right - 0.6, 1.15, cz - 0.7, mats.trim);
        lod0.box(1.3, 2.3, 0.06, room.right - 0.6, 1.15, cz + 0.7, mats.trim);
        lod0.box(0.06, 2.0, 1.34, room.right - 1.25, 1.25, cz, curtainMat);
        lod0.box(0.05, 0.05, 1.44, room.right - 1.25, 2.3, cz, mats.steel);
      }
      for (const hz of [z + 1.6, z + 2.4]) {
        lod0.cylinder(0.025, 1.6, room.right - 0.5, 0.8, hz, mats.steel, 0, 0, 6);
        lod0.cylinder(0.2, 0.12, room.right - 0.5, 1.66, hz, material(ART_COLORS[(seed + 1) % 6], 0.05, 0.8), 0, 0, 10, 0.14);
      }
      benchAlongZ(lod0, x + w * 0.05, z - d * 0.05, 1.4, material(0xc9b48e, 0.04, 0.85), mats);
      break;
    }

    case 'tech_store': {
      // Mur d'écrans de démonstration + présentoir casques + borne de recharge.
      const cyan = mats.getAccent(0x45f2e6, 1.8);
      for (let k = 0; k < 3; k++) wallScreen(lod0, room.right + 0.3, 1.8, z - 1.6 + k * 1.5, 1.2, 0.72, mats, k === 1 ? glow : cyan);
      for (let k = 0; k < 3; k++) {
        lod0.cylinder(0.04, 1.1, room.right - 0.6, 0.55, z + 2.2 + k * 0.5, mats.steel, 0, 0, 6);
        lod0.box(0.26, 0.24, 0.1, room.right - 0.6, 1.2, z + 2.2 + k * 0.5, material(0x1c1f24, 0.4, 0.5));
      }
      lod0.box(0.5, 1.2, 0.4, x + w * 0.3, 0.6, room.back + 0.4, mats.trim);
      lod0.box(0.32, 0.3, 0.04, x + w * 0.3, 1.0, room.back + 0.61, cyan);
      break;
    }

    case 'bakery_cafe':
    case 'restaurant': {
      const isBakery = spec.archetype === 'bakery_cafe';
      // Ardoise du menu au fond + suspensions au-dessus des tables.
      lod0.box(1.6, 1.0, 0.05, x + w * 0.25, 2.0, room.back - 0.2, material(0x1e2421, 0.05, 0.95));
      lod0.box(1.7, 1.1, 0.04, x + w * 0.25, 2.0, room.back - 0.23, mats.wood);
      for (let k = 0; k < 4; k++) lod0.box(1.1 - k * 0.2, 0.04, 0.02, x + w * 0.25 - 0.1, 2.3 - k * 0.18, room.back - 0.16, material(0xf2efe6, 0.05, 0.8));
      for (const tx of [-w * 0.24, 0.4]) {
        lod0.cylinder(0.01, 0.7, x + tx, ceilY - 0.35, z + d * 0.12, mats.trim, 0, 0, 4);
        lod0.cylinder(0.26, 0.22, x + tx, ceilY - 0.75, z + d * 0.12, warm, 0, 0, 12, 0.08);
      }
      if (isBakery) {
        // Étagères à pains dorés.
        const bread = material(0xc98a3e, 0.04, 0.75);
        for (let s = 0; s < 3; s++) {
          lod0.box(0.5, 0.05, 2.0, room.right - 0.3, 0.7 + s * 0.55, z - 0.6, mats.wood);
          for (let k = 0; k < 4; k++) lod0.cylinder(0.09, 0.4, room.right - 0.3, 0.8 + s * 0.55, z - 1.3 + k * 0.46, bread, Math.PI / 2, 0, 8);
        }
      } else {
        // Casier à vin + chariot de service.
        lod0.box(0.5, 1.8, 1.6, room.right - 0.3, 0.9, z - 0.6, mats.wood);
        const bottle = material(0x3d1b24, 0.3, 0.3);
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) lod0.cylinder(0.05, 0.3, room.right - 0.12, 0.35 + r * 0.4, z - 1.15 + c * 0.36, bottle, Math.PI / 2, Math.PI / 2, 6);
        lod0.box(0.8, 0.06, 0.5, room.right - 0.7, 0.85, z + 1.8, mats.steel);
        lod0.box(0.8, 0.06, 0.5, room.right - 0.7, 0.35, z + 1.8, mats.steel);
      }
      wallArt(lod0, room.right + 0.3, 2.3, z + 1.6, 1.0, 0.7, seed + 1);
      break;
    }

    case 'pharmacy':
    case 'clinic': {
      // Rangée de chaises d'attente + affiche de prévention + distributeur de gel.
      benchAlongZ(lod0, room.right - 0.35, z + d * 0.22, 2.2, material(0x55a8c9, 0.08, 0.7), mats);
      lod0.box(0.04, 1.0, 0.7, room.right + 0.32, 1.8, z - d * 0.05, material(0xeaf4f2, 0.05, 0.7));
      lod0.box(0.03, 0.3, 0.3, room.right + 0.3, 2.0, z - d * 0.05, mats.getAccent(0x5ef2a2, 1.6));
      lod0.box(0.12, 0.22, 0.1, room.right + 0.25, 1.3, z + d * 0.38 - 0.3, material(0xf2f2f2, 0.1, 0.4));
      if (spec.archetype === 'clinic') {
        // Pied à perfusion + paravent.
        lod0.cylinder(0.03, 1.8, x + w * 0.32, 0.9, z + 0.4, mats.steel, 0, 0, 6);
        lod0.box(0.18, 0.26, 0.06, x + w * 0.32, 1.7, z + 0.4, material(0xd6eef5, 0.05, 0.3));
        lod0.box(0.04, 1.6, 1.6, x + w * 0.02, 0.9, z + 0.4, material(0xd6e6e8, 0.05, 0.85));
      }
      break;
    }

    case 'cinema': {
      // Stand à pop-corn près de l'entrée + affiches latérales + balisage des allées.
      const popRed = material(0xc4302b, 0.1, 0.6);
      lod0.box(1.0, 1.1, 0.7, room.right - 0.6, 0.55, room.front - 1.9, popRed);
      lod0.box(0.9, 0.6, 0.6, room.right - 0.6, 1.4, room.front - 1.9, mats.glass);
      lod0.box(0.8, 0.25, 0.5, room.right - 0.6, 1.25, room.front - 1.9, material(0xf2dc8a, 0.02, 0.9));
      for (let k = 0; k < 2; k++) {
        lod0.box(0.05, 1.5, 1.0, room.right + 0.3, 2.0, z - 1.0 + k * 1.8, mats.trim);
        lod0.box(0.03, 1.36, 0.86, room.right + 0.27, 2.0, z - 1.0 + k * 1.8, mats.getAccent(ART_COLORS[(seed + k) % 6], 0.9));
      }
      const aisle = mats.getAccent(0xffc65a, 1.8);
      for (let r = 0; r < 4; r++) lod0.box(0.14, 0.04, 0.14, x + w * 0.22, 0.12, z + d * 0.22 - r * 2.1 + 0.6, aisle);
      break;
    }

    case 'arcade_club': {
      // Tableau des meilleurs scores, vitrine à lots, néons au plafond, flipper.
      const board = mats.getAccent(0x46f2ff, 1.4);
      lod0.box(2.4, 1.3, 0.08, x + w * 0.25, 2.2, room.back - 0.2, mats.trim);
      lod0.box(2.2, 1.1, 0.04, x + w * 0.25, 2.2, room.back - 0.15, board);
      for (let k = 0; k < 4; k++) lod0.box(1.6 - k * 0.2, 0.06, 0.02, x + w * 0.25, 2.55 - k * 0.22, room.back - 0.12, mats.getAccent(0xffc846, 2.0));
      lod0.box(0.7, 1.5, 1.6, room.right - 0.4, 0.75, z + d * 0.28, mats.glass);
      for (let k = 0; k < 6; k++) lod0.box(0.2, 0.2, 0.2, room.right - 0.4, 0.4 + (k % 3) * 0.45, z + d * 0.28 - 0.5 + Math.floor(k / 3) * 0.9, material(ART_COLORS[(k + seed) % 6], 0.05, 0.6), k);
      for (const nz of [z - d * 0.2, z + d * 0.1]) lod0.box(w * 0.6, 0.05, 0.08, x, ceilY - 0.05, nz, mats.getAccent(0xff5ce6, 2.2));
      lod0.box(0.8, 0.9, 1.5, room.right - 0.5, 0.55, z - d * 0.12, mats.trim, 0, 0.08);
      lod0.box(0.7, 0.04, 1.4, room.right - 0.5, 1.03, z - d * 0.12, mats.getAccent(0x6bff8b, 1.6), 0, 0.08);
      lod0.box(0.75, 0.7, 0.08, room.right - 0.5, 1.4, z - d * 0.12 - 0.72, board);
      break;
    }

    case 'gas_station': {
      // Réfrigérateurs de boissons, gonfleur et pile de pneus.
      for (let k = 0; k < 3; k++) {
        lod0.box(0.9, 2.0, 0.7, x + w * 0.1 + k * 0.95, 1.0, z - d / 2 + 0.6, mats.trim);
        lod0.box(0.82, 1.8, 0.04, x + w * 0.1 + k * 0.95, 1.0, z - d / 2 + 0.96, mats.getAccent(0xbfe9ff, 0.9));
      }
      lod0.box(0.4, 1.1, 0.3, x + w / 2 - 0.6, 0.55, z + d * 0.38, material(0x2a69c4, 0.3, 0.5));
      const tire = material(0x1a1a1a, 0.1, 0.85);
      for (let k = 0; k < 4; k++) lod0.cylinder(0.36, 0.24, x - w / 2 + 0.8, 0.12 + k * 0.25, z + d * 0.38, tire, 0, 0, 14);
      break;
    }

    case 'metro_station': {
      // Bancs, distributeurs de tickets et portiques.
      benchAlongZ(lod0, room.right - 0.35, z + 0.4, 2.4, material(0x8c939a, 0.4, 0.5), mats);
      for (const tx of [x - w * 0.3, x - w * 0.18]) {
        lod0.box(0.7, 1.6, 0.5, tx, 0.8, room.back + 0.3, material(0x2b5f8c, 0.3, 0.5));
        lod0.box(0.46, 0.36, 0.04, tx, 1.25, room.back + 0.56, mats.getAccent(0x7fd4ff, 1.5));
      }
      for (let k = -1; k <= 1; k++) {
        const gx = x + k * 1.2;
        lod0.box(0.24, 1.0, 1.0, gx - 0.4, 0.5, z - 0.6, mats.steel);
        lod0.box(0.24, 0.06, 0.6, gx - 0.4, 1.02, z - 0.6, mats.getAccent(k === 0 ? 0x5ef28a : 0xff5a5a, 2.0));
      }
      break;
    }

    case 'bank_bw': {
      // Poteaux à cordon, distributeur automatique et banc d'attente.
      const rope = material(0x8f1f2e, 0.05, 0.8);
      for (let k = 0; k < 4; k++) {
        const pz = z - d * 0.05 + k * 0.9;
        lod0.cylinder(0.04, 0.95, x - w * 0.02, 0.48, pz, mats.getAccent(0xf0c954, 1.0), 0, 0, 8);
        if (k < 3) lod0.box(0.04, 0.04, 0.9, x - w * 0.02, 0.86, pz + 0.45, rope);
      }
      lod0.box(0.7, 1.7, 0.5, room.right - 0.3, 0.85, z - d * 0.1, mats.trim);
      lod0.box(0.04, 0.4, 0.5, room.right - 0.56, 1.25, z - d * 0.1, mats.getAccent(0x7ad6ff, 1.4));
      benchAlongZ(lod0, room.right - 0.35, z + d * 0.25, 1.8, mats.wood, mats);
      break;
    }

    case 'museum_library': {
      // Galerie de tableaux, statue sur piédestal, cordon de protection, tables de lecture.
      for (let k = 0; k < 3; k++) wallArt(lod0, room.right + 0.3, 1.9, z - d * 0.25 + k * 1.8, 1.2, 0.9, seed + k);
      const stone = material(0xd9d2c2, 0.1, 0.45);
      lod0.box(0.8, 1.0, 0.8, x + w * 0.18, 0.5, z + d * 0.12, stone);
      lod0.cylinder(0.22, 0.9, x + w * 0.18, 1.45, z + d * 0.12, stone, 0, 0, 10, 0.16);
      lod0.cylinder(0.16, 0.3, x + w * 0.18, 2.05, z + d * 0.12, stone, 0, 0, 10);
      lod0.box(0.03, 0.03, 2.0, x + w * 0.18 - 0.8, 0.85, z + d * 0.12, material(0x8f1f2e, 0.05, 0.8));
      lod0.box(1.6, 0.06, 0.9, x + w * 0.02, 0.78, room.back + 0.9, mats.wood);
      lod0.box(0.24, 0.3, 0.24, x + w * 0.02 + 0.5, 1.0, room.back + 0.9, warm);
      break;
    }

    case 'hotel': {
      // Lustre, tableau des clés, portes d'ascenseur et chariot à bagages.
      lod0.cylinder(0.55, 0.3, x, ceilY - 0.3, z, warm, 0, 0, 14, 0.3);
      lod0.cylinder(0.02, 0.3, x, ceilY - 0.02, z, mats.trim, 0, 0, 4);
      lod0.box(1.6, 1.0, 0.05, x - w * 0.16, 2.0, room.back - 0.2, mats.wood);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) lod0.box(0.06, 0.12, 0.03, x - w * 0.16 - 0.6 + c * 0.3, 2.3 - r * 0.28, room.back - 0.15, mats.getAccent(0xf0c954, 1.0));
      lod0.box(1.4, 2.4, 0.06, x + w * 0.28, 1.2, room.back - 0.2, mats.steel);
      lod0.box(0.02, 2.3, 0.07, x + w * 0.28, 1.2, room.back - 0.17, mats.trim);
      lod0.box(0.2, 0.08, 0.04, x + w * 0.28, 2.6, room.back - 0.16, mats.getAccent(0xffc65a, 2.0));
      lod0.box(0.9, 0.06, 0.55, room.right - 0.7, 0.3, z + d * 0.25, mats.getAccent(0xf0c954, 0.8));
      lod0.box(0.05, 1.5, 0.05, room.right - 0.7, 1.05, z + d * 0.25 - 0.25, mats.getAccent(0xf0c954, 0.8));
      lod0.box(0.5, 0.5, 0.3, room.right - 0.7, 0.6, z + d * 0.25, material(0x5a3a2a, 0.1, 0.7));
      floorLamp(lod0, x - w * 0.36, z + d * 0.12, mats, warm);
      break;
    }

    case 'police_hq':
    case 'fire_station': {
      const isPolice = spec.archetype === 'police_hq';
      lockers(lod0, x + w * 0.28, room.back, 4, isPolice ? 0x34495e : 0x8c2a22);
      desk(lod0, room.right - 1.1, z + d * 0.05, mats, mats.getAccent(0x7ad6ff, 1.3));
      if (isPolice) {
        // Tableau d'avis de recherche.
        lod0.box(0.05, 1.1, 1.6, room.right + 0.3, 1.9, z + d * 0.28, material(0xb08a5c, 0.05, 0.9));
        for (let k = 0; k < 4; k++) lod0.box(0.03, 0.4, 0.3, room.right + 0.27, 2.1 - (k % 2) * 0.5, z + d * 0.28 - 0.4 + Math.floor(k / 2) * 0.7, material(0xf2efe6, 0.05, 0.8));
      } else {
        // Dévidoir de lance et casques.
        lod0.cylinder(0.5, 0.25, room.right + 0.15, 1.5, z + d * 0.28, material(0xc4302b, 0.35, 0.45), Math.PI / 2, 0, 16);
        lod0.cylinder(0.38, 0.27, room.right + 0.14, 1.5, z + d * 0.28, material(0xd9c48a, 0.1, 0.8), Math.PI / 2, 0, 16);
        for (let k = 0; k < 3; k++) lod0.cylinder(0.16, 0.16, room.right + 0.1, 2.4, z + d * 0.28 - 0.5 + k * 0.5, material(0xe3b13b, 0.3, 0.4), 0, 0, 10, 0.12);
      }
      break;
    }

    case 'residential': {
      // Boîtes aux lettres, canapé, bibliothèque, lampadaire, portemanteau et coffre de planque.
      for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) lod0.box(0.3, 0.26, 0.06, room.right + 0.28, 1.3 + r * 0.3, room.front - 2.0 + c * 0.34, material(0x6f7d86, 0.5, 0.45));
      lod0.box(0.9, 0.45, 2.0, room.right - 0.6, 0.3, z - d * 0.05, material(0x7a5a46, 0.05, 0.85));
      lod0.box(0.25, 0.5, 2.0, room.right - 0.2, 0.75, z - d * 0.05, material(0x7a5a46, 0.05, 0.85));
      lod0.box(1.6, 2.0, 0.4, x + w * 0.22, 1.0, room.back + 0.2, mats.wood);
      for (let s = 0; s < 4; s++) for (let k = 0; k < 5; k++) lod0.box(0.1, 0.32, 0.26, x + w * 0.22 - 0.6 + k * 0.28, 0.4 + s * 0.46, room.back + 0.25, material(ART_COLORS[(s + k + seed) % 6], 0.05, 0.8));
      floorLamp(lod0, room.right - 0.4, z + d * 0.2, mats, warm);
      lod0.cylinder(0.03, 1.7, room.left + 0.4, 0.85, room.front - 0.7, mats.wood, 0, 0, 6);
      lod0.box(0.5, 0.04, 0.04, room.left + 0.4, 1.65, room.front - 0.7, mats.wood);
      // Coffre de planque (point d'interaction du bâtiment).
      lod0.box(1.0, 0.6, 0.6, x - w * 0.2, 0.3, room.back + 0.5, material(0x3b2e22, 0.15, 0.7));
      lod0.box(1.04, 0.08, 0.64, x - w * 0.2, 0.62, room.back + 0.5, mats.steel);
      lod0.box(0.14, 0.14, 0.04, x - w * 0.2, 0.42, room.back + 0.82, mats.getAccent(0xf0c954, 1.2));
      break;
    }

    case 'construction': {
      // Fûts, palettes, sacs de ciment, caisse à outils, cônes.
      const barrel = material(0xc95a1f, 0.4, 0.55);
      for (let k = 0; k < 3; k++) lod0.cylinder(0.3, 0.9, x + w * 0.3 - k * 0.65, 0.45, z - d * 0.3, barrel, 0, 0, 12);
      pallet(lod0, x - w * 0.3, z + d * 0.25, mats, seed);
      const cement = material(0xb8b2a4, 0.02, 0.95);
      for (let k = 0; k < 4; k++) lod0.box(0.7, 0.18, 0.45, x + w * 0.25, 0.09 + k * 0.18, z + d * 0.25, cement, k * 0.12);
      lod0.box(0.6, 0.3, 0.3, x, 0.15, z + d * 0.32, material(0xc4302b, 0.4, 0.5));
      const cone = material(0xff7a1f, 0.05, 0.6);
      for (let k = 0; k < 3; k++) lod0.cone(0.18, 0.55, x - w * 0.1 + k * 0.9, 0.28, z + d / 2 + 0.6, cone, 8);
      break;
    }

    case 'greenhouse': {
      // Tables de semis, arrosoirs, tuyaux d'irrigation et rampes horticoles.
      plantBed(lod0, x - w * 0.36, z, Math.min(4.2, d * 0.5), mats, 0x4f9e4a);
      plantBed(lod0, x + w * 0.38, z, Math.min(4.2, d * 0.5), mats, 0x6fbf5a);
      lod0.cylinder(0.05, w * 0.8, x, ceilY - 0.2, z - d * 0.3, mats.steel, Math.PI / 2, 0, 6);
      lod0.cylinder(0.05, w * 0.8, x, ceilY - 0.2, z + d * 0.3, mats.steel, Math.PI / 2, 0, 6);
      const growLight = mats.getAccent(0xd77bff, 1.8);
      for (const lz of [z - d * 0.15, z + d * 0.15]) lod0.box(w * 0.6, 0.05, 0.16, x, ceilY - 0.4, lz, growLight);
      lod0.cylinder(0.18, 0.32, room.right - 0.5, 0.16, room.front - 0.8, material(0x3d8c5c, 0.35, 0.45), 0, 0, 10);
      lod0.box(0.3, 0.04, 0.04, room.right - 0.28, 0.28, room.front - 0.8, material(0x3d8c5c, 0.35, 0.45), 0, -0.5);
      break;
    }

    case 'cryo_lab': {
      // Console de contrôle, conduites et bouches de vapeur glacée.
      desk(lod0, x + w * 0.25, z + d * 0.18, mats, mats.getAccent(0x7be8ff, 1.6));
      lod0.box(1.6, 0.5, 0.3, x - w * 0.1, 1.6, z + d * 0.18 - 0.4, mats.getAccent(0x7be8ff, 0.8), 0, 0, false, -0.4);
      for (const py of [ceilY - 0.3, ceilY - 0.6]) lod0.cylinder(0.12, w * 0.8, x, py, room.back + 0.3, mats.steel, Math.PI / 2, 0, 8);
      const frost = material(0xe6f6ff, 0.05, 0.35);
      for (const fx of [-w * 0.26, 0, w * 0.22]) lod0.cylinder(0.95, 0.04, x + fx, 0.09, z - d * 0.22, frost, 0, 0, 16);
      break;
    }

    case 'foundry_forge': {
      // Enclume, râtelier d'outils, tas de charbon et lingots.
      const iron = material(0x2f3236, 0.8, 0.4);
      lod0.box(0.5, 0.5, 0.5, x + w * 0.1, 0.25, z + d * 0.18, mats.wood);
      lod0.box(0.9, 0.3, 0.4, x + w * 0.1, 0.65, z + d * 0.18, iron);
      lod0.cone(0.18, 0.4, x + w * 0.1 + 0.6, 0.65, z + d * 0.18, iron, 6);
      lod0.box(0.06, 1.4, 1.8, room.right + 0.3, 1.5, z, mats.wood);
      for (let k = 0; k < 4; k++) lod0.box(0.05, 0.9, 0.08, room.right + 0.22, 1.5, z - 0.6 + k * 0.4, iron, 0, k * 0.08);
      lod0.cone(0.9, 0.6, room.right - 0.8, 0.3, room.back + 0.9, material(0x1b1b1b, 0.1, 0.95), 9);
      const ingot = mats.getAccent(0xffb347, 0.7);
      for (let k = 0; k < 5; k++) lod0.box(0.32, 0.12, 0.16, x - w * 0.36 + (k % 3) * 0.36, 0.08 + Math.floor(k / 3) * 0.13, z + d * 0.3, ingot);
      break;
    }

    case 'hq_tower': {
      // Table de réunion vitrée, fauteuils et mur logo.
      lod0.box(2.6, 0.06, 1.2, x + w * 0.2, 0.78, z + d * 0.1, mats.glass);
      lod0.box(0.1, 0.76, 0.8, x + w * 0.2, 0.39, z + d * 0.1, mats.steel);
      for (const sx of [-0.8, 0, 0.8]) for (const sz of [-0.9, 0.9]) lod0.box(0.5, 0.5, 0.5, x + w * 0.2 + sx, 0.3, z + d * 0.1 + sz, material(0x2a2e35, 0.15, 0.7));
      lod0.box(0.06, 1.4, 2.6, room.right + 0.3, 2.0, z - d * 0.15, mats.trim);
      lod0.box(0.03, 0.9, 0.9, room.right + 0.26, 2.0, z - d * 0.15, glow);
      break;
    }

    case 'office': {
      // Open space : bureaux, fontaine à eau, tableau blanc.
      const screen = mats.getAccent(0x7ad6ff, 1.3);
      desk(lod0, x + w * 0.18, z - d * 0.1, mats, screen);
      desk(lod0, x + w * 0.18, z + d * 0.18, mats, screen);
      lod0.box(0.4, 1.0, 0.4, room.right - 0.3, 0.5, room.back + 0.4, material(0xe8ecef, 0.1, 0.4));
      lod0.cylinder(0.16, 0.4, room.right - 0.3, 1.2, room.back + 0.4, material(0x8fd0ff, 0.05, 0.15), 0, 0, 10);
      lod0.box(0.04, 1.0, 1.8, room.right + 0.3, 1.7, z + d * 0.05, material(0xf5f7f8, 0.05, 0.3));
      lod0.box(0.03, 0.04, 1.0, room.right + 0.27, 1.9, z + d * 0.05, mats.getAccent(0x4f9cd9, 0.6));
      break;
    }

    case 'warehouse': {
      // Rayonnages industriels, palettes et chariot élévateur.
      for (let s = 0; s < 3; s++) {
        lod0.box(0.9, 0.06, 4.0, room.right - 0.5, 0.4 + s * 1.1, z, material(0xd47a1f, 0.5, 0.5));
      }
      for (const dz of [-1.9, 1.9]) lod0.box(0.08, 3.4, 0.08, room.right - 0.5, 1.7, z + dz, material(0x2b5f8c, 0.5, 0.5));
      for (let s = 0; s < 3; s++) pallet(lod0, room.right - 0.5, z - 1.0 + (s % 2) * 2.0, mats, seed + s);
      pallet(lod0, x + w * 0.1, z + d * 0.28, mats, seed + 4);
      const fork = material(0xe3b13b, 0.35, 0.5);
      lod0.box(1.0, 0.9, 1.6, x - w * 0.05, 0.6, z - d * 0.25, fork);
      lod0.box(0.9, 0.06, 0.06, x - w * 0.05, 1.6, z - d * 0.25 + 0.4, mats.trim);
      lod0.box(0.06, 2.2, 0.1, x - w * 0.05 - 0.3, 1.1, z - d * 0.25 + 0.85, mats.steel);
      lod0.box(0.06, 2.2, 0.1, x - w * 0.05 + 0.3, 1.1, z - d * 0.25 + 0.85, mats.steel);
      for (const wx of [-0.4, 0.4]) lod0.cylinder(0.22, 0.2, x - w * 0.05 + wx, 0.22, z - d * 0.25 - 0.5, material(0x1a1a1a, 0.1, 0.85), Math.PI / 2, 0, 10);
      break;
    }

    case 'supermarket': {
      // Palette de cartons, distributeur et banc d'attente.
      pallet(lod0, room.left + 0.9, room.back + 1.2, mats, seed);
      pallet(lod0, room.left + 0.9, room.back + 2.4, mats, seed + 2);
      vendingMachine(lod0, room.right - 0.5, room.back + 1.0, mats, glow);
      break;
    }

    case 'library': {
      // Présentoir de nouveautés, horloge et banquette de lecture.
      benchAlongZ(lod0, room.right - 0.6, z + 1.4, 2.2, material(0x4a5a6b, 0.08, 0.8), mats);
      vendingMachine(lod0, room.left + 0.5, room.back + 1.0, mats, glow);
      const bookColors = [0xd9594c, 0x4f9cd9, 0xe6be5c];
      for (let s = 0; s < 3; s++) {
        lod0.box(0.5, 0.28, 0.34, room.left + 1.2, 0.9 + s * 0.3, room.front - 0.6, mats.getAccent(bookColors[s % bookColors.length], 0.2));
      }
      break;
    }

    case 'town_hall': {
      // Tableau d'affichage civique, sofa d'attente et plante.
      lobbySofa(lod0, room.right - 1.4, room.front - 1.2, 0x4a3b3f, mats);
      lod0.box(2.4, 1.4, 0.08, x, 2.2, room.back + 0.1, mats.getAccent(accent, 0.4));
      coffeeStation(lod0, room.left + 0.5, room.back + 1.3, mats);
      break;
    }

    case 'auto_garage': {
      // Casier à outils, compresseur et bidons d'huile.
      lod0.box(1.0, 2.0, 0.6, room.right - 0.5, 1.0, room.back + 1.2, material(0xb23b2e, 0.4, 0.5));
      lod0.cylinder(0.3, 1.2, room.left + 0.6, 0.6, room.back + 1.0, material(0x2b5f8c, 0.5, 0.5));
      for (let s = 0; s < 3; s++) {
        lod0.cylinder(0.16, 0.5, room.left + 1.4 + s * 0.4, 0.25, room.back + 0.8, material(0x1f2a1f, 0.3, 0.7));
      }
      break;
    }

    default:
      break;
  }
}
