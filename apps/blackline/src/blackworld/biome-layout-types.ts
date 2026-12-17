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
export function isInsideTransitClearance(x: number, z: number): boolean {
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

export function pushBox(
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

