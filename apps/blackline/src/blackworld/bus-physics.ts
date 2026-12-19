/**
 * ============================================================================
 * MOTEUR PHYSIQUE HYBRIDE DU BUS URBAIN 12 M (PUR TS · ZÉRO THREE)
 * ============================================================================
 *
 * Modélise un bus urbain européen Standard 12 m (14 t) avec conduite hybride :
 *  - Mode libre au volant : modèle bicyclette Ackermann réaliste (empattement 5,95 m,
 *    braquage progressif jusqu'à 0,62 rad, rappel de direction naturel) ;
 *  - Mode « Suivi de ligne » optionnel : contrôleur Pure-Pursuit qui guide le volant
 *    sur la trajectoire routière de la ligne, tout en rendant immédiatement la main
 *    au joueur dès qu'il tourne le volant (`Q` / `D`) ;
 *  - Boîte automatique D / N / R, verrouillage accélérateur portes ouvertes ou
 *    agenouillement PMR abaissé, frein de parc, limite de vitesse avec alerte ;
 *  - Dynamique de suspension (tangage, roulis en virage, agenouillement latéral -8 cm)
 *    et oscillation des poignées suspendues intérieures.
 */

import { clamp } from '../math.ts';
import type { Box } from '../types.ts';
import { BLACKOWL_HALF } from './districts.ts';
import {
  BUS_HEIGHT,
  BUS_LENGTH,
  BUS_WHEELBASE,
  BUS_WIDTH,
  busSpeedLimitAt,
  projectPointOnBusRoute,
  sampleBusRoute,
  type BusRoute,
} from './bus-layout.ts';
import { terrainSurfaceAt, transitRoadHeightAt } from './terrain.ts';
import { boxToObb3D, checkObbOverlap3D, resolveVehicleImpact } from './vehicle-collision-3d.ts';

export type BusGear = 'D' | 'N' | 'R';
export type BusBlinker = -1 | 0 | 1;

export interface BusPhysicsState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Inclinaison longitudinale (rad) et transversale (rad) épousant le relief 3D / viaducs. */
  terrainPitch: number;
  terrainRoll: number;
  /** Vitesse longitudinale signée (m/s, positive vers l'avant). */
  speed: number;
  /** Angle de braquage actuel des roues avant (rad, positif = gauche). */
  steerAngle: number;
  /** Angle visuel du volant en cabine (rad, ±2,5 tours). */
  steeringWheelAngle: number;
  gear: BusGear;
  parkingBrake: boolean;
  /** Portes avant & arrière : cibles et positions animées [0..1]. */
  frontDoorTarget: boolean;
  rearDoorTarget: boolean;
  frontDoorPos: number;
  rearDoorPos: number;
  /** Agenouillement PMR + déploiement rampe centrale [0..1]. */
  kneelTarget: boolean;
  kneelPos: number;
  /** Clignotant (-1 gauche, 0 éteint, +1 droite) et feux de détresse. */
  blinker: BusBlinker;
  hazards: boolean;
  /** Phares & essuie-glaces. */
  headlights: boolean;
  wipers: boolean;
  /** Mode assistance « Suivi de ligne » activable/désactivable par le joueur. */
  lineAssist: boolean;
  /** Limite de vitesse actuelle (km/h) et alerte survitesse. */
  speedLimitKmh: number;
  overspeed: boolean;
  /** Freinage actif (allume les feux stop). */
  braking: boolean;
  /** Accélération longitudinale instantanée (m/s²). */
  accel: number;
  /** Tangage et roulis de caisse (suspension pneumatique). */
  pitchRoll: { pitch: number; roll: number };
  /** Oscillation des poignées suspendues intérieures. */
  strapSwing: number;
  strapSwingVel: number;
  /** Distance cumulée parcourue (rotation exacte des roues). */
  odometer: number;
}

export interface BusDriverInput {
  throttle: number; // [0..1]
  brake: number; // [0..1]
  steer: number; // [-1 droite .. +1 gauche]
}

const MAX_FWD_SPEED = 15.5; // ~55,8 km/h
const MAX_REV_SPEED = 4.5; // ~16,2 km/h
const MAX_STEER_RAD = 0.62;
const DOOR_SPEED = 0.72; // ~1,4 s d'ouverture/fermeture réaliste
const KNEEL_SPEED = 0.65; // ~1,5 s d'abaissement pneumatique

export function createBusPhysicsState(x: number, z: number, yaw: number, y = 0): BusPhysicsState {
  return {
    x,
    y,
    z,
    yaw,
    terrainPitch: 0,
    terrainRoll: 0,
    speed: 0,
    steerAngle: 0,
    steeringWheelAngle: 0,
    gear: 'D',
    parkingBrake: true,
    frontDoorTarget: false,
    rearDoorTarget: false,
    frontDoorPos: 0,
    rearDoorPos: 0,
    kneelTarget: false,
    kneelPos: 0,
    blinker: 0,
    hazards: false,
    headlights: true,
    wipers: false,
    lineAssist: false,
    speedLimitKmh: busSpeedLimitAt(x, z),
    overspeed: false,
    braking: false,
    accel: 0,
    pitchRoll: { pitch: 0, roll: 0 },
    strapSwing: 0,
    strapSwingVel: 0,
    odometer: 0,
  };
}

export function areBusDoorsOpenOrMoving(st: BusPhysicsState): boolean {
  return st.frontDoorTarget || st.rearDoorTarget || st.frontDoorPos > 0.02 || st.rearDoorPos > 0.02;
}

export function isBusKneeling(st: BusPhysicsState): boolean {
  return st.kneelTarget || st.kneelPos > 0.03;
}

/** Ouvre ou ferme une porte du bus (verrouillé au-dessus de 2 km/h). */
export function setBusDoor(st: BusPhysicsState, which: 'front' | 'rear' | 'both', open: boolean): boolean {
  if (open && Math.abs(st.speed) * 3.6 > 2.0) return false;
  if (which === 'front' || which === 'both') st.frontDoorTarget = open;
  if (which === 'rear' || which === 'both') st.rearDoorTarget = open;
  if (open) st.parkingBrake = true;
  return true;
}

/** Active ou désactive l'agenouillement PMR + rampe (verrouillé au-dessus de 2 km/h). */
export function setBusKneel(st: BusPhysicsState, active: boolean): boolean {
  if (active && Math.abs(st.speed) * 3.6 > 2.0) return false;
  st.kneelTarget = active;
  if (active) st.parkingBrake = true;
  return true;
}

/** Change le rapport de boîte automatique (R/N/D autorisé uniquement à faible vitesse < 2 km/h). */
export function setBusGear(st: BusPhysicsState, gear: BusGear): boolean {
  if (gear === st.gear) return true;
  if (Math.abs(st.speed) * 3.6 > 2.2) return false;
  st.gear = gear;
  return true;
}

function wrapAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

/** Calcule l'angle de braquage Pure-Pursuit pour suivre la ligne de bus en douceur. */
export function computePurePursuitSteer(
  st: BusPhysicsState,
  route: BusRoute,
  lookaheadOverride?: number
): { steer: number; routeS: number; lateralDist: number } {
  const proj = projectPointOnBusRoute(route, st.x, st.z);
  const lookahead = lookaheadOverride ?? clamp(8.5 + Math.abs(st.speed) * 0.65, 8.5, 16.5);
  const target = sampleBusRoute(route, Math.min(route.length, proj.s + lookahead));
  const dx = target.x - st.x;
  const dz = target.z - st.z;
  const targetYaw = Math.atan2(dx, dz);
  const headingErr = wrapAngle(targetYaw - st.yaw);
  const dist = Math.max(2.0, Math.hypot(dx, dz));
  // Formule Pure-Pursuit pour modèle bicyclette
  const curvature = (2 * Math.sin(headingErr)) / dist;
  const desiredSteer = Math.atan(curvature * BUS_WHEELBASE);
  return {
    steer: clamp(desiredSteer / MAX_STEER_RAD, -1, 1),
    routeS: proj.s,
    lateralDist: proj.dist,
  };
}

/** Fait avancer la physique complète du bus d'un pas `dt` (conduite libre ou assistée). */
export function stepBusPhysics(
  st: BusPhysicsState,
  input: BusDriverInput,
  rawDt: number,
  options: {
    route?: BusRoute;
    colliders?: readonly Box[];
    isPlayer: boolean;
  }
): { collided: boolean; routeS: number } {
  // BL-62 : clamp dt à 50 ms et aligne la protection anti-tunneling sur camion/voiture.
  const dt = Number.isFinite(rawDt) ? Math.min(0.05, Math.max(0, rawDt)) : 0;
  if (dt === 0) return { collided: false, routeS: 0 };
  // 1. Animation des portes louvoyantes et de l'agenouillement pneumatique PMR
  const stepRamp = (cur: number, target: boolean, rate: number) =>
    target ? Math.min(1, cur + rate * dt) : Math.max(0, cur - rate * dt);
  st.frontDoorPos = stepRamp(st.frontDoorPos, st.frontDoorTarget, DOOR_SPEED);
  st.rearDoorPos = stepRamp(st.rearDoorPos, st.rearDoorTarget, DOOR_SPEED);
  st.kneelPos = stepRamp(st.kneelPos, st.kneelTarget, KNEEL_SPEED);

  const interlock = areBusDoorsOpenOrMoving(st) || isBusKneeling(st);

  // 2. Braquage : conduite libre au volant OU assistance « Suivi de ligne » (reprise manuelle instantanée)
  let targetSteerNorm = clamp(input.steer, -1, 1);
  let routeS = 0;
  if (options.route) {
    const pp = computePurePursuitSteer(st, options.route);
    routeS = pp.routeS;
    if (st.lineAssist && Math.abs(input.steer) < 0.08 && st.gear !== 'R') {
      targetSteerNorm = pp.steer;
    }
  }

  // Réduction progressive du braquage max à haute vitesse pour un comportement routier stable
  const speedRatio = clamp(Math.abs(st.speed) / MAX_FWD_SPEED, 0, 1);
  const effectiveMaxSteer = MAX_STEER_RAD * (1 - 0.36 * speedRatio);
  const desiredSteerRad = targetSteerNorm * effectiveMaxSteer;
  const steerRate = Math.abs(targetSteerNorm) > 0.05 ? 2.4 : 3.2;
  const maxDeltaSteer = steerRate * dt;
  st.steerAngle += clamp(desiredSteerRad - st.steerAngle, -maxDeltaSteer, maxDeltaSteer);
  st.steeringWheelAngle = (st.steerAngle / MAX_STEER_RAD) * (Math.PI * 2.1);

  // 3. Dynamique longitudinale avec adhérence réaliste (neige / glace réduisant la motricité et le freinage en montagne)
  const surfaceKind = terrainSurfaceAt(st.x, st.z);
  const grip = surfaceKind === 'ice_pond' ? 0.52 : surfaceKind === 'snow' || st.x < -520 ? 0.68 : 1.0;
  const prevSpeed = st.speed;
  const throttle = interlock || st.parkingBrake ? 0 : clamp(input.throttle, 0, 1);
  const brake = clamp(input.brake, 0, 1);
  st.braking = brake > 0.08 || st.parkingBrake || (interlock && Math.abs(st.speed) > 0.05);

  if (interlock || st.parkingBrake) {
    const decel = (st.parkingBrake ? 5.8 : 4.2) * grip;
    if (Math.abs(st.speed) <= decel * dt) st.speed = 0;
    else st.speed -= Math.sign(st.speed) * decel * dt;
  } else if (st.gear === 'N') {
    const decel = 0.55 + brake * 5.2 * grip;
    if (Math.abs(st.speed) <= decel * dt) st.speed = 0;
    else st.speed -= Math.sign(st.speed) * decel * dt;
  } else if (st.gear === 'D') {
    // Moteur diesel/hybride urbain : couple généreux au démarrage (2.25 m/s²), modulé par l'adhérence au sol
    const driveAccel = throttle * 2.25 * grip * (1 - 0.52 * clamp(st.speed / MAX_FWD_SPEED, 0, 1));
    const drag = 0.24 + 0.014 * st.speed * st.speed;
    const brakeDecel = brake * 5.6 * grip;
    st.speed = clamp(st.speed + (driveAccel - drag - brakeDecel) * dt, 0, MAX_FWD_SPEED);
    if (throttle < 0.02 && st.speed < 0.14) st.speed = 0;
  } else {
    // Marche arrière (R) : throttle recule, brake ralentit
    const revAccel = throttle * 1.65 * grip;
    const drag = 0.35;
    const brakeDecel = brake * 5.2 * grip;
    const mag = Math.max(0, -st.speed + (revAccel - drag - brakeDecel) * dt);
    st.speed = -Math.min(MAX_REV_SPEED, mag);
    if (throttle < 0.02 && Math.abs(st.speed) < 0.12) st.speed = 0;
  }

  st.accel = dt > 1e-4 ? (st.speed - prevSpeed) / dt : 0;

  // 4. Intégration cinématique Ackermann & collisions OBB 3D exactes (zéro transpercement bus/tram/voiture/bâti)
  const angularVel = (st.speed / BUS_WHEELBASE) * Math.tan(st.steerAngle) * (0.78 + 0.22 * grip);
  const nextYaw = wrapAngle(st.yaw + angularVel * dt);
  const avgYaw = wrapAngle(st.yaw + angularVel * dt * 0.5);
  const worldLimit = BLACKOWL_HALF - 8;
  const nextX = clamp(st.x + Math.sin(avgYaw) * st.speed * dt, -worldLimit, worldLimit);
  const nextZ = clamp(st.z + Math.cos(avgYaw) * st.speed * dt, -worldLimit, worldLimit);

  let collided = false;
  let impactNx = 0;
  let impactNz = 0;
  if (options.isPlayer && options.colliders && options.colliders.length > 0 && Math.abs(st.speed) > 0.03) {
    const busObb = {
      x: nextX,
      y: st.y + 0.35,
      z: nextZ,
      hw: BUS_WIDTH * 0.5 - 0.08,
      h: BUS_HEIGHT - 0.35,
      hd: BUS_LENGTH * 0.5 - 0.12,
      yaw: nextYaw,
    };
    for (const c of options.colliders) {
      if (c.solid === false) continue;
      const baseY = c.y ?? 0;
      const topY = baseY + c.h;
      if (topY <= st.y + 0.38 || baseY > st.y + BUS_HEIGHT + 0.4) continue;
      if (Math.abs(c.x - nextX) > 28 || Math.abs(c.z - nextZ) > 28) continue;
      const hit = checkObbOverlap3D(busObb, boxToObb3D(c), 0.08);
      if (hit) {
        collided = true;
        impactNx = hit.nx;
        impactNz = hit.nz;
        break;
      }
    }
  }

  if (collided) {
    // Résolution physique d'impact : rebond amorti orienté selon la normale SAT, zéro traversée !
    const imp = resolveVehicleImpact(st.speed, st.yaw, impactNx, impactNz, 0.22);
    st.speed = Math.abs(imp.nextSpeed) < 0.3 ? 0 : imp.nextSpeed;
  } else {
    st.odometer += st.speed * dt;
    st.x = nextX;
    st.z = nextZ;
    st.yaw = nextYaw;
  }

  // 4b. Suivi 3D du relief, viaducs, ponts et tunnels (tangage & roulis sur les 4 roues)
  if (options.route && options.route.lineId === 'B3') {
    const proj = projectPointOnBusRoute(options.route, st.x, st.z);
    if (proj.dist < 8.5) {
      const targetY = proj.point.y;
      st.y += (targetY - st.y) * Math.min(1, dt * 14);
      const targetPitch = proj.point.pitch * (Math.cos(st.yaw - proj.point.yaw) >= 0 ? 1 : -1);
      st.terrainPitch += (targetPitch - st.terrainPitch) * Math.min(1, dt * 10);
      st.terrainRoll += (0 - st.terrainRoll) * Math.min(1, dt * 10);
    } else {
      const fx = Math.sin(st.yaw);
      const fz = Math.cos(st.yaw);
      const rx = -fz;
      const rz = fx;
      const yF = transitRoadHeightAt(st.x + fx * 3.0, st.z + fz * 3.0);
      const yB = transitRoadHeightAt(st.x - fx * 3.0, st.z - fz * 3.0);
      const yL = transitRoadHeightAt(st.x - rx * 1.1, st.z - rz * 1.1);
      const yR = transitRoadHeightAt(st.x + rx * 1.1, st.z + rz * 1.1);
      const yC = (yF + yB + yL + yR) * 0.25;
      st.y += (yC - st.y) * Math.min(1, dt * 14);
      st.terrainPitch += (Math.atan2(yF - yB, 6.0) - st.terrainPitch) * Math.min(1, dt * 10);
      st.terrainRoll += (clamp(Math.atan2(yL - yR, 2.2), -0.18, 0.18) - st.terrainRoll) * Math.min(1, dt * 10);
    }
  } else {
    // Suivi du relief routier pour TOUS les bus hors B3 : un bus sur un pont ou
    // un viaduc hors B3 restait à y=0 et flottait sous/au-dessus du tablier.
    const fx = Math.sin(st.yaw);
    const fz = Math.cos(st.yaw);
    const yF = transitRoadHeightAt(st.x + fx * 3.0, st.z + fz * 3.0);
    const yB = transitRoadHeightAt(st.x - fx * 3.0, st.z - fz * 3.0);
    st.y += ((yF + yB) * 0.5 - st.y) * Math.min(1, dt * 14);
    st.terrainPitch += (Math.atan2(yF - yB, 6.0) - st.terrainPitch) * Math.min(1, dt * 10);
    st.terrainRoll *= Math.exp(-8 * dt);
  }

  // Effet gravitaire réaliste en pente montante/descendante
  if (!interlock && !st.parkingBrake && Math.abs(st.terrainPitch) > 0.012) {
    st.speed = clamp(st.speed - Math.sin(st.terrainPitch) * 6.2 * dt, -MAX_REV_SPEED, MAX_FWD_SPEED);
  }

  // 5. Limitation de vitesse & alerte
  st.speedLimitKmh = busSpeedLimitAt(st.x, st.z);
  st.overspeed = Math.abs(st.speed) * 3.6 > st.speedLimitKmh + 3.5;

  // 6. Suspension pneumatique (tangage / roulis) & pendule des poignées suspendues
  const targetPitch = clamp(-st.accel * 0.0085, -0.028, 0.028);
  const latAccel = st.speed * angularVel;
  const targetRoll = clamp(latAccel * 0.011, -0.045, 0.045);
  const dampFactor = 1 - Math.exp(-6.5 * dt);
  st.pitchRoll.pitch += (targetPitch - st.pitchRoll.pitch) * dampFactor;
  st.pitchRoll.roll += (targetRoll - st.pitchRoll.roll) * dampFactor;

  const strapTarget = clamp(-st.accel * 0.075, -0.36, 0.36);
  const strapAcc = (strapTarget - st.strapSwing) * 16 - st.strapSwingVel * 4.2;
  st.strapSwingVel += strapAcc * dt;
  st.strapSwing = clamp(st.strapSwing + st.strapSwingVel * dt, -0.45, 0.45);

  return { collided, routeS };
}
