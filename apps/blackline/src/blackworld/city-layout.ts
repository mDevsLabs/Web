/**
 * ============================================================================
 * PLAN DIRECTEUR ORTHOGONAL FIXE DE BLACKOWL 3.0 (GRILLE 8 × 8 · ZÉRO OVERLAP)
 * ============================================================================
 *
 * Plan urbain 100 % pré-disposé et déterministe (ZÉRO import Three.js) :
 *  - Grille orthogonale stricte 8 × 8 îlots sur axes [-480, -360, -240, -120, 0,
 *    120, 240, 360, 480] (grands boulevards cardinaux 14 m, avenues 10 m) ;
 *  - Chaussées en segments disjoints + carrefours dédiés (aucun chevauchement) ;
 *  - Trottoirs strictement contenus dans le périmètre de chaque îlot (s'arrêtent
 *    aux coins sans jamais couper les rues ni les carrefours) ;
 *  - 6 places/parcs hors-chaussée avec fontaines et bancs ;
 *  - 88 bâtiments majeurs visitables (couvrant les 25 archétypes) + ~170 immeubles
 *    d'îlot disposés dans les parcelles exactes de chaque îlot ;
 *  - Mobilier urbain, voitures en créneau le long des bordures, feux sur coins de
 *    trottoirs, lampadaires et arbres hors-bitume.
 */

import type { BuildingArchetype, DistrictId, Prop } from '../types.ts';
import type { BuildingShape, BuildingSpec, FacadeStyle } from './buildings-data.ts';
import { CITY_HALF, districtAt } from './districts.ts';
import { waterLevelAt } from './terrain.ts';
import {
  HOUSE_CENTER_X,
  HOUSE_CENTER_Z,
  HOUSE_DEPTH,
  HOUSE_WIDTH,
  isInPlayerDriveway,
  PLAYER_HOUSE_ID,
  PLAYER_HOUSE_LOT,
  PLAYER_HOUSE_NAME,
} from './player-house-layout.ts';
import { isInBusStopZone } from './bus-layout.ts';
import { isInTramCorridor } from './tram-layout.ts';
import { isInWarehouseZone } from './truck-layout.ts';

export const GRID_AXES = [-480, -360, -240, -120, 0, 120, 240, 360, 480] as const;
export const SIDEWALK_W = 2.5;
export const BLOCK_INSET = 3.2;
export const HARBOR_BOUNDS = { minX: 245, maxX: 494, minZ: 245, maxZ: 494 } as const;

export type TreeKind =
  | 'deciduous'
  | 'pine'
  | 'bush'
  | 'oak'
  | 'beech'
  | 'snow_pine'
  | 'acacia'
  | 'palm'
  | 'willow'
  | 'birch'
  | 'cypress'
  | 'fern'
  | 'reed'
  | 'maple'
  | 'giant_spruce'
  | 'berry_bush'
  | 'flowering_bush'
  | 'mossy_stump';

export interface TreePlacement {
  x: number;
  y?: number;
  z: number;
  scale: number;
  rotY: number;
  district: DistrictId;
  kind?: TreeKind;
  solid?: boolean;
}

export type RecreationKind =
  | 'football_stadium'
  | 'basketball_court'
  | 'handball_court'
  | 'tennis_court'
  | 'volleyball_court'
  | 'multisport_court'
  | 'playground'
  | 'skatepark'
  | 'fitness_park'
  | 'courtyard_park';

export type RoundaboutMonumentKind =
  | 'obelisk'
  | 'tree_grove'
  | 'cyber_arch'
  | 'crystal_spire'
  | 'maritime_beacon';

export interface RoundaboutSpec {
  id: string;
  name: string;
  x: number;
  z: number;
  outerRadius: number;
  islandRadius: number;
  district: DistrictId;
  monumentKind: RoundaboutMonumentKind;
  hasFountain: boolean;
}

/** 5 ronds-points majeurs élargis (2 voies concentriques, fontaine, végétation et monument). */
export const PRELAID_ROUNDABOUTS: readonly RoundaboutSpec[] = [
  {
    id: 'rb-owl-central',
    name: 'ROND-POINT D’OWL',
    x: 0,
    z: 0,
    outerRadius: 11.8,
    islandRadius: 4.2,
    district: 'owl',
    monumentKind: 'obelisk',
    hasFountain: true,
  },
  {
    id: 'rb-sylva-west',
    name: 'ROND-POINT DE LA CANOPÉE',
    x: -120,
    z: 0,
    outerRadius: 10.4,
    islandRadius: 3.5,
    district: 'sylva',
    monumentKind: 'tree_grove',
    hasFountain: true,
  },
  {
    id: 'rb-apex-east',
    name: 'ROND-POINT NEXUS',
    x: 120,
    z: 0,
    outerRadius: 10.4,
    islandRadius: 3.5,
    district: 'apex_chantier',
    monumentKind: 'cyber_arch',
    hasFountain: true,
  },
  {
    id: 'rb-givre-north',
    name: 'ROND-POINT BORÉAL',
    x: 0,
    z: -120,
    outerRadius: 10.4,
    islandRadius: 3.5,
    district: 'givremur',
    monumentKind: 'crystal_spire',
    hasFountain: true,
  },
  {
    id: 'rb-port-south',
    name: 'ROND-POINT DU PHARE',
    x: 0,
    z: 120,
    outerRadius: 10.4,
    islandRadius: 3.5,
    district: 'port_aigue',
    monumentKind: 'maritime_beacon',
    hasFountain: true,
  },
];

export function isRoundaboutCenter(x: number, z: number): boolean {
  return PRELAID_ROUNDABOUTS.some((rb) => rb.x === x && rb.z === z);
}

export function buildPrelaidRoundabouts(): RoundaboutSpec[] {
  return PRELAID_ROUNDABOUTS.map((rb) => ({ ...rb }));
}

export interface RecreationZone {
  id: string;
  name: string;
  kind: RecreationKind;
  x: number;
  z: number;
  w: number;
  d: number;
  district: DistrictId;
}

export interface LampPlacement {
  x: number;
  z: number;
  rotY: number;
  district: DistrictId;
}

export type CarVariant =
  | 'sedan'
  | 'suv'
  | 'van'
  | 'patrol'
  | 'motorcycle'
  | 'truck'
  | 'bus'
  | 'ambulance'
  | 'utility';

export interface CarPlacement {
  x: number;
  z: number;
  rotY: number;
  color: number;
  variant: CarVariant;
  district: DistrictId;
}

/** Encombrement physique exact (repère local X=largeur, Z=longueur, Y=hauteur) partagé entre rendu et collisions. */
export function vehicleFootprint(variant: CarVariant): { width: number; length: number; height: number } {
  switch (variant) {
    case 'motorcycle':
      return { width: 0.9, length: 2.18, height: 1.18 };
    case 'truck':
      return { width: 2.48, length: 7.4, height: 3.15 };
    case 'bus':
      return { width: 2.52, length: 9.8, height: 3.12 };
    case 'ambulance':
      return { width: 2.18, length: 5.2, height: 2.45 };
    case 'utility':
      return { width: 2.12, length: 4.9, height: 2.25 };
    case 'van':
      return { width: 2.08, length: 4.65, height: 2.18 };
    case 'suv':
      return { width: 2.02, length: 4.45, height: 1.82 };
    case 'patrol':
      return { width: 1.98, length: 4.35, height: 1.58 };
    default:
      return { width: 1.96, length: 4.3, height: 1.52 };
  }
}

export interface TrafficLightPlacement {
  x: number;
  z: number;
  rotY: number;
}

export interface PlazaSpec {
  id: string;
  name: string;
  x: number;
  z: number;
  w: number;
  d: number;
  district: DistrictId;
  hasFountain: boolean;
}

export interface RoadRect {
  x: number;
  z: number;
  w: number;
  d: number;
  rotY: number;
  kind: 'main' | 'secondary' | 'crossing';
}

export interface SidewalkRect {
  x: number;
  z: number;
  w: number;
  d: number;
  district: DistrictId;
}

export interface CrosswalkStrip {
  x: number;
  z: number;
  horizontal: boolean;
  spanHalf: number;
}

export interface CityBlock {
  ix: number;
  iz: number;
  curbLeft: number;
  curbRight: number;
  curbTop: number;
  curbBottom: number;
  inL: number;
  inR: number;
  inT: number;
  inB: number;
  midX: number;
  midZ: number;
  district: DistrictId;
}

export type LotSlot = 'nw' | 'ne' | 'sw' | 'se';

/** Demi-largeur de chaussée : boulevards cardinaux 20 m, axes tramway 18 m (voies latérales dédiées), avenues 14 m (avec parkings). */
export function roadHalfWidth(axis: number): number {
  if (axis === 0) return 10.0;
  if (axis === -360 || axis === 360 || axis === 240) return 9.0;
  return 7.0;
}

export function isHarborBlock(_ix: number, _iz: number): boolean {
  return false;
}

export function isInHarborWater(x: number, z: number, pad = 0): boolean {
  // La ville centrale ([-500..+500]) est 100 % sèche et l'Est accueille la Forêt d'Émeraude.
  // L'eau profonde se situe désormais dans le Grand Lac Nord et les bassins fermés du Zoo.
  if (Math.abs(x) <= CITY_HALF && Math.abs(z) <= CITY_HALF) return false;
  for (const [ox, oz] of [
    [0, 0],
    [pad, 0],
    [-pad, 0],
    [0, pad],
    [0, -pad],
  ] as const) {
    if (waterLevelAt(x + ox, z + oz) !== null) return true;
  }
  return false;
}

/** Retourne les 64 îlots urbains constructibles de la grille 8 × 8 complète. */
export function getCityBlocks(): CityBlock[] {
  const blocks: CityBlock[] = [];
  for (let iz = 0; iz < GRID_AXES.length - 1; iz++) {
    for (let ix = 0; ix < GRID_AXES.length - 1; ix++) {
      if (isHarborBlock(ix, iz)) continue;
      const axL = GRID_AXES[ix];
      const axR = GRID_AXES[ix + 1];
      const azT = GRID_AXES[iz];
      const azB = GRID_AXES[iz + 1];
      const curbLeft = axL + roadHalfWidth(axL);
      const curbRight = axR - roadHalfWidth(axR);
      const curbTop = azT + roadHalfWidth(azT);
      const curbBottom = azB - roadHalfWidth(azB);
      const inL = curbLeft + SIDEWALK_W;
      const inR = curbRight - SIDEWALK_W;
      const inT = curbTop + SIDEWALK_W;
      const inB = curbBottom - SIDEWALK_W;
      const midX = (inL + inR) / 2;
      const midZ = (inT + inB) / 2;
      blocks.push({
        ix,
        iz,
        curbLeft,
        curbRight,
        curbTop,
        curbBottom,
        inL,
        inR,
        inT,
        inB,
        midX,
        midZ,
        district: districtAt(midX, midZ),
      });
    }
  }
  return blocks;
}

function lotBounds(block: CityBlock, slot: LotSlot): { x: number; z: number; maxW: number; maxD: number } {
  const gapX = 5.0;
  const gapZ = 6.0;
  const x1 = slot === 'nw' || slot === 'sw' ? block.inL + BLOCK_INSET : block.midX + gapX;
  const x2 = slot === 'nw' || slot === 'sw' ? block.midX - gapX : block.inR - BLOCK_INSET;
  const z1 = slot === 'nw' || slot === 'ne' ? block.inT + BLOCK_INSET : block.midZ + gapZ;
  const z2 = slot === 'nw' || slot === 'ne' ? block.midZ - gapZ : block.inB - BLOCK_INSET;
  return {
    x: Math.round(((x1 + x2) / 2) * 10) / 10,
    z: Math.round(((z1 + z2) / 2) * 10) / 10,
    maxW: x2 - x1,
    maxD: z2 - z1,
  };
}

/** 6 places / parcs publics strictement à l'intérieur d'îlots dédiés (jamais sur route). */
export const CITY_PLAZAS: PlazaSpec[] = [
  { id: 'plaza-owl', name: 'PLACE CENTRALE OWL', x: -44, z: 54, w: 44, d: 36, district: 'owl', hasFountain: true },
  { id: 'plaza-sylva', name: 'CLAIRIÈRE DE LA SERRE', x: -300, z: -294, w: 40, d: 32, district: 'sylva', hasFountain: true },
  { id: 'plaza-givremur', name: 'ESPLANADE BORÉALE', x: 180, z: -294, w: 38, d: 32, district: 'givremur', hasFountain: true },
  { id: 'plaza-apex', name: 'PARVIS NEXUS', x: 300, z: 62, w: 38, d: 30, district: 'apex_chantier', hasFountain: true },
  { id: 'plaza-port', name: 'PLACE DU PHARE', x: 180, z: 302, w: 38, d: 30, district: 'port_aigue', hasFountain: true },
  { id: 'plaza-braise', name: 'PARVIS VULCAIN', x: -300, z: 182, w: 36, d: 28, district: 'braise', hasFountain: true },
];

/** Clés `ix,iz` des 6 îlots accueillant une place publique (disposition sur mesure sans recouvrement). */
const PLAZA_BLOCK_KEYS = new Set(['3,4', '1,1', '5,1', '6,4', '5,6', '1,5']);

/** Clés `ix,iz` des 5 îlots dédiés aux stades, terrains de sport, skatepark et grands parcs de jeux. */
export const RECREATION_BLOCK_KEYS = new Set(['3,1', '4,2', '3,5', '2,6', '7,2']);

interface LandmarkSlotSpec {
  id: string;
  name: string;
  archetype: BuildingArchetype;
  ix: number;
  iz: number;
  slot: LotSlot;
  w: number;
  d: number;
  floors: number;
  color: number;
  accent: number;
  facadeStyle: FacadeStyle;
  awningColor?: number;
  hasBalconies?: boolean;
  overrideX?: number;
  overrideZ?: number;
}

/** Bâtiments visitables intégrés autour des 6 places (coordonnées exactes hors-chaussée & hors-place). */
const PLAZA_ADJACENT_LANDMARKS: BuildingSpec[] = [
  // Owl (îlot 3,4 : x [-112.5..-9.5], z [9.5..112.5]) — owl-shop-main ouvre au sud directement sur Place Owl
  { id: 'owl-shop-main', name: 'BOUTIQUE BW CENTRALE', archetype: 'shop', district: 'owl', x: -44, z: 21, w: 16, d: 14, floors: 2, enterable: true, color: 0x5c6d6b, accent: 0xe6c15c, facadeStyle: 'plaster', awningColor: 0xc99f44 },
  { id: 'owl-armory-main', name: 'ARMURERIE OWL', archetype: 'armory', district: 'owl', x: -90, z: 22, w: 16, d: 14, floors: 2, enterable: true, color: 0x45524f, accent: 0x7ef0a6, facadeStyle: 'masonry', awningColor: 0x3b6e56 },
  { id: 'owl-fashion', name: 'ATELIER MODE OWL', archetype: 'fashion_shop', district: 'owl', x: -90, z: 56, w: 15, d: 13, floors: 2, enterable: true, color: 0xd4c3ad, accent: 0xf0a6c2, facadeStyle: 'plaster', awningColor: 0xa6445f, hasBalconies: true },
  { id: 'owl-tech', name: 'TECH-STORE NOVA', archetype: 'tech_store', district: 'owl', x: -90, z: 92, w: 15, d: 13, floors: 2, enterable: true, color: 0x334759, accent: 0x49f0e0, facadeStyle: 'glass', awningColor: 0x2a7a8c },
  { id: 'owl-arcade', name: 'CLUB ARCADE NÉON', archetype: 'arcade_club', district: 'owl', x: -44, z: 94, w: 18, d: 14, floors: 2, enterable: true, color: 0x2e2a45, accent: 0xd875ff, facadeStyle: 'plaster', awningColor: 0x7332a8 },

  // Sylva (îlot 1,1 : x [-352.5..-247.5], z [-352.5..-247.5])
  { id: 'sylva-greenhouse', name: 'GRANDE SERRE SYLVA', archetype: 'greenhouse', district: 'sylva', x: -300, z: -332, w: 24, d: 18, floors: 2, enterable: true, color: 0x4c7852, accent: 0x8ef086, facadeStyle: 'glass' },
  { id: 'sylva-shop', name: 'BOUTIQUE BOTANICA BW', archetype: 'shop', district: 'sylva', x: -334, z: -268, w: 15, d: 13, floors: 2, enterable: true, color: 0x5f855c, accent: 0x9ce87d, facadeStyle: 'wood', awningColor: 0x3b6e44 },
  { id: 'sylva-fashion', name: 'ATELIER FEUILLAGE', archetype: 'fashion_shop', district: 'sylva', x: -266, z: -268, w: 15, d: 13, floors: 2, enterable: true, color: 0xc4b99b, accent: 0x8ef0a8, facadeStyle: 'plaster', awningColor: 0x527d4e },

  // Givremur (îlot 5,1 : x [127.5..232.5], z [-352.5..-247.5])
  { id: 'cryo-lab-main', name: 'STATION CRYO ALPHA', archetype: 'cryo_lab', district: 'givremur', x: 180, z: -332, w: 22, d: 18, floors: 2, enterable: true, color: 0xa4c3d4, accent: 0x7eeeff, facadeStyle: 'ice' },
  { id: 'cryo-tech', name: 'CRYO-TECH STORE', archetype: 'tech_store', district: 'givremur', x: 145, z: -268, w: 15, d: 13, floors: 2, enterable: true, color: 0x6f8fa3, accent: 0x69f0ff, facadeStyle: 'glass', awningColor: 0x2c6c8a },
  { id: 'cryo-hotel', name: 'HÔTEL DU SOMMET BLANC', archetype: 'hotel', district: 'givremur', x: 214, z: -268, w: 20, d: 15, floors: 3, enterable: true, color: 0xcbdce6, accent: 0x99e8ff, facadeStyle: 'plaster', hasBalconies: true },

  // Apex-Chantier (îlot 6,4 : x [247.5..352.5], z [9.5..112.5])
  { id: 'apex-tower-build', name: 'TOUR APEX EN CONSTRUCTION', archetype: 'construction', district: 'apex_chantier', x: 300, z: 26, w: 22, d: 18, floors: 4, enterable: true, color: 0x5c646d, accent: 0xf7b93e, facadeStyle: 'steel' },
  { id: 'apex-tech', name: 'LABO CYBER-TECH', archetype: 'tech_store', district: 'apex_chantier', x: 266, z: 94, w: 16, d: 14, floors: 2, enterable: true, color: 0x324659, accent: 0x42f5e6, facadeStyle: 'glass', awningColor: 0x22687a },
  { id: 'apex-metro', name: 'MÉTRO APEX', archetype: 'metro_station', district: 'apex_chantier', x: 334, z: 94, w: 14, d: 12, floors: 1, enterable: true, color: 0x3a4e5c, accent: 0x46f0d2, facadeStyle: 'steel' },

  // Port-Aigue (îlot 5,6 : x [127.5..232.5], z [247.5..352.5])
  { id: 'port-hangar-1', name: 'ENTREPÔT BLACKFREIGHT 01', archetype: 'warehouse', district: 'port_aigue', x: 180, z: 266, w: 22, d: 16, floors: 2, enterable: true, color: 0x4d6b78, accent: 0x6cc8e8, facadeStyle: 'steel' },
  { id: 'port-resto', name: 'RESTAURANT LE PHARE', archetype: 'restaurant', district: 'port_aigue', x: 145, z: 334, w: 16, d: 14, floors: 2, enterable: true, color: 0xd9be93, accent: 0xffcc7a, facadeStyle: 'plaster', awningColor: 0x2c6b8a, hasBalconies: true },
  { id: 'port-shop', name: 'BOUTIQUE DES DOCKS BW', archetype: 'shop', district: 'port_aigue', x: 214, z: 334, w: 15, d: 13, floors: 2, enterable: true, color: 0x597e8f, accent: 0x76d6f5, facadeStyle: 'plaster', awningColor: 0x2a6680 },

  // Braise (îlot 1,5 : x [-352.5..-247.5], z [127.5..232.5])
  { id: 'braise-forge-1', name: 'FORGE THERMIQUE VULCAIN', archetype: 'foundry_forge', district: 'braise', x: -300, z: 146, w: 22, d: 18, floors: 2, enterable: true, color: 0x6b3e2e, accent: 0xff652b, facadeStyle: 'basalt' },
  { id: 'braise-fire', name: 'CASERNE THERMIQUE BRAISE', archetype: 'fire_station', district: 'braise', x: -334, z: 214, w: 18, d: 16, floors: 2, enterable: true, color: 0x9c392b, accent: 0xff9b42, facadeStyle: 'brick' },
  { id: 'braise-police', name: 'AVANT-POSTE SENTINELLES', archetype: 'police_hq', district: 'braise', x: -266, z: 214, w: 16, d: 14, floors: 2, enterable: true, color: 0x4f4745, accent: 0xffb347, facadeStyle: 'masonry' },
];

/** Bâtiments visitables placés exactement dans leurs parcelles d'îlots (grille 8 × 8). */
const SLOT_LANDMARKS: LandmarkSlotSpec[] = [
  // ── OWL (îlots centraux 3,3 · 4,3 · 4,4 · bordures internes) ──
  { id: 'owl-hq', name: 'TOUR OWL · QG', archetype: 'hq_tower', ix: 4, iz: 3, slot: 'sw', w: 24, d: 22, floors: 4, color: 0x3f4e57, accent: 0xe6c15c, facadeStyle: 'glass' },
  { id: 'owl-police', name: 'POSTE SENTINELLES OWL', archetype: 'police_hq', ix: 4, iz: 3, slot: 'se', w: 18, d: 16, floors: 2, color: 0x45586e, accent: 0x5cbaff, facadeStyle: 'masonry' },
  { id: 'owl-bistrot', name: 'RESTAURANT L’ENVOL', archetype: 'restaurant', ix: 4, iz: 3, slot: 'nw', w: 16, d: 14, floors: 2, color: 0x9e634b, accent: 0xffc670, facadeStyle: 'brick', awningColor: 0x8f3a2e, hasBalconies: true },
  { id: 'owl-museum', name: 'MUSÉE DE BLACKOWL', archetype: 'museum_library', ix: 4, iz: 3, slot: 'ne', w: 22, d: 16, floors: 2, color: 0xc9bfa8, accent: 0x9ed6f5, facadeStyle: 'masonry' },

  { id: 'owl-cinema', name: 'CINÉMA LE NOCTURNE', archetype: 'cinema', ix: 3, iz: 3, slot: 'se', w: 22, d: 18, floors: 2, color: 0x3d334a, accent: 0xff6b8b, facadeStyle: 'masonry', awningColor: 0x992e47 },
  { id: 'owl-bakery', name: 'BOULANGERIE L’ÉPI D’OR', archetype: 'bakery_cafe', ix: 3, iz: 3, slot: 'sw', w: 14, d: 13, floors: 2, color: 0xd9b382, accent: 0xffcf75, facadeStyle: 'brick', awningColor: 0xb85239, hasBalconies: true },
  { id: 'owl-bank', name: 'BANQUE CENTRALE BW', archetype: 'bank_bw', ix: 3, iz: 3, slot: 'ne', w: 18, d: 16, floors: 3, color: 0xc2b9a7, accent: 0xf0c954, facadeStyle: 'masonry' },
  { id: 'owl-hotel', name: 'GRAND HÔTEL OWL', archetype: 'hotel', ix: 3, iz: 3, slot: 'nw', w: 20, d: 16, floors: 4, color: 0xd6c7b2, accent: 0xf2cb74, facadeStyle: 'plaster', hasBalconies: true },

  { id: 'owl-pharmacy', name: 'PHARMACIE DE LA PLACE', archetype: 'pharmacy', ix: 4, iz: 4, slot: 'nw', w: 14, d: 13, floors: 2, color: 0xd2dedb, accent: 0x5df2a5, facadeStyle: 'plaster', awningColor: 0x2f8a5e },
  { id: 'owl-metro', name: 'MÉTRO OWL CENTRE', archetype: 'metro_station', ix: 4, iz: 4, slot: 'sw', w: 14, d: 12, floors: 1, color: 0x3d5561, accent: 0x52e6ff, facadeStyle: 'steel' },
  { id: 'owl-clinic', name: 'CLINIQUE CENTRALE', archetype: 'clinic', ix: 4, iz: 4, slot: 'ne', w: 16, d: 14, floors: 2, color: 0xc4d6d3, accent: 0x61f2a7, facadeStyle: 'plaster' },
  { id: PLAYER_HOUSE_ID, name: PLAYER_HOUSE_NAME, archetype: 'player_house', ix: 4, iz: 4, slot: 'se', w: HOUSE_WIDTH, d: HOUSE_DEPTH, floors: 2, color: 0xe8e2d7, accent: 0x52e6c8, facadeStyle: 'plaster', hasBalconies: true, overrideX: HOUSE_CENTER_X, overrideZ: HOUSE_CENTER_Z },

  { id: 'owl-office-w', name: 'BUREAUX HORIZON', archetype: 'office', ix: 2, iz: 4, slot: 'ne', w: 18, d: 16, floors: 3, color: 0x56646e, accent: 0x7bcff5, facadeStyle: 'glass' },
  { id: 'owl-cafe-s', name: 'CAFÉ DES ARCADES', archetype: 'bakery_cafe', ix: 2, iz: 3, slot: 'se', w: 15, d: 13, floors: 2, color: 0xc48a62, accent: 0xffbc66, facadeStyle: 'plaster', awningColor: 0x9c4132, hasBalconies: true },
  { id: 'owl-build-n', name: 'CHANTIER PLACE NORD', archetype: 'construction', ix: 3, iz: 2, slot: 'se', w: 18, d: 16, floors: 3, color: 0x6e6a61, accent: 0xf2b53d, facadeStyle: 'steel' },
  { id: 'owl-shop-e', name: 'GALERIE OWL EST', archetype: 'shop', ix: 5, iz: 3, slot: 'sw', w: 15, d: 13, floors: 2, color: 0xb58963, accent: 0xe6c15c, facadeStyle: 'brick', awningColor: 0x456e62 },
  { id: 'owl-cinema-s', name: 'CINÉMA PANORAMA', archetype: 'cinema', ix: 4, iz: 5, slot: 'nw', w: 20, d: 16, floors: 2, color: 0x433b52, accent: 0xc89eff, facadeStyle: 'masonry', awningColor: 0x6e3ca6 },

  // ── SYLVA (Nord-Ouest) ──
  { id: 'sylva-office', name: 'PAVILLON CANOPÉE', archetype: 'office', ix: 2, iz: 1, slot: 'sw', w: 16, d: 14, floors: 2, color: 0x6c8767, accent: 0xa6e68a, facadeStyle: 'wood' },
  { id: 'sylva-bakery', name: 'SALON DE THÉ SYLVA', archetype: 'bakery_cafe', ix: 2, iz: 1, slot: 'se', w: 14, d: 12, floors: 2, color: 0xc99c72, accent: 0xf2d97e, facadeStyle: 'brick', awningColor: 0x5f854d },
  { id: 'sylva-metro', name: 'MÉTRO SYLVA', archetype: 'metro_station', ix: 2, iz: 2, slot: 'nw', w: 14, d: 12, floors: 1, color: 0x45694e, accent: 0x82f09b, facadeStyle: 'steel' },
  { id: 'sylva-resto', name: 'RESTAURANT LA CLAIRIÈRE', archetype: 'restaurant', ix: 1, iz: 2, slot: 'nw', w: 16, d: 14, floors: 2, color: 0x997352, accent: 0xd9e87b, facadeStyle: 'wood', awningColor: 0x4c7a49, hasBalconies: true },
  { id: 'sylva-pharmacy', name: 'HERBORISTERIE & PHARMACIE', archetype: 'pharmacy', ix: 1, iz: 2, slot: 'ne', w: 15, d: 13, floors: 2, color: 0xb8ccb4, accent: 0x63f2a4, facadeStyle: 'plaster', awningColor: 0x398055 },
  { id: 'sylva-museum', name: 'CONSERVATOIRE VÉGÉTAL', archetype: 'museum_library', ix: 1, iz: 0, slot: 'sw', w: 20, d: 15, floors: 2, color: 0x8da184, accent: 0xaef291, facadeStyle: 'masonry' },
  { id: 'sylva-build', name: 'CHANTIER ÉCO-TOUR', archetype: 'construction', ix: 0, iz: 1, slot: 'ne', w: 18, d: 16, floors: 3, color: 0x616b5a, accent: 0xd4c957, facadeStyle: 'steel' },
  { id: 'sylva-clinic', name: 'POSTE FORESTIER', archetype: 'clinic', ix: 2, iz: 0, slot: 'sw', w: 15, d: 13, floors: 2, color: 0x8ba68f, accent: 0x6bf5a9, facadeStyle: 'wood' },

  // ── GIVREMUR (Nord-Est) ──
  { id: 'cryo-office', name: 'BUREAUX BORÉALIS', archetype: 'office', ix: 5, iz: 2, slot: 'nw', w: 18, d: 16, floors: 3, color: 0x8aa8ba, accent: 0xa6e7ff, facadeStyle: 'glass' },
  { id: 'cryo-bakery', name: 'CHOCOLATERIE BORÉALE', archetype: 'bakery_cafe', ix: 5, iz: 2, slot: 'ne', w: 14, d: 12, floors: 2, color: 0xc2b2a3, accent: 0xffd280, facadeStyle: 'plaster', awningColor: 0x46789c },
  { id: 'cryo-metro', name: 'MÉTRO GIVREMUR', archetype: 'metro_station', ix: 5, iz: 2, slot: 'se', w: 14, d: 12, floors: 1, color: 0x7496ab, accent: 0x8ae8ff, facadeStyle: 'steel' },
  { id: 'cryo-resto', name: 'REFUGE DU GLACIER', archetype: 'restaurant', ix: 6, iz: 2, slot: 'nw', w: 16, d: 14, floors: 2, color: 0x8c735e, accent: 0xffcf87, facadeStyle: 'wood', awningColor: 0x3b6e8c, hasBalconies: true },
  { id: 'cryo-res', name: 'CHALET DES GLACES', archetype: 'residential', ix: 6, iz: 2, slot: 'sw', w: 16, d: 14, floors: 2, color: 0xa18873, accent: 0x9fe6ff, facadeStyle: 'wood', hasBalconies: true },
  { id: 'cryo-armory', name: 'ARMURERIE POLAIRE', archetype: 'armory', ix: 5, iz: 0, slot: 'sw', w: 16, d: 14, floors: 2, color: 0x6f8c9c, accent: 0x89e2ff, facadeStyle: 'masonry', awningColor: 0x3b667d },
  { id: 'cryo-build', name: 'CHANTIER TOUR GIVRE', archetype: 'construction', ix: 6, iz: 1, slot: 'nw', w: 18, d: 16, floors: 3, color: 0x889da8, accent: 0x87dcff, facadeStyle: 'steel' },
  { id: 'cryo-clinic', name: 'CLINIQUE BORÉALE', archetype: 'clinic', ix: 4, iz: 0, slot: 'se', w: 15, d: 13, floors: 2, color: 0xb9d4de, accent: 0x6ef7c5, facadeStyle: 'plaster' },

  // ── APEX-CHANTIER (Est) ──
  { id: 'apex-office-1', name: 'CYBER-BUREAUX NEXUS', archetype: 'office', ix: 6, iz: 5, slot: 'nw', w: 20, d: 16, floors: 4, color: 0x3b4d5c, accent: 0x45f2d2, facadeStyle: 'glass' },
  { id: 'apex-build-2', name: 'CHANTIER PASSERELLE EST', archetype: 'construction', ix: 7, iz: 4, slot: 'nw', w: 18, d: 16, floors: 3, color: 0x5a6369, accent: 0xffb845, facadeStyle: 'steel' },
  { id: 'apex-office-2', name: 'TOUR NÉON VECTEUR', archetype: 'office', ix: 7, iz: 3, slot: 'sw', w: 18, d: 16, floors: 3, color: 0x364759, accent: 0x6bc7ff, facadeStyle: 'glass' },
  { id: 'apex-shop', name: 'BOUTIQUE CYBER-APEX BW', archetype: 'shop', ix: 6, iz: 3, slot: 'sw', w: 16, d: 14, floors: 2, color: 0x3f525c, accent: 0x4bf5d6, facadeStyle: 'glass', awningColor: 0x227870 },
  { id: 'apex-arcade', name: 'ARCADE CYBER-PULSE', archetype: 'arcade_club', ix: 6, iz: 3, slot: 'se', w: 18, d: 14, floors: 2, color: 0x2f314a, accent: 0xf25cff, facadeStyle: 'plaster', awningColor: 0x822c9c },
  { id: 'apex-resto', name: 'BISTROT DES BÂTISSEURS', archetype: 'restaurant', ix: 5, iz: 4, slot: 'ne', w: 15, d: 13, floors: 2, color: 0x99654a, accent: 0xffb95c, facadeStyle: 'brick', awningColor: 0xb8662a },
  { id: 'apex-gas', name: 'STATION-SERVICE APEX', archetype: 'gas_station', ix: 5, iz: 5, slot: 'nw', w: 18, d: 14, floors: 1, color: 0xd9a73b, accent: 0x4bf2d2, facadeStyle: 'steel' },
  { id: 'apex-bank', name: 'BANQUE APEX BW', archetype: 'bank_bw', ix: 5, iz: 5, slot: 'ne', w: 18, d: 15, floors: 3, color: 0x4d5d6b, accent: 0xf0c954, facadeStyle: 'masonry' },
  { id: 'apex-cinema', name: 'CINÉMA HOLO-PLEX', archetype: 'cinema', ix: 7, iz: 5, slot: 'nw', w: 22, d: 16, floors: 2, color: 0x333c4d, accent: 0x56f0ff, facadeStyle: 'glass', awningColor: 0x2c6e8f },

  // ── PORT-AIGUE (Sud-Est) ──
  { id: 'port-hangar-2', name: 'HANGAR MARITIME 02', archetype: 'warehouse', ix: 5, iz: 7, slot: 'nw', w: 22, d: 16, floors: 2, color: 0x496573, accent: 0x7ad4f0, facadeStyle: 'steel' },
  { id: 'port-gas', name: 'STATION DU PORT', archetype: 'gas_station', ix: 5, iz: 7, slot: 'ne', w: 18, d: 14, floors: 1, color: 0x4b7487, accent: 0x7ae2ff, facadeStyle: 'steel' },
  { id: 'port-bakery', name: 'CAFÉ DU QUAI', archetype: 'bakery_cafe', ix: 4, iz: 6, slot: 'ne', w: 14, d: 12, floors: 2, color: 0xd6b085, accent: 0xffcf78, facadeStyle: 'plaster', awningColor: 0x367a8a },
  { id: 'port-fashion', name: 'BOUTIQUE MARINE AIGUE', archetype: 'fashion_shop', ix: 4, iz: 6, slot: 'nw', w: 15, d: 13, floors: 2, color: 0xd4ccb8, accent: 0x69d6f5, facadeStyle: 'plaster', awningColor: 0x2d5e7a, hasBalconies: true },
  { id: 'port-office', name: 'CAPITAINERIE AIGUE', archetype: 'office', ix: 4, iz: 6, slot: 'se', w: 18, d: 16, floors: 3, color: 0x587985, accent: 0x80dcff, facadeStyle: 'masonry' },
  { id: 'port-hotel', name: 'HÔTEL DES VOILES', archetype: 'hotel', ix: 3, iz: 6, slot: 'ne', w: 20, d: 15, floors: 3, color: 0xe0d2bc, accent: 0x7bdaf5, facadeStyle: 'plaster', hasBalconies: true },
  { id: 'port-metro', name: 'MÉTRO PORT-AIGUE', archetype: 'metro_station', ix: 4, iz: 5, slot: 'se', w: 14, d: 12, floors: 1, color: 0x3d6678, accent: 0x6edcf5, facadeStyle: 'steel' },
  { id: 'port-build', name: 'CHANTIER NAVAL', archetype: 'construction', ix: 4, iz: 7, slot: 'ne', w: 18, d: 15, floors: 2, color: 0x5c686e, accent: 0xf2b949, facadeStyle: 'steel' },

  // ── BRAISE (Sud-Ouest) ──
  { id: 'braise-forge-2', name: 'USINE EMBRASÉE SUD', archetype: 'foundry_forge', ix: 0, iz: 5, slot: 'ne', w: 20, d: 16, floors: 2, color: 0x5e362a, accent: 0xff7733, facadeStyle: 'basalt' },
  { id: 'braise-pharmacy', name: 'PHARMACIE D’URGENCE', archetype: 'pharmacy', ix: 1, iz: 6, slot: 'nw', w: 14, d: 12, floors: 2, color: 0x876f66, accent: 0x6ef0a4, facadeStyle: 'plaster', awningColor: 0x327d55 },
  { id: 'braise-build', name: 'CHANTIER SINISTRÉ', archetype: 'construction', ix: 1, iz: 6, slot: 'sw', w: 18, d: 16, floors: 3, color: 0x543f38, accent: 0xff853d, facadeStyle: 'steel' },
  { id: 'braise-gas', name: 'RELAIS CARBURANT BRAISE', archetype: 'gas_station', ix: 2, iz: 5, slot: 'nw', w: 18, d: 14, floors: 1, color: 0x8a452d, accent: 0xff9340, facadeStyle: 'steel' },
  { id: 'braise-metro', name: 'MÉTRO BRAISE', archetype: 'metro_station', ix: 2, iz: 5, slot: 'sw', w: 14, d: 12, floors: 1, color: 0x593930, accent: 0xff823b, facadeStyle: 'steel' },
  { id: 'braise-clinic', name: 'POSTE MÉDICAL BRAISE', archetype: 'clinic', ix: 2, iz: 5, slot: 'ne', w: 15, d: 13, floors: 2, color: 0x7d685e, accent: 0x6ef0a4, facadeStyle: 'plaster' },
  { id: 'braise-office', name: 'BUREAUX CENDRE', archetype: 'office', ix: 0, iz: 6, slot: 'ne', w: 18, d: 16, floors: 2, color: 0x63483e, accent: 0xff944d, facadeStyle: 'brick' },
  { id: 'braise-armory', name: 'ARMURERIE DE LA FORGE', archetype: 'armory', ix: 1, iz: 4, slot: 'nw', w: 16, d: 14, floors: 2, color: 0x663d2f, accent: 0xff7a38, facadeStyle: 'basalt', awningColor: 0x993e24 },
  // ── 10 lieux visitables ajoutés (un ou plusieurs par quartier, parcelles libres d'îlots ordinaires) ──
  { id: 'owl-cinema-lumen', name: 'CINÉ-LUMEN OWL', archetype: 'cinema', ix: 5, iz: 4, slot: 'nw', w: 18, d: 15, floors: 2, color: 0x2f3442, accent: 0xffc65c, facadeStyle: 'glass', awningColor: 0x8a2f3c },
  { id: 'sylva-fournil', name: 'FOURNIL DE LA CANOPÉE', archetype: 'bakery_cafe', ix: 1, iz: 0, slot: 'nw', w: 15, d: 13, floors: 2, color: 0xb89a72, accent: 0xa8f08a, facadeStyle: 'wood', awningColor: 0x4f7a3e, hasBalconies: true },
  { id: 'sylva-auberge', name: 'AUBERGE DES CIMES', archetype: 'hotel', ix: 0, iz: 0, slot: 'nw', w: 18, d: 15, floors: 3, color: 0x7d6a52, accent: 0x9ce87d, facadeStyle: 'wood', hasBalconies: true },
  { id: 'givre-banque', name: 'BANQUE BW DU GLACIER', archetype: 'bank_bw', ix: 4, iz: 0, slot: 'ne', w: 18, d: 15, floors: 3, color: 0xb7c9d4, accent: 0xe6c15c, facadeStyle: 'masonry' },
  { id: 'givre-infirmerie', name: 'INFIRMERIE BORÉALE', archetype: 'clinic', ix: 6, iz: 0, slot: 'sw', w: 16, d: 14, floors: 2, color: 0xd6e4ec, accent: 0x6ef0a4, facadeStyle: 'ice' },
  { id: 'apex-volt', name: 'STATION APEX VOLT', archetype: 'gas_station', ix: 7, iz: 3, slot: 'nw', w: 18, d: 14, floors: 1, color: 0x3b4650, accent: 0x42f5e6, facadeStyle: 'steel' },
  { id: 'apex-salle-neon', name: 'SALLE NÉON GRUE-NOIRE', archetype: 'arcade_club', ix: 6, iz: 3, slot: 'ne', w: 17, d: 14, floors: 2, color: 0x2a2838, accent: 0xf7b93e, facadeStyle: 'steel', awningColor: 0x6b3fa0 },
  { id: 'port-musee-maritime', name: 'MUSÉE MARITIME AIGUE', archetype: 'museum_library', ix: 4, iz: 5, slot: 'ne', w: 20, d: 15, floors: 2, color: 0xc7c0ad, accent: 0x76d6f5, facadeStyle: 'masonry' },
  { id: 'port-cantine', name: 'CANTINE DES MARÉES', archetype: 'restaurant', ix: 3, iz: 6, slot: 'se', w: 16, d: 14, floors: 2, color: 0xd2b48c, accent: 0xffcc7a, facadeStyle: 'plaster', awningColor: 0x2a6680, hasBalconies: true },
  { id: 'braise-pharmacie', name: 'PHARMACIE DES CENDRES', archetype: 'pharmacy', ix: 1, iz: 3, slot: 'nw', w: 15, d: 13, floors: 2, color: 0x6e5246, accent: 0x6ef0a4, facadeStyle: 'brick', awningColor: 0x2f7a52 },
  // ── Achèvement du secteur Sud-Est (4 nouveaux îlots 6,6 · 7,6 · 6,7 · 7,7 : Front Maritime & Pôle Gare Port-Aigue) ──
  { id: 'port-marche-maritime', name: 'GRAND MARCHÉ MARITIME', archetype: 'shop', ix: 6, iz: 6, slot: 'nw', w: 18, d: 14, floors: 2, color: 0x5c8091, accent: 0x74dcf5, facadeStyle: 'plaster', awningColor: 0x266580 },
  { id: 'port-clinique-est', name: 'CLINIQUE DU FRONT DE MER', archetype: 'clinic', ix: 6, iz: 6, slot: 'ne', w: 16, d: 14, floors: 2, color: 0xcbe0de, accent: 0x61f2a7, facadeStyle: 'plaster' },
  { id: 'port-boulangerie-jetee', name: 'BOULANGERIE DE LA JETÉE', archetype: 'bakery_cafe', ix: 6, iz: 6, slot: 'sw', w: 15, d: 13, floors: 2, color: 0xd9b98c, accent: 0xffcf78, facadeStyle: 'brick', awningColor: 0x2e6f87, hasBalconies: true },
  { id: 'port-hotel-riviera', name: 'HÔTEL RIVIERA OCÉAN', archetype: 'hotel', ix: 7, iz: 6, slot: 'sw', w: 20, d: 15, floors: 4, color: 0xe2d5be, accent: 0x7ae2ff, facadeStyle: 'plaster', hasBalconies: true },
  { id: 'port-tech-horizon', name: 'TECH-STORE HORIZON', archetype: 'tech_store', ix: 7, iz: 6, slot: 'se', w: 16, d: 14, floors: 2, color: 0x354d5e, accent: 0x45f5e8, facadeStyle: 'glass', awningColor: 0x216a7d },
  { id: 'port-cinema-large', name: 'CINÉMA LE GRAND LARGE', archetype: 'cinema', ix: 6, iz: 7, slot: 'nw', w: 22, d: 16, floors: 2, color: 0x363a52, accent: 0x66e6ff, facadeStyle: 'masonry', awningColor: 0x2a5f82 },
  { id: 'port-armory-docks', name: 'ARMURERIE DES DOCKS', archetype: 'armory', ix: 6, iz: 7, slot: 'ne', w: 16, d: 14, floors: 2, color: 0x445661, accent: 0x7ef0b4, facadeStyle: 'steel', awningColor: 0x2f636e },
  { id: 'port-banque-maritime', name: 'BANQUE BW MARITIME', archetype: 'bank_bw', ix: 6, iz: 7, slot: 'sw', w: 18, d: 15, floors: 3, color: 0xc2c6bd, accent: 0xf0c954, facadeStyle: 'masonry' },
  { id: 'port-tour-phare', name: 'TOUR DU PHARE · BUREAUX', archetype: 'office', ix: 7, iz: 7, slot: 'nw', w: 20, d: 16, floors: 4, color: 0x436070, accent: 0x80e2ff, facadeStyle: 'glass' },
  { id: 'port-resto-criee', name: 'RESTAURANT LA CRIÉE', archetype: 'restaurant', ix: 7, iz: 7, slot: 'ne', w: 16, d: 14, floors: 2, color: 0xd6b88e, accent: 0xffc870, facadeStyle: 'plaster', awningColor: 0x2a6680, hasBalconies: true },
  { id: 'port-arcade-vague', name: 'CLUB ARCADE VAGUE BLEUE', archetype: 'arcade_club', ix: 7, iz: 7, slot: 'sw', w: 18, d: 14, floors: 2, color: 0x2c344d, accent: 0x56f0ff, facadeStyle: 'glass', awningColor: 0x26658c },

  // ── Nouveaux équipements publics BlackWorld (mairie, supermarché, bibliothèque, garage auto) ──
  { id: 'owl-town-hall', name: 'MAIRIE DE BLACKWORLD', archetype: 'town_hall', ix: 2, iz: 4, slot: 'sw', w: 22, d: 16, floors: 2, color: 0xc9bca4, accent: 0xe6c15c, facadeStyle: 'masonry', hasBalconies: true },
  { id: 'port-supermarket', name: 'SUPERMARCHÉ BW DU PORT', archetype: 'supermarket', ix: 3, iz: 7, slot: 'ne', w: 20, d: 15, floors: 1, color: 0x537a8c, accent: 0x8ae0ff, facadeStyle: 'plaster', awningColor: 0x2b6b8a },
  { id: 'sylva-library', name: 'BIBLIOTHÈQUE MUNICIPALE SYLVA', archetype: 'library', ix: 0, iz: 2, slot: 'nw', w: 18, d: 15, floors: 2, color: 0x8f7354, accent: 0x9ef086, facadeStyle: 'wood' },
  { id: 'braise-auto-garage', name: 'GARAGE AUTOMOBILE BRAISE', archetype: 'auto_garage', ix: 0, iz: 4, slot: 'se', w: 18, d: 14, floors: 1, color: 0x544540, accent: 0xff7c3d, facadeStyle: 'steel' },
];

export const DISTRICT_PALETTES: Record<
  DistrictId,
  { color: number; accent: number; style: FacadeStyle; awning?: number; balconies?: boolean }[]
> = {
  owl: [
    { color: 0xc9bca4, accent: 0xe6c15c, style: 'plaster', awning: 0x9c4534, balconies: true },
    { color: 0x9c5e4b, accent: 0xf2c974, style: 'brick', awning: 0x3b6e5c, balconies: true },
    { color: 0x4f6370, accent: 0x7dd4f5, style: 'glass' },
    { color: 0xd4b68c, accent: 0xffcc6e, style: 'plaster', awning: 0x2f5f7a, balconies: true },
    { color: 0x6e7d73, accent: 0xb8e694, style: 'masonry', balconies: true },
    { color: 0x7d5866, accent: 0xf2a6c9, style: 'brick', awning: 0x4f3b6e },
  ],
  sylva: [
    { color: 0x8f7354, accent: 0x9ef086, style: 'wood', awning: 0x3f6e44, balconies: true },
    { color: 0x6c8767, accent: 0xb8f294, style: 'plaster', awning: 0x4d7d4a, balconies: true },
    { color: 0xb89674, accent: 0xdfe87d, style: 'brick', balconies: true },
    { color: 0x527358, accent: 0x7ee89c, style: 'glass' },
    { color: 0xc4bca3, accent: 0x90e084, style: 'plaster', balconies: true },
  ],
  givremur: [
    { color: 0xb8d0de, accent: 0x87ecff, style: 'ice' },
    { color: 0x89a8ba, accent: 0xa6e7ff, style: 'glass' },
    { color: 0xd2e0e8, accent: 0x7be0ff, style: 'plaster', awning: 0x376985, balconies: true },
    { color: 0x877261, accent: 0xffd28a, style: 'wood', balconies: true },
    { color: 0x6b8296, accent: 0x9ee6ff, style: 'masonry' },
  ],
  apex_chantier: [
    { color: 0x3c4f61, accent: 0x46f2d2, style: 'glass' },
    { color: 0x57636e, accent: 0xf7b93e, style: 'steel' },
    { color: 0x475c6e, accent: 0x6ec9ff, style: 'glass' },
    { color: 0x8c5e49, accent: 0xffb84d, style: 'brick' },
    { color: 0x394557, accent: 0xd478ff, style: 'masonry' },
  ],
  port_aigue: [
    { color: 0xd9be93, accent: 0x74d8f5, style: 'plaster', awning: 0x2b6b8a, balconies: true },
    { color: 0x537a8c, accent: 0x8ae0ff, style: 'masonry', awning: 0xb85838 },
    { color: 0xb3644c, accent: 0xffcc7a, style: 'brick', balconies: true },
    { color: 0xd4d2c3, accent: 0x64cce8, style: 'plaster', awning: 0x31707d, balconies: true },
    { color: 0x4d6873, accent: 0x78d2eb, style: 'steel' },
  ],
  braise: [
    { color: 0x663f32, accent: 0xff6b35, style: 'basalt' },
    { color: 0x8c4a35, accent: 0xff9248, style: 'brick' },
    { color: 0x544540, accent: 0xff7c3d, style: 'steel' },
    { color: 0x785648, accent: 0xffb35c, style: 'masonry' },
    { color: 0x4d3832, accent: 0xff5a26, style: 'basalt' },
  ],
  foret_est: [
    { color: 0x785b40, accent: 0x6ce88a, style: 'wood', balconies: true },
  ],
  montagnes_ouest: [
    { color: 0x7a5c44, accent: 0xa6e4ff, style: 'wood', balconies: true },
  ],
  lac_nord: [
    { color: 0x627c8a, accent: 0x6ce4ff, style: 'wood', balconies: true },
  ],
  zoo_sud: [
    { color: 0xb89668, accent: 0xf2c65c, style: 'plaster', awning: 0x3b7a52, balconies: true },
  ],
};

const INFILL_ARCHETYPES: Record<DistrictId, BuildingArchetype[]> = {
  owl: ['residential', 'office', 'shop', 'hotel', 'bakery_cafe', 'restaurant'],
  sylva: ['residential', 'office', 'greenhouse', 'bakery_cafe'],
  givremur: ['residential', 'office', 'hotel', 'cryo_lab'],
  apex_chantier: ['office', 'construction', 'tech_store', 'residential'],
  port_aigue: ['residential', 'warehouse', 'office', 'restaurant', 'hotel'],
  braise: ['foundry_forge', 'construction', 'residential', 'office'],
  foret_est: ['ranger_station'],
  montagnes_ouest: ['mountain_chalet'],
  lac_nord: ['lake_boathouse'],
  zoo_sud: ['zoo_pavilion'],
};

const CAR_COLORS = [
  0xc93b32, 0x2b5c8a, 0xd9e0e3, 0x2c3438, 0x3c7358,
  0xd9a63b, 0x7c8c96, 0x8a4832, 0x4b426b, 0x3a7a85,
];

/** Génère la liste fixe des bâtiments (landmarks visitables + immeubles d'îlot par parcelle exacte). */
export function buildPrelaidBuildings(blocks: readonly CityBlock[]): BuildingSpec[] {
  const blockMap = new Map<string, CityBlock>();
  for (const b of blocks) blockMap.set(`${b.ix},${b.iz}`, b);

  const buildings: BuildingSpec[] = [...PLAZA_ADJACENT_LANDMARKS];
  const occupiedSlots = new Set<string>();

  for (const spec of SLOT_LANDMARKS) {
    const key = `${spec.ix},${spec.iz}`;
    const blk = blockMap.get(key);
    if (!blk) continue;
    const slotKey = `${key}:${spec.slot}`;
    occupiedSlots.add(slotKey);
    const bounds = lotBounds(blk, spec.slot);
    const bx = spec.overrideX ?? bounds.x;
    const bz = spec.overrideZ ?? bounds.z;
    buildings.push({
      id: spec.id,
      name: spec.name,
      archetype: spec.archetype,
      district: districtAt(bx, bz),
      x: bx,
      z: bz,
      w: spec.w,
      d: spec.d,
      floors: spec.floors,
      enterable: true,
      color: spec.color,
      accent: spec.accent,
      facadeStyle: spec.facadeStyle,
      awningColor: spec.awningColor,
      hasBalconies: spec.hasBalconies,
    });
  }

  // Immeubles d'îlot pré-disposés dans toutes les parcelles restantes des îlots ordinaires
  // Inclut ~18 gratte-ciels (10–18 étages) et formes architecturales variées (gradins, cylindres, podium, L, toits en pente, dômes)
  const slots: LotSlot[] = ['nw', 'ne', 'sw', 'se'];
  for (const blk of blocks) {
    const key = `${blk.ix},${blk.iz}`;
    if (PLAZA_BLOCK_KEYS.has(key) || RECREATION_BLOCK_KEYS.has(key)) continue;
    for (let sIdx = 0; sIdx < slots.length; sIdx++) {
      const slot = slots[sIdx];
      if (occupiedSlots.has(`${key}:${slot}`)) continue;
      const hash = (blk.ix * 31 + blk.iz * 17 + sIdx * 13) >>> 0;
      const bounds = lotBounds(blk, slot);
      const district = districtAt(bounds.x, bounds.z);
      const isSkyscraperZone =
        district === 'owl' ||
        district === 'apex_chantier' ||
        district === 'givremur' ||
        (blk.ix >= 6 && blk.iz >= 6);
      const makeSkyscraper = isSkyscraperZone && hash % 7 === 0;
      const pool = INFILL_ARCHETYPES[district];
      const archetype: BuildingArchetype = makeSkyscraper ? 'skyscraper' : pool[hash % pool.length];
      const palettes = DISTRICT_PALETTES[district];
      const pal = palettes[(hash + 3) % palettes.length];
      const w = makeSkyscraper ? 18 + (hash % 3) * 2 : 15 + (hash % 5) * 2;
      const d = makeSkyscraper ? 18 + ((hash >> 2) % 3) * 2 : 13 + ((hash >> 2) % 4) * 2;
      const floors = makeSkyscraper
        ? 10 + (hash % 9)
        : archetype === 'office' || archetype === 'hotel'
          ? 3 + (hash % 4)
          : archetype === 'construction'
            ? 2 + (hash % 3)
            : 2 + (hash % 2);
      const shape: BuildingShape = makeSkyscraper
        ? (['stepped_tower', 'cylinder_tower', 'podium_tower'] as const)[hash % 3]
        : archetype === 'greenhouse'
          ? 'dome'
          : archetype === 'residential' || archetype === 'bakery_cafe' || archetype === 'restaurant'
            ? hash % 3 === 0
              ? 'gable_roof'
              : hash % 3 === 1
                ? 'l_shape'
                : 'box'
            : archetype === 'office' || archetype === 'hotel'
              ? hash % 3 === 0
                ? 'podium_tower'
                : hash % 3 === 1
                  ? 'stepped_tower'
                  : 'l_shape'
              : 'box';
      buildings.push({
        id: `blk-${blk.ix}-${blk.iz}-${slot}`,
        name: makeSkyscraper
          ? `TOUR ${district.toUpperCase()} · ${blk.ix}${blk.iz}`
          : `${district.toUpperCase()} · ÎLOT ${blk.ix}-${blk.iz}`,
        archetype,
        district,
        x: bounds.x,
        z: bounds.z,
        w,
        d,
        floors,
        enterable: false,
        color: pal.color,
        accent: pal.accent,
        facadeStyle: makeSkyscraper && hash % 2 === 0 ? 'glass' : pal.style,
        shape,
        awningColor: makeSkyscraper ? undefined : pal.awning,
        hasBalconies: makeSkyscraper ? false : pal.balconies,
      });
    }
  }

  return buildings;
}

/**
 * Construit les complexes sportifs, stades (foot, basket, handball, tennis),
 * skatepark, aires de jeux pour enfants et jardins de cours d'îlots (zéro espace nu).
 */
export function buildPrelaidRecreationZones(blocks: readonly CityBlock[]): RecreationZone[] {
  const zones: RecreationZone[] = [];
  const blockMap = new Map<string, CityBlock>();
  for (const b of blocks) blockMap.set(`${b.ix},${b.iz}`, b);

  // 1. Îlot 3,1 : GRAND STADE DE FOOTBALL + aire de jeux & fitness périphérique
  const bFoot = blockMap.get('3,1');
  if (bFoot) {
    zones.push(
      {
        id: 'rec-football-stadium',
        name: 'STADE DE FOOTBALL BLACKOWL',
        kind: 'football_stadium',
        x: bFoot.midX,
        z: bFoot.midZ - 8,
        w: 76,
        d: 52,
        district: bFoot.district,
      },
      {
        id: 'rec-stadium-playground',
        name: 'AIRE DE JEUX DU STADE',
        kind: 'playground',
        x: bFoot.midX - 20,
        z: bFoot.midZ + 33,
        w: 22,
        d: 16,
        district: bFoot.district,
      },
      {
        id: 'rec-stadium-fitness',
        name: 'PARC FITNESS DU STADE',
        kind: 'fitness_park',
        x: bFoot.midX + 18,
        z: bFoot.midZ + 33,
        w: 22,
        d: 16,
        district: bFoot.district,
      }
    );
  }

  // 2. Îlot 4,2 : COMPLEXE SPORTIF NORD (Basketball + Handball + Tennis + Jeux enfants)
  const bNorth = blockMap.get('4,2');
  if (bNorth) {
    zones.push(
      {
        id: 'rec-north-basket',
        name: 'TERRAIN DE BASKETBALL NORD',
        kind: 'basketball_court',
        x: bNorth.midX - 22,
        z: bNorth.midZ - 20,
        w: 30,
        d: 18,
        district: bNorth.district,
      },
      {
        id: 'rec-north-handball',
        name: 'TERRAIN DE HANDBALL NORD',
        kind: 'handball_court',
        x: bNorth.midX + 20,
        z: bNorth.midZ - 20,
        w: 34,
        d: 20,
        district: bNorth.district,
      },
      {
        id: 'rec-north-tennis',
        name: 'COURT DE TENNIS OWL',
        kind: 'tennis_court',
        x: bNorth.midX - 22,
        z: bNorth.midZ + 20,
        w: 28,
        d: 16,
        district: bNorth.district,
      },
      {
        id: 'rec-north-play',
        name: 'AIRE DE JEUX POUR ENFANTS NORD',
        kind: 'playground',
        x: bNorth.midX + 20,
        z: bNorth.midZ + 20,
        w: 26,
        d: 18,
        district: bNorth.district,
      }
    );
  }

  // 3. Îlot 3,5 : PARC FAMILIAL OWL SUD (Basketball + Tennis + Grand parc enfants + Fitness)
  const bOwlS = blockMap.get('3,5');
  if (bOwlS) {
    zones.push(
      {
        id: 'rec-owls-basket',
        name: 'TERRAIN DE BASKETBALL OWL SUD',
        kind: 'basketball_court',
        x: bOwlS.midX - 21,
        z: bOwlS.midZ - 20,
        w: 30,
        d: 18,
        district: bOwlS.district,
      },
      {
        id: 'rec-owls-play',
        name: 'GRAND PARC DE JEUX ENFANTS',
        kind: 'playground',
        x: bOwlS.midX + 21,
        z: bOwlS.midZ - 20,
        w: 28,
        d: 20,
        district: bOwlS.district,
      },
      {
        id: 'rec-owls-tennis',
        name: 'COURT DE TENNIS SUD',
        kind: 'tennis_court',
        x: bOwlS.midX - 21,
        z: bOwlS.midZ + 20,
        w: 28,
        d: 16,
        district: bOwlS.district,
      },
      {
        id: 'rec-owls-fitness',
        name: 'ESPACE PING-PONG & STREET-WORKOUT',
        kind: 'fitness_park',
        x: bOwlS.midX + 21,
        z: bOwlS.midZ + 20,
        w: 26,
        d: 18,
        district: bOwlS.district,
      }
    );
  }

  // 4. Îlot 2,6 : PARC DES SPORTS & SKATEPARK SUD (Handball + Skatepark + Basketball + Jeux)
  const bSouth = blockMap.get('2,6');
  if (bSouth) {
    zones.push(
      {
        id: 'rec-south-handball',
        name: 'TERRAIN DE HANDBALL SUD',
        kind: 'handball_court',
        x: bSouth.midX - 20,
        z: bSouth.midZ - 20,
        w: 34,
        d: 20,
        district: bSouth.district,
      },
      {
        id: 'rec-south-skate',
        name: 'SKATEPARK DE BLACKOWL',
        kind: 'skatepark',
        x: bSouth.midX + 22,
        z: bSouth.midZ - 20,
        w: 28,
        d: 20,
        district: bSouth.district,
      },
      {
        id: 'rec-south-basket',
        name: 'TERRAIN DE BASKETBALL PORT',
        kind: 'basketball_court',
        x: bSouth.midX - 20,
        z: bSouth.midZ + 20,
        w: 30,
        d: 18,
        district: bSouth.district,
      },
      {
        id: 'rec-south-play',
        name: 'AIRE DE JEUX ENFANTS SUD',
        kind: 'playground',
        x: bSouth.midX + 22,
        z: bSouth.midZ + 20,
        w: 26,
        d: 18,
        district: bSouth.district,
      }
    );
  }

  // 5. Îlot 7,2 : PARC BORÉAL & APEX (Basketball + Handball + Jeux + Fitness)
  const bEast = blockMap.get('7,2');
  if (bEast) {
    zones.push(
      {
        id: 'rec-east-basket',
        name: 'TERRAIN DE BASKETBALL EST',
        kind: 'basketball_court',
        x: bEast.midX - 21,
        z: bEast.midZ - 19,
        w: 30,
        d: 18,
        district: bEast.district,
      },
      {
        id: 'rec-east-handball',
        name: 'TERRAIN DE HANDBALL EST',
        kind: 'handball_court',
        x: bEast.midX + 20,
        z: bEast.midZ - 19,
        w: 34,
        d: 20,
        district: bEast.district,
      },
      {
        id: 'rec-east-play',
        name: 'AIRE DE JEUX ENFANTS EST',
        kind: 'playground',
        x: bEast.midX - 20,
        z: bEast.midZ + 20,
        w: 26,
        d: 18,
        district: bEast.district,
      },
      {
        id: 'rec-east-fitness',
        name: 'AIRE FITNESS & PING-PONG EST',
        kind: 'fitness_park',
        x: bEast.midX + 20,
        z: bEast.midZ + 20,
        w: 26,
        d: 18,
        district: bEast.district,
      }
    );
  }

  // 6. Jardins paysagers, pelouses, terrains de volley/multisport et micro-aires de jeux au cœur de CHAQUE îlot ordinaire
  for (const b of blocks) {
    const key = `${b.ix},${b.iz}`;
    if (PLAZA_BLOCK_KEYS.has(key) || RECREATION_BLOCK_KEYS.has(key)) continue;
    const h = (b.ix * 19 + b.iz * 23) % 10;
    const kind: RecreationKind =
      h === 0
        ? 'playground'
        : h === 1
          ? 'fitness_park'
          : h === 2
            ? 'volleyball_court'
            : h === 3
              ? 'multisport_court'
              : 'courtyard_park';
    const label =
      kind === 'playground'
        ? 'SQUARE ENFANTS'
        : kind === 'fitness_park'
          ? 'SQUARE FITNESS'
          : kind === 'volleyball_court'
            ? 'TERRAIN DE VOLLEY URBAIN'
            : kind === 'multisport_court'
              ? 'CITY-STADE MULTISPORT'
              : 'JARDIN D’ÎLOT';
    zones.push({
      id: `rec-yard-${b.ix}-${b.iz}`,
      name: label,
      kind,
      x: b.midX,
      z: b.midZ,
      w: kind === 'courtyard_park' ? 18 : kind === 'volleyball_court' || kind === 'multisport_court' ? 18 : 15,
      d: kind === 'courtyard_park' ? 18 : 14,
      district: b.district,
    });
  }

  return zones;
}

/** Construit le réseau routier orthogonal en rectangles STRICTEMENT disjoints (carrefours + tronçons). */
export function buildOrthogonalRoads(): RoadRect[] {
  const roads: RoadRect[] = [];

  // 1. Carrefours carrés/rectangulaires aux 81 intersections de la grille 8 × 8 complète
  for (let iz = 0; iz < GRID_AXES.length; iz++) {
    for (let ix = 0; ix < GRID_AXES.length; ix++) {
      const ax = GRID_AXES[ix];
      const az = GRID_AXES[iz];
      roads.push({
        x: ax,
        z: az,
        w: roadHalfWidth(ax) * 2,
        d: roadHalfWidth(az) * 2,
        rotY: 0,
        kind: 'crossing',
      });
    }
  }

  // 2. Tronçons horizontaux entre deux axes verticaux consécutifs
  for (let iz = 0; iz < GRID_AXES.length; iz++) {
    const az = GRID_AXES[iz];
    const kind: RoadRect['kind'] = az === 0 ? 'main' : 'secondary';
    const d = roadHalfWidth(az) * 2;
    for (let ix = 0; ix < GRID_AXES.length - 1; ix++) {
      const axL = GRID_AXES[ix];
      const axR = GRID_AXES[ix + 1];
      const x1 = axL + roadHalfWidth(axL);
      const x2 = axR - roadHalfWidth(axR);
      roads.push({
        x: (x1 + x2) / 2,
        z: az,
        w: x2 - x1,
        d,
        rotY: 0,
        kind,
      });
    }
  }

  // 3. Tronçons verticaux entre deux axes horizontaux consécutifs
  for (let ix = 0; ix < GRID_AXES.length; ix++) {
    const ax = GRID_AXES[ix];
    const kind: RoadRect['kind'] = ax === 0 ? 'main' : 'secondary';
    const w = roadHalfWidth(ax) * 2;
    for (let iz = 0; iz < GRID_AXES.length - 1; iz++) {
      const azT = GRID_AXES[iz];
      const azB = GRID_AXES[iz + 1];
      const z1 = azT + roadHalfWidth(azT);
      const z2 = azB - roadHalfWidth(azB);
      roads.push({
        x: ax,
        z: (z1 + z2) / 2,
        w,
        d: z2 - z1,
        rotY: 0,
        kind,
      });
    }
  }

  return roads;
}

/** Construit les trottoirs périmétriques de chaque îlot (4 bandes disjointes par îlot, ne traversent jamais les rues). */
export function buildBlockSidewalks(blocks: readonly CityBlock[]): SidewalkRect[] {
  const sidewalks: SidewalkRect[] = [];
  for (const b of blocks) {
    const fullW = b.curbRight - b.curbLeft;
    const innerD = b.curbBottom - b.curbTop - SIDEWALK_W * 2;
    const cx = (b.curbLeft + b.curbRight) / 2;
    const cz = (b.curbTop + b.curbBottom) / 2;
    // Nord & Sud
    sidewalks.push(
      { x: cx, z: b.curbTop + SIDEWALK_W / 2, w: fullW, d: SIDEWALK_W, district: b.district },
      { x: cx, z: b.curbBottom - SIDEWALK_W / 2, w: fullW, d: SIDEWALK_W, district: b.district }
    );
    // Ouest & Est (bornés strictement entre les bandes Nord et Sud)
    sidewalks.push(
      { x: b.curbLeft + SIDEWALK_W / 2, z: cz, w: SIDEWALK_W, d: innerD, district: b.district },
      { x: b.curbRight - SIDEWALK_W / 2, z: cz, w: SIDEWALK_W, d: innerD, district: b.district }
    );
  }
  return sidewalks;
}

/** Passages piétons alignés aux 4 branches de chaque carrefour de la grille 8 × 8. */
export function buildCrosswalks(): CrosswalkStrip[] {
  const out: CrosswalkStrip[] = [];
  for (const ix of GRID_AXES) {
    for (const iz of GRID_AXES) {
      const hx = roadHalfWidth(ix);
      const hz = roadHalfWidth(iz);
      const pad = isRoundaboutCenter(ix, iz) ? 3.2 : 2.0;
      if (ix > -CITY_HALF + 30) {
        out.push({ x: ix - hx - pad, z: iz, horizontal: false, spanHalf: hz - 1.2 });
      }
      if (ix < CITY_HALF - 30) {
        out.push({ x: ix + hx + pad, z: iz, horizontal: false, spanHalf: hz - 1.2 });
      }
      if (iz > -CITY_HALF + 30) {
        out.push({ x: ix, z: iz - hz - pad, horizontal: true, spanHalf: hx - 1.2 });
      }
      if (iz < CITY_HALF - 30) {
        out.push({ x: ix, z: iz + hz + pad, horizontal: true, spanHalf: hx - 1.2 });
      }
    }
  }
  return out;
}

/** Véhicules variés garés en créneau le long des bordures (strictement hors emprise tramway). */
export function buildPrelaidCars(): CarPlacement[] {
  const cars: CarPlacement[] = [];
  const addCar = (x: number, z: number, rotY: number, seed: number, forceVariant?: CarVariant) => {
    if (isInHarborWater(x, z, 2.5)) return;
    // Sur le Grand Boulevard Z=0 (double voie tramway + voies extérieures mobiles) et sur tout corridor tramway, aucun stationnement gênant
    if (Math.abs(z) < 7.2 && Math.abs(x) < 375) return;
    if (isInTramCorridor(x, z, 1.55)) return;
    if (isInBusStopZone(x, z, 1.8)) return;
    if (isInWarehouseZone(x, z, 1.8)) return;
    const district = districtAt(x, z);
    const vIdx = seed % 20;
    const variant: CarVariant =
      forceVariant ??
      (district === 'owl' && vIdx === 0
        ? 'patrol'
        : vIdx === 1 || vIdx === 11
          ? 'motorcycle'
          : vIdx === 2
            ? 'bus'
            : vIdx === 3 || (district === 'port_aigue' && vIdx % 4 === 0) || (district === 'apex_chantier' && vIdx % 5 === 0)
              ? 'truck'
              : vIdx === 4
                ? 'ambulance'
                : vIdx === 5
                  ? 'utility'
                  : vIdx < 11
                    ? 'sedan'
                    : vIdx < 17
                      ? 'suv'
                      : 'van');
    const color =
      variant === 'patrol'
        ? 0x263847
        : variant === 'ambulance'
          ? 0xf0f4f5
          : variant === 'bus'
            ? 0x275f78
            : variant === 'utility'
              ? 0xd68c2e
              : variant === 'truck'
                ? CAR_COLORS[(seed + 2) % CAR_COLORS.length]
                : CAR_COLORS[seed % CAR_COLORS.length];
    cars.push({ x, z, rotY, color, variant, district });
  };

  let idx = 0;
  // Boulevards centraux X=0 & Z=0 (chaussée 20 m) : places de parking en créneau le long des bordures (±8.65 m)
  const blvdParkOff = roadHalfWidth(0) - 1.35;
  for (let i = 0; i < GRID_AXES.length - 1; i++) {
    const mid = (GRID_AXES[i] + GRID_AXES[i + 1]) / 2;
    for (const off of [-26, 26]) {
      addCar(mid + off, blvdParkOff, Math.PI / 2, idx++);
      addCar(mid - off, -blvdParkOff, -Math.PI / 2, idx++);
      addCar(blvdParkOff, mid + off, 0, idx++);
      addCar(-blvdParkOff, mid - off, Math.PI, idx++);
    }
    // Motos garées près des extrémités droites des tronçons centraux (hors carrefour)
    addCar(mid + 12, blvdParkOff + 0.35, Math.PI / 2 + 0.2, idx++, 'motorcycle');
    addCar(-(blvdParkOff + 0.35), mid - 12, Math.PI - 0.2, idx++, 'motorcycle');
  }
  // Avenues et axes tramway : berlines, SUV, utilitaires et motos dans les cases de parking dédiées
  for (const ax of [-360, -240, -120, 120, 240, 360]) {
    const parkOff = roadHalfWidth(ax) - 1.3;
    for (let i = 1; i < GRID_AXES.length - 1; i++) {
      const mid = (GRID_AXES[i] + GRID_AXES[i + 1]) / 2;
      const secVariant: CarVariant = i % 5 === 0 ? 'motorcycle' : i % 4 === 0 ? 'utility' : i % 3 === 0 ? 'van' : i % 2 === 0 ? 'suv' : 'sedan';
      if (i % 2 === 0) {
        addCar(ax + parkOff, mid, 0, idx++, secVariant);
      }
      if (i % 2 === 1) {
        addCar(mid, ax + parkOff, Math.PI / 2, idx++, secVariant);
      }
    }
  }
  return cars;
}

/** Lampadaires implantés strictement sur les bordures extérieures de trottoir des îlots. */
export function buildPrelaidLamps(blocks: readonly CityBlock[]): LampPlacement[] {
  const lamps: LampPlacement[] = [];
  for (const b of blocks) {
    const leftEdge = b.curbLeft + 0.45;
    const rightEdge = b.curbRight - 0.45;
    const topEdge = b.curbTop + 0.45;
    const botEdge = b.curbBottom - 0.45;
    for (const t of [0.28, 0.72]) {
      const lx = Math.round((b.curbLeft + (b.curbRight - b.curbLeft) * t) * 10) / 10;
      const lz = Math.round((b.curbTop + (b.curbBottom - b.curbTop) * t) * 10) / 10;
      if (!isInTramCorridor(lx, topEdge, 0.6) && !isInBusStopZone(lx, topEdge, 0.8) && !isInWarehouseZone(lx, topEdge, 0.8)) lamps.push({ x: lx, z: topEdge, rotY: 0, district: districtAt(lx, topEdge) });
      if (!isInTramCorridor(lx, botEdge, 0.6) && !isInBusStopZone(lx, botEdge, 0.8) && !isInWarehouseZone(lx, botEdge, 0.8)) lamps.push({ x: lx, z: botEdge, rotY: Math.PI, district: districtAt(lx, botEdge) });
      if ((b.ix + b.iz) % 2 === 0) {
        if (!isInTramCorridor(leftEdge, lz, 0.6) && !isInBusStopZone(leftEdge, lz, 0.8) && !isInWarehouseZone(leftEdge, lz, 0.8)) lamps.push({ x: leftEdge, z: lz, rotY: -Math.PI / 2, district: districtAt(leftEdge, lz) });
        if (!isInTramCorridor(rightEdge, lz, 0.6) && !isInBusStopZone(rightEdge, lz, 0.8) && !isInWarehouseZone(rightEdge, lz, 0.8)) lamps.push({ x: rightEdge, z: lz, rotY: Math.PI / 2, district: districtAt(rightEdge, lz) });
      }
    }
  }
  return lamps;
}

/** Feux tricolores positionnés en bordure de chaussée (laisse le centre du trottoir 100 % libre aux PNJ). */
export function buildPrelaidTrafficLights(): TrafficLightPlacement[] {
  const lights: TrafficLightPlacement[] = [];
  const signalAxes = [-360, -240, -120, 0, 120, 240, 360];
  for (const ix of signalAxes) {
    for (const iz of signalAxes) {
      if (isRoundaboutCenter(ix, iz)) continue;
      const ox = roadHalfWidth(ix) + 0.52;
      const oz = roadHalfWidth(iz) + 0.52;
      if (!isInTramCorridor(ix + ox, iz + oz, 0.35)) lights.push({ x: ix + ox, z: iz + oz, rotY: Math.PI });
      if (!isInTramCorridor(ix - ox, iz - oz, 0.35)) lights.push({ x: ix - ox, z: iz - oz, rotY: 0 });
    }
  }
  return lights;
}

/** Arbres feuillus, conifères et buissons alignés dans les cours, parcs et bordures (zéro bitume / bâtiment / stade). */
export function buildPrelaidTrees(
  blocks: readonly CityBlock[],
  buildings: readonly BuildingSpec[],
  recreationZones: readonly RecreationZone[] = []
): TreePlacement[] {
  const trees: TreePlacement[] = [];
  const tooCloseToOccupied = (x: number, z: number): boolean => {
    if (
      x >= PLAYER_HOUSE_LOT.minX - 1.5 &&
      x <= PLAYER_HOUSE_LOT.maxX + 1.5 &&
      z >= PLAYER_HOUSE_LOT.minZ - 1.5 &&
      z <= PLAYER_HOUSE_LOT.maxZ + 1.5
    ) {
      return true;
    }
    if (isInPlayerDriveway(x, z, 2.5)) return true;
    if (isInTramCorridor(x, z, 2.1)) return true;
    if (isInBusStopZone(x, z, 1.5)) return true;
    if (isInWarehouseZone(x, z, 1.5)) return true;
    for (const b of buildings) {
      if (Math.abs(x - b.x) < b.w / 2 + 2.8 && Math.abs(z - b.z) < b.d / 2 + 2.8) return true;
    }
    for (const pl of CITY_PLAZAS) {
      if (Math.abs(x - pl.x) < pl.w / 2 + 1.2 && Math.abs(z - pl.z) < pl.d / 2 + 1.2) return true;
    }
    for (const rz of recreationZones) {
      if (rz.kind === 'courtyard_park') continue;
      if (Math.abs(x - rz.x) < rz.w / 2 + 2.2 && Math.abs(z - rz.z) < rz.d / 2 + 2.2) return true;
    }
    return false;
  };

  let idx = 0;
  for (const b of blocks) {
    // Retrait net (>= 3,4 m) des angles intérieurs afin que les couronnes de sapins et buissons
    // n'empiètent jamais sur le couloir piéton des trottoirs ni sur les virages PNJ.
    const candidates: [number, number, TreeKind?][] = [
      [b.inL + 2.2, b.midZ],
      [b.inR - 2.2, b.midZ],
      [b.midX, b.inT + 2.2],
      [b.midX, b.inB - 2.2],
      [b.inL + 3.6, b.inT + 3.6, 'pine'],
      [b.inR - 3.6, b.inB - 3.6, 'pine'],
      [b.inL + 3.4, b.inB - 3.4, 'bush'],
      [b.inR - 3.4, b.inT + 3.4, 'bush'],
      [b.midX - 9.5, b.midZ - 9.5, 'bush'],
      [b.midX + 9.5, b.midZ + 9.5, 'bush'],
    ];
    if (b.district === 'sylva' || b.district === 'givremur' || RECREATION_BLOCK_KEYS.has(`${b.ix},${b.iz}`)) {
      candidates.push(
        [b.inL + 2.8, b.midZ - 18, 'pine'],
        [b.inR - 2.8, b.midZ + 18, 'pine'],
        [b.midX - 18, b.inT + 2.8, 'bush'],
        [b.midX + 18, b.inB - 2.8, 'bush']
      );
    }
    for (const [tx, tz, forcedKind] of candidates) {
      if (tooCloseToOccupied(tx, tz)) continue;
      if (trees.some((t) => Math.hypot(t.x - tx, t.z - tz) < (forcedKind === 'bush' ? 3.2 : 5.4))) continue;
      const hash = (idx * 2654435761) >>> 0;
      idx++;
      const dist = districtAt(tx, tz);
      const kind: TreeKind =
        forcedKind ??
        (dist === 'givremur'
          ? hash % 3 === 0
            ? 'deciduous'
            : 'pine'
          : hash % 5 === 0
            ? 'pine'
            : hash % 5 === 1
              ? 'bush'
              : 'deciduous');
      trees.push({
        x: Math.round(tx * 10) / 10,
        z: Math.round(tz * 10) / 10,
        scale: kind === 'bush' ? 0.85 + (hash % 35) * 0.01 : 0.88 + (hash % 38) * 0.01,
        rotY: (hash % 628) / 100,
        district: dist,
        kind,
      });
    }
  }
  return trees;
}

/** Mobilier urbain dense : fontaines, bancs, abribus, terrasses, bornes incendie, panneaux, chantiers et couverts réalistes. */
export function buildPrelaidUrbanProps(blocks: readonly CityBlock[], buildings: readonly BuildingSpec[] = []): Prop[] {
  const props: Prop[] = [];

  const isDoorClear = (x: number, z: number, pad = 1.4) => {
    if (isInHarborWater(x, z, pad + 1)) return false;
    if (isInTramCorridor(x, z, pad + 0.5)) return false;
    if (isInBusStopZone(x, z, pad + 0.8)) return false;
    if (isInWarehouseZone(x, z, pad + 0.8)) return false;
    if (isInPlayerDriveway(x, z, pad + 1.0)) return false;
    if (
      x >= PLAYER_HOUSE_LOT.minX - pad &&
      x <= PLAYER_HOUSE_LOT.maxX + pad &&
      z >= PLAYER_HOUSE_LOT.minZ - pad &&
      z <= PLAYER_HOUSE_LOT.maxZ + pad
    ) {
      return false;
    }
    for (const b of buildings) {
      if (Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad) return false;
      if (b.enterable && Math.hypot(x - b.x, z - (b.z + b.d / 2 + 1.4)) < 2.9 + pad * 0.5) return false;
    }
    return true;
  };

  // 1. Fontaines, bancs & poubelles sur les 6 places
  for (const pl of CITY_PLAZAS) {
    if (pl.hasFountain) {
      props.push({
        kind: 'fountain',
        x: pl.x,
        z: pl.z,
        w: 5.4,
        d: 5.4,
        h: 3.1,
        color: 0x8ea3a6,
        collisionOnly: true,
        district: pl.district,
      });
    }
    for (const [bx, bz, rotY] of [
      [pl.x - 10, pl.z - 6, 0],
      [pl.x + 10, pl.z - 6, 0],
      [pl.x - 10, pl.z + 6, Math.PI],
      [pl.x + 10, pl.z + 6, Math.PI],
    ] as const) {
      props.push({
        kind: 'bench',
        x: bx,
        z: bz,
        w: 2.2,
        d: 0.75,
        h: 0.85,
        rotY,
        color: 0x7d5d40,
        district: pl.district,
      });
    }
    props.push({
      kind: 'bin',
      x: pl.x - 12.2,
      z: pl.z - 6,
      w: 0.6,
      d: 0.6,
      h: 0.9,
      district: pl.district,
    });
  }

  // 2. Abribus, bancs de trottoir, jardinières et mobilier ciblé sur chaque îlot
  let propIdx = 0;
  for (const b of blocks) {
    const key = `${b.ix},${b.iz}`;
    const d = b.district;

    // Abribus sur les bordures d'îlots le long des grands boulevards (X=0 ou Z=0)
    if (!PLAZA_BLOCK_KEYS.has(key) && (b.ix === 3 || b.ix === 4 || b.iz === 3 || b.iz === 4) && (b.ix + b.iz) % 2 === 0) {
      props.push({
        kind: 'bus_stop',
        x: Math.round(b.midX * 10) / 10,
        z: Math.round((b.inT + 0.9) * 10) / 10,
        w: 3.6,
        d: 1.4,
        h: 2.6,
        district: d,
      });
    }

    // Banc + poubelle sur bordure intérieure de trottoir (hors places et stades)
    if (!PLAZA_BLOCK_KEYS.has(key)) {
      props.push(
        {
          kind: 'bench',
          x: Math.round((b.midX - 5.5) * 10) / 10,
          z: Math.round((b.inB - 1.1) * 10) / 10,
          w: 2.2,
          d: 0.75,
          h: 0.85,
          rotY: Math.PI,
          color: 0x7d5d40,
          district: d,
        },
        {
          kind: 'bin',
          x: Math.round((b.midX - 3.6) * 10) / 10,
          z: Math.round((b.inB - 1.1) * 10) / 10,
          w: 0.6,
          d: 0.6,
          h: 0.9,
          district: d,
        },
        {
          kind: 'planter',
          x: Math.round((b.midX + 5.5) * 10) / 10,
          z: Math.round((b.inB - 1.1) * 10) / 10,
          w: 2.2,
          d: 1.1,
          h: 0.95,
          district: d,
        }
      );

      // Borne incendie sur bordure de trottoir (loin du couloir piéton central) & panneau routier
      const hx = Math.round((b.curbLeft + 0.45) * 10) / 10;
      const hz = Math.round((b.curbTop + 3.2) * 10) / 10;
      if (isDoorClear(hx, hz, 0.5)) {
        props.push({
          kind: 'hydrant',
          x: hx,
          z: hz,
          w: 0.48,
          d: 0.48,
          h: 0.88,
          color: 0xc9352b,
          district: d,
        });
      }
      if ((b.ix + b.iz) % 2 === 0) {
        const sx = Math.round((b.curbRight - 0.45) * 10) / 10;
        const sz = Math.round((b.curbTop + 3.2) * 10) / 10;
        if (isDoorClear(sx, sz, 0.5)) {
          props.push({
            kind: 'sign',
            x: sx,
            z: sz,
            w: 0.44,
            d: 0.44,
            h: 2.65,
            rotY: Math.PI,
            color: (b.ix + b.iz) % 4 === 0 ? 0xc83a32 : 0x2c6ca8,
            district: d,
          });
        }
      }
      // Équipements urbains & mini-chantiers selon les quartiers
      if (d === 'apex_chantier' || d === 'port_aigue') {
        const cx = Math.round((b.midX - 11.5) * 10) / 10;
        const cz = Math.round((b.inT + 1.4) * 10) / 10;
        if (isDoorClear(cx, cz, 1.2)) {
          props.push({
            kind: 'construction',
            x: cx,
            z: cz,
            w: 2.6,
            d: 1.5,
            h: 1.45,
            color: d === 'apex_chantier' ? 0xd98e29 : 0x3b6578,
            district: d,
          });
        }
      }
    }

    if (PLAZA_BLOCK_KEYS.has(key) || RECREATION_BLOCK_KEYS.has(key)) continue;
    // Mobilier tactique/commercial placé proprement en bordure de jardin d'îlot (pas au milieu d'un vide gris)
    if ((b.ix + b.iz) % 3 !== 0) continue;
    const pool: Prop['kind'][] =
      d === 'port_aigue'
        ? ['container', 'truck', 'crate', 'construction']
        : d === 'apex_chantier' || d === 'braise'
          ? ['container', 'barrier', 'crate', 'construction']
          : ['kiosk', 'planter', 'bench'];
    const kind = pool[propIdx++ % pool.length];
    const w = kind === 'container' ? 7.4 : kind === 'truck' ? 6.8 : kind === 'kiosk' ? 3.2 : kind === 'barrier' ? 3.8 : kind === 'construction' ? 3.2 : 2.1;
    const dp = kind === 'container' ? 2.8 : kind === 'truck' ? 2.6 : kind === 'kiosk' ? 2.4 : kind === 'barrier' ? 1.0 : kind === 'construction' ? 1.8 : 1.5;
    const h = kind === 'container' ? 3.0 : kind === 'truck' ? 3.0 : kind === 'kiosk' ? 2.7 : kind === 'barrier' ? 1.15 : kind === 'construction' ? 1.65 : 1.35;
    const px = Math.round((b.midX + 12.5) * 10) / 10;
    const pz = Math.round(b.midZ * 10) / 10;
    if (isDoorClear(px, pz, Math.max(w, dp) * 0.5)) {
      props.push({
        kind,
        x: px,
        z: pz,
        w,
        d: dp,
        h,
        topWalkable: kind === 'truck' || kind === 'container' || kind === 'crate' || kind === 'barrier' || kind === 'bench',
        color:
          kind === 'kiosk'
            ? 0x3b6e66
            : d === 'port_aigue'
              ? 0x3b6678
              : d === 'braise'
                ? 0x6e4336
                : d === 'givremur'
                  ? 0x8ea9b8
                  : 0x5a645d,
        district: d,
      });
    }
  }

  // 3. Terrasses conviviales de café & restaurant (décalées latéralement pour préserver le couloir d'entrée libre)
  for (const b of buildings) {
    if (!b.enterable || (b.archetype !== 'bakery_cafe' && b.archetype !== 'restaurant')) continue;
    const sideX = b.w >= 12 ? 4.3 : 3.7;
    for (const side of [-1, 1]) {
      const tx = Math.round((b.x + side * sideX) * 10) / 10;
      const tz = Math.round((b.z + b.d / 2 + 1.85) * 10) / 10;
      if (!isDoorClear(tx, tz, 0.9)) continue;
      props.push({
        kind: 'terrace',
        x: tx,
        z: tz,
        w: 1.75,
        d: 1.75,
        h: 2.35,
        color: b.awningColor ?? 0xc45e3e,
        district: b.district,
      });
    }
  }

  // 4. +16 bancs supplémentaires de promenade (abords des 5 ronds-points & grands boulevards) + potelets
  for (const rb of PRELAID_ROUNDABOUTS) {
    const hx = roadHalfWidth(rb.x);
    const hz = roadHalfWidth(rb.z);
    const benchSpots: readonly [number, number, number][] = [
      [rb.x - hx - 1.35, rb.z - hz - 5.2, Math.PI / 2],
      [rb.x + hx + 1.35, rb.z + hz + 5.2, -Math.PI / 2],
      [rb.x - hx - 5.2, rb.z + hz + 1.35, Math.PI],
      [rb.x + hx + 5.2, rb.z - hz - 1.35, 0],
    ];
    for (const [bx, bz, rotY] of benchSpots) {
      if (!isDoorClear(bx, bz, 0.9)) continue;
      // Bancs pivotés à ±90° : on active `obb: true` pour que la boîte physique
      // épouse exactement le banc 3D et empêche tout PNJ de rester bloqué dedans.
      const rotated = Math.abs(Math.sin(rotY)) > 0.5;
      props.push({
        kind: 'bench',
        x: Math.round(bx * 10) / 10,
        z: Math.round(bz * 10) / 10,
        w: 2.2,
        d: 0.75,
        h: 0.85,
        rotY,
        ...(rotated ? { obb: true } : {}),
        color: 0x7d5d40,
        district: rb.district,
      });
    }
    // Potelets de protection aux 4 angles de trottoir des ronds-points
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = Math.round((rb.x + sx * (hx + 0.85)) * 10) / 10;
        const pz = Math.round((rb.z + sz * (hz + 0.85)) * 10) / 10;
        if (!isDoorClear(px, pz, 0.4)) continue;
        props.push({
          kind: 'bollard',
          x: px,
          z: pz,
          w: 0.32,
          d: 0.32,
          h: 0.95,
          district: rb.district,
        });
      }
    }
  }

  // 5. Nouveaux éléments de mobilier urbain le long des trottoirs : colonnes Morris, stations vélos,
  //    bornes électriques, boîtes aux lettres et bancs de promenade supplémentaires
  for (const b of blocks) {
    const key = `${b.ix},${b.iz}`;
    if (PLAZA_BLOCK_KEYS.has(key)) continue;
    const d = b.district;
    const h = (b.ix * 13 + b.iz * 29) >>> 0;

    // Colonne Morris / kiosque d'affichage culturel en retrait intérieur du trottoir (couloir piéton dégagé)
    if (h % 3 === 0) {
      const mx = Math.round((b.inL + 0.75) * 10) / 10;
      const mz = Math.round((b.curbBottom - 4.4) * 10) / 10;
      if (isDoorClear(mx, mz, 0.85)) {
        props.push({
          kind: 'billboard_column',
          x: mx,
          z: mz,
          w: 1.15,
          d: 1.15,
          h: 3.4,
          color: d === 'owl' ? 0x2f4d43 : d === 'braise' ? 0x5c362c : 0x324759,
          district: d,
        });
      }
    }

    // Station de vélos en libre-service
    if (h % 4 === 1) {
      const vx = Math.round((b.midX + 12.2) * 10) / 10;
      const vz = Math.round((b.inT + 1.05) * 10) / 10;
      if (isDoorClear(vx, vz, 1.0)) {
        props.push({
          kind: 'bike_rack',
          x: vx,
          z: vz,
          w: 3.2,
          d: 1.1,
          h: 1.15,
          color: 0x3b8896,
          district: d,
        });
      }
    }

    // Borne de recharge véhicule électrique en bordure de chaussée
    if (h % 4 === 2) {
      const ex = Math.round((b.midX - 13.5) * 10) / 10;
      const ez = Math.round((b.curbTop + 0.42) * 10) / 10;
      if (isDoorClear(ex, ez, 0.6)) {
        props.push({
          kind: 'ev_charger',
          x: ex,
          z: ez,
          w: 0.56,
          d: 0.44,
          h: 1.68,
          color: 0x38d9a9,
          district: d,
        });
      }
    }

    // Boîte aux lettres postale en bordure de trottoir (loin des angles de virage PNJ)
    if (h % 3 === 2) {
      const px = Math.round((b.curbRight - 0.44) * 10) / 10;
      const pz = Math.round((b.curbBottom - 4.2) * 10) / 10;
      if (isDoorClear(px, pz, 0.5)) {
        props.push({
          kind: 'mailbox',
          x: px,
          z: pz,
          w: 0.5,
          d: 0.46,
          h: 1.32,
          color: 0xe6b835,
          district: d,
        });
      }
    }
  }

  return props;
}

/**
 * Colliders physiques exacts des stades, terrains, aires de jeux, skateparks et parcs de fitness.
 * Pur TypeScript sans Three.js pour respecter le découpage du bundle.
 */
export function buildRecreationColliders(zones: readonly RecreationZone[] = []): Prop[] {
  const cols: Prop[] = [];
  if (!zones) return cols;
  for (const z of zones) {
    const push = (
      kind: Prop['kind'],
      x: number,
      zCoord: number,
      w: number,
      d: number,
      h: number,
      y = 0,
      extra?: Partial<Prop>
    ) => {
      cols.push({
        kind,
        x,
        z: zCoord,
        w,
        d,
        h,
        ...(y > 0 ? { y } : {}),
        collisionOnly: true,
        district: z.district,
        ...extra,
      });
    };

    switch (z.kind) {
      case 'football_stadium': {
        const pitchW = z.w - 14;
        const pitchD = z.d - 16;
        for (const side of [-1, 1]) {
          const endX = z.x + side * (pitchW / 2 - 0.6);
          const goalW = 7.3;
          push('sports_prop', endX, z.z - goalW / 2, 0.35, 0.35, 2.5);
          push('sports_prop', endX, z.z + goalW / 2, 0.35, 0.35, 2.5);
          push('sports_prop', endX + side * 2.1, z.z, 0.35, goalW, 2.45, 0, { passBullets: true });

          const standZ = z.z + side * (pitchD / 2 + 4.4);
          const standW = pitchW * 0.72;
          push('wall', z.x, standZ, standW, 4.8, 3.2, 0, { topWalkable: true });
        }
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            push('lamp', z.x + sx * (pitchW / 2 + 2.8), z.z + sz * (pitchD / 2 + 2.5), 0.6, 0.6, 13.5);
          }
        }
        break;
      }

      case 'basketball_court': {
        for (const side of [-1, 1]) {
          const endX = z.x + side * (z.w / 2 - 1.5);
          push('sports_prop', endX + side * 0.65, z.z, 0.55, 0.55, 3.6);
        }
        push('bench', z.x - 4, z.z + z.d / 2 + 1.1, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        push('bench', z.x + 4, z.z + z.d / 2 + 1.1, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        break;
      }

      case 'handball_court': {
        for (const side of [-1, 1]) {
          const endX = z.x + side * (z.w / 2 - 1.3);
          push('sports_prop', endX, z.z - 1.6, 0.3, 0.3, 2.1);
          push('sports_prop', endX, z.z + 1.6, 0.3, 0.3, 2.1);
          push('sports_prop', endX + side * 0.58, z.z, 1.1, 3.2, 2.05, 0, { passBullets: true });
        }
        push('sign', z.x, z.z - z.d / 2 - 0.9, 2.4, 0.45, 3.5);
        push('bench', z.x - 4.2, z.z + z.d / 2 + 1.0, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        push('bench', z.x + 4.2, z.z + z.d / 2 + 1.0, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        break;
      }

      case 'tennis_court': {
        const cd = z.d - 3.2;
        push('sports_prop', z.x, z.z, 0.25, cd + 1.1, 1.05, 0, { passBullets: true });
        push('sports_prop', z.x, z.z - cd / 2 - 1.35, 0.85, 0.85, 1.9);
        break;
      }

      case 'volleyball_court': {
        const cd = z.d - 3.2;
        push('sports_prop', z.x, z.z - cd / 2 - 0.35, 0.28, 0.28, 2.5);
        push('sports_prop', z.x, z.z + cd / 2 + 0.35, 0.28, 0.28, 2.5);
        push('sports_prop', z.x, z.z, 0.22, cd + 0.6, 2.35, 0, { passBullets: true });
        push('bench', z.x - 3.4, z.z + z.d / 2 + 0.9, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        push('bench', z.x + 3.4, z.z + z.d / 2 + 0.9, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        break;
      }

      case 'multisport_court': {
        for (const side of [-1, 1]) {
          const endX = z.x + side * (z.w / 2 - 1.1);
          push('sports_prop', endX, z.z - 1.45, 0.3, 0.3, 3.1);
          push('sports_prop', endX, z.z + 1.45, 0.3, 0.3, 3.1);
          push('sports_prop', endX + side * 0.45, z.z, 0.9, 2.9, 2.1, 0, { passBullets: true });
        }
        push('bench', z.x - 3.6, z.z + z.d / 2 + 0.9, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        push('bench', z.x + 3.6, z.z + z.d / 2 + 0.9, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        break;
      }

      case 'playground': {
        const swX = z.x - z.w * 0.26;
        const swZ = z.z - z.d * 0.12;
        push('playground', swX - 1.9, swZ, 0.45, 1.3, 2.8);
        push('playground', swX + 1.9, swZ, 0.45, 1.3, 2.8);
        const slX = z.x + z.w * 0.22;
        const slZ = z.z - z.d * 0.1;
        push('playground', slX, slZ, 1.65, 1.65, 3.1, 0, { topWalkable: true });
        push('playground', slX, slZ + 1.8, 0.85, 2.4, 1.25);
        push('playground', z.x, z.z + z.d * 0.22, 2.5, 2.5, 1.15);
        push('playground', z.x - z.w * 0.26, z.z + z.d * 0.24, 3.4, 2.8, 0.34, 0, { topWalkable: true });
        push('bench', z.x - 2.6, z.z + z.d / 2 - 0.7, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        push('bench', z.x + 2.6, z.z + z.d / 2 - 0.7, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        break;
      }

      case 'skatepark': {
        for (const side of [-1, 1]) {
          const rx = z.x + side * (z.w * 0.34);
          push('sports_prop', rx + side * 0.9, z.z, 2.4, z.d * 0.65, 1.55, 0, { topWalkable: true });
        }
        push('sports_prop', z.x, z.z, 4.2, 3.6, 0.72, 0, { topWalkable: true });
        push('sports_prop', z.x, z.z + 2.6, 4.8, 0.26, 0.95);
        push('bench', z.x, z.z + z.d / 2 - 0.8, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        break;
      }

      case 'fitness_park': {
        for (const ox of [-3.4, 3.4]) {
          push('sports_prop', z.x + ox, z.z - 2.0, 2.74, 1.52, 0.86, 0, { topWalkable: true });
        }
        for (const px of [-2.4, 0, 2.4]) {
          push('sports_prop', z.x + px, z.z + 2.4, 0.35, 0.35, 2.4);
        }
        push('sports_prop', z.x + 4.4, z.z + 2.4, 2.8, 0.9, 1.25);
        push('bench', z.x - 4.8, z.z + 2.5, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        break;
      }

      case 'courtyard_park': {
        for (const [fx, fz] of [
          [z.x - z.w * 0.28, z.z - z.d * 0.28],
          [z.x + z.w * 0.28, z.z + z.d * 0.28],
        ] as const) {
          push('planter', fx, fz, 2.4, 2.4, 0.95, 0, { topWalkable: true });
        }
        push('bench', z.x - z.w * 0.25, z.z + z.d * 0.24, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        push('bench', z.x + z.w * 0.25, z.z - z.d * 0.24, 2.1, 0.75, 0.85, 0, { rotY: Math.PI, topWalkable: true });
        break;
      }
    }
  }
  return cols;
}
