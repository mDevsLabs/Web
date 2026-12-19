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

export * from './bus-layout-types.ts';
import * as typesOnly from './bus-layout-types.ts';
import {
  BUS_BULB_HEIGHT,
  BUS_BULB_LENGTH,
  BUS_BULB_PROTRUSION_AVE,
  BUS_BULB_PROTRUSION_BLVD,
  BUS_LINES,
  BUS_WIDTH,
  type BusDirection,
  type BusLineId,
  type BusNetworkData,
  type BusRoadSegment3D,
  type BusRoute,
  type BusRoutePoint,
  type BusStationSpec,
  type BusStopBulbSpec,
  type BusStopSpec,
} from './bus-layout-types.ts';
import {
  B1_VERTICES,
  B2_VERTICES,
  B3_CENTERLINE_VERTICES,
  RAW_BUS_STOPS,
  applyRoundaboutBypass,
  buildFreewayPolyline,
  buildOffsetRoadPolyline,
  busRoadHalfWidth,
  busSpeedLimitAt,
  rawB3ElevationAt,
} from './bus-layout-routes.ts';
export { busSpeedLimitAt };
void typesOnly;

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
