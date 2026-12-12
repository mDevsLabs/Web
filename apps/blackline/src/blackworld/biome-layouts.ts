/**
 * ============================================================================
 * IMPLANTATION DES 4 GRANDS BIOMES CARDINAUX DE BLACKWORLD (PUR TS)
 * ============================================================================
 *
 * Génère de manière 100 % déterministe les structures, bâtiments visitables,
 * ponts, pontons, pistes de luge, téléphérique/télésiège, enclos animaliers,
 * volière visitable, lagon aquatique, plaques pédagogiques et végétation riche
 * sur toute la largeur des 4 côtés périphériques :
 *  - Est   (`foret_est`,       x ∈ [+500, +850]) : Grande Forêt-Parc & Ruisseau ;
 *  - Ouest (`montagnes_ouest`, x ∈ [-850, -500]) : Massif Alpin, Luges & Télésiège ;
 *  - Nord  (`lac_nord`,        z ∈ [-850, -500]) : Grand Lac Boréal, 5 Pontons & Îles ;
 *  - Sud   (`zoo_sud`,         z ∈ [+500, +850]) : Grand Bio-Zoo & Petit Train.
 */

import { clamp, seeded } from '../math.ts';
import type { DistrictId, Prop, Vec2, Vec3 } from '../types.ts';
import type { BuildingSpec } from './buildings-data.ts';
import { getBusNetwork } from './bus-layout.ts';
import type { TreeKind, TreePlacement } from './city-layout.ts';
import { CITY_HALF, districtAt } from './districts.ts';
import { getMetroNetwork } from './metro-layout.ts';
import {
  ALPINE_POND_CENTER,
  FOREST_STREAM_WATER_Y,
  forestStreamCenterX,
  LAKE_ISLANDS,
  LAKE_WATER_Y,
  MOUNTAIN_SUMMIT_POS,
  OBSERVATION_TOWER_POS,
  SLED_TRACKS,
  terrainHeightAt,
  terrainNormalAt,
  terrainSurfaceAt,
  TRANSIT_TERRAIN_PADS,
  waterLevelAt,
  ZOO_WATER_POOLS,
} from './terrain.ts';
import { getTramNetwork } from './tram-layout.ts';

export type BiomePropKind =
  | 'wood_bridge'
  | 'pier'
  | 'zoo_arch'
  | 'zoo_fence_wood'
  | 'zoo_fence_rock'
  | 'zoo_glass'
  | 'aviary_rib'
  | 'chairlift_pylon'
  | 'chairlift_station'
  | 'sled_gate'
  | 'sled_ramp'
  | 'sled_banner'
  | 'zoo_plaque'
  | 'zoo_station'
  | 'track_rail'
  | 'park_bench'
  | 'picnic_table'
  | 'lantern_post'
  | 'boulder'
  | 'log_pile'
  | 'buoy'
  | 'lilypad'
  | 'gazebo'
  | 'lighthouse'
  | 'trail_sign'
  | 'brazier'
  | 'snowman'
  | 'snow_groomer'
  | 'parked_snowmobile'
  | 'parked_alpine_4x4';

export interface BiomePropSpec {
  kind: BiomePropKind;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rotY: number;
  district: DistrictId;
  color?: number;
  accent?: number;
  label?: string;
  id?: string;
}

export interface GrassTuftPlacement {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
}

export interface PierSpec {
  id: string;
  name: string;
  x: number;
  zStart: number;
  zEnd: number;
  width: number;
  deckY: number;
  headW: number;
  headD: number;
  fishSpot: Vec3;
  boatSpawn: Vec3;
  kayakSpawn: Vec3;
}

export interface ChairliftPylonSpec {
  x: number;
  y: number;
  z: number;
  height: number;
  yaw: number;
  cableY: number;
}

export interface ZooEnclosureSpec {
  id: string;
  name: string;
  biomeLabel: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  fenceStyle: 'wood' | 'glass' | 'rock' | 'aviary' | 'aquarium';
  hasWalkInGate?: boolean;
  gateX?: number;
  gateZ?: number;
  groundColor: number;
}

export interface ZooPlaqueSpec {
  id: string;
  enclosureId: string;
  title: string;
  species: string;
  habitat: string;
  diet: string;
  status: string;
  description: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

export interface ZooTrainStation {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  stopIndex: number;
}

export interface BiomeNavAnchor {
  x: number;
  z: number;
  tag: 'sidewalk' | 'plaza' | 'building_door';
  neighbors?: number[];
}

export interface BiomeLayoutData {
  buildings: BuildingSpec[];
  trees: TreePlacement[];
  props: BiomePropSpec[];
  colliders: Prop[];
  grass: GrassTuftPlacement[];
  piers: PierSpec[];
  chairliftLine: { start: Vec3; end: Vec3; pylons: ChairliftPylonSpec[] };
  enclosures: ZooEnclosureSpec[];
  plaques: ZooPlaqueSpec[];
  trainWaypoints: Vec3[];
  trainStations: ZooTrainStation[];
  aviaryGate: { x: number; y: number; z: number; minX: number; maxX: number; minZ: number; maxZ: number };
  navAnchors: BiomeNavAnchor[];
}

export const PIER_XS = [-360, -180, 0, 180, 360] as const;

export const CHAIRLIFT_START: Readonly<Vec3> = { x: -538, y: 1.0, z: -2 };
export const CHAIRLIFT_END: Readonly<Vec3> = { x: -792, y: 44.2, z: -18 };

export const ZOO_ENCLOSURES: readonly ZooEnclosureSpec[] = [
  {
    id: 'savane',
    name: 'GRANDE SAVANE AFRICAINE',
    biomeLabel: 'Savane & Kopjes',
    minX: -468,
    maxX: -252,
    minZ: 558,
    maxZ: 696,
    fenceStyle: 'wood',
    groundColor: 0xc29e5e,
  },
  {
    id: 'banquise',
    name: 'BANQUISE POLAIRE',
    biomeLabel: 'Arctique & Bassin Glacé',
    minX: -222,
    maxX: -18,
    minZ: 558,
    maxZ: 696,
    fenceStyle: 'glass',
    groundColor: 0xdcebf4,
  },
  {
    id: 'canyon',
    name: 'CANYON & FORÊT TEMPÉRÉE',
    biomeLabel: 'Monts & Pinède',
    minX: 18,
    maxX: 222,
    minZ: 558,
    maxZ: 696,
    fenceStyle: 'rock',
    groundColor: 0x8f7455,
  },
  {
    id: 'marais',
    name: 'MARAIS & JUNGLE TROPICALE',
    biomeLabel: 'Bayou & Canopée',
    minX: 252,
    maxX: 468,
    minZ: 558,
    maxZ: 696,
    fenceStyle: 'wood',
    groundColor: 0x4b6e3c,
  },
  {
    id: 'voliere',
    name: 'GRANDE VOLIÈRE DÔME',
    biomeLabel: 'Volière Visitable Intérieure',
    minX: -456,
    maxX: -22,
    minZ: 728,
    maxZ: 814,
    fenceStyle: 'aviary',
    hasWalkInGate: true,
    gateX: -240,
    gateZ: 728,
    groundColor: 0x5c8047,
  },
  {
    id: 'lagon',
    name: 'GRAND LAGON & RÉCIF AQUATIQUE',
    biomeLabel: 'Galerie Sous-Marine',
    minX: 22,
    maxX: 456,
    minZ: 728,
    maxZ: 814,
    fenceStyle: 'aquarium',
    groundColor: 0x6ec2c7,
  },
];

let cachedBiomeLayouts: BiomeLayoutData | null = null;
let cachedTransitNoTreeCircles: { x: number; z: number; rSq: number }[] | null = null;

/**
 * Retourne `true` si `(x, z)` empiète sur le gabarit dégagé (±14 m) des voies T3,
 * routes B3, arrêts, gares/dépôts ou bouches de métro (empêche tout arbre/rocher dans les stations).
 */
function isInsideTransitClearance(x: number, z: number): boolean {
  if (!cachedTransitNoTreeCircles) {
    const list: { x: number; z: number; rSq: number }[] = [];
    const push = (cx: number, cz: number, r: number) => {
      list.push({ x: cx, z: cz, rSq: r * r });
    };
    const tram = getTramNetwork();
    for (const track of [tram.lines.T3.outbound, tram.lines.T3.inbound, ...tram.lines.T3.depots.flatMap((dp) => dp.sidings.map((sd) => sd.track))]) {
      for (const pt of track.points) {
        if (Math.abs(pt.x) > 495 || Math.abs(pt.z) > 495) push(pt.x, pt.z, 14.5);
      }
    }
    for (const st of tram.lines.T3.stops) push(st.x, st.z, 20);
    for (const dp of tram.lines.T3.depots) {
      for (let ox = -dp.w * 0.5; ox <= dp.w * 0.5; ox += 12) {
        push(dp.x + ox, dp.z, 20);
      }
    }
    const bus = getBusNetwork();
    for (const route of [bus.routes.B3_outbound, bus.routes.B3_inbound]) {
      for (const pt of route.points) {
        if (Math.abs(pt.x) > 495 || Math.abs(pt.z) > 495) push(pt.x, pt.z, 14.5);
      }
    }
    for (const st of bus.stops) {
      if (st.lineId === 'B3') push(st.x, st.z, 20);
    }
    for (const st of bus.stations) {
      if (Math.abs(st.x) > 495 || Math.abs(st.z) > 495) {
        for (let oz = -st.d * 0.5; oz <= st.d * 0.5; oz += 12) {
          push(st.x, st.z + oz, 20);
        }
      }
    }
    for (const pad of TRANSIT_TERRAIN_PADS) {
      push(pad.x, pad.z, Math.hypot(pad.hw, pad.hd) + 4);
    }
    const metro = getMetroNetwork();
    for (const c of metro.portalCutouts) {
      if (Math.abs(c.x) > 480 || Math.abs(c.z) > 480) push(c.x, c.z, 13.5);
    }
    cachedTransitNoTreeCircles = list;
  }
  for (const c of cachedTransitNoTreeCircles) {
    const dx = x - c.x;
    const dz = z - c.z;
    if (dx * dx + dz * dz < c.rSq) return true;
  }
  return false;
}

function pushBox(
  colliders: Prop[],
  kind: Prop['kind'],
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  district: DistrictId,
  extra?: Partial<Prop>
): void {
  colliders.push({
    kind,
    x,
    y,
    z,
    w,
    h,
    d,
    color: 0x6b5c49,
    collisionOnly: true,
    district,
    ...extra,
  });
}

function buildPerimeterBuildings(): BuildingSpec[] {
  const towH = terrainHeightAt(OBSERVATION_TOWER_POS.x, OBSERVATION_TOWER_POS.z);
  const forestStationY = terrainHeightAt(556, 26);
  const forestBuvetteY = terrainHeightAt(612, -226);
  const baseChaletY = terrainHeightAt(-534, 24);
  const westSecoursY = terrainHeightAt(-546, -184);
  const lakeBoathouseY = terrainHeightAt(26, -514);
  return [
    // ── EST : FORÊT ──
    {
      id: 'foret-garde-pavillon',
      name: 'PAVILLON DES GARDES FORESTIERS',
      archetype: 'ranger_station',
      district: 'foret_est',
      x: 556,
      z: 26,
      w: 18,
      d: 14,
      floors: 1,
      enterable: true,
      color: 0x735338,
      accent: 0x68c468,
      facadeStyle: 'wood',
      shape: 'gable_roof',
      roofColor: 0x3b4d37,
      baseY: Number(forestStationY.toFixed(2)),
    },
    {
      id: 'foret-belvedere-tour',
      name: 'BELVÉDÈRE DE LA CANOPÉE',
      archetype: 'observation_tower',
      district: 'foret_est',
      x: OBSERVATION_TOWER_POS.x,
      z: OBSERVATION_TOWER_POS.z,
      w: 12,
      d: 12,
      floors: 3,
      enterable: true,
      color: 0x7e5a3b,
      accent: 0xa6e067,
      facadeStyle: 'wood',
      shape: 'gable_roof',
      roofColor: 0x45583d,
      baseY: Number(towH.toFixed(2)),
    },
    {
      id: 'foret-buvette-clairiere',
      name: 'BUVETTE DE LA CLAIRIÈRE',
      archetype: 'bakery_cafe',
      district: 'foret_est',
      x: 612,
      z: -226,
      w: 14,
      d: 12,
      floors: 1,
      enterable: true,
      color: 0x876240,
      accent: 0xffd07a,
      facadeStyle: 'wood',
      shape: 'gable_roof',
      roofColor: 0x5c3e2b,
      baseY: Number(forestBuvetteY.toFixed(2)),
    },

    // ── OUEST : MONTAGNES ──
    {
      id: 'mont-chalet-station',
      name: 'CHALET DU TÉLÉSIÈGE',
      archetype: 'mountain_chalet',
      district: 'montagnes_ouest',
      x: -534,
      z: 24,
      w: 18,
      d: 14,
      floors: 2,
      enterable: true,
      color: 0x7c5335,
      accent: 0xffa44f,
      facadeStyle: 'wood',
      shape: 'gable_roof',
      roofColor: 0xdfe9ef,
      baseY: Number(baseChaletY.toFixed(2)),
    },
    {
      id: 'mont-refuge-sommet',
      name: 'REFUGE DES GLACIERS · 44 M',
      archetype: 'mountain_chalet',
      district: 'montagnes_ouest',
      x: MOUNTAIN_SUMMIT_POS.x,
      z: MOUNTAIN_SUMMIT_POS.z,
      w: 18,
      d: 14,
      floors: 2,
      enterable: true,
      color: 0x6f4a30,
      accent: 0xffb361,
      facadeStyle: 'wood',
      shape: 'gable_roof',
      roofColor: 0xeaf4fa,
      baseY: MOUNTAIN_SUMMIT_POS.y,
    },
    {
      id: 'mont-secours-alpin',
      name: 'POSTE SECOURS ALPIN',
      archetype: 'ranger_station',
      district: 'montagnes_ouest',
      x: -546,
      z: -184,
      w: 14,
      d: 12,
      floors: 1,
      enterable: true,
      color: 0x994134,
      accent: 0xff7057,
      facadeStyle: 'wood',
      shape: 'gable_roof',
      roofColor: 0xdce8ef,
      baseY: Number(westSecoursY.toFixed(2)),
    },

    // ── NORD : LAC BORÉAL ──
    {
      id: 'lac-capitainerie',
      name: 'CAPITAINERIE & NAUTIQUE',
      archetype: 'lake_boathouse',
      district: 'lac_nord',
      x: 26,
      z: -514,
      w: 18,
      d: 12,
      floors: 1,
      enterable: true,
      color: 0x4b6e7d,
      accent: 0x67dcff,
      facadeStyle: 'wood',
      shape: 'gable_roof',
      roofColor: 0x2c4857,
      baseY: Number(lakeBoathouseY.toFixed(2)),
    },

    // ── SUD : BIO-ZOO ──
    {
      id: 'zoo-pavillon-accueil',
      name: 'CENTRE BIO-ZOO & NURSERIE',
      archetype: 'zoo_pavilion',
      district: 'zoo_sud',
      x: 34,
      z: 538,
      w: 18,
      d: 14,
      floors: 2,
      enterable: true,
      color: 0xd9c7a3,
      accent: 0x6ce39a,
      facadeStyle: 'plaster',
      shape: 'gable_roof',
      roofColor: 0x4e7048,
      baseY: 0,
    },
    {
      id: 'zoo-bistro-savane',
      name: 'BISTRO DE LA SAVANE',
      archetype: 'bakery_cafe',
      district: 'zoo_sud',
      x: -36,
      z: 538,
      w: 16,
      d: 12,
      floors: 1,
      enterable: true,
      color: 0xcba875,
      accent: 0xffc663,
      facadeStyle: 'wood',
      awningColor: 0xd67c35,
      baseY: 0,
    },
    {
      id: 'zoo-clinique-vet',
      name: 'CLINIQUE VÉTÉRINAIRE DU ZOO',
      archetype: 'clinic',
      district: 'zoo_sud',
      x: -220,
      z: 538,
      w: 16,
      d: 12,
      floors: 1,
      enterable: true,
      color: 0xe3e8e4,
      accent: 0x57dbab,
      facadeStyle: 'plaster',
      baseY: 0,
    },
  ];
}

function buildForestFeatures(
  buildings: readonly BuildingSpec[],
  trees: TreePlacement[],
  props: BiomePropSpec[],
  colliders: Prop[],
  grass: GrassTuftPlacement[],
  navAnchors: BiomeNavAnchor[]
): void {
  const rand = seeded(4801);
  // 1. Trois ponts en bois enjambant le Ruisseau d'Émeraude sur les allées principales
  for (const bridgeZ of [-210, 0, 210]) {
    const cx = forestStreamCenterX(bridgeZ);
    const bankY = Math.max(terrainHeightAt(cx - 10, bridgeZ), terrainHeightAt(cx + 10, bridgeZ), FOREST_STREAM_WATER_Y + 0.72);
    props.push({
      kind: 'wood_bridge',
      x: cx,
      y: bankY,
      z: bridgeZ,
      w: 18.5,
      h: 0.45,
      d: 7.4,
      rotY: 0,
      district: 'foret_est',
      label: bridgeZ === 0 ? 'PONT DE L’ÉMERAUDE' : 'PASSERELLE FORESTIÈRE',
    });
    // Tablier praticable + rampes douces aux extrémités
    pushBox(colliders, 'bridge', cx, bankY - 0.16, bridgeZ, 18.2, 0.24, 7.2, 'foret_est', { topWalkable: true });
    pushBox(colliders, 'wood', cx - 10.2, bankY - 0.34, bridgeZ, 2.4, 0.22, 7.2, 'foret_est', { topWalkable: true });
    pushBox(colliders, 'wood', cx + 10.2, bankY - 0.34, bridgeZ, 2.4, 0.22, 7.2, 'foret_est', { topWalkable: true });
    // Garde-corps bois latéraux
    pushBox(colliders, 'railing', cx, bankY + 0.08, bridgeZ - 3.45, 18.2, 0.96, 0.22, 'foret_est', { noVault: true });
    pushBox(colliders, 'railing', cx, bankY + 0.08, bridgeZ + 3.45, 18.2, 0.96, 0.22, 'foret_est', { noVault: true });
    // Lanternes aux angles du pont
    for (const sx of [-8.6, 8.6]) {
      for (const sz of [-3.3, 3.3]) {
        props.push({
          kind: 'lantern_post',
          x: cx + sx,
          y: bankY,
          z: bridgeZ + sz,
          w: 0.4,
          h: 2.8,
          d: 0.4,
          rotY: 0,
          district: 'foret_est',
        });
      }
    }
    navAnchors.push({ x: cx - 13, z: bridgeZ, tag: 'sidewalk' }, { x: cx + 13, z: bridgeZ, tag: 'sidewalk' });
  }

  // 2. Mobilier forestier le long des sentiers et clairières
  const picnicSpots: [number, number][] = [
    [544, 6],
    [588, -14],
    [604, -206],
    [664, 152],
    [712, -118],
    [742, 66],
  ];
  for (const [px, pz] of picnicSpots) {
    if (isInsideTransitClearance(px, pz)) continue;
    const py = terrainHeightAt(px, pz);
    props.push({
      kind: 'picnic_table',
      x: px,
      y: py,
      z: pz,
      w: 2.2,
      h: 0.8,
      d: 1.8,
      rotY: (rand() - 0.5) * 0.8,
      district: 'foret_est',
    });
    pushBox(colliders, 'wood', px, py, pz, 2.0, 0.8, 1.5, 'foret_est');
  }

  for (let i = 0; i < 24; i++) {
    const zPos = -410 + i * 36;
    const xPos = i % 2 === 0 ? 526 : 692;
    if (Math.abs(xPos - forestStreamCenterX(zPos)) < 16) continue;
    if (isInsideTransitClearance(xPos, zPos)) continue;
    const py = terrainHeightAt(xPos, zPos);
    props.push({
      kind: 'park_bench',
      x: xPos,
      y: py,
      z: zPos,
      w: 2.0,
      h: 0.9,
      d: 0.7,
      rotY: i % 2 === 0 ? Math.PI / 2 : 0,
      district: 'foret_est',
    });
    pushBox(colliders, 'bench', xPos, py, zPos, 1.8, 0.85, 0.7, 'foret_est');
  }

  for (const [sx, sz] of [[522, 8], [522, -202], [522, 202], [734, 42]]) {
    if (isInsideTransitClearance(sx, sz)) continue;
    props.push({
      kind: 'trail_sign',
      x: sx,
      y: terrainHeightAt(sx, sz),
      z: sz,
      w: 0.8,
      h: 2.3,
      d: 0.4,
      rotY: -0.35,
      district: 'foret_est',
    });
  }

  // Rochers granitiques & rondins moussus
  for (let i = 0; i < 72; i++) {
    const rx = 532 + rand() * 305;
    const rz = -468 + rand() * 936;
    if (Math.abs(rx - forestStreamCenterX(rz)) < 9) continue;
    if (Math.abs(rz) < 9 || Math.abs(rz - 210) < 8 || Math.abs(rz + 210) < 8) continue;
    if (buildings.some((b) => Math.abs(rx - b.x) < b.w && Math.abs(rz - b.z) < b.d)) continue;
    if (isInsideTransitClearance(rx, rz)) continue;
    const ry = terrainHeightAt(rx, rz);
    const isLog = i % 3 === 0;
    const size = 1.2 + rand() * 2.1;
    props.push({
      kind: isLog ? 'log_pile' : 'boulder',
      x: rx,
      y: ry,
      z: rz,
      w: size,
      h: isLog ? 0.68 : size * 0.65,
      d: isLog ? 3.2 : size,
      rotY: rand() * Math.PI * 2,
      district: 'foret_est',
    });
    if (size > 1.85) {
      pushBox(colliders, 'rock', rx, ry, rz, size * 0.85, size * 0.6, size * 0.85, 'foret_est');
    }
  }

  // 3. Plantation dense & stratifiée (Chênes, Hêtres, Bouleaux, Érables automnaux, Épicéas géants, Saules, Buissons à baies/fleuris, Souches moussues)
  const speciesPool: TreeKind[] = [
    'oak',
    'beech',
    'birch',
    'pine',
    'maple',
    'giant_spruce',
    'oak',
    'beech',
    'maple',
    'cypress',
    'giant_spruce',
  ];
  let placed = 0;
  let attempts = 0;
  while (placed < 1650 && attempts < 4800) {
    attempts++;
    const x = 514 + rand() * 326;
    const z = -478 + rand() * 956;
    if (x < CITY_HALF + 8) continue;
    // Garder les sentiers balisés, le lit du ruisseau et les clairières dégagés
    const dStream = Math.abs(x - forestStreamCenterX(z));
    if (dStream < 7.5) continue;
    if (Math.abs(z) < 6.4 && x < 775) continue;
    if ((Math.abs(z - 210) < 5.6 || Math.abs(z + 210) < 5.6) && x < 790) continue;
    if (Math.abs(Math.hypot(x - 665, z) - 165) < 5.2) continue;
    if (buildings.some((b) => Math.abs(x - b.x) < b.w * 0.72 + 4 && Math.abs(z - b.z) < b.d * 0.72 + 4)) continue;
    if (isInsideTransitClearance(x, z)) continue;

    const surf = terrainSurfaceAt(x, z);
    const y = terrainHeightAt(x, z);
    let kind: TreeKind;
    const rKind = rand();
    if (dStream < 13.5) {
      kind = rKind < 0.36 ? 'reed' : rKind < 0.68 ? 'willow' : rKind < 0.85 ? 'fern' : 'flowering_bush';
    } else if (rKind < 0.18) {
      kind = 'fern';
    } else if (rKind < 0.28) {
      kind = 'berry_bush';
    } else if (rKind < 0.37) {
      kind = 'flowering_bush';
    } else if (rKind < 0.43) {
      kind = 'bush';
    } else if (rKind < 0.48) {
      kind = 'mossy_stump';
    } else {
      kind = speciesPool[Math.floor(rand() * speciesPool.length)];
    }
    if (surf === 'gravel_path') continue;
    const scale =
      kind === 'fern' || kind === 'reed' || kind === 'mossy_stump'
        ? 0.85 + rand() * 0.55
        : kind === 'berry_bush' || kind === 'flowering_bush'
          ? 0.85 + rand() * 0.48
          : kind === 'giant_spruce'
            ? 0.95 + rand() * 0.45
            : kind === 'oak' || kind === 'maple'
              ? 0.92 + rand() * 0.52
              : 0.85 + rand() * 0.48;
    const isNonBlockingPlant =
      kind === 'fern' || kind === 'reed' || kind === 'berry_bush' || kind === 'flowering_bush' || kind === 'mossy_stump';
    trees.push({
      x,
      y,
      z,
      scale,
      rotY: rand() * Math.PI * 2,
      district: 'foret_est',
      kind,
      solid: !isNonBlockingPlant,
    });
    placed++;
  }

  // 4. Tapis d'herbes hautes & fleurs des bois (instancié GPU)
  for (let i = 0; i < 3000; i++) {
    const gx = 510 + rand() * 332;
    const gz = -480 + rand() * 960;
    if (Math.abs(gx - forestStreamCenterX(gz)) < 6.8) continue;
    if (terrainSurfaceAt(gx, gz) === 'gravel_path') continue;
    if (buildings.some((b) => Math.abs(gx - b.x) < b.w * 0.58 && Math.abs(gz - b.z) < b.d * 0.58)) continue;
    grass.push({
      x: gx,
      y: terrainHeightAt(gx, gz),
      z: gz,
      scale: 0.75 + rand() * 0.7,
      rotY: rand() * Math.PI * 2,
    });
  }

  navAnchors.push(
    { x: 540, z: 0, tag: 'sidewalk' },
    { x: 590, z: 0, tag: 'sidewalk' },
    // Berge Est, au-delà de la rampe du pont de l'Émeraude (x = 675 tombait sur son tablier).
    { x: Math.round(forestStreamCenterX(0)) + 26, z: 0, tag: 'sidewalk' },
    { x: 745, z: 32, tag: 'building_door' },
    { x: 612, z: -210, tag: 'building_door' },
    { x: 640, z: 210, tag: 'sidewalk' }
  );
}

function buildMountainFeatures(
  buildings: readonly BuildingSpec[],
  trees: TreePlacement[],
  props: BiomePropSpec[],
  colliders: Prop[],
  navAnchors: BiomeNavAnchor[]
): { start: Vec3; end: Vec3; pylons: ChairliftPylonSpec[] } {
  const rand = seeded(7109);

  // 1. Pylônes et gares du Télésiège Alpin
  const pylons: ChairliftPylonSpec[] = [];
  const dx = CHAIRLIFT_END.x - CHAIRLIFT_START.x;
  const dz = CHAIRLIFT_END.z - CHAIRLIFT_START.z;
  const yaw = Math.atan2(dx, dz);
  const steps = 8;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const px = CHAIRLIFT_START.x + dx * t;
    const pz = CHAIRLIFT_START.z + dz * t;
    const groundY = terrainHeightAt(px, pz);
    const cableY = CHAIRLIFT_START.y + 4.4 + (CHAIRLIFT_END.y - CHAIRLIFT_START.y) * t;
    const h = Math.max(5.5, cableY - groundY + 1.2);
    pylons.push({ x: px, y: groundY, z: pz, height: h, yaw, cableY });
    props.push({
      kind: 'chairlift_pylon',
      x: px,
      y: groundY,
      z: pz,
      w: 1.4,
      h,
      d: 1.4,
      rotY: yaw,
      district: 'montagnes_ouest',
    });
    pushBox(colliders, 'steel', px, groundY, pz, 1.1, h, 1.1, 'montagnes_ouest');
  }

  for (const station of [CHAIRLIFT_START, CHAIRLIFT_END]) {
    props.push({
      kind: 'chairlift_station',
      x: station.x,
      y: terrainHeightAt(station.x, station.z),
      z: station.z,
      w: 8.2,
      h: 4.8,
      d: 7.4,
      rotY: yaw,
      district: 'montagnes_ouest',
    });
  }

  // 2. Portiques de départ/arrivée, tremplins et banderoles de slalom des 2 pistes de luge
  for (const track of SLED_TRACKS) {
    const startPt = track.points[0];
    const nextPt = track.points[1];
    const startYaw = Math.atan2(nextPt.x - startPt.x, nextPt.z - startPt.z);
    props.push({
      kind: 'sled_gate',
      id: `sled-start-${track.id}`,
      x: startPt.x,
      y: terrainHeightAt(startPt.x, startPt.z),
      z: startPt.z,
      w: track.points[0].width * 0.72,
      h: 4.2,
      d: 1.2,
      rotY: startYaw,
      district: 'montagnes_ouest',
      accent: track.id === 'lynx' ? 0x35c9ff : 0xff773b,
      label: `DÉPART · ${track.name}`,
    });

    const endPt = track.points[track.points.length - 1];
    const prevEnd = track.points[track.points.length - 2];
    const endYaw = Math.atan2(endPt.x - prevEnd.x, endPt.z - prevEnd.z);
    props.push({
      kind: 'sled_gate',
      id: `sled-finish-${track.id}`,
      x: endPt.x,
      y: terrainHeightAt(endPt.x, endPt.z),
      z: endPt.z,
      w: endPt.width * 0.75,
      h: 4.2,
      d: 1.2,
      rotY: endYaw,
      district: 'montagnes_ouest',
      accent: 0x62f29b,
      label: `ARRIVÉE · ${track.name}`,
    });

    // Tremplins en bois + jalons orange fluo en bordure de piste
    for (let i = 1; i < track.points.length - 1; i++) {
      const p = track.points[i];
      const n = track.points[i + 1];
      const segYaw = Math.atan2(n.x - p.x, n.z - p.z);
      const sideX = Math.cos(segYaw);
      const sideZ = -Math.sin(segYaw);
      for (const s of [-1, 1] as const) {
        const bx = p.x + sideX * s * (p.width * 0.48);
        const bz = p.z + sideZ * s * (p.width * 0.48);
        props.push({
          kind: 'sled_banner',
          x: bx,
          y: terrainHeightAt(bx, bz),
          z: bz,
          w: 0.6,
          h: 2.1,
          d: 2.8,
          rotY: segYaw,
          district: 'montagnes_ouest',
          accent: track.id === 'lynx' ? 0x38cfff : 0xff6e2b,
        });
      }
      if (p.jumpBoost) {
        props.push({
          kind: 'sled_ramp',
          x: p.x,
          y: terrainHeightAt(p.x, p.z),
          z: p.z,
          w: p.width * 0.56,
          h: 0.9,
          d: 6.2,
          rotY: segYaw,
          district: 'montagnes_ouest',
        });
      }
    }
  }

  // 3. Passerelle alpine près du lac gelé d'altitude
  const pondDockY = ALPINE_POND_CENTER.y + 0.3;
  props.push({
    kind: 'wood_bridge',
    x: ALPINE_POND_CENTER.x + 28,
    y: pondDockY,
    z: ALPINE_POND_CENTER.z - 22,
    w: 11,
    h: 0.4,
    d: 3.6,
    rotY: 0.45,
    district: 'montagnes_ouest',
    label: 'PONT DU LAC GELÉ',
  });

  // Braseros chauds devant les chalets
  for (const [bx, bz] of [
    [-524, 18],
    [-792, -10],
  ]) {
    const by = terrainHeightAt(bx, bz);
    props.push({ kind: 'brazier', x: bx, y: by, z: bz, w: 0.9, h: 1.2, d: 0.9, rotY: 0, district: 'montagnes_ouest' });
    pushBox(colliders, 'brazier', bx, by, bz, 0.9, 1.2, 0.9, 'montagnes_ouest');
  }

  // 3b. Véhicules alpins statiques (non conduisibles : dameuses, motoneiges, 4×4 chasse-neige) & bonhommes de neige
  const canPlaceAlpineProp = (px: number, pz: number): boolean => {
    const surf = terrainSurfaceAt(px, pz);
    if (surf === 'sled_track' || surf === 'ice_pond') return false;
    if (isInsideTransitClearance(px, pz)) return false;
    if (buildings.some((b) => Math.abs(px - b.x) < b.w * 0.58 + 2.2 && Math.abs(pz - b.z) < b.d * 0.58 + 2.2)) {
      return false;
    }
    return terrainNormalAt(px, pz).y >= 0.78;
  };

  // Dameuses / chenillettes statiques près de l'esplanade et du sommet
  const groomerSpots: readonly [number, number, number][] = [
    [-556, 36, 0.35],
    [-564, -46, -0.52],
    [-788, -36, 1.1],
  ];
  for (const [gx, gz, gRot] of groomerSpots) {
    if (!canPlaceAlpineProp(gx, gz)) continue;
    const gy = terrainHeightAt(gx, gz);
    props.push({
      kind: 'snow_groomer',
      x: gx,
      y: gy,
      z: gz,
      w: 3.4,
      h: 2.8,
      d: 5.4,
      rotY: gRot,
      district: 'montagnes_ouest',
      accent: 0xd93b2b,
    });
    pushBox(colliders, 'vehicle', gx, gy, gz, 3.3, 2.7, 5.0, 'montagnes_ouest');
  }

  // 4×4 alpins de secours (non conduisibles) garés à la station de base
  const alpine4x4Spots: readonly [number, number, number][] = [
    [-518, -28, Math.PI / 2],
    [-518, 32, Math.PI / 2 - 0.18],
    [-546, 52, 0.25],
  ];
  for (const [vx, vz, vRot] of alpine4x4Spots) {
    if (!canPlaceAlpineProp(vx, vz)) continue;
    const vy = terrainHeightAt(vx, vz);
    props.push({
      kind: 'parked_alpine_4x4',
      x: vx,
      y: vy,
      z: vz,
      w: 2.15,
      h: 2.05,
      d: 4.75,
      rotY: vRot,
      district: 'montagnes_ouest',
      accent: 0xe8edf2,
    });
    pushBox(colliders, 'vehicle', vx, vy, vz, 2.2, 2.0, 4.6, 'montagnes_ouest');
  }

  // Motoneiges statiques garées près des chalets et du lac gelé
  const snowmobileSpots: readonly [number, number, number][] = [
    [-532, 24, -0.6],
    [-528, 28, -0.45],
    [-548, -22, 0.8],
    [-612, 256, 2.2],
    [-798, -2, 1.4],
    [-802, -32, 0.9],
  ];
  for (const [sx, sz, sRot] of snowmobileSpots) {
    if (!canPlaceAlpineProp(sx, sz)) continue;
    const sy = terrainHeightAt(sx, sz);
    props.push({
      kind: 'parked_snowmobile',
      x: sx,
      y: sy,
      z: sz,
      w: 1.15,
      h: 1.2,
      d: 2.7,
      rotY: sRot,
      district: 'montagnes_ouest',
      accent: sRot > 0 ? 0x2a78c9 : 0xe3542b,
    });
    pushBox(colliders, 'vehicle', sx, sy, sz, 1.25, 1.15, 2.5, 'montagnes_ouest');
  }

  // Bonhommes de neige autour des chalets, du lac gelé et des clairières alpines
  const snowmanSpots: readonly [number, number, number][] = [
    [-526, 10, 0.5],
    [-544, 18, -0.4],
    [-552, -16, 0.9],
    [-572, 24, 1.2],
    [-592, -32, -0.8],
    [-604, 248, 2.5],
    [-656, 260, -1.7],
    [-644, 304, 0.2],
    [-786, -6, 1.8],
    [-812, -26, 0.4],
    [-796, -42, -0.5],
    [-678, -68, 1.1],
    [-622, 68, -1.2],
    [-718, 118, 0.7],
  ];
  const scarfColors = [0xd93b32, 0x2b7ec9, 0x3b8f52, 0xe69f28, 0x8a42a8];
  snowmanSpots.forEach(([smx, smz, smRot], idx) => {
    if (!canPlaceAlpineProp(smx, smz)) return;
    const smy = terrainHeightAt(smx, smz);
    props.push({
      kind: 'snowman',
      x: smx,
      y: smy,
      z: smz,
      w: 1.1,
      h: 2.05,
      d: 1.1,
      rotY: smRot,
      district: 'montagnes_ouest',
      accent: scarfColors[idx % scarfColors.length],
    });
    pushBox(colliders, 'snowman', smx, smy, smz, 1.0, 1.9, 1.0, 'montagnes_ouest');
  });

  // 4. Sapins alpins enneigés & rochers granitiques hors pistes
  let treeCount = 0;
  let attempts = 0;
  while (treeCount < 480 && attempts < 2600) {
    attempts++;
    const x = -838 + rand() * 322;
    const z = -475 + rand() * 950;
    const surf = terrainSurfaceAt(x, z);
    if (surf === 'sled_track' || surf === 'ice_pond' || surf === 'rock' || surf === 'gravel_path') continue;
    const y = terrainHeightAt(x, z);
    if (y > 41) continue;
    if (Math.abs(z - -8) < 12 && Math.abs(x - -665) < 140) continue; // Couloir libre sous le télésiège
    if (buildings.some((b) => Math.abs(x - b.x) < b.w * 0.75 + 4 && Math.abs(z - b.z) < b.d * 0.75 + 4)) continue;
    if (isInsideTransitClearance(x, z)) continue;
    const n = terrainNormalAt(x, z);
    if (n.y < 0.76) continue;
    trees.push({
      x,
      y,
      z,
      scale: 0.78 + rand() * 0.56,
      rotY: rand() * Math.PI * 2,
      district: 'montagnes_ouest',
      kind: 'snow_pine',
      solid: true,
    });
    treeCount++;
  }

  for (let i = 0; i < 65; i++) {
    const rx = -835 + rand() * 320;
    const rz = -470 + rand() * 940;
    if (terrainSurfaceAt(rx, rz) === 'sled_track' || isInsideTransitClearance(rx, rz)) continue;
    const ry = terrainHeightAt(rx, rz);
    const s = 1.4 + rand() * 2.4;
    props.push({ kind: 'boulder', x: rx, y: ry, z: rz, w: s, h: s * 0.75, d: s, rotY: rand() * 6, district: 'montagnes_ouest' });
    if (s > 2.2) pushBox(colliders, 'rock', rx, ry, rz, s * 0.85, s * 0.65, s * 0.85, 'montagnes_ouest');
  }

  navAnchors.push(
    { x: -532, z: 4, tag: 'building_door' },
    { x: -540, z: -48, tag: 'sidewalk' },
    { x: -796, z: -18, tag: 'building_door' }
  );

  return { start: { ...CHAIRLIFT_START }, end: { ...CHAIRLIFT_END }, pylons };
}

function buildNorthLakeFeatures(
  buildings: readonly BuildingSpec[],
  trees: TreePlacement[],
  props: BiomePropSpec[],
  colliders: Prop[],
  navAnchors: BiomeNavAnchor[]
): PierSpec[] {
  const rand = seeded(8353);
  const piers: PierSpec[] = [];
  const pierNames = [
    'PONTON OUEST DES SAULES',
    'PONTON DES BARQUES',
    'GRAND PONTON CENTRAL',
    'PONTON DU BELVÉDÈRE',
    'PONTON EST DES ROSEAUX',
  ];

  // 1. 5 grands pontons en bois sur pilotis s'avançant sur le Lac Boréal
  PIER_XS.forEach((px, idx) => {
    const zStart = -516;
    const zEnd = -562;
    const deckY = LAKE_WATER_Y + 0.78; // +0.43 m net au-dessus de l'eau
    const centerZ = (zStart + zEnd) / 2;
    const len = zStart - zEnd;
    const width = 5.4;
    const headW = 11.4;
    const headD = 6.2;

    props.push({
      kind: 'pier',
      id: `pier-${idx}`,
      x: px,
      y: deckY,
      z: centerZ,
      w: width,
      h: 0.24,
      d: len,
      rotY: 0,
      district: 'lac_nord',
      label: pierNames[idx],
    });
    // Tablier principal du ponton + plateforme terminale en T
    pushBox(colliders, 'pier', px, deckY - 0.16, centerZ, width, 0.24, len + 2, 'lac_nord', { topWalkable: true });
    pushBox(colliders, 'pier', px, deckY - 0.16, zEnd - headD / 2, headW, 0.24, headD, 'lac_nord', { topWalkable: true });
    // Rampe d'accès douce depuis la berge (-514 à -517)
    pushBox(colliders, 'pier', px, deckY - 0.34, zStart + 2.0, width, 0.22, 4.2, 'lac_nord', { topWalkable: true });
    // Banc & lanternes sur chaque ponton
    props.push({
      kind: 'park_bench',
      x: px - headW * 0.28,
      y: deckY + 0.08,
      z: zEnd - headD * 0.45,
      w: 2.0,
      h: 0.9,
      d: 0.7,
      rotY: 0,
      district: 'lac_nord',
    });
    for (const sx of [-headW * 0.42, headW * 0.42]) {
      props.push({
        kind: 'lantern_post',
        x: px + sx,
        y: deckY + 0.08,
        z: zEnd - headD * 0.75,
        w: 0.4,
        h: 2.6,
        d: 0.4,
        rotY: 0,
        district: 'lac_nord',
      });
    }

    piers.push({
      id: `pier-${idx}`,
      name: pierNames[idx],
      x: px,
      zStart,
      zEnd: zEnd - headD,
      width,
      deckY: deckY + 0.08,
      headW,
      headD,
      fishSpot: { x: px, y: deckY + 0.08, z: zEnd - headD + 0.4 },
      boatSpawn: { x: px - 5.8, y: LAKE_WATER_Y + 0.14, z: zEnd - 2.4 },
      kayakSpawn: { x: px + 5.8, y: LAKE_WATER_Y + 0.14, z: zEnd - 2.4 },
    });
    navAnchors.push({ x: px, z: -512, tag: 'sidewalk' });
  });

  // 2. Promenade littorale : bancs et lanternes le long de z = -509 (hors gabarit T3/Métro)
  for (let x = -440; x <= 440; x += 55) {
    if (PIER_XS.some((px) => Math.abs(x - px) < 12)) continue;
    if (!isInsideTransitClearance(x, -509)) {
      const py = terrainHeightAt(x, -509);
      props.push({ kind: 'lantern_post', x, y: py, z: -509, w: 0.4, h: 3.1, d: 0.4, rotY: 0, district: 'lac_nord' });
    }
    if (!isInsideTransitClearance(x + 10, -509)) {
      const pyB = terrainHeightAt(x + 10, -509);
      props.push({ kind: 'park_bench', x: x + 10, y: pyB, z: -509, w: 2.0, h: 0.9, d: 0.7, rotY: 0, district: 'lac_nord' });
      pushBox(colliders, 'bench', x + 10, pyB, -509, 1.8, 0.85, 0.7, 'lac_nord');
    }
  }

  // 3. Trois Îles Visitables alignées sur LAKE_ISLANDS (Phare Ouest, Kiosque Est & Mini-Île aux Pins centrale)
  const westIsl = LAKE_ISLANDS[0];
  const eastIsl = LAKE_ISLANDS[1];
  const miniIsl = LAKE_ISLANDS[2];

  const lhY = terrainHeightAt(westIsl.x, westIsl.z);
  props.push({
    kind: 'lighthouse',
    x: westIsl.x,
    y: lhY,
    z: westIsl.z,
    w: 5.2,
    h: 15.5,
    d: 5.2,
    rotY: 0,
    district: 'lac_nord',
    label: 'PHARE DU LAC BORÉAL',
  });
  pushBox(colliders, 'wall', westIsl.x, lhY, westIsl.z, 4.8, 12, 4.8, 'lac_nord');

  const gazY = terrainHeightAt(eastIsl.x, eastIsl.z);
  props.push({
    kind: 'gazebo',
    x: eastIsl.x,
    y: gazY,
    z: eastIsl.z,
    w: 7.4,
    h: 4.5,
    d: 7.4,
    rotY: 0.3,
    district: 'lac_nord',
    label: 'KIOSQUE DE L’ÎLE ORIENTALE',
  });

  // Aménagement de la nouvelle Mini-Île aux Pins (brasero, banc panoramique, lanterne & rochers côtiers)
  const miniY = terrainHeightAt(miniIsl.x, miniIsl.z);
  props.push({
    kind: 'brazier',
    x: miniIsl.x,
    y: miniY,
    z: miniIsl.z,
    w: 0.95,
    h: 1.2,
    d: 0.95,
    rotY: 0,
    district: 'lac_nord',
    label: 'FEU DE CAMP · MINI-ÎLE AUX PINS',
  });
  pushBox(colliders, 'brazier', miniIsl.x, miniY, miniIsl.z, 0.95, 1.2, 0.95, 'lac_nord');
  const miniBenchY = terrainHeightAt(miniIsl.x - 4.2, miniIsl.z + 3.4);
  props.push({
    kind: 'park_bench',
    x: miniIsl.x - 4.2,
    y: miniBenchY,
    z: miniIsl.z + 3.4,
    w: 2.0,
    h: 0.9,
    d: 0.7,
    rotY: 0.65,
    district: 'lac_nord',
  });
  pushBox(colliders, 'bench', miniIsl.x - 4.2, miniBenchY, miniIsl.z + 3.4, 1.8, 0.85, 0.7, 'lac_nord');
  props.push({
    kind: 'lantern_post',
    x: miniIsl.x + 4.4,
    y: terrainHeightAt(miniIsl.x + 4.4, miniIsl.z + 4.2),
    z: miniIsl.z + 4.2,
    w: 0.4,
    h: 2.8,
    d: 0.4,
    rotY: 0,
    district: 'lac_nord',
  });
  for (const [rxOff, rzOff, rs] of [
    [-9.5, -5.5, 1.8],
    [8.8, -6.2, 1.6],
    [10.2, 3.8, 1.4],
  ] as const) {
    const rx = miniIsl.x + rxOff;
    const rz = miniIsl.z + rzOff;
    const ry = terrainHeightAt(rx, rz);
    props.push({ kind: 'boulder', x: rx, y: ry, z: rz, w: rs, h: rs * 0.7, d: rs, rotY: rxOff, district: 'lac_nord' });
  }

  // Mini-pontons de débarquement sur les 3 îles
  for (const isl of LAKE_ISLANDS) {
    const pierLen = isl.id === 'center_mini' ? 11 : 14;
    props.push({
      kind: 'pier',
      x: isl.x,
      y: LAKE_WATER_Y + 0.75,
      z: isl.pierZ,
      w: 4.8,
      h: 0.24,
      d: pierLen,
      rotY: 0,
      district: 'lac_nord',
    });
    pushBox(colliders, 'pier', isl.x, LAKE_WATER_Y + 0.59, isl.pierZ, 4.8, 0.24, pierLen, 'lac_nord', { topWalkable: true });
  }

  // 4. Bouées de navigation & nénuphars aquatiques
  for (let i = 0; i < 12; i++) {
    const bx = -390 + i * 70;
    const bz = -628 + Math.sin(i * 1.4) * 38;
    if (waterLevelAt(bx, bz) !== null) {
      props.push({
        kind: 'buoy',
        x: bx,
        y: LAKE_WATER_Y,
        z: bz,
        w: 0.9,
        h: 1.5,
        d: 0.9,
        rotY: 0,
        district: 'lac_nord',
        accent: i % 2 === 0 ? 0xff4938 : 0x5be38c,
      });
    }
  }
  for (let i = 0; i < 75; i++) {
    const lx = -450 + rand() * 900;
    const lz = -590 + rand() * 62;
    const wl = waterLevelAt(lx, lz);
    if (wl !== null && wl - terrainHeightAt(lx, lz) < 1.65) {
      props.push({
        kind: 'lilypad',
        x: lx,
        y: wl + 0.02,
        z: lz,
        w: 0.65 + rand() * 0.55,
        h: 0.05,
        d: 0.65 + rand() * 0.55,
        rotY: rand() * Math.PI * 2,
        district: 'lac_nord',
      });
    }
  }

  // 5. Saules pleureurs, bouleaux, pins & roseaux le long de la rive Sud et des 3 îles
  for (let i = 0; i < 312; i++) {
    const onIsland = i < 66;
    let tx: number;
    let tz: number;
    if (onIsland) {
      const isl = i < 24 ? westIsl : i < 48 ? eastIsl : miniIsl;
      const a = rand() * Math.PI * 2;
      const minR = isl.id === 'center_mini' ? 5.2 : 8.5;
      const maxR = isl.id === 'center_mini' ? 12.5 : 22.5;
      const r = minR + rand() * (maxR - minR);
      tx = isl.x + Math.cos(a) * r;
      tz = isl.z + Math.sin(a) * r;
    } else {
      tx = -475 + rand() * 950;
      tz = -542 + rand() * 38;
    }
    const y = terrainHeightAt(tx, tz);
    if (y < LAKE_WATER_Y - 0.35) continue;
    if (buildings.some((b) => Math.abs(tx - b.x) < b.w * 0.72 + 3 && Math.abs(tz - b.z) < b.d * 0.72 + 3)) continue;
    if (PIER_XS.some((px) => Math.abs(tx - px) < 7 && tz < -510)) continue;
    if (Math.abs(tx - -214) < 7 && Math.abs(tz - -708) < 7) continue;
    if (isInsideTransitClearance(tx, tz)) continue;

    const nearWater = y <= LAKE_WATER_Y + 0.55;
    const kind: TreeKind = nearWater
      ? rand() < 0.74
        ? 'reed'
        : 'willow'
      : rand() < 0.45
        ? 'birch'
        : rand() < 0.78
          ? 'willow'
          : 'pine';
    trees.push({
      x: tx,
      y,
      z: tz,
      scale: kind === 'reed' ? 0.9 + rand() * 0.5 : 0.85 + rand() * 0.45,
      rotY: rand() * Math.PI * 2,
      district: 'lac_nord',
      kind,
      solid: kind !== 'reed',
    });
  }

  return piers;
}

function buildSouthZooFeatures(
  buildings: readonly BuildingSpec[],
  trees: TreePlacement[],
  props: BiomePropSpec[],
  colliders: Prop[],
  grass: GrassTuftPlacement[],
  navAnchors: BiomeNavAnchor[]
): {
  plaques: ZooPlaqueSpec[];
  trainWaypoints: Vec3[];
  trainStations: ZooTrainStation[];
  aviaryGate: { x: number; y: number; z: number; minX: number; maxX: number; minZ: number; maxZ: number };
} {
  const rand = seeded(9929);

  // 1. Grande Arche d'entrée du Bio-Zoo Sud (x = 0, z = 515 : dégagée des rails T3 z=504 et B3 z=528)
  props.push({
    kind: 'zoo_arch',
    x: 0,
    y: 0,
    z: 515,
    w: 18,
    h: 7.4,
    d: 3.4,
    rotY: 0,
    district: 'zoo_sud',
    label: 'GRAND BIO-ZOO DE BLACKOWL',
  });
  pushBox(colliders, 'wall', -7.8, 0, 515, 2.2, 6.8, 2.8, 'zoo_sud');
  pushBox(colliders, 'wall', 7.8, 0, 515, 2.2, 6.8, 2.8, 'zoo_sud');

  // 2. Clôtures, parois vitrées blindées & grande volière visitable
  const aviarySpec = ZOO_ENCLOSURES.find((e) => e.id === 'voliere')!;
  const aviaryGate = {
    x: aviarySpec.gateX ?? -240,
    y: 0,
    z: aviarySpec.gateZ ?? 728,
    minX: aviarySpec.minX,
    maxX: aviarySpec.maxX,
    minZ: aviarySpec.minZ,
    maxZ: aviarySpec.maxZ,
  };

  for (const enc of ZOO_ENCLOSURES) {
    const cx = (enc.minX + enc.maxX) / 2;
    const cz = (enc.minZ + enc.maxZ) / 2;
    const ew = enc.maxX - enc.minX;
    const ed = enc.maxZ - enc.minZ;
    const isGlassSide = enc.fenceStyle === 'glass' || enc.fenceStyle === 'aquarium';
    const fenceKind: BiomePropKind =
      enc.fenceStyle === 'rock'
        ? 'zoo_fence_rock'
        : isGlassSide
          ? 'zoo_glass'
          : 'zoo_fence_wood';

    const fenceH = enc.fenceStyle === 'aviary' ? 2.8 : isGlassSide ? 2.5 : 1.55;
    const colliderKind: Prop['kind'] = isGlassSide ? 'zoo_glass' : 'railing';

    // Bordure Nord (faisant face aux allées de visite z = 558 / z = 728)
    if (enc.hasWalkInGate && enc.gateX !== undefined) {
      const gw = 5.4;
      const leftW = enc.gateX - gw / 2 - enc.minX;
      const rightW = enc.maxX - (enc.gateX + gw / 2);
      props.push({
        kind: fenceKind,
        x: enc.minX + leftW / 2,
        y: 0,
        z: enc.minZ,
        w: leftW,
        h: fenceH,
        d: 0.36,
        rotY: 0,
        district: 'zoo_sud',
      });
      props.push({
        kind: fenceKind,
        x: enc.maxX - rightW / 2,
        y: 0,
        z: enc.minZ,
        w: rightW,
        h: fenceH,
        d: 0.36,
        rotY: 0,
        district: 'zoo_sud',
      });
      pushBox(colliders, colliderKind, enc.minX + leftW / 2, 0, enc.minZ, leftW, fenceH + 0.5, 0.45, 'zoo_sud', { noVault: true });
      pushBox(colliders, colliderKind, enc.maxX - rightW / 2, 0, enc.minZ, rightW, fenceH + 0.5, 0.45, 'zoo_sud', { noVault: true });
    } else {
      props.push({ kind: fenceKind, x: cx, y: 0, z: enc.minZ, w: ew, h: fenceH, d: 0.36, rotY: 0, district: 'zoo_sud' });
      pushBox(colliders, colliderKind, cx, 0, enc.minZ, ew, fenceH + 0.6, 0.45, 'zoo_sud', { noVault: true });
    }

    // Bords Sud, Est, Ouest
    props.push({ kind: fenceKind, x: cx, y: 0, z: enc.maxZ, w: ew, h: fenceH, d: 0.36, rotY: 0, district: 'zoo_sud' });
    props.push({ kind: fenceKind, x: enc.minX, y: 0, z: cz, w: 0.36, h: fenceH, d: ed, rotY: 0, district: 'zoo_sud' });
    props.push({ kind: fenceKind, x: enc.maxX, y: 0, z: cz, w: 0.36, h: fenceH, d: ed, rotY: 0, district: 'zoo_sud' });
    pushBox(colliders, colliderKind, cx, 0, enc.maxZ, ew, fenceH + 0.6, 0.45, 'zoo_sud', { noVault: true });
    pushBox(colliders, colliderKind, enc.minX, 0, cz, 0.45, fenceH + 0.6, ed, 'zoo_sud', { noVault: true });
    pushBox(colliders, colliderKind, enc.maxX, 0, cz, 0.45, fenceH + 0.6, ed, 'zoo_sud', { noVault: true });

    // Grande Volière : arches d'acier & verrière dôme couvrant tout l'enclos
    if (enc.fenceStyle === 'aviary') {
      const archCount = 10;
      for (let i = 0; i <= archCount; i++) {
        const ax = enc.minX + (ew * i) / archCount;
        props.push({
          kind: 'aviary_rib',
          x: ax,
          y: 0,
          z: cz,
          w: 0.65,
          h: 22,
          d: ed,
          rotY: 0,
          district: 'zoo_sud',
        });
      }
    }
  }

  // 3. 18 Plaques pédagogiques interactives [E] devant chaque enclos
  const plaqueDefs: Omit<ZooPlaqueSpec, 'y'>[] = [
    {
      id: 'plaque-lion',
      enclosureId: 'savane',
      title: 'LION D’AFRIQUE',
      species: 'Panthera leo',
      habitat: 'Savanes herbeuses & acacias',
      diet: 'Carnivore (grands herbivores)',
      status: 'VULNÉRABLE',
      description: 'Le seul grand félin vivant en groupe social structuré. Les lionnes coordonnent la chasse au crépuscule tandis que le mâle protège le territoire.',
      x: -410,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-girafe',
      enclosureId: 'savane',
      title: 'GIRAFE RÉTICULÉE',
      species: 'Giraffa camelopardalis',
      habitat: 'Savane arborée',
      diet: 'Herbivore folivore (feuilles d’acacia)',
      status: 'VULNÉRABLE',
      description: 'Plus grand mammifère terrestre (jusqu’à 5,5 m). Sa langue bleutée de 45 cm saisit les feuilles tendres entre les épines des acacias.',
      x: -355,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-elephant',
      enclosureId: 'savane',
      title: 'ÉLÉPHANT DE SAVANE',
      species: 'Loxodonta africana',
      habitat: 'Plaines & points d’eau',
      diet: 'Herbivore (150 kg de végétaux / jour)',
      status: 'EN DANGER',
      description: 'Mammifère doté d’une mémoire exceptionnelle. Sa trompe compte plus de 40 000 muscles et sert aussi bien à respirer sous l’eau qu’à communiquer.',
      x: -300,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-ours-polaire',
      enclosureId: 'banquise',
      title: 'OURS POLAIRE',
      species: 'Ursus maritimus',
      habitat: 'Banquise arctique & eaux glacées',
      diet: 'Carnivore marin',
      status: 'VULNÉRABLE',
      description: 'Nageur d’endurance capable de parcourir plus de 60 km d’une traite. Sa fourrure translucide piège le rayonnement solaire sur sa peau noire.',
      x: -172,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-manchot',
      enclosureId: 'banquise',
      title: 'MANCHOT EMPEREUR & ROYAL',
      species: 'Aptenodytes forsteri',
      habitat: 'Côtes antarctiques',
      diet: 'Piscivore (poissons & krill)',
      status: 'QUASI MENACÉ',
      description: 'Oiseau incapable de voler mais véritable torpille aquatique, atteignant 35 km/h sous l’eau grâce à ses ailes transformées en nageoires.',
      x: -118,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-phoque',
      enclosureId: 'banquise',
      title: 'PHOCUE VEAU-MARIN',
      species: 'Phoca vitulina',
      habitat: 'Eaux côtières froides',
      diet: 'Piscivore',
      status: 'PRÉOCCUPATION MINEURE',
      description: 'Ses moustaches ultrasensibles (vibrisses) détectent les remous hydrodynamiques laissés par les poissons jusqu’à 100 m dans l’obscurité.',
      x: -66,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-ours-brun',
      enclosureId: 'canyon',
      title: 'OURS BRUN DES MONTAGNES',
      species: 'Ursus arctos',
      habitat: 'Forêts de conifères & torrents',
      diet: 'Omnivore (baies, racines, saumons)',
      status: 'PROTÉGÉ',
      description: 'Grand plantigrade des reliefs tempérés. À l’approche de l’hiver, son métabolisme ralentit en hivernation pour économiser ses réserves.',
      x: 68,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-loup',
      enclosureId: 'canyon',
      title: 'LOUP GRIS',
      species: 'Canis lupus',
      habitat: 'Massifs forestiers & canyons',
      diet: 'Carnivore grégaire',
      status: 'PROTÉGÉ',
      description: 'La meute s’organise autour d’un couple reproducteur et régule naturellement les populations de cervidés dans les écosystèmes montagnards.',
      x: 122,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-cerf',
      enclosureId: 'canyon',
      title: 'CERF ÉLAPHE & BOUQUETIN',
      species: 'Cervus elaphus',
      habitat: 'Clairières & corniches rocheuses',
      diet: 'Herbivore',
      status: 'PRÉOCCUPATION MINEURE',
      description: 'Les bois osseux du cerf tombent et repoussent intégralement chaque printemps à un rythme pouvant dépasser 2 cm par jour.',
      x: 176,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-tigre',
      enclosureId: 'marais',
      title: 'TIGRE DU BENGALE',
      species: 'Panthera tigris tigris',
      habitat: 'Mangroves & jungles humides',
      diet: 'Carnivore solitaire',
      status: 'EN DANGER',
      description: 'Contrairement à la majorité des félins, le tigre adore l’eau et nage aisément entre les îlots des marais. Chaque robe rayée est unique.',
      x: 300,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-croco',
      enclosureId: 'marais',
      title: 'CROCODILE DU NIL',
      species: 'Crocodylus niloticus',
      habitat: 'Lagunes tropicales & berges boueuses',
      diet: 'Carnivore embusqué',
      status: 'PRÉOCCUPATION MINEURE',
      description: 'Reptile préhistorique pouvant rester immobile en apnée plus d’une heure, seuls ses yeux et narines émergeant à la surface du marigot.',
      x: 360,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-tortue',
      enclosureId: 'marais',
      title: 'TORTUE GÉANTE DES ALDABRA',
      species: 'Aldabrachelys gigantea',
      habitat: 'Prairies côtières & marais tièdes',
      diet: 'Herbivore',
      status: 'VULNÉRABLE',
      description: 'L’un des animaux terrestres à la plus longue espérance de vie connue (souvent plus de 150 ans), jouant un rôle clé de dispersion végétale.',
      x: 420,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-perroquet',
      enclosureId: 'voliere',
      title: 'ARA ROUGE & TOUCAN',
      species: 'Ara macao · Ramphastos toco',
      habitat: 'Canopée tropicale (Volière visitable)',
      diet: 'Frugivore & granivore',
      status: 'PROTÉGÉ',
      description: 'Entrez par le sas ! Leur bec surdimensionné mais léger sert de régulateur thermique et de pince précise pour atteindre les fruits en bout de branche.',
      x: -310,
      z: 724,
      rotY: 0,
    },
    {
      id: 'plaque-flamant',
      enclosureId: 'voliere',
      title: 'FLAMANT ROSE & AIGLE ROYAL',
      species: 'Phoenicopterus roseus · Aquila chrysaetos',
      habitat: 'Lagunes salées & hauts perchoirs',
      diet: 'Filtreur (flamant) / Rapace (aigle)',
      status: 'PROTÉGÉ',
      description: 'Les pigments caroténoïdes contenus dans l’alimentation des flamants donnent progressivement leur couleur corail emblématique à leur plumage.',
      x: -170,
      z: 724,
      rotY: 0,
    },
    {
      id: 'plaque-dauphin',
      enclosureId: 'lagon',
      title: 'GRAND DAUPHIN & RAIE MANTA',
      species: 'Tursiops truncatus · Mobula birostris',
      habitat: 'Lagon corallien profond',
      diet: 'Piscivore / Planctonophage',
      status: 'PROTÉGÉ',
      description: 'Observez-les nager derrière la paroi vitrée panoramique : le dauphin s’oriente par écholocalisation haute fréquence tandis que la raie manta plane gracieusement.',
      x: 165,
      z: 724,
      rotY: 0,
    },
    {
      id: 'plaque-raie',
      enclosureId: 'lagon',
      title: 'REQUIN-MARTEAU & TORTUE MARINE',
      species: 'Sphyrna mokarran · Chelonia mydas',
      habitat: 'Lagon corallien & récifs protégés',
      diet: 'Piscivore / Herbivore marin',
      status: 'EN DANGER',
      description: 'Le céphalofoil en T du requin-marteau offre un champ visuel à 360° tandis que la tortue verte parcourt des milliers de kilomètres entre herbiers et plages.',
      x: 315,
      z: 724,
      rotY: 0,
    },
    {
      id: 'plaque-rhino-hippo',
      enclosureId: 'savane',
      title: 'RHINOCÉROS BLANC & HIPPOPOTAME',
      species: 'Ceratotherium simum · Hippopotamus amphibius',
      habitat: 'Plaines herbeuses & points d’eau',
      diet: 'Herbivore massif',
      status: 'VULNÉRABLE',
      description: 'Deux géants d’Afrique : le rhinocéros arbore une double corne de kératine pure et l’hippopotame régule sa température en passant la journée dans les bassins.',
      x: -290,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-panda-kangourou',
      enclosureId: 'canyon',
      title: 'PANDA GÉANT & KANGOUROU ROUX',
      species: 'Ailuropoda melanoleuca · Osphranter rufus',
      habitat: 'Forêts de bambous & canyons tempérés',
      diet: 'Herbivore',
      status: 'VULNÉRABLE / PROTÉGÉ',
      description: 'Le panda géant consomme jusqu’à 20 kg de bambou par jour, tandis que le kangourou utilise sa longue queue comme balancier lors de ses bonds.',
      x: 192,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-gorille',
      enclosureId: 'marais',
      title: 'GORILLE DOS ARGENTÉ',
      species: 'Gorilla gorilla',
      habitat: 'Forêts équatoriales & canopées denses',
      diet: 'Frugivore & folivore',
      status: 'EN DANGER CRITIQUE',
      description: 'Le mâle dominant reconnaissable à son pelage dorsal argenté protège son groupe familial avec calme et intelligence.',
      x: 452,
      z: 554,
      rotY: 0,
    },
  ];

  const plaques: ZooPlaqueSpec[] = plaqueDefs.map((p) => {
    const py = terrainHeightAt(p.x, p.z);
    props.push({
      kind: 'zoo_plaque',
      id: p.id,
      x: p.x,
      y: py,
      z: p.z,
      w: 0.9,
      h: 1.35,
      d: 0.55,
      rotY: p.rotY,
      district: 'zoo_sud',
      label: p.title,
    });
    pushBox(colliders, 'sign', p.x, py, p.z, 0.85, 1.3, 0.5, 'zoo_sud');
    return { ...p, y: py };
  });

  // 4. Tracé du Petit Train Électrique du Zoo (boucle fermée) & 4 gares
  const trainWaypoints: Vec3[] = [
    { x: 0, y: 0, z: 525 },
    { x: 465, y: 0, z: 525 },
    { x: 482, y: 0, z: 545 },
    { x: 482, y: 0, z: 680 },
    { x: 482, y: 0, z: 816 },
    { x: 465, y: 0, z: 834 },
    { x: 0, y: 0, z: 834 },
    { x: -465, y: 0, z: 834 },
    { x: -482, y: 0, z: 816 },
    { x: -482, y: 0, z: 680 },
    { x: -482, y: 0, z: 545 },
    { x: -465, y: 0, z: 525 },
  ];
  // Rails visuels le long de la boucle
  for (let i = 0; i < trainWaypoints.length; i++) {
    const a = trainWaypoints[i];
    const b = trainWaypoints[(i + 1) % trainWaypoints.length];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const ry = Math.atan2(b.x - a.x, b.z - a.z);
    props.push({
      kind: 'track_rail',
      x: (a.x + b.x) / 2,
      y: 0.03,
      z: (a.z + b.z) / 2,
      w: 1.45,
      h: 0.08,
      d: dist,
      rotY: ry,
      district: 'zoo_sud',
    });
  }
  const trainStations: ZooTrainStation[] = [
    { id: 'zoo-gare-centrale', name: 'GARE CENTRALE BIO-ZOO', x: 18, y: 0, z: 525, stopIndex: 0 },
    { id: 'zoo-gare-savane', name: 'HALTE SAVANE & BANQUISE', x: -482, y: 0, z: 680, stopIndex: 9 },
    { id: 'zoo-gare-lagon', name: 'GARE LAGON & VOLIÈRE', x: 0, y: 0, z: 834, stopIndex: 6 },
    { id: 'zoo-gare-marais', name: 'HALTE MARAIS TROPICAL', x: 482, y: 0, z: 680, stopIndex: 3 },
  ];
  for (const st of trainStations) {
    props.push({
      kind: 'zoo_station',
      x: st.x,
      y: 0,
      z: st.z,
      w: 5.5,
      h: 3.1,
      d: 3.8,
      rotY: Math.abs(st.x) > 400 ? Math.PI / 2 : 0,
      district: 'zoo_sud',
      label: st.name,
    });
  }

  // 5. Lampadaires, bancs ombragés & rochers d'enclos dans le Zoo
  for (const lz of [531, 712, 822]) {
    for (let lx = -430; lx <= 430; lx += 65) {
      props.push({ kind: 'lantern_post', x: lx, y: 0, z: lz, w: 0.35, h: 3.4, d: 0.35, rotY: 0, district: 'zoo_sud' });
      if (Math.abs(lx) > 20) {
        props.push({ kind: 'park_bench', x: lx + 12, y: 0, z: lz, w: 2.0, h: 0.9, d: 0.7, rotY: 0, district: 'zoo_sud' });
        pushBox(colliders, 'bench', lx + 12, 0, lz, 1.8, 0.85, 0.7, 'zoo_sud');
      }
    }
  }

  // Rochers décoratifs à l'intérieur des enclos
  for (const pool of ZOO_WATER_POOLS) {
    props.push({
      kind: 'boulder',
      x: pool.x + pool.rx * 0.82,
      y: terrainHeightAt(pool.x + pool.rx * 0.82, pool.z),
      z: pool.z,
      w: 3.2,
      h: 1.9,
      d: 2.8,
      rotY: 0.6,
      district: 'zoo_sud',
    });
  }

  // 6. Végétation thématique par enclos du Bio-Zoo & le long des allées
  const addZooPlant = (x: number, z: number, kind: TreeKind, scale: number) => {
    if (isInsideTransitClearance(x, z)) return;
    const y = terrainHeightAt(x, z);
    if (waterLevelAt(x, z) !== null && kind !== 'reed') return;
    trees.push({
      x,
      y,
      z,
      scale,
      rotY: rand() * Math.PI * 2,
      district: 'zoo_sud',
      kind,
      solid: kind !== 'fern' && kind !== 'reed',
    });
  };

  // Acacias de Savane
  for (let i = 0; i < 24; i++) {
    addZooPlant(-455 + rand() * 190, 568 + rand() * 120, i < 16 ? 'acacia' : 'bush', 0.9 + rand() * 0.45);
  }
  // Sapins enneigés de Banquise
  for (let i = 0; i < 18; i++) {
    addZooPlant(-210 + rand() * 180, 568 + rand() * 118, 'snow_pine', 0.78 + rand() * 0.42);
  }
  // Chênes & pins du Canyon tempéré
  for (let i = 0; i < 28; i++) {
    addZooPlant(28 + rand() * 182, 568 + rand() * 118, i % 2 === 0 ? 'pine' : 'oak', 0.85 + rand() * 0.45);
  }
  // Palmiers, saules, fougères & roseaux du Marais tropical
  for (let i = 0; i < 52; i++) {
    const px = 264 + rand() * 192;
    const pz = 568 + rand() * 118;
    const wl = waterLevelAt(px, pz);
    addZooPlant(px, pz, wl !== null ? 'reed' : i % 3 === 0 ? 'palm' : i % 3 === 1 ? 'fern' : 'willow', 0.88 + rand() * 0.48);
  }
  // Palmiers & fougères dans la Grande Volière & autour du Lagon
  for (let i = 0; i < 34; i++) {
    addZooPlant(-445 + rand() * 410, 738 + rand() * 68, i % 3 === 0 ? 'palm' : i % 3 === 1 ? 'fern' : 'bush', 0.85 + rand() * 0.42);
  }
  for (let i = 0; i < 38; i++) {
    const lx = 34 + rand() * 410;
    const lz = 738 + rand() * 68;
    const wl = waterLevelAt(lx, lz);
    addZooPlant(lx, lz, wl !== null ? 'reed' : i % 2 === 0 ? 'palm' : 'fern', 0.9 + rand() * 0.4);
  }
  // Arbres d'alignement le long des allées visiteurs
  for (let ax = -450; ax <= 450; ax += 45) {
    if (Math.abs(ax) < 22 || Math.abs(Math.abs(ax) - 235) < 12) continue;
    if (buildings.some((b) => Math.abs(ax - b.x) < b.w * 0.7 + 4 && b.z < 560)) continue;
    addZooPlant(ax, 548, 'beech', 0.92);
    addZooPlant(ax, 706, 'oak', 0.88);
  }

  // Herbes fleuries dans Savane, Canyon & Volière
  for (let i = 0; i < 750; i++) {
    const gx = -465 + rand() * 930;
    const gz = 556 + rand() * 260;
    if (waterLevelAt(gx, gz) !== null) continue;
    if (terrainSurfaceAt(gx, gz) === 'zoo_path') continue;
    grass.push({ x: gx, y: terrainHeightAt(gx, gz), z: gz, scale: 0.75 + rand() * 0.55, rotY: rand() * 6.28 });
  }

  navAnchors.push(
    { x: 0, z: 535, tag: 'plaza' },
    { x: -235, z: 535, tag: 'sidewalk' },
    { x: 235, z: 535, tag: 'sidewalk' },
    { x: 0, z: 715, tag: 'sidewalk' },
    { x: -235, z: 715, tag: 'sidewalk' },
    { x: 235, z: 715, tag: 'sidewalk' },
    { x: 0, z: 825, tag: 'sidewalk' }
  );

  return { plaques, trainWaypoints, trainStations, aviaryGate };
}

export function getBiomeLayouts(): BiomeLayoutData {
  if (cachedBiomeLayouts) return cachedBiomeLayouts;

  const buildings = buildPerimeterBuildings();
  const trees: TreePlacement[] = [];
  const props: BiomePropSpec[] = [];
  const colliders: Prop[] = [];
  const grass: GrassTuftPlacement[] = [];
  const navAnchors: BiomeNavAnchor[] = [];

  buildForestFeatures(buildings, trees, props, colliders, grass, navAnchors);
  const chairliftLine = buildMountainFeatures(buildings, trees, props, colliders, navAnchors);
  const piers = buildNorthLakeFeatures(buildings, trees, props, colliders, navAnchors);
  const zoo = buildSouthZooFeatures(buildings, trees, props, colliders, grass, navAnchors);

  // Bordure naturelle extérieure douce à ±848 m (empêche de sortir du monde jouable de 1 700 × 1 700 m)
  // Laisser de légers garde-fous transparents ou bas aux confins des 4 biomes.
  void districtAt;

  cachedBiomeLayouts = {
    buildings,
    trees,
    props,
    colliders,
    grass,
    piers,
    chairliftLine,
    enclosures: [...ZOO_ENCLOSURES],
    plaques: zoo.plaques,
    trainWaypoints: zoo.trainWaypoints,
    trainStations: zoo.trainStations,
    aviaryGate: zoo.aviaryGate,
    navAnchors,
  };
  return cachedBiomeLayouts;
}
