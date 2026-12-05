/**
 * ============================================================================
 * RENDU 3D DÉTAILLÉ DE LA VILLA DU JOUEUR (2 ÉTAGES · INTÉRIEUR HABITÉ · JARDIN)
 * ============================================================================
 *
 * Construit :
 *  1. Le rendu batché LOD0/LOD1 de la maison, du garage 2 places, de l'allée
 *     carrossable, du jardin arboré, de la boîte aux lettres et du mobilier
 *     riche des 10 espaces (Salon, Cuisine, Arsenal, Garage, Hall/Escalier,
 *     Bureau + Balcon, Chambre principale, Chambre sport, Salle de bain, Dressing).
 *  2. `PlayerHouseDynamicRig` : éléments animés & commandables en direct :
 *     - Porte sectionnelle du garage motorisée ;
 *     - Luminaires pièce par pièce + éclairage dynamique ;
 *     - Écran TV / Moniteurs PC allumés/éteints ;
 *     - Fanion de boîte aux lettres selon le courrier non lu ;
 *     - Bornes d'allée et projecteurs nocturnes.
 */

import * as T from 'three';
import { clamp } from '../math.ts';
import { Batch, material } from '../render/primitives.ts';
import type { BuildingMaterials } from './buildings.ts';
import type { BuildingSpec } from './buildings-data.ts';
import type { HouseDynamicProp } from './player-house-physics.ts';
import {
  getPlayerHouseStairRailingSpec,
  getPlayerHouseStructureBoxes,
  HOUSE_CENTER_X,
  HOUSE_CENTER_Z,
  HOUSE_DEPTH,
  HOUSE_FLOOR_HEIGHT,
  HOUSE_GROUND_Y,
  HOUSE_ROOMS,
  HOUSE_UPPER_Y,
  HOUSE_WALL_SWITCHES,
  HOUSE_WIDTH,
  PLAYER_HOUSE_LOT,
  type HouseRoomId,
} from './player-house-layout.ts';

/** Cache léger de matériaux peints avec polygonOffset pour éviter tout Z-fighting au sol/murs. */
const houseMatCache = new Map<string, T.MeshStandardMaterial>();
function hMat(color: number, roughness = 0.72, metalness = 0.08, poly = false): T.MeshStandardMaterial {
  const key = `${color}:${Math.round(roughness * 100)}:${Math.round(metalness * 100)}:${poly ? 1 : 0}`;
  let m = houseMatCache.get(key);
  if (!m) {
    m = new T.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      ...(poly ? { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 } : {}),
    });
    houseMatCache.set(key, m);
  }
  return m;
}

/** Tapis / revêtement sans coplanarité stricte. */
function floorZone(lod0: Batch, w: number, d: number, x: number, y: number, z: number, color: number, roughness = 0.76): void {
  lod0.box(w, 0.018, d, x, y, z, hMat(color, roughness, 0.06, true));
}

function addDecorPlant(lod0: Batch, x: number, y: number, z: number, potColor = 0xb56d49, scale = 1): void {
  lod0.cylinder(0.22 * scale, 0.36 * scale, x, y + 0.18 * scale, z, hMat(potColor, 0.85, 0.04));
  lod0.box(0.38 * scale, 0.44 * scale, 0.38 * scale, x, y + 0.56 * scale, z, hMat(0x3f7540, 0.88, 0.02), 0.35);
  lod0.box(0.28 * scale, 0.34 * scale, 0.28 * scale, x, y + 0.82 * scale, z, hMat(0x528f4d, 0.88, 0.02), 1.05);
}

function addFramedArt(lod0: Batch, x: number, y: number, z: number, w: number, h: number, rotY: number, artColor: number): void {
  const isZFace = Math.abs(Math.sin(rotY)) < 0.5;
  const bw = isZFace ? w : 0.05;
  const bd = isZFace ? 0.05 : w;
  lod0.box(bw + (isZFace ? 0.12 : 0.01), h + 0.12, bd + (isZFace ? 0.01 : 0.12), x, y, z, hMat(0x2a241f, 0.5, 0.2));
  const off = rotY === 0 ? 0.03 : rotY === Math.PI ? -0.03 : 0;
  const offX = rotY > 0.5 && rotY < 2 ? 0.03 : rotY < -0.5 ? -0.03 : 0;
  lod0.box(bw, h, bd, x + offX, y, z + off, hMat(artColor, 0.65, 0.05));
}

/** Miroir mural opaque réfléchissant avec caisson arrière et encadrement (sans transparence vers l'extérieur). */
function addWallMirror(
  lod0: Batch,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  rotY: number,
  frameColor = 0x2a241f
): void {
  const isZFace = Math.abs(Math.sin(rotY)) < 0.5;
  const bw = isZFace ? w : 0.04;
  const bd = isZFace ? 0.04 : w;
  lod0.box(bw + (isZFace ? 0.1 : 0.02), h + 0.1, bd + (isZFace ? 0.02 : 0.1), x, y, z, hMat(frameColor, 0.38, 0.72));
  const offZ = rotY === 0 ? 0.028 : Math.abs(rotY - Math.PI) < 0.05 ? -0.028 : 0;
  const offX = rotY > 0.5 && rotY < 2 ? 0.028 : rotY < -0.5 ? -0.028 : 0;
  lod0.box(bw, h, bd, x + offX, y, z + offZ, hMat(0xd4e2e8, 0.06, 0.94));
}

function addChair(lod0: Batch, x: number, y: number, z: number, rotY: number, seatColor = 0x3b4752): void {
  const seatMat = hMat(seatColor, 0.72, 0.08);
  const legMat = hMat(0x23282b, 0.4, 0.65);
  lod0.box(0.46, 0.07, 0.46, x, y + 0.44, z, seatMat);
  for (const sx of [-0.18, 0.18]) {
    for (const sz of [-0.18, 0.18]) {
      lod0.box(0.05, 0.42, 0.05, x + sx, y + 0.21, z + sz, legMat);
    }
  }
  const bx = Math.sin(rotY) * -0.2;
  const bz = Math.cos(rotY) * -0.2;
  const isX = Math.abs(Math.sin(rotY)) > 0.5;
  lod0.box(isX ? 0.06 : 0.44, 0.44, isX ? 0.44 : 0.06, x + bx, y + 0.68, z + bz, seatMat);
}

/**
 * Construit le rendu géométrique complet (LOD 0 ultra-détaillé + LOD 1 propre)
 * de la villa du joueur et de son extérieur.
 */
export function renderPlayerHouseMeshes(
  spec: BuildingSpec,
  lod0: Batch,
  lod1: Batch,
  mats: BuildingMaterials
): void {
  const w = spec.w;
  const d = spec.d;
  const h = HOUSE_FLOOR_HEIGHT * 2 + 0.6;
  const x = spec.x;
  const z = spec.z;
  const wallMat = mats.getWall(spec.color, spec.district, spec.archetype, 'plaster');
  const garageDoorFrameMat = hMat(0x2a3136, 0.45, 0.5);
  const darkMetal = hMat(0x252c31, 0.42, 0.68);
  const warmWood = mats.wood;
  const woodAccent = hMat(0x8e6442, 0.68, 0.08);
  const asphalt = hMat(0x31363a, 0.9, 0.04, true);
  const cobble = hMat(0x9a958b, 0.86, 0.04, true);
  const lawnMat = hMat(0x4f7d41, 0.94, 0.02, true);
  const roofSlate = hMat(0x2c343b, 0.64, 0.28);
  const fabric = hMat(0x3a4854, 0.88, 0.02);
  const cushion = hMat(0xd4a45a, 0.86, 0.02);

  // ── LOD 1 : Enveloppe lointaine cohérente ──
  lod1.box(w, HOUSE_FLOOR_HEIGHT * 2, d, x, HOUSE_FLOOR_HEIGHT, z, wallMat, 0, 0, true);
  lod1.box(w + 0.9, 0.35, d + 0.9, x, HOUSE_FLOOR_HEIGHT * 2 + 0.15, z, roofSlate);
  lod1.box(w * 0.72, 1.3, 0.12, x, 5.4, z + d / 2 + 0.08, mats.glass);
  lod1.box(PLAYER_HOUSE_LOT.garageDoorWidth, 2.8, 0.16, PLAYER_HOUSE_LOT.garageDoorCenter.x, 1.45, z + d / 2 + 0.08, garageDoorFrameMat);

  // ── 1. SOLS INTÉRIEURS PAR PIÈCE (RDC & 1er ÉTAGE) ──
  // Base générale du RDC
  lod0.box(w - 0.32, HOUSE_GROUND_Y, d - 0.32, x, HOUSE_GROUND_Y / 2, z, hMat(0x8b6e52, 0.74, 0.06), 0, 0, true);
  // Sols spécifiques par pièce RDC (y = 0.089, zéro Z-fighting)
  floorZone(lod0, 6.7, 17.2, 87.5, 0.089, 83.0, 0xcbc6bd, 0.46); // Hall carrelage pierre claire
  floorZone(lod0, 9.4, 8.6, 79.1, 0.089, 87.3, 0x997352, 0.72); // Salon parquet chaud
  floorZone(lod0, 9.4, 8.3, 79.1, 0.089, 78.6, 0xd4dbda, 0.34); // Cuisine carrelage gris clair
  floorZone(lod0, 9.4, 6.3, 95.8, 0.089, 77.6, 0x353b40, 0.55); // Arsenal dalle tactique foncée
  floorZone(lod0, 9.4, 10.4, 95.8, 0.089, 86.4, 0x4b5156, 0.52); // Garage résine époxy
  // Tapis de salon & entrée
  floorZone(lod0, 4.6, 3.6, 78.3, 0.104, 86.8, 0x324854, 0.94); // Tapis salon bleu pétrole
  floorZone(lod0, 2.2, 1.5, 87.5, 0.104, 90.4, 0x26292b, 0.95); // Paillasson hall

  // Marquages au sol des 2 places de parking du garage
  for (const bay of PLAYER_HOUSE_LOT.garageBays) {
    const lineMat = hMat(0xe5b842, 0.65, 0.05, true);
    lod0.box(0.09, 0.012, 4.9, bay.x - 1.35, 0.1, bay.z, lineMat);
    lod0.box(0.09, 0.012, 4.9, bay.x + 1.35, 0.1, bay.z, lineMat);
    lod0.box(2.78, 0.012, 0.09, bay.x, 0.1, bay.z - 2.45, lineMat);
  }

  // Revêtements 1er Étage (y = 3.609)
  floorZone(lod0, 8.9, 8.7, 78.8, HOUSE_UPPER_Y + 0.009, 87.3, 0x966e4e, 0.72); // Chambre principale parquet
  floorZone(lod0, 8.9, 8.2, 78.8, HOUSE_UPPER_Y + 0.009, 78.5, 0x8d694b, 0.74); // Chambre sport parquet
  floorZone(lod0, 8.8, 8.2, 96.0, HOUSE_UPPER_Y + 0.009, 78.5, 0xd9e4e6, 0.24); // Salle de bain marbre clair
  floorZone(lod0, 8.8, 8.7, 96.0, HOUSE_UPPER_Y + 0.009, 87.3, 0x3f434a, 0.9); // Dressing moquette anthracite
  floorZone(lod0, 7.6, 6.0, 87.5, HOUSE_UPPER_Y + 0.009, 88.5, 0x7a5b40, 0.7); // Bureau noyer
  floorZone(lod0, 3.8, 2.8, 76.8, HOUSE_UPPER_Y + 0.022, 86.8, 0x6b5c4f, 0.95); // Tapis chambre

  // ── 2. STRUCTURE, MURS, ESCALIER, TOITURE & VITRAGES ──
  const boxes = getPlayerHouseStructureBoxes();
  for (const b of boxes) {
    if (b.role === 'furniture' || b.collisionOnly) continue; // mobilier sculpté & colliders d'escalier rendus via specs dédiés !
    if (b.role === 'railing') {
      // Garde-corps architectural ouvert (main courante + plinthe + potelets fins entourant le vitrage)
      lod0.box(b.w, 0.075, b.d, b.x, b.y + b.h - 0.038, b.z, darkMetal);
      lod0.box(b.w, 0.055, b.d, b.x, b.y + 0.028, b.z, darkMetal);
      const alongX = b.w >= b.d;
      const span = alongX ? b.w : b.d;
      const postCount = Math.max(2, Math.round(span / 1.65) + 1);
      for (let i = 0; i < postCount; i++) {
        const frac = postCount === 1 ? 0 : i / (postCount - 1) - 0.5;
        const off = frac * Math.max(0.05, span - 0.08);
        const px = alongX ? b.x + off : b.x;
        const pz = alongX ? b.z : b.z + off;
        lod0.box(0.055, b.h - 0.06, 0.055, px, b.y + b.h / 2, pz, darkMetal);
      }
      continue;
    }
    let m: T.Material = wallMat;
    if (b.role === 'slab' || b.role === 'balcony') m = wallMat;
    else if (b.role === 'stair') m = warmWood;
    else if (b.role === 'roof') m = roofSlate;
    else if (b.role === 'fence') m = hMat(0x50585e, 0.7, 0.25);
    else if (b.role === 'int_wall') m = hMat(0xe8e2d7, 0.82, 0.03);
    lod0.box(b.w, b.h, b.d, b.x, b.y + b.h / 2, b.z, m, 0, 0, b.role !== 'fence');
  }

  // Panneaux de verre des garde-corps (trémie + balcon) parfaitement visibles sans Z-fighting
  lod0.box(0.028, 0.84, 7.04, 85.95, HOUSE_UPPER_Y + 0.48, 80.0, mats.glass);
  lod0.box(0.028, 0.84, 7.04, 89.05, HOUSE_UPPER_Y + 0.48, 80.0, mats.glass);
  lod0.box(3.04, 0.84, 0.028, 87.5, HOUSE_UPPER_Y + 0.48, 83.59, mats.glass);
  lod0.box(7.78, 0.84, 0.028, 87.5, HOUSE_UPPER_Y + 0.48, 93.55, mats.glass);

  // Encadrements et linteaux fins des baies vitrées (les panneaux de verre cassables sont rendus par GlassPanelSystem)
  for (const f of [0, 1] as const) {
    const headY = f * HOUSE_FLOOR_HEIGHT + 2.54;
    lod0.box(HOUSE_WIDTH - 1.5, 0.05, 0.1, HOUSE_CENTER_X, headY, 74.14, darkMetal);
    lod0.box(0.1, 0.05, HOUSE_DEPTH - 1.5, 74.14, headY, HOUSE_CENTER_Z, darkMetal);
    lod0.box(0.1, 0.05, HOUSE_DEPTH - 1.5, 100.86, headY, HOUSE_CENTER_Z, darkMetal);
  }
  lod0.box(5.4, 0.06, 0.12, 78.9, 2.54, 91.86, darkMetal);
  lod0.box(11.7, 0.05, 0.1, 80.55, HOUSE_UPPER_Y + 2.54, 91.86, darkMetal);
  lod0.box(11.7, 0.05, 0.1, 94.45, HOUSE_UPPER_Y + 2.54, 91.86, darkMetal);
  lod0.box(0.1, 2.52, 0.32, 86.43, HOUSE_UPPER_Y + 1.26, 91.86, garageDoorFrameMat);
  lod0.box(0.1, 2.52, 0.32, 88.57, HOUSE_UPPER_Y + 1.26, 91.86, garageDoorFrameMat);
  lod0.box(2.24, 0.12, 0.34, 87.5, HOUSE_UPPER_Y + 2.5, 91.86, garageDoorFrameMat);
  lod0.box(2.2, 0.04, 0.34, 87.5, HOUSE_UPPER_Y + 0.02, 91.86, darkMetal);

  // Encadrement creux de la porte d'entrée (montants + linteau + seuil) — laissant le passage ouvert aux battants vitrés
  lod0.box(0.14, 2.86, 0.36, 86.32, 1.43, 91.86, garageDoorFrameMat);
  lod0.box(0.14, 2.86, 0.36, 88.68, 1.43, 91.86, garageDoorFrameMat);
  lod0.box(2.5, 0.16, 0.36, 87.5, 2.84, 91.86, garageDoorFrameMat);
  lod0.box(2.4, 0.05, 0.44, 87.5, 0.06, 91.88, darkMetal);
  lod0.box(3.2, 0.22, 1.6, 87.5, 3.15, 92.65, woodAccent); // Auvent porche

  // Encadrement creux du garage 2 places + rails guides latéraux et plafond
  const gx = PLAYER_HOUSE_LOT.garageDoorCenter.x;
  const gHalfW = PLAYER_HOUSE_LOT.garageDoorWidth / 2;
  const gh = PLAYER_HOUSE_LOT.garageDoorHeight;
  lod0.box(0.18, gh, 0.36, gx - gHalfW - 0.05, gh / 2, 91.86, garageDoorFrameMat);
  lod0.box(0.18, gh, 0.36, gx + gHalfW + 0.05, gh / 2, 91.86, garageDoorFrameMat);
  lod0.box(PLAYER_HOUSE_LOT.garageDoorWidth + 0.28, 0.18, 0.38, gx, gh - 0.04, 91.86, garageDoorFrameMat);
  lod0.box(PLAYER_HOUSE_LOT.garageDoorWidth, 0.03, 0.34, gx, 0.075, 91.86, darkMetal);
  for (const sx of [-1, 1]) {
    lod0.box(0.06, gh - 0.15, 0.08, gx + sx * (gHalfW - 0.02), gh / 2, 91.68, darkMetal);
    lod0.box(0.06, 0.07, 3.6, gx + sx * (gHalfW - 0.02), 3.16, 89.8, darkMetal);
  }
  // Panneau de toit débordant + panneaux solaires + verrière au-dessus de l'escalier
  lod0.box(HOUSE_WIDTH + 1.1, 0.24, HOUSE_DEPTH + 1.1, HOUSE_CENTER_X, h - 0.15, HOUSE_CENTER_Z, mats.trim);
  for (const sx of [78.0, 82.0, 93.0, 97.0]) {
    lod0.box(3.2, 0.12, 2.2, sx, h + 0.08, 79.0, hMat(0x1b334f, 0.2, 0.72), 0);
  }
  lod0.box(3.2, 0.18, 4.6, 87.5, h + 0.04, 80.0, mats.storefrontGlass); // Verrière centrale
  // Panneau plaque d'adresse & détails architecturaux façade (soubassement pierre, bandeau d'étage, descentes pluviales, appliques porche)
  const stoneTrim = hMat(0x565c60, 0.78, 0.14);
  const zincPipe = hMat(0x40494f, 0.36, 0.72);
  lod0.box(1.1, 0.34, 0.06, 89.8, 2.35, 92.04, darkMetal);
  lod0.box(0.95, 0.22, 0.02, 89.8, 2.35, 92.07, mats.getAccent(0x63f0c8, 1.3));
  // Soubassement pierre périphérique
  lod0.box(HOUSE_WIDTH + 0.08, 0.44, 0.08, HOUSE_CENTER_X, 0.24, 73.96, stoneTrim);
  lod0.box(0.08, 0.44, HOUSE_DEPTH + 0.08, 73.96, 0.24, HOUSE_CENTER_Z, stoneTrim);
  lod0.box(0.08, 0.44, HOUSE_DEPTH + 0.08, 101.04, 0.24, HOUSE_CENTER_Z, stoneTrim);
  lod0.box(12.2, 0.44, 0.08, 80.1, 0.24, 92.04, stoneTrim);
  lod0.box(3.2, 0.44, 0.08, 90.35, 0.24, 92.04, stoneTrim);
  // Bandeau d'étage ceinturant & appuis de fenêtres pierre saillants.
  // 4 bandes périphériques fines (et NON un pavé plein) : un bandeau plein couvrirait
  // toute l'emprise à y ≈ 3,48 m et scellerait la trémie d'escalier (dalle grise).
  const bandY = HOUSE_FLOOR_HEIGHT - 0.12;
  const hx0 = x - w / 2;
  const hx1 = x + w / 2;
  const hz0 = z - d / 2;
  const hz1 = z + d / 2;
  lod0.box(w + 0.18, 0.14, 0.2, x, bandY, hz0, stoneTrim);
  lod0.box(w + 0.18, 0.14, 0.2, x, bandY, hz1, stoneTrim);
  lod0.box(0.2, 0.14, d + 0.18, hx0, bandY, z, stoneTrim);
  lod0.box(0.2, 0.14, d + 0.18, hx1, bandY, z, stoneTrim);
  for (const f of [0, 1] as const) {
    const sillY = f * HOUSE_FLOOR_HEIGHT + 0.96;
    lod0.box(HOUSE_WIDTH - 0.8, 0.07, 0.18, HOUSE_CENTER_X, sillY, 73.94, stoneTrim);
    lod0.box(0.18, 0.07, HOUSE_DEPTH - 0.8, 73.94, sillY, HOUSE_CENTER_Z, stoneTrim);
    lod0.box(0.18, 0.07, HOUSE_DEPTH - 0.8, 101.06, sillY, HOUSE_CENTER_Z, stoneTrim);
  }
  lod0.box(5.6, 0.08, 0.2, 78.9, 0.96, 92.06, stoneTrim);
  // Gouttières & descentes d'eaux pluviales aux 4 angles
  lod0.box(HOUSE_WIDTH + 0.9, 0.09, 0.1, HOUSE_CENTER_X, h - 0.28, 73.44, zincPipe);
  lod0.box(HOUSE_WIDTH + 0.9, 0.09, 0.1, HOUSE_CENTER_X, h - 0.28, 92.56, zincPipe);
  for (const [dx, dz] of [
    [74.08, 73.92],
    [100.92, 73.92],
    [74.08, 92.08],
    [100.92, 92.08],
  ] as const) {
    lod0.cylinder(0.048, h - 0.2, dx, (h - 0.2) / 2, dz, zincPipe, 0, 0, 8);
  }
  // Appliques murales extérieures émissives & paillasson tressé devant l'entrée
  const porchGlow = mats.getAccent(0xffd28a, 1.35);
  for (const sx of [85.95, 89.05, 76.2, 81.6]) {
    lod0.box(0.14, 0.28, 0.1, sx, 2.1, 92.05, darkMetal);
    lod0.box(0.1, 0.2, 0.04, sx, 2.1, 92.11, porchGlow);
  }
  floorZone(lod0, 1.48, 0.82, 87.5, 0.072, 92.55, 0x7c5a38, 0.95);
  // Rail moteur & bloc de motorisation au plafond du garage
  lod0.box(0.12, 0.06, 4.4, gx, 3.24, 88.6, darkMetal);
  lod0.box(0.42, 0.18, 0.56, gx, 3.18, 86.4, garageDoorFrameMat);

  // ── 3. EXTÉRIEUR : ALLÉE CARROSSABLE, JARDIN, BOÎTE AUX LETTRES, VÉGÉTATION ──
  const dw = PLAYER_HOUSE_LOT.driveway;
  // Allée principale (y = 0.045 au niveau trottoir, raccorde garage z=92 -> bord route z=115)
  lod0.box(dw.w, 0.06, dw.d, dw.x, 0.026, dw.z, asphalt);
  // Bordures pierre latérales de l'allée (légèrement biseautées hors passage)
  lod0.box(0.24, 0.08, dw.d - 2.6, dw.minX - 0.12, 0.04, dw.z - 1.3, cobble);
  lod0.box(0.24, 0.08, dw.d - 2.6, dw.maxX + 0.12, 0.04, dw.z - 1.3, cobble);

  // Pelouses vertes sur toute la propriété (hors allée et terrasse)
  lod0.box(21.0, 0.04, 19.6, 81.4, 0.02, 102.0, lawnMat); // Pelouse devant maison Ouest/Centre
  lod0.box(8.8, 0.04, 19.6, 104.5, 0.02, 102.0, lawnMat); // Pelouse Est garage
  lod0.box(7.8, 0.04, 37.0, 105.0, 0.02, 89.6, lawnMat); // Bande jardin Est
  lod0.box(3.2, 0.04, 38.0, 72.4, 0.02, 90.0, lawnMat); // Bande jardin Ouest

  // Chemin piéton en dalles vers la porte d'entrée + porche
  for (let i = 0; i < 12; i++) {
    lod0.box(2.1, 0.06, 1.25, 87.5, 0.032, 93.0 + i * 1.65, cobble);
  }
  // Terrasse bois Ouest avec pergola, parasol & mobilier de jardin
  const pt = PLAYER_HOUSE_LOT.patio;
  lod0.box(pt.w, 0.09, pt.d, pt.x, 0.045, pt.z, warmWood);
  lod0.box(2.8, 0.06, 1.6, 78.6, 0.76, 96.4, woodAccent); // Table extérieure
  addChair(lod0, 77.7, 0.08, 95.3, 0, 0xd8d2c7);
  addChair(lod0, 79.5, 0.08, 95.3, 0, 0xd8d2c7);
  addChair(lod0, 77.7, 0.08, 97.5, Math.PI, 0xd8d2c7);
  addChair(lod0, 79.5, 0.08, 97.5, Math.PI, 0xd8d2c7);
  // Parasol design près du patio + bains de soleil
  lod0.cylinder(0.04, 2.35, 74.9, 1.22, 99.6, darkMetal);
  lod0.cylinder(0.28, 0.08, 74.9, 0.1, 99.6, cobble);
  lod0.cylinder(1.55, 0.22, 74.9, 2.42, 99.6, hMat(0xe8dfc8, 0.85), 0, 0, 8);
  for (const lz of [102.0, 103.6]) {
    lod0.box(1.9, 0.14, 0.76, 75.3, 0.26, lz, hMat(0xf0ece4, 0.8));
    lod0.box(0.55, 0.34, 0.72, 74.5, 0.42, lz, cushion, 0.32);
  }
  // Poteaux pergola extérieure + traverses hautes
  for (const px of [pt.x - pt.w / 2 + 0.2, pt.x + pt.w / 2 - 0.2]) {
    lod0.box(0.18, 2.8, 0.18, px, 1.45, pt.z + pt.d / 2 - 0.2, darkMetal);
  }
  lod0.box(pt.w, 0.12, 0.18, pt.x, 2.82, pt.z + pt.d / 2 - 0.2, woodAccent);
  for (let b = 0; b < 5; b++) {
    lod0.box(0.1, 0.1, pt.d, pt.x - 3.0 + b * 1.5, 2.86, pt.z, woodAccent);
  }

  // Jacuzzi / Spa extérieur chauffé dans le jardin Est (eau turquoise lumineuse & margelle cèdre)
  lod0.box(3.2, 0.82, 3.2, 105.2, 0.42, 97.8, woodAccent);
  lod0.box(2.7, 0.18, 2.7, 105.2, 0.74, 97.8, mats.getAccent(0x45d6e8, 0.85));
  lod0.box(0.45, 0.32, 0.75, 103.3, 0.18, 97.8, warmWood); // Marche d'accès spa

  // Balcon du 1er Étage : transats latéraux & jardinières fleuries (laisse le couloir central libre)
  for (const side of [-1, 1]) {
    const bx = 87.5 + side * 3.0;
    lod0.box(1.2, 0.22, 0.92, bx, HOUSE_UPPER_Y + 0.18, 92.68, hMat(0xf0ece4, 0.8));
    lod0.box(0.42, 0.34, 0.88, bx + side * 0.4, HOUSE_UPPER_Y + 0.38, 92.68, cushion);
    lod0.box(0.7, 0.32, 0.34, bx - side * 1.1, HOUSE_UPPER_Y + 0.22, 93.25, hMat(0xb56d49, 0.85));
    lod0.box(0.58, 0.24, 0.26, bx - side * 1.1, HOUSE_UPPER_Y + 0.44, 93.25, hMat(0x41733b, 0.9));
  }

  // Boîte aux lettres architecturale devant l'allée (à l'Ouest de l'entrée voiture)
  const mb = PLAYER_HOUSE_LOT.mailbox;
  lod0.box(0.46, 1.05, 0.46, mb.x, 0.525, mb.z, cobble);
  lod0.box(0.38, 0.34, 0.52, mb.x, 1.18, mb.z, hMat(0x28363e, 0.4, 0.7));
  lod0.box(0.42, 0.05, 0.54, mb.x, 1.36, mb.z, darkMetal);

  // Végétation extérieure luxuriante (haies taillées, massifs colorés, arbres du jardin)
  const hedgeMat = hMat(0x355c31, 0.9, 0.02);
  const hedgePositions: [number, number, number, number][] = [
    [78.2, 111.0, 13.5, 0.75],
    [104.6, 111.0, 7.6, 0.75],
    [72.2, 92.0, 0.85, 36.0],
    [107.8, 92.0, 0.85, 36.0],
    [90.0, 72.3, 34.0, 0.85],
    [82.2, 92.6, 4.2, 0.75], // massif façade Ouest
  ];
  for (const [hx, hz, hw, hd] of hedgePositions) {
    lod0.box(hw, 0.78, hd, hx, 0.4, hz, hedgeMat);
  }
  // Fleurs multicolores le long de l'entrée & terrasse
  const flowerColors = [0xe86484, 0xf2b544, 0x9b72cf, 0xf08a5d, 0xffffff];
  for (let i = 0; i < 10; i++) {
    const fx = i < 5 ? 85.4 : 89.6;
    const fz = 94.2 + (i % 5) * 3.1;
    lod0.box(0.48, 0.28, 0.48, fx, 0.16, fz, hMat(0x3c6936, 0.9));
    lod0.box(0.28, 0.18, 0.28, fx, 0.32, fz, hMat(flowerColors[i % flowerColors.length], 0.7));
  }
  // Arbres d'ornement aux 4 coins dégagés du jardin
  const gardenTrees: [number, number, number][] = [
    [73.2, 108.5, 1.15],
    [106.4, 108.2, 1.2],
    [105.8, 76.0, 1.25],
    [73.4, 75.5, 1.1],
    [105.8, 94.0, 1.0],
  ];
  for (const [tx, tz, sc] of gardenTrees) {
    lod0.cylinder(0.18 * sc, 2.2 * sc, tx, 1.1 * sc, tz, hMat(0x634832, 0.88));
    lod0.box(2.1 * sc, 2.0 * sc, 2.1 * sc, tx, 2.7 * sc, tz, hMat(0x41733b, 0.9), 0.3);
    lod0.box(1.55 * sc, 1.6 * sc, 1.55 * sc, tx, 3.7 * sc, tz, hMat(0x548a4a, 0.9), 0.9);
  }

  // ── 4. MOBILIER INTÉRIEUR RICHE ("MAISON HABITÉE") ──
  // 4.0 HALL & ESCALIER (console, miroir doré opaque, rampe inox/bois + vitrage trempé fermé le long des marches)
  lod0.box(0.54, 0.84, 1.52, 84.48, 0.5, 90.7, woodAccent); // Console d'entrée
  addWallMirror(lod0, 84.18, 1.68, 90.7, 1.15, 0.96, Math.PI / 2, 0xc49a4c);
  addDecorPlant(lod0, 90.35, 0.09, 91.0, 0xc77d58, 1.05);
  // Tableau sur cloison pleine Est du Hall (entre portes Arsenal et Garage, jamais devant la baie vitrée Nord)
  addFramedArt(lod0, 90.84, 2.05, 81.4, 2.0, 1.15, -Math.PI / 2, 0x3b7a8c);
  // Mains courantes d'escalier des deux côtés de la volée centrale [z=83.4 -> 76.4] + garde-corps vitré fermé
  for (const side of getPlayerHouseStairRailingSpec()) {
    const { rail, posts } = side;
    lod0.box(rail.w, rail.h, rail.d, rail.x, rail.y, rail.z, woodAccent, 0, 0, false, rail.rx);
    // Panneau vitré trempé incliné reliant les marches au dessous de la main courante
    lod0.box(0.026, 0.82, rail.d - 0.16, rail.x, rail.y - 0.45, rail.z, mats.glass, 0, 0, false, rail.rx);
    for (const post of posts) {
      lod0.box(post.w, post.h, post.d, post.x, post.y, post.z, darkMetal);
    }
    // Traverse haute de raccord vers la trémie latérale [85.95 / 89.05]
    const tremiX = side.x < HOUSE_CENTER_X ? 85.95 : 89.05;
    const capX = (side.x + tremiX) / 2;
    const capW = Math.abs(side.x - tremiX) + 0.06;
    lod0.box(capW, 0.06, 0.06, capX, HOUSE_UPPER_Y + 0.92, 76.42, darkMetal);
    lod0.box(capW - 0.04, 0.84, 0.026, capX, HOUSE_UPPER_Y + 0.48, 76.42, mats.glass);
  }

  // 4.1 SALON (RDC SO) : canapé L à accoudoirs et pieds bois, table basse chanfreinée, meuble TV + cloison média + barre de son & enceintes Hi-Fi
  lod0.box(4.2, 0.45, 1.15, 77.3, 0.3, 88.8, fabric); // Assise canapé
  lod0.box(4.2, 0.46, 0.26, 77.3, 0.68, 89.25, fabric); // Dossier
  lod0.box(0.24, 0.36, 1.18, 79.42, 0.5, 88.8, fabric); // Accoudoir droit canapé
  lod0.box(1.15, 0.36, 0.22, 75.75, 0.5, 85.16, fabric); // Accoudoir bout méridienne
  lod0.box(1.1, 0.45, 3.0, 75.75, 0.3, 86.7, fabric); // Méridienne L
  for (const [fx, fz] of [[75.3, 85.3], [79.2, 89.2], [75.3, 89.2]] as const) {
    lod0.cylinder(0.035, 0.12, fx, 0.06, fz, woodAccent, 0, 0, 8);
  }
  lod0.box(0.45, 0.26, 0.32, 76.4, 0.62, 88.85, cushion);
  lod0.box(0.45, 0.26, 0.32, 78.6, 0.62, 88.85, cushion);
  lod0.box(2.2, 0.08, 1.35, 78.3, 0.48, 86.5, woodAccent); // Table basse
  lod0.box(2.08, 0.03, 1.24, 78.3, 0.43, 86.5, hMat(0x6d4a2d, 0.68, 0.08)); // Chanfrein sous plateau
  lod0.box(0.08, 0.4, 0.08, 77.3, 0.24, 85.95, darkMetal);
  lod0.box(0.08, 0.4, 0.08, 79.3, 0.24, 85.95, darkMetal);
  lod0.box(0.08, 0.4, 0.08, 77.3, 0.24, 87.05, darkMetal);
  lod0.box(0.08, 0.4, 0.08, 79.3, 0.24, 87.05, darkMetal);
  lod0.box(3.8, 0.56, 0.72, 78.3, 0.36, 83.62, hMat(0x282d32, 0.5, 0.3)); // Meuble TV
  // Cloison média basse + support vertical ancrant solidement le téléviseur au meuble (aucun écran flottant)
  lod0.box(3.25, 1.92, 0.14, 78.3, 1.6, 83.32, hMat(0x2b3136, 0.62, 0.18));
  lod0.box(3.3, 0.06, 0.18, 78.3, 2.57, 83.32, woodAccent);
  lod0.box(0.24, 1.02, 0.1, 78.3, 1.14, 83.4, darkMetal);
  lod0.box(1.42, 0.08, 0.14, 78.3, 0.68, 83.68, hMat(0x14181b, 0.3, 0.65)); // Barre de son sous TV
  lod0.box(2.55, 1.42, 0.09, 78.3, 1.65, 83.43, hMat(0x111518, 0.2, 0.6)); // Cadre TV mural fixée sur cloison média
  // Colonnes Hi-Fi flanquant le téléviseur + ampli central
  for (const sx of [76.0, 80.6]) {
    lod0.box(0.38, 1.15, 0.42, sx, 0.66, 83.55, hMat(0x1c2024, 0.4, 0.55));
    lod0.cylinder(0.12, 0.04, sx, 0.88, 83.77, darkMetal, 0, Math.PI / 2, 10);
    lod0.cylinder(0.08, 0.04, sx, 0.55, 83.77, darkMetal, 0, Math.PI / 2, 10);
  }
  lod0.box(0.65, 0.14, 0.44, 78.3, 0.72, 83.62, hMat(0x20252a, 0.35, 0.75)); // Ampli Hi-Fi
  lod0.box(0.28, 0.04, 0.02, 78.3, 0.73, 83.85, mats.getAccent(0x47d7f0, 1.3));
  addDecorPlant(lod0, 75.2, 0.09, 89.6, 0xc77d58, 1.15);
  addFramedArt(lod0, 74.32, 2.0, 87.0, 1.8, 1.1, Math.PI / 2, 0x3b7a8c);
  // Bibliothèque Salon garnie de livres colorés
  lod0.box(0.65, 2.0, 1.4, 74.72, 1.08, 84.3, woodAccent);
  for (let sh = 0; sh < 4; sh++) {
    const sy = 0.45 + sh * 0.44;
    lod0.box(0.45, 0.24, 1.1, 74.78, sy, 84.3, hMat([0xb84a39, 0x386a8c, 0xd4a342, 0x4b7d54][sh], 0.7));
  }

  // 4.2 CUISINE ÉQUIPÉE (RDC NO)
  const cabinetMat = hMat(0xf0ece4, 0.45, 0.1);
  const graniteMat = hMat(0x2d3236, 0.25, 0.3);
  const inoxMat = hMat(0xadb8bd, 0.25, 0.85);
  lod0.box(7.2, 0.86, 0.98, 78.0, 0.51, 74.88, cabinetMat); // Meubles bas Nord
  lod0.box(7.25, 0.07, 1.04, 78.0, 0.96, 74.88, graniteMat); // Plan granit
  lod0.box(7.1, 0.68, 0.04, 78.0, 1.34, 74.38, hMat(0xe2e8ea, 0.26, 0.14)); // Crédence murale carrelée
  lod0.box(4.4, 0.72, 0.52, 76.8, 2.25, 74.65, cabinetMat); // Meubles hauts
  lod0.box(1.1, 0.05, 0.75, 76.2, 1.0, 74.88, inoxMat); // Évier
  lod0.box(0.84, 0.02, 0.52, 76.2, 0.99, 74.88, hMat(0x7c868b, 0.2, 0.9)); // Bac inox
  lod0.box(0.04, 0.32, 0.04, 76.2, 1.15, 74.58, inoxMat); // Col de cygne vertical
  lod0.box(0.04, 0.04, 0.18, 76.2, 1.31, 74.66, inoxMat); // Bec robinet
  lod0.box(1.15, 0.04, 0.72, 79.4, 1.0, 74.88, hMat(0x14171a, 0.15, 0.5)); // Plaque induction
  for (const [fx, fz] of [[-0.28, -0.14], [0.28, -0.14], [-0.28, 0.14], [0.28, 0.14]] as const) {
    lod0.cylinder(0.13, 0.008, 79.4 + fx, 1.024, 74.88 + fz, mats.getAccent(0xe85a3a, 0.35), 0, 0, 10);
  }
  lod0.box(1.2, 0.52, 0.64, 79.4, 2.48, 74.75, inoxMat); // Hotte aspirante
  lod0.box(0.32, 0.85, 0.32, 79.4, 3.12, 74.68, inoxMat); // Conduit cheminée hotte
  lod0.box(1.25, 2.08, 0.98, 82.45, 1.12, 74.88, inoxMat); // Grand Frigo américain
  lod0.box(0.05, 1.1, 0.06, 82.38, 1.25, 75.4, darkMetal);
  lod0.box(0.05, 1.1, 0.06, 82.54, 1.25, 75.4, darkMetal);
  // Cafetière sur plan + îlot central + tabourets + table repas
  lod0.box(0.36, 0.42, 0.34, 77.7, 1.2, 74.85, darkMetal);
  lod0.box(0.24, 0.12, 0.24, 77.7, 1.1, 74.98, mats.getAccent(0xff923d, 0.9));
  lod0.box(3.6, 0.84, 1.38, 78.4, 0.5, 78.3, cabinetMat);
  lod0.box(3.7, 0.08, 1.46, 78.4, 0.94, 78.3, graniteMat);
  for (const sx of [77.3, 78.4, 79.5]) {
    lod0.cylinder(0.2, 0.66, sx, 0.41, 79.28, darkMetal);
    lod0.cylinder(0.22, 0.08, sx, 0.75, 79.28, woodAccent);
  }
  lod0.box(2.8, 0.08, 1.6, 76.8, 0.78, 81.2, woodAccent); // Table salle à manger
  addChair(lod0, 76.1, 0.08, 80.1, 0, 0x5c4738);
  addChair(lod0, 77.5, 0.08, 80.1, 0, 0x5c4738);
  addChair(lod0, 76.1, 0.08, 82.3, Math.PI, 0x5c4738);
  addChair(lod0, 77.5, 0.08, 82.3, Math.PI, 0x5c4738);

  // 4.3 ARSENAL SÉCURISÉ (RDC NE)
  lod0.box(4.8, 0.92, 0.86, 95.0, 0.54, 74.85, darkMetal); // Établi armurerie
  lod0.box(4.9, 0.07, 0.92, 95.0, 1.02, 74.85, hMat(0x705136, 0.6, 0.15)); // Plateau bois épais
  lod0.box(1.75, 1.85, 0.96, 99.3, 1.0, 74.9, hMat(0x1f252a, 0.4, 0.75)); // Coffre fort blindé
  lod0.box(0.22, 0.22, 0.04, 99.0, 1.32, 75.4, mats.getAccent(0x46e8c8, 1.6)); // Clavier coffre
  // Râteliers Est avec silhouettes d'armes éclairées
  lod0.box(0.45, 2.05, 4.0, 100.1, 1.1, 78.2, hMat(0x282f36, 0.45, 0.7));
  for (let g = 0; g < 4; g++) {
    const gz = 76.8 + g * 0.9;
    lod0.box(0.12, 0.95, 0.28, 99.78, 1.25, gz, hMat(0x171a1d, 0.35, 0.85));
    lod0.box(0.06, 0.25, 0.12, 99.72, 1.55, gz, mats.getAccent(0xff8e3d, 1.2));
  }
  // Cible d'entraînement murale
  lod0.box(0.12, 1.2, 0.85, 91.22, 1.55, 75.4, hMat(0xe8e2d3, 0.8));
  lod0.box(0.14, 0.42, 0.42, 91.25, 1.65, 75.4, hMat(0xc93b32, 0.75));

  // 4.4 GARAGE (RDC SE) : établi, panneau perforé à outils, compresseur, extincteur, pneus, servante rouge
  lod0.box(5.8, 0.92, 0.86, 95.3, 0.54, 81.65, darkMetal);
  lod0.box(5.9, 0.07, 0.9, 95.3, 1.02, 81.65, woodAccent);
  // Panneau perforé mural avec outils chromés au-dessus de l'établi
  lod0.box(4.6, 1.15, 0.05, 95.3, 1.82, 81.16, hMat(0x2a353d, 0.55, 0.45));
  for (let tl = 0; tl < 6; tl++) {
    lod0.box(0.08, 0.48, 0.04, 93.4 + tl * 0.72, 1.84, 81.21, inoxMat);
  }
  // Compresseur d'air & extincteur mural
  lod0.cylinder(0.24, 0.95, 92.1, 0.34, 81.65, hMat(0x26658c, 0.38, 0.55), 0, Math.PI / 2, 12);
  lod0.cylinder(0.09, 0.46, 91.22, 1.35, 89.2, hMat(0xd42c24, 0.35, 0.4));
  lod0.box(1.25, 1.35, 0.65, 99.7, 0.76, 82.0, hMat(0xb8352c, 0.4, 0.55)); // Servante rouge
  for (let t = 0; t < 3; t++) {
    lod0.cylinder(0.36, 0.24, 91.65, 0.22 + t * 0.25, 89.8, hMat(0x1d2023, 0.88, 0.05));
  }

  // 4.5 BUREAU + BALCON (1er ÉTAGE CENTRE-SUD)
  lod0.box(1.9, 0.08, 3.4, 84.95, HOUSE_UPPER_Y + 0.76, 88.7, woodAccent); // Bureau PC
  lod0.box(0.12, 0.72, 3.2, 84.15, HOUSE_UPPER_Y + 0.38, 88.7, darkMetal);
  // Dual/Triple écrans PC lumineux avec pieds sur plateau et cadres complets + Tour PC vitrée LED + clavier
  lod0.box(0.08, 0.52, 0.92, 84.35, HOUSE_UPPER_Y + 1.12, 88.7, darkMetal);
  lod0.box(0.05, 0.44, 0.84, 84.41, HOUSE_UPPER_Y + 1.12, 88.7, mats.getAccent(0x47d7f0, 1.4));
  lod0.box(0.24, 0.03, 0.26, 84.42, HOUSE_UPPER_Y + 0.815, 88.7, darkMetal); // Socle écran principal
  lod0.box(0.05, 0.16, 0.07, 84.35, HOUSE_UPPER_Y + 0.88, 88.7, darkMetal); // Bras écran principal
  lod0.box(0.07, 0.48, 0.6, 84.42, HOUSE_UPPER_Y + 1.08, 87.85, darkMetal); // Châssis écran secondaire
  lod0.box(0.03, 0.41, 0.53, 84.46, HOUSE_UPPER_Y + 1.08, 87.85, mats.getAccent(0x5ef0a8, 1.1));
  lod0.box(0.2, 0.03, 0.22, 84.46, HOUSE_UPPER_Y + 0.815, 87.85, darkMetal); // Socle écran secondaire
  lod0.box(0.05, 0.14, 0.06, 84.42, HOUSE_UPPER_Y + 0.87, 87.85, darkMetal); // Bras écran secondaire
  lod0.box(0.46, 0.48, 0.24, 84.55, HOUSE_UPPER_Y + 1.02, 87.2, darkMetal);
  lod0.box(0.03, 0.36, 0.16, 84.79, HOUSE_UPPER_Y + 1.02, 87.2, mats.getAccent(0x52e6c8, 1.5));
  lod0.box(0.2, 0.025, 0.52, 84.95, HOUSE_UPPER_Y + 0.81, 88.7, darkMetal);
  addChair(lod0, 85.8, HOUSE_UPPER_Y, 88.7, -Math.PI / 2, 0x24282c);
  // Bibliothèque bureau + tableau posé sur le pan de mur plein Est de l'entrée Bureau (hors ouverture de porte)
  lod0.box(0.55, 2.0, 2.4, 90.85, HOUSE_UPPER_Y + 1.0, 88.4, woodAccent);
  lod0.box(0.75, 0.88, 1.3, 90.75, HOUSE_UPPER_Y + 0.44, 90.5, darkMetal);
  addFramedArt(lod0, 90.08, HOUSE_UPPER_Y + 1.9, 86.78, 1.5, 0.92, 0, 0x52889c);

  // 4.6 CHAMBRE PRINCIPALE (1er ÉTAGE SO)
  lod0.box(2.75, 0.48, 2.7, 76.8, HOUSE_UPPER_Y + 0.24, 86.8, woodAccent); // Sommier
  lod0.box(2.5, 0.24, 2.45, 76.8, HOUSE_UPPER_Y + 0.56, 86.8, hMat(0xebe6dc, 0.85)); // Matelas/couette
  lod0.box(0.75, 0.16, 0.85, 75.7, HOUSE_UPPER_Y + 0.72, 86.1, hMat(0xf5f5f5, 0.9)); // Oreillers
  lod0.box(0.75, 0.16, 0.85, 75.7, HOUSE_UPPER_Y + 0.72, 87.5, hMat(0xf5f5f5, 0.9));
  lod0.box(0.18, 1.18, 2.8, 74.55, HOUSE_UPPER_Y + 0.62, 86.8, hMat(0x3a2e25, 0.7)); // Tête de lit
  for (const cz of [85.1, 88.7]) {
    lod0.box(0.65, 0.56, 0.65, 74.85, HOUSE_UPPER_Y + 0.28, cz, woodAccent);
    lod0.cylinder(0.16, 0.24, 74.85, HOUSE_UPPER_Y + 0.72, cz, hMat(0xf5dfb6, 0.6)); // Abat-jour
  }
  lod0.box(2.3, 0.92, 0.75, 80.8, HOUSE_UPPER_Y + 0.46, 91.05, woodAccent); // Commode
  addFramedArt(lod0, 74.32, HOUSE_UPPER_Y + 1.95, 86.8, 1.9, 1.0, Math.PI / 2, 0xc78952);

  // 4.7 CHAMBRE SPORT / DÉTENTE (1er ÉTAGE NO)
  lod0.box(2.15, 0.46, 2.25, 75.7, HOUSE_UPPER_Y + 0.23, 75.7, hMat(0x465a6e, 0.85)); // Lit simple
  lod0.box(2.6, 0.08, 0.86, 80.0, HOUSE_UPPER_Y + 0.74, 74.95, woodAccent); // Petit bureau
  addChair(lod0, 80.0, HOUSE_UPPER_Y, 75.8, Math.PI, 0x3b4752);
  lod0.box(0.72, 0.84, 2.7, 74.9, HOUSE_UPPER_Y + 0.42, 80.0, darkMetal); // Rack haltères
  lod0.box(1.9, 0.025, 0.85, 77.6, HOUSE_UPPER_Y + 0.022, 80.0, hMat(0x2f8799, 0.85)); // Tapis de sport

  // 4.8 SALLE DE BAIN COMPLÈTE (1er ÉTAGE NE) : meuble double vasque & grand miroir opaque sur cloison pleine Sud
  const porcelain = hMat(0xf4f8fa, 0.18, 0.12);
  lod0.box(3.5, 0.84, 0.72, 95.6, HOUSE_UPPER_Y + 0.42, 82.26, cabinetMat); // Meuble double vasque Sud
  lod0.box(1.0, 0.14, 0.55, 94.65, HOUSE_UPPER_Y + 0.86, 82.26, porcelain);
  lod0.box(1.0, 0.14, 0.55, 96.55, HOUSE_UPPER_Y + 0.86, 82.26, porcelain);
  addWallMirror(lod0, 95.6, HOUSE_UPPER_Y + 1.65, 82.62, 3.1, 1.05, Math.PI, 0x2a241f); // Grand miroir opaque sur cloison Sud
  lod0.box(1.95, 0.6, 2.55, 99.45, HOUSE_UPPER_Y + 0.3, 76.2, porcelain); // Baignoire
  lod0.box(1.65, 0.34, 2.15, 99.45, HOUSE_UPPER_Y + 0.46, 76.2, hMat(0x74c7e3, 0.12, 0.2)); // Eau calme claire
  // Douche à l'italienne vitrée
  lod0.box(2.05, 0.06, 2.15, 99.45, HOUSE_UPPER_Y + 0.035, 80.3, hMat(0x9fb5ba, 0.25));
  lod0.box(0.06, 2.15, 2.15, 98.45, HOUSE_UPPER_Y + 1.08, 80.3, mats.glass);
  lod0.box(0.24, 0.06, 0.24, 99.55, HOUSE_UPPER_Y + 2.22, 80.3, inoxMat); // Pommeau pluie
  // WC & sèche-serviettes
  lod0.box(0.56, 0.42, 0.68, 92.85, HOUSE_UPPER_Y + 0.21, 80.6, porcelain);
  lod0.box(0.56, 0.52, 0.24, 92.6, HOUSE_UPPER_Y + 0.64, 80.6, porcelain);

  // 4.9 DRESSING / BOUTIQUE PERSONNELLE (1er ÉTAGE SE)
  lod0.box(2.8, 0.9, 1.45, 96.1, HOUSE_UPPER_Y + 0.45, 87.0, hMat(0xd4cec4, 0.5, 0.15)); // Îlot accessoire
  lod0.box(2.7, 0.16, 1.35, 96.1, HOUSE_UPPER_Y + 0.94, 87.0, mats.storefrontGlass);
  // Portants remplis de vêtements colorés sur mur Est
  lod0.box(0.85, 2.1, 6.6, 99.95, HOUSE_UPPER_Y + 1.05, 87.2, darkMetal);
  const clothColors = [0x26323d, 0x8f3a2e, 0xd4c4a8, 0x3b6951, 0x202226, 0x466b8a];
  for (let c = 0; c < 12; c++) {
    lod0.box(0.42, 0.92, 0.14, 99.85, HOUSE_UPPER_Y + 1.45, 84.4 + c * 0.48, hMat(clothColors[c % clothColors.length], 0.82));
  }
  // Mannequin piédestal dans le Dressing
  lod0.cylinder(0.45, 0.18, 94.0, HOUSE_UPPER_Y + 0.09, 90.4, darkMetal);
  lod0.box(0.42, 0.72, 0.26, 94.0, HOUSE_UPPER_Y + 1.15, 90.4, hMat(0x28363e, 0.7));
  lod0.box(0.32, 0.64, 0.16, 94.0, HOUSE_UPPER_Y + 0.56, 90.4, darkMetal);
  lod0.box(0.24, 0.26, 0.24, 94.0, HOUSE_UPPER_Y + 1.66, 90.4, hMat(0xd6a558, 0.4, 0.4));
  // Grand miroir opaque du Dressing fixé sur cloison pleine Nord (fenêtre Sud dégagée)
  addWallMirror(lod0, 96.1, HOUSE_UPPER_Y + 1.15, 82.97, 1.8, 2.1, 0, 0x2a241f);
}

export interface PlayerHouseVisualState {
  lights: Readonly<Record<HouseRoomId, boolean>>;
  garageDoorOpen: boolean;
  hasUnreadMail: boolean;
  tvOn: boolean;
  pcOn: boolean;
  nightFactor: number;
}

const ROOM_LIGHT_COLORS: Readonly<Record<HouseRoomId, number>> = {
  entree: 0xffe4b8,
  salon: 0xffd79e,
  cuisine: 0xfff3de,
  arsenal: 0xdceeff,
  garage: 0xeaf4ff,
  bureau: 0xffe6bd,
  chambre: 0xffcf94,
  chambre_sport: 0xe6f2ff,
  salle_de_bain: 0xe6f9ff,
  dressing: 0xfff0d4,
  exterieur: 0xffcb78,
};

const POINT_LIGHT_POOL_SIZE = 6;

/**
 * Groupe Three.js dynamique pour la porte de garage motorisée, les lumières
 * intérieures pièce par pièce (pool localisé + luminaires et interrupteurs 3D),
 * le fanion de boîte aux lettres, les écrans et les objets physiques.
 */
export class PlayerHouseDynamicRig {
  readonly root = new T.Group();
  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];

  private readonly garageDoorGroup = new T.Group();
  private garageOpenFrac = 1; // 1 = ouverte, 0 = fermée
  private readonly roomBulbMats = new Map<HouseRoomId, T.MeshStandardMaterial>();
  private readonly switchLedMats = new Map<HouseRoomId, T.MeshStandardMaterial[]>();
  private readonly lightPool: T.PointLight[] = [];
  private readonly porchLightMat: T.MeshStandardMaterial;
  private readonly mailboxFlagGroup = new T.Group();
  private readonly tvScreenMat: T.MeshStandardMaterial;
  private readonly pcGlowMat: T.MeshStandardMaterial;
  private readonly propMeshes = new Map<string, T.Object3D>();
  private readonly propsGroup = new T.Group();

  constructor() {
    this.root.name = 'player-house-dynamic-rig';

    // 1. Porte sectionnelle du garage (coulisse à l'ouverture)
    const slatMat = material(0x3a434a, 0.48, 0.56);
    const handleMat = material(0xa8b4bc, 0.8, 0.25);
    const windowMat = new T.MeshStandardMaterial({ color: 0x89c4d6, emissive: 0x264854, emissiveIntensity: 0.35, roughness: 0.15 });
    const metalFixtureMat = material(0x23282c, 0.42, 0.72);
    const brassFixtureMat = material(0xc49c4f, 0.3, 0.8);
    const switchPlateMat = material(0xf0ece4, 0.55, 0.08);
    this.ownedMats.push(slatMat, handleMat, windowMat, metalFixtureMat, brassFixtureMat, switchPlateMat);

    const doorGeo = new T.BoxGeometry(PLAYER_HOUSE_LOT.garageDoorWidth - 0.12, 0.72, 0.12);
    const slatLineGeo = new T.BoxGeometry(PLAYER_HOUSE_LOT.garageDoorWidth - 0.1, 0.04, 0.14);
    const glassGeo = new T.BoxGeometry(1.1, 0.3, 0.14);
    this.ownedGeos.push(doorGeo, slatLineGeo, glassGeo);

    for (let s = 0; s < 4; s++) {
      const m = new T.Mesh(doorGeo, slatMat);
      m.position.set(0, 0.38 + s * 0.74, 0);
      m.castShadow = true;
      m.receiveShadow = true;
      this.garageDoorGroup.add(m);
      const seam = new T.Mesh(slatLineGeo, handleMat);
      seam.position.set(0, 0.74 + s * 0.74, 0);
      this.garageDoorGroup.add(seam);
      if (s === 2) {
        for (const gx of [-2.4, -0.8, 0.8, 2.4]) {
          const gw = new T.Mesh(glassGeo, windowMat);
          gw.position.set(gx, 0.38 + s * 0.74, 0);
          this.garageDoorGroup.add(gw);
        }
      }
    }
    this.garageDoorGroup.position.set(PLAYER_HOUSE_LOT.garageDoorCenter.x, 0, PLAYER_HOUSE_LOT.garageDoorCenter.z);
    this.root.add(this.garageDoorGroup);

    // 2. Luminaires sculptés par pièce + interrupteurs muraux 3D avec voyant
    const rodGeo = new T.CylinderGeometry(0.025, 0.025, 0.42, 8);
    const shadeGeo = new T.CylinderGeometry(0.32, 0.42, 0.2, 14);
    const globeGeo = new T.SphereGeometry(0.11, 10, 8);
    const battenBaseGeo = new T.BoxGeometry(1.65, 0.06, 0.24);
    const battenTubeGeo = new T.BoxGeometry(1.52, 0.045, 0.12);
    const haloRimGeo = new T.CylinderGeometry(0.34, 0.34, 0.05, 16);
    const haloDiffGeo = new T.CylinderGeometry(0.28, 0.28, 0.04, 14);
    const barGeo = new T.BoxGeometry(1.4, 0.04, 0.08);
    const miniPendGeo = new T.CylinderGeometry(0.11, 0.15, 0.16, 10);
    const sconceBodyGeo = new T.BoxGeometry(0.18, 0.32, 0.12);
    const sconceLensGeo = new T.BoxGeometry(0.14, 0.22, 0.08);
    this.ownedGeos.push(
      rodGeo,
      shadeGeo,
      globeGeo,
      battenBaseGeo,
      battenTubeGeo,
      haloRimGeo,
      haloDiffGeo,
      barGeo,
      miniPendGeo,
      sconceBodyGeo,
      sconceLensGeo
    );

    for (const room of HOUSE_ROOMS) {
      const bMat = new T.MeshStandardMaterial({
        color: 0xfff0d1,
        emissive: ROOM_LIGHT_COLORS[room.id],
        emissiveIntensity: room.id === 'garage' ? 1.9 : 1.6,
        roughness: 0.25,
      });
      this.ownedMats.push(bMat);
      this.roomBulbMats.set(room.id, bMat);

      const fix = new T.Group();
      fix.position.set(room.lightPos.x, room.lightPos.y, room.lightPos.z);

      if (room.id === 'exterieur') {
        const body = new T.Mesh(sconceBodyGeo, metalFixtureMat);
        const lens = new T.Mesh(sconceLensGeo, bMat);
        lens.position.set(0, 0, 0.04);
        fix.add(body, lens);
      } else if (room.id === 'entree') {
        // Lustre contemporain du Hall : tige + anneau laiton + 4 globes opales
        const stem = new T.Mesh(rodGeo, brassFixtureMat);
        stem.position.y = 0.08;
        const ring = new T.Mesh(haloRimGeo, brassFixtureMat);
        ring.position.y = -0.14;
        fix.add(stem, ring);
        for (let g = 0; g < 4; g++) {
          const ang = (g * Math.PI) / 2;
          const gl = new T.Mesh(globeGeo, bMat);
          gl.position.set(Math.cos(ang) * 0.28, -0.2, Math.sin(ang) * 0.28);
          fix.add(gl);
        }
      } else if (room.id === 'garage' || room.id === 'arsenal') {
        // Double réglette LED atelier / armurerie
        const base = new T.Mesh(battenBaseGeo, metalFixtureMat);
        base.position.y = 0.14;
        const tube = new T.Mesh(battenTubeGeo, bMat);
        tube.position.y = 0.1;
        fix.add(base, tube);
      } else if (room.id === 'cuisine') {
        // Rampe de 3 suspensions au-dessus de l'îlot
        const bar = new T.Mesh(barGeo, metalFixtureMat);
        bar.position.y = 0.15;
        fix.add(bar);
        for (const px of [-0.46, 0, 0.46]) {
          const pend = new T.Mesh(miniPendGeo, brassFixtureMat);
          pend.position.set(px, -0.06, 0);
          const bulb = new T.Mesh(globeGeo, bMat);
          bulb.scale.setScalar(0.65);
          bulb.position.set(px, -0.14, 0);
          fix.add(pend, bulb);
        }
      } else if (room.id === 'salon' || room.id === 'chambre' || room.id === 'bureau') {
        // Suspension tambour design + tige noire
        const stem = new T.Mesh(rodGeo, metalFixtureMat);
        stem.scale.y = 0.7;
        stem.position.y = 0.08;
        const drum = new T.Mesh(shadeGeo, metalFixtureMat);
        drum.position.y = -0.12;
        const diff = new T.Mesh(haloDiffGeo, bMat);
        diff.position.y = -0.2;
        fix.add(stem, drum, diff);
      } else {
        // Plafonnier affleurant halo LED (SDB, Dressing, Chambre Sport)
        const rim = new T.Mesh(haloRimGeo, metalFixtureMat);
        rim.position.y = 0.15;
        const diff = new T.Mesh(haloDiffGeo, bMat);
        diff.position.y = 0.13;
        fix.add(rim, diff);
      }
      this.root.add(fix);
    }

    // Plaques d'interrupteurs 3D à voyant LED sur les murs
    const swPlateGeo = new T.BoxGeometry(0.11, 0.16, 0.03);
    const swRockerGeo = new T.BoxGeometry(0.055, 0.08, 0.02);
    const swLedGeo = new T.BoxGeometry(0.03, 0.02, 0.025);
    this.ownedGeos.push(swPlateGeo, swRockerGeo, swLedGeo);
    for (const sw of HOUSE_WALL_SWITCHES) {
      const ledMat = new T.MeshStandardMaterial({
        color: 0x52e6c8,
        emissive: 0x38d8b0,
        emissiveIntensity: 1.6,
        roughness: 0.25,
      });
      this.ownedMats.push(ledMat);
      const arr = this.switchLedMats.get(sw.room) ?? [];
      arr.push(ledMat);
      this.switchLedMats.set(sw.room, arr);

      const swGrp = new T.Group();
      swGrp.position.set(sw.x, sw.y, sw.z);
      if (sw.wallAxis === 'x') swGrp.rotation.y = Math.PI / 2;
      const plate = new T.Mesh(swPlateGeo, switchPlateMat);
      const rocker = new T.Mesh(swRockerGeo, metalFixtureMat);
      rocker.position.z = 0.015;
      const led = new T.Mesh(swLedGeo, ledMat);
      led.position.set(0, 0.055, 0.016);
      swGrp.add(plate, rocker, led);
      this.root.add(swGrp);
    }

    // Pool statique de 6 PointLights assignées dynamiquement aux pièces éclairées les plus proches
    for (let i = 0; i < POINT_LIGHT_POOL_SIZE; i++) {
      const pl = new T.PointLight(0xffe1b0, 0, 12.5, 1.75);
      pl.position.set(HOUSE_CENTER_X, 3.1, HOUSE_CENTER_Z);
      this.root.add(pl);
      this.lightPool.push(pl);
    }

    // Lampadaire d'angle Salon relié à l'état lumineux du Salon
    const salonBulb = this.roomBulbMats.get('salon');
    if (salonBulb) {
      const lampStandGeo = new T.CylinderGeometry(0.028, 0.035, 1.65, 8);
      const lampBaseGeo = new T.CylinderGeometry(0.22, 0.24, 0.04, 12);
      const lampShadeGeo = new T.CylinderGeometry(0.22, 0.28, 0.34, 12);
      this.ownedGeos.push(lampStandGeo, lampBaseGeo, lampShadeGeo);
      const base = new T.Mesh(lampBaseGeo, metalFixtureMat);
      base.position.set(80.1, 0.11, 90.8);
      const pole = new T.Mesh(lampStandGeo, brassFixtureMat);
      pole.position.set(80.1, 0.94, 90.8);
      const shade = new T.Mesh(lampShadeGeo, salonBulb);
      shade.position.set(80.1, 1.78, 90.8);
      this.root.add(base, pole, shade);
    }

    // 3. Bornes lumineuses d'allée & applique porche
    this.porchLightMat = new T.MeshStandardMaterial({
      color: 0xffe4ad,
      emissive: 0xffcc70,
      emissiveIntensity: 0.4,
      roughness: 0.3,
    });
    this.ownedMats.push(this.porchLightMat);
    const bollardGeo = new T.BoxGeometry(0.16, 0.65, 0.16);
    const capGeo = new T.BoxGeometry(0.2, 0.14, 0.2);
    const bodyMat = material(0x283035, 0.6, 0.3);
    this.ownedGeos.push(bollardGeo, capGeo);
    this.ownedMats.push(bodyMat);
    for (let i = 0; i < 4; i++) {
      const bz = 94.5 + i * 4.8;
      for (const bx of [PLAYER_HOUSE_LOT.driveway.minX - 0.35, PLAYER_HOUSE_LOT.driveway.maxX + 0.35]) {
        const post = new T.Mesh(bollardGeo, bodyMat);
        post.position.set(bx, 0.33, bz);
        const cap = new T.Mesh(capGeo, this.porchLightMat);
        cap.position.set(bx, 0.68, bz);
        this.root.add(post, cap);
      }
    }

    // 4. Fanion rouge sur la boîte aux lettres
    const flagArmGeo = new T.BoxGeometry(0.03, 0.24, 0.04);
    const flagHeadGeo = new T.BoxGeometry(0.04, 0.11, 0.14);
    const flagMat = material(0xd9382e, 0.4, 0.2);
    this.ownedGeos.push(flagArmGeo, flagHeadGeo);
    this.ownedMats.push(flagMat);
    const arm = new T.Mesh(flagArmGeo, flagMat);
    arm.position.set(0, 0.12, 0);
    const head = new T.Mesh(flagHeadGeo, flagMat);
    head.position.set(0, 0.22, 0.05);
    this.mailboxFlagGroup.add(arm, head);
    this.mailboxFlagGroup.position.set(PLAYER_HOUSE_LOT.mailbox.x + 0.22, 1.18, PLAYER_HOUSE_LOT.mailbox.z + 0.06);
    this.root.add(this.mailboxFlagGroup);

    // 5. Écrans TV Salon & PC Bureau interactifs
    this.tvScreenMat = new T.MeshStandardMaterial({ color: 0x6acbf0, emissive: 0x359ec9, emissiveIntensity: 1.4, roughness: 0.2 });
    this.pcGlowMat = new T.MeshStandardMaterial({ color: 0x62f2c8, emissive: 0x3ad6a8, emissiveIntensity: 1.4, roughness: 0.2 });
    this.ownedMats.push(this.tvScreenMat, this.pcGlowMat);
    const tvGeo = new T.BoxGeometry(2.38, 1.28, 0.03);
    this.ownedGeos.push(tvGeo);
    const tvMesh = new T.Mesh(tvGeo, this.tvScreenMat);
    tvMesh.position.set(78.3, 1.65, 83.48);
    this.root.add(tvMesh);
    this.root.add(this.propsGroup);
  }

  private buildPropMesh(p: HouseDynamicProp): T.Object3D {
    const grp = new T.Group();
    const mat = hMat(
      p.color,
      p.kind === 'ball' ? 0.52 : p.kind === 'dumbbell' ? 0.34 : p.kind === 'bottle' ? 0.18 : 0.65,
      p.kind === 'dumbbell' ? 0.8 : p.kind === 'toolbox' ? 0.35 : 0.12
    );
    const darkTrim = hMat(0x23282c, 0.45, 0.55);
    const brightTrim = hMat(0xc4ccd1, 0.25, 0.85);
    const addGeo = (geo: T.BufferGeometry, m: T.Material, yOff: number, xOff = 0, zOff = 0, rx = 0) => {
      this.ownedGeos.push(geo);
      const mesh = new T.Mesh(geo, m);
      mesh.position.set(xOff, yOff, zOff);
      if (rx) mesh.rotation.x = rx;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      grp.add(mesh);
      return mesh;
    };

    if (p.kind === 'ball') {
      addGeo(new T.SphereGeometry(p.radius, 16, 12), mat, p.radius);
      addGeo(new T.BoxGeometry(p.radius * 2.04, 0.024, 0.026), darkTrim, p.radius);
      addGeo(new T.BoxGeometry(0.026, p.radius * 2.04, 0.024), darkTrim, p.radius);
    } else if (p.kind === 'mug') {
      // Tasse tournée creuse avec liquide chaud + anse torique courbée
      const profile = [
        new T.Vector2(0, 0),
        new T.Vector2(p.radius * 0.68, 0),
        new T.Vector2(p.radius * 0.78, p.height),
        new T.Vector2(p.radius * 0.68, p.height),
        new T.Vector2(p.radius * 0.62, 0.02),
        new T.Vector2(0, 0.02),
      ];
      addGeo(new T.LatheGeometry(profile, 16), mat, 0);
      addGeo(new T.CylinderGeometry(p.radius * 0.62, p.radius * 0.62, 0.016, 12), hMat(0x2a180d, 0.22, 0.04), p.height - 0.028);
      const handleGeo = new T.TorusGeometry(p.height * 0.28, 0.015, 8, 12, Math.PI);
      handleGeo.rotateZ(-Math.PI / 2);
      addGeo(handleGeo, mat, p.height * 0.52, p.radius * 0.72, 0);
    } else if (p.kind === 'bottle') {
      // Bouteille / carafe en verre brillant translucide avec épaule tournée, goulot & étiquette
      const glassMat = new T.MeshPhysicalMaterial({
        color: p.color,
        roughness: 0.08,
        metalness: 0.06,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
        transparent: true,
        opacity: 0.78,
      });
      this.ownedMats.push(glassMat);
      const bProfile = [
        new T.Vector2(0, 0),
        new T.Vector2(p.radius * 0.72, 0),
        new T.Vector2(p.radius * 0.74, p.height * 0.56),
        new T.Vector2(p.radius * 0.34, p.height * 0.76),
        new T.Vector2(p.radius * 0.32, p.height * 0.96),
        new T.Vector2(p.radius * 0.24, p.height * 0.96),
        new T.Vector2(p.radius * 0.24, 0.015),
        new T.Vector2(0, 0.015),
      ];
      addGeo(new T.LatheGeometry(bProfile, 16), glassMat, 0);
      addGeo(new T.CylinderGeometry(p.radius * 0.75, p.radius * 0.75, p.height * 0.24, 14), hMat(0xf4efe4, 0.78), p.height * 0.34);
      addGeo(new T.CylinderGeometry(p.radius * 0.34, p.radius * 0.34, p.height * 0.09, 10), hMat(0xb58652, 0.7), p.height * 0.98);
    } else if (p.kind === 'canister') {
      addGeo(new T.BoxGeometry(p.radius * 1.4, p.height * 0.82, p.radius * 1.15), mat, p.height * 0.41);
      addGeo(new T.BoxGeometry(p.radius * 0.9, p.height * 0.14, 0.05), darkTrim, p.height * 0.89, -p.radius * 0.18, 0);
      addGeo(new T.CylinderGeometry(0.035, 0.045, p.height * 0.2, 8), darkTrim, p.height * 0.9, p.radius * 0.42, 0);
    } else if (p.kind === 'pot') {
      const potProf = [
        new T.Vector2(0, 0),
        new T.Vector2(p.radius * 0.58, 0),
        new T.Vector2(p.radius * 0.82, p.height * 0.52),
        new T.Vector2(p.radius * 0.92, p.height * 0.56),
        new T.Vector2(p.radius * 0.92, p.height * 0.64),
        new T.Vector2(p.radius * 0.78, p.height * 0.64),
        new T.Vector2(0, p.height * 0.56),
      ];
      addGeo(new T.LatheGeometry(potProf, 16), mat, 0);
      addGeo(new T.CylinderGeometry(p.radius * 0.76, p.radius * 0.72, 0.04, 12), hMat(0x3a2618, 0.95), p.height * 0.58);
      for (const [lx, lz, ly, sc] of [[0, 0, 0.8, 1], [-0.06, 0.05, 0.76, 0.75], [0.06, -0.04, 0.78, 0.72]] as const) {
        addGeo(new T.IcosahedronGeometry(p.radius * 0.44 * sc, 1), hMat(0x417a3f, 0.85, 0.02), p.height * ly, lx, lz);
      }
      addGeo(new T.SphereGeometry(p.radius * 0.18, 8, 6), hMat(0xe86484, 0.65), p.height * 0.92, 0.02, 0.02);
    } else if (p.kind === 'bowl') {
      // Coupe creuse tournée + assortiment de fruits sculptés
      const bowlProf = [
        new T.Vector2(0, 0),
        new T.Vector2(p.radius * 0.48, 0),
        new T.Vector2(p.radius * 0.92, p.height * 0.35),
        new T.Vector2(p.radius * 1.04, p.height * 0.78),
        new T.Vector2(p.radius * 0.94, p.height * 0.78),
        new T.Vector2(p.radius * 0.78, p.height * 0.32),
        new T.Vector2(p.radius * 0.4, 0.018),
        new T.Vector2(0, 0.018),
      ];
      addGeo(new T.LatheGeometry(bowlProf, 18), mat, 0);
      addGeo(new T.SphereGeometry(p.radius * 0.34, 10, 8), hMat(0xd94e34, 0.55), p.height * 0.72, -0.045, 0.025);
      addGeo(new T.SphereGeometry(p.radius * 0.31, 10, 8), hMat(0xe89b38, 0.58), p.height * 0.7, 0.05, -0.025);
      addGeo(new T.SphereGeometry(p.radius * 0.27, 10, 8), hMat(0x73b84c, 0.6), p.height * 0.76, 0.0, 0.045);
    } else if (p.kind === 'plate') {
      // Assiette en porcelaine creuse à marli relevé et filet doré
      const plateProf = [
        new T.Vector2(0, 0.004),
        new T.Vector2(p.radius * 0.62, 0.004),
        new T.Vector2(p.radius * 0.74, 0.014),
        new T.Vector2(p.radius * 1.0, 0.036),
        new T.Vector2(p.radius * 0.97, 0.042),
        new T.Vector2(p.radius * 0.68, 0.019),
        new T.Vector2(0, 0.014),
      ];
      addGeo(new T.LatheGeometry(plateProf, 20), mat, 0);
      const rimRing = new T.TorusGeometry(p.radius * 0.96, 0.0045, 6, 20);
      rimRing.rotateX(Math.PI / 2);
      addGeo(rimRing, hMat(0xd4b05e, 0.28, 0.78), 0.039);
    } else if (p.kind === 'book') {
      addGeo(new T.BoxGeometry(p.radius * 1.5, p.height * 0.85, p.radius * 1.9), mat, p.height * 0.42);
      addGeo(new T.BoxGeometry(p.radius * 1.38, p.height * 0.6, p.radius * 1.76), hMat(0xf4efe4, 0.9), p.height * 0.44, 0.012, 0);
    } else if (p.kind === 'toolbox') {
      addGeo(new T.BoxGeometry(p.radius * 1.7, p.height * 0.82, p.radius * 1.15), mat, p.height * 0.41);
      addGeo(new T.BoxGeometry(p.radius * 0.9, 0.045, 0.045), brightTrim, p.height * 0.92);
      for (const lx of [-p.radius * 0.45, p.radius * 0.45]) {
        addGeo(new T.BoxGeometry(0.04, 0.06, 0.03), brightTrim, p.height * 0.66, lx, p.radius * 0.59);
      }
    } else if (p.kind === 'crate') {
      addGeo(new T.BoxGeometry(p.radius * 1.65, p.height, p.radius * 1.45), mat, p.height / 2);
      addGeo(new T.BoxGeometry(p.radius * 1.72, 0.05, p.radius * 1.52), darkTrim, p.height * 0.25);
      addGeo(new T.BoxGeometry(p.radius * 1.72, 0.05, p.radius * 1.52), darkTrim, p.height * 0.78);
    } else if (p.kind === 'clock') {
      addGeo(new T.BoxGeometry(p.radius * 1.35, p.height, p.radius * 0.8), darkTrim, p.height / 2);
      addGeo(new T.BoxGeometry(p.radius * 1.05, p.height * 0.56, 0.02), hMat(0x52e6c8, 0.2, 0.1), p.height * 0.56, 0, p.radius * 0.41);
    } else if (p.kind === 'cushion') {
      addGeo(new T.BoxGeometry(p.radius * 1.85, p.height * 0.85, p.radius * 1.65), mat, p.height * 0.43);
    } else if (p.kind === 'dumbbell') {
      const barGeo = new T.CylinderGeometry(0.025, 0.025, 0.34, 8);
      barGeo.rotateZ(Math.PI / 2);
      addGeo(barGeo, brightTrim, 0.09);
      const disc = new T.CylinderGeometry(0.09, 0.09, 0.045, 10);
      disc.rotateZ(Math.PI / 2);
      this.ownedGeos.push(disc);
      for (const sx of [-0.14, 0.14]) {
        const d = new T.Mesh(disc, mat);
        d.position.set(sx, 0.09, 0);
        d.castShadow = true;
        grp.add(d);
      }
    } else if (p.kind === 'stool') {
      addGeo(new T.CylinderGeometry(0.22, 0.22, 0.06, 12), mat, p.height - 0.03);
      addGeo(new T.CylinderGeometry(0.045, 0.055, p.height - 0.04, 8), darkTrim, (p.height - 0.04) / 2);
      addGeo(new T.CylinderGeometry(0.18, 0.18, 0.03, 10), darkTrim, 0.015);
    } else {
      addGeo(new T.BoxGeometry(p.radius * 1.6, p.height, p.radius * 1.3), mat, p.height / 2);
      addGeo(new T.BoxGeometry(p.radius * 1.62, 0.02, 0.06), hMat(0xd6c096, 0.8), p.height + 0.004);
    }
    return grp;
  }

  /** Synchronise les maillages 3D de tous les objets physiques de la villa. */
  syncPhysicsProps(props: readonly HouseDynamicProp[]): void {
    for (const p of props) {
      let obj = this.propMeshes.get(p.id);
      if (!obj) {
        obj = this.buildPropMesh(p);
        this.propMeshes.set(p.id, obj);
        this.propsGroup.add(obj);
      }
      obj.visible = !p.broken;
      obj.position.set(p.x, p.y, p.z);
      obj.rotation.set(p.rx, p.ry, p.rz);
    }
  }

  get garageDoorFraction(): number {
    return this.garageOpenFrac;
  }

  /** Positionne immédiatement le tablier sans transition (ex. au chargement de sauvegarde). */
  snapGarageDoor(open: boolean): void {
    this.garageOpenFrac = open ? 1 : 0;
    this.applyGarageTransform();
  }

  private applyGarageTransform(): void {
    this.garageDoorGroup.position.y = this.garageOpenFrac * 2.95;
    this.garageDoorGroup.rotation.x = this.garageOpenFrac > 0.65 ? -((this.garageOpenFrac - 0.65) / 0.35) * 0.42 : 0;
    this.garageDoorGroup.position.z = PLAYER_HOUSE_LOT.garageDoorCenter.z - Math.max(0, this.garageOpenFrac - 0.65) * 1.4;
  }

  update(dt: number, state: PlayerHouseVisualState, playerPos?: { x: number; y: number; z: number }): void {
    const targetOpen = state.garageDoorOpen ? 1 : 0;
    this.garageOpenFrac += (targetOpen - this.garageOpenFrac) * clamp(dt * 5.2, 0, 1);
    this.applyGarageTransform();

    // Mise à jour émissive des luminaires et voyants d'interrupteurs par pièce
    const px = playerPos?.x ?? HOUSE_CENTER_X;
    const py = playerPos?.y ?? 0;
    const pz = playerPos?.z ?? HOUSE_CENTER_Z;
    const playerFloor: 0 | 1 = py >= 2.7 ? 1 : 0;

    const litCandidates: { room: (typeof HOUSE_ROOMS)[number]; score: number }[] = [];
    for (const room of HOUSE_ROOMS) {
      const on = state.lights[room.id] !== false;
      const mat = this.roomBulbMats.get(room.id);
      if (mat) {
        mat.emissiveIntensity = on ? 2.1 : 0.05;
        mat.color.setHex(on ? 0xfff3db : 0x454a4f);
      }
      const leds = this.switchLedMats.get(room.id);
      if (leds) {
        for (const led of leds) {
          led.color.setHex(on ? 0x52e6c8 : 0x485057);
          led.emissive.setHex(on ? 0x38d8b0 : 0x15181b);
          led.emissiveIntensity = on ? 1.8 : 0.2;
        }
      }
      if (on) {
        const floorPenalty = room.floor === playerFloor || room.id === 'entree' ? 0 : 12;
        const d = Math.hypot(room.lightPos.x - px, room.lightPos.z - pz) + floorPenalty;
        litCandidates.push({ room, score: d });
      }
    }

    // Affectation du pool de 6 PointLights aux pièces allumées les plus proches
    const distToHouse = playerPos ? Math.hypot(px - HOUSE_CENTER_X, pz - HOUSE_CENTER_Z) : 999;
    const nearHouse = distToHouse < 48;
    litCandidates.sort((a, b) => a.score - b.score);
    const activeIntensity = 1.9 + state.nightFactor * 1.15;
    for (let i = 0; i < this.lightPool.length; i++) {
      const light = this.lightPool[i];
      const slot = nearHouse ? litCandidates[i] : undefined;
      if (!slot) {
        light.intensity = 0;
        continue;
      }
      const r = slot.room;
      light.color.setHex(ROOM_LIGHT_COLORS[r.id]);
      light.position.set(r.lightPos.x, r.lightPos.y - 0.22, r.lightPos.z);
      light.intensity = r.id === 'exterieur' ? 1.2 + state.nightFactor * 1.4 : activeIntensity;
    }

    // Éclairage allée & porche extérieur automatique à la tombée du jour ou si allumé
    const extOn = state.lights.exterieur !== false;
    this.porchLightMat.emissiveIntensity = extOn ? 0.4 + state.nightFactor * 2.1 : 0.05;

    // Fanion boîte aux lettres levé s'il y a du courrier non lu
    const flagTargetRot = state.hasUnreadMail ? 0 : Math.PI / 2;
    this.mailboxFlagGroup.rotation.x += (flagTargetRot - this.mailboxFlagGroup.rotation.x) * clamp(dt * 8, 0, 1);

    // Écrans TV & PC
    this.tvScreenMat.emissiveIntensity = state.tvOn ? 1.55 : 0.02;
    this.tvScreenMat.color.setHex(state.tvOn ? 0x70d4f7 : 0x181c20);
    this.pcGlowMat.emissiveIntensity = state.pcOn ? 1.55 : 0.05;
  }

  dispose(): void {
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
  }
}
