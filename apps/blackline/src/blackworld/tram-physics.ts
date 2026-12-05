/**
 * ============================================================================
 * PHYSIQUE FERROVIAIRE, CINÉMATIQUE DES BOGIES & SÉCURITÉ TRAMWAY (PUR TS)
 * ============================================================================
 *
 * Zéro import Three.js (100 % pur et testable unitairement) :
 *  - Dynamique longitudinale d'une rame de 38 tonnes : crans de traction (+1..+5),
 *    roue libre (0), frein rhéostatique (-1..-4) et frein d'urgence magnétique (-5) ;
 *  - Verrouillage de sécurité portes ouvertes (`doorsInterlock`) et inverseur à l'arrêt ;
 *  - Anticipation des limites de vitesse (TIV) et contrôle automatique de survitesse (ATP) ;
 *  - Cantonnement anti-collision entre rames (IA + joueur) ;
 *  - Cinématique exacte des 4 bogies et 3 caisses articulées posés sur la spline de voie.
 */

import { clamp } from '../math.ts';
import {
  sampleTrack,
  type TramDirection,
  type TramTrack,
} from './tram-layout.ts';

export type TramNotch = -5 | -4 | -3 | -2 | -1 | 0 | 1 | 2 | 3 | 4 | 5;
export type TramReverser = -1 | 0 | 1;
export type TramSignalAspect = 'proceed' | 'caution' | 'stop';

export interface TramPhysicsState {
  /** Abscisse du centre de la rame sur la voie active (m). */
  s: number;
  /** Vitesse algébrique le long de la voie (m/s, toujours >= 0 en sens nominal, < 0 en marche arrière). */
  speed: number;
  /** Cran actif du manipulateur (-5 = FU, -4..-1 = frein, 0 = neutre, +1..+5 = traction). */
  notch: TramNotch;
  /** Inverseur de marche (+1 = AV, 0 = NEUTRE, -1 = AR). */
  reverser: TramReverser;
  /** Portes gauches ouvertes (0 = fermées, 1 = ouvertes). */
  doorsLeft: number;
  /** Portes droites ouvertes (0 = fermées, 1 = ouvertes). */
  doorsRight: number;
  doorsLeftTarget: boolean;
  doorsRightTarget: boolean;
  /** Vrai si le frein d'urgence magnétique est engagé. */
  emergencyBrake: boolean;
  /** Vrai si le contrôle de sécurité ATP intervient (survitesse ou feu fermé). */
  atpIntervening: boolean;
  /** Alerte sonore/visuelle survitesse active. */
  overspeed: boolean;
  /** Limite de vitesse réglementaire courante (km/h). */
  speedLimitKmh: number;
  /** Prochaine limite de vitesse annoncée (km/h) et distance (m). */
  nextSpeedLimitKmh: number;
  distToNextLimit: number;
  /** Aspect du prochain signal ferroviaire R17. */
  signalAspect: TramSignalAspect;
  /** Distance (m) au prochain feu / obstacle de cantonnement. */
  clearAheadDist: number;
  /** Phares allumés. */
  headlights: boolean;
  /** Essuie-glaces actifs. */
  wipers: boolean;
  /** Angle de balancement des poignées suspendues intérieures (rad). */
  strapSwing: number;
  strapSwingVel: number;
  /** Distance cumulée parcourue (pour la rotation exacte des roues et les joints de rail). */
  odometer: number;
  /** Distance depuis le dernier claquement de joint de rail (m). */
  jointAccum: number;
}

export interface TramControlStepInput {
  dt: number;
  track: TramTrack;
  /** Distance libre (m) avant la rame précédente ou un obstacle sur les rails. */
  clearAheadDist: number;
  /** Aspect du signal R17 immédiatement en aval (à < 36 m). */
  signalAspect: TramSignalAspect;
  /** Distance (m) jusqu'à ce signal R17. */
  distToSignal: number;
  /** Vrai pour la rame conduite par le joueur (autorise le dépassement avec alerte puis ATP). */
  isPlayer: boolean;
  /** Commande continue unifiée (Z avancer / S freiner-reculer) pour aligner le tramway sur le bus. */
  driverInput?: { throttle: number; brake: number };
  /** Demi-longueur de la rame (m) : 11,8 pour un tram, 15,6 pour un métro. */
  halfLength?: number;
}

export interface BogiePose {
  s: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  curvature: number;
}

export interface CarBodyPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export interface TramArticulation {
  bogies: [BogiePose, BogiePose, BogiePose, BogiePose];
  cars: [CarBodyPose, CarBodyPose, CarBodyPose];
  joints: [CarBodyPose, CarBodyPose];
  maxCurvature: number;
}

/** Articulation 4 caisses / 5 bogies utilisée pour les rames de Métro (31,2 m). */
export interface MetroArticulation {
  bogies: [BogiePose, BogiePose, BogiePose, BogiePose, BogiePose];
  cars: [CarBodyPose, CarBodyPose, CarBodyPose, CarBodyPose];
  joints: [CarBodyPose, CarBodyPose, CarBodyPose];
  maxCurvature: number;
}

/** Positions longitudinales des 4 bogies par rapport au centre de la rame (23,6 m). */
export const BOGIE_OFFSETS: readonly [number, number, number, number] = [8.6, 2.8, -2.8, -8.6];
/** Limite absolue mécanique d'une rame (60 km/h). */
export const TRAM_MAX_SPEED_MPS = 60 / 3.6;
/** Majore uniquement l'effort moteur des trams et métros, joueur comme IA. */
const RAIL_TRACTION_MULTIPLIER = 1.15;

export function createTramPhysicsState(startS: number, reverser: TramReverser = 1): TramPhysicsState {
  return {
    s: startS,
    speed: 0,
    notch: 0,
    reverser,
    doorsLeft: 0,
    doorsRight: 0,
    doorsLeftTarget: false,
    doorsRightTarget: false,
    emergencyBrake: false,
    atpIntervening: false,
    overspeed: false,
    speedLimitKmh: 15,
    nextSpeedLimitKmh: 15,
    distToNextLimit: 0,
    signalAspect: 'proceed',
    clearAheadDist: 200,
    headlights: true,
    wipers: false,
    strapSwing: 0,
    strapSwingVel: 0,
    odometer: 0,
    jointAccum: 0,
  };
}

/** Bascule l'inverseur uniquement lorsque la rame est pratiquement immobile. */
export function setTramReverser(state: TramPhysicsState, next: TramReverser): boolean {
  if (Math.abs(state.speed) > 0.35) return false;
  state.reverser = next;
  if (next === 0 && state.notch > 0) state.notch = 0;
  return true;
}

/** Ouvre ou ferme les portes d'un côté (verrouillé si vitesse > 0,6 m/s ≈ 2 km/h). */
export function setTramDoors(state: TramPhysicsState, side: 'left' | 'right', open: boolean): boolean {
  if (open && Math.abs(state.speed) > 0.65) return false;
  if (side === 'left') state.doorsLeftTarget = open;
  else state.doorsRightTarget = open;
  return true;
}

/** Vérifie si au moins une porte est ouverte ou en mouvement. */
export function areDoorsOpenOrMoving(state: TramPhysicsState): boolean {
  return state.doorsLeft > 0.02 || state.doorsRight > 0.02 || state.doorsLeftTarget || state.doorsRightTarget;
}

/** Déplace le cran du manipulateur (-5..+5). */
export function stepTramNotch(state: TramPhysicsState, delta: -1 | 1): TramNotch {
  const next = clamp(state.notch + delta, -5, 5) as TramNotch;
  state.notch = next;
  state.emergencyBrake = next === -5;
  return next;
}

/** Recherche la prochaine limitation de vitesse différente dans les 120 m en aval. */
export function lookaheadSpeedLimit(
  track: TramTrack,
  s: number,
  travelSign: 1 | -1
): { currentKmh: number; nextKmh: number; dist: number } {
  const cur = sampleTrack(track, s).speedLimitKmh;
  for (let d = 6; d <= 120; d += 6) {
    const probeS = s + travelSign * d;
    if (probeS <= 0 || probeS >= track.length) break;
    const lim = sampleTrack(track, probeS).speedLimitKmh;
    if (lim !== cur) {
      return { currentKmh: cur, nextKmh: lim, dist: d };
    }
  }
  return { currentKmh: cur, nextKmh: cur, dist: 120 };
}

/**
 * Fait avancer la physique d'une rame d'un pas `dt` (secondes).
 * Retourne `{ railJointHit: boolean, accel: number }` pour piloter l'audio et les effets.
 */
export function stepTramPhysics(
  state: TramPhysicsState,
  input: TramControlStepInput
): { railJointHit: boolean; accel: number; atTrackEnd: boolean } {
  const dt = Math.min(0.05, Math.max(0.001, input.dt));

  // 0. Pilotage continu simplifié (Z avancer / S freiner puis reculer, sans bascule de cabine)
  let playerThrustDir: -1 | 0 | 1 = 0;
  let playerBraking = false;
  const useDirectDriver = Boolean(input.isPlayer && input.driverInput);
  if (useDirectDriver && input.driverInput) {
    const fwd = clamp(input.driverInput.throttle, 0, 1);
    const bwd = clamp(input.driverInput.brake, 0, 1);
    const cabDir: -1 | 1 = state.reverser < 0 ? -1 : 1;
    const forwardVel = state.speed * cabDir;
    if (fwd > 0.05) {
      if (state.emergencyBrake && !areDoorsOpenOrMoving(state)) {
        state.emergencyBrake = false;
      }
      if (forwardVel < -0.18) {
        playerBraking = true;
        state.notch = -3;
      } else {
        playerThrustDir = cabDir;
        state.notch = 4;
      }
    } else if (bwd > 0.05) {
      if (forwardVel > 0.18) {
        playerBraking = true;
        state.notch = -3;
      } else {
        if (state.emergencyBrake && !areDoorsOpenOrMoving(state)) {
          state.emergencyBrake = false;
        }
        playerThrustDir = (cabDir === 1 ? -1 : 1) as -1 | 1;
        state.notch = 3;
      }
    } else if (!state.emergencyBrake) {
      state.notch = 0;
      if (Math.abs(state.speed) < 0.22) state.speed = 0;
    }
  }

  // 1. Animation fluide des portes coulissantes (~1,4 s d'ouverture/fermeture)
  const doorRate = 1 / 1.35;
  state.doorsLeft = clamp(
    state.doorsLeft + (state.doorsLeftTarget ? doorRate : -doorRate) * dt,
    0,
    1
  );
  state.doorsRight = clamp(
    state.doorsRight + (state.doorsRightTarget ? doorRate : -doorRate) * dt,
    0,
    1
  );

  // 2. Lecture de la limite courante et anticipée (utilisée uniquement pour l'IA)
  const travelSign: 1 | -1 = state.speed < -0.05 ? -1 : state.reverser < 0 ? -1 : 1;
  const lim = lookaheadSpeedLimit(input.track, state.s, travelSign);
  state.speedLimitKmh = lim.currentKmh;
  state.nextSpeedLimitKmh = lim.nextKmh;
  state.distToNextLimit = lim.dist;
  state.signalAspect = input.signalAspect;
  state.clearAheadDist = input.clearAheadDist;

  const absSpeed = Math.abs(state.speed);
  const speedKmh = absSpeed * 3.6;
  const doorsLocked = areDoorsOpenOrMoving(state);

  // 3. Sécurité ferroviaire : cantonnement anti-collision et feu d'enclenchement (zéro survitesse côté joueur)
  state.overspeed = input.isPlayer ? false : speedKmh > state.speedLimitKmh + 3.0;
  let forceBrake = false;
  let forceEmergency = state.emergencyBrake || state.notch === -5;

  // Anti-collision strict entre rames (cantonnement + croisements T1/T2)
  const stoppingDist = (absSpeed * absSpeed) / (2 * 1.45) + 16;
  if (input.clearAheadDist < 18 && absSpeed > 0.1) {
    forceEmergency = true;
  } else if (input.clearAheadDist < stoppingDist) {
    forceBrake = true;
  }

  // Contrôle de vitesse réservé uniquement aux rames IA ; enclenchement signal R17 pour tous
  if (!input.isPlayer && speedKmh > state.speedLimitKmh + 2) {
    forceBrake = true;
  }
  if (input.signalAspect === 'stop' && input.distToSignal > 1 && input.distToSignal < Math.max(16, stoppingDist - 6)) {
    forceBrake = true;
  }
  state.atpIntervening = (forceBrake || forceEmergency) && !state.emergencyBrake && !playerBraking && state.notch >= 0;

  // 4. Calcul de l'accélération longitudinale avec gravité en pente 3D & adhérence neige alpine
  const curSample = sampleTrack(input.track, state.s);
  const railGrip = curSample.x < -515 && curSample.gradeKind !== 'tunnel' ? 0.74 : 1.0;
  const slopeGravity = Math.abs(curSample.pitch) > 0.01 ? -Math.sin(curSample.pitch) * 4.4 : 0;
  const curveDrag = Math.abs(curSample.curvature) * absSpeed * 0.42;
  const rollingDrag = 0.045 + 0.0012 * absSpeed * absSpeed + curveDrag;

  let accel = 0;
  if (forceEmergency) {
    // Frein électromagnétique sur rail : décélération puissante jusqu'à arrêt net
    const decel = 3.35 * (0.8 + 0.2 * railGrip);
    if (absSpeed <= decel * dt) {
      accel = -state.speed / dt;
      state.speed = 0;
    } else {
      accel = -Math.sign(state.speed) * decel;
      state.speed += accel * dt;
    }
  } else if (doorsLocked) {
    // Verrouillage portes : immobilisation de maintien (frein d'immobilisation)
    const hold = 2.6;
    if (absSpeed <= hold * dt) {
      accel = -state.speed / dt;
      state.speed = 0;
    } else {
      accel = -Math.sign(state.speed) * hold;
      state.speed += accel * dt;
    }
  } else if (forceBrake || playerBraking || (!useDirectDriver && state.notch < 0)) {
    const brakePower = forceBrake ? 0.85 : playerBraking ? 0.8 : Math.abs(state.notch) / 4;
    const decel = (0.45 + brakePower * 1.45) * railGrip + rollingDrag;
    if (absSpeed <= decel * dt) {
      accel = -state.speed / dt;
      state.speed = 0;
    } else {
      accel = -Math.sign(state.speed) * decel;
      state.speed += accel * dt;
    }
  } else if (useDirectDriver && playerThrustDir !== 0) {
    const isReverse = playerThrustDir !== (state.reverser < 0 ? -1 : 1);
    const throttle = isReverse ? 0.65 : 0.85;
    const speedRatio = clamp(absSpeed / TRAM_MAX_SPEED_MPS, 0, 1);
    const maxAccel = 1.42 * RAIL_TRACTION_MULTIPLIER * railGrip * (1 - 0.35 * speedRatio);
    const thrust = playerThrustDir * throttle * maxAccel;
    const drag = Math.sign(state.speed || playerThrustDir) * rollingDrag;
    accel = thrust - drag + slopeGravity;
    state.speed = clamp(state.speed + accel * dt, -TRAM_MAX_SPEED_MPS * 0.6, TRAM_MAX_SPEED_MPS);
  } else if (!useDirectDriver && state.notch > 0 && state.reverser !== 0) {
    const throttle = state.notch / 5;
    // Effort de traction progressif (couple électrique fort au démarrage, décroissant à haute vitesse)
    const speedRatio = clamp(absSpeed / TRAM_MAX_SPEED_MPS, 0, 1);
    const maxAccel = 1.32 * RAIL_TRACTION_MULTIPLIER * railGrip * (1 - 0.35 * speedRatio);
    const thrust = state.reverser * throttle * maxAccel;
    const drag = Math.sign(state.speed || state.reverser) * rollingDrag;
    accel = thrust - drag + slopeGravity;
    state.speed = clamp(state.speed + accel * dt, -TRAM_MAX_SPEED_MPS * 0.6, TRAM_MAX_SPEED_MPS);
  } else {
    // Roue libre (cran 0) : ralentissement très doux par frottement acier sur acier
    if (absSpeed <= rollingDrag * dt) {
      accel = -state.speed / dt;
      state.speed = 0;
    } else {
      accel = -Math.sign(state.speed) * rollingDrag;
      state.speed += accel * dt;
    }
  }

  // Plafond mécanique INVARIANT : aucune branche (traction, gravité en pente,
  // roue libre, freinage ATP) ne doit laisser la rame au-delà de sa vitesse
  // maximale. Sans cette borne de sortie, une rame déjà au-dessus du plafond
  // (ex. survie d'une descente) n'était ramenée que par décélération douce.
  state.speed = clamp(state.speed, -TRAM_MAX_SPEED_MPS * 0.6, TRAM_MAX_SPEED_MPS);

  // 5. Intégration le long de l'abscisse curviligne `s`
  const prevS = state.s;
  const ds = state.speed * dt;
  // Demi-longueur réelle de la rame : 12,5 m convenait au tram (23,6 m) mais pas au
  // métro (31,2 m), dont l'avant dépassait le butoir de plus de 3 m.
  const margin = Math.max(2, input.halfLength ?? 12.5);
  const minS = Math.min(margin, input.track.length * 0.25);
  const maxS = Math.max(minS, input.track.length - margin);
  let nextS = prevS + ds;
  let atTrackEnd = false;

  if (nextS >= maxS) {
    nextS = maxS;
    if (state.speed > 0) {
      state.speed = 0;
      atTrackEnd = true;
    }
  } else if (nextS <= minS) {
    nextS = minS;
    if (state.speed < 0) {
      state.speed = 0;
      atTrackEnd = true;
    }
  }

  const moved = Math.abs(nextS - prevS);
  state.s = nextS;
  state.odometer += moved;
  state.jointAccum += moved;

  // Claquement de joint de rail tous les 18 m
  let railJointHit = false;
  if (state.jointAccum >= 18.0) {
    state.jointAccum -= 18.0;
    railJointHit = absSpeed > 1.8;
  }

  // 6. Pendule physique des poignées suspendues (réagit à l'accélération et au freinage)
  const targetSwing = clamp(-accel * 0.14, -0.34, 0.34);
  const springK = 22;
  const damping = 5.4;
  state.strapSwingVel += ((targetSwing - state.strapSwing) * springK - state.strapSwingVel * damping) * dt;
  state.strapSwing = clamp(state.strapSwing + state.strapSwingVel * dt, -0.42, 0.42);

  return { railJointHit, accel, atTrackEnd };
}

/**
 * Calcule les poses exactes des 4 bogies (tous posés sur le rail), des 3 caisses articulées
 * et des 2 soufflets d'intercirculation pour une abscisse centrale `centerS`.
 */
export function computeTramArticulation(track: TramTrack, centerS: number): TramArticulation {
  const b0 = sampleTrack(track, centerS + BOGIE_OFFSETS[0]);
  const b1 = sampleTrack(track, centerS + BOGIE_OFFSETS[1]);
  const b2 = sampleTrack(track, centerS + BOGIE_OFFSETS[2]);
  const b3 = sampleTrack(track, centerS + BOGIE_OFFSETS[3]);

  const makeBogie = (smp: ReturnType<typeof sampleTrack>): BogiePose => ({
    s: smp.s,
    x: smp.x,
    y: smp.y,
    z: smp.z,
    yaw: smp.yaw,
    pitch: smp.pitch,
    curvature: smp.curvature,
  });

  const pitchBetween = (a: ReturnType<typeof sampleTrack>, b: ReturnType<typeof sampleTrack>) =>
    Math.atan2(a.y - b.y, Math.max(0.5, Math.hypot(a.x - b.x, a.z - b.z)));

  // Caisse avant (entre bogie 0 et avant du soufflet avant)
  const frontMid = sampleTrack(track, centerS + 7.5);
  const frontCar: CarBodyPose = {
    x: frontMid.x,
    y: frontMid.y,
    z: frontMid.z,
    yaw: Math.atan2(b0.x - b1.x, b0.z - b1.z),
    pitch: pitchBetween(b0, b1),
  };

  // Caisse centrale (entre bogie 1 et bogie 2)
  const centerCar: CarBodyPose = {
    x: (b1.x + b2.x) * 0.5,
    y: (b1.y + b2.y) * 0.5,
    z: (b1.z + b2.z) * 0.5,
    yaw: Math.atan2(b1.x - b2.x, b1.z - b2.z),
    pitch: pitchBetween(b1, b2),
  };

  // Caisse arrière (entre soufflet arrière et bogie 3)
  const rearMid = sampleTrack(track, centerS - 7.5);
  const rearCar: CarBodyPose = {
    x: rearMid.x,
    y: rearMid.y,
    z: rearMid.z,
    yaw: Math.atan2(b2.x - b3.x, b2.z - b3.z),
    pitch: pitchBetween(b2, b3),
  };

  // Soufflets d'intercirculation centrés aux articulations (+3,6 m et -3,6 m)
  const jFront = sampleTrack(track, centerS + 3.6);
  const jRear = sampleTrack(track, centerS - 3.6);

  const maxCurvature = Math.max(
    Math.abs(b0.curvature),
    Math.abs(b1.curvature),
    Math.abs(b2.curvature),
    Math.abs(b3.curvature)
  );

  return {
    bogies: [makeBogie(b0), makeBogie(b1), makeBogie(b2), makeBogie(b3)],
    cars: [frontCar, centerCar, rearCar],
    joints: [
      { x: jFront.x, y: jFront.y, z: jFront.z, yaw: jFront.yaw, pitch: jFront.pitch },
      { x: jRear.x, y: jRear.y, z: jRear.z, yaw: jRear.yaw, pitch: jRear.pitch },
    ],
    maxCurvature,
  };
}

/** Calcule les poses exactes des 5 bogies et 4 caisses articulées d'une rame de Métro (31,2 m). */
export function computeMetroArticulation(track: TramTrack, centerS: number): MetroArticulation {
  const bOffs = [12.4, 6.2, 0.0, -6.2, -12.4] as const;
  const b = bOffs.map((o) => sampleTrack(track, centerS + o));
  const makeBogie = (smp: ReturnType<typeof sampleTrack>): BogiePose => ({
    s: smp.s,
    x: smp.x,
    y: smp.y,
    z: smp.z,
    yaw: smp.yaw,
    pitch: smp.pitch,
    curvature: smp.curvature,
  });
  const makeCar = (a: ReturnType<typeof sampleTrack>, c: ReturnType<typeof sampleTrack>, midOff: number): CarBodyPose => {
    const mid = sampleTrack(track, centerS + midOff);
    return {
      x: mid.x,
      y: mid.y,
      z: mid.z,
      yaw: Math.atan2(a.x - c.x, a.z - c.z),
      pitch: Math.atan2(a.y - c.y, Math.max(0.5, Math.hypot(a.x - c.x, a.z - c.z))),
    };
  };
  const jOffs = [7.8, 0.0, -7.8] as const;
  const joints = jOffs.map((o) => {
    const j = sampleTrack(track, centerS + o);
    return { x: j.x, y: j.y, z: j.z, yaw: j.yaw, pitch: j.pitch };
  }) as [CarBodyPose, CarBodyPose, CarBodyPose];

  return {
    bogies: [makeBogie(b[0]), makeBogie(b[1]), makeBogie(b[2]), makeBogie(b[3]), makeBogie(b[4])],
    cars: [makeCar(b[0], b[1], 11.7), makeCar(b[1], b[2], 3.9), makeCar(b[2], b[3], -3.9), makeCar(b[3], b[4], -11.7)],
    joints,
    maxCurvature: Math.max(...b.map((p) => Math.abs(p.curvature))),
  };
}

/**
 * Calcule le cran de conduite IA réaliste pour desservir les arrêts en douceur,
 * respecter les limitations de vitesse, les feux R17 et le cantonnement.
 */
export function computeAiTramNotch(
  state: TramPhysicsState,
  distToNextStop: number,
  stoppingAtStation: boolean
): TramNotch {
  if (state.emergencyBrake || state.clearAheadDist < 18) return -5;
  if (areDoorsOpenOrMoving(state)) return 0;

  const limitMps = state.speedLimitKmh / 3.6;
  const nextLimitMps = state.nextSpeedLimitKmh / 3.6;
  let targetSpeed = limitMps * 0.94;

  // Anticipation d'une zone plus lente en aval
  if (nextLimitMps < targetSpeed && state.distToNextLimit < 75) {
    const brakeAllowed = Math.sqrt(Math.max(0, nextLimitMps * nextLimitMps + 2 * 0.85 * Math.max(0, state.distToNextLimit - 6)));
    targetSpeed = Math.min(targetSpeed, brakeAllowed);
  }

  // Approche douce d'une station (arrêt au mètre près devant le quai de 24 m)
  if (stoppingAtStation && distToNextStop < 90) {
    if (distToNextStop <= 0.65) return -3;
    const stopSpeed = Math.sqrt(Math.max(0, 2 * 0.82 * Math.max(0, distToNextStop - 0.35)));
    targetSpeed = Math.min(targetSpeed, stopSpeed);
  }

  // Respect du cantonnement derrière la rame précédente / joueur
  if (state.clearAheadDist < 75) {
    const safeSpeed = Math.sqrt(Math.max(0, 2 * 0.9 * Math.max(0, state.clearAheadDist - 22)));
    targetSpeed = Math.min(targetSpeed, safeSpeed);
  }

  // Signal R17 fermé
  if (state.signalAspect === 'stop') {
    targetSpeed = Math.min(targetSpeed, 2.5);
  }

  const err = targetSpeed - state.speed;
  if (err > 3.5) return 5;
  if (err > 2.0) return 4;
  if (err > 0.9) return 3;
  if (err > 0.35) return 2;
  if (err > 0.1) return 1;
  if (err > -0.25) return 0;
  if (err > -1.0) return -1;
  if (err > -2.2) return -2;
  if (err > -3.8) return -3;
  return -4;
}
