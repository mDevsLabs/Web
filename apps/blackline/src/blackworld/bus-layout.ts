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
const BUS_ROUNDABOUTS = [
  { x: 0, z: -120, outerRadius: 7.4, islandRadius: 2.35 },
  { x: 0, z: 0, outerRadius: 8.6, islandRadius: 3.15 },
  { x: 0, z: 120, outerRadius: 7.4, islandRadius: 2.35 },
] as const;

/** Sommets de l'axe central de la Ligne B1 (Bleu : Gare Nord → Bd x=0 → Gare SE → Corniche Est). */
const B1_VERTICES: readonly Vec2[] = [
  { x: 60, z: -480 },
  { x: 0, z: -480 },
  { x: 0, z: 480 },
  { x: 300, z: 480 },
  { x: 480, z: 480 },
  { x: 480, z: 0 },
];

/** Sommets de l'axe central de la Ligne B2 (Vert : Gare Nord → Sylva Ouest → Villa z=+120 → Est → Gare SE). */
const B2_VERTICES: readonly Vec2[] = [
  { x: 60, z: -480 },
  { x: -240, z: -480 },
  { x: -240, z: 120 },
  { x: 240, z: 120 },
  { x: 240, z: 480 },
  { x: 300, z: 480 },
];

/**
 * Axe panoramique 3D de la Ligne B3 (Violet Royal — Grand Tour des 4 Biomes) :
 * Gare Ouest Porte des Cimes (-522, -320) → Corniche Alpine & tunnels sous pistes de luge
 * → Lac Gelé → Bio-Zoo Sud → Forêt d'Émeraude & pont sur le Ruisseau → Lac Boréal Nord → retour.
 */
const B3_CENTERLINE_VERTICES: readonly Vec2[] = [
  { x: -522, z: -320 }, // Gare Routière Ouest · Porte des Cimes
  { x: -582, z: -248 }, // Montée douce Nord-Ouest
  { x: -655, z: -158 }, // Tunnel alpin sous la piste de luge Lynx
  { x: -684, z: -24 },  // Corniche Alpine Centrale (mi-altitude ~17 m)
  { x: -676, z: 128 },  // Tunnel alpin sous la piste de luge Blizzard
  { x: -626, z: 222 }, // Approche Lac Gelé d'Altitude (dégagée à l'Est de la voie T3)
  { x: -620, z: 248 }, // Halte Lac Gelé d'Altitude (13,5 m)
  { x: -578, z: 332 }, // Descente panoramique Sud-Ouest
  { x: -522, z: 446 },  // Raccordement Sud-Ouest
  { x: -518, z: 528 },  // Entrée Bio-Zoo Ouest
  { x: -340, z: 528 },  // Bio-Zoo · Savane & Banquise
  { x: 0, z: 528 },     // Grand Bio-Zoo · Parvis (correspondance M2 / T3)
  { x: 340, z: 528 },   // Bio-Zoo · Marais & Lagon
  { x: 544, z: 528 },   // Angle Sud-Est Forêt
  { x: 562, z: 340 },   // Lisière Forêt Sud
  { x: 586, z: 160 },   // Allée forestière Sud
  { x: 592, z: 0 },     // Forêt · Clairière des Gardes (correspondance M1 / T3)
  { x: 696, z: 22 },    // Pont routier bois/acier sur le Ruisseau d'Émeraude
  { x: 732, z: -42 },   // Belvédère de la Canopée (y ~ 3,8 m)
  { x: 682, z: -195 },  // Pont Nord sur le Ruisseau d'Émeraude
  { x: 576, z: -285 },  // Buvette & Clairière Nord
  { x: 534, z: -420 },  // Sortie Forêt Nord
  { x: 522, z: -514 },  // Entrée Promenade du Lac Boréal
  { x: 280, z: -514 },  // Lac Boréal · Pontons Est
  { x: 0, z: -514 },    // Grand Lac Boréal · Base Nautique (correspondance M2 / T3)
  { x: -280, z: -514 }, // Lac Boréal · Rive Nord-Ouest
  { x: -518, z: -514 }, // Angle Nord-Ouest
  { x: -522, z: -380 }, // Retour Gare Routière · Porte des Cimes
];

/** Construit une polyligne lissée (arcs tangents) pour la route périphérique B3 avec décalage latéral `laneOffset`. */
function buildFreewayPolyline(vertices: readonly Vec2[], laneOffset: number, cornerRadius = 22): Vec2[] {
  const shifted: Vec2[] = [];
  for (let i = 0; i < vertices.length; i++) {
    const prev = vertices[Math.max(0, i - 1)];
    const cur = vertices[i];
    const next = vertices[Math.min(vertices.length - 1, i + 1)];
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
    shifted.push({ x: cur.x + (nx / nLen) * laneOffset, z: cur.z + (nz / nLen) * laneOffset });
  }

  const pts: Vec2[] = [];
  const pushDense = (ax: number, az: number, bx: number, bz: number, step = 4.0) => {
    const dist = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(dist / step));
    const start = pts.length === 0 ? 0 : 1;
    for (let k = start; k <= n; k++) {
      const t = k / n;
      pts.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t });
    }
  };

  let prevX = shifted[0].x;
  let prevZ = shifted[0].z;
  for (let i = 1; i < shifted.length - 1; i++) {
    const a = shifted[i - 1];
    const b = shifted[i];
    const c = shifted[i + 1];
    const v1x = b.x - a.x;
    const v1z = b.z - a.z;
    const l1 = Math.hypot(v1x, v1z);
    const v2x = c.x - b.x;
    const v2z = c.z - b.z;
    const l2 = Math.hypot(v2x, v2z);
    if (l1 < 1 || l2 < 1) continue;
    const u1x = v1x / l1;
    const u1z = v1z / l1;
    const u2x = v2x / l2;
    const u2z = v2z / l2;
    const dot = Math.max(-1, Math.min(1, u1x * u2x + u1z * u2z));
    if (dot > 0.985) {
      pushDense(prevX, prevZ, b.x, b.z);
      prevX = b.x;
      prevZ = b.z;
      continue;
    }
    const r = Math.min(cornerRadius, l1 * 0.34, l2 * 0.34);
    const p1x = b.x - u1x * r;
    const p1z = b.z - u1z * r;
    const p2x = b.x + u2x * r;
    const p2z = b.z + u2z * r;
    pushDense(prevX, prevZ, p1x, p1z);
    const steps = 10;
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const omt = 1 - t;
      pts.push({
        x: omt * omt * p1x + 2 * omt * t * b.x + t * t * p2x,
        z: omt * omt * p1z + 2 * omt * t * b.z + t * t * p2z,
      });
    }
    prevX = p2x;
    prevZ = p2z;
  }
  const last = shifted[shifted.length - 1];
  pushDense(prevX, prevZ, last.x, last.z);
  return pts;
}

/** Calcule l'altitude cible d'un point de la Ligne B3 (pentes douces, ponts sur ruisseau, tunnels sous pistes de luge). */
function rawB3ElevationAt(x: number, z: number): { y: number; locked?: boolean; minY?: number; maxY?: number } {
  const ground = terrainHeightAt(x, z);
  // 1. Tunnels routiers sous les 2 pistes de luge du Massif des Cimes (≥ 5,2 m de couverture sous la neige !)
  if (x < -540 && Math.abs(z) < 260) {
    for (const tr of SLED_TRACKS) {
      const s = sampleSledTrackField(x, z, tr);
      if (s.dist < s.width * 0.5 + 14) {
        return { y: Math.max(4.5, s.trackY - 5.8), maxY: s.trackY - 5.0 };
      }
    }
    // Corniche alpine au-dessus du relief : la route suit le terrain + dégagement,
    // avec `minY` garantissant qu'elle ne s'enfouit jamais (viaduc/corniche, pas tunnel).
    return { y: ground + 1.5, minY: ground + 1.5 };
  }
  // 2. Ponts routiers sur le Ruisseau d'Émeraude (Forêt Est)
  if (x > 520 && Math.abs(z) < 460) {
    const dStream = Math.abs(x - forestStreamCenterX(z));
    if (dStream < 20) {
      return { y: Math.max(ground + 0.35, FOREST_STREAM_WATER_Y + 2.35), minY: FOREST_STREAM_WATER_Y + 2.1 };
    }
    return { y: Math.max(0.35, ground + 0.08) };
  }
  // 3. Esplanade Bio-Zoo Sud & Promenade du Lac Boréal Nord
  if (z > 505) return { y: 0.14 };
  if (z < -502) return { y: 0.22 };
  return { y: Math.max(0.05, ground + 0.06) };
}

/** Demi-largeur de chaussée alignée avec `city-layout.ts` (boulevards 20 m, axes tram 18 m, avenues 14 m). */
function busRoadHalfWidth(axisCoord: number): number {
  const rounded = Math.round(axisCoord);
  if (Math.abs(rounded) < 1) return 10.0;
  if (rounded === -360 || rounded === 360 || rounded === 240) return 9.0;
  return 7.0;
}

/** Calcule le décalage droit de la voie bus dédiée selon la chaussée élargie (hors tramway & hors parking). */
function laneOffsetForAxis(axisCoord: number): number {
  const halfW = busRoadHalfWidth(axisCoord);
  if (halfW >= 9.5) return 6.0;
  if (halfW >= 8.5) return 5.6;
  return 3.1;
}

/** Décale une polyligne orthogonale sur la voie de droite et arrondit les virages à 90°. */
function buildOffsetRoadPolyline(vertices: readonly Vec2[], baseCornerRadius = 9.5): Vec2[] {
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
    if (len < 1e-3) continue;
    const fx = dx / len;
    const fz = dz / len;
    // Normale droite en repère XZ (+X Est, +Z Sud) : (-fz, +fx)
    const rx = -fz;
    const rz = fx;
    const axisCoord = Math.abs(fx) > 0.5 ? a.z : a.x;
    const off = laneOffsetForAxis(axisCoord);
    segs.push({
      fx,
      fz,
      x0: a.x + rx * off,
      z0: a.z + rz * off,
      x1: b.x + rx * off,
      z1: b.z + rz * off,
    });
  }

  const corners: Vec2[] = [{ x: segs[0].x0, z: segs[0].z0 }];
  for (let i = 0; i < segs.length - 1; i++) {
    const s1 = segs[i];
    const s2 = segs[i + 1];
    const det = s1.fx * -s2.fz - s1.fz * -s2.fx;
    if (Math.abs(det) < 1e-4) {
      corners.push({ x: s1.x1, z: s1.z1 });
    } else {
      const rhsX = s2.x0 - s1.x0;
      const rhsZ = s2.z0 - s1.z0;
      const t = (rhsX * -s2.fz - rhsZ * -s2.fx) / det;
      corners.push({ x: s1.x0 + s1.fx * t, z: s1.z0 + s1.fz * t });
    }
  }
  corners.push({ x: segs[segs.length - 1].x1, z: segs[segs.length - 1].z1 });

  const pts: Vec2[] = [];
  const pushDense = (ax: number, az: number, bx: number, bz: number, step = 2.5) => {
    const dist = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(dist / step));
    const start = pts.length === 0 ? 0 : 1;
    for (let k = start; k <= n; k++) {
      const t = k / n;
      pts.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t });
    }
  };

  let prevX = corners[0].x;
  let prevZ = corners[0].z;

  for (let i = 1; i < corners.length - 1; i++) {
    const pPrev = corners[i - 1];
    const pCur = corners[i];
    const pNext = corners[i + 1];

    const v1x = pCur.x - pPrev.x;
    const v1z = pCur.z - pPrev.z;
    const l1 = Math.hypot(v1x, v1z);
    const u1x = v1x / l1;
    const u1z = v1z / l1;

    const v2x = pNext.x - pCur.x;
    const v2z = pNext.z - pCur.z;
    const l2 = Math.hypot(v2x, v2z);
    const u2x = v2x / l2;
    const u2z = v2z / l2;

    const cross = u1x * u2z - u1z * u2x;
    if (Math.abs(cross) < 0.1) {
      pushDense(prevX, prevZ, pCur.x, pCur.z);
      prevX = pCur.x;
      prevZ = pCur.z;
      continue;
    }

    const r = Math.min(baseCornerRadius, l1 * 0.42, l2 * 0.42);
    const t1x = pCur.x - u1x * r;
    const t1z = pCur.z - u1z * r;
    const t2x = pCur.x + u2x * r;
    const t2z = pCur.z + u2z * r;

    pushDense(prevX, prevZ, t1x, t1z);

    // Centre de l'arc tangent
    const turnSign = cross > 0 ? 1 : -1;
    const n1x = -u1z * turnSign;
    const n1z = u1x * turnSign;
    const cx = t1x + n1x * r;
    const cz = t1z + n1z * r;
    const a0 = Math.atan2(t1z - cz, t1x - cx);
    let a1 = Math.atan2(t2z - cz, t2x - cx);
    let da = a1 - a0;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    if (turnSign > 0 && da < 0) da += Math.PI * 2;
    if (turnSign < 0 && da > 0) da -= Math.PI * 2;
    a1 = a0 + da;

    const arcSteps = 14;
    for (let k = 1; k <= arcSteps; k++) {
      const a = a0 + (a1 - a0) * (k / arcSteps);
      pts.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r });
    }
    prevX = t2x;
    prevZ = t2z;
  }

  const last = corners[corners.length - 1];
  pushDense(prevX, prevZ, last.x, last.z);
  return pts;
}

/** Défléchit en douceur la trajectoire autour des îlots de ronds-points (enveloppe radiale C1 garantie >= minClear). */
function applyRoundaboutBypass(pts: Vec2[]): Vec2[] {
  return pts.map((p) => {
    let x = p.x;
    let z = p.z;
    for (const rb of BUS_ROUNDABOUTS) {
      const dx = x - rb.x;
      const dz = z - rb.z;
      const d = Math.hypot(dx, dz);
      const minClear = rb.islandRadius + 2.55;
      const influence = rb.outerRadius + 9.5;
      if (d < influence) {
        const ux = d > 1e-4 ? dx / d : 1;
        const uz = d > 1e-4 ? dz / d : 0;
        const t = d / influence;
        // f(d) = d + minClear*(1-t)^2 : strictement croissante, f(0)=minClear, tangente C1 en d=influence
        const finalR = d + minClear * (1 - t) * (1 - t);
        x = rb.x + ux * finalR;
        z = rb.z + uz * finalR;
      }
    }
    return { x, z };
  });
}

/** Retourne la limitation de vitesse routière urbaine (km/h) pour un bus à (x, z). */
export function busSpeedLimitAt(x: number, z: number): number {
  // Gares routières
  if (Math.abs(z + 480) < 18 && Math.abs(x - 60) < 36) return 20;
  if (Math.abs(z - 480) < 18 && Math.abs(x - 300) < 36) return 20;
  // Ronds-points
  for (const rb of BUS_ROUNDABOUTS) {
    if (Math.hypot(x - rb.x, z - rb.z) < rb.outerRadius + 16) return 25;
  }
  // Grands boulevards cardinaux
  if (Math.abs(x) < 9 || Math.abs(z) < 9) return 50;
  return 40;
}

function finalizeRoute(
  id: string,
  lineId: BusLineId,
  direction: BusDirection,
  rawPts: Vec2[],
  withTerrain3D = false
): BusRoute {
  const pts = withTerrain3D ? rawPts : applyRoundaboutBypass(rawPts);
  const out: BusRoutePoint[] = [];
  let accumS = 0;

  for (let i = 0; i < pts.length; i++) {
    if (i > 0) {
      accumS += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    }
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    const yaw = Math.atan2(tx, tz);
    out.push({
      s: accumS,
      x: pts[i].x,
      y: 0,
      z: pts[i].z,
      tx,
      tz,
      yaw,
      pitch: 0,
      curvature: 0,
      speedLimitKmh: busSpeedLimitAt(pts[i].x, pts[i].z),
      gradeKind: 'surface',
    });
  }

  if (withTerrain3D && out.length > 1) {
    const rawElevs = out.map((p) => {
      const r = rawB3ElevationAt(p.x, p.z);
      return { s: p.s, y: r.y, locked: r.locked, minY: r.minY, maxY: r.maxY };
    });
    const smoothedY = smoothElevationProfile(rawElevs, 0.085, 16);
    for (let i = 0; i < out.length; i++) {
      out[i].y = smoothedY[i];
      const ground = terrainHeightAt(out[i].x, out[i].z);
      const water = waterLevelAt(out[i].x, out[i].z);
      out[i].gradeKind = classifyGradeSegment(out[i].y, ground, water);
      if (out[i].gradeKind === 'tunnel' || out[i].gradeKind === 'viaduct') {
        out[i].speedLimitKmh = Math.min(out[i].speedLimitKmh, 35);
      }
    }
    // Le profil lissé peut passer 0,3–0,5 m sous le terrain dans un virage serré :
    // on remonte ces rares points non-tunnel au niveau du sol au lieu de les enterrer.
    for (let i = 0; i < out.length; i++) {
      const ground = terrainHeightAt(out[i].x, out[i].z);
      if (out[i].gradeKind !== 'tunnel' && out[i].y < ground - 0.2) {
        out[i].y = ground - 0.15;
        const water = waterLevelAt(out[i].x, out[i].z);
        out[i].gradeKind = classifyGradeSegment(out[i].y, ground, water);
      }
    }
    for (let i = 0; i < out.length; i++) {
      const a = out[Math.max(0, i - 1)];
      const b = out[Math.min(out.length - 1, i + 1)];
      const ds = Math.max(0.5, b.s - a.s);
      out[i].pitch = Math.atan2(b.y - a.y, ds);
    }
  }

  for (let i = 1; i < out.length - 1; i++) {
    let dyaw = out[i + 1].yaw - out[i - 1].yaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    const ds = Math.max(0.5, out[i + 1].s - out[i - 1].s);
    const curv = Math.abs(dyaw / ds);
    out[i].curvature = curv;
    if (curv > 0.04) {
      out[i].speedLimitKmh = Math.min(out[i].speedLimitKmh, 25);
    }
  }

  return {
    id,
    lineId,
    direction,
    points: out,
    length: accumS,
  };
}

/** Échantillonne précisément un itinéraire de bus à l'abscisse curviligne `s` (en mètres). */
export function sampleBusRoute(route: BusRoute, s: number): BusRoutePoint {
  const pts = route.points;
  if (s <= 0) return pts[0];
  if (s >= route.length) return pts[pts.length - 1];

  let lo = 0;
  let hi = pts.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  const span = Math.max(1e-5, b.s - a.s);
  const t = (s - a.s) / span;
  const txRaw = a.tx + (b.tx - a.tx) * t;
  const tzRaw = a.tz + (b.tz - a.tz) * t;
  const tLen = Math.hypot(txRaw, tzRaw) || 1;
  const tx = txRaw / tLen;
  const tz = tzRaw / tLen;

  return {
    s,
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    tx,
    tz,
    yaw: Math.atan2(tx, tz),
    pitch: a.pitch + (b.pitch - a.pitch) * t,
    curvature: a.curvature + (b.curvature - a.curvature) * t,
    speedLimitKmh: Math.min(a.speedLimitKmh, b.speedLimitKmh),
    gradeKind: t < 0.5 ? a.gradeKind : b.gradeKind,
  };
}

/** Projette un point monde `(x, z)` sur l'itinéraire le plus proche. */
export function projectPointOnBusRoute(
  route: BusRoute,
  x: number,
  z: number
): { s: number; dist: number; point: BusRoutePoint } {
  let bestIdx = 0;
  let bestD2 = Infinity;
  const pts = route.points;
  for (let i = 0; i < pts.length; i++) {
    const dx = pts[i].x - x;
    const dz = pts[i].z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestIdx = i;
    }
  }
  // Affinage local autour du sommet le plus proche
  let bestS = pts[bestIdx].s;
  let bestD = Math.sqrt(bestD2);
  for (const segStart of [bestIdx - 1, bestIdx]) {
    if (segStart < 0 || segStart >= pts.length - 1) continue;
    const a = pts[segStart];
    const b = pts[segStart + 1];
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const l2 = vx * vx + vz * vz;
    if (l2 < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / l2));
    const px = a.x + vx * t;
    const pz = a.z + vz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < bestD) {
      bestD = d;
      bestS = a.s + (b.s - a.s) * t;
    }
  }
  return { s: bestS, dist: bestD, point: sampleBusRoute(route, bestS) };
}

/** Définition des 16 arrêts intermédiaires + 2 Gares Routières (18 arrêts au total). */
interface RawBusStopDef {
  id: string;
  lineId: BusLineId;
  name: string;
  shortName: string;
  x: number;
  z: number;
  axis: 'x' | 'z';
  isStation: boolean;
  enemyCount: number;
  /** Décalage de quinconce entre le sens Aller et le sens Retour (évite tout pincement routier). */
  stagger?: number;
}

const RAW_BUS_STOPS: readonly RawBusStopDef[] = [
  // ── 2 Gares Routières (desservies par B1 & B2) ──
  {
    id: 'bus-gare-nord',
    lineId: 'B1',
    name: 'GARE ROUTIÈRE NORD · GIVREMUR',
    shortName: 'GARE NORD',
    x: 60,
    z: -480,
    axis: 'x',
    isStation: true,
    enemyCount: 1,
    stagger: 0,
  },
  {
    id: 'bus-gare-sud-est',
    lineId: 'B1',
    name: 'GARE ROUTIÈRE SUD-EST · FRONT DE MER',
    shortName: 'GARE SUD-EST',
    x: 300,
    z: 480,
    axis: 'x',
    isStation: true,
    enemyCount: 1,
    stagger: 0,
  },

  // ── 9 Arrêts intermédiaires Ligne B1 (Bleu — Grand Axe Nord-Sud & Corniche SE) ──
  {
    id: 'bus-b1-givremur-nord',
    lineId: 'B1',
    name: 'GIVREMUR · HAUTS DU NORD',
    shortName: 'HAUTS NORD',
    x: 0,
    z: -420,
    axis: 'z',
    isStation: false,
    enemyCount: 1,
  },
  {
    id: 'bus-b1-boreal',
    lineId: 'B1',
    name: 'BOULEVARD BORÉAL · NORD',
    shortName: 'BD BORÉAL',
    x: 0,
    z: -295,
    axis: 'z',
    isStation: false,
    enemyCount: 1,
  },
  {
    id: 'bus-b1-owl-nord',
    lineId: 'B1',
    name: 'OWL NORD · PALAIS CIVIQUE',
    shortName: 'OWL NORD',
    x: 0,
    z: -60,
    axis: 'z',
    isStation: false,
    enemyCount: 0,
  },
  {
    id: 'bus-b1-owl-sud',
    lineId: 'B1',
    name: 'OWL SUD · ESPLANADE',
    shortName: 'OWL SUD',
    x: 0,
    z: 60,
    axis: 'z',
    isStation: false,
    enemyCount: 0,
  },
  {
    id: 'bus-b1-port-nord',
    lineId: 'B1',
    name: 'PORT-AIGUE · BOULEVARD SUD',
    shortName: 'PORT NORD',
    x: 0,
    z: 180,
    axis: 'z',
    isStation: false,
    enemyCount: 1,
  },
  {
    id: 'bus-b1-port-sud',
    lineId: 'B1',
    name: 'PORT-AIGUE · CARREFOUR SUD',
    shortName: 'PORT SUD',
    x: 0,
    z: 420,
    axis: 'z',
    isStation: false,
    enemyCount: 2,
  },
  {
    id: 'bus-b1-riviera-sud',
    lineId: 'B1',
    name: 'FRONT DE MER · CLUB ARCADE',
    shortName: 'CLUB ARCADE',
    x: 420,
    z: 480,
    axis: 'x',
    isStation: false,
    enemyCount: 2,
  },
  {
    id: 'bus-b1-phare-est',
    lineId: 'B1',
    name: 'TOUR DU PHARE · CORNICHE',
    shortName: 'TOUR PHARE',
    x: 480,
    z: 300,
    axis: 'z',
    isStation: false,
    enemyCount: 1,
  },
  {
    id: 'bus-b1-apex-est',
    lineId: 'B1',
    name: 'APEX-EST · HÔTEL RIVIERA',
    shortName: 'APEX RIVIERA',
    x: 480,
    z: 60,
    axis: 'z',
    isStation: false,
    enemyCount: 1,
  },

  // ── 7 Arrêts intermédiaires Ligne B2 (Vert — Ceinture Ouest, Villa & Est) ──
  {
    id: 'bus-b2-sylva-haut',
    lineId: 'B2',
    name: 'SYLVA · HAUTS-BOIS',
    shortName: 'HAUTS-BOIS',
    x: -180,
    z: -480,
    axis: 'x',
    isStation: false,
    enemyCount: 1,
  },
  {
    id: 'bus-b2-sylva-cedres',
    lineId: 'B2',
    name: 'SYLVA · AVENUE DES CÈDRES',
    shortName: 'LES CÈDRES',
    x: -240,
    z: -300,
    axis: 'z',
    isStation: false,
    enemyCount: 1,
  },
  {
    id: 'bus-b2-sylva-parc',
    lineId: 'B2',
    name: 'SYLVA · JARDIN BOTANIQUE',
    shortName: 'BOTANIQUE',
    x: -240,
    z: -60,
    axis: 'z',
    isStation: false,
    enemyCount: 1,
  },
  {
    id: 'bus-b2-braise-centre',
    lineId: 'B2',
    name: 'BRAISE · AVENUE DES FORGES',
    shortName: 'LES FORGES',
    x: -180,
    z: 120,
    axis: 'x',
    isStation: false,
    enemyCount: 2,
  },
  {
    id: 'bus-b2-villa',
    lineId: 'B2',
    name: 'QUARTIER OWL · LA VILLA',
    shortName: 'LA VILLA',
    x: 56,
    z: 120,
    axis: 'x',
    isStation: false,
    enemyCount: 0,
    stagger: 9,
  },
  {
    id: 'bus-b2-apex-sud',
    lineId: 'B2',
    name: 'APEX-SUD · TECH CAMPUS',
    shortName: 'TECH CAMPUS',
    x: 180,
    z: 120,
    axis: 'x',
    isStation: false,
    enemyCount: 1,
  },
  {
    id: 'bus-b2-port-docks',
    lineId: 'B2',
    name: 'PORT-AIGUE · MARCHÉ & DOCKS',
    shortName: 'MARCHÉ DOCKS',
    x: 240,
    z: 300,
    axis: 'z',
    isStation: false,
    enemyCount: 2,
  },
  // ── LIGNE B3 (Violet Royal — Grand Tour des 4 Biomes : Montagnes, Bio-Zoo, Forêt, Lac) ──
  {
    id: 'bus-gare-ouest',
    lineId: 'B3',
    name: 'GARE ROUTIÈRE · PORTE DES CIMES',
    shortName: 'PORTE CIMES',
    x: -536,
    z: -296,
    axis: 'z',
    isStation: true,
    enemyCount: 0,
  },
  {
    id: 'bus-b3-corniche',
    lineId: 'B3',
    name: 'CORNICHE ALPINE · BELVÉDÈRE',
    shortName: 'CORNICHE ALP.',
    x: -684,
    z: -24,
    axis: 'z',
    isStation: false,
    enemyCount: 0,
  },
  {
    id: 'bus-b3-lac-gele',
    lineId: 'B3',
    name: 'MASSIF DES CIMES · LAC GELÉ',
    shortName: 'LAC GELÉ',
    x: -620,
    z: 248,
    axis: 'z',
    isStation: false,
    enemyCount: 0,
  },
  {
    id: 'bus-b3-zoo-savane',
    lineId: 'B3',
    name: 'BIO-ZOO OUEST · SAVANE',
    shortName: 'ZOO SAVANE',
    x: -340,
    z: 528,
    axis: 'x',
    isStation: false,
    enemyCount: 0,
  },
  {
    id: 'bus-b3-zoo-parvis',
    lineId: 'B3',
    name: 'GRAND BIO-ZOO · PARVIS (M2/T3)',
    shortName: 'BIO-ZOO PARVIS',
    x: -12,
    z: 528,
    axis: 'x',
    isStation: false,
    enemyCount: 0,
  },
  {
    id: 'bus-b3-zoo-lagon',
    lineId: 'B3',
    name: 'BIO-ZOO EST · MARAIS & LAGON',
    shortName: 'ZOO LAGON',
    x: 340,
    z: 528,
    axis: 'x',
    isStation: false,
    enemyCount: 0,
  },
  {
    id: 'bus-b3-foret-gardes',
    lineId: 'B3',
    name: 'FORÊT · CLAIRIÈRE DES GARDES (M1/T3)',
    shortName: 'CLAIRIÈRE EST',
    x: 592,
    z: -32,
    axis: 'z',
    isStation: false,
    enemyCount: 0,
  },
  {
    id: 'bus-b3-foret-belvedere',
    lineId: 'B3',
    name: 'FORÊT · BELVÉDÈRE CANOPÉE',
    shortName: 'BELVÉDÈRE EST',
    x: 732,
    z: -42,
    axis: 'z',
    isStation: false,
    enemyCount: 0,
  },
  {
    id: 'bus-b3-foret-buvette',
    lineId: 'B3',
    name: 'FORÊT NORD · BUVETTE CLAIRIÈRE',
    shortName: 'FORÊT NORD',
    x: 576,
    z: -285,
    axis: 'z',
    isStation: false,
    enemyCount: 0,
  },
  {
    id: 'bus-b3-lac-est',
    lineId: 'B3',
    name: 'LAC BORÉAL · PONTONS EST',
    shortName: 'PONTONS EST',
    x: 280,
    z: -514,
    axis: 'x',
    isStation: false,
    enemyCount: 0,
  },
  {
    id: 'bus-b3-lac-base',
    lineId: 'B3',
    name: 'GRAND LAC BORÉAL · BASE (M2/T3)',
    shortName: 'LAC BORÉAL',
    x: -12,
    z: -514,
    axis: 'x',
    isStation: false,
    enemyCount: 0,
  },
  {
    id: 'bus-b3-lac-ouest',
    lineId: 'B3',
    name: 'LAC BORÉAL · RIVE NORD-OUEST',
    shortName: 'RIVE NORD-O.',
    x: -280,
    z: -514,
    axis: 'x',
    isStation: false,
    enemyCount: 0,
  },
];

let cachedBusNetwork: BusNetworkData | null = null;

/** Construit et met en cache le réseau complet des 3 lignes de bus B1, B2 & B3 (3D). */
export function getBusNetwork(): BusNetworkData {
  if (cachedBusNetwork) return cachedBusNetwork;

  const b1Out = finalizeRoute('bus-B1-outbound', 'B1', 'outbound', buildOffsetRoadPolyline(B1_VERTICES));
  const b1In = finalizeRoute('bus-B1-inbound', 'B1', 'inbound', buildOffsetRoadPolyline([...B1_VERTICES].reverse()));
  const b2Out = finalizeRoute('bus-B2-outbound', 'B2', 'outbound', buildOffsetRoadPolyline(B2_VERTICES));
  const b2In = finalizeRoute('bus-B2-inbound', 'B2', 'inbound', buildOffsetRoadPolyline([...B2_VERTICES].reverse()));
  const b3Center = finalizeRoute('bus-B3-center', 'B3', 'outbound', buildFreewayPolyline(B3_CENTERLINE_VERTICES, 0, 22), true);
  const b3Out = finalizeRoute('bus-B3-outbound', 'B3', 'outbound', buildFreewayPolyline(B3_CENTERLINE_VERTICES, 2.35, 22), true);
  const b3In = finalizeRoute('bus-B3-inbound', 'B3', 'inbound', buildFreewayPolyline([...B3_CENTERLINE_VERTICES].reverse(), 2.35, 22), true);

  const routes: Record<`${BusLineId}_${BusDirection}`, BusRoute> = {
    B1_outbound: b1Out,
    B1_inbound: b1In,
    B2_outbound: b2Out,
    B2_inbound: b2In,
    B3_outbound: b3Out,
    B3_inbound: b3In,
  };

  // Segments routiers 3D aménagés pour la Ligne B3 hors ville (asphalte, viaducs, ponts, tunnels)
  const roadSegments3D: BusRoadSegment3D[] = [];
  const cPts = b3Center.points;
  for (let i = 0; i < cPts.length - 1; i++) {
    const a = cPts[i];
    const b = cPts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const hLen = Math.hypot(dx, dz);
    if (hLen < 0.2) continue;
    roadSegments3D.push({
      x0: a.x,
      y0: a.y,
      z0: a.z,
      x1: b.x,
      y1: b.y,
      z1: b.z,
      mx: (a.x + b.x) * 0.5,
      my: (a.y + b.y) * 0.5,
      mz: (a.z + b.z) * 0.5,
      len: Math.hypot(hLen, dy),
      yaw: Math.atan2(dx, dz),
      pitch: Math.atan2(dy, hLen),
      width: 9.4,
      gradeKind: a.gradeKind,
    });
  }

  // Enregistre le tablier 3D de la route B3 afin que les véhicules/bus/piétons roulent proprement sur les viaducs & ponts
  registerTransitRoadDeck((x, z) => {
    if (Math.abs(x) <= 496 && Math.abs(z) <= 496) return null;
    const proj = projectPointOnBusRoute(b3Center, x, z);
    if (proj.dist <= 5.4 && proj.point.gradeKind !== 'tunnel') {
      return proj.point.y;
    }
    return null;
  });

  // Découpes de terrain aux entrées/sorties des tunnels routiers alpins B3.
  // Même correction que T3 : le bord extérieur de la boîte est le plan du
  // portail, jamais le milieu de l'approche plate.
  let b3CutIdx = 0;
  for (let i = 1; i < cPts.length - 1; i++) {
    const prev = cPts[i - 1];
    const cur = cPts[i];
    const entree = prev.gradeKind !== 'tunnel' && cur.gradeKind === 'tunnel';
    const sortie = prev.gradeKind === 'tunnel' && cur.gradeKind !== 'tunnel';
    if (!entree && !sortie) continue;
    const cutout = tunnelPortalCutout({
      crown: 6.5,
      depth: 11.5,
      samples: [...b3Out.points, ...b3In.points],
      surface: entree ? prev : cur,
      tunnel: entree ? cur : prev,
      width: 11.5,
    });
    if (cutout) {
      registerGroundCutout({
        ...cutout,
        id: `b3-tunnel-portal-${b3CutIdx++}`,
      });
    }
  }

  const westStationY = 0.6; // Calé exactement sur l'esplanade terrassée `pad-b3-porte-cimes`

  // Construction des 3 Gares Routières complètes (Nord, Sud-Est & Ouest Porte des Cimes)
  const stations: BusStationSpec[] = [
    {
      id: 'station-nord',
      stopId: 'bus-gare-nord',
      name: 'GARE ROUTIÈRE NORD',
      shortName: 'GARE NORD',
      district: districtAt(60, -488),
      x: 60,
      y: 0,
      z: -491.5,
      w: 56,
      d: 13,
      roadDirZ: 1,
      bays: [
        {
          id: 'bay-nord-b1',
          lineId: 'B1',
          label: 'QUAI 1 · BUS B1-101',
          x: 46,
          y: 0,
          z: -488.6,
          yaw: -Math.PI / 2, // Prêt à sortir vers l'Ouest (x = 0)
          exitDirection: 'outbound',
        },
        {
          id: 'bay-nord-b2',
          lineId: 'B2',
          label: 'QUAI 2 · BUS B2-201',
          x: 74,
          y: 0,
          z: -488.6,
          yaw: -Math.PI / 2, // Prêt à sortir vers l'Ouest (Sylva)
          exitDirection: 'outbound',
        },
      ],
    },
    {
      id: 'station-sud-est',
      stopId: 'bus-gare-sud-est',
      name: 'GARE ROUTIÈRE SUD-EST',
      shortName: 'GARE SUD-EST',
      district: districtAt(300, 488),
      x: 300,
      y: 0,
      z: 491.5,
      w: 56,
      d: 13,
      roadDirZ: -1,
      bays: [
        {
          id: 'bay-se-b1',
          lineId: 'B1',
          label: 'QUAI 1 · BUS B1-102',
          x: 286,
          y: 0,
          z: 488.6,
          yaw: -Math.PI / 2, // Prêt à repartir vers x = 0 / Nord
          exitDirection: 'inbound',
        },
        {
          id: 'bay-se-b2',
          lineId: 'B2',
          label: 'QUAI 2 · BUS B2-202',
          x: 314,
          y: 0,
          z: 488.6,
          yaw: -Math.PI / 2, // Prêt à repartir vers x = 240 / Villa
          exitDirection: 'inbound',
        },
      ],
    },
    {
      id: 'station-ouest-cimes',
      stopId: 'bus-gare-ouest',
      name: 'GARE ROUTIÈRE · PORTE DES CIMES',
      shortName: 'PORTE CIMES',
      district: 'montagnes_ouest',
      x: -536,
      y: westStationY,
      z: -296,
      w: 13,
      d: 52,
      roadDirZ: 1,
      rotY: Math.PI / 2,
      bays: [
        {
          id: 'bay-ouest-b3-1',
          lineId: 'B3',
          label: 'QUAI 1 · BUS B3-301',
          x: -532.5,
          y: westStationY,
          z: -282,
          yaw: 0, // Prêt à monter vers la Corniche Alpine (Sud)
          exitDirection: 'outbound',
        },
        {
          id: 'bay-ouest-b3-2',
          lineId: 'B3',
          label: 'QUAI 2 · BUS B3-302',
          x: -532.5,
          y: westStationY,
          z: -310,
          yaw: Math.PI, // Prêt à partir vers le Grand Lac Boréal (Nord)
          exitDirection: 'inbound',
        },
      ],
    },
  ];

  // Construction des 30 arrêts (B1 + B2 + B3) avec leurs avancées 3D décalées par sens
  const stops: BusStopSpec[] = RAW_BUS_STOPS.map((raw) => {
    const outRoute = routes[`${raw.lineId}_outbound`];
    const inRoute = routes[`${raw.lineId}_inbound`];
    const isB3 = raw.lineId === 'B3';
    const roadHalfW = isB3 ? 5.2 : busRoadHalfWidth(raw.axis === 'z' ? raw.x : raw.z);
    const protrusion = isB3 ? 1.15 : roadHalfW >= 8.5 ? BUS_BULB_PROTRUSION_BLVD : BUS_BULB_PROTRUSION_AVE;
    const bulbDepth = protrusion + 1.1; // Chevauche proprement le bord du trottoir pour zéro fente
    const stagger = raw.stagger ?? (isB3 ? 11.0 : 13.5);

    const makeBulb = (dir: BusDirection, route: BusRoute, shiftSign: -1 | 1): BusStopBulbSpec => {
      const targetX = raw.axis === 'x' ? raw.x + shiftSign * stagger : raw.x;
      const targetZ = raw.axis === 'z' ? raw.z + shiftSign * stagger : raw.z;
      const proj = projectPointOnBusRoute(route, targetX, targetZ);
      const pt = proj.point;

      // Normale droite du sens de circulation (côté trottoir droit du bus)
      const rightX = -pt.tz;
      const rightZ = pt.tx;

      let bx: number;
      let bz: number;
      let faceX: number;
      let faceZ: number;
      let waitX: number;
      let waitZ: number;
      let stopX: number;
      let stopZ: number;

      if (isB3) {
        // Sur B3 (route libre 3D), positionne l'avancée directement à droite de la voie
        const sideDist = BUS_WIDTH * 0.5 + 1.35;
        bx = pt.x + rightX * sideDist;
        bz = pt.z + rightZ * sideDist;
        faceX = -rightX;
        faceZ = -rightZ;
        // Point d'attente côté chaussée, devant l'abribus (collider posé à +0,575 m du centre de l'avancée) :
        // un décalage vers l'extérieur placerait le piéton à l'intérieur du collider.
        waitX = pt.x + rightX * (sideDist - 0.45);
        waitZ = pt.z + rightZ * (sideDist - 0.45);
        stopX = pt.x;
        stopZ = pt.z;
      } else {
        // Positionne l'avancée ancrée au bord de chaussée (roadHalfW) et empiétant de `protrusion` sur la route
        const centerOffsetFromRoadAxis = roadHalfW - protrusion + bulbDepth * 0.5;
        bx = raw.axis === 'x' ? pt.x : raw.x + Math.sign(rightX || 1) * centerOffsetFromRoadAxis;
        bz = raw.axis === 'z' ? pt.z : raw.z + Math.sign(rightZ || 1) * centerOffsetFromRoadAxis;

        // Pour les 2 gares routières urbaines, l'embarquement s'aligne côté halle de la gare
        if (raw.isStation) {
          const stationSign = raw.z < 0 ? -1 : 1;
          bx = raw.x + (dir === 'outbound' ? -10 : 10);
          bz = raw.z + stationSign * (roadHalfW + 1.2);
        }

        faceX = raw.axis === 'z' ? -Math.sign(bx - raw.x || 1) : 0;
        faceZ = raw.axis === 'x' ? -Math.sign(bz - raw.z || 1) : 0;

        waitX = raw.axis === 'z' ? raw.x + Math.sign(bx - raw.x || 1) * (roadHalfW - protrusion + 1.05) : bx;
        waitZ = raw.axis === 'x' ? raw.z + Math.sign(bz - raw.z || 1) * (roadHalfW - protrusion + 1.05) : bz;

        const stopOffsetFromAxis = roadHalfW - protrusion - BUS_WIDTH * 0.5 - 0.18;
        stopX = raw.axis === 'z' ? raw.x + Math.sign(bx - raw.x || 1) * stopOffsetFromAxis : bx;
        stopZ = raw.axis === 'x' ? raw.z + Math.sign(bz - raw.z || 1) * stopOffsetFromAxis : bz;
      }

      return {
        direction: dir,
        x: bx,
        y: pt.y,
        z: bz,
        w: raw.axis === 'x' ? BUS_BULB_LENGTH : bulbDepth,
        d: raw.axis === 'z' ? BUS_BULB_LENGTH : bulbDepth,
        waitPoint: { x: waitX, z: waitZ },
        stopPoint: { x: stopX, z: stopZ },
        stopYaw: pt.yaw,
        routeS: proj.s,
        faceX,
        faceZ,
      };
    };

    const bulbs: BusStopBulbSpec[] = [
      makeBulb('outbound', outRoute, -1),
      makeBulb('inbound', inRoute, 1),
    ];

    return {
      id: raw.id,
      lineId: raw.lineId,
      name: raw.name,
      shortName: raw.shortName,
      district: districtAt(raw.x, raw.z),
      isStation: raw.isStation,
      x: raw.x,
      y: (bulbs[0].y + bulbs[1].y) * 0.5,
      z: raw.z,
      axis: raw.axis,
      bulbs,
      enemyCount: raw.enemyCount,
    };
  });

  // Polylignes d'axe central simplifiées pour la mini-carte et la grande carte [M]
  const samplePolyline = (r: BusRoute): Vec2[] => {
    const out: Vec2[] = [];
    for (let i = 0; i < r.points.length; i += 3) {
      out.push({ x: r.points[i].x, z: r.points[i].z });
    }
    const last = r.points[r.points.length - 1];
    out.push({ x: last.x, z: last.z });
    return out;
  };

  cachedBusNetwork = {
    routes,
    stops,
    stations,
    roadSegments3D,
    mapPolylines: {
      B1: samplePolyline(b1Out),
      B2: samplePolyline(b2Out),
      B3: samplePolyline(b3Center),
    },
  };
  return cachedBusNetwork;
}

/**
 * Retourne vrai si le point `(x, z)` empiète sur une avancée d'arrêt de bus
 * ou l'emprise d'une des deux Gares Routières (écarte voitures garées, arbres et mobilier).
 */
export function isInBusStopZone(x: number, z: number, pad = 1.2): boolean {
  const net = getBusNetwork();
  for (const st of net.stations) {
    if (Math.abs(x - st.x) < st.w / 2 + pad + 2.5 && Math.abs(z - st.z) < st.d / 2 + pad + 2.5) {
      return true;
    }
  }
  for (const stop of net.stops) {
    for (const bulb of stop.bulbs) {
      if (Math.abs(x - bulb.x) < bulb.w / 2 + pad + 2.2 && Math.abs(z - bulb.z) < bulb.d / 2 + pad + 2.2) {
        return true;
      }
    }
  }
  return false;
}
