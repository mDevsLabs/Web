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
type MetroTunnelFloorProvider = (x: number, z: number, feetY?: number) => number | null;
let metroTunnelFloorProvider: MetroTunnelFloorProvider | null = null;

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

interface RawMetroVertex {
  x: number;
  z: number;
  y: number;
  locked?: boolean;
}

// ── 3 LIGNES 100 % SOUTERRAINES (ZÉRO VIADUC AÉRIEN, TIROIRS AUX TERMINUS, STATIONS HORS COURBES) ──
const M1_VERTICES: readonly RawMetroVertex[] = [
  { x: -618, z: 54, y: METRO_LEVEL_UPPER, locked: true }, // Tiroir Ouest Massif des Cimes
  { x: -564, z: 54, y: METRO_LEVEL_UPPER, locked: true }, // Terminus Massif des Cimes
  { x: -450, z: 54, y: METRO_LEVEL_UPPER, locked: true }, // Porte de Braise
  { x: -44, z: 54, y: METRO_LEVEL_UPPER, locked: true },  // Grande Gare Centrale Owl (corr. M2)
  { x: 300, z: 54, y: METRO_LEVEL_UPPER, locked: true },  // Apex · Cyber-Tours (corr. M3)
  { x: 588, z: 54, y: METRO_LEVEL_UPPER, locked: true },  // Terminus Forêt d'Émeraude
  { x: 638, z: 54, y: METRO_LEVEL_UPPER, locked: true },  // Tiroir Est Forêt d'Émeraude
];

const M2_VERTICES: readonly RawMetroVertex[] = [
  { x: -44, z: -564, y: METRO_LEVEL_LOWER, locked: true }, // Tiroir Nord Grand Lac Boréal
  { x: -44, z: -508, y: METRO_LEVEL_LOWER, locked: true }, // Terminus souterrain Grand Lac Boréal
  { x: -44, z: -294, y: METRO_LEVEL_LOWER, locked: true }, // Stade Nord (corr. M3)
  { x: -44, z: 54, y: METRO_LEVEL_LOWER, locked: true },   // Grande Gare Centrale Owl N.2 (corr. M1)
  { x: -44, z: 182, y: METRO_LEVEL_LOWER, locked: true },  // Parc Sud · La Villa (corr. M3)
  { x: -44, z: 534, y: METRO_LEVEL_LOWER, locked: true },  // Terminus souterrain Grand Bio-Zoo
  { x: -44, z: 588, y: METRO_LEVEL_LOWER, locked: true },  // Tiroir Sud Grand Bio-Zoo
];

const M3_VERTICES: readonly RawMetroVertex[] = [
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
const METRO_PSD_DOOR_CENTERS: readonly number[] = [-12.6, -7.8, -2.5, 2.5, 7.8, 12.6];

function buildMetroTrack(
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

/** Retourne toutes les découpes de trémies métro (utilisé par le shader de sol de `chunk-streamer.ts`). */
export function getMetroPortalCutouts(): readonly MetroPortalCutout[] {
  return getMetroNetwork().portalCutouts;
}

/** Construit les marches physiques douces (~23°, zéro chevauchement) et les 2 zones escalators d'une volée. */
function buildStairFlightPhysics(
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

/** Construit et met en cache le réseau de métro 100 % souterrain complet (M1, M2, M3). */
export function getMetroNetwork(): MetroNetworkData {
  if (cachedMetroNetwork) return cachedMetroNetwork;

  const m1Out = buildMetroTrack('metro-m1-outbound', 'M1', 'outbound', M1_VERTICES, METRO_HALF_OFFSET);
  const m1In = buildMetroTrack('metro-m1-inbound', 'M1', 'inbound', [...M1_VERTICES].reverse(), METRO_HALF_OFFSET);
  const m2Out = buildMetroTrack('metro-m2-outbound', 'M2', 'outbound', M2_VERTICES, METRO_HALF_OFFSET);
  const m2In = buildMetroTrack('metro-m2-inbound', 'M2', 'inbound', [...M2_VERTICES].reverse(), METRO_HALF_OFFSET);
  const m3Out = buildMetroTrack('metro-m3-outbound', 'M3', 'outbound', M3_VERTICES, METRO_HALF_OFFSET);
  const m3In = buildMetroTrack('metro-m3-inbound', 'M3', 'inbound', [...M3_VERTICES].reverse(), METRO_HALF_OFFSET);

  interface RawStationDef {
    id: string;
    lineId: MetroLineId;
    lines: MetroLineId[];
    name: string;
    shortName: string;
    x: number;
    z: number;
    axis: 'x' | 'z';
    isHub: boolean;
    isTerminus: boolean;
    /** Directions cardinales des 2 à 4 bouches d'accès en surface (vide si la mezzanine est partagée avec la station primaire du même pôle). */
    entranceDirs: readonly ('N' | 'S' | 'E' | 'W')[];
    hasMezzanine: boolean;
  }

  const rawStations: readonly RawStationDef[] = [
    // ── LIGNE M1 (Est–Ouest, -9,5 m) ──
    { id: 'm1-cimes', lineId: 'M1', lines: ['M1'], name: 'MASSIF DES CIMES (DÉPÔT M1)', shortName: 'CIMES M1', x: -564, z: 54, axis: 'x', isHub: false, isTerminus: true, entranceDirs: ['N', 'S'], hasMezzanine: true },
    { id: 'm1-porte-braise', lineId: 'M1', lines: ['M1'], name: 'PORTE DE BRAISE', shortName: 'P. BRAISE', x: -450, z: 54, axis: 'x', isHub: false, isTerminus: false, entranceDirs: ['S', 'E'], hasMezzanine: true },
    { id: 'm1-owl-centre', lineId: 'M1', lines: ['M1', 'M2'], name: 'GRANDE GARE CENTRALE OWL', shortName: 'OWL CENTRALE', x: -44, z: 54, axis: 'x', isHub: true, isTerminus: false, entranceDirs: ['N', 'S', 'W', 'E'], hasMezzanine: true },
    { id: 'm1-apex', lineId: 'M1', lines: ['M1', 'M3'], name: 'APEX · CYBER-TOURS', shortName: 'APEX M1/M3', x: 300, z: 54, axis: 'x', isHub: true, isTerminus: false, entranceDirs: ['S', 'W', 'E'], hasMezzanine: true },
    { id: 'm1-foret', lineId: 'M1', lines: ['M1'], name: 'FORÊT D’ÉMERAUDE', shortName: 'FORÊT EST', x: 588, z: 54, axis: 'x', isHub: false, isTerminus: true, entranceDirs: ['N', 'S'], hasMezzanine: true },

    // ── LIGNE M2 (Nord–Sud, -14,5 m) ──
    { id: 'm2-lac-boreal', lineId: 'M2', lines: ['M2'], name: 'GRAND LAC BORÉAL (DÉPÔT M2)', shortName: 'LAC BORÉAL', x: -44, z: -508, axis: 'z', isHub: false, isTerminus: true, entranceDirs: ['W', 'E'], hasMezzanine: true },
    { id: 'm2-stade-nord', lineId: 'M2', lines: ['M2', 'M3'], name: 'STADE NORD · PARC BORÉAL', shortName: 'STADE NORD', x: -44, z: -294, axis: 'z', isHub: true, isTerminus: false, entranceDirs: [], hasMezzanine: false },
    { id: 'm2-owl-centre', lineId: 'M2', lines: ['M1', 'M2'], name: 'GRANDE GARE CENTRALE OWL (N.2)', shortName: 'OWL CENTRALE', x: -44, z: 54, axis: 'z', isHub: true, isTerminus: false, entranceDirs: [], hasMezzanine: false },
    { id: 'm2-parc-villa', lineId: 'M2', lines: ['M2', 'M3'], name: 'PARC SUD · LA VILLA', shortName: 'LA VILLA M2', x: -44, z: 182, axis: 'z', isHub: true, isTerminus: false, entranceDirs: [], hasMezzanine: false },
    { id: 'm2-bio-zoo', lineId: 'M2', lines: ['M2'], name: 'GRAND BIO-ZOO · PARVIS', shortName: 'BIO-ZOO M2', x: -44, z: 534, axis: 'z', isHub: false, isTerminus: true, entranceDirs: ['N', 'W'], hasMezzanine: true },

    // ── LIGNE M3 (Grande Rocade Circulaire Urbaine, -9,5 m) ──
    { id: 'm3-braise', lineId: 'M3', lines: ['M3'], name: 'BRAISE · ATELIERS VULCAIN', shortName: 'BRAISE M3', x: -300, z: 182, axis: 'z', isHub: false, isTerminus: true, entranceDirs: ['N', 'W', 'E'], hasMezzanine: true },
    { id: 'm3-sylva', lineId: 'M3', lines: ['M3'], name: 'SYLVA · CLAIRIÈRE DE LA SERRE', shortName: 'SYLVA M3', x: -300, z: -294, axis: 'x', isHub: false, isTerminus: false, entranceDirs: ['N', 'S'], hasMezzanine: true },
    { id: 'm3-stade-nord', lineId: 'M3', lines: ['M2', 'M3'], name: 'STADE NORD (CORR. M2)', shortName: 'STADE M3', x: -44, z: -294, axis: 'x', isHub: true, isTerminus: false, entranceDirs: ['N', 'S', 'W', 'E'], hasMezzanine: true },
    { id: 'm3-givremur', lineId: 'M3', lines: ['M3'], name: 'GIVREMUR · ESPLANADE BORÉALE', shortName: 'GIVREMUR M3', x: 180, z: -294, axis: 'x', isHub: false, isTerminus: false, entranceDirs: ['N', 'S'], hasMezzanine: true },
    { id: 'm3-apex', lineId: 'M3', lines: ['M1', 'M3'], name: 'APEX SUD (CORR. M1)', shortName: 'APEX M3', x: 300, z: 118, axis: 'z', isHub: true, isTerminus: false, entranceDirs: ['W', 'E'], hasMezzanine: true },
    { id: 'm3-port', lineId: 'M3', lines: ['M3'], name: 'PORT-AIGUE · PLACE DU PHARE', shortName: 'PORT-AIGUE M3', x: 180, z: 302, axis: 'x', isHub: false, isTerminus: false, entranceDirs: ['N', 'S'], hasMezzanine: true },
    { id: 'm3-parc-villa', lineId: 'M3', lines: ['M2', 'M3'], name: 'PARC SUD · LA VILLA (CORR. M2)', shortName: 'VILLA M3', x: -44, z: 182, axis: 'x', isHub: true, isTerminus: false, entranceDirs: ['N', 'S', 'W', 'E'], hasMezzanine: true },
  ];

  const tracksByLine: Record<MetroLineId, { out: TramTrack; inb: TramTrack }> = {
    M1: { out: m1Out, inb: m1In },
    M2: { out: m2Out, inb: m2In },
    M3: { out: m3Out, inb: m3In },
  };

  const allStations: MetroStationSpec[] = [];
  const portalCutouts: MetroPortalCutout[] = [];
  const escalators: MetroEscalatorZone[] = [];
  const psdWalls: MetroPsdWallSpec[] = [];
  const colliders: Prop[] = [];

  const MEZZ_HW = 11.6;
  const MEZZ_HD = 11.6;
  const SURFACE_STAIR_LEN = 10.2;

  for (const raw of rawStations) {
    const tr = tracksByLine[raw.lineId];
    const outProj = projectPointOnTrack(tr.out, raw.x, raw.z);
    const inProj = projectPointOnTrack(tr.inb, raw.x, raw.z);
    const outSmp = sampleTrack(tr.out, outProj.s);
    const inSmp = sampleTrack(tr.inb, inProj.s);
    const stationY = Math.round(((outSmp.y + inSmp.y) * 0.5) * 100) / 100;
    const isX = raw.axis === 'x';
    const dist = districtAt(raw.x, raw.z);
    const platCenterOff = METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH * 0.5; // 5.32 m depuis l'axe des voies

    // 1. Deux quais latéraux (48 m pour M1/M3, 62 m pour M2/m3-apex) + poches extérieures d'arrivée des escaliers
    const isDeep = stationY < -11.5;
    const hallLen = isDeep ? 62.0 : METRO_HALL_LENGTH;
    const stairStartU = MEZZ_HW;
    const stairEndU = isDeep ? 27.6 : 20.6;
    const stairSteps = isDeep ? 44 : 22;
    const stairLatDist = METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH + 2.33; // 9,65 m (en poche extérieure hors du quai principal !)
    const stairW = 3.2;
    const nicheOuterLat = stairLatDist + stairW * 0.5 + 0.44; // 11,69 m
    const platforms: MetroStationSpec['platforms'] = (['outbound', 'inbound'] as const).map((dir) => {
      const side = dir === 'outbound' ? 1 : -1;
      const px = isX ? raw.x : raw.x + side * platCenterOff;
      const pz = isX ? raw.z + side * platCenterOff : raw.z;
      const w = isX ? hallLen : METRO_PLATFORM_WIDTH;
      const d = isX ? METRO_PLATFORM_WIDTH : hallLen;
      const faceX = isX ? 0 : -side;
      const faceZ = isX ? -side : 0;
      return {
        direction: dir,
        x: Math.round(px * 100) / 100,
        y: stationY,
        z: Math.round(pz * 100) / 100,
        w,
        d,
        waitPoint: {
          x: Math.round((px + faceX * 0.65) * 100) / 100,
          y: stationY + METRO_PLATFORM_HEIGHT,
          z: Math.round((pz + faceZ * 0.65) * 100) / 100,
        },
        faceX,
        faceZ,
      };
    });

    // Bancs de quai assisables (2 bancs par quai côté mur arrière)
    const benches: MetroStationSpec['benches'] = [];
    for (const pl of platforms) {
      const rotY = Math.atan2(pl.faceX, pl.faceZ);
      for (const off of [-10.5, -2.5]) {
        benches.push({
          x: Math.round((pl.x - pl.faceX * 1.35 + (isX ? off : 0)) * 100) / 100,
          y: pl.y + METRO_PLATFORM_HEIGHT,
          z: Math.round((pl.z - pl.faceZ * 1.35 + (isX ? 0 : off)) * 100) / 100,
          rotY,
          label: `BANC QUAI MÉTRO · ${raw.shortName}`,
        });
      }
    }

    // Colliders marchables des 2 quais + dalle pleine de fond de station
    for (const pl of platforms) {
      colliders.push({
        kind: 'sidewalk',
        x: pl.x,
        y: pl.y,
        z: pl.z,
        w: pl.w,
        d: pl.d,
        h: METRO_PLATFORM_HEIGHT,
        color: 0x7b848a,
        topWalkable: true,
        collisionOnly: true,
        district: dist,
      });
    }

    const hallSpan = (METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH) * 2 + 0.6; // 15,24 m
    const hallW = isX ? hallLen + 1.0 : hallSpan;
    const hallD = isX ? hallSpan : hallLen + 1.0;
    const hallH = 4.6;
    colliders.push({
      kind: 'sidewalk',
      x: raw.x,
      y: stationY - 0.5,
      z: raw.z,
      w: hallW,
      d: hallD,
      h: 0.5,
      color: 0x3b4248,
      topWalkable: true,
      collisionOnly: true,
      district: dist,
    });

    // Murs périmétriques solides de la salle de station : collés au bord externe du quai (7,50 m -> [7,32..7,68], sans toucher les escaliers [8,05..11,25])
    const longWallStartU = -hallLen * 0.5 - 0.6;
    const longWallLen = stairEndU - longWallStartU;
    const longWallMidU = (longWallStartU + stairEndU) * 0.5;
    const longWallCenterLat = METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH + 0.18; // 7,50 m
    for (const side of [-1, 1] as const) {
      const wx = isX ? raw.x + longWallMidU : raw.x + side * longWallCenterLat;
      const wz = isX ? raw.z + side * longWallCenterLat : raw.z + longWallMidU;
      colliders.push({
        kind: 'wall',
        x: wx,
        y: stationY,
        z: wz,
        w: isX ? longWallLen : 0.36,
        d: isX ? 0.36 : longWallLen,
        h: hallH + 0.5,
        color: 0x4b5560,
        collisionOnly: true,
        noVault: true,
        district: dist,
      });

      // Niche extérieure de palier bas (`u ∈ [stairEndU .. +hallLen/2]`, `lat = side * (7,32 .. 11,1)`)
      const nicheLen = hallLen * 0.5 - stairEndU + 0.4;
      const nicheMidU = (stairEndU + hallLen * 0.5) * 0.5;
      const nicheLatSpan = nicheOuterLat - (METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH - 0.1);
      const nicheLatCenter = side * (METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH + nicheLatSpan * 0.5 - 0.1);
      colliders.push({
        kind: 'sidewalk',
        x: isX ? raw.x + nicheMidU : raw.x + nicheLatCenter,
        y: stationY,
        z: isX ? raw.z + nicheLatCenter : raw.z + nicheMidU,
        w: isX ? nicheLen : nicheLatSpan,
        d: isX ? nicheLatSpan : nicheLen,
        h: METRO_PLATFORM_HEIGHT,
        color: 0x7b848a,
        topWalkable: true,
        collisionOnly: true,
        district: dist,
      });
      // Mur extérieur + fond de niche
      colliders.push({
        kind: 'wall',
        x: isX ? raw.x + nicheMidU : raw.x + side * (nicheOuterLat + 0.22),
        y: stationY + METRO_PLATFORM_HEIGHT,
        z: isX ? raw.z + side * (nicheOuterLat + 0.22) : raw.z + nicheMidU,
        w: isX ? nicheLen + 0.6 : 0.44,
        d: isX ? 0.44 : nicheLen + 0.6,
        h: hallH - METRO_PLATFORM_HEIGHT + 0.4,
        color: 0x4b5560,
        collisionOnly: true,
        noVault: true,
        district: dist,
      });
      const backLatMid = side * (hallSpan * 0.5 + (nicheOuterLat - hallSpan * 0.5) * 0.5);
      const backLatSpan = nicheOuterLat - hallSpan * 0.5 + 0.6;
      colliders.push({
        kind: 'wall',
        x: isX ? raw.x + hallLen * 0.5 + 0.2 : raw.x + backLatMid,
        y: stationY + METRO_PLATFORM_HEIGHT,
        z: isX ? raw.z + backLatMid : raw.z + hallLen * 0.5 + 0.2,
        w: isX ? 0.48 : backLatSpan,
        d: isX ? backLatSpan : 0.48,
        h: hallH - METRO_PLATFORM_HEIGHT + 0.4,
        color: 0x4b5560,
        collisionOnly: true,
        noVault: true,
        district: dist,
      });
    }
    // Murs de bout de quai (bloquent la sortie dans le vide à chaque extrémité des quais sauf accès dépôt terminus !)
    for (const endSign of [-1, 1] as const) {
      if (METRO_DEPOT_STATION_ENDS[raw.id] === endSign) continue;
      for (const pl of platforms) {
        const ex = isX ? raw.x + endSign * (hallLen * 0.5 + 0.2) : pl.x;
        const ez = isX ? pl.z : raw.z + endSign * (hallLen * 0.5 + 0.2);
        colliders.push({
          kind: 'wall',
          x: ex,
          y: stationY + METRO_PLATFORM_HEIGHT,
          z: ez,
          w: isX ? 0.48 : METRO_PLATFORM_WIDTH + 0.6,
          d: isX ? METRO_PLATFORM_WIDTH + 0.6 : 0.48,
          h: hallH - METRO_PLATFORM_HEIGHT + 0.4,
          color: 0x4b5560,
          collisionOnly: true,
          noVault: true,
          district: dist,
        });
      }
    }

    // 2. Portes palières vitrées automatiques (PSD) le long de chaque quai :
    //    - Panneaux vitrés fixes solides entre les 6 baies de portes ;
    //    - 6 colliders dynamiques de portes coulissantes (solid: true par défaut, désactivés quand la rame ouvre ses portes !)
    const stationPsds: MetroPsdWallSpec[] = [];
    for (const pl of platforms) {
      const side = pl.direction === 'outbound' ? 1 : -1;
      const psdX = isX ? raw.x : raw.x + side * METRO_PSD_OFFSET;
      const psdZ = isX ? raw.z + side * METRO_PSD_OFFSET : raw.z;
      const doorHalf = 1.05; // baie de 2,1 m de large par double porte
      const doorColliderIndices: number[] = [];

      // Segments fixes entre -hallLen/2 et +hallLen/2 autour des 6 baies
      const gaps = METRO_PSD_DOOR_CENTERS.map((c) => [c - doorHalf, c + doorHalf] as const);
      let cursor = -hallLen * 0.5;
      for (const [g0, g1] of gaps) {
        if (g0 - cursor > 0.15) {
          const segLen = g0 - cursor;
          const segMid = (cursor + g0) * 0.5;
          colliders.push({
            kind: 'window_glass',
            x: isX ? raw.x + segMid : psdX,
            y: stationY + METRO_PLATFORM_HEIGHT,
            z: isX ? psdZ : raw.z + segMid,
            w: isX ? segLen : 0.16,
            d: isX ? 0.16 : segLen,
            h: 2.35,
            color: 0x9cd4eb,
            collisionOnly: true,
            noVault: true,
            district: dist,
          });
        }
        // Baie ouvrante dynamique (index stocké pour ouverture synchronisée par `MetroSystem`)
        const doorIdx = colliders.length;
        colliders.push({
          kind: 'window_glass',
          x: isX ? raw.x + (g0 + g1) * 0.5 : psdX,
          y: stationY + METRO_PLATFORM_HEIGHT,
          z: isX ? psdZ : raw.z + (g0 + g1) * 0.5,
          w: isX ? g1 - g0 : 0.16,
          d: isX ? 0.16 : g1 - g0,
          h: 2.35,
          color: 0x9cd4eb,
          solid: true,
          collisionOnly: true,
          noVault: true,
          district: dist,
        });
        doorColliderIndices.push(doorIdx);
        cursor = g1;
      }
      if (hallLen * 0.5 - cursor > 0.15) {
        const segLen = hallLen * 0.5 - cursor;
        const segMid = (cursor + hallLen * 0.5) * 0.5;
        colliders.push({
          kind: 'window_glass',
          x: isX ? raw.x + segMid : psdX,
          y: stationY + METRO_PLATFORM_HEIGHT,
          z: isX ? psdZ : raw.z + segMid,
          w: isX ? segLen : 0.16,
          d: isX ? 0.16 : segLen,
          h: 2.35,
          color: 0x9cd4eb,
          collisionOnly: true,
          noVault: true,
          district: dist,
        });
      }

      const psdSpec: MetroPsdWallSpec = {
        stationId: raw.id,
        lineId: raw.lineId,
        direction: pl.direction,
        x: psdX,
        y: stationY + METRO_PLATFORM_HEIGHT,
        z: psdZ,
        axis: raw.axis,
        length: hallLen,
        faceX: pl.faceX,
        faceZ: pl.faceZ,
        doorCentersLocal: METRO_PSD_DOOR_CENTERS,
        doorColliderIndices,
      };
      stationPsds.push(psdSpec);
      psdWalls.push(psdSpec);
    }

    // 3. Salle Mezzanine intermédiaire (-4,2 m) + 2 à 4 bouches d'accès indépendantes en surface
    const entrances: MetroEntranceSpec[] = [];
    if (raw.hasMezzanine) {
      // Plancher solide de la mezzanine (18 m × 18 m, top = METRO_MEZZANINE_Y = -4,2 m)
      colliders.push({
        kind: 'sidewalk',
        x: raw.x,
        y: METRO_MEZZANINE_Y - 0.35,
        z: raw.z,
        w: MEZZ_HW * 2,
        d: MEZZ_HD * 2,
        h: 0.35,
        color: 0x737d85,
        topWalkable: true,
        collisionOnly: true,
        district: dist,
      });

      // Détermine les côtés qui portent les descentes internes vers les quais (Est pour stations X, Sud pour stations Z ou hubs partagés M1/M3+M2)
      const hasEastPlatformStairs = isX;
      const hasSouthPlatformStairs = !isX || (raw.isHub && raw.id !== 'm1-apex');
      // Bouches implantées HORS chaussée (grille, rocade B3, tramway) : une trémie sous l'asphalte
      // provoquait transparence, chutes et collisions incohérentes. Ouvertures déjà prises réservées.
      const platformStairOpenings: (readonly [number, number])[] = [[-11.35, -7.6], [7.6, 11.35]];
      const reservedOpenings: Partial<Record<MetroCardinal, (readonly [number, number])[]>> = {};
      if (hasEastPlatformStairs) reservedOpenings.E = [...platformStairOpenings];
      if (hasSouthPlatformStairs) reservedOpenings.S = [...platformStairOpenings];
      if (raw.id === 'm1-apex') reservedOpenings.S = [...(reservedOpenings.S ?? []), [-2.7, 2.7]];
      if (raw.id === 'm3-apex') reservedOpenings.N = [...(reservedOpenings.N ?? []), [-2.7, 2.7]];
      const entranceSites = siteMetroEntrances({
        stationX: raw.x,
        stationZ: raw.z,
        mezzHalfW: MEZZ_HW,
        mezzHalfD: MEZZ_HD,
        stairLength: SURFACE_STAIR_LEN,
        stairWidths: [4.8, 3.6],
        preferred: raw.entranceDirs,
        reserved: reservedOpenings,
        axialFaces: isX ? ['E', 'W'] : ['N', 'S'],
        trackZoneHalfWidth: METRO_PSD_OFFSET,
      });
      const entranceOffsets = new Map(entranceSites.map((site) => [site.cardinal, site.offset] as const));

      // Construit les murs de mezzanine en laissant des ouvertures exactes pour chaque bouche (largeur ±2,55 autour de son décalage) et chaque descente quai (±5,47)
      const addMezzWallSide = (cardinal: 'N' | 'S' | 'E' | 'W') => {
        const isNS = cardinal === 'N' || cardinal === 'S';
        const sign = cardinal === 'S' || cardinal === 'E' ? 1 : -1;
        const halfSpan = isNS ? MEZZ_HW : MEZZ_HD;
        const wallH = 3.5;

        const openings: [number, number][] = [];
        const entOffset = entranceOffsets.get(cardinal);
        if (entOffset !== undefined) {
          openings.push([entOffset - METRO_ENTRANCE_OPENING_HALF, entOffset + METRO_ENTRANCE_OPENING_HALF]);
        }
        if ((cardinal === 'E' && hasEastPlatformStairs) || (cardinal === 'S' && hasSouthPlatformStairs)) {
          openings.push([-11.35, -7.95], [7.95, 11.35]);
        }
        // Couloir de correspondance Apex M1 ↔ M3 sur la face Sud
        if (raw.id === 'm1-apex' && cardinal === 'S') openings.push([-2.7, 2.7]);
        if (raw.id === 'm3-apex' && cardinal === 'N') openings.push([-2.7, 2.7]);

        openings.sort((a, b) => a[0] - b[0]);
        let cur = -halfSpan;
        for (const [o0, o1] of openings) {
          if (o0 - cur > 0.25) {
            const len = o0 - cur;
            const mid = (cur + o0) * 0.5;
            colliders.push({
              kind: 'wall',
              x: isNS ? raw.x + mid : raw.x + sign * (MEZZ_HW + 0.15),
              y: METRO_MEZZANINE_Y,
              z: isNS ? raw.z + sign * (MEZZ_HD + 0.15) : raw.z + mid,
              w: isNS ? len : 0.4,
              d: isNS ? 0.4 : len,
              h: wallH,
              color: 0x4b5560,
              collisionOnly: true,
              noVault: true,
              district: dist,
            });
          }
          cur = Math.max(cur, o1);
        }
        if (halfSpan - cur > 0.25) {
          const len = halfSpan - cur;
          const mid = (cur + halfSpan) * 0.5;
          colliders.push({
            kind: 'wall',
            x: isNS ? raw.x + mid : raw.x + sign * (MEZZ_HW + 0.15),
            y: METRO_MEZZANINE_Y,
            z: isNS ? raw.z + sign * (MEZZ_HD + 0.15) : raw.z + mid,
            w: isNS ? len : 0.4,
            d: isNS ? 0.4 : len,
            h: wallH,
            color: 0x4b5560,
            collisionOnly: true,
            noVault: true,
            district: dist,
          });
        }
      };
      addMezzWallSide('N');
      addMezzWallSide('S');
      addMezzWallSide('E');
      addMezzWallSide('W');

      // Construction des 2 à 4 bouches d'accès indépendantes (escalier doux 23° + double escalator vers la mezzanine)
      for (const { cardinal: card, offset: entOffset, width: entWidth } of entranceSites) {
        const dirX = card === 'W' ? 1 : card === 'E' ? -1 : 0; // pointe VERS le centre de la mezzanine (descente)
        const dirZ = card === 'N' ? 1 : card === 'S' ? -1 : 0;
        const botX = raw.x - dirX * MEZZ_HW + (card === 'N' || card === 'S' ? entOffset : 0);
        const botZ = raw.z - dirZ * MEZZ_HD + (card === 'E' || card === 'W' ? entOffset : 0);
        const topX = botX - dirX * SURFACE_STAIR_LEN;
        const topZ = botZ - dirZ * SURFACE_STAIR_LEN;
        const topY = Math.max(0, terrainHeightAt(topX, topZ));

        const flight: MetroStairFlightSpec = {
          id: `${raw.id}-ent-${card}`,
          stationId: raw.id,
          kind: 'surface_to_mezz',
          topX,
          topY,
          topZ,
          botX,
          botY: METRO_MEZZANINE_Y,
          botZ,
          dirX,
          dirZ,
          width: entWidth,
          steps: Math.max(22, Math.ceil(Math.abs(METRO_MEZZANINE_Y - topY) / 0.19)),
          hasEscalators: true,
        };
        buildStairFlightPhysics(flight, dist, colliders, escalators);

        const alongX = Math.abs(dirX) > 0.5;
        const cutMidX = (topX + botX) * 0.5;
        const cutMidZ = (topZ + botZ) * 0.5;
        const cutout: MetroPortalCutout = {
          stationId: `${raw.id}-${card}`,
          x: cutMidX,
          z: cutMidZ,
          w: alongX ? SURFACE_STAIR_LEN - 0.1 : entWidth + 0.1,
          d: alongX ? entWidth + 0.1 : SURFACE_STAIR_LEN - 0.1,
          floorY: METRO_MEZZANINE_Y,
        };
        portalCutouts.push(cutout);
        registerGroundCutout({
          id: `metro-cut-${raw.id}-${card}`,
          x: cutout.x,
          z: cutout.z,
          w: cutout.w,
          d: cutout.d,
        });

        const cardLabels: Record<'N' | 'S' | 'E' | 'W', string> = {
          N: 'ACCÈS NORD',
          S: 'ACCÈS SUD',
          E: 'ACCÈS EST',
          W: 'ACCÈS OUEST',
        };
        entrances.push({
          id: `${raw.id}-ent-${card}`,
          label: `${raw.shortName} · ${cardLabels[card]}`,
          x: topX,
          y: topY,
          z: topZ,
          cardinal: card,
          offset: entOffset,
          dirX,
          dirZ,
          flight,
          cutout,
        });
      }
    }

    // 4. Escaliers internes doux en poche extérieure (`latV = ±9,27 m`) : laissent 100 % des 4,0 m du quai libres de bout en bout !
    const internalFlights: MetroStairFlightSpec[] = [];

    for (const pl of platforms) {
      const side = pl.direction === 'outbound' ? 1 : -1;
      const latV = side * stairLatDist;
      const topX = isX ? raw.x + stairStartU : raw.x + latV;
      const topZ = isX ? raw.z + latV : raw.z + stairStartU;
      const botX = isX ? raw.x + stairEndU : raw.x + latV;
      const botZ = isX ? raw.z + latV : raw.z + stairEndU;
      const flight: MetroStairFlightSpec = {
        id: `${raw.id}-int-${pl.direction}`,
        stationId: raw.id,
        kind: 'mezz_to_platform',
        topX,
        topY: METRO_MEZZANINE_Y,
        topZ,
        botX,
        botY: stationY + METRO_PLATFORM_HEIGHT,
        botZ,
        dirX: isX ? 1 : 0,
        dirZ: isX ? 0 : 1,
        width: stairW,
        steps: stairSteps,
        hasEscalators: true,
      };
      buildStairFlightPhysics(flight, dist, colliders, escalators);
      internalFlights.push(flight);
    }

    // 5. Couloirs souterrains dédiés (correspondance Apex M1↔M3 + accès directs aux 3 dépôts conducteurs)
    const corridors: MetroCorridorSpec[] = [];
    if (raw.id === 'm1-apex') {
      corridors.push({
        id: 'corr-apex-m1-m3',
        stationId: raw.id,
        x0: 300,
        z0: 54 + MEZZ_HD - 0.5,
        x1: 300,
        z1: 118 - MEZZ_HD + 0.5,
        floorY: METRO_MEZZANINE_Y,
        width: 5.2,
        height: 3.4,
        label: 'CORRESPONDANCE M1 ↔ M3',
      });
    }
    if (raw.id === 'm1-cimes') {
      corridors.push({
        id: 'corr-depot-m1',
        stationId: raw.id,
        x0: -564 - METRO_HALL_LENGTH * 0.5,
        z0: 54 + 6.0,
        x1: -630,
        z1: 54 + 6.0,
        floorY: METRO_LEVEL_UPPER + METRO_PLATFORM_HEIGHT,
        width: 2.8,
        height: 3.8,
        label: 'ACCÈS CONDUCTEUR · ATELIERS M1',
      });
    }
    if (raw.id === 'm2-lac-boreal') {
      corridors.push({
        id: 'corr-depot-m2',
        stationId: raw.id,
        x0: -44 + 6.0,
        z0: -508 - hallLen * 0.5,
        x1: -44 + 6.0,
        z1: -584,
        floorY: METRO_LEVEL_LOWER + METRO_PLATFORM_HEIGHT,
        width: 2.8,
        height: 3.8,
        label: 'ACCÈS CONDUCTEUR · ATELIERS M2',
      });
    }
    if (raw.id === 'm3-braise') {
      corridors.push({
        id: 'corr-depot-m3',
        stationId: raw.id,
        x0: -300 + 6.0,
        z0: 182 + METRO_HALL_LENGTH * 0.5,
        x1: -300 + 6.0,
        z1: 260,
        floorY: METRO_LEVEL_UPPER + METRO_PLATFORM_HEIGHT,
        width: 2.8,
        height: 3.8,
        label: 'ACCÈS CONDUCTEUR · ATELIERS M3',
      });
    }

    if (raw.id === 'm1-foret') {
      corridors.push({
        id: 'corr-depot-m1-foret',
        stationId: raw.id,
        x0: 588 + METRO_HALL_LENGTH * 0.5,
        z0: 54 - 7.7,
        x1: 654,
        z1: 54 - 7.7,
        floorY: METRO_LEVEL_UPPER + METRO_PLATFORM_HEIGHT,
        width: 2.8,
        height: 3.8,
        label: 'ACCÈS CONDUCTEUR · TIROIR M1 FORÊT',
        openSide: 1,
      });
    }
    if (raw.id === 'm2-bio-zoo') {
      corridors.push({
        id: 'corr-depot-m2-zoo',
        stationId: raw.id,
        x0: -44 + 7.7,
        z0: 534 + hallLen * 0.5,
        x1: -44 + 7.7,
        z1: 610,
        floorY: METRO_LEVEL_LOWER + METRO_PLATFORM_HEIGHT,
        width: 2.8,
        height: 3.8,
        label: 'ACCÈS CONDUCTEUR · TIROIR M2 BIO-ZOO',
      });
    }
    if (raw.id === 'm3-parc-villa') {
      corridors.push({
        id: 'corr-depot-m3-villa',
        stationId: raw.id,
        x0: -44 - METRO_HALL_LENGTH * 0.5,
        z0: 182 + 7.7,
        x1: -112,
        z1: 182 + 7.7,
        floorY: METRO_LEVEL_UPPER + METRO_PLATFORM_HEIGHT,
        width: 2.8,
        height: 3.8,
        label: 'ACCÈS CONDUCTEUR · TIROIR M3 VILLA',
      });
    }

    // Colliders sol + murs latéraux de chaque couloir piéton
    for (const cor of corridors) {
      const lenX = Math.abs(cor.x1 - cor.x0);
      const lenZ = Math.abs(cor.z1 - cor.z0);
      const cx = (cor.x0 + cor.x1) * 0.5;
      const cz = (cor.z0 + cor.z1) * 0.5;
      const alongX = lenX >= lenZ;
      const w = alongX ? lenX + 2.0 : cor.width;
      const d = alongX ? cor.width : lenZ + 2.0;
      colliders.push({
        kind: 'sidewalk',
        x: cx,
        y: cor.floorY - 0.35,
        z: cz,
        w,
        d,
        h: 0.35,
        color: 0x6f7a82,
        topWalkable: true,
        collisionOnly: true,
        district: dist,
      });
      // Mur arrière du couloir (laisse le côté voies ouvert dans le dépôt pour monter en cabine !)
      const isDepotCorr = cor.id.startsWith('corr-depot-');
      for (const side of [-1, 1] as const) {
        if (isDepotCorr && side === (cor.openSide ?? -1)) continue;
        colliders.push({
          kind: 'wall',
          x: alongX ? cx : cx + side * (cor.width * 0.5 + 0.2),
          y: cor.floorY,
          z: alongX ? cz + side * (cor.width * 0.5 + 0.2) : cz,
          w: alongX ? lenX + 1.5 : 0.4,
          d: alongX ? 0.4 : lenZ + 1.5,
          h: cor.height,
          color: 0x4b5560,
          collisionOnly: true,
          noVault: true,
          district: dist,
        });
      }
    }

    const primaryEnt = entrances[0];
    const spec: MetroStationSpec = {
      id: raw.id,
      lineId: raw.lineId,
      lines: raw.lines,
      name: raw.name,
      shortName: raw.shortName,
      district: dist,
      isHub: raw.isHub,
      isElevated: false,
      isTerminus: raw.isTerminus,
      x: raw.x,
      y: stationY,
      z: raw.z,
      axis: raw.axis,
      portalX: primaryEnt ? primaryEnt.x : raw.x,
      portalY: primaryEnt ? primaryEnt.y : 0,
      portalZ: primaryEnt ? primaryEnt.z : raw.z,
      portalYaw: primaryEnt ? Math.atan2(primaryEnt.dirX, primaryEnt.dirZ) : 0,
      entrances,
      hasMezzanine: raw.hasMezzanine,
      mezzanineY: METRO_MEZZANINE_Y,
      mezzanineHalfW: MEZZ_HW,
      mezzanineHalfD: MEZZ_HD,
      internalFlights,
      corridors,
      psdWalls: stationPsds,
      outboundS: outProj.s,
      inboundS: inProj.s,
      platforms,
      benches,
    };
    allStations.push(spec);
  }

  // Enregistrement du plancher souterrain multi-niveaux (surface → mezzanine → quai M1/M3 → quai M2 → dépôts)
  registerUndergroundFloorProvider((x, z, feetY) => {
    // 1. Dans une trémie d'escalier ouverte (strictement à l'intérieur des marches) : le sol de surface est percé !
    for (const c of portalCutouts) {
      if (Math.abs(x - c.x) <= c.w * 0.5 - 0.12 && Math.abs(z - c.z) <= c.d * 0.5 - 0.12) {
        return c.floorY - 0.4;
      }
    }
    // 2. Sous terre (`feetY < -0.35`) : renvoie le plancher porteur immédiatement sous le joueur (mezzanine, quai M1/M3, quai M2 ou dépôt)
    if (feetY !== undefined && feetY < -0.35) {
      let bestBelow = -Infinity;
      let lowestMatched = Infinity;
      const offer = (fy: number) => {
        if (fy < lowestMatched) lowestMatched = fy;
        if (fy <= feetY + 0.55 && fy > bestBelow) bestBelow = fy;
      };

      for (const st of allStations) {
        const isX = st.axis === 'x';
        const stHallLen = st.y < -11.5 ? 62 : METRO_HALL_LENGTH;
        const hw = (isX ? stHallLen + 18 : 28) * 0.5;
        const hd = (isX ? 28 : stHallLen + 18) * 0.5;
        if (Math.abs(x - st.x) <= hw && Math.abs(z - st.z) <= hd) {
          offer(st.y);
          if (st.hasMezzanine && Math.abs(x - st.x) <= st.mezzanineHalfW + 1.5 && Math.abs(z - st.z) <= st.mezzanineHalfD + 1.5) {
            offer(st.mezzanineY);
          }
        }
        for (const cor of st.corridors) {
          const minX = Math.min(cor.x0, cor.x1) - cor.width;
          const maxX = Math.max(cor.x0, cor.x1) + cor.width;
          const minZ = Math.min(cor.z0, cor.z1) - cor.width;
          const maxZ = Math.max(cor.z0, cor.z1) + cor.width;
          if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
            offer(cor.floorY);
          }
        }
      }
      for (const dp of [...m1Depots, ...m2Depots, ...m3Depots]) {
        if (Math.abs(x - dp.x) <= dp.w * 0.5 + 2 && Math.abs(z - dp.z) <= dp.d * 0.5 + 2) {
          offer(dp.y);
        }
      }
      if (bestBelow > -Infinity) return bestBelow;
      if (lowestMatched < Infinity) return lowestMatched;
      // Hors station/dépôt : radier exact du tunnel (M1/M3 à -9,5 m, M2 à -14,5 m).
      // L'ancien retour -15,0 m faisait chuter le joueur de 5,5 m dans les tunnels M1/M3.
      const tunnel = metroTunnelFloorProvider?.(x, z, feetY);
      if (tunnel !== null && tunnel !== undefined) return tunnel;
      // Le fournisseur est branché : hors emprise connue, on laisse le sol de surface
      // décider (le joueur ne doit pas rester suspendu dans un vide arbitraire).
      if (metroTunnelFloorProvider) return null;
      return METRO_LEVEL_LOWER - 0.5;
    }
    return null;
  });

  // ── 3 GARES-DÉPÔTS 100 % SOUTERRAINS (M1 Cimes -9,5 m, M2 Lac Boréal -14,5 m, M3 Braise -9,5 m) ──
  const buildDepotTrack = (
    id: string,
    lineId: MetroLineId,
    dir: TramDirection,
    x0: number,
    z0: number,
    y0: number,
    x1: number,
    z1: number,
    main: TramTrack
  ): TramTrack => {
    const mainProj = projectPointOnTrack(main, x1, z1);
    const mainSmp = sampleTrack(main, mainProj.s);
    const axisZ = Math.abs(z1 - z0) >= Math.abs(x1 - x0);
    const midPt = axisZ
      ? { x: x0, z: (z0 + z1) * 0.5, y: (y0 + mainSmp.y) * 0.5 }
      : { x: (x0 + x1) * 0.5, z: z0, y: (y0 + mainSmp.y) * 0.5 };
    return buildMetroTrack(
      id,
      lineId,
      dir,
      [
        { x: x0, z: z0, y: y0, locked: true },
        midPt,
        { x: x1, z: z1, y: mainSmp.y, locked: true },
      ],
      0,
      true,
      { lineId: lineId as unknown as TramLineId, direction: dir, mainS: mainProj.s }
    );
  };

  const m1DepA = buildDepotTrack('metro-dep-m1-1', 'M1', 'outbound', -630, 51.0, METRO_LEVEL_UPPER, -592, 54 + METRO_HALF_OFFSET, m1Out);
  const m1DepB = buildDepotTrack('metro-dep-m1-2', 'M1', 'outbound', -630, 57.0, METRO_LEVEL_UPPER, -592, 54 + METRO_HALF_OFFSET, m1Out);
  const m2DepA = buildDepotTrack('metro-dep-m2-1', 'M2', 'outbound', -47.0, -584, METRO_LEVEL_LOWER, -44 - METRO_HALF_OFFSET, -542, m2Out);
  const m2DepB = buildDepotTrack('metro-dep-m2-2', 'M2', 'outbound', -41.0, -584, METRO_LEVEL_LOWER, -44 - METRO_HALF_OFFSET, -542, m2Out);
  const m3DepA = buildDepotTrack('metro-dep-m3-1', 'M3', 'outbound', -303.0, 260, METRO_LEVEL_UPPER, -300 + METRO_HALF_OFFSET, 210, m3Out);
  const m3DepB = buildDepotTrack('metro-dep-m3-2', 'M3', 'outbound', -297.0, 260, METRO_LEVEL_UPPER, -300 + METRO_HALF_OFFSET, 210, m3Out);

  const m1Depots: MetroDepotSpec[] = [
    {
      id: 'depot-metro-m1',
      lineId: 'M1',
      name: 'ATELIERS SOUTERRAINS M1 · CIMES',
      district: 'montagnes_ouest',
      x: -608,
      y: METRO_LEVEL_UPPER,
      z: 54,
      w: 58,
      d: 16,
      exitDirection: 'outbound',
      sidings: [
        { id: 'metro-dep-m1-1', label: 'VOIE M1-A · RAME M1-101', track: m1DepA, parkS: 16, bufferX: -631, bufferY: METRO_LEVEL_UPPER, bufferZ: 51.0 },
        { id: 'metro-dep-m1-2', label: 'VOIE M1-B · RAME M1-102', track: m1DepB, parkS: 16, bufferX: -631, bufferY: METRO_LEVEL_UPPER, bufferZ: 57.0 },
      ],
    },
  ];
  const m2Depots: MetroDepotSpec[] = [
    {
      id: 'depot-metro-m2',
      lineId: 'M2',
      name: 'ATELIERS SOUTERRAINS M2 · LAC BORÉAL',
      district: 'lac_nord',
      x: -44,
      y: METRO_LEVEL_LOWER,
      z: -562,
      w: 16,
      d: 58,
      exitDirection: 'outbound',
      sidings: [
        { id: 'metro-dep-m2-1', label: 'VOIE M2-A · RAME M2-101', track: m2DepA, parkS: 16, bufferX: -47.0, bufferY: METRO_LEVEL_LOWER, bufferZ: -585 },
        { id: 'metro-dep-m2-2', label: 'VOIE M2-B · RAME M2-102', track: m2DepB, parkS: 16, bufferX: -41.0, bufferY: METRO_LEVEL_LOWER, bufferZ: -585 },
      ],
    },
  ];
  const m3Depots: MetroDepotSpec[] = [
    {
      id: 'depot-metro-m3',
      lineId: 'M3',
      name: 'ATELIERS SOUTERRAINS M3 · BRAISE',
      district: 'braise',
      x: -300,
      y: METRO_LEVEL_UPPER,
      z: 236,
      w: 18,
      d: 58,
      exitDirection: 'outbound',
      sidings: [
        { id: 'metro-dep-m3-1', label: 'VOIE M3-A · RAME M3-101', track: m3DepA, parkS: 16, bufferX: -303.0, bufferY: METRO_LEVEL_UPPER, bufferZ: 261 },
        { id: 'metro-dep-m3-2', label: 'VOIE M3-B · RAME M3-102', track: m3DepB, parkS: 16, bufferX: -297.0, bufferY: METRO_LEVEL_UPPER, bufferZ: 261 },
      ],
    },
  ];

  // Tiroirs-garages des terminus opposés (Forêt M1, Bio-Zoo M2, Villa M3) : une rame pilotable
  // garée à CHAQUE terminus. Ils englobent l'arrière-gare, ce qui supprime aussi le mur sombre
  // de fond de tunnel visible depuis les quais. Sortie vers la voie RETOUR (`inbound`).
  const m1DepForet = buildDepotTrack('metro-dep-m1-3', 'M1', 'inbound', 654, 54 - 4.7, METRO_LEVEL_UPPER, 616, 54 - METRO_HALF_OFFSET, m1In);
  const m2DepZoo = buildDepotTrack('metro-dep-m2-3', 'M2', 'inbound', -44 + 4.7, 610, METRO_LEVEL_LOWER, -44 + METRO_HALF_OFFSET, 568, m2In);
  const m3DepVilla = buildDepotTrack('metro-dep-m3-3', 'M3', 'inbound', -112, 182 + 4.7, METRO_LEVEL_UPPER, -72, 182 + METRO_HALF_OFFSET, m3In);
  m1Depots.push({
    id: 'depot-metro-m1-foret',
    lineId: 'M1',
    name: 'TIROIR-GARAGE M1 · FORÊT D’ÉMERAUDE',
    district: districtAt(632, 54),
    x: 632,
    y: METRO_LEVEL_UPPER,
    z: 54,
    w: 58,
    d: 16,
    exitDirection: 'inbound',
    sidings: [
      { id: 'metro-dep-m1-3', label: 'VOIE M1-C · RAME M1-103', track: m1DepForet, parkS: 16, bufferX: 655, bufferY: METRO_LEVEL_UPPER, bufferZ: 54 - 4.7 },
    ],
  });
  m2Depots.push({
    id: 'depot-metro-m2-zoo',
    lineId: 'M2',
    name: 'TIROIR-GARAGE M2 · GRAND BIO-ZOO',
    district: districtAt(-44, 588),
    x: -44,
    y: METRO_LEVEL_LOWER,
    z: 588,
    w: 16,
    d: 58,
    exitDirection: 'inbound',
    sidings: [
      { id: 'metro-dep-m2-3', label: 'VOIE M2-C · RAME M2-103', track: m2DepZoo, parkS: 16, bufferX: -44 + 4.7, bufferY: METRO_LEVEL_LOWER, bufferZ: 611 },
    ],
  });
  m3Depots.push({
    id: 'depot-metro-m3-villa',
    lineId: 'M3',
    name: 'TIROIR-GARAGE M3 · PARC SUD LA VILLA',
    district: districtAt(-90, 182),
    x: -90,
    y: METRO_LEVEL_UPPER,
    z: 182,
    w: 58,
    d: 16,
    exitDirection: 'inbound',
    sidings: [
      { id: 'metro-dep-m3-3', label: 'VOIE M3-C · RAME M3-103', track: m3DepVilla, parkS: 16, bufferX: -113, bufferY: METRO_LEVEL_UPPER, bufferZ: 182 + 4.7 },
    ],
  });

  // Dalles solides sous les dépôts souterrains
  for (const dp of [...m1Depots, ...m2Depots, ...m3Depots]) {
    colliders.push({
      kind: 'sidewalk',
      x: dp.x,
      y: dp.y - 0.5,
      z: dp.z,
      w: dp.w + 4,
      d: dp.d + 4,
      h: 0.5,
      color: 0x3b4248,
      topWalkable: true,
      collisionOnly: true,
      district: dp.district,
    });
  }

  // ── 4 AIGUILLAGES INTELLIGENTS MÉTRO (M3 ↔ M1 & M3 ↔ M2) ──
  const switches: RailSwitchSpec[] = [
    {
      id: 'msw-apex-conv',
      label: 'AIG. APEX · FUSION M3 → M1',
      network: 'metro',
      kind: 'converging',
      x: 274,
      y: METRO_LEVEL_UPPER,
      z: 54 + METRO_HALF_OFFSET,
      yaw: Math.PI / 2,
      divergeSign: 1,
      primaryBranch: { lineId: 'M1', direction: 'outbound', s: projectPointOnTrack(m1Out, 274, 54 + METRO_HALF_OFFSET).s },
      secondaryBranch: { lineId: 'M3', direction: 'outbound', s: projectPointOnTrack(m3Out, 300, 32).s },
      sharedSectionId: 'metro-apex-junction',
      conflictGroup: 'metro-apex-group',
      holdDistance: 18,
    },
    {
      id: 'msw-apex-div',
      label: 'AIG. APEX · BIFURCATION M1 ↔ M3',
      network: 'metro',
      kind: 'diverging',
      x: 326,
      y: METRO_LEVEL_UPPER,
      z: 54 + METRO_HALF_OFFSET,
      yaw: Math.PI / 2,
      divergeSign: -1,
      primaryBranch: { lineId: 'M1', direction: 'outbound', s: projectPointOnTrack(m1Out, 326, 54 + METRO_HALF_OFFSET).s },
      secondaryBranch: { lineId: 'M3', direction: 'outbound', s: projectPointOnTrack(m3Out, 300, 82).s },
      conflictGroup: 'metro-apex-group',
      holdDistance: 18,
    },
    {
      id: 'msw-stade-conv',
      label: 'AIG. STADE · FUSION M3 → M2',
      network: 'metro',
      kind: 'converging',
      x: -44 + METRO_HALF_OFFSET,
      y: METRO_LEVEL_LOWER,
      z: -318,
      yaw: 0,
      divergeSign: 1,
      primaryBranch: { lineId: 'M2', direction: 'outbound', s: projectPointOnTrack(m2Out, -44 + METRO_HALF_OFFSET, -318).s },
      secondaryBranch: { lineId: 'M3', direction: 'outbound', s: projectPointOnTrack(m3Out, -68, -294).s },
      sharedSectionId: 'metro-stade-junction',
      conflictGroup: 'metro-stade-group',
      holdDistance: 18,
    },
    {
      id: 'msw-stade-div',
      label: 'AIG. STADE · BIFURCATION M2 ↔ M3',
      network: 'metro',
      kind: 'diverging',
      x: -44 + METRO_HALF_OFFSET,
      y: METRO_LEVEL_LOWER,
      z: -268,
      yaw: 0,
      divergeSign: -1,
      primaryBranch: { lineId: 'M2', direction: 'outbound', s: projectPointOnTrack(m2Out, -44 + METRO_HALF_OFFSET, -268).s },
      secondaryBranch: { lineId: 'M3', direction: 'outbound', s: projectPointOnTrack(m3Out, -18, -294).s },
      conflictGroup: 'metro-stade-group',
      holdDistance: 18,
    },
  ];

  const toMapPoly = (tr: TramTrack): { x: number; z: number; elevated: boolean }[] => {
    const out: { x: number; z: number; elevated: boolean }[] = [];
    for (let i = 0; i < tr.points.length; i += 3) {
      const p = tr.points[i];
      out.push({ x: p.x, z: p.z, elevated: false });
    }
    const last = tr.points[tr.points.length - 1];
    out.push({ x: last.x, z: last.z, elevated: false });
    return out;
  };

  const lines: Record<MetroLineId, MetroLineData> = {
    M1: {
      id: 'M1',
      meta: METRO_LINES.M1,
      outbound: m1Out,
      inbound: m1In,
      stations: allStations.filter((s) => s.lineId === 'M1'),
      depots: m1Depots,
      mapPolyline: toMapPoly(m1Out),
    },
    M2: {
      id: 'M2',
      meta: METRO_LINES.M2,
      outbound: m2Out,
      inbound: m2In,
      stations: allStations.filter((s) => s.lineId === 'M2'),
      depots: m2Depots,
      mapPolyline: toMapPoly(m2Out),
    },
    M3: {
      id: 'M3',
      meta: METRO_LINES.M3,
      outbound: m3Out,
      inbound: m3In,
      stations: allStations.filter((s) => s.lineId === 'M3'),
      depots: m3Depots,
      mapPolyline: toMapPoly(m3Out),
    },
  };

  cachedMetroNetwork = {
    lines,
    allStations,
    allDepots: [...m1Depots, ...m2Depots, ...m3Depots],
    switches,
    portalCutouts,
    escalators,
    psdWalls,
    colliders,
  };
  return cachedMetroNetwork;
}
