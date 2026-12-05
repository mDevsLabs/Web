/**
 * ============================================================================
 * PHYSIQUE DES LUGES ALPINES & CHRONOMÈTRE DES PISTES (PUR TS)
 * ============================================================================
 */

import { clamp, damp } from '../math.ts';
import { nearBoxes } from '../spatial.ts';
import type { Box, Vec3 } from '../types.ts';
import { BLACKOWL_HALF } from './districts.ts';
import {
  sampleSledTrackField,
  SLED_TRACKS,
  terrainHeightAt,
  terrainNormalAt,
  terrainSurfaceAt,
  type SledTrackSpec,
} from './terrain.ts';

const GRAVITY = 17.5;
const SLED_RADIUS = 0.62;
const SLED_HEIGHT = 1.05;

export interface SledBody {
  id: string;
  color: number;
  homePos: Vec3;
  homeYaw: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  steerVisual: number;
  speed: number;
  grounded: boolean;
  airborneTime: number;
  activeTrackId: SledTrackSpec['id'] | null;
  runTime: number;
  nextWaypoint: number;
  jumpBoostCooldown: number;
}

export interface SledInput {
  throttle: number; // -1..+1 (Avant = poussée / frein, Arrière = freinage fort)
  steer: number;    // -1..+1
  brake: boolean;
}

export interface SledStepResult {
  carving: boolean;
  landedSpeed: number;
  startedTrack: SledTrackSpec | null;
  finishedTrack: { track: SledTrackSpec; timeSec: number } | null;
}

export function createSledBody(id: string, x: number, z: number, yaw: number, color: number): SledBody {
  const y = terrainHeightAt(x, z);
  return {
    id,
    color,
    homePos: { x, y, z },
    homeYaw: yaw,
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw,
    pitch: 0,
    roll: 0,
    steerVisual: 0,
    speed: 0,
    grounded: true,
    airborneTime: 0,
    activeTrackId: null,
    runTime: 0,
    nextWaypoint: 1,
    jumpBoostCooldown: 0,
  };
}

export function stepSledBody(
  s: SledBody,
  input: SledInput,
  dt: number,
  colliders: readonly Box[]
): SledStepResult {
  const h = Math.min(dt, 0.05);
  const res: SledStepResult = {
    carving: false,
    landedSpeed: 0,
    startedTrack: null,
    finishedTrack: null,
  };
  if (h <= 0) return res;

  s.jumpBoostCooldown = Math.max(0, s.jumpBoostCooldown - h);

  const groundY = terrainHeightAt(s.x, s.z);
  const gn = terrainNormalAt(s.x, s.z);
  const surf = terrainSurfaceAt(s.x, s.z);

  const fx = Math.sin(s.yaw);
  const fz = Math.cos(s.yaw);
  const rx = -fz;
  const rz = fx;

  let vF = s.vx * fx + s.vz * fz;
  let vR = s.vx * rx + s.vz * rz;

  // Direction assistée par carving des patins
  const speed = Math.hypot(s.vx, s.vz);
  const steerResp = s.grounded ? 2.45 : 0.75;
  const turnSign = vF >= -0.4 ? 1 : -1;
  const targetYawRate = -clamp(input.steer, -1, 1) * steerResp * (0.35 + Math.min(1, speed / 9)) * turnSign;
  s.yaw += targetYawRate * h;
  s.steerVisual = damp(s.steerVisual, clamp(input.steer, -1, 1) * 0.42, 10, h);

  const nfx = Math.sin(s.yaw);
  const nfz = Math.cos(s.yaw);
  const nrx = -nfz;
  const nrz = nfx;

  if (s.grounded) {
    // Composante gravitaire le long de la pente (pente descendante = accélération naturelle!)
    const gx = -gn.x * GRAVITY * gn.y;
    const gz = -gn.z * GRAVITY * gn.y;
    const gFwd = gx * nfx + gz * nfz;
    const gSide = gx * nrx + gz * nrz;

    // Poussée jambes/bâtons au départ ou sur plat
    const pushAccel =
      input.throttle > 0.05
        ? Math.max(0, 6.2 * input.throttle * clamp(1 - vF / 12, 0, 1))
        : input.throttle < -0.1
          ? -11.5 * Math.abs(input.throttle)
          : 0;
    const brakeDecel = input.brake ? 15.0 : 0;

    // Frottements réalistes selon la neige/glace/piste
    const dragCoeff =
      surf === 'sled_track'
        ? 0.0085
        : surf === 'ice_pond'
          ? 0.006
          : surf === 'snow'
            ? 0.014
            : 0.085;
    const kineticFriction =
      surf === 'sled_track'
        ? 0.42
        : surf === 'ice_pond'
          ? 0.25
          : surf === 'snow'
            ? 0.88
            : 3.8;

    vF += (gFwd * 1.18 + pushAccel) * h;
    const aeroDrag = vF * Math.abs(vF) * dragCoeff;
    const rollingSlow = (kineticFriction + brakeDecel) * h;
    vF -= aeroDrag * h;
    if (Math.abs(vF) <= rollingSlow && Math.abs(gFwd) < kineticFriction && input.throttle <= 0) {
      vF = 0;
    } else if (vF !== 0) {
      vF -= Math.sign(vF) * Math.min(Math.abs(vF), rollingSlow);
    }
    vF = clamp(vF, -7, 34);

    // Accroche latérale des patins sur piste (permet un carving précis sans patinage excessif)
    vR += gSide * 0.45 * h;
    const edgeGrip = surf === 'ice_pond' ? 1.4 : surf === 'sled_track' ? 7.2 : 5.4;
    vR *= Math.exp(-edgeGrip * h);

    s.vx = nfx * vF + nrx * vR;
    s.vz = nfz * vF + nrz * vR;
    res.carving = Math.abs(vR) > 1.6 && speed > 7;

    // Déclenchement naturel d'un saut sur les tremplins de Blizzard
    if (s.jumpBoostCooldown <= 0 && speed > 10) {
      for (const track of SLED_TRACKS) {
        for (const wp of track.points) {
          if (wp.jumpBoost && Math.hypot(s.x - wp.x, s.z - wp.z) < 4.8) {
            s.vy = Math.max(s.vy, speed * 0.26 + wp.jumpBoost * 2.1);
            s.grounded = false;
            s.y += 0.16;
            s.jumpBoostCooldown = 2.2;
            break;
          }
        }
      }
    }
  } else {
    // En vol : léger contrôle aérien & gravité complète
    s.vy -= GRAVITY * h;
    s.airborneTime += h;
  }

  s.x += s.vx * h;
  s.z += s.vz * h;
  const maxBound = BLACKOWL_HALF - 4;
  s.x = clamp(s.x, -maxBound, maxBound);
  s.z = clamp(s.z, -maxBound, maxBound);

  // Collisions douces contre troncs, rochers & chalets
  for (const b of nearBoxes(colliders as Box[], s, 2.2)) {
    if (b.solid === false || b.topWalkable) continue;
    const by = b.y ?? 0;
    if (by > s.y + SLED_HEIGHT || by + b.h < s.y + 0.12) continue;
    const cx = clamp(s.x, b.x - b.w / 2, b.x + b.w / 2);
    const cz = clamp(s.z, b.z - b.d / 2, b.z + b.d / 2);
    const dx = s.x - cx;
    const dz = s.z - cz;
    const d = Math.hypot(dx, dz);
    if (d < SLED_RADIUS && d > 1e-4) {
      const nx = dx / d;
      const nz = dz / d;
      const push = SLED_RADIUS - d;
      s.x += nx * push;
      s.z += nz * push;
      const vn = s.vx * nx + s.vz * nz;
      if (vn < 0) {
        s.vx -= 1.35 * vn * nx;
        s.vz -= 1.35 * vn * nz;
        s.vx *= 0.72;
        s.vz *= 0.72;
      }
    }
  }

  const nextGroundY = terrainHeightAt(s.x, s.z);
  const nextNormal = terrainNormalAt(s.x, s.z);
  if (s.grounded) {
    // Si on passe brusquement d'une bosse convexe à haute vitesse, petit décollage naturel
    if (groundY - nextGroundY > 0.36 && speed > 14) {
      s.grounded = false;
      // `(nextGroundY-groundY)/h` explose quand h est minuscule : on borne vy.
      s.vy = clamp(((nextGroundY - groundY) / h) * 0.45, -2, 6);
    } else {
      s.y = nextGroundY;
      s.vy = 0;
    }
  } else {
    s.y += s.vy * h;
    if (s.y <= nextGroundY + 0.04) {
      const impactVy = Math.max(0, -s.vy);
      s.y = nextGroundY;
      s.vy = 0;
      s.grounded = true;
      if (s.airborneTime > 0.18) {
        res.landedSpeed = impactVy;
      }
      s.airborneTime = 0;
    }
  }

  s.speed = Math.hypot(s.vx, s.vz);

  // Assiette 3D épousant exactement le relief de la piste + roulis de virage
  const slopePitch = s.grounded
    ? clamp(Math.atan2(nextNormal.x * nfx + nextNormal.z * nfz, nextNormal.y), -0.62, 0.62)
    : clamp(-s.vy / Math.max(8, s.speed) * 0.45, -0.45, 0.45);
  const targetRoll = clamp(-input.steer * 0.18 * clamp(s.speed / 16, 0, 1) - Math.atan2(nextNormal.x * nfz - nextNormal.z * nfx, nextNormal.y) * 0.65, -0.45, 0.45);
  s.pitch = damp(s.pitch, slopePitch, 14, h);
  s.roll = damp(s.roll, targetRoll, 11, h);

  // Suivi chronométré des 2 pistes officielles
  if (s.activeTrackId) {
    s.runTime += h;
    const track = SLED_TRACKS.find((t) => t.id === s.activeTrackId);
    if (track) {
      const endPt = track.points[track.points.length - 1];
      if (Math.hypot(s.x - endPt.x, s.z - endPt.z) < 12) {
        res.finishedTrack = { track, timeSec: s.runTime };
        s.activeTrackId = null;
      } else if (s.runTime > 120) {
        s.activeTrackId = null;
      }
    }
  } else {
    for (const track of SLED_TRACKS) {
      const startPt = track.points[0];
      const field = sampleSledTrackField(s.x, s.z, track);
      if (Math.hypot(s.x - startPt.x, s.z - startPt.z) < 11 && s.speed > 2.2 && field.dist < startPt.width) {
        s.activeTrackId = track.id;
        s.runTime = 0;
        s.nextWaypoint = 1;
        res.startedTrack = track;
        break;
      }
    }
  }

  return res;
}
