/**
 * ============================================================================
 * PLAN DIRECTEUR & GÉOMÉTRIE 3D DU RÉSEAU DE MÉTRO 100 % SOUTERRAIN (PUR TS)
 * ============================================================================
 *
 * Architecture métropolitaine réaliste, étanche et 100 % souterraine (ZÉRO import Three.js) :
 *  - Ligne M1 (Magenta #ec4899) : Transversale Est–Ouest à -9,5 m
 *    (Massif des Cimes ↔ Porte de Braise ↔ Grande Gare Centrale Owl ↔ Apex ↔ Forêt d'Émeraude) ;
 *  - Ligne M2 (Or #eab308) : Transversale Nord–Sud à -14,5 m (passe proprement 5 m sous M1/M3)
 *    (Grand Lac Boréal ↔ Stade Nord ↔ Grande Gare Centrale Owl ↔ Parc Sud · La Villa ↔ Grand Bio-Zoo) ;
 *  - Ligne M3 (Émeraude #10b981) : Grande Rocade Circulaire Urbaine à -9,5 m avec Ateliers Souterrains Braise
 *    et raccordements aiguillés vers M1 et M2 ;
 *  - Toutes les gares, stations et dépôts sont 100 % en sous-sol avec :
 *      • 2 à 4 bouches d'accès indépendantes en surface (les 6 pavillons historiques restent intacts) ;
 *      • Salle mezzanine intermédiaire (-4,2 m) avec escaliers doux (~23°) + escalators animés fonctionnels ;
 *      • Quais de 36 m équipés de portes palières vitrées automatiques (PSD) et panneaux LED temps réel ;
 *      • Couloirs de correspondance piétons entre lignes aux 5 pôles + accès piéton direct aux 3 dépôts ;
 *      • Colliders exacts et étanches (murs, plafonds, cages d'escaliers, marches, portes palières).
 */

import type { DistrictId, Prop, Vec2, Vec3 } from '../types.ts';
import { districtAt } from './districts.ts';
import {
  METRO_ENTRANCE_OPENING_HALF,
  type MetroCardinal,
  siteMetroEntrances,
} from './metro-entrance-siting.ts';
import type { RailSwitchSpec } from './rail-interlocking.ts';
import {
  classifyGradeSegment,
  registerGroundCutout,
  registerUndergroundFloorProvider,
  smoothElevationProfile,
  terrainHeightAt,
  waterLevelAt,
} from './terrain.ts';
import {
  projectPointOnTrack,
  sampleTrack,
  type TrackPoint,
  type TramDirection,
  type TramLineId,
  type TramTrack,
} from './tram-layout.ts';

export type MetroLineId = 'M1' | 'M2' | 'M3';

/**
 * Fournisseur de radier de tunnel, branché par `MetroSystem` une fois l'infrastructure
 * visuelle construite (les rectangles de tunnel vivent dans `metro-stations.ts`).
 */
export type MetroTunnelFloorProvider = (x: number, z: number, feetY?: number) => number | null;
export let metroTunnelFloorProvider: MetroTunnelFloorProvider | null = null;

export function setMetroTunnelFloorProvider(provider: MetroTunnelFloorProvider): void {
  metroTunnelFloorProvider = provider;
}

/** Gabarit réaliste d'une rame de métro 4 caisses articulées (31,2 m). */
export const METRO_LENGTH = 31.2;
export const METRO_WIDTH = 2.62;
export const METRO_FLOOR_Y = 0.96;
export const METRO_ROOF_Y = 3.45;
export const METRO_PLATFORM_LENGTH = 36.0;
export const METRO_HALL_LENGTH = 48.0;
export const METRO_PLATFORM_WIDTH = 4.0;
export const METRO_PLATFORM_HEIGHT = 0.94;
export const METRO_TRACK_SPACING = 3.8;
export const METRO_HALF_OFFSET = METRO_TRACK_SPACING / 2;
export const METRO_MEZZANINE_Y = -4.2;
export const METRO_LEVEL_UPPER = -9.5;
export const METRO_LEVEL_LOWER = -14.5;
export const METRO_PSD_OFFSET = METRO_HALF_OFFSET + METRO_WIDTH * 0.5 + 0.11; // 3.32 m depuis l'axe central

/**
 * Extrémité de quai (signe le long de l'axe station) ouverte sur un dépôt-tiroir conducteur.
 * Aucune paroi de bout de quai n'y est posée : le joueur rejoint les rames garées à pied.
 */
export const METRO_DEPOT_STATION_ENDS: Readonly<Record<string, -1 | 1>> = {
  'm1-cimes': -1,
  'm1-foret': 1,
  'm2-lac-boreal': -1,
  'm2-bio-zoo': 1,
  'm3-braise': 1,
  'm3-parc-villa': -1,
};

/** Marge (m) entre le seuil d'insertion dépôt → ligne et la butée physique de la voie de garage. */
export const METRO_DEPOT_EXIT_MARGIN = 1.0;

/**
 * Abscisse à partir de laquelle une rame de dépôt s'insère sur la ligne principale.
 * Elle précède la butée de `stepTramPhysics` (`length - METRO_LENGTH / 2`) : sinon la rame
 * est immobilisée à 0 km/h avant d'avoir atteint le seuil.
 */
export function metroDepotExitThreshold(sidingLength: number): number {
  return sidingLength - METRO_LENGTH * 0.5 - METRO_DEPOT_EXIT_MARGIN;
}

/** Abscisse sur la voie principale qui prolonge la position réelle de la rame (sans saut sur l'aiguille). */
export function metroDepotMergeMainS(mergeMainS: number, remainingOnSiding: number, mainLength: number): number {
  const margin = METRO_LENGTH * 0.5 + 0.5;
  return Math.min(mainLength - margin, Math.max(margin, mergeMainS - Math.max(0, remainingOnSiding)));
}

export interface MetroLineMeta {
  id: MetroLineId;
  name: string;
  shortName: string;
  colorHex: string;
  colorNum: number;
  outboundLabel: string;
  inboundLabel: string;
}

export const METRO_LINES: Readonly<Record<MetroLineId, MetroLineMeta>> = {
  M1: {
    id: 'M1',
    name: 'MÉTRO M1 · MONTAGNES — OWL — FORÊT',
    shortName: 'M1 EST-OUEST',
    colorHex: '#ec4899',
    colorNum: 0xec4899,
    outboundLabel: 'FORÊT D’ÉMERAUDE',
    inboundLabel: 'MASSIF DES CIMES',
  },
  M2: {
    id: 'M2',
    name: 'MÉTRO M2 · LAC BORÉAL — OWL — BIO-ZOO',
    shortName: 'M2 NORD-SUD',
    colorHex: '#eab308',
    colorNum: 0xeab308,
    outboundLabel: 'GRAND BIO-ZOO',
    inboundLabel: 'GRAND LAC BORÉAL',
  },
  M3: {
    id: 'M3',
    name: 'MÉTRO M3 · GRANDE ROCADE CIRCULAIRE',
    shortName: 'M3 ROCADE',
    colorHex: '#10b981',
    colorNum: 0x10b981,
    outboundLabel: 'ROCADE SENS HORAIRE',
    inboundLabel: 'ROCADE ANTI-HORAIRE',
  },
};

export interface MetroPortalCutout {
  stationId: string;
  x: number;
  z: number;
  w: number;
  d: number;
  floorY: number;
}

/** Volée d'escalier doux (~23°) + double escalator mécanique (montée & descente). */
export interface MetroStairFlightSpec {
  id: string;
  stationId: string;
  kind: 'surface_to_mezz' | 'mezz_to_platform';
  /** Point haut (départ) au centre de la volée. */
  topX: number;
  topY: number;
  topZ: number;
  /** Point bas (arrivée) au centre de la volée. */
  botX: number;
  botY: number;
  botZ: number;
  /** Direction horizontale unitaire vers le bas (`±1, 0` ou `0, ±1`). */
  dirX: number;
  dirZ: number;
  /** Largeur totale (gauche = escalier fixe, droite = double escalator). */
  width: number;
  steps: number;
  /** Est-ce que cette volée possède des escalators fonctionnels côté droit ? */
  hasEscalators: boolean;
}

/** Volume actif d'un escalator qui entraîne physiquement le joueur. */
export interface MetroEscalatorZone {
  id: string;
  stationId: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  /** Vecteur vitesse horizontal d'entraînement (m/s). */
  vx: number;
  vz: number;
  /** Sens (+1 = descente, -1 = montée) pour animer les marches visuelles. */
  directionSign: 1 | -1;
}

/** Bouche d'accès de surface reliée à la mezzanine de la station. */
export interface MetroEntranceSpec {
  id: string;
  label: string;
  /** Centre de l'édicule vitré au sommet de la trémie (surface). */
  x: number;
  y: number;
  z: number;
  /** Direction cardinale de descente vers la mezzanine (`N`, `S`, `E`, `W`). */
  cardinal: 'N' | 'S' | 'E' | 'W';
  /** Décalage le long de la face de mezzanine (x pour N/S, z pour E/W), choisi hors chaussée. */
  offset: number;
  dirX: number;
  dirZ: number;
  /** Volée associée surface → mezzanine. */
  flight: MetroStairFlightSpec;
  /** Découpe exacte dans le sol de surface. */
  cutout: MetroPortalCutout;
}

/** Couloir souterrain piéton reliant deux stations d'un pôle ou un quai terminus à son dépôt. */
export interface MetroCorridorSpec {
  id: string;
  stationId: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  floorY: number;
  width: number;
  height: number;
  label?: string;
  /** Couloir conducteur : côté laissé ouvert vers les voies (-1 par défaut). */
  openSide?: -1 | 1;
}

/** Façade vitrée de portes palières automatiques (PSD) d'un quai. */
export interface MetroPsdWallSpec {
  stationId: string;
  lineId: MetroLineId;
  direction: TramDirection;
  /** Centre du mur PSD le long du bord de quai. */
  x: number;
  y: number;
  z: number;
  axis: 'x' | 'z';
  length: number;
  /** Normale pointant du quai vers la voie. */
  faceX: number;
  faceZ: number;
  /** 6 baies d'ouverture synchronisées avec les 6 doubles portes de la rame 4 caisses. */
  doorCentersLocal: readonly number[];
  /** Boîtes de collision dynamiques associées aux baies ouvrantes (désactivables quand ouvertes). */
  doorColliderIndices: number[];
}

export interface MetroStationSpec {
  id: string;
  lineId: MetroLineId;
  lines: MetroLineId[];
  name: string;
  shortName: string;
  district: DistrictId;
  isHub: boolean;
  /** Toutes les stations de la refonte sont 100 % souterraines (`false`). */
  isElevated: boolean;
  isTerminus: boolean;
  x: number;
  y: number;
  z: number;
  axis: 'x' | 'z';
  /** Coordonnée de référence de la bouche principale (rétro-compatibilité). */
  portalX: number;
  portalY: number;
  portalZ: number;
  portalYaw: number;
  /** 2 à 4 bouches d'accès indépendantes en surface. */
  entrances: MetroEntranceSpec[];
  /** Salle mezzanine intermédiaire (-4,2 m) si portée par cette station (non dupliquée sur les hubs partagés). */
  hasMezzanine: boolean;
  mezzanineY: number;
  mezzanineHalfW: number;
  mezzanineHalfD: number;
  /** Volées d'escaliers internes mezzanine → quais. */
  internalFlights: MetroStairFlightSpec[];
  /** Couloirs piétons (correspondance ou accès dépôt conducteur). */
  corridors: MetroCorridorSpec[];
  /** Portes palières vitrées automatiques des 2 quais. */
  psdWalls: MetroPsdWallSpec[];
  outboundS: number;
  inboundS: number;
  platforms: {
    direction: TramDirection;
    x: number;
    y: number;
    z: number;
    w: number;
    d: number;
    waitPoint: Vec3;
    faceX: number;
    faceZ: number;
  }[];
  benches: { x: number; y: number; z: number; rotY: number; label: string }[];
}

export interface MetroDepotSpec {
  id: string;
  lineId: MetroLineId;
  name: string;
  district: DistrictId;
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  exitDirection: TramDirection;
  sidings: {
    id: string;
    label: string;
    track: TramTrack;
    parkS: number;
    bufferX: number;
    bufferY: number;
    bufferZ: number;
  }[];
}

export interface MetroLineData {
  id: MetroLineId;
  meta: MetroLineMeta;
  outbound: TramTrack;
  inbound: TramTrack;
  stations: MetroStationSpec[];
  depots: MetroDepotSpec[];
  mapPolyline: { x: number; z: number; elevated: boolean }[];
}

export interface MetroNetworkData {
  lines: Record<MetroLineId, MetroLineData>;
  allStations: MetroStationSpec[];
  allDepots: MetroDepotSpec[];
  switches: RailSwitchSpec[];
  portalCutouts: MetroPortalCutout[];
  escalators: MetroEscalatorZone[];
  psdWalls: MetroPsdWallSpec[];
  colliders: Prop[];
}

export interface RawMetroVertex {
  x: number;
  z: number;
  y: number;
  locked?: boolean;
}

// ── 3 LIGNES 100 % SOUTERRAINES (ZÉRO VIADUC AÉRIEN, TIROIRS AUX TERMINUS, STATIONS HORS COURBES) ──
export const M1_VERTICES: readonly RawMetroVertex[] = [
  { x: -618, z: 54, y: METRO_LEVEL_UPPER, locked: true }, // Tiroir Ouest Massif des Cimes
  { x: -564, z: 54, y: METRO_LEVEL_UPPER, locked: true }, // Terminus Massif des Cimes
  { x: -450, z: 54, y: METRO_LEVEL_UPPER, locked: true }, // Porte de Braise
  { x: -44, z: 54, y: METRO_LEVEL_UPPER, locked: true },  // Grande Gare Centrale Owl (corr. M2)
  { x: 300, z: 54, y: METRO_LEVEL_UPPER, locked: true },  // Apex · Cyber-Tours (corr. M3)
  { x: 588, z: 54, y: METRO_LEVEL_UPPER, locked: true },  // Terminus Forêt d'Émeraude
  { x: 638, z: 54, y: METRO_LEVEL_UPPER, locked: true },  // Tiroir Est Forêt d'Émeraude
];

export const M2_VERTICES: readonly RawMetroVertex[] = [
  { x: -44, z: -564, y: METRO_LEVEL_LOWER, locked: true }, // Tiroir Nord Grand Lac Boréal
  { x: -44, z: -508, y: METRO_LEVEL_LOWER, locked: true }, // Terminus souterrain Grand Lac Boréal
  { x: -44, z: -294, y: METRO_LEVEL_LOWER, locked: true }, // Stade Nord (corr. M3)
  { x: -44, z: 54, y: METRO_LEVEL_LOWER, locked: true },   // Grande Gare Centrale Owl N.2 (corr. M1)
  { x: -44, z: 182, y: METRO_LEVEL_LOWER, locked: true },  // Parc Sud · La Villa (corr. M3)
  { x: -44, z: 534, y: METRO_LEVEL_LOWER, locked: true },  // Terminus souterrain Grand Bio-Zoo
  { x: -44, z: 588, y: METRO_LEVEL_LOWER, locked: true },  // Tiroir Sud Grand Bio-Zoo
];

export const M3_VERTICES: readonly RawMetroVertex[] = [
  { x: -300, z: 238, y: METRO_LEVEL_UPPER, locked: true },  // Tiroir Sud Braise · Ateliers
  { x: -300, z: 182, y: METRO_LEVEL_UPPER, locked: true },  // Braise · Parvis Vulcain (rectiligne Z)
  { x: -300, z: -216, y: METRO_LEVEL_UPPER },
  { x: -358, z: -216, y: METRO_LEVEL_UPPER },
  { x: -358, z: -294, y: METRO_LEVEL_UPPER },                 // Virage NW achevé hors station Sylva
  { x: -300, z: -294, y: METRO_LEVEL_UPPER, locked: true }, // Sylva · Clairière de la Serre (rectiligne X)
  { x: -44, z: -294, y: METRO_LEVEL_UPPER, locked: true },  // Stade Nord (corr. M2)
  { x: 180, z: -294, y: METRO_LEVEL_UPPER, locked: true },  // Givremur · Esplanade Boréale
  { x: 300, z: -294, y: METRO_LEVEL_LOWER, locked: true },  // Descente vers niveau -14,5 m (sous M1 Apex)
  { x: 300, z: 54, y: METRO_LEVEL_LOWER, locked: true },    // Passage strict 5 m sous m1-apex
  { x: 300, z: 118, y: METRO_LEVEL_LOWER, locked: true },   // Apex Sud (corr. M1 par mezzanine -4,2 m)
  { x: 300, z: 302, y: METRO_LEVEL_LOWER, locked: true },
  { x: 180, z: 302, y: METRO_LEVEL_UPPER, locked: true },   // Port-Aigue · Place du Phare
  { x: 34, z: 302, y: METRO_LEVEL_UPPER },
  { x: 34, z: 182, y: METRO_LEVEL_UPPER },                   // Virage SE achevé hors station Parc-Villa
  { x: -44, z: 182, y: METRO_LEVEL_UPPER, locked: true },   // Parc Sud · La Villa (corr. M2, rectiligne X)
  { x: -108, z: 182, y: METRO_LEVEL_UPPER, locked: true },  // Tiroir Ouest Parc-Villa
];

/** Positions locales des 6 doubles portes de la rame métro 4 caisses (31,2 m). */
export const METRO_PSD_DOOR_CENTERS: readonly number[] = [-12.6, -7.8, -2.5, 2.5, 7.8, 12.6];

export function buildMetroTrack(
  id: string,
  lineId: MetroLineId,
  direction: TramDirection,
  verts: readonly RawMetroVertex[],
  offset: number,
  isDepot = false,
  mergeInto?: { lineId: TramLineId; direction: TramDirection; mainS: number }
): TramTrack {
  const shifted: { x: number; z: number; y: number; locked?: boolean }[] = [];
  for (let i = 0; i < verts.length; i++) {
    const prev = verts[Math.max(0, i - 1)];
    const cur = verts[i];
    const next = verts[Math.min(verts.length - 1, i + 1)];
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
    shifted.push({
      x: cur.x + (nx / nLen) * offset,
      z: cur.z + (nz / nLen) * offset,
      y: cur.y,
      locked: cur.locked,
    });
  }

  const dense: { x: number; z: number; y: number; locked?: boolean }[] = [];
  const pushSeg = (
    a: { x: number; z: number; y: number; locked?: boolean },
    b: { x: number; z: number; y: number; locked?: boolean },
    step = 4.0
  ) => {
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(dist / step));
    const start = dense.length === 0 ? 0 : 1;
    for (let k = start; k <= steps; k++) {
      const t = k / steps;
      dense.push({
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
        y: a.y + (b.y - a.y) * t,
        locked: (k === 0 && a.locked) || (k === steps && b.locked),
      });
    }
  };

  let cur = shifted[0];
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
      pushSeg(cur, b);
      cur = b;
      continue;
    }
    const r = Math.min(28, l1 * 0.34, l2 * 0.34);
    const p1 = { x: b.x - u1x * r, z: b.z - u1z * r, y: b.y, locked: b.locked };
    const p2 = { x: b.x + u2x * r, z: b.z + u2z * r, y: b.y, locked: b.locked };
    pushSeg(cur, p1);
    for (let k = 1; k <= 10; k++) {
      const t = k / 10;
      const omt = 1 - t;
      dense.push({
        x: omt * omt * p1.x + 2 * omt * t * b.x + t * t * p2.x,
        z: omt * omt * p1.z + 2 * omt * t * b.z + t * t * p2.z,
        y: omt * omt * p1.y + 2 * omt * t * b.y + t * t * p2.y,
      });
    }
    cur = p2;
  }
  pushSeg(cur, shifted[shifted.length - 1]);

  const n = dense.length;
  const sArr = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    sArr[i] = sArr[i - 1] + Math.hypot(dense[i].x - dense[i - 1].x, dense[i].z - dense[i - 1].z);
  }
  const smoothedY = smoothElevationProfile(
    dense.map((p, i) => ({ s: sArr[i], y: p.y, locked: p.locked })),
    0.055,
    14
  );

  const points: TrackPoint[] = [];
  for (let i = 0; i < n; i++) {
    const prev = dense[Math.max(0, i - 1)];
    const next = dense[Math.min(n - 1, i + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const yaw = Math.atan2(dx, dz);
    const prevI = Math.max(0, i - 1);
    const nextI = Math.min(n - 1, i + 1);
    const ds = Math.max(0.5, sArr[nextI] - sArr[prevI]);
    const pitch = Math.atan2(smoothedY[nextI] - smoothedY[prevI], ds);
    const ground = terrainHeightAt(dense[i].x, dense[i].z);
    const water = waterLevelAt(dense[i].x, dense[i].z);
    const gradeKind = classifyGradeSegment(smoothedY[i], ground, water);
    points.push({
      s: sArr[i],
      x: dense[i].x,
      y: smoothedY[i],
      z: dense[i].z,
      yaw,
      pitch,
      curvature: 0,
      speedLimitKmh: isDepot ? 20 : 65,
      gradeKind,
    });
  }

  for (let i = 1; i < n - 1; i++) {
    let dyaw = points[i + 1].yaw - points[i - 1].yaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    const ds = Math.max(0.5, points[i + 1].s - points[i - 1].s);
    const curv = Math.abs(dyaw / ds);
    points[i].curvature = curv;
    if (curv > 0.025) points[i].speedLimitKmh = Math.min(points[i].speedLimitKmh, 45);
  }

  return {
    id,
    lineId: lineId as unknown as TramLineId,
    direction,
    points,
    length: sArr[n - 1] ?? 0,
    mergeInto,
  };
}

let cachedMetroNetwork: MetroNetworkData | null = null;

/** Construit les marches physiques douces (~23°, zéro chevauchement) et les 2 zones escalators d'une volée. */
export function buildStairFlightPhysics(
  flight: MetroStairFlightSpec,
  district: DistrictId,
  colliders: Prop[],
  escalators: MetroEscalatorZone[]
): void {
  const dx = flight.botX - flight.topX;
  const dz = flight.botZ - flight.topZ;
  const dy = flight.botY - flight.topY;
  const horizLen = Math.hypot(dx, dz);
  const runPerStep = horizLen / flight.steps;
  const alongX = Math.abs(flight.dirX) > 0.5;
  const stepThick = 0.24;
  const stepRunBox = runPerStep + 0.08;

  // 1. Marches physiques exactes orientées dans l'axe de la volée (largeur = flight.width, profondeur = runPerStep)
  for (let k = 0; k <= flight.steps; k++) {
    const t = k / flight.steps;
    const sx = flight.topX + dx * t;
    const sz = flight.topZ + dz * t;
    const stepTop = flight.topY + dy * t;
    colliders.push({
      kind: 'stairs',
      x: sx,
      y: stepTop - stepThick,
      z: sz,
      w: alongX ? stepRunBox : flight.width,
      d: alongX ? flight.width : stepRunBox,
      h: stepThick,
      color: 0x6f7a82,
      topWalkable: true,
      collisionOnly: true,
      district,
    });
  }

  // 2. Parois latérales solides de la cage d'escalier (bornées à hauteur de garde-corps en surface pour ne créer aucun mur invisible au-dessus de la rue)
  const isSurfaceFlight = flight.kind === 'surface_to_mezz';
  const wallMinY = Math.min(flight.topY, flight.botY) - 0.35;
  const wallMaxY = isSurfaceFlight ? Math.max(flight.topY, flight.botY) + 1.05 : Math.max(flight.topY, flight.botY) + 3.1;
  const wallH = wallMaxY - wallMinY;
  const midX = (flight.topX + flight.botX) * 0.5;
  const midZ = (flight.topZ + flight.botZ) * 0.5;
  const sideOffset = flight.width * 0.5 + 0.22;
  const rx = -flight.dirZ;
  const rz = flight.dirX;
  for (const side of [-1, 1] as const) {
    colliders.push({
      kind: 'wall',
      x: midX + rx * side * sideOffset,
      y: wallMinY,
      z: midZ + rz * side * sideOffset,
      w: alongX ? horizLen : 0.44,
      d: alongX ? 0.44 : horizLen,
      h: wallH,
      color: 0x4b5560,
      collisionOnly: true,
      noVault: true,
      district,
    });
  }

  // 3. Double escalator mécanique côté droit (voie descendante + voie montante strictement isolées des bords et des paliers)
  if (flight.hasEscalators) {
    const escSpeed = 1.25; // m/s le long de la rampe (toujours inférieure à la marche 5 m/s -> jamais de « mur invisible »)
    const minX = Math.min(flight.topX, flight.botX) + (alongX ? 0.15 : 0);
    const maxX = Math.max(flight.topX, flight.botX) - (alongX ? 0.15 : 0);
    const minZ = Math.min(flight.topZ, flight.botZ) + (alongX ? 0 : 0.15);
    const maxZ = Math.max(flight.topZ, flight.botZ) - (alongX ? 0 : 0.15);
    const minY = Math.min(flight.topY, flight.botY) - 0.35;
    const maxY = Math.max(flight.topY, flight.botY) + 0.45;
    // Voie 1 (centre-droit) : descente vers la station ; Voie 2 (extrême-droit) : montée vers la surface
    const lanes: { latCenter: number; halfW: number; sign: 1 | -1 }[] = [
      { latCenter: flight.width * 0.13, halfW: flight.width * 0.095, sign: 1 },
      { latCenter: flight.width * 0.37, halfW: flight.width * 0.095, sign: -1 },
    ];
    for (const ln of lanes) {
      const cx = rx * ln.latCenter;
      const cz = rz * ln.latCenter;
      const hwX = alongX ? 0.2 : ln.halfW;
      const hwZ = alongX ? ln.halfW : 0.2;
      escalators.push({
        id: `${flight.id}-esc-${ln.sign > 0 ? 'down' : 'up'}`,
        stationId: flight.stationId,
        minX: minX + cx - hwX,
        maxX: maxX + cx + hwX,
        minY,
        maxY,
        minZ: minZ + cz - hwZ,
        maxZ: maxZ + cz + hwZ,
        vx: flight.dirX * escSpeed * ln.sign,
        vz: flight.dirZ * escSpeed * ln.sign,
        directionSign: ln.sign,
      });
    }
  }
}

export function getMetroTunnelFloorProvider(): MetroTunnelFloorProvider | null {
  return metroTunnelFloorProvider;
}

