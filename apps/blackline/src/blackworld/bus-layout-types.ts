/**
 * ============================================================================
 * PLAN DIRECTEUR & GÉOMÉTRIE DU RÉSEAU DE BUS URBAINS B1 & B2 (PUR TS · ZÉRO THREE)
 * ============================================================================
 *
 * Définit de façon 100 % déterministe les deux lignes de bus urbains de Blackowl
 * couvrant l'intégralité des secteurs non desservis par le Tramway Ligne T1 :
 *  - Ligne B1 (Bleu #1d7afc) : Grand Boulevard Nord-Sud (x = 0) + frange Nord
 *    (z = -480) + frange Sud-Est (z = +480) + Front de Mer Est (x = +480) ;
 *  - Ligne B2 (Vert #1db978) : Ceinture intermédiaire Ouest (x = -240) +
 *    Transversale Sud-Centre & Villa du Joueur (z = +120) + Avenue Est (x = +240) ;
 *  - 2 Gares Routières complètes (Nord & Sud-Est) situées hors emprise bâtiments,
 *    chacune dotée de 2 baies de départ (4 bus garés prêts à être pilotés) ;
 *  - 16 stations intermédiaires (32 avancées de trottoir / bus bulbs sur la chaussée
 *    décalées par sens pour ne jamais étrangler la circulation, avec panneau/totem
 *    et abribus vitré).
 */

import type { DistrictId, Vec2 } from '../types.ts';
import { districtAt } from './districts.ts';
import { tunnelPortalCutout } from './portal-cutout.ts';
import {
  classifyGradeSegment,
  FOREST_STREAM_WATER_Y,
  forestStreamCenterX,
  registerGroundCutout,
  registerTransitRoadDeck,
  sampleSledTrackField,
  SLED_TRACKS,
  smoothElevationProfile,
  terrainHeightAt,
  waterLevelAt,
  type GradeKind,
} from './terrain.ts';

export type BusLineId = 'B1' | 'B2' | 'B3';
export type BusDirection = 'outbound' | 'inbound';

/** Gabarit réaliste d'un bus urbain européen Standard 12 m plancher bas. */
export const BUS_LENGTH = 11.8;
export const BUS_WIDTH = 2.52;
export const BUS_HEIGHT = 3.12;
export const BUS_WHEELBASE = 5.95;
export const BUS_WHEEL_RADIUS = 0.48;
export const BUS_FLOOR_Y = 0.34;
export const BUS_KNEEL_DROP = 0.08;

/** Géométrie des avancées de trottoir (bus bulbs) empiétant légèrement sur la chaussée. */
export const BUS_BULB_LENGTH = 14.5;
export const BUS_BULB_HEIGHT = 0.22;
export const BUS_BULB_PROTRUSION_AVE = 1.25;
export const BUS_BULB_PROTRUSION_BLVD = 1.65;

export interface BusLineMeta {
  id: BusLineId;
  name: string;
  colorHex: string;
  colorNum: number;
  outboundLabel: string;
  inboundLabel: string;
}

export const BUS_LINES: Readonly<Record<BusLineId, BusLineMeta>> = {
  B1: {
    id: 'B1',
    name: 'LIGNE B1 · AXE NORD-SUD & CORNICHE',
    colorHex: '#1d7afc',
    colorNum: 0x1d7afc,
    outboundLabel: 'GARE SUD-EST / CORNICHE',
    inboundLabel: 'GARE ROUTIÈRE NORD',
  },
  B2: {
    id: 'B2',
    name: 'LIGNE B2 · CEINTURE & LA VILLA',
    colorHex: '#1db978',
    colorNum: 0x1db978,
    outboundLabel: 'GARE SUD-EST VIA VILLA',
    inboundLabel: 'GARE NORD VIA SYLVA',
  },
  B3: {
    id: 'B3',
    name: 'LIGNE B3 · GRAND TOUR DES 4 BIOMES',
    colorHex: '#9333ea',
    colorNum: 0x9333ea,
    outboundLabel: 'MONTAGNES · ZOO · FORÊT · LAC',
    inboundLabel: 'LAC · FORÊT · ZOO · MONTAGNES',
  },
};

export interface BusRoutePoint {
  s: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  yaw: number;
  pitch: number;
  curvature: number;
  speedLimitKmh: number;
  gradeKind: GradeKind;
}

export interface BusRoute {
  id: string;
  lineId: BusLineId;
  direction: BusDirection;
  points: BusRoutePoint[];
  length: number;
}

export interface BusStopBulbSpec {
  direction: BusDirection;
  /** Centre géométrique de l'avancée sur la chaussée. */
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  /** Position d'attente piétonne dégagée sur l'avancée (au niveau y + BUS_BULB_HEIGHT). */
  waitPoint: Vec2;
  /** Position exacte d'arrêt du centre du bus le long de l'avancée. */
  stopPoint: Vec2;
  /** Orientation (yaw Three.js) d'un bus arrêté proprement le long de l'avancée. */
  stopYaw: number;
  /** Abscisse curviligne sur la route correspondante. */
  routeS: number;
  /** Normale unitaire pointant de l'avancée vers la chaussée (orientation abribus/totem). */
  faceX: number;
  faceZ: number;
}

export interface BusStopSpec {
  id: string;
  lineId: BusLineId;
  name: string;
  shortName: string;
  district: DistrictId;
  isStation: boolean;
  /** Position centrale de référence (pour la carte). */
  x: number;
  y: number;
  z: number;
  axis: 'x' | 'z';
  bulbs: BusStopBulbSpec[];
  enemyCount: number;
}

export interface BusStationBaySpec {
  id: string;
  lineId: BusLineId;
  label: string;
  /** Emplacement de stationnement initial du bus prêt à être conduit par le joueur. */
  x: number;
  y: number;
  z: number;
  yaw: number;
  exitDirection: BusDirection;
}

export interface BusStationSpec {
  id: string;
  stopId: string;
  name: string;
  shortName: string;
  district: DistrictId;
  /** Centre de la gare routière (hors chaussée). */
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  /** Direction vers la chaussée (+1 = chaussée au Sud, -1 = chaussée au Nord). */
  roadDirZ: 1 | -1;
  /** Rotation Y optionnelle pour une gare orientée Nord-Sud (ex. Porte des Cimes). */
  rotY?: number;
  bays: BusStationBaySpec[];
}

export interface BusRoadSegment3D {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  mx: number;
  my: number;
  mz: number;
  len: number;
  yaw: number;
  pitch: number;
  width: number;
  gradeKind: GradeKind;
}

export interface BusNetworkData {
  routes: Record<`${BusLineId}_${BusDirection}`, BusRoute>;
  stops: BusStopSpec[];
  stations: BusStationSpec[];
  /** Segments routiers 3D aménagés (chaussée, viaducs, ponts, tunnels) de la Ligne B3 hors ville. */
  roadSegments3D: BusRoadSegment3D[];
  /** Polylignes simplifiées de chaque ligne pour la mini-carte et la grande carte [M]. */
  mapPolylines: Record<BusLineId, Vec2[]>;
}

/** Ronds-points sur l'axe x = 0 et z = +120 (alignés avec city-layout.ts). */
