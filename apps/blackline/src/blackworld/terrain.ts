/**
 * ============================================================================
 * TOPOGRAPHIE 3D CONTINUE DE BLACKWORLD (PUR TS · ZÉRO THREE.JS)
 * ============================================================================
 *
 * Modèle de relief déterministe partagé entre :
 *  - Le maillage terrain LOD0/LOD1 (`terrain-mesh.ts`) ;
 *  - Les déplacements pédestres, sauts, nage et blocage de falaises (`character-physics.ts`, `traversal.ts`) ;
 *  - La physique de conduite véhicules et luges alpines (`vehicle-physics.ts`, `sled-physics.ts`) ;
 *  - Le lancer de grenades et les tirs balistiques (`targeting.ts`, `grenade-physics.ts`).
 *
 * Invariants :
 *  - Strictement `y = 0` à l'intérieur de la ville centrale (`|x| <= 500 && |z| <= 500`) ;
 *  - Continuité C1 aux frontières de chunks (`100 × 100 m`) et le long des 4 diagonales de coins ;
 *  - Pistes de luge sculptées en U lisse sans marche, bassin profond du Lac Nord,
 *    lit du Ruisseau d'Émeraude à l'Est et allées plates au Bio-Zoo Sud.
 */

import { clamp } from '../math.ts';
import type { Vec2, Vec3 } from '../types.ts';
import { BLACKOWL_HALF, CITY_HALF } from './district-meta.ts';

export type TerrainSurfaceKind =
  | 'city'
  | 'forest_floor'
  | 'grass'
  | 'gravel_path'
  | 'snow'
  | 'sled_track'
  | 'rock'
  | 'sand'
  | 'lakebed'
  | 'zoo_path'
  | 'ice_pond';

export interface TerrainSample {
  y: number;
  normal: Vec3;
  surface: TerrainSurfaceKind;
  waterLevel: number | null;
  waterDepth: number;
}

export const LAKE_WATER_Y = -0.35;
export const FOREST_STREAM_WATER_Y = -0.18;
export const ZOO_POOL_WATER_Y = -0.2;
export const MOUNTAIN_SUMMIT_POS: Readonly<Vec3> = { x: -805, y: 44.0, z: -18 };
export const MOUNTAIN_BASE_POS: Readonly<Vec3> = { x: -536, y: 0.65, z: 0 };
export const OBSERVATION_TOWER_POS: Readonly<Vec2> = { x: 752, z: 46 };
export const ALPINE_POND_CENTER: Readonly<{ x: number; z: number; r: number; y: number }> = {
  x: -632,
  z: 278,
  r: 29,
  y: 13.5,
};

export interface SledWayPoint {
  x: number;
  z: number;
  y: number;
  width: number;
  jumpBoost?: number;
}

export interface SledTrackSpec {
  id: 'lynx' | 'blizzard';
  name: string;
  subtitle: string;
  points: readonly SledWayPoint[];
}

/**
 * 2 pistes de luge officielles descendant du Refuge du Sommet (~44 m) jusqu'au Chalet en pied de pente (~0.6 m).
 */
export const SLED_TRACKS: readonly SledTrackSpec[] = [
  {
    id: 'lynx',
    name: 'PISTE CRÊTE DU LYNX',
    subtitle: 'PANORAMIQUE · GRANDS VIRAGES RELEVÉS',
    points: [
      { x: -790, z: -34, y: 43.4, width: 13 },
      { x: -754, z: -102, y: 36.2, width: 13 },
      { x: -718, z: -178, y: 27.6, width: 14 },
      { x: -672, z: -136, y: 19.5, width: 14 },
      { x: -626, z: -64, y: 11.4, width: 13 },
      { x: -582, z: -116, y: 4.9, width: 13 },
      { x: -544, z: -48, y: 0.7, width: 15 },
    ],
  },
  {
    id: 'blizzard',
    name: 'DESCENTE DU BLIZZARD',
    subtitle: 'RAPIDE · 2 TREMPLINS ALPINS',
    points: [
      { x: -792, z: 4, y: 43.5, width: 13 },
      { x: -744, z: 54, y: 34.4, width: 13 },
      { x: -698, z: 108, y: 24.8, width: 14, jumpBoost: 1.55 },
      { x: -654, z: 162, y: 16.0, width: 14 },
      { x: -612, z: 122, y: 8.6, width: 14, jumpBoost: 1.35 },
      { x: -574, z: 74, y: 3.2, width: 14 },
      { x: -544, z: 42, y: 0.65, width: 16 },
    ],
  },
];

export interface ZooPoolSpec {
  id: string;
  x: number;
  z: number;
  rx: number;
  rz: number;
  depth: number;
}

export const ZOO_WATER_POOLS: readonly ZooPoolSpec[] = [
  { id: 'pool-savanna', x: -345, z: 615, rx: 16, rz: 11, depth: 0.78 },
  { id: 'pool-polar', x: -125, z: 668, rx: 22, rz: 15, depth: 2.15 },
  { id: 'pool-marsh', x: 355, z: 650, rx: 26, rz: 18, depth: 0.92 },
  { id: 'pool-aquatic', x: -290, z: 785, rx: 34, rz: 20, depth: 2.45 },
];

export interface LakeIslandSpec {
  id: 'west_lighthouse' | 'east_gazebo' | 'center_mini';
  name: string;
  x: number;
  z: number;
  innerR: number;
  outerR: number;
  peakY: number;
  pierZ: number;
}

/** Source unique de vérité pour les 3 îles émergées du Lac Boréal (terrain + décors + pontons). */
export const LAKE_ISLANDS: readonly LakeIslandSpec[] = [
  {
    id: 'west_lighthouse',
    name: 'Île du Phare',
    x: -214,
    z: -708,
    innerR: 18,
    outerR: 38,
    peakY: 2.35,
    pierZ: -666,
  },
  {
    id: 'east_gazebo',
    name: 'Île Orientale du Kiosque',
    x: 218,
    z: -692,
    innerR: 16,
    outerR: 36,
    peakY: 2.15,
    pierZ: -652,
  },
  {
    id: 'center_mini',
    name: 'Mini-Île aux Pins',
    x: 10,
    z: -685,
    innerR: 10,
    outerR: 22,
    peakY: 1.75,
    pierZ: -659,
  },
];

export interface ZooEnclosureSculpt {
  x: number;
  z: number;
  rx: number;
  rz: number;
  peak: number;
}

export const ZOO_SCULPTS: readonly ZooEnclosureSculpt[] = [
  { x: -340, z: 678, rx: 24, rz: 18, peak: 3.4 }, // Kopje Savane
  { x: -125, z: 612, rx: 24, rz: 16, peak: 2.8 }, // Glacier Polaire
  { x: 142, z: 632, rx: 32, rz: 22, peak: 4.5 },  // Canyon Ours & Bouquetins
  { x: 0, z: 722, rx: 18, rz: 16, peak: 1.45 },   // Îlot central Volière
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2(ix: number, iz: number): number {
  const h = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return h - Math.floor(h);
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return (a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz) * 2 - 1;
}

function fbm(x: number, z: number, octaves = 3): number {
  let amp = 0.55;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return sum / norm;
}

function ridgeFbm(x: number, z: number, octaves = 3): number {
  let amp = 0.58;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const v = 1 - Math.abs(valueNoise2D(x * freq, z * freq));
    sum += v * v * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.1;
  }
  return sum / norm;
}

/** Axe X du Ruisseau d'Émeraude en fonction de Z dans la Forêt Est. */
export function forestStreamCenterX(z: number): number {
  return 656 + Math.sin(z * 0.0115) * 32 + Math.cos(z * 0.024) * 14;
}

/** Projette (x, z) sur une piste de luge et retourne la distance latérale, l'altitude et la bosse de tremplin. */
export function sampleSledTrackField(
  x: number,
  z: number,
  track: SledTrackSpec
): { dist: number; trackY: number; width: number; progress: number; jumpBump: number } {
  const pts = track.points;
  let bestDistSq = Infinity;
  let bestY = 0;
  let bestW = 13;
  let bestProgress = 0;
  let bestJump = 0;

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const lenSq = vx * vx + vz * vz;
    const t = lenSq > 1e-6 ? clamp(((x - a.x) * vx + (z - a.z) * vz) / lenSq, 0, 1) : 0;
    const px = a.x + vx * t;
    const pz = a.z + vz * t;
    const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      const st = t * t * (3 - 2 * t);
      bestY = a.y + (b.y - a.y) * st;
      bestW = a.width + (b.width - a.width) * t;
      bestProgress = (i + t) / (pts.length - 1);
      // Tremplin lissé au niveau des points portant jumpBoost
      if (b.jumpBoost && t > 0.72) {
        const jt = (t - 0.72) / 0.28;
        bestJump = Math.sin(jt * Math.PI * 0.5) * b.jumpBoost;
      } else if (a.jumpBoost && t < 0.16) {
        const jt = 1 - t / 0.16;
        bestJump = jt * jt * a.jumpBoost * 0.35;
      } else {
        bestJump = 0;
      }
    }
  }
  return {
    dist: Math.sqrt(bestDistSq),
    trackY: bestY,
    width: bestW,
    progress: bestProgress,
    jumpBump: bestJump,
  };
}

/** Poids d'appartenance douce de (x, z) aux 4 biomes cardinaux (somme = 1 hors ville). */
function biomeBlendWeights(x: number, z: number): { north: number; south: number; east: number; west: number } {
  const ang = Math.atan2(z, x); // -PI..PI : E=0, S=+PI/2, N=-PI/2, W=±PI
  const dN = Math.abs(Math.atan2(Math.sin(ang + Math.PI / 2), Math.cos(ang + Math.PI / 2)));
  const dS = Math.abs(Math.atan2(Math.sin(ang - Math.PI / 2), Math.cos(ang - Math.PI / 2)));
  const dE = Math.abs(ang);
  const dW = Math.PI - Math.abs(ang);

  const sharpness = 0.24; // ~14° de mélange naturel aux 4 diagonales de coins
  const wN = Math.max(0, 1 - Math.max(0, dN - Math.PI / 4 + sharpness) / (2 * sharpness));
  const wS = Math.max(0, 1 - Math.max(0, dS - Math.PI / 4 + sharpness) / (2 * sharpness));
  const wE = Math.max(0, 1 - Math.max(0, dE - Math.PI / 4 + sharpness) / (2 * sharpness));
  const wW = Math.max(0, 1 - Math.max(0, dW - Math.PI / 4 + sharpness) / (2 * sharpness));
  const sum = wN + wS + wE + wW;
  if (sum < 1e-5) {
    return {
      north: z < 0 && Math.abs(z) >= Math.abs(x) ? 1 : 0,
      south: z > 0 && Math.abs(z) >= Math.abs(x) ? 1 : 0,
      east: x > 0 && Math.abs(x) > Math.abs(z) ? 1 : 0,
      west: x < 0 && Math.abs(x) >= Math.abs(z) ? 1 : 0,
    };
  }
  return { north: wN / sum, south: wS / sum, east: wE / sum, west: wW / sum };
}

function forestHeightAt(x: number, z: number): number {
  const dx = Math.max(0, x - CITY_HALF);
  const edgeFade = smoothstep(0, 26, dx);
  // Collines douces de parc forestier (0..6.8 m)
  const hills =
    (fbm(x * 0.0085 + 3.1, z * 0.0085 - 1.4, 3) * 0.5 + 0.5) * 5.8 +
    Math.sin(x * 0.017 + z * 0.013) * 0.65;
  let h = 0.25 + hills * edgeFade;

  // Clairière d'accueil & Pavillon forestier (aplatie autour de x=552, z=0)
  const dPlaza = Math.hypot(x - 548, z);
  const plazaFlat = 1 - smoothstep(26, 56, dPlaza);
  h = h * (1 - plazaFlat) + 0.35 * plazaFlat;

  // Plateau de la Tour Belvédère (x=752, z=46)
  const dTower = Math.hypot(x - OBSERVATION_TOWER_POS.x, z - OBSERVATION_TOWER_POS.z);
  const towerFlat = 1 - smoothstep(14, 34, dTower);
  h = h * (1 - towerFlat) + 4.1 * towerFlat;

  // Lit sinueux du Ruisseau d'Émeraude (creusé proprement jusqu'à -0.78 m, avec rives douces)
  if (z > -545 && z < 490) {
    const sx = forestStreamCenterX(z);
    const dStream = Math.abs(x - sx);
    const channelMask = 1 - smoothstep(4.2, 13.5, dStream);
    const bankMask = 1 - smoothstep(10, 26, dStream);
    // Abaisse les berges autour du ruisseau près de y=0.25 pour que l'eau à -0.18 reste toujours visible
    h = h * (1 - bankMask * 0.85) + 0.32 * (bankMask * 0.85);
    const bedY = -0.78 + Math.sin(z * 0.09) * 0.06;
    h = h * (1 - channelMask) + bedY * channelMask;
  }

  // Rim forestier externe hors zone jouable (x > 850)
  if (x > BLACKOWL_HALF) {
    h += smoothstep(BLACKOWL_HALF, BLACKOWL_HALF + 45, x) * 6.5;
  }
  return h;
}

function mountainHeightAt(x: number, z: number): number {
  const dx = Math.max(0, -x - CITY_HALF);
  const climbT = smoothstep(16, 320, dx);
  const ridge = ridgeFbm(x * 0.0072 - 2.4, z * 0.0072 + 1.8, 3);
  const detail = fbm(x * 0.022, z * 0.022, 2) * 1.4;
  // Base montante jusqu'à 47 m + crêtes rocheuses atteignant ~62 m
  let h = climbT * (38 + ridge * 22) + smoothstep(18, 120, dx) * detail;

  // Aplatissement de l'esplanade du Chalet de Base (x=-536, z=0)
  const dBase = Math.hypot(x - MOUNTAIN_BASE_POS.x, z - MOUNTAIN_BASE_POS.z);
  const baseFlat = 1 - smoothstep(26, 58, dBase);
  h = h * (1 - baseFlat) + 0.65 * baseFlat;

  // Plateau du Refuge du Sommet & arrivée Télésiège (x=-805, z=-18 -> 44 m)
  const dSummit = Math.hypot(x - MOUNTAIN_SUMMIT_POS.x, z - MOUNTAIN_SUMMIT_POS.z);
  const summitFlat = 1 - smoothstep(18, 42, dSummit);
  h = h * (1 - summitFlat) + MOUNTAIN_SUMMIT_POS.y * summitFlat;

  // Petit lac gelé d'altitude (x=-632, z=278 -> 13.5 m)
  const dPond = Math.hypot(x - ALPINE_POND_CENTER.x, z - ALPINE_POND_CENTER.z);
  const pondFlat = 1 - smoothstep(ALPINE_POND_CENTER.r - 4, ALPINE_POND_CENTER.r + 16, dPond);
  h = h * (1 - pondFlat) + ALPINE_POND_CENTER.y * pondFlat;

  // Sculpture des 2 pistes de luge (profil en U avec bordure relevée + tremplins)
  for (const track of SLED_TRACKS) {
    const sample = sampleSledTrackField(x, z, track);
    const halfW = sample.width * 0.5;
    if (sample.dist < halfW + 7.5) {
      const innerBlend = 1 - smoothstep(halfW * 0.68, halfW + 6.5, sample.dist);
      // Léger relèvement latéral sur les bords de la piste (effet half-pipe sécurisant)
      const bankNorm = clamp((sample.dist - halfW * 0.45) / (halfW * 0.55), 0, 1);
      const bankLift = bankNorm * bankNorm * 0.48;
      const targetY = sample.trackY + sample.jumpBump + bankLift;
      h = h * (1 - innerBlend) + targetY * innerBlend;
    }
  }

  // Rempart naturel de cimes alpines au-delà de la frontière Ouest (x < -850)
  if (x < -BLACKOWL_HALF) {
    const wallT = smoothstep(-BLACKOWL_HALF, -BLACKOWL_HALF - 48, x);
    h += wallT * (18 + ridge * 14);
  }
  return h;
}

function lakeHeightAt(x: number, z: number): number {
  const dz = Math.max(0, -z - CITY_HALF);
  // Promenade littorale de z = -500 à -522 (+0.16 m), puis plongée vers le fond du lac (-5.6 m)
  const shoreMask = smoothstep(20, 48, dz);
  const rimT = smoothstep(50, 140, dz);
  const bedRipple = fbm(x * 0.014, z * 0.014, 2) * 0.95;
  let h = 0.16 * smoothstep(2, 16, dz) - shoreMask * 1.9 - rimT * 3.5 + shoreMask * bedRipple;

  // 3 îles panoramiques (Île du Phare, Île du Kiosque & Mini-Île aux Pins) émergeant au-dessus de LAKE_WATER_Y (-0.35 m)
  for (let i = 0; i < LAKE_ISLANDS.length; i++) {
    const isl = LAKE_ISLANDS[i];
    const dist = Math.hypot(x - isl.x, z - isl.z);
    const mask = 1 - smoothstep(isl.innerR, isl.outerR, dist);
    if (mask > 0.001) {
      const targetH = isl.peakY + fbm(x * 0.08 + i * 3.7, z * 0.08, 2) * 0.28;
      h = h * (1 - mask) + targetH * mask;
    }
  }

  // Remontée douce vers les berges lointaines Nord (hors limite jouable z < -848)
  if (z < -842) {
    const farShore = smoothstep(-842, -886, z);
    h = h * (1 - farShore) + (3.2 + ridgeFbm(x * 0.01, z * 0.01, 2) * 6.5) * farShore;
  }
  return h;
}

function zooHeightAt(x: number, z: number): number {
  const dz = Math.max(0, z - CITY_HALF);
  // Allées principales plates (+0.12 m) pour le petit train, les visiteurs et l'accessibilité
  let h = 0.12 * smoothstep(2, 18, dz);

  // Sculpts rocheux et collines douces à l'intérieur des enclos
  for (const sc of ZOO_SCULPTS) {
    const nx = (x - sc.x) / sc.rx;
    const nz = (z - sc.z) / sc.rz;
    const d = Math.hypot(nx, nz);
    if (d < 1.2) {
      const m = 1 - smoothstep(0.25, 1.1, d);
      const crag = ridgeFbm(x * 0.06, z * 0.06, 2) * 0.55 + 0.45;
      h += sc.peak * m * crag;
    }
  }

  // Bassins creusés dans les enclos (Savane, Polaire, Marais, Lagon Aquatique)
  for (const pool of ZOO_WATER_POOLS) {
    const nx = (x - pool.x) / pool.rx;
    const nz = (z - pool.z) / pool.rz;
    const d = Math.hypot(nx, nz);
    if (d < 1.15) {
      const m = 1 - smoothstep(0.62, 1.05, d);
      h = h * (1 - m) + (ZOO_POOL_WATER_Y - pool.depth) * m;
    }
  }

  // Bordure boisée naturelle au-delà de z = 850
  if (z > BLACKOWL_HALF) {
    h += smoothstep(BLACKOWL_HALF, BLACKOWL_HALF + 45, z) * 5.2;
  }
  return h;
}

/** Plateformes terrassées déclaratives pour les gares, arrêts et routes hors ville (synchronisées 1:1 avec le maillage 3D). */
export interface TransitTerrainPad {
  id: string;
  x: number;
  z: number;
  hw: number;
  hd: number;
  y: number;
  fade: number;
}

export const TRANSIT_TERRAIN_PADS: readonly TransitTerrainPad[] = [
  // Gare & Dépôt Tramway T3 Val des Cimes (esplanade plane sans colline sous dépôt, remisages & quais !)
  { id: 'pad-t3-val-cimes', x: -584, z: -360, hw: 52, hd: 18, y: 0.4, fade: 20 },
  // Gare Routière Ouest Bus B3 Porte des Cimes
  { id: 'pad-b3-porte-cimes', x: -536, z: -296, hw: 18, hd: 26, y: 0.6, fade: 18 },
  // Esplanade Alpine Corniche Belvédère (correspondance panoramique B3 / T3 à flanc de massif)
  { id: 'pad-alpine-corniche', x: -664, z: 42, hw: 20, hd: 28, y: 14.2, fade: 22 },
  // Halte Alpine Lac Gelé (B3 à -620 / T3 à -648, séparés de 28 m sur esplanade plane)
  { id: 'pad-alpine-lac-gele', x: -634, z: 248, hw: 24, hd: 26, y: 13.5, fade: 18 },
  // Clairière Forêt Est (station T3 / arrêt B3)
  { id: 'pad-foret-clairiere', x: 576, z: 60, hw: 16, hd: 24, y: 0.45, fade: 16 },
  // Esplanades plates des bouches métro en biomes (M1 Forêt & M1 Cimes)
  { id: 'pad-metro-m1-foret', x: 588, z: 54, hw: 20, hd: 26, y: 0.45, fade: 16 },
  { id: 'pad-metro-m1-cimes', x: -564, z: 54, hw: 20, hd: 26, y: 0.85, fade: 16 },
];

/** Applique les esplanades terrassées planes sur le relief brut des biomes périphériques. */
function applyTransitTerrainPads(x: number, z: number, h: number): number {
  let out = h;
  for (const pad of TRANSIT_TERRAIN_PADS) {
    const dx = Math.max(0, Math.abs(x - pad.x) - pad.hw);
    const dz = Math.max(0, Math.abs(z - pad.z) - pad.hd);
    const d = Math.hypot(dx, dz);
    if (d < pad.fade) {
      const blend = 1 - smoothstep(0, pad.fade, d);
      out = out * (1 - blend) + pad.y * blend;
    }
  }
  return out;
}

/** Hauteur continue exacte du sol en mètres pour tout point `(x, z)` de BlackWorld. */
export function terrainHeightAt(x: number, z: number): number {
  const ax = Math.abs(x);
  const az = Math.abs(z);
  const maxC = Math.max(ax, az);
  if (maxC <= CITY_HALF) return 0;

  const w = biomeBlendWeights(x, z);
  const rawH =
    (w.east > 0 ? w.east * forestHeightAt(x, z) : 0) +
    (w.west > 0 ? w.west * mountainHeightAt(x, z) : 0) +
    (w.north > 0 ? w.north * lakeHeightAt(x, z) : 0) +
    (w.south > 0 ? w.south * zooHeightAt(x, z) : 0);

  // Raccord C1 parfait avec le bitume de la ville sur la couronne 500..516 m
  const cityBlend = smoothstep(CITY_HALF, CITY_HALF + 16, maxC);
  return applyTransitTerrainPads(x, z, rawH * cityBlend);
}

/** Normale unitaire du terrain calculée par différences finies centrées. */
export function terrainNormalAt(x: number, z: number, step = 0.65): Vec3 {
  if (Math.abs(x) <= CITY_HALF - 1 && Math.abs(z) <= CITY_HALF - 1) {
    return { x: 0, y: 1, z: 0 };
  }
  const hL = terrainHeightAt(x - step, z);
  const hR = terrainHeightAt(x + step, z);
  const hD = terrainHeightAt(x, z - step);
  const hU = terrainHeightAt(x, z + step);
  const nx = hL - hR;
  const ny = 2 * step;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}

/** Niveau de l'eau à `(x, z)`, ou `null` si le terrain n'est pas recouvert d'une étendue d'eau. */
export function waterLevelAt(x: number, z: number): number | null {
  if (Math.abs(x) <= CITY_HALF && Math.abs(z) <= CITY_HALF) return null;

  // Grand Lac Boréal au Nord (z < -524) + bras vers l'angle NE/NO
  if (z < -CITY_HALF - 22 && z <= -Math.abs(x) + 65) {
    const h = terrainHeightAt(x, z);
    if (h < LAKE_WATER_Y + 0.08) return LAKE_WATER_Y;
  }

  // Ruisseau d'Émeraude dans la Forêt Est
  if (x > CITY_HALF + 10 && x >= Math.abs(z) && z > -545 && z < 490) {
    const dStream = Math.abs(x - forestStreamCenterX(z));
    if (dStream < 9.5) {
      const h = terrainHeightAt(x, z);
      if (h < FOREST_STREAM_WATER_Y + 0.04) return FOREST_STREAM_WATER_Y;
    }
  }

  // Bassins aquatiques du Bio-Zoo Sud
  if (z > CITY_HALF + 15) {
    for (const pool of ZOO_WATER_POOLS) {
      const nx = (x - pool.x) / pool.rx;
      const nz = (z - pool.z) / pool.rz;
      if (nx * nx + nz * nz <= 1.05) {
        const h = terrainHeightAt(x, z);
        if (h < ZOO_POOL_WATER_Y + 0.04) return ZOO_POOL_WATER_Y;
      }
    }
  }

  return null;
}

/** Identifie le type de surface naturelle/parc en `(x, z)` pour matériaux, bruits de pas et impacts. */
export function terrainSurfaceAt(x: number, z: number): TerrainSurfaceKind {
  if (Math.abs(x) <= CITY_HALF && Math.abs(z) <= CITY_HALF) return 'city';

  const w = biomeBlendWeights(x, z);
  const h = terrainHeightAt(x, z);
  const n = terrainNormalAt(x, z);

  // Lac Nord & berges
  if (w.north >= 0.45) {
    if (z > -CITY_HALF - 22) return 'gravel_path';
    if (h < LAKE_WATER_Y - 0.35) return 'lakebed';
    if (h < LAKE_WATER_Y + 0.55) return 'sand';
    return 'grass';
  }

  // Montagnes Ouest
  if (w.west >= 0.45) {
    const dPond = Math.hypot(x - ALPINE_POND_CENTER.x, z - ALPINE_POND_CENTER.z);
    if (dPond <= ALPINE_POND_CENTER.r - 2) return 'ice_pond';
    for (const track of SLED_TRACKS) {
      const s = sampleSledTrackField(x, z, track);
      if (s.dist <= s.width * 0.52) return 'sled_track';
    }
    if (n.y < 0.72) return 'rock';
    if (h > 4.2) return 'snow';
    if (x > -CITY_HALF - 38 && Math.abs(z) < 42) return 'gravel_path';
    return h > 1.8 ? 'snow' : 'grass';
  }

  // Forêt Est
  if (w.east >= 0.45) {
    const dStream = Math.abs(x - forestStreamCenterX(z));
    if (dStream < 7.8) return h < FOREST_STREAM_WATER_Y ? 'lakebed' : 'sand';
    // 3 allées principales balisées (Z=0, Z=-220, Z=+220) + boucle forestière
    const onMainTrail =
      (Math.abs(z) < 4.5 && x < 760) ||
      (Math.abs(z + 210) < 3.6 && x < 780) ||
      (Math.abs(z - 210) < 3.6 && x < 780) ||
      Math.abs(Math.hypot(x - 665, z) - 165) < 3.6;
    if (onMainTrail) return 'gravel_path';
    return (fbm(x * 0.03, z * 0.03, 2) > 0.15 ? 'grass' : 'forest_floor');
  }

  // Bio-Zoo Sud
  for (const pool of ZOO_WATER_POOLS) {
    const nx = (x - pool.x) / pool.rx;
    const nz = (z - pool.z) / pool.rz;
    if (nx * nx + nz * nz <= 1.0) return h < ZOO_POOL_WATER_Y ? 'lakebed' : 'sand';
  }
  const onZooPath =
    Math.abs(x) < 6.5 ||
    Math.abs(z - 535) < 6.5 ||
    Math.abs(z - 715) < 5.2 ||
    Math.abs(z - 825) < 4.8 ||
    Math.abs(Math.abs(x) - 235) < 4.6;
  if (onZooPath) return 'zoo_path';
  if (n.y < 0.78) return 'rock';
  return 'grass';
}

export function sampleTerrain(x: number, z: number): TerrainSample {
  const y = terrainHeightAt(x, z);
  const normal = terrainNormalAt(x, z);
  const surface = terrainSurfaceAt(x, z);
  const waterLevel = waterLevelAt(x, z);
  const waterDepth = waterLevel !== null ? Math.max(0, waterLevel - y) : 0;
  return { y, normal, surface, waterLevel, waterDepth };
}

/**
 * Raycast précis contre le terrain 3D continu (analytique instantané dans la ville plate,
 * suivi par marche adaptative + raffinement binaire dans les 4 biomes à relief).
 */
export function raycastTerrain(
  origin: Vec3,
  dir: Vec3,
  maxDist: number
): { dist: number; point: Vec3; normal: Vec3 } | null {
  if (maxDist <= 0) return null;
  const endX = origin.x + dir.x * maxDist;
  const endZ = origin.z + dir.z * maxDist;
  // Raccourci exact si le rayon reste entièrement dans la ville plate (y = 0)
  if (
    Math.abs(origin.x) <= CITY_HALF &&
    Math.abs(origin.z) <= CITY_HALF &&
    Math.abs(endX) <= CITY_HALF &&
    Math.abs(endZ) <= CITY_HALF
  ) {
    if (dir.y >= -0.001) return null;
    const hit = -origin.y / dir.y;
    if (hit <= 0 || hit >= maxDist) return null;
    return {
      dist: hit,
      point: { x: origin.x + dir.x * hit, y: 0, z: origin.z + dir.z * hit },
      normal: { x: 0, y: 1, z: 0 },
    };
  }

  let prevT = 0;
  let prevDiff = origin.y - terrainHeightAt(origin.x, origin.z);
  const stepSize = 2.0;
  for (let t = stepSize; t <= maxDist + stepSize; t += stepSize) {
    const curT = Math.min(maxDist, t);
    const px = origin.x + dir.x * curT;
    const pz = origin.z + dir.z * curT;
    const py = origin.y + dir.y * curT;
    const diff = py - terrainHeightAt(px, pz);
    if (diff <= 0 && prevDiff > 0) {
      let lo = prevT;
      let hi = curT;
      for (let it = 0; it < 7; it++) {
        const mid = (lo + hi) * 0.5;
        const mx = origin.x + dir.x * mid;
        const mz = origin.z + dir.z * mid;
        const my = origin.y + dir.y * mid;
        if (my - terrainHeightAt(mx, mz) > 0) lo = mid;
        else hi = mid;
      }
      const hitT = (lo + hi) * 0.5;
      const hx = origin.x + dir.x * hitT;
      const hz = origin.z + dir.z * hitT;
      const hy = terrainHeightAt(hx, hz);
      return {
        dist: hitT,
        point: { x: hx, y: hy, z: hz },
        normal: terrainNormalAt(hx, hz),
      };
    }
    prevT = curT;
    prevDiff = diff;
    if (curT >= maxDist) break;
  }
  return null;
}

// ============================================================================
// EXTENSION 3D : LISSAGE DE PENTES, OUVRAGES D'ART & SOL SOUTERRAIN MÉTRO
// ============================================================================

export type GradeKind = 'surface' | 'bridge' | 'viaduct' | 'tunnel' | 'underground';

export interface ElevationSampleInput {
  s: number;
  y: number;
  /** Si défini, l'altitude est figée exactement (ex. entrée ville y=0). */
  locked?: boolean;
  /** Plancher strict (ex. tablier de pont au-dessus d'un cours d'eau). */
  minY?: number;
  /** Plafond strict (ex. gabarit de tunnel sous une piste de luge). */
  maxY?: number;
}

/**
 * Lisse un profil en long 1D en garantissant une pente maximale bornée (`maxSlope`, ex. 0,075 rail / 0,105 route)
 * et des raccordements verticaux C1 progressifs tout en respectant les bornes `minY` (ponts) et `maxY` (tunnels).
 */
export function smoothElevationProfile(
  inputs: readonly ElevationSampleInput[],
  maxSlope: number,
  passes = 10
): number[] {
  const n = inputs.length;
  if (n === 0) return [];
  const ys = inputs.map((p) => p.y);
  const locked = inputs.map((p) => !!p.locked);

  // 1. Enveloppe Lipschitz faisable [lo, hi] garantissant pente <= maxSlope avec respect des bornes minY/maxY
  const lo = new Float64Array(n);
  const hi = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = inputs[i];
    lo[i] = p.locked ? p.y : (p.minY ?? -1e6);
    hi[i] = p.locked ? p.y : (p.maxY ?? 1e6);
  }
  for (let i = 1; i < n; i++) {
    if (locked[i]) continue; // un point verrouillé reste une ancre fixe (ex. raccord de boucle)
    const ds = Math.max(0.05, inputs[i].s - inputs[i - 1].s);
    const maxDy = ds * maxSlope;
    hi[i] = Math.min(hi[i], hi[i - 1] + maxDy);
    lo[i] = Math.max(lo[i], lo[i - 1] - maxDy);
  }
  for (let i = n - 2; i >= 0; i--) {
    if (locked[i]) continue;
    const ds = Math.max(0.05, inputs[i + 1].s - inputs[i].s);
    const maxDy = ds * maxSlope;
    hi[i] = Math.min(hi[i], hi[i + 1] + maxDy);
    lo[i] = Math.max(lo[i], lo[i + 1] - maxDy);
  }
  for (let i = 0; i < n; i++) {
    if (lo[i] > hi[i]) {
      const mid = (lo[i] + hi[i]) * 0.5;
      lo[i] = mid;
      hi[i] = mid;
    }
    ys[i] = clamp(ys[i], lo[i], hi[i]);
  }

  // 2. Lissage parabolique doux à l'intérieur de l'enveloppe faisable
  const buf = new Float64Array(n);
  for (let p = 0; p < passes; p++) {
    buf[0] = ys[0];
    buf[n - 1] = ys[n - 1];
    for (let i = 1; i < n - 1; i++) {
      const smoothed = locked[i] ? ys[i] : ys[i - 1] * 0.25 + ys[i] * 0.5 + ys[i + 1] * 0.25;
      buf[i] = clamp(smoothed, lo[i], hi[i]);
    }
    for (let i = 0; i < n; i++) ys[i] = buf[i];
  }

  // 3. Projection bilatérale finale de pente maximale (garantit |dy/ds| <= maxSlope partout)
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < n; i++) {
      if (locked[i]) continue;
      const ds = Math.max(0.05, inputs[i].s - inputs[i - 1].s);
      const maxDy = ds * maxSlope;
      ys[i] = clamp(ys[i], Math.max(lo[i], ys[i - 1] - maxDy), Math.min(hi[i], ys[i - 1] + maxDy));
    }
    for (let i = n - 2; i >= 0; i--) {
      if (locked[i]) continue;
      const ds = Math.max(0.05, inputs[i + 1].s - inputs[i].s);
      const maxDy = ds * maxSlope;
      ys[i] = clamp(ys[i], Math.max(lo[i], ys[i + 1] - maxDy), Math.min(hi[i], ys[i + 1] + maxDy));
    }
  }
  return ys;
}

/** Classe la nature d'un tronçon (surface, pont, viaduc, tunnel, souterrain) par rapport au relief local. */
export function classifyGradeSegment(
  trackY: number,
  groundY: number,
  waterY: number | null
): GradeKind {
  if (trackY < -4.2 && groundY >= -0.6) return 'underground';
  // 0,25 m : une route/voie même légèrement enterrée (0,3 à 1,35 m) restait classée
  // « surface » et traversait la montagne sans tunnel ni paroi. On la traite comme
  // un tunnel/une encaisse ; les tronçons peu profonds sont construits en tranchée ouverte.
  if (trackY < groundY - 0.25) return 'tunnel';
  if (waterY !== null && trackY >= waterY + 0.35) return 'bridge';
  if (trackY > groundY + 1.45) return 'viaduct';
  if (trackY > groundY + 0.55) return 'bridge';
  return 'surface';
}

/** Découpe rectangulaire dans le sol/terrain (trémie d'escalier métro ou bouche de tunnel alpin). */
export interface GroundCutoutSpec {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  /**
   * Rotation de l'ouverture autour de la verticale (radians, repère X+ → Z+).
   * Un portail de tunnel suit le lacet de sa voie : sans elle, la découpe
   * restait un carré aligné sur les axes du monde et mordait le flanc.
   */
  rotY?: number;
  /**
   * Bornes verticales de la découpe. Indispensables pour un portail de tunnel
   * à flanc de montagne : sans elles, la colonne ENTIÈRE de terrain au-dessus
   * du portail disparaît et l'on voit l'intérieur de la montagne.
   */
  minY?: number;
  maxY?: number;
}

const groundCutouts: GroundCutoutSpec[] = [];

export function registerGroundCutout(cutout: GroundCutoutSpec): void {
  if (!groundCutouts.some((c) => c.id === cutout.id)) {
    groundCutouts.push(cutout);
  }
}

export function getGroundCutouts(): readonly GroundCutoutSpec[] {
  return groundCutouts;
}

/** Fournisseurs optionnels de tabliers routiers surélevés (viaducs/ponts B3) et planchers souterrains (métro). */
type DeckHeightProvider = (x: number, z: number) => number | null;
type UndergroundFloorProvider = (x: number, z: number, feetY?: number) => number | null;
type CoveredDeckProvider = (x: number, z: number, feetY?: number) => number | null;

const roadDeckProviders: DeckHeightProvider[] = [];
const undergroundFloorProviders: UndergroundFloorProvider[] = [];
const coveredDeckProviders: CoveredDeckProvider[] = [];

export function registerTransitRoadDeck(provider: DeckHeightProvider): void {
  if (!roadDeckProviders.includes(provider)) roadDeckProviders.push(provider);
}

export function registerUndergroundFloorProvider(provider: UndergroundFloorProvider): void {
  if (!undergroundFloorProviders.includes(provider)) undergroundFloorProviders.push(provider);
}

/** Tablier d'un tunnel routier couvert (B3) : le piéton marche sur la chaussée, pas sur la montagne. */
export function registerCoveredRoadDeck(provider: CoveredDeckProvider): void {
  if (!coveredDeckProviders.includes(provider)) coveredDeckProviders.push(provider);
}

/** Retire le tablier lors de la destruction du monde (évite d'empiler les anciens réseaux). */
export function unregisterCoveredRoadDeck(provider: CoveredDeckProvider): void {
  const index = coveredDeckProviders.indexOf(provider);
  if (index >= 0) coveredDeckProviders.splice(index, 1);
}

/** Altitude de roulement routier (max entre terrain naturel et tabliers de ponts/viaducs B3). */
export function transitRoadHeightAt(x: number, z: number): number {
  let y = terrainHeightAt(x, z);
  for (const fn of roadDeckProviders) {
    const dy = fn(x, z);
    if (dy !== null && dy > y) y = dy;
  }
  return y;
}

/**
 * Hauteur de sol effective pour la physique piétonne/joueur :
 * - À l'intérieur d'une trémie d'escalier ou d'une station souterraine de métro, retourne
 *   le plancher souterrain (négatif) au lieu du sol de surface `y = 0` ;
 * - Sur un pont/viaduc routier, suit le tablier porteur ;
 * - Partout ailleurs, identique à `terrainHeightAt(x, z)`.
 */
export function worldGroundHeightAt(x: number, z: number, feetY?: number): number {
  for (const fn of undergroundFloorProviders) {
    const ug = fn(x, z, feetY);
    if (ug !== null) return ug;
  }
  for (const fn of coveredDeckProviders) {
    const deck = fn(x, z, feetY);
    if (deck !== null) return deck;
  }
  return transitRoadHeightAt(x, z);
}
