/**
 * ============================================================================
 * PLAN DIRECTEUR & GÉOMÉTRIE EXACTE DU TRAMWAY LIGNE T1 (PUR TS · ZÉRO THREE)
 * ============================================================================
 *
 * Définit de façon 100 % déterministe tout le réseau de tramway de Blackowl :
 *  - Double voie (sens Aller Nord-Ouest → Sud-Est & sens Retour Sud-Est → Nord-Ouest)
 *    suivant le tracé en S (2 760 m) :
 *      1. Axe Nord   z = -360 (x : -360 → +360)  [Sylva · Stade · Givremur]
 *      2. Axe Est    x = +360 (z : -360 → 0)     [Givremur · Apex]
 *      3. Centre     z = 0    (x : +360 → -360)  [Apex · Owl · 3 ronds-points contournés]
 *      4. Axe Ouest  x = -360 (z : 0    → +240)  [Braise]
 *      5. Axe Sud    z = +240 (x : -360 → +360)  [Braise · Port-Aigue · Secteur Sud-Est]
 *  - Écartement ferroviaire standard UIC 1,435 m, entraxe 3,0 m, sommet du rail 0,045 m ;
 *  - 2 Gares Terminus (Sylva-Nord & Port-Aigue Sud) avec halles + 2 voies de dépôt chacune ;
 *  - 10 stations intermédiaires (12 arrêts au total) à quais de 24,0 m (= longueur d'une rame) ;
 *  - 16 croisements routiers équipés de feux clignotants R24 et signaux tramway R17 ;
 *  - Limitations de vitesse ferroviaires (50 / 30 / 25 / 20 / 15 km/h) + panneaux TIV.
 */

import type { DistrictId, Vec2 } from '../types.ts';
import { districtAt } from './districts.ts';
import { tunnelPortalCutout } from './portal-cutout.ts';
import {
  classifyGradeSegment,
  FOREST_STREAM_WATER_Y,
  forestStreamCenterX,
  registerGroundCutout,
  sampleSledTrackField,
  SLED_TRACKS,
  smoothElevationProfile,
  terrainHeightAt,
  waterLevelAt,
  type GradeKind,
} from './terrain.ts';

/** Écartement ferroviaire réel (UIC standard, mètres). */
export const TRACK_GAUGE = 1.435;
/** Entraxe entre la voie Aller et la voie Retour (m). */
export const TRACK_SPACING = 3.0;
/** Demi-entraxe d'une voie par rapport à l'axe de la chaussée (m). */
export const TRACK_HALF_OFFSET = TRACK_SPACING / 2;
/** Hauteur exacte du sommet du champignon de rail (contact roue-rail garanti). */
export const RAIL_TOP_Y = 0.045;
/** Rayon de la bande de roulement des roues de bogie (centre de roue = RAIL_TOP_Y + WHEEL_RADIUS). */
export const TRAM_WHEEL_RADIUS = 0.30;
/** Hauteur du fil de contact caténaire (m). */
export const CATENARY_Y = 5.15;

/** Gabarit exact d'une rame articulée de 3 caisses (aligné sur les quais de 24 m). */
export const TRAM_LENGTH = 23.6;
export const TRAM_WIDTH = 2.38;
export const TRAM_FLOOR_Y = 0.36;
export const TRAM_ROOF_Y = 3.26;
export const PLATFORM_LENGTH = 24.0;
export const PLATFORM_HEIGHT = 0.34;

export type TramLineId = 'T1' | 'T2' | 'T3';
export type TramDirection = 'outbound' | 'inbound';

export interface TramLineMeta {
  id: TramLineId;
  name: string;
  colorHex: string;
  colorNum: number;
  outboundLabel: string;
  inboundLabel: string;
}

export const TRAM_LINES: Readonly<Record<TramLineId, TramLineMeta>> = {
  T1: {
    id: 'T1',
    name: 'LIGNE T1 · SYLVA — PORT-AIGUE',
    colorHex: '#e63946',
    colorNum: 0xe03a3e,
    outboundLabel: 'PORT-AIGUE',
    inboundLabel: 'SYLVA-NORD',
  },
  T2: {
    id: 'T2',
    name: 'LIGNE T2 EXPRESS · GIVREMUR — RIVIERA',
    colorHex: '#f59e0b',
    colorNum: 0xf59e0b,
    outboundLabel: 'PORT-RIVIERA',
    inboundLabel: 'GIVREMUR-EST',
  },
  T3: {
    id: 'T3',
    name: 'LIGNE T3 · ROCADE DES 4 BIOMES',
    colorHex: '#06b6d4',
    colorNum: 0x06b6d4,
    outboundLabel: 'LAC · FORÊT · ZOO · CIMES',
    inboundLabel: 'CIMES · ZOO · FORÊT · LAC',
  },
};

export interface TrackPoint {
  /** Abscisse curviligne depuis l'origine de la voie (m). */
  s: number;
  x: number;
  /** Altitude du plan de roulement (m, 0 en ville, continu sur viaducs/pentes/tunnels T3 & métro). */
  y: number;
  z: number;
  /** Orientation tangentielle Three.js (`sin yaw = dx, cos yaw = dz`). */
  yaw: number;
  /** Inclinaison longitudinale (rad, positif en montée). */
  pitch: number;
  /** Courbure signée (1/m), utilisée pour le crissement de boudin et la vitesse. */
  curvature: number;
  /** Limite de vitesse réglementaire à cet endroit (km/h). */
  speedLimitKmh: number;
  /** Type d'ouvrage d'art sur ce point (surface, viaduc, pont, tunnel, souterrain). */
  gradeKind: GradeKind;
}

export interface TrackSample extends TrackPoint {
  /** Libellé lisible de la zone (ligne droite, virage, rond-point, carrefour, station). */
  zoneLabel: string;
}

export interface TramTrack {
  id: string;
  lineId: TramLineId;
  direction: TramDirection;
  length: number;
  points: TrackPoint[];
  /** Si voie de dépôt, abscisse de raccordement sur la voie principale cible. */
  mergeInto?: { lineId: TramLineId; direction: TramDirection; mainS: number };
}

export interface TramStopSpec {
  id: string;
  lineId: TramLineId;
  name: string;
  shortName: string;
  district: DistrictId;
  isTerminus: boolean;
  /** Centre géométrique entre les deux voies. */
  x: number;
  y?: number;
  z: number;
  /** Axe de la station : 'x' (horizontale) ou 'z' (verticale). */
  axis: 'x' | 'z';
  /** Largeur de chaque quai latéral (m). */
  platformWidth: number;
  /** Abscisse exacte d'arrêt (centre de rame) sur la voie Aller. */
  outboundS: number;
  /** Abscisse exacte d'arrêt (centre de rame) sur la voie Retour. */
  inboundS: number;
  /** Coordonnées des 2 quais latéraux (un par sens). */
  platforms: {
    direction: TramDirection;
    x: number;
    y: number;
    z: number;
    w: number;
    d: number;
    /** Rotation horizontale (rad) lorsque le quai suit un tronçon oblique. */
    rotY?: number;
    /** Vecteur tangent unitaire le long du rail (`sin yaw`, `cos yaw`). */
    tangentX?: number;
    tangentZ?: number;
    /** Position piétonne d'attente sûre sur le quai. */
    waitPoint: Vec2;
    /** Vecteur unitaire pointant du quai vers le rail (pour orienter bancs/abris/passagers). */
    faceX: number;
    faceZ: number;
  }[];
  /** Nombre d'ennemis de faction patrouillant aux abords extérieurs de l'arrêt. */
  enemyCount: number;
}

export interface TramDepotSpec {
  id: string;
  lineId: TramLineId;
  stopId: string;
  name: string;
  district: DistrictId;
  /** Centre de la halle de gare. */
  x: number;
  y?: number;
  z: number;
  w: number;
  d: number;
  /** Rotation Y optionnelle pour une gare orientée Nord-Sud (ex. Val des Cimes T3). */
  rotY?: number;
  /** Direction dans laquelle sortent les rames garées vers la ligne principale. */
  exitDirection: TramDirection;
  /** 2 voies de remisage avec rames prêtes pour le joueur. */
  sidings: {
    id: string;
    label: string;
    track: TramTrack;
    /** Abscisse de stationnement initial de la rame joueur sur la voie de dépôt. */
    parkS: number;
    /** Position du butoir ferroviaire en fond de voie. */
    bufferX: number;
    bufferY?: number;
    bufferZ: number;
    bufferYaw: number;
  }[];
}

export interface TramCrossingSpec {
  id: string;
  lineId: TramLineId;
  x: number;
  z: number;
  /** Axe suivi par le tramway ('x' ou 'z'). La route coupée est perpendiculaire. */
  tramAxis: 'x' | 'z';
  outboundS: number;
  inboundS: number;
  /** Demi-largeur de la route croisée (m). */
  crossRoadHalfW: number;
  /** Demi-largeur de la route tramway (m). */
  tramRoadHalfW: number;
  district: DistrictId;
}

export interface TramSpeedSignSpec {
  id: string;
  lineId: TramLineId;
  direction: TramDirection;
  s: number;
  x: number;
  y?: number;
  z: number;
  yaw: number;
  limitKmh: number;
}

/** Appareil de voie (aiguillage) reliant les troncs communs & bifurcations T1/T2/T3. */
export interface TramSwitchSpec {
  id: string;
  label: string;
  /** Position monde de la pointe d'aiguille. */
  x: number;
  y?: number;
  z: number;
  /** Orientation tangentielle de la voie principale. */
  yaw: number;
  /** 'converging' = fusion vers le tronc commun ; 'diverging' = bifurcation hors du tronc commun. */
  kind: 'converging' | 'diverging';
  /** Ligne prioritaire par défaut (par défaut 'T1'). */
  primaryLineId?: TramLineId;
  /** Ligne secondaire cédant le passage (par défaut 'T2'). */
  secondaryLineId?: TramLineId;
  /** Branche principale : sens & abscisse exacte. */
  t1Direction: TramDirection;
  t1S: number;
  /** Branche secondaire : sens & abscisse exacte. */
  t2Direction: TramDirection;
  t2S: number;
  /** Côté de déviation de la lame mobile (+1 = droite, -1 = gauche en repère local). */
  divergeSign: 1 | -1;
  /** Section partagée à occupation exclusive (ex. viaduc alpin étroit). */
  sharedSectionId?: string;
  /** Groupe d'exclusion mutuelle anti-conflit. */
  conflictGroup?: string;
}

export interface TramLineData {
  id: TramLineId;
  meta: TramLineMeta;
  outbound: TramTrack;
  inbound: TramTrack;
  stops: TramStopSpec[];
  depots: TramDepotSpec[];
  crossings: TramCrossingSpec[];
  speedSigns: TramSpeedSignSpec[];
  mapPolyline: Vec2[];
}

export interface TramNetworkData {
  /** Rétrocompatibilité Ligne T1. */
  outbound: TramTrack;
  inbound: TramTrack;
  stops: TramStopSpec[];
  depots: TramDepotSpec[];
  crossings: TramCrossingSpec[];
  speedSigns: TramSpeedSignSpec[];
  /** Polyligne simplifiée de l'axe central T1 pour les cartes 2D. */
  mapPolyline: Vec2[];
  /** Réseau complet multi-lignes (Ligne T1 Rouge + Ligne T2 Express Ambre). */
  lines: Record<TramLineId, TramLineData>;
  allStops: TramStopSpec[];
  allDepots: TramDepotSpec[];
  allCrossings: TramCrossingSpec[];
  allSpeedSigns: TramSpeedSignSpec[];
  /** 4 appareils de voie intelligents (2 à l'Ouest x=-240, 2 à l'Est x=+240) autour du tronc commun z=0. */
  switches: TramSwitchSpec[];
}

/**
 * Tous les 5 ronds-points majeurs de Blackowl (pour le contournement C1/C2 des voies T1 & T2).
 * Valeurs recopiées de `PRELAID_ROUNDABOUTS` (city-layout.ts), qu'on ne peut pas importer ici sans
 * cycle (city-layout importe tram-layout) : toute modification doit être répercutée dans les deux.
 */
export const ALL_ROUNDABOUTS = [
  { x: -120, z: 0, outerRadius: 10.4, islandRadius: 3.5 },
  { x: 0, z: 0, outerRadius: 11.8, islandRadius: 4.2 },
  { x: 120, z: 0, outerRadius: 10.4, islandRadius: 3.5 },
  { x: 0, z: -120, outerRadius: 10.4, islandRadius: 3.5 },
  { x: 0, z: 120, outerRadius: 10.4, islandRadius: 3.5 },
] as const;

/** Ronds-points présents sur le Grand Boulevard Z = 0 (alignés avec city-layout.ts). */
export const Z0_ROUNDABOUTS = [
  { x: -120, z: 0, outerRadius: 10.4, islandRadius: 3.5 },
  { x: 0, z: 0, outerRadius: 11.8, islandRadius: 4.2 },
  { x: 120, z: 0, outerRadius: 10.4, islandRadius: 3.5 },
] as const;

/** Sommets de l'axe central du circuit rouge en S (de Gare Sylva-Nord à Gare Port-Aigue Sud). */
export const CENTERLINE_VERTICES: readonly Vec2[] = [
  { x: -416, z: -360 }, // Gare Terminus Sylva-Nord (NO)
  { x: 360, z: -360 },  // Virage 1 : Nord-Est (Givremur)
  { x: 360, z: 0 },     // Virage 2 : Est-Centre (Apex)
  { x: -360, z: 0 },    // Virage 3 : Ouest-Centre (Braise Nord)
  { x: -360, z: 240 },  // Virage 4 : Sud-Ouest (Braise Sud)
  { x: 416, z: 240 },   // Gare Terminus Port-Aigue Sud (SE)
];

/** Définition des 12 arrêts réguliers (2 gares terminus + 10 stations intermédiaires). */
export const RAW_STOPS: readonly {
  id: string;
  name: string;
  shortName: string;
  x: number;
  z: number;
  axis: 'x' | 'z';
  isTerminus: boolean;
  enemyCount: number;
}[] = [
  { id: 'tram-gare-sylva', name: 'GARE SYLVA-NORD', shortName: 'SYLVA-NORD', x: -396, z: -360, axis: 'x', isTerminus: true, enemyCount: 1 },
  { id: 'tram-sylva-serre', name: 'SYLVA · GRANDE SERRE', shortName: 'GRANDE SERRE', x: -298, z: -360, axis: 'x', isTerminus: false, enemyCount: 1 },
  { id: 'tram-stade', name: 'STADE BLACKOWL', shortName: 'STADE', x: -60, z: -360, axis: 'x', isTerminus: false, enemyCount: 0 },
  { id: 'tram-givremur', name: 'GIVREMUR · ESPLANADE', shortName: 'GIVREMUR', x: 180, z: -360, axis: 'x', isTerminus: false, enemyCount: 2 },
  { id: 'tram-givremur-est', name: 'GIVREMUR-EST · REFUGE', shortName: 'REFUGE EST', x: 360, z: -180, axis: 'z', isTerminus: false, enemyCount: 2 },
  { id: 'tram-apex', name: 'APEX-CHANTIER · PARVIS', shortName: 'APEX PARVIS', x: 300, z: 0, axis: 'x', isTerminus: false, enemyCount: 2 },
  { id: 'tram-owl-centre', name: 'OWL CENTRE · PLACE', shortName: 'OWL CENTRE', x: -60, z: 0, axis: 'x', isTerminus: false, enemyCount: 0 },
  { id: 'tram-owl-ouest', name: 'OWL-OUEST · ARCADES', shortName: 'ARCADES', x: -300, z: 0, axis: 'x', isTerminus: false, enemyCount: 1 },
  { id: 'tram-braise', name: 'BRAISE · FORGE VULCAIN', shortName: 'BRAISE FORGE', x: -360, z: 120, axis: 'z', isTerminus: false, enemyCount: 2 },
  { id: 'tram-braise-sud', name: 'BRAISE-SUD · SKATEPARK', shortName: 'SKATEPARK', x: -180, z: 240, axis: 'x', isTerminus: false, enemyCount: 2 },
  { id: 'tram-port-phare', name: 'PORT-AIGUE · PHARE', shortName: 'PORT PHARE', x: 180, z: 240, axis: 'x', isTerminus: false, enemyCount: 1 },
  { id: 'tram-gare-port', name: 'GARE PORT-AIGUE SUD', shortName: 'PORT-AIGUE', x: 396, z: 240, axis: 'x', isTerminus: true, enemyCount: 1 },
];

/**
 * Sommets de l'axe central de la Ligne T2 Express (~3 115 m, plus longue que T1) :
 * partage un tronc commun central de 480 m avec la Ligne T1 sur le Grand Boulevard (z = 0, x = -240..+240)
 * avec 4 aiguillages ferroviaires intelligents aux jonctions (-240, 0) et (+240, 0).
 */
export const T2_CENTERLINE_VERTICES: readonly Vec2[] = [
  { x: 416, z: -240 },  // Gare Terminus T2 Givremur-Est (NE)
  { x: -480, z: -240 }, // Grand axe Nord-Centre (900 m)
  { x: -480, z: 360 },  // Corniche Ouest complète (600 m)
  { x: -240, z: 360 },  // Braise Sud (240 m)
  { x: -240, z: 0 },    // Remontée vers l'aiguillage intelligent Ouest (-240, 0)
  { x: 240, z: 0 },     // TRONC COMMUN 480 m avec T1 (Owl Centre · 3 ronds-points alignés sur les mêmes rails !)
  { x: 240, z: 360 },   // Divergence à l'aiguillage intelligent Est (+240, 0) vers Port-Aigue
  { x: 416, z: 360 },   // Gare Terminus T2 Port-Riviera (SE)
];

/** 8 arrêts express sur la Ligne T2 (2 Gares Terminus + 6 stations dont correspondance Owl Centre). */
export const T2_RAW_STOPS: readonly {
  id: string;
  name: string;
  shortName: string;
  x: number;
  z: number;
  axis: 'x' | 'z';
  isTerminus: boolean;
  enemyCount: number;
}[] = [
  { id: 'tram-t2-gare-nord', name: 'GARE T2 · GIVREMUR-EST', shortName: 'T2 GIVREMUR', x: 396, z: -240, axis: 'x', isTerminus: true, enemyCount: 1 },
  { id: 'tram-t2-sylva-nord', name: 'T2 · SYLVA BELVÉDÈRE', shortName: 'SYLVA BELV.', x: -180, z: -240, axis: 'x', isTerminus: false, enemyCount: 1 },
  { id: 'tram-t2-corniche-ouest', name: 'T2 · CORNICHE OUEST', shortName: 'CORNICHE O.', x: -480, z: 60, axis: 'z', isTerminus: false, enemyCount: 2 },
  { id: 'tram-t2-braise-sud', name: 'T2 · BRAISE-SUD EXPRESS', shortName: 'BRAISE EXP.', x: -300, z: 360, axis: 'x', isTerminus: false, enemyCount: 2 },
  { id: 'tram-t2-braise-est', name: 'T2 · BRAISE NORD-EST', shortName: 'BRAISE N-E', x: -240, z: 180, axis: 'z', isTerminus: false, enemyCount: 1 },
  { id: 'tram-t2-owl-corresp', name: 'OWL CENTRE · CORRESP. T1/T2', shortName: 'OWL T1/T2', x: 60, z: 0, axis: 'x', isTerminus: false, enemyCount: 0 },
  { id: 'tram-t2-port-est', name: 'T2 · PORT-AIGUE DOCKS', shortName: 'PORT DOCKS', x: 240, z: 180, axis: 'z', isTerminus: false, enemyCount: 1 },
  { id: 'tram-t2-gare-sud', name: 'GARE T2 · PORT-RIVIERA', shortName: 'T2 RIVIERA', x: 396, z: 360, axis: 'x', isTerminus: true, enemyCount: 1 },
];

