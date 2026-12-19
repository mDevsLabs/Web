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
export * from './tram-layout-types.ts';
export {
  sampleTrack,
  projectPointOnTrack,
  resolveSwitchMastPlacement,
} from './tram-layout-builders.ts';
import {
  CENTERLINE_VERTICES,
  PLATFORM_HEIGHT,
  PLATFORM_LENGTH,
  RAW_STOPS,
  T2_CENTERLINE_VERTICES,
  T2_RAW_STOPS,
  TRACK_HALF_OFFSET,
  TRAM_LINES,
  TRAM_WIDTH,
  type TramCrossingSpec,
  type TramDepotSpec,
  type TramDirection,
  type TramLineData,
  type TramLineId,
  type TramNetworkData,
  type TramSpeedSignSpec,
  type TramStopSpec,
  type TramSwitchSpec,
  type TramTrack,
} from './tram-layout-types.ts';
import {
  buildDepotSidingTrack,
  buildMapPolyline,
  buildOffsetPolylineWithArcs,
  buildSpeedSignsForLine,
  buildStopsForLine,
  finalizeTrack,
  projectPointOnTrack,
  rawT3ElevationAt,
  sampleTrack,
} from './tram-layout-builders.ts';

let cachedNetwork: TramNetworkData | null = null;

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
