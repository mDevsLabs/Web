/**
 * Physique poids lourd pure (sans Three.js) du camion de livraison porteur 7,5 t.
 *
 * Reprend directement la philosophie hybride du Bus (`bus-physics.ts`) :
 *  - Direction Ackermann libre Q/D avec rappel progressif du volant ;
 *  - Boîte automatique D / N / R + frein de parc [Space] ;
 *  - Verrou de sécurité : impossible de quitter l'arrêt si la porte cabine, les portes
 *    cargo arrière ou le hayon élévateur [O] sont ouverts ;
 *  - Assistance GPS Pure-Pursuit [V] optionnelle suivant le tracé routier calculé, avec
 *    reprise manuelle instantanée dès que le joueur braque le volant ;
 *  - Inertie modulée par la masse de cargaison embarquée et mesure des chocs G pour
 *    dégrader réalistement les colis fragiles lors des impacts ou freinages brutaux.
 */

import type { Box, Vec2 } from '../types.ts';
import {
  TRUCK_LENGTH,
  TRUCK_MAX_SPEED_MPS,
  TRUCK_REVERSE_SPEED_MPS,
  TRUCK_WHEELBASE,
  TRUCK_WIDTH,
  projectPointOnTruckRoute,
  sampleTruckRouteAt,
  truckSpeedLimitAt,
} from './truck-layout.ts';

export type TruckGear = 'D' | 'N' | 'R';
export type TruckBlinker = 'off' | 'left' | 'right';
export type TruckCameraMode = 'cab' | 'exterior' | 'cargo';

export interface TruckDriverInput {
  throttle: boolean;
  brake: boolean;
  steerLeft: boolean;
  steerRight: boolean;
}

export interface TruckPhysicsState {
  id: string;
  code: string;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  gear: TruckGear;
  parkingBrake: boolean;
  /** Angle de braquage réel des roues avant (rad). */
  steerAngle: number;
  /** Angle visuel du volant en cabine (rad). */
  steeringWheelAngle: number;
  cabDoorTarget: boolean;
  cabDoorPos: number;
  /** Cible d'ouverture des portes arrière + hayon élévateur [O]. */
  cargoOpenTarget: boolean;
  /** Progression d'ouverture des portes battantes arrière [0..1]. */
  cargoDoorPos: number;
  /** Progression de descente du hayon hydraulique [0..1]. */
  tailgatePos: number;
  /** Vrai si le joueur tente d'avancer avec le hayon/portes ouverts. */
  lockedByCargoDoor: boolean;
  /** Suivi assisté de trajectoire GPS [V]. */
  gpsAssist: boolean;
  gpsSteerOverride: boolean;
  blinker: TruckBlinker;
  hazards: boolean;
  headlights: boolean;
  wipers: boolean;
  wiperPhase: number;
  hornActive: boolean;
  speedLimitKmh: number;
  overspeed: boolean;
  /** Masse totale de la cargaison chargée dans la soute (kg). */
  cargoMassKg: number;
  /** Niveau de choc (en G) subi lors du dernier pas (impact ou à-coup). */
  lastShockG: number;
  /** État mécanique du véhicule [0..100]. */
  hullHp: number;
  odometer: number;
  pitchRoll: { pitch: number; roll: number };
}

const MAX_STEER_RAD = 0.56;
const STEER_SPEED_RAD = 2.15;
const STEER_RETURN_RAD = 2.6;
const DOOR_RATE = 1.65;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function createTruckPhysicsState(opts: {
  id: string;
  code: string;
  x: number;
  z: number;
  yaw: number;
  headlights?: boolean;
}): TruckPhysicsState {
  return {
    id: opts.id,
    code: opts.code,
    x: opts.x,
    z: opts.z,
    yaw: wrapAngle(opts.yaw),
    speed: 0,
    gear: 'N',
    parkingBrake: true,
    steerAngle: 0,
    steeringWheelAngle: 0,
    cabDoorTarget: false,
    cabDoorPos: 0,
    cargoOpenTarget: false,
    cargoDoorPos: 0,
    tailgatePos: 0,
    lockedByCargoDoor: false,
    gpsAssist: false,
    gpsSteerOverride: false,
    blinker: 'off',
    hazards: false,
    headlights: Boolean(opts.headlights),
    wipers: false,
    wiperPhase: 0,
    hornActive: false,
    speedLimitKmh: truckSpeedLimitAt(opts.x, opts.z),
    overspeed: false,
    cargoMassKg: 0,
    lastShockG: 0,
    hullHp: 100,
    odometer: 0,
    pitchRoll: { pitch: 0, roll: 0 },
  };
}

export function isTruckAccessOpen(st: TruckPhysicsState): boolean {
  return st.cabDoorTarget || st.cabDoorPos > 0.04 || st.cargoOpenTarget || st.cargoDoorPos > 0.04 || st.tailgatePos > 0.04;
}

export function setTruckGear(st: TruckPhysicsState, gear: TruckGear): boolean {
  if (st.gear === gear) return true;
  if (gear === 'R' && st.speed > 1.2) return false;
  if (gear === 'D' && st.speed < -1.2) return false;
  st.gear = gear;
  return true;
}

export function toggleTruckCargoBay(st: TruckPhysicsState): boolean {
  // Sécurité : impossible d'abaisser le hayon en roulant
  if (Math.abs(st.speed) > 0.55) return false;
  st.cargoOpenTarget = !st.cargoOpenTarget;
  return true;
}

export function setTruckCargoBayOpen(st: TruckPhysicsState, open: boolean): boolean {
  if (open && Math.abs(st.speed) > 0.55) return false;
  st.cargoOpenTarget = open;
  return true;
}

/** Calcule le braquage Pure-Pursuit vers l'itinéraire GPS actif. */
export function computeTruckPurePursuitSteer(
  st: TruckPhysicsState,
  routePoints: readonly Vec2[]
): { steer: number; lateralDist: number; routeS: number; done: boolean } {
  if (routePoints.length < 2) {
    return { steer: 0, lateralDist: 0, routeS: 0, done: true };
  }
  const proj = projectPointOnTruckRoute(routePoints, st.x, st.z);
  const lookAhead = clamp(6.0 + Math.abs(st.speed) * 0.58, 6.0, 15.0);
  const target = sampleTruckRouteAt(routePoints, proj.s + lookAhead);
  const dx = target.x - st.x;
  const dz = target.z - st.z;
  const targetYaw = Math.atan2(dx, dz);
  const headingErr = wrapAngle(targetYaw - st.yaw);
  const dist = Math.max(2.2, Math.hypot(dx, dz));
  const curvature = (2 * Math.sin(headingErr)) / dist;
  const desiredSteer = Math.atan(curvature * TRUCK_WHEELBASE);
  return {
    steer: clamp(desiredSteer / MAX_STEER_RAD, -1, 1),
    lateralDist: proj.dist,
    routeS: proj.s,
    done: target.done && Math.hypot(routePoints[routePoints.length - 1].x - st.x, routePoints[routePoints.length - 1].z - st.z) < 7.5,
  };
}

function collidesAtSample(x: number, z: number, colliders: readonly Box[]): boolean {
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.h <= 0.38) continue;
    const hw = b.w * 0.5 + 0.14;
    const hd = b.d * 0.5 + 0.14;
    let dx = x - b.x;
    let dz = z - b.z;
    // BL-48 : rejet broadphase avant tout calcul trigonométrique / rotation OBB.
    const reach = (hw > hd ? hw : hd) * 1.42;
    if (dx > reach || dx < -reach || dz > reach || dz < -reach) continue;
    const rot = b.rotY ?? 0;
    if (rot !== 0) {
      const c = Math.cos(rot);
      const s = Math.sin(rot);
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      dx = lx;
      dz = lz;
    }
    if (Math.abs(dx) < hw && Math.abs(dz) < hd) {
      return true;
    }
  }
  return false;
}

/**
 * Avance d'un pas de simulation physique `dt` (secondes).
 * Gère les verrous sécurité, la masse de cargaison, le GPS assisté [V], les collisions et les chocs G.
 */
export function stepTruckPhysics(
  st: TruckPhysicsState,
  input: TruckDriverInput,
  dt: number,
  options: {
    routePoints?: readonly Vec2[];
    colliders?: readonly Box[];
    isPlayer?: boolean;
  } = {}
): { collided: boolean; shockG: number } {
  const safeDt = clamp(dt, 0.001, 0.05);
  st.lastShockG = 0;

  // 1. Animation fluide porte cabine, portes cargo et hayon hydraulique
  const cabTarget = st.cabDoorTarget ? 1 : 0;
  st.cabDoorPos = clamp(
    st.cabDoorPos + clamp(cabTarget - st.cabDoorPos, -DOOR_RATE * safeDt, DOOR_RATE * safeDt),
    0,
    1
  );
  const cargoTarget = st.cargoOpenTarget ? 1 : 0;
  const cargoStep = clamp(cargoTarget - st.cargoDoorPos, -DOOR_RATE * safeDt, DOOR_RATE * safeDt);
  st.cargoDoorPos = clamp(st.cargoDoorPos + cargoStep, 0, 1);
  // Le hayon descend juste après l'entrebâillement et remonte avant la fermeture des portes
  const tailgateDesired = st.cargoOpenTarget
    ? st.cargoDoorPos > 0.3
      ? clamp((st.cargoDoorPos - 0.3) / 0.7, 0, 1)
      : 0
    : clamp(st.tailgatePos - DOOR_RATE * 1.4 * safeDt, 0, 1);
  if (st.cargoOpenTarget) {
    st.tailgatePos = clamp(
      st.tailgatePos + clamp(tailgateDesired - st.tailgatePos, -DOOR_RATE * 1.3 * safeDt, DOOR_RATE * 1.3 * safeDt),
      0,
      1
    );
  } else {
    st.tailgatePos = tailgateDesired;
    if (st.tailgatePos > 0.25) {
      // Maintient les portes entrouvertes le temps que le plateau hayon se relève
      st.cargoDoorPos = Math.max(st.cargoDoorPos, 0.35);
    }
  }

  // Essuie-glaces
  if (st.wipers) {
    st.wiperPhase = (st.wiperPhase + safeDt * 3.1) % (Math.PI * 2);
  } else if (st.wiperPhase > 0.02) {
    st.wiperPhase = Math.max(0, st.wiperPhase - safeDt * 5.0);
  }

  // 2. Direction manuelle Q/D + assistance Pure-Pursuit [V]
  const manualSteer = (input.steerLeft ? 1 : 0) - (input.steerRight ? 1 : 0);
  st.gpsSteerOverride = manualSteer !== 0;

  let desiredSteer = 0;
  if (manualSteer !== 0) {
    desiredSteer = manualSteer * MAX_STEER_RAD;
  } else if (st.gpsAssist && options.routePoints && options.routePoints.length >= 2 && Math.abs(st.speed) > 0.15) {
    const pp = computeTruckPurePursuitSteer(st, options.routePoints);
    desiredSteer = pp.steer * MAX_STEER_RAD;
    if (st.speed < 0) desiredSteer = -desiredSteer;
  }

  if (desiredSteer !== 0) {
    const stepSteer = clamp(desiredSteer - st.steerAngle, -STEER_SPEED_RAD * safeDt, STEER_SPEED_RAD * safeDt);
    st.steerAngle = clamp(st.steerAngle + stepSteer, -MAX_STEER_RAD, MAX_STEER_RAD);
  } else {
    const speedFactor = 0.45 + 0.55 * Math.min(1, Math.abs(st.speed) / 6.0);
    const back = clamp(-st.steerAngle, -STEER_RETURN_RAD * speedFactor * safeDt, STEER_RETURN_RAD * speedFactor * safeDt);
    st.steerAngle = Math.abs(st.steerAngle + back) < 0.004 ? 0 : st.steerAngle + back;
  }
  st.steeringWheelAngle = (st.steerAngle / MAX_STEER_RAD) * 4.4;

  // 3. Dynamique longitudinale modulée par la masse chargée (jusqu'à 2 400 kg)
  const loadRatio = clamp(st.cargoMassKg / 2400, 0, 1);
  const accessOpen = isTruckAccessOpen(st);
  st.lockedByCargoDoor = accessOpen && input.throttle && !st.parkingBrake && st.gear !== 'N';

  const prevSpeed = st.speed;
  const maxAccel = 4.2 - loadRatio * 0.9;
  const maxBrake = 8.4 - loadRatio * 1.1;

  if (accessOpen && Math.abs(st.speed) < 0.35) {
    st.speed = 0;
  } else if (st.parkingBrake) {
    const decel = 11.5 * safeDt;
    st.speed = Math.abs(st.speed) <= decel ? 0 : st.speed - Math.sign(st.speed) * decel;
  } else if (st.gear === 'N') {
    const drag = (0.85 + (input.brake ? maxBrake : 0)) * safeDt;
    st.speed = Math.abs(st.speed) <= drag ? 0 : st.speed - Math.sign(st.speed) * drag;
  } else if (st.gear === 'D') {
    if (input.brake) {
      const decel = maxBrake * safeDt;
      st.speed = Math.max(0, st.speed - decel);
    } else if (input.throttle && !accessOpen) {
      st.speed = Math.min(TRUCK_MAX_SPEED_MPS, st.speed + maxAccel * safeDt);
    } else {
      const coast = (0.62 + Math.abs(st.speed) * 0.04) * safeDt;
      st.speed = Math.max(0, st.speed - coast);
    }
  } else {
    // Marche arrière R
    if (input.brake) {
      const decel = maxBrake * safeDt;
      st.speed = Math.min(0, st.speed + decel);
    } else if (input.throttle && !accessOpen) {
      st.speed = Math.max(-TRUCK_REVERSE_SPEED_MPS, st.speed - 2.9 * safeDt);
    } else {
      const coast = 0.9 * safeDt;
      st.speed = Math.min(0, st.speed + coast);
    }
  }

  // Mesure des à-coups longitudinaux et latéraux pour le soin des colis fragiles
  const longAccel = (st.speed - prevSpeed) / safeDt;
  const latG = (st.speed * st.speed * Math.abs(Math.tan(st.steerAngle))) / TRUCK_WHEELBASE / 9.81;
  let shockG = 0;
  if (Math.abs(longAccel) > 7.6) shockG += (Math.abs(longAccel) - 7.6) * 0.14;
  if (latG > 0.52) shockG += (latG - 0.52) * 0.85;

  // 4. Cinématique Ackermann + détection collisions
  const angularVel = (st.speed / TRUCK_WHEELBASE) * Math.tan(st.steerAngle);
  const nextYaw = wrapAngle(st.yaw + angularVel * safeDt);
  const avgYaw = wrapAngle(st.yaw + angularVel * safeDt * 0.5);
  const nextX = clamp(st.x + Math.sin(avgYaw) * st.speed * safeDt, -494, 494);
  const nextZ = clamp(st.z + Math.cos(avgYaw) * st.speed * safeDt, -494, 494);

  let collided = false;
  if (options.isPlayer && options.colliders && options.colliders.length > 0 && Math.abs(st.speed) > 0.04) {
    const hw = TRUCK_WIDTH * 0.5 - 0.1;
    const hl = TRUCK_LENGTH * 0.5 - 0.15;
    const cosY = Math.cos(nextYaw);
    const sinY = Math.sin(nextYaw);
    const sampleOffsets: readonly [number, number][] = [
      [-hw, hl],
      [hw, hl],
      [-hw, 0],
      [hw, 0],
      [-hw, -hl],
      [hw, -hl],
    ];
    for (const [lx, lz] of sampleOffsets) {
      const wx = nextX + lx * cosY + lz * sinY;
      const wz = nextZ - lx * sinY + lz * cosY;
      if (collidesAtSample(wx, wz, options.colliders)) {
        collided = true;
        break;
      }
    }
  }

  if (collided) {
    const impactSpeed = Math.abs(st.speed);
    shockG += impactSpeed * 0.58;
    st.hullHp = clamp(st.hullHp - impactSpeed * 0.85, 10, 100);
    // Arrêt net + léger recul : l'AABB étant élargie de 0.14, inverser la seule
    // vitesse faisait osciller le camion avant/arrière au pas suivant.
    st.speed = 0;
    st.x -= Math.sin(nextYaw) * 0.16;
    st.z -= Math.cos(nextYaw) * 0.16;
  } else {
    const stepDist = Math.hypot(nextX - st.x, nextZ - st.z);
    st.odometer += stepDist * (st.speed >= 0 ? 1 : -1);
    st.x = nextX;
    st.z = nextZ;
    st.yaw = nextYaw;
  }

  // Tangage et roulis de caisse réalistes (accentués à pleine charge)
  const massRollBoost = 1 + loadRatio * 0.25;
  const targetPitch = clamp(-longAccel * 0.0055 * massRollBoost, -0.045, 0.045);
  const targetRoll = clamp(
    -((st.speed * Math.sin(st.steerAngle)) / 10) * 0.036 * massRollBoost,
    -0.055,
    0.055
  );
  st.pitchRoll.pitch += (targetPitch - st.pitchRoll.pitch) * Math.min(1, safeDt * 7.5);
  st.pitchRoll.roll += (targetRoll - st.pitchRoll.roll) * Math.min(1, safeDt * 7.5);

  st.speedLimitKmh = truckSpeedLimitAt(st.x, st.z);
  st.overspeed = Math.abs(st.speed) * 3.6 > st.speedLimitKmh + 4;
  st.lastShockG = shockG;

  return { collided, shockG };
}
