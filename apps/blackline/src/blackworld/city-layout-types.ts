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
import type { BuildingSpec, BuildingShape, FacadeStyle } from './buildings-data.ts';
import { vehicleFootprint, type CarVariant } from './vehicle-footprint.ts';
export { vehicleFootprint, type CarVariant } from './vehicle-footprint.ts';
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

export interface CarPlacement {
  x: number;
  z: number;
  rotY: number;
  color: number;
  variant: CarVariant;
  district: DistrictId;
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

export function lotBounds(block: CityBlock, slot: LotSlot): { x: number; z: number; maxW: number; maxD: number } {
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
export const PLAZA_BLOCK_KEYS = new Set(['3,4', '1,1', '5,1', '6,4', '5,6', '1,5']);

/** Clés `ix,iz` des 5 îlots dédiés aux stades, terrains de sport, skatepark et grands parcs de jeux. */
export const RECREATION_BLOCK_KEYS = new Set(['3,1', '4,2', '3,5', '2,6', '7,2']);

export interface LandmarkSlotSpec {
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
export const PLAZA_ADJACENT_LANDMARKS: BuildingSpec[] = [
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
export const SLOT_LANDMARKS: LandmarkSlotSpec[] = [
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

export const INFILL_ARCHETYPES: Record<DistrictId, BuildingArchetype[]> = {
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

export const CAR_COLORS = [
  0xc93b32, 0x2b5c8a, 0xd9e0e3, 0x2c3438, 0x3c7358,
  0xd9a63b, 0x7c8c96, 0x8a4832, 0x4b426b, 0x3a7a85,
];

