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

import { type BusDirection, type BusLineId, type BusRoute, type BusRoutePoint } from './bus-layout-types.ts';

export const BUS_ROUNDABOUTS = [
  { x: 0, z: -120, outerRadius: 7.4, islandRadius: 2.35 },
  { x: 0, z: 0, outerRadius: 8.6, islandRadius: 3.15 },
  { x: 0, z: 120, outerRadius: 7.4, islandRadius: 2.35 },
] as const;

/** Sommets de l'axe central de la Ligne B1 (Bleu : Gare Nord → Bd x=0 → Gare SE → Corniche Est). */
export const B1_VERTICES: readonly Vec2[] = [
  { x: 60, z: -480 },
  { x: 0, z: -480 },
  { x: 0, z: 480 },
  { x: 300, z: 480 },
  { x: 480, z: 480 },
  { x: 480, z: 0 },
];

/** Sommets de l'axe central de la Ligne B2 (Vert : Gare Nord → Sylva Ouest → Villa z=+120 → Est → Gare SE). */
export const B2_VERTICES: readonly Vec2[] = [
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
export const B3_CENTERLINE_VERTICES: readonly Vec2[] = [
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
export function buildFreewayPolyline(vertices: readonly Vec2[], laneOffset: number, cornerRadius = 22): Vec2[] {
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
export function rawB3ElevationAt(x: number, z: number): { y: number; locked?: boolean; minY?: number; maxY?: number } {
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
export function busRoadHalfWidth(axisCoord: number): number {
  const rounded = Math.round(axisCoord);
  if (Math.abs(rounded) < 1) return 10.0;
  if (rounded === -360 || rounded === 360 || rounded === 240) return 9.0;
  return 7.0;
}

/** Calcule le décalage droit de la voie bus dédiée selon la chaussée élargie (hors tramway & hors parking). */
export function laneOffsetForAxis(axisCoord: number): number {
  const halfW = busRoadHalfWidth(axisCoord);
  if (halfW >= 9.5) return 6.0;
  if (halfW >= 8.5) return 5.6;
  return 3.1;
}

/** Décale une polyligne orthogonale sur la voie de droite et arrondit les virages à 90°. */
export function buildOffsetRoadPolyline(vertices: readonly Vec2[], baseCornerRadius = 9.5): Vec2[] {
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
export function applyRoundaboutBypass(pts: Vec2[]): Vec2[] {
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

export interface RawBusStopDef {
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

export const RAW_BUS_STOPS: readonly RawBusStopDef[] = [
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

