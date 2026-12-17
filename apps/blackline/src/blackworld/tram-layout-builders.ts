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
import {
  ALL_ROUNDABOUTS,
  PLATFORM_HEIGHT,
  PLATFORM_LENGTH,
  TRACK_HALF_OFFSET,
  TRAM_WIDTH,
  type TrackPoint,
  type TrackSample,
  type TramCrossingSpec,
  type TramDepotSpec,
  type TramDirection,
  type TramLineId,
  type TramNetworkData,
  type TramSpeedSignSpec,
  type TramStopSpec,
  type TramSwitchSpec,
  type TramTrack,
  Z0_ROUNDABOUTS,
} from './tram-layout-types.ts';

/**
 * Décale une polyligne orthogonale à droite de `offset` mètres et arrondit chaque
 * virage à 90° par un arc circulaire tangent afin que les bogies épousent exactement les rails.
 */
export function buildOffsetPolylineWithArcs(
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

export function rawT3ElevationAt(x: number, z: number): { y: number; locked?: boolean; minY?: number; maxY?: number } {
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
export function finalizeTrack(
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
export function buildDepotSidingTrack(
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

export function buildStopsForLine(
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

export function buildSpeedSignsForLine(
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

export function buildMapPolyline(outbound: TramTrack, inbound: TramTrack): Vec2[] {
  const mapPolyline: Vec2[] = [];
  for (let i = 0; i < outbound.points.length; i += 4) {
    const a = outbound.points[i];
    const inProj = projectPointOnTrack(inbound, a.x, a.z);
    const b = sampleTrack(inbound, inProj.s);
    mapPolyline.push({ x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 });
  }
  return mapPolyline;
}

/** Assemble (et met en cache) le réseau complet de tramway multi-lignes (Ligne T1 + Ligne T2 Express). */
