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
const ALL_ROUNDABOUTS = [
  { x: -120, z: 0, outerRadius: 10.4, islandRadius: 3.5 },
  { x: 0, z: 0, outerRadius: 11.8, islandRadius: 4.2 },
  { x: 120, z: 0, outerRadius: 10.4, islandRadius: 3.5 },
  { x: 0, z: -120, outerRadius: 10.4, islandRadius: 3.5 },
  { x: 0, z: 120, outerRadius: 10.4, islandRadius: 3.5 },
] as const;

/** Ronds-points présents sur le Grand Boulevard Z = 0 (alignés avec city-layout.ts). */
const Z0_ROUNDABOUTS = [
  { x: -120, z: 0, outerRadius: 10.4, islandRadius: 3.5 },
  { x: 0, z: 0, outerRadius: 11.8, islandRadius: 4.2 },
  { x: 120, z: 0, outerRadius: 10.4, islandRadius: 3.5 },
] as const;

/** Sommets de l'axe central du circuit rouge en S (de Gare Sylva-Nord à Gare Port-Aigue Sud). */
const CENTERLINE_VERTICES: readonly Vec2[] = [
  { x: -416, z: -360 }, // Gare Terminus Sylva-Nord (NO)
  { x: 360, z: -360 },  // Virage 1 : Nord-Est (Givremur)
  { x: 360, z: 0 },     // Virage 2 : Est-Centre (Apex)
  { x: -360, z: 0 },    // Virage 3 : Ouest-Centre (Braise Nord)
  { x: -360, z: 240 },  // Virage 4 : Sud-Ouest (Braise Sud)
  { x: 416, z: 240 },   // Gare Terminus Port-Aigue Sud (SE)
];

/** Définition des 12 arrêts réguliers (2 gares terminus + 10 stations intermédiaires). */
const RAW_STOPS: readonly {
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
const T2_CENTERLINE_VERTICES: readonly Vec2[] = [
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
const T2_RAW_STOPS: readonly {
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

/**
 * Décale une polyligne orthogonale à droite de `offset` mètres et arrondit chaque
 * virage à 90° par un arc circulaire tangent afin que les bogies épousent exactement les rails.
 */
function buildOffsetPolylineWithArcs(
  vertices: readonly Vec2[],
  rightOffset: number,
  baseCornerRadius = 14.0,
  useRadialRoundabouts = false
): Vec2[] {
  interface Seg {
    fx: number;
    fz: number;
    x0: number;
    z0: number;
    x1: number;
    z1: number;
  }
  const segs: Seg[] = [];
  for (let i = 0; i < vertices.length - 1; i++) {
    const a = vertices[i];
    const b = vertices[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const fx = dx / len;
    const fz = dz / len;
    // Normale droite en repère XZ (+X Est, +Z Sud) : (-fz, +fx)
    const rx = -fz;
    const rz = fx;
    segs.push({
      fx,
      fz,
      x0: a.x + rx * rightOffset,
      z0: a.z + rz * rightOffset,
      x1: b.x + rx * rightOffset,
      z1: b.z + rz * rightOffset,
    });
  }

  // Intersection exacte des lignes décalées à chaque coude à 90°
  const corners: Vec2[] = [{ x: segs[0].x0, z: segs[0].z0 }];
  for (let i = 0; i < segs.length - 1; i++) {
    const s1 = segs[i];
    const s2 = segs[i + 1];
    // Résout s1.p0 + t * s1.f = s2.p0 + u * s2.f (orthogonaux donc det = ±1)
    const det = s1.fx * (-s2.fz) - s1.fz * (-s2.fx);
    if (Math.abs(det) < 1e-4) {
      corners.push({ x: s1.x1, z: s1.z1 });
    } else {
      const dx = s2.x0 - s1.x0;
      const dz = s2.z0 - s1.z0;
      const t = (dx * (-s2.fz) - dz * (-s2.fx)) / det;
      corners.push({ x: s1.x0 + s1.fx * t, z: s1.z0 + s1.fz * t });
    }
  }
  const last = segs[segs.length - 1];
  corners.push({ x: last.x1, z: last.z1 });

  // Remplace chaque coude par un arc circulaire tangent (pas ~1,6 m) + pas réguliers ~2 m en ligne droite
  const raw: Vec2[] = [];
  const pushPt = (x: number, z: number) => {
    const prev = raw[raw.length - 1];
    if (!prev || Math.hypot(x - prev.x, z - prev.z) > 0.15) {
      raw.push({ x, z });
    }
  };

  let curStart = corners[0];
  pushPt(curStart.x, curStart.z);

  for (let i = 1; i < corners.length - 1; i++) {
    const prev = corners[i - 1];
    const corner = corners[i];
    const next = corners[i + 1];
    const d1x = corner.x - prev.x;
    const d1z = corner.z - prev.z;
    const l1 = Math.hypot(d1x, d1z);
    const u1x = d1x / l1;
    const u1z = d1z / l1;

    const d2x = next.x - corner.x;
    const d2z = next.z - corner.z;
    const l2 = Math.hypot(d2x, d2z);
    const u2x = d2x / l2;
    const u2z = d2z / l2;

    // Sens du virage (cross > 0 = virage à droite en XZ, cross < 0 = virage à gauche)
    const cross = u1x * u2z - u1z * u2x;
    const isRightTurn = cross > 0;
    const R = Math.max(
      9.5,
      Math.min(l1 * 0.38, l2 * 0.38, baseCornerRadius + (isRightTurn ? -rightOffset : rightOffset))
    );

    const arcStart = { x: corner.x - u1x * R, z: corner.z - u1z * R };
    const arcEnd = { x: corner.x + u2x * R, z: corner.z + u2z * R };

    // Ligne droite jusqu'au début de l'arc
    const straightLen = Math.hypot(arcStart.x - curStart.x, arcStart.z - curStart.z);
    const straightSteps = Math.max(1, Math.ceil(straightLen / 2.0));
    for (let k = 1; k <= straightSteps; k++) {
      const t = k / straightSteps;
      pushPt(curStart.x + (arcStart.x - curStart.x) * t, curStart.z + (arcStart.z - curStart.z) * t);
    }

    // Centre de l'arc tangent : à distance R perpendiculairement vers l'intérieur du virage
    const turnSign = isRightTurn ? 1 : -1;
    const inX = -u1z * turnSign;
    const inZ = u1x * turnSign;
    const cx = arcStart.x + inX * R;
    const cz = arcStart.z + inZ * R;
    const a0 = Math.atan2(arcStart.z - cz, arcStart.x - cx);
    const sweep = (Math.PI / 2) * turnSign;
    const arcSteps = 16;
    for (let k = 1; k <= arcSteps; k++) {
      const ang = a0 + sweep * (k / arcSteps);
      pushPt(cx + Math.cos(ang) * R, cz + Math.sin(ang) * R);
    }
    curStart = arcEnd;
  }

  // Dernier segment droit
  const finalEnd = corners[corners.length - 1];
  const endLen = Math.hypot(finalEnd.x - curStart.x, finalEnd.z - curStart.z);
  const endSteps = Math.max(1, Math.ceil(endLen / 2.0));
  for (let k = 1; k <= endSteps; k++) {
    const t = k / endSteps;
    pushPt(curStart.x + (finalEnd.x - curStart.x) * t, curStart.z + (finalEnd.z - curStart.z) * t);
  }

  // Contournement fluide des ronds-points
  if (useRadialRoundabouts) {
    // Enveloppe radiale C1 garantie >= rb.islandRadius + 1.85 m sur tous les ronds-points traversés par T2
    for (const pt of raw) {
      for (const rb of ALL_ROUNDABOUTS) {
        const dx = pt.x - rb.x;
        const dz = pt.z - rb.z;
        const d = Math.hypot(dx, dz);
        const minClear = rb.islandRadius + 1.85;
        const influence = rb.outerRadius + 9.5;
        if (d < influence) {
          const ux = d > 1e-4 ? dx / d : 1;
          const uz = d > 1e-4 ? dz / d : 0;
          const t = d / influence;
          const finalR = d + minClear * (1 - t) * (1 - t);
          pt.x = rb.x + ux * finalR;
          pt.z = rb.z + uz * finalR;
        }
      }
    }
  } else {
    // Contournement C2 fluide des 3 ronds-points sur le Grand Boulevard Z = 0 (Ligne T1)
    for (const pt of raw) {
      if (Math.abs(pt.z) > 4.2 || pt.x < -200 || pt.x > 200) continue;
      const sideSign = pt.z >= 0 ? 1 : -1;
      for (const rb of Z0_ROUNDABOUTS) {
        const dx = pt.x - rb.x;
        const influence = rb.outerRadius + 9.5;
        if (Math.abs(dx) >= influence) continue;
        const targetZ = rb.islandRadius + 1.72; // Dégagement net > 0,5 m entre caisse (1,19 m) et îlot
        const amp = Math.max(0, targetZ - Math.abs(pt.z));
        const c = Math.cos((dx / influence) * (Math.PI / 2));
        const bell = c * c;
        pt.z += sideSign * amp * bell;
      }
    }
  }

  return raw;
}

function rawT3ElevationAt(x: number, z: number): { y: number; locked?: boolean; minY?: number; maxY?: number } {
  // Dans la ville centrale (tronc commun Nord T1 z = -360 et approche) : strictement y = 0
  if (Math.abs(x) <= 502 && Math.abs(z) <= 502) {
    return { y: 0, locked: true };
  }
  // Gare & Dépôt Val des Cimes (esplanade plate verrouillée à 0,45 m aux deux extrémités de boucle)
  if (x <= -530 && Math.abs(z + 360) < 22) {
    return { y: 0.45, locked: true };
  }
  const ground = terrainHeightAt(x, z);
  // 1. Tunnels ferroviaires sous les 2 pistes de luge du Massif des Cimes (>= 5,0 m sous la neige !)
  if (x < -535 && Math.abs(z) < 250) {
    for (const tr of SLED_TRACKS) {
      const s = sampleSledTrackField(x, z, tr);
      if (s.dist < s.width * 0.5 + 15) {
        return { y: Math.max(4.0, s.trackY - 5.6), maxY: s.trackY - 5.0 };
      }
    }
    // Corniche ferroviaire au-dessus du relief : voie + dégagement, `minY` garantit
    // qu'elle ne s'enfouit jamais (viaduc/corniche, pas tunnel noir dans la montagne).
    return { y: ground + 1.5, minY: ground + 1.5 };
  }
  // 2. Viaduc ferroviaire sur le Ruisseau d'Émeraude (Forêt Est)
  if (x > 515 && Math.abs(z) < 460) {
    const dStream = Math.abs(x - forestStreamCenterX(z));
    if (dStream < 22) {
      return { y: Math.max(ground + 0.45, FOREST_STREAM_WATER_Y + 2.8), minY: FOREST_STREAM_WATER_Y + 2.5 };
    }
    return { y: Math.max(0.35, ground + 0.08) };
  }
  // 3. Promenade du Lac Boréal (Nord) & Esplanade du Bio-Zoo (Sud)
  if (z < -500) return { y: 0.28 };
  if (z > 500) return { y: 0.16 };
  return { y: Math.max(0.05, ground + 0.05) };
}

/** Calcule abscisses curvilignes, tangentes, courbures, altitudes/pentes 3D et limites de vitesse d'une voie. */
function finalizeTrack(
  id: string,
  lineId: TramLineId,
  direction: TramDirection,
  rawPoints: readonly Vec2[],
  rawStopsList: readonly { x: number; z: number; isTerminus: boolean }[],
  isDepotSiding = false,
  mergeInto?: { lineId: TramLineId; direction: TramDirection; mainS: number },
  withTerrain3D = false
): TramTrack {
  const n = rawPoints.length;
  const sArr = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    sArr[i] = sArr[i - 1] + Math.hypot(rawPoints[i].x - rawPoints[i - 1].x, rawPoints[i].z - rawPoints[i - 1].z);
  }

  let ys: number[] | null = null;
  if (withTerrain3D && n > 1) {
    const elevIn = rawPoints.map((pt, i) => {
      const e = rawT3ElevationAt(pt.x, pt.z);
      return { s: sArr[i], y: e.y, locked: e.locked, minY: e.minY, maxY: e.maxY };
    });
    ys = smoothElevationProfile(elevIn, 0.068, 16);
  }

  const points: TrackPoint[] = [];
  for (let i = 0; i < n; i++) {
    const prev = rawPoints[Math.max(0, i - 1)];
    const next = rawPoints[Math.min(n - 1, i + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const yaw = Math.atan2(dx, dz);

    let curvature = 0;
    if (i > 0 && i < n - 1) {
      const p0 = rawPoints[i - 1];
      const p1 = rawPoints[i];
      const p2 = rawPoints[i + 1];
      const a1 = Math.atan2(p1.x - p0.x, p1.z - p0.z);
      const a2 = Math.atan2(p2.x - p1.x, p2.z - p1.z);
      let da = a2 - a1;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      const ds = Math.max(0.2, (sArr[i + 1] - sArr[i - 1]) * 0.5);
      curvature = da / ds;
    }

    const pt = rawPoints[i];
    const py = ys ? ys[i] : 0;
    const yPrev = ys ? ys[Math.max(0, i - 1)] : 0;
    const yNext = ys ? ys[Math.min(n - 1, i + 1)] : 0;
    const dsSpan = Math.max(0.5, sArr[Math.min(n - 1, i + 1)] - sArr[Math.max(0, i - 1)]);
    const pitch = ys ? Math.atan2(yNext - yPrev, dsSpan) : 0;
    const groundY = withTerrain3D ? terrainHeightAt(pt.x, pt.z) : 0;
    const waterY = withTerrain3D ? waterLevelAt(pt.x, pt.z) : null;
    const gradeKind: GradeKind = withTerrain3D ? classifyGradeSegment(py, groundY, waterY) : 'surface';

    let limit = isDepotSiding ? 15 : 50;
    if (!isDepotSiding) {
      // Virages serrés 90°
      if (Math.abs(curvature) > 0.032) {
        limit = Math.min(limit, 20);
      }
      if (gradeKind === 'tunnel' || gradeKind === 'viaduct') {
        limit = Math.min(limit, 35);
      }
      // Contournement des ronds-points
      for (const rb of ALL_ROUNDABOUTS) {
        if (Math.hypot(pt.x - rb.x, pt.z - rb.z) < rb.outerRadius + 11) {
          limit = Math.min(limit, 25);
        }
      }
      // Approche des stations et gares terminus
      for (const st of rawStopsList) {
        const dStop = Math.hypot(pt.x - st.x, pt.z - st.z);
        if (dStop < (st.isTerminus ? 26 : 16)) {
          limit = Math.min(limit, 15);
        } else if (dStop < 34) {
          limit = Math.min(limit, 30);
        }
      }
      // Traversées de carrefours routiers
      const gridAxes = [-360, -240, -120, 0, 120, 240, 360];
      for (const gx of gridAxes) {
        for (const gz of gridAxes) {
          if (Math.hypot(pt.x - gx, pt.z - gz) < 16) {
            limit = Math.min(limit, 30);
          }
        }
      }
    }

    points.push({
      s: sArr[i],
      x: pt.x,
      y: py,
      z: pt.z,
      yaw,
      pitch,
      curvature,
      speedLimitKmh: limit,
      gradeKind,
    });
  }

  return {
    id,
    lineId,
    direction,
    length: sArr[n - 1],
    points,
    mergeInto,
  };
}

/** Échantillonne précisément une position 3D, tangente, pente, courbure et limite sur une voie à l'abscisse `s`. */
export function sampleTrack(track: TramTrack, rawS: number): TrackSample {
  const pts = track.points;
  const s = Math.max(0, Math.min(track.length, rawS));
  let lo = 0;
  let hi = pts.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  const span = Math.max(1e-6, b.s - a.s);
  const t = Math.max(0, Math.min(1, (s - a.s) / span));

  // Interpolation circulaire du lacet
  let dy = b.yaw - a.yaw;
  while (dy > Math.PI) dy -= Math.PI * 2;
  while (dy < -Math.PI) dy += Math.PI * 2;

  const limit = Math.min(a.speedLimitKmh, b.speedLimitKmh);
  const curvature = a.curvature + (b.curvature - a.curvature) * t;
  const gradeKind = t < 0.5 ? a.gradeKind : b.gradeKind;
  const zoneLabel =
    gradeKind === 'underground'
      ? 'TUNNEL MÉTRO'
      : gradeKind === 'tunnel'
        ? 'TUNNEL ALPIN'
        : gradeKind === 'viaduct'
          ? 'VIADUC PANORAMIQUE'
          : gradeKind === 'bridge'
            ? 'PONT FERROVIAIRE'
            : limit <= 15
              ? 'APPROCHE STATION / GARE'
              : limit <= 20
                ? 'COURBE SERRÉE'
                : limit <= 25
                  ? 'ROND-POINT OWL'
                  : limit <= 30
                    ? 'CARREFOUR ROUTIER'
                    : 'VOIE PRINCIPALE';

  return {
    s,
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    yaw: a.yaw + dy * t,
    pitch: a.pitch + (b.pitch - a.pitch) * t,
    curvature,
    speedLimitKmh: limit,
    gradeKind,
    zoneLabel,
  };
}

/** Projette un point monde `(x, z)` sur l'abscisse la plus proche d'une voie. */
export function projectPointOnTrack(track: TramTrack, x: number, z: number): { s: number; dist: number } {
  let bestS = 0;
  let bestDistSq = Infinity;
  const pts = track.points;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const lenSq = vx * vx + vz * vz;
    const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / lenSq)) : 0;
    const px = a.x + vx * t;
    const pz = a.z + vz * t;
    const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestS = a.s + (b.s - a.s) * t;
    }
  }
  return { s: bestS, dist: Math.sqrt(bestDistSq) };
}

/** Construit une voie de remisage en S reliant un fond de gare à la voie principale. */
function buildDepotSidingTrack(
  id: string,
  lineId: TramLineId,
  direction: TramDirection,
  startX: number,
  startZ: number,
  mergeX: number,
  mergeZ: number,
  mainTrack: TramTrack,
  rawStopsList: readonly { x: number; z: number; isTerminus: boolean }[]
): TramTrack {
  const pts: Vec2[] = [];
  const straightEnd = startX + (mergeX - startX) * 0.48;
  const stepsStraight = 10;
  for (let i = 0; i <= stepsStraight; i++) {
    const t = i / stepsStraight;
    pts.push({ x: startX + (straightEnd - startX) * t, z: startZ });
  }
  // Courbe en S douce (cosinus) pour l'aiguillage vers la voie principale
  const stepsCurve = 16;
  for (let i = 1; i <= stepsCurve; i++) {
    const t = i / stepsCurve;
    const ease = 0.5 - 0.5 * Math.cos(Math.PI * t);
    pts.push({
      x: straightEnd + (mergeX - straightEnd) * t,
      z: startZ + (mergeZ - startZ) * ease,
    });
  }
  const mainProj = projectPointOnTrack(mainTrack, mergeX, mergeZ);
  return finalizeTrack(id, lineId, direction, pts, rawStopsList, true, { lineId, direction, mainS: mainProj.s });
}

function buildStopsForLine(
  lineId: TramLineId,
  rawStops: readonly {
    id: string;
    name: string;
    shortName: string;
    x: number;
    z: number;
    axis: 'x' | 'z';
    isTerminus: boolean;
    enemyCount: number;
  }[],
  outbound: TramTrack,
  inbound: TramTrack
): TramStopSpec[] {
  return rawStops.map((st) => {
    const outProj = projectPointOnTrack(outbound, st.x, st.z);
    const inProj = projectPointOnTrack(inbound, st.x, st.z);
    const outSample = sampleTrack(outbound, outProj.s);
    const inSample = sampleTrack(inbound, inProj.s);

    const isMainBlvd = st.axis === 'x' && Math.abs(st.z) < 2;
    const platformWidth = isMainBlvd ? 1.65 : 2.15;
    const gapFromTrackCenter = TRAM_WIDTH / 2 + 0.07 + platformWidth / 2;
    // L'abri vitré (0,34 m d'épaisseur) longe le bord arrière du quai : sur les quais étroits (1,65 m),
    // le point d'attente doit rester côté voie pour garder 0,5 m de dégagement avec son collider.
    const shelterFrontFromCenter = platformWidth / 2 - 0.22 - 0.17;
    const waitShift = Math.min(0.12, shelterFrontFromCenter - 0.5);

    const makePlatform = (dir: TramDirection, smp: TrackSample) => {
      const fx = Math.sin(smp.yaw);
      const fz = Math.cos(smp.yaw);
      const rx = -fz;
      const rz = fx;
      const px = smp.x + rx * gapFromTrackCenter;
      const pz = smp.z + rz * gapFromTrackCenter;
      const w = st.axis === 'x' ? PLATFORM_LENGTH : platformWidth;
      const d = st.axis === 'x' ? platformWidth : PLATFORM_LENGTH;
      const isOblique = Math.min(Math.abs(fx), Math.abs(fz)) >= 0.02;
      const rotY = isOblique ? (st.axis === 'z' ? Math.atan2(fx, fz) : Math.atan2(-fz, fx)) : 0;
      const tangentX = isOblique ? fx : st.axis === 'x' ? 1 : 0;
      const tangentZ = isOblique ? fz : st.axis === 'z' ? 1 : 0;
      return {
        direction: dir,
        x: Math.round(px * 100) / 100,
        y: Math.round(smp.y * 100) / 100,
        z: Math.round(pz * 100) / 100,
        w,
        d,
        ...(rotY ? { rotY } : {}),
        tangentX,
        tangentZ,
        waitPoint: {
          x: Math.round((smp.x + rx * (gapFromTrackCenter + waitShift)) * 100) / 100,
          z: Math.round((smp.z + rz * (gapFromTrackCenter + waitShift)) * 100) / 100,
        },
        faceX: -rx,
        faceZ: -rz,
      };
    };

    const pOut = makePlatform('outbound', outSample);
    const pIn = makePlatform('inbound', inSample);
    return {
      id: st.id,
      lineId,
      name: st.name,
      shortName: st.shortName,
      district: districtAt(st.x, st.z),
      isTerminus: st.isTerminus,
      x: st.x,
      y: Math.round(((pOut.y + pIn.y) * 0.5) * 100) / 100,
      z: st.z,
      axis: st.axis,
      platformWidth,
      outboundS: outProj.s,
      inboundS: inProj.s,
      platforms: [pOut, pIn],
      enemyCount: st.enemyCount,
    };
  });
}

function buildSpeedSignsForLine(
  lineId: TramLineId,
  outbound: TramTrack,
  inbound: TramTrack,
  allTracks: readonly TramTrack[],
  allStops: readonly TramStopSpec[],
  allDepots: readonly TramDepotSpec[]
): TramSpeedSignSpec[] {
  const speedSigns: TramSpeedSignSpec[] = [];

  const isSignSpotClear = (cx: number, cy: number, cz: number): boolean => {
    for (const st of allStops) {
      for (const pl of st.platforms) {
        if (Math.abs(cy - (pl.y ?? 0)) >= 3.5) continue;
        const ry = pl.rotY ?? 0;
        const dx = cx - pl.x;
        const dz = cz - pl.z;
        const cos = Math.cos(ry);
        const sin = Math.sin(ry);
        const lx = ry ? dx * cos - dz * sin : dx;
        const lz = ry ? dx * sin + dz * cos : dz;
        const padW = st.axis === 'x' ? 2.6 : 0.85;
        const padD = st.axis === 'x' ? 0.85 : 2.6;
        if (Math.abs(lx) < pl.w * 0.5 + padW && Math.abs(lz) < pl.d * 0.5 + padD) return false;
      }
    }
    for (const dp of allDepots) {
      if (Math.abs(cy - (dp.y ?? 0)) >= 4.0) continue;
      if (Math.abs(cx - dp.x) < dp.w * 0.5 + 0.6 && Math.abs(cz - dp.z) < dp.d * 0.5 + 0.6) return false;
    }
    // Vérifie la distance continue au segment le plus proche de TOUTES les voies (évite les points clairsemés en ligne droite)
    for (const tr of allTracks) {
      const proj = projectPointOnTrack(tr, cx, cz);
      if (proj.dist < 2.25) {
        const tp = sampleTrack(tr, proj.s);
        if (Math.abs(cy - tp.y) < 3.5) return false;
      }
    }
    return true;
  };

  for (const track of [outbound, inbound]) {
    let prevLimit = -1;
    let lastSignS = -100;
    for (let i = 2; i < track.points.length - 2; i++) {
      const pt = track.points[i];
      if (pt.speedLimitKmh !== prevLimit && pt.s - lastSignS > 32) {
        prevLimit = pt.speedLimitKmh;
        lastSignS = pt.s;
        let placed: { x: number; y: number; z: number; yaw: number; s: number } | null = null;
        // Préfère le côté droit extérieur (+2,55 m) en décalant en amont de la station avant de tenter le côté opposé
        for (const lat of [2.55, 3.65, -2.55, -3.65]) {
          for (const ds of [0, -16, -20, -24, 16]) {
            const probeS = pt.s + ds;
            if (probeS < 4 || probeS > track.length - 4) continue;
            const smp = ds === 0 ? pt : sampleTrack(track, probeS);
            const fx = Math.sin(smp.yaw);
            const fz = Math.cos(smp.yaw);
            const rx = -fz;
            const rz = fx;
            const cx = smp.x + rx * lat;
            const cz = smp.z + rz * lat;
            if (isSignSpotClear(cx, smp.y, cz)) {
              placed = { x: cx, y: Math.round(smp.y * 100) / 100, z: cz, yaw: smp.yaw, s: probeS };
              break;
            }
          }
          if (placed) break;
        }
        if (placed) {
          speedSigns.push({
            id: `tiv-${lineId}-${track.direction}-${Math.round(placed.s)}`,
            lineId,
            direction: track.direction,
            s: placed.s,
            x: placed.x,
            y: placed.y,
            z: placed.z,
            yaw: placed.yaw,
            limitKmh: pt.speedLimitKmh,
          });
        }
      }
    }
  }
  return speedSigns;
}

/** Retourne le décalage latéral `mastX` et la position monde sûre d'un mât d'aiguillage, hors de toute voie adjacente. */
export function resolveSwitchMastPlacement(
  sw: TramSwitchSpec,
  network: TramNetworkData
): { mastX: number; worldX: number; worldZ: number } {
  const tracks = [
    network.lines.T1.outbound,
    network.lines.T1.inbound,
    network.lines.T2.outbound,
    network.lines.T2.inbound,
    network.lines.T3.outbound,
    network.lines.T3.inbound,
  ];
  const cos = Math.cos(sw.yaw);
  const sin = Math.sin(sw.yaw);
  const lz = -1.2;
  const sy = sw.y ?? 0;
  for (const cand of [sw.divergeSign * 2.25, -sw.divergeSign * 2.25, sw.divergeSign * 2.75, -sw.divergeSign * 2.75]) {
    const wx = sw.x + cand * cos + lz * sin;
    const wz = sw.z - cand * sin + lz * cos;
    let clear = true;
    for (const tr of tracks) {
      const proj = projectPointOnTrack(tr, wx, wz);
      if (proj.dist < 2.05) {
        const tp = sampleTrack(tr, proj.s);
        if (Math.abs(sy - tp.y) < 3.5) {
          clear = false;
          break;
        }
      }
    }
    if (clear) return { mastX: cand, worldX: wx, worldZ: wz };
  }
  const fallback = -sw.divergeSign * 2.25;
  return {
    mastX: fallback,
    worldX: sw.x + fallback * cos + lz * sin,
    worldZ: sw.z - fallback * sin + lz * cos,
  };
}

function buildMapPolyline(outbound: TramTrack, inbound: TramTrack): Vec2[] {
  const mapPolyline: Vec2[] = [];
  for (let i = 0; i < outbound.points.length; i += 4) {
    const a = outbound.points[i];
    const inProj = projectPointOnTrack(inbound, a.x, a.z);
    const b = sampleTrack(inbound, inProj.s);
    mapPolyline.push({ x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 });
  }
  return mapPolyline;
}

let cachedNetwork: TramNetworkData | null = null;

/** Assemble (et met en cache) le réseau complet de tramway multi-lignes (Ligne T1 + Ligne T2 Express). */
export function getTramNetwork(): TramNetworkData {
  if (cachedNetwork) return cachedNetwork;

  // ── 1. LIGNE T1 (ROUGE · SYLVA-NORD ↔ PORT-AIGUE SUD) ──
  const outboundRaw = buildOffsetPolylineWithArcs(CENTERLINE_VERTICES, TRACK_HALF_OFFSET, 14.0, false);
  const inboundVerts = [...CENTERLINE_VERTICES].reverse();
  const inboundRaw = buildOffsetPolylineWithArcs(inboundVerts, TRACK_HALF_OFFSET, 14.0, false);

  const outbound = finalizeTrack('t1-outbound', 'T1', 'outbound', outboundRaw, RAW_STOPS);
  const inbound = finalizeTrack('t1-inbound', 'T1', 'inbound', inboundRaw, RAW_STOPS);
  const stops = buildStopsForLine('T1', RAW_STOPS, outbound, inbound);

  const nwSidingA = buildDepotSidingTrack('depot-nw-1', 'T1', 'outbound', -460, -354.6, -411, -358.5, outbound, RAW_STOPS);
  const nwSidingB = buildDepotSidingTrack('depot-nw-2', 'T1', 'outbound', -460, -365.4, -411, -358.5, outbound, RAW_STOPS);
  const seSidingA = buildDepotSidingTrack('depot-se-1', 'T1', 'inbound', 460, 234.6, 411, 238.5, inbound, RAW_STOPS);
  const seSidingB = buildDepotSidingTrack('depot-se-2', 'T1', 'inbound', 460, 245.4, 411, 238.5, inbound, RAW_STOPS);

  const depots: TramDepotSpec[] = [
    {
      id: 'depot-sylva-nord',
      lineId: 'T1',
      stopId: 'tram-gare-sylva',
      name: 'GARE & DÉPÔT SYLVA-NORD (T1)',
      district: 'sylva',
      x: -424,
      z: -360,
      w: 76,
      d: 16.4,
      exitDirection: 'outbound',
      sidings: [
        { id: 'depot-nw-1', label: 'VOIE D1 · RAME T1-101', track: nwSidingA, parkS: 14, bufferX: -461.2, bufferZ: -354.6, bufferYaw: Math.PI / 2 },
        { id: 'depot-nw-2', label: 'VOIE D2 · RAME T1-102', track: nwSidingB, parkS: 14, bufferX: -461.2, bufferZ: -365.4, bufferYaw: Math.PI / 2 },
      ],
    },
    {
      id: 'depot-port-aigue',
      lineId: 'T1',
      stopId: 'tram-gare-port',
      name: 'GARE & DÉPÔT PORT-AIGUE SUD (T1)',
      district: 'port_aigue',
      x: 424,
      z: 240,
      w: 76,
      d: 16.4,
      exitDirection: 'inbound',
      sidings: [
        { id: 'depot-se-1', label: 'VOIE D3 · RAME T1-201', track: seSidingA, parkS: 14, bufferX: 461.2, bufferZ: 234.6, bufferYaw: -Math.PI / 2 },
        { id: 'depot-se-2', label: 'VOIE D4 · RAME T1-202', track: seSidingB, parkS: 14, bufferX: 461.2, bufferZ: 245.4, bufferYaw: -Math.PI / 2 },
      ],
    },
  ];

  const rawCrossings: { x: number; z: number; tramAxis: 'x' | 'z' }[] = [
    { x: -360, z: -360, tramAxis: 'x' },
    { x: -240, z: -360, tramAxis: 'x' },
    { x: -120, z: -360, tramAxis: 'x' },
    { x: 0, z: -360, tramAxis: 'x' },
    { x: 120, z: -360, tramAxis: 'x' },
    { x: 240, z: -360, tramAxis: 'x' },
    { x: 360, z: -240, tramAxis: 'z' },
    { x: 360, z: -120, tramAxis: 'z' },
    { x: 240, z: 0, tramAxis: 'x' },
    { x: -240, z: 0, tramAxis: 'x' },
    { x: -360, z: 120, tramAxis: 'z' },
    { x: -240, z: 240, tramAxis: 'x' },
    { x: -120, z: 240, tramAxis: 'x' },
    { x: 0, z: 240, tramAxis: 'x' },
    { x: 120, z: 240, tramAxis: 'x' },
    { x: 240, z: 240, tramAxis: 'x' },
  ];

  const crossings: TramCrossingSpec[] = rawCrossings.map((c, idx) => ({
    id: `tram-cross-${idx + 1}`,
    lineId: 'T1',
    x: c.x,
    z: c.z,
    tramAxis: c.tramAxis,
    outboundS: projectPointOnTrack(outbound, c.x, c.z).s,
    inboundS: projectPointOnTrack(inbound, c.x, c.z).s,
    crossRoadHalfW: (c.tramAxis === 'x' ? c.x : c.z) === 0 ? 7.0 : 5.0,
    tramRoadHalfW: (c.tramAxis === 'x' ? c.z : c.x) === 0 ? 7.0 : 5.0,
    district: districtAt(c.x, c.z),
  }));

  const mapPolyline = buildMapPolyline(outbound, inbound);

  // ── 2. LIGNE T2 EXPRESS (AMBRE · GIVREMUR-EST ↔ PORT-RIVIERA, ~3 115 m · 8 ARRÊTS + TRONC COMMUN 480 m) ──
  // Utilise exactement la même déflection Z0_ROUNDABOUTS que T1 afin que les rails du tronc commun z=0 coïncident au millimètre !
  const t2OutRaw = buildOffsetPolylineWithArcs(T2_CENTERLINE_VERTICES, TRACK_HALF_OFFSET, 14.0, false);
  const t2InRaw = buildOffsetPolylineWithArcs([...T2_CENTERLINE_VERTICES].reverse(), TRACK_HALF_OFFSET, 14.0, false);
  const t2Outbound = finalizeTrack('t2-outbound', 'T2', 'outbound', t2OutRaw, T2_RAW_STOPS);
  const t2Inbound = finalizeTrack('t2-inbound', 'T2', 'inbound', t2InRaw, T2_RAW_STOPS);
  const t2Stops = buildStopsForLine('T2', T2_RAW_STOPS, t2Outbound, t2Inbound);

  const t2NeSidingA = buildDepotSidingTrack('depot-t2-ne-1', 'T2', 'outbound', 460, -245.4, 411, -241.5, t2Outbound, T2_RAW_STOPS);
  const t2NeSidingB = buildDepotSidingTrack('depot-t2-ne-2', 'T2', 'outbound', 460, -234.6, 411, -241.5, t2Outbound, T2_RAW_STOPS);
  const t2SeSidingA = buildDepotSidingTrack('depot-t2-se-1', 'T2', 'inbound', 460, 354.6, 411, 358.5, t2Inbound, T2_RAW_STOPS);
  const t2SeSidingB = buildDepotSidingTrack('depot-t2-se-2', 'T2', 'inbound', 460, 365.4, 411, 358.5, t2Inbound, T2_RAW_STOPS);

  const t2Depots: TramDepotSpec[] = [
    {
      id: 'depot-t2-givremur',
      lineId: 'T2',
      stopId: 'tram-t2-gare-nord',
      name: 'GARE & DÉPÔT GIVREMUR-EST (T2)',
      district: 'givremur',
      x: 424,
      z: -240,
      w: 76,
      d: 16.4,
      exitDirection: 'outbound',
      sidings: [
        { id: 'depot-t2-ne-1', label: 'VOIE D5 · RAME T2-101', track: t2NeSidingA, parkS: 14, bufferX: 461.2, bufferZ: -245.4, bufferYaw: -Math.PI / 2 },
        { id: 'depot-t2-ne-2', label: 'VOIE D6 · RAME T2-102', track: t2NeSidingB, parkS: 14, bufferX: 461.2, bufferZ: -234.6, bufferYaw: -Math.PI / 2 },
      ],
    },
    {
      id: 'depot-t2-riviera',
      lineId: 'T2',
      stopId: 'tram-t2-gare-sud',
      name: 'GARE & DÉPÔT PORT-RIVIERA (T2)',
      district: 'port_aigue',
      x: 424,
      z: 360,
      w: 76,
      d: 16.4,
      exitDirection: 'inbound',
      sidings: [
        { id: 'depot-t2-se-1', label: 'VOIE D7 · RAME T2-201', track: t2SeSidingA, parkS: 14, bufferX: 461.2, bufferZ: 354.6, bufferYaw: -Math.PI / 2 },
        { id: 'depot-t2-se-2', label: 'VOIE D8 · RAME T2-202', track: t2SeSidingB, parkS: 14, bufferX: 461.2, bufferZ: 365.4, bufferYaw: -Math.PI / 2 },
      ],
    },
  ];

  const t2RawCrossings: { x: number; z: number; tramAxis: 'x' | 'z' }[] = [
    { x: 240, z: -240, tramAxis: 'x' },
    { x: 120, z: -240, tramAxis: 'x' },
    { x: 0, z: -240, tramAxis: 'x' },
    { x: -120, z: -240, tramAxis: 'x' },
    { x: -240, z: -240, tramAxis: 'x' },
    { x: -360, z: -240, tramAxis: 'x' },
    { x: -480, z: -120, tramAxis: 'z' },
    { x: -480, z: 0, tramAxis: 'z' },
    { x: -480, z: 120, tramAxis: 'z' },
    { x: -480, z: 240, tramAxis: 'z' },
    { x: -360, z: 360, tramAxis: 'x' },
    { x: -240, z: 120, tramAxis: 'z' },
    { x: -240, z: 240, tramAxis: 'z' },
    { x: 240, z: 120, tramAxis: 'z' },
    { x: 240, z: 240, tramAxis: 'z' },
  ];

  const t2Crossings: TramCrossingSpec[] = t2RawCrossings.map((c, idx) => ({
    id: `tram-t2-cross-${idx + 1}`,
    lineId: 'T2',
    x: c.x,
    z: c.z,
    tramAxis: c.tramAxis,
    outboundS: projectPointOnTrack(t2Outbound, c.x, c.z).s,
    inboundS: projectPointOnTrack(t2Inbound, c.x, c.z).s,
    crossRoadHalfW: (c.tramAxis === 'x' ? c.x : c.z) === 0 ? 7.0 : 5.0,
    tramRoadHalfW: (c.tramAxis === 'x' ? c.z : c.x) === 0 ? 7.0 : 5.0,
    district: districtAt(c.x, c.z),
  }));

  const t2MapPolyline = buildMapPolyline(t2Outbound, t2Inbound);

  const t1Line: TramLineData = {
    id: 'T1',
    meta: TRAM_LINES.T1,
    outbound,
    inbound,
    stops,
    depots,
    crossings,
    speedSigns: [],
    mapPolyline,
  };
  const t2Line: TramLineData = {
    id: 'T2',
    meta: TRAM_LINES.T2,
    outbound: t2Outbound,
    inbound: t2Inbound,
    stops: t2Stops,
    depots: t2Depots,
    crossings: t2Crossings,
    speedSigns: [],
    mapPolyline: t2MapPolyline,
  };

  // ── 2b. LIGNE T3 (CYAN ALPIN · ROCADE PANORAMIQUE DES 4 BIOMES EN 3D + TRONC COMMUN NORD AVEC T1) ──
  const T3_CENTERLINE_VERTICES: readonly Vec2[] = [
    { x: -622, z: -360 }, // Sortie ouest boucle / Dépôt Val des Cimes (T3, y = 0,4 m)
    { x: -546, z: -360 }, // Gare Val des Cimes (T3, sur esplanade terrassée plate y = 0,4 m)
    { x: -360, z: -360 }, // Raccordement Ouest sur T1 (z = -360)
    { x: -120, z: -360 }, // Tronc commun Nord avec T1 (240 m) puis bifurcation vers le Lac Nord
    { x: -120, z: -500 }, // Montée vers Promenade du Lac Boréal (dégagée de m2-lac-boreal & Capitainerie)
    { x: 60, z: -500 },   // Grand Lac Boréal · Pontons (correspondance M2 / B3)
    { x: 260, z: -500 },  // Lac Boréal Est
    { x: 508, z: -500 },  // Angle Nord-Est Lac / Forêt
    { x: 526, z: -320 },  // Lisière Forêt Nord
    { x: 556, z: -120 },  // Allée Forestière
    { x: 574, z: 26 },    // Approche rectiligne Forêt · Clairière Émeraude
    { x: 574, z: 86 },    // Sortie rectiligne Forêt · Clairière Émeraude (dégagée de m1-foret & pavillon)
    { x: 574, z: 112 },   // Contournement Sud de m1-foret avant virage vers le ruisseau
    { x: 668, z: 140 },   // Viaduc ferroviaire sur le Ruisseau d'Émeraude
    { x: 626, z: 286 },   // Approche rectiligne Forêt · Canopée Sud (yaw aligné oblique)
    { x: 606, z: 334 },   // Sortie rectiligne Forêt · Canopée Sud
    { x: 512, z: 504 },   // Angle Sud-Est Bio-Zoo
    { x: 280, z: 504 },   // Bio-Zoo Est · Marais & Lagon
    { x: 60, z: 504 },    // Grand Bio-Zoo · Parvis (correspondance M2 / B3, dégagé du carrefour & m2-bio-zoo)
    { x: -280, z: 504 },  // Bio-Zoo Ouest · Savane
    { x: -508, z: 504 },  // Angle Sud-Ouest Bio-Zoo / Alpes
    { x: -568, z: 405 },  // Montée Sud Corniche Alpine
    { x: -648, z: 266 },  // Approche rectiligne Lac Gelé Belvédère
    { x: -648, z: 230 },  // Sortie rectiligne Lac Gelé Belvédère (dégagée de bus-b3-lac-gele à -620)
    { x: -664, z: 158 },  // Tunnel ferroviaire sous la piste de luge Blizzard
    { x: -664, z: 14 },   // Corniche Alpine · Belvédère (tronçon droit y = 14,2 m)
    { x: -646, z: -92 },  // Tunnel ferroviaire sous la piste de luge Lynx
    { x: -606, z: -215 }, // Descente douce Nord Alpine (pente douce vers Val des Cimes)
    { x: -618, z: -308 }, // Approche Nord boucle Val des Cimes
    { x: -652, z: -360 }, // Virage Nord-Ouest vers Val des Cimes
    { x: -622, z: -360 }, // Fermeture boucle continue en amont du dépôt
  ];

  const T3_RAW_STOPS: {
    id: string;
    name: string;
    shortName: string;
    x: number;
    z: number;
    axis: 'x' | 'z';
    isTerminus: boolean;
    enemyCount: number;
  }[] = [
    { id: 'tram-t3-gare-cimes', name: 'GARE VAL DES CIMES (T3)', shortName: 'VAL CIMES', x: -546, z: -360, axis: 'x', isTerminus: true, enemyCount: 0 },
    { id: 'tram-t3-sylva-nord', name: 'SYLVA · CORRESPONDANCE T1/T3', shortName: 'SYLVA T1/T3', x: -180, z: -360, axis: 'x', isTerminus: false, enemyCount: 0 },
    { id: 'tram-t3-lac-boreal', name: 'GRAND LAC BORÉAL · PONTONS (M2)', shortName: 'LAC BORÉAL', x: 112, z: -500, axis: 'x', isTerminus: false, enemyCount: 0 }, // x = 112 : quai (±12 m) au contact de la Gare Routière Nord (x ≤ 88) sans la chevaucher
    { id: 'tram-t3-lac-est', name: 'LAC BORÉAL · RIVE EST', shortName: 'RIVE EST', x: 260, z: -500, axis: 'x', isTerminus: false, enemyCount: 0 },
    { id: 'tram-t3-foret-clairiere', name: 'FORÊT · CLAIRIÈRE ÉMERAUDE (M1)', shortName: 'CLAIRIÈRE', x: 574, z: 60, axis: 'z', isTerminus: false, enemyCount: 0 },
    { id: 'tram-t3-foret-sud', name: 'FORÊT · CANOPÉE SUD', shortName: 'CANOPÉE SUD', x: 616, z: 310, axis: 'z', isTerminus: false, enemyCount: 0 },
    { id: 'tram-t3-zoo-est', name: 'BIO-ZOO EST · LAGON', shortName: 'ZOO LAGON', x: 280, z: 504, axis: 'x', isTerminus: false, enemyCount: 0 },
    { id: 'tram-t3-zoo-parvis', name: 'GRAND BIO-ZOO · PARVIS (M2)', shortName: 'BIO-ZOO', x: 60, z: 504, axis: 'x', isTerminus: false, enemyCount: 0 },
    { id: 'tram-t3-zoo-ouest', name: 'BIO-ZOO OUEST · SAVANE', shortName: 'ZOO SAVANE', x: -280, z: 504, axis: 'x', isTerminus: false, enemyCount: 0 },
    { id: 'tram-t3-corniche', name: 'CORNICHE ALPINE · BELVÉDÈRE', shortName: 'CORNICHE', x: -664, z: 42, axis: 'z', isTerminus: false, enemyCount: 0 },
  ];

  // Construit les 2 voies T3 avec arcs tangents et profil 3D lissé
  const buildSmoothOffsetLoop = (verts: readonly Vec2[], offset: number): Vec2[] => {
    const shifted: Vec2[] = [];
    for (let i = 0; i < verts.length; i++) {
      const prev = verts[Math.max(0, i - 1)];
      const cur = verts[i];
      const next = verts[Math.min(verts.length - 1, i + 1)];
      // Sur le tronc commun T1 (z = -360, x ∈ [-360..-120]), garde un décalage exact de TRACK_HALF_OFFSET en Z !
      if (Math.abs(cur.z + 360) < 1 && cur.x >= -532 && cur.x <= -118) {
        const dirSign = (next.x - prev.x) >= 0 ? 1 : -1;
        shifted.push({ x: cur.x, z: -360 + dirSign * offset });
        continue;
      }
      const d1x = cur.x - prev.x;
      const d1z = cur.z - prev.z;
      const l1 = Math.hypot(d1x, d1z);
      const d2x = next.x - cur.x;
      const d2z = next.z - cur.z;
      const l2 = Math.hypot(d2x, d2z);
      let nx = 0;
      let nz = 0;
      if (l1 > 1e-3) {
        nx += -d1z / l1;
        nz += d1x / l1;
      }
      if (l2 > 1e-3) {
        nx += -d2z / l2;
        nz += d2x / l2;
      }
      const nLen = Math.hypot(nx, nz) || 1;
      shifted.push({ x: cur.x + (nx / nLen) * offset, z: cur.z + (nz / nLen) * offset });
    }
    const pts: Vec2[] = [];
    const pushSeg = (ax: number, az: number, bx: number, bz: number, step = 3.0) => {
      const dist = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.ceil(dist / step));
      const start = pts.length === 0 ? 0 : 1;
      for (let k = start; k <= steps; k++) {
        const t = k / steps;
        pts.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t });
      }
    };
    let px = shifted[0].x;
    let pz = shifted[0].z;
    for (let i = 1; i < shifted.length - 1; i++) {
      const a = shifted[i - 1];
      const b = shifted[i];
      const c = shifted[i + 1];
      const l1 = Math.hypot(b.x - a.x, b.z - a.z);
      const l2 = Math.hypot(c.x - b.x, c.z - b.z);
      if (l1 < 1 || l2 < 1) continue;
      const u1x = (b.x - a.x) / l1;
      const u1z = (b.z - a.z) / l1;
      const u2x = (c.x - b.x) / l2;
      const u2z = (c.z - b.z) / l2;
      if (u1x * u2x + u1z * u2z > 0.985) {
        pushSeg(px, pz, b.x, b.z);
        px = b.x;
        pz = b.z;
        continue;
      }
      const r = Math.min(18, l1 * 0.34, l2 * 0.34);
      const p1x = b.x - u1x * r;
      const p1z = b.z - u1z * r;
      const p2x = b.x + u2x * r;
      const p2z = b.z + u2z * r;
      pushSeg(px, pz, p1x, p1z);
      for (let k = 1; k <= 10; k++) {
        const t = k / 10;
        const omt = 1 - t;
        pts.push({
          x: omt * omt * p1x + 2 * omt * t * b.x + t * t * p2x,
          z: omt * omt * p1z + 2 * omt * t * b.z + t * t * p2z,
        });
      }
      px = p2x;
      pz = p2z;
    }
    const last = shifted[shifted.length - 1];
    pushSeg(px, pz, last.x, last.z);
    return pts;
  };

  const t3OutRaw = buildSmoothOffsetLoop(T3_CENTERLINE_VERTICES, TRACK_HALF_OFFSET);
  const t3InRaw = buildSmoothOffsetLoop([...T3_CENTERLINE_VERTICES].reverse(), TRACK_HALF_OFFSET);
  const t3Outbound = finalizeTrack('t3-outbound', 'T3', 'outbound', t3OutRaw, T3_RAW_STOPS, false, undefined, true);
  const t3Inbound = finalizeTrack('t3-inbound', 'T3', 'inbound', t3InRaw, T3_RAW_STOPS, false, undefined, true);
  const t3Stops = buildStopsForLine('T3', T3_RAW_STOPS, t3Outbound, t3Inbound);

  const t3DepotY = 0.4; // Calé exactement sur l'esplanade alpine terrassée `pad-t3-val-cimes`
  const t3SidingA = buildDepotSidingTrack('depot-t3-1', 'T3', 'outbound', -614, -365.4, -562, -358.5, t3Outbound, T3_RAW_STOPS);
  const t3SidingB = buildDepotSidingTrack('depot-t3-2', 'T3', 'outbound', -614, -354.6, -562, -358.5, t3Outbound, T3_RAW_STOPS);
  for (const sd of [t3SidingA, t3SidingB]) {
    for (const pt of sd.points) pt.y = t3DepotY;
  }

  // Découpes de terrain aux entrées/sorties des tunnels alpins T3.
  // Le portail est posé sur le vrai seuil terrain/rail puis prolongé vers
  // l'intérieur : centrer la boîte sur le point de transition perçait
  // l'esplanade plate de la gare Val des Cimes.
  let t3CutIdx = 0;
  for (let i = 1; i < t3Outbound.points.length - 1; i++) {
    const prev = t3Outbound.points[i - 1];
    const cur = t3Outbound.points[i];
    const entree = prev.gradeKind !== 'tunnel' && cur.gradeKind === 'tunnel';
    const sortie = prev.gradeKind === 'tunnel' && cur.gradeKind !== 'tunnel';
    if (!entree && !sortie) continue;
    const cutout = tunnelPortalCutout({
      crown: 6.5,
      depth: 9.5,
      samples: [...t3Outbound.points, ...t3Inbound.points],
      surface: entree ? prev : cur,
      tunnel: entree ? cur : prev,
      width: 9.5,
    });
    if (cutout) {
      registerGroundCutout({
        ...cutout,
        id: `t3-tunnel-portal-${t3CutIdx++}`,
      });
    }
  }

  const t3Depots: TramDepotSpec[] = [
    {
      id: 'depot-t3-cimes',
      lineId: 'T3',
      stopId: 'tram-t3-gare-cimes',
      name: 'GARE & DÉPÔT VAL DES CIMES (T3)',
      district: 'montagnes_ouest',
      x: -578,
      y: t3DepotY,
      z: -360,
      w: 80,
      d: 16.4,
      exitDirection: 'outbound',
      sidings: [
        { id: 'depot-t3-1', label: 'VOIE D9 · RAME T3-101', track: t3SidingA, parkS: 14, bufferX: -615.2, bufferY: t3DepotY, bufferZ: -365.4, bufferYaw: Math.PI / 2 },
        { id: 'depot-t3-2', label: 'VOIE D10 · RAME T3-102', track: t3SidingB, parkS: 14, bufferX: -615.2, bufferY: t3DepotY, bufferZ: -354.6, bufferYaw: Math.PI / 2 },
      ],
    },
  ];

  const t3MapPolyline = buildMapPolyline(t3Outbound, t3Inbound);
  const t3Line: TramLineData = {
    id: 'T3',
    meta: TRAM_LINES.T3,
    outbound: t3Outbound,
    inbound: t3Inbound,
    stops: t3Stops,
    depots: t3Depots,
    crossings: [],
    speedSigns: [],
    mapPolyline: t3MapPolyline,
  };

  // ── 3. LES 8 APPAREILS DE VOIE INTELLIGENTS (4 TRONC T1/T2 + 4 RACCORDEMENTS T1/T3 & VIADUC ALPIN) ──
  const swT3AlpS = projectPointOnTrack(t3Outbound, -636, 95);
  const swT3AlpN = projectPointOnTrack(t3Inbound, -636, 0);
  const swT3AlpSampleS = sampleTrack(t3Outbound, swT3AlpS.s);

  const switches: TramSwitchSpec[] = [
    {
      id: 'sw-west-south',
      label: 'AIG. OUEST SUD (VERS OWL)',
      x: -224.5,
      z: TRACK_HALF_OFFSET,
      yaw: Math.PI / 2,
      kind: 'converging',
      primaryLineId: 'T1',
      secondaryLineId: 'T2',
      t1Direction: 'inbound',
      t1S: projectPointOnTrack(inbound, -224.5, TRACK_HALF_OFFSET).s,
      t2Direction: 'outbound',
      t2S: projectPointOnTrack(t2Outbound, -224.5, TRACK_HALF_OFFSET).s,
      divergeSign: 1,
      conflictGroup: 'trunk-z0-eastbound',
    },
    {
      id: 'sw-west-north',
      label: 'AIG. OUEST NORD (BIFURCATION)',
      x: -224.5,
      z: -TRACK_HALF_OFFSET,
      yaw: -Math.PI / 2,
      kind: 'diverging',
      primaryLineId: 'T1',
      secondaryLineId: 'T2',
      t1Direction: 'outbound',
      t1S: projectPointOnTrack(outbound, -224.5, -TRACK_HALF_OFFSET).s,
      t2Direction: 'inbound',
      t2S: projectPointOnTrack(t2Inbound, -224.5, -TRACK_HALF_OFFSET).s,
      divergeSign: -1,
      conflictGroup: 'trunk-z0-westbound',
    },
    {
      id: 'sw-east-south',
      label: 'AIG. EST SUD (BIFURCATION)',
      x: 224.5,
      z: TRACK_HALF_OFFSET,
      yaw: Math.PI / 2,
      kind: 'diverging',
      primaryLineId: 'T1',
      secondaryLineId: 'T2',
      t1Direction: 'inbound',
      t1S: projectPointOnTrack(inbound, 224.5, TRACK_HALF_OFFSET).s,
      t2Direction: 'outbound',
      t2S: projectPointOnTrack(t2Outbound, 224.5, TRACK_HALF_OFFSET).s,
      divergeSign: 1,
      conflictGroup: 'trunk-z0-eastbound',
    },
    {
      id: 'sw-east-north',
      label: 'AIG. EST NORD (VERS OWL)',
      x: 224.5,
      z: -TRACK_HALF_OFFSET,
      yaw: -Math.PI / 2,
      kind: 'converging',
      primaryLineId: 'T1',
      secondaryLineId: 'T2',
      t1Direction: 'outbound',
      t1S: projectPointOnTrack(outbound, 224.5, -TRACK_HALF_OFFSET).s,
      t2Direction: 'inbound',
      t2S: projectPointOnTrack(t2Inbound, 224.5, -TRACK_HALF_OFFSET).s,
      divergeSign: -1,
      conflictGroup: 'trunk-z0-westbound',
    },
    // Raccordement Nord T1 ↔ T3 (z = -360 : Voie Principale T1 prioritaire par défaut sur T3)
    {
      id: 'sw-t3-north-west',
      label: 'AIG. SYLVA OUEST (T1/T3)',
      x: -344,
      z: -360 + TRACK_HALF_OFFSET,
      yaw: Math.PI / 2,
      kind: 'converging',
      primaryLineId: 'T1',
      secondaryLineId: 'T3',
      t1Direction: 'outbound',
      t1S: projectPointOnTrack(outbound, -344, -360 + TRACK_HALF_OFFSET).s,
      t2Direction: 'outbound',
      t2S: projectPointOnTrack(t3Outbound, -344, -360 + TRACK_HALF_OFFSET).s,
      divergeSign: 1,
      conflictGroup: 'trunk-z360-outbound',
    },
    {
      id: 'sw-t3-north-east',
      label: 'AIG. SYLVA EST (BIF. LAC T3)',
      x: -136,
      z: -360 + TRACK_HALF_OFFSET,
      yaw: Math.PI / 2,
      kind: 'diverging',
      primaryLineId: 'T1',
      secondaryLineId: 'T3',
      t1Direction: 'outbound',
      t1S: projectPointOnTrack(outbound, -136, -360 + TRACK_HALF_OFFSET).s,
      t2Direction: 'outbound',
      t2S: projectPointOnTrack(t3Outbound, -136, -360 + TRACK_HALF_OFFSET).s,
      divergeSign: -1,
      conflictGroup: 'trunk-z360-outbound',
    },
    {
      id: 'sw-t3-north-east-in',
      label: 'AIG. LAC NORD (FUSION T3→T1)',
      x: -136,
      z: -360 - TRACK_HALF_OFFSET,
      yaw: -Math.PI / 2,
      kind: 'converging',
      primaryLineId: 'T1',
      secondaryLineId: 'T3',
      t1Direction: 'inbound',
      t1S: projectPointOnTrack(inbound, -136, -360 - TRACK_HALF_OFFSET).s,
      t2Direction: 'inbound',
      t2S: projectPointOnTrack(t3Inbound, -136, -360 - TRACK_HALF_OFFSET).s,
      divergeSign: 1,
      conflictGroup: 'trunk-z360-inbound',
    },
    // Section partagée exclusive sur le Viaduc Alpin de la Corniche Ouest (T3 Aller / Retour : 1 seule rame à la fois !)
    {
      id: 'sw-t3-alpine-viaduct',
      label: 'VIADUC ALPIN (SECTION PARTAGÉE)',
      x: swT3AlpSampleS.x,
      y: swT3AlpSampleS.y,
      z: swT3AlpSampleS.z,
      yaw: swT3AlpSampleS.yaw,
      kind: 'converging',
      primaryLineId: 'T3',
      secondaryLineId: 'T3',
      t1Direction: 'outbound',
      t1S: swT3AlpS.s,
      t2Direction: 'inbound',
      t2S: swT3AlpN.s,
      divergeSign: 1,
      sharedSectionId: 't3-alpine-viaduct',
    },
  ];

  const allStops = [...stops, ...t2Stops, ...t3Stops];
  const allDepots = [...depots, ...t2Depots, ...t3Depots];
  const allTracks: TramTrack[] = [
    outbound,
    inbound,
    t2Outbound,
    t2Inbound,
    t3Outbound,
    t3Inbound,
    ...allDepots.flatMap((dp) => dp.sidings.map((sd) => sd.track)),
  ];
  const speedSigns = buildSpeedSignsForLine('T1', outbound, inbound, allTracks, allStops, allDepots);
  const t2SpeedSigns = buildSpeedSignsForLine('T2', t2Outbound, t2Inbound, allTracks, allStops, allDepots);
  const t3SpeedSigns = buildSpeedSignsForLine('T3', t3Outbound, t3Inbound, allTracks, allStops, allDepots);
  t1Line.speedSigns = speedSigns;
  t2Line.speedSigns = t2SpeedSigns;
  t3Line.speedSigns = t3SpeedSigns;

  cachedNetwork = {
    outbound,
    inbound,
    stops,
    depots,
    crossings,
    speedSigns,
    mapPolyline,
    lines: { T1: t1Line, T2: t2Line, T3: t3Line },
    allStops,
    allDepots,
    allCrossings: [...crossings, ...t2Crossings],
    allSpeedSigns: [...speedSigns, ...t2SpeedSigns, ...t3SpeedSigns],
    switches,
  };
  return cachedNetwork;
}

/**
 * Retourne vrai si le point `(x, z)` empiète sur les voies tramway T1/T2, un quai de station
 * ou l'emprise d'une des quatre gares terminus (écarte voitures garées et mobilier).
 */
let cachedT3Points: readonly { x: number; z: number }[] | null = null;

export function isInTramCorridor(x: number, z: number, pad = 0.6): boolean {
  const net = getTramNetwork();
  // 1. Emprise des 5 gares terminus (halles + voies de dépôt T1, T2 & T3)
  for (const dp of net.allDepots) {
    if (Math.abs(x - dp.x) < dp.w / 2 + pad && Math.abs(z - dp.z) < dp.d / 2 + pad) {
      return true;
    }
  }
  // 2. Emprise des arrêts (y compris quais obliques tournés sur T3)
  for (const st of net.allStops) {
    for (const pl of st.platforms) {
      if (pl.rotY) {
        const cos = Math.cos(pl.rotY);
        const sin = Math.sin(pl.rotY);
        const dx = x - pl.x;
        const dz = z - pl.z;
        const lx = dx * cos - dz * sin;
        const lz = dx * sin + dz * cos;
        if (Math.abs(lx) < pl.w / 2 + pad && Math.abs(lz) < pl.d / 2 + pad) return true;
      } else if (Math.abs(x - pl.x) < pl.w / 2 + pad && Math.abs(z - pl.z) < pl.d / 2 + pad) {
        return true;
      }
    }
  }
  // 3. Emprise des corridors ferroviaires T1, T2 & T3 (demi-largeur 3,1 m)
  const halfTrackBand = TRACK_HALF_OFFSET + TRAM_WIDTH / 2 + 0.35 + pad;
  // Ligne T1
  if (Math.abs(z + 360) < halfTrackBand && x >= -465 && x <= 372) return true;
  if (Math.abs(x - 360) < halfTrackBand && z >= -372 && z <= 12) return true;
  if (Math.abs(z) < halfTrackBand && x >= -372 && x <= 372) return true;
  if (Math.abs(x + 360) < halfTrackBand && z >= -12 && z <= 252) return true;
  if (Math.abs(z - 240) < halfTrackBand && x >= -372 && x <= 465) return true;
  // Ligne T2 Express (hors tronc commun z=0 déjà couvert par T1)
  if (Math.abs(z + 240) < halfTrackBand && x >= -488 && x <= 465) return true;
  if (Math.abs(x + 480) < halfTrackBand && z >= -248 && z <= 368) return true;
  if (Math.abs(z - 360) < halfTrackBand && ((x >= -488 && x <= -232) || (x >= 232 && x <= 465))) return true;
  if (Math.abs(x + 240) < halfTrackBand && z >= -8 && z <= 368) return true;
  if (Math.abs(x - 240) < halfTrackBand && z >= -8 && z <= 368) return true;
  // Ligne T3 Rocade des 4 Biomes (périphérie & raccords)
  if (!cachedT3Points) {
    const pts: { x: number; z: number }[] = [];
    for (const tr of [net.lines.T3.outbound, net.lines.T3.inbound]) {
      for (const p of tr.points) {
        if (Math.abs(p.x) > 480 || Math.abs(p.z) > 480 || p.z < -360) pts.push({ x: p.x, z: p.z });
      }
    }
    cachedT3Points = pts;
  }
  if (Math.abs(x) > 465 || Math.abs(z) > 465) {
    const singleTrackPad = TRAM_WIDTH / 2 + 0.6 + pad;
    const padSq = singleTrackPad * singleTrackPad;
    for (const pt of cachedT3Points) {
      const dx = x - pt.x;
      const dz = z - pt.z;
      if (dx * dx + dz * dz < padSq) return true;
    }
  }
  return false;
}
