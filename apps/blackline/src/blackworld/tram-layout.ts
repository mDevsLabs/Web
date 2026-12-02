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

export type TramLineId = 'T1' | 'T2';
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
};

export interface TrackPoint {
  /** Abscisse curviligne depuis l'origine de la voie (m). */
  s: number;
  x: number;
  z: number;
  /** Orientation tangentielle Three.js (`sin yaw = dx, cos yaw = dz`). */
  yaw: number;
  /** Courbure signée (1/m), utilisée pour le crissement de boudin et la vitesse. */
  curvature: number;
  /** Limite de vitesse réglementaire à cet endroit (km/h). */
  speedLimitKmh: number;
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
    z: number;
    w: number;
    d: number;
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
  z: number;
  w: number;
  d: number;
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
  z: number;
  yaw: number;
  limitKmh: number;
}

/** Appareil de voie (aiguillage) reliant le tronc commun central T1 (z = 0) aux branches T2. */
export interface TramSwitchSpec {
  id: string;
  label: string;
  /** Position monde de la pointe d'aiguille. */
  x: number;
  z: number;
  /** Orientation tangentielle de la voie droite (T1). */
  yaw: number;
  /** 'converging' = fusion vers le tronc commun ; 'diverging' = bifurcation hors du tronc commun. */
  kind: 'converging' | 'diverging';
  /** Branche droite (T1) : sens & abscisse exacte sur la voie T1. */
  t1Direction: TramDirection;
  t1S: number;
  /** Branche déviée (T2) : sens & abscisse exacte sur la voie T2. */
  t2Direction: TramDirection;
  t2S: number;
  /** Côté de déviation de la lame mobile (+1 = droite, -1 = gauche en repère local). */
  divergeSign: 1 | -1;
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

/** Tous les 5 ronds-points majeurs de Blackowl (pour le contournement C1/C2 des voies T1 & T2). */
const ALL_ROUNDABOUTS = [
  { x: -120, z: 0, outerRadius: 7.4, islandRadius: 2.35 },
  { x: 0, z: 0, outerRadius: 8.6, islandRadius: 3.15 },
  { x: 120, z: 0, outerRadius: 7.4, islandRadius: 2.35 },
  { x: 0, z: -120, outerRadius: 7.4, islandRadius: 2.35 },
  { x: 0, z: 120, outerRadius: 7.4, islandRadius: 2.35 },
] as const;

/** Ronds-points présents sur le Grand Boulevard Z = 0 (alignés avec city-layout.ts). */
const Z0_ROUNDABOUTS = [
  { x: -120, z: 0, outerRadius: 7.4, islandRadius: 2.35 },
  { x: 0, z: 0, outerRadius: 8.6, islandRadius: 3.15 },
  { x: 120, z: 0, outerRadius: 7.4, islandRadius: 2.35 },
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
  { id: 'tram-t2-braise-sud', name: 'T2 · BRAISE-SUD EXPRESS', shortName: 'BRAISE EXP.', x: -360, z: 360, axis: 'x', isTerminus: false, enemyCount: 2 },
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

/** Calcule abscisses curvilignes, tangentes, courbures et limites de vitesse d'une voie. */
function finalizeTrack(
  id: string,
  lineId: TramLineId,
  direction: TramDirection,
  rawPoints: readonly Vec2[],
  rawStopsList: readonly { x: number; z: number; isTerminus: boolean }[],
  isDepotSiding = false,
  mergeInto?: { lineId: TramLineId; direction: TramDirection; mainS: number }
): TramTrack {
  const n = rawPoints.length;
  const sArr = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    sArr[i] = sArr[i - 1] + Math.hypot(rawPoints[i].x - rawPoints[i - 1].x, rawPoints[i].z - rawPoints[i - 1].z);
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
    let limit = isDepotSiding ? 15 : 50;
    if (!isDepotSiding) {
      // Virages serrés 90°
      if (Math.abs(curvature) > 0.032) {
        limit = Math.min(limit, 20);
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
      z: pt.z,
      yaw,
      curvature,
      speedLimitKmh: limit,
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

/** Échantillonne précisément une position, tangente, courbure et limite sur une voie à l'abscisse `s`. */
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
  const zoneLabel =
    limit <= 15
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
    z: a.z + (b.z - a.z) * t,
    yaw: a.yaw + dy * t,
    curvature,
    speedLimitKmh: limit,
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

    const makePlatform = (dir: TramDirection, smp: TrackSample) => {
      const fx = Math.sin(smp.yaw);
      const fz = Math.cos(smp.yaw);
      const rx = -fz;
      const rz = fx;
      const px = smp.x + rx * gapFromTrackCenter;
      const pz = smp.z + rz * gapFromTrackCenter;
      const w = st.axis === 'x' ? PLATFORM_LENGTH : platformWidth;
      const d = st.axis === 'x' ? platformWidth : PLATFORM_LENGTH;
      return {
        direction: dir,
        x: Math.round(px * 100) / 100,
        z: Math.round(pz * 100) / 100,
        w,
        d,
        waitPoint: {
          x: Math.round((smp.x + rx * (gapFromTrackCenter + 0.12)) * 100) / 100,
          z: Math.round((smp.z + rz * (gapFromTrackCenter + 0.12)) * 100) / 100,
        },
        faceX: -rx,
        faceZ: -rz,
      };
    };

    return {
      id: st.id,
      lineId,
      name: st.name,
      shortName: st.shortName,
      district: districtAt(st.x, st.z),
      isTerminus: st.isTerminus,
      x: st.x,
      z: st.z,
      axis: st.axis,
      platformWidth,
      outboundS: outProj.s,
      inboundS: inProj.s,
      platforms: [makePlatform('outbound', outSample), makePlatform('inbound', inSample)],
      enemyCount: st.enemyCount,
    };
  });
}

function buildSpeedSignsForLine(lineId: TramLineId, outbound: TramTrack, inbound: TramTrack): TramSpeedSignSpec[] {
  const speedSigns: TramSpeedSignSpec[] = [];
  for (const track of [outbound, inbound]) {
    let prevLimit = -1;
    let lastSignS = -100;
    for (let i = 2; i < track.points.length - 2; i++) {
      const pt = track.points[i];
      if (pt.speedLimitKmh !== prevLimit && pt.s - lastSignS > 32) {
        prevLimit = pt.speedLimitKmh;
        lastSignS = pt.s;
        const fx = Math.sin(pt.yaw);
        const fz = Math.cos(pt.yaw);
        const rx = -fz;
        const rz = fx;
        speedSigns.push({
          id: `tiv-${lineId}-${track.direction}-${Math.round(pt.s)}`,
          lineId,
          direction: track.direction,
          s: pt.s,
          x: pt.x + rx * 2.55,
          z: pt.z + rz * 2.55,
          yaw: pt.yaw,
          limitKmh: pt.speedLimitKmh,
        });
      }
    }
  }
  return speedSigns;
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

  const nwSidingA = buildDepotSidingTrack('depot-nw-1', 'T1', 'outbound', -460, -354.6, -408, -358.5, outbound, RAW_STOPS);
  const nwSidingB = buildDepotSidingTrack('depot-nw-2', 'T1', 'outbound', -460, -365.4, -408, -358.5, outbound, RAW_STOPS);
  const seSidingA = buildDepotSidingTrack('depot-se-1', 'T1', 'inbound', 460, 234.6, 408, 238.5, inbound, RAW_STOPS);
  const seSidingB = buildDepotSidingTrack('depot-se-2', 'T1', 'inbound', 460, 245.4, 408, 238.5, inbound, RAW_STOPS);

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

  const speedSigns = buildSpeedSignsForLine('T1', outbound, inbound);
  const mapPolyline = buildMapPolyline(outbound, inbound);

  // ── 2. LIGNE T2 EXPRESS (AMBRE · GIVREMUR-EST ↔ PORT-RIVIERA, ~3 115 m · 8 ARRÊTS + TRONC COMMUN 480 m) ──
  // Utilise exactement la même déflection Z0_ROUNDABOUTS que T1 afin que les rails du tronc commun z=0 coïncident au millimètre !
  const t2OutRaw = buildOffsetPolylineWithArcs(T2_CENTERLINE_VERTICES, TRACK_HALF_OFFSET, 14.0, false);
  const t2InRaw = buildOffsetPolylineWithArcs([...T2_CENTERLINE_VERTICES].reverse(), TRACK_HALF_OFFSET, 14.0, false);
  const t2Outbound = finalizeTrack('t2-outbound', 'T2', 'outbound', t2OutRaw, T2_RAW_STOPS);
  const t2Inbound = finalizeTrack('t2-inbound', 'T2', 'inbound', t2InRaw, T2_RAW_STOPS);
  const t2Stops = buildStopsForLine('T2', T2_RAW_STOPS, t2Outbound, t2Inbound);

  const t2NeSidingA = buildDepotSidingTrack('depot-t2-ne-1', 'T2', 'outbound', 460, -245.4, 408, -241.5, t2Outbound, T2_RAW_STOPS);
  const t2NeSidingB = buildDepotSidingTrack('depot-t2-ne-2', 'T2', 'outbound', 460, -234.6, 408, -241.5, t2Outbound, T2_RAW_STOPS);
  const t2SeSidingA = buildDepotSidingTrack('depot-t2-se-1', 'T2', 'inbound', 460, 354.6, 408, 358.5, t2Inbound, T2_RAW_STOPS);
  const t2SeSidingB = buildDepotSidingTrack('depot-t2-se-2', 'T2', 'inbound', 460, 365.4, 408, 358.5, t2Inbound, T2_RAW_STOPS);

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

  const t2SpeedSigns = buildSpeedSignsForLine('T2', t2Outbound, t2Inbound);
  const t2MapPolyline = buildMapPolyline(t2Outbound, t2Inbound);

  const t1Line: TramLineData = {
    id: 'T1',
    meta: TRAM_LINES.T1,
    outbound,
    inbound,
    stops,
    depots,
    crossings,
    speedSigns,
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
    speedSigns: t2SpeedSigns,
    mapPolyline: t2MapPolyline,
  };

  // ── 3. LES 4 APPAREILS DE VOIE INTELLIGENTS (JONCTIONS OUEST x=-240 & EST x=+240 DU TRONC COMMUN z=0) ──
  const switches: TramSwitchSpec[] = [
    {
      id: 'sw-west-south',
      label: 'AIG. OUEST SUD (VERS OWL)',
      x: -224.5,
      z: TRACK_HALF_OFFSET,
      yaw: Math.PI / 2,
      kind: 'converging',
      t1Direction: 'inbound',
      t1S: projectPointOnTrack(inbound, -224.5, TRACK_HALF_OFFSET).s,
      t2Direction: 'outbound',
      t2S: projectPointOnTrack(t2Outbound, -224.5, TRACK_HALF_OFFSET).s,
      divergeSign: 1,
    },
    {
      id: 'sw-west-north',
      label: 'AIG. OUEST NORD (BIFURCATION)',
      x: -224.5,
      z: -TRACK_HALF_OFFSET,
      yaw: -Math.PI / 2,
      kind: 'diverging',
      t1Direction: 'outbound',
      t1S: projectPointOnTrack(outbound, -224.5, -TRACK_HALF_OFFSET).s,
      t2Direction: 'inbound',
      t2S: projectPointOnTrack(t2Inbound, -224.5, -TRACK_HALF_OFFSET).s,
      divergeSign: -1,
    },
    {
      id: 'sw-east-south',
      label: 'AIG. EST SUD (BIFURCATION)',
      x: 224.5,
      z: TRACK_HALF_OFFSET,
      yaw: Math.PI / 2,
      kind: 'diverging',
      t1Direction: 'inbound',
      t1S: projectPointOnTrack(inbound, 224.5, TRACK_HALF_OFFSET).s,
      t2Direction: 'outbound',
      t2S: projectPointOnTrack(t2Outbound, 224.5, TRACK_HALF_OFFSET).s,
      divergeSign: 1,
    },
    {
      id: 'sw-east-north',
      label: 'AIG. EST NORD (VERS OWL)',
      x: 224.5,
      z: -TRACK_HALF_OFFSET,
      yaw: -Math.PI / 2,
      kind: 'converging',
      t1Direction: 'outbound',
      t1S: projectPointOnTrack(outbound, 224.5, -TRACK_HALF_OFFSET).s,
      t2Direction: 'inbound',
      t2S: projectPointOnTrack(t2Inbound, 224.5, -TRACK_HALF_OFFSET).s,
      divergeSign: -1,
    },
  ];

  cachedNetwork = {
    outbound,
    inbound,
    stops,
    depots,
    crossings,
    speedSigns,
    mapPolyline,
    lines: { T1: t1Line, T2: t2Line },
    allStops: [...stops, ...t2Stops],
    allDepots: [...depots, ...t2Depots],
    allCrossings: [...crossings, ...t2Crossings],
    allSpeedSigns: [...speedSigns, ...t2SpeedSigns],
    switches,
  };
  return cachedNetwork;
}

/**
 * Retourne vrai si le point `(x, z)` empiète sur les voies tramway T1/T2, un quai de station
 * ou l'emprise d'une des quatre gares terminus (écarte voitures garées et mobilier).
 */
export function isInTramCorridor(x: number, z: number, pad = 0.6): boolean {
  const net = getTramNetwork();
  // 1. Emprise des 4 gares terminus (halles + voies de dépôt T1 & T2)
  for (const dp of net.allDepots) {
    if (Math.abs(x - dp.x) < dp.w / 2 + pad && Math.abs(z - dp.z) < dp.d / 2 + pad) {
      return true;
    }
  }
  // 2. Emprise des 20 arrêts (24 m × quais latéraux T1 & T2)
  for (const st of net.allStops) {
    for (const pl of st.platforms) {
      if (Math.abs(x - pl.x) < pl.w / 2 + pad && Math.abs(z - pl.z) < pl.d / 2 + pad) {
        return true;
      }
    }
  }
  // 3. Emprise des corridors ferroviaires T1 & T2 (demi-largeur 3,1 m)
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
  return false;
}
