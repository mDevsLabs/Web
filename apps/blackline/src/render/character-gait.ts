/**
 * ============================================================================
 * CINÉMATIQUE PROCÉDURALE DE DÉMARCHE & POSTURE DES PNJ (PUR TS, TESTABLE)
 * ============================================================================
 *
 * Calcule une démarche humaine réaliste et individualisée à partir de la
 * vitesse réelle au sol (zéro patinage), du style de marche de l'archétype
 * et de la posture (calme, alerte, combat, fuite, accroupi) :
 *  - Articulation hanche + genou (flexion arrière en phase pendulaire,
 *    amorti léger à la pose du talon) ;
 *  - Oscillation verticale double-fréquence du bassin & léger déhanchement ;
 *  - Contre-rotation du buste/épaules et inclinaison avant proportionnelle ;
 *  - Micro-regards naturels de la tête ;
 *  - Cycle léger dédié au LOD moyen (20–60 m) pour éviter les silhouettes figées.
 */

import { clamp } from '../math.ts';

export type GaitStyle = 'stroll' | 'brisk' | 'heavy' | 'guard' | 'tactical' | 'panic';

export interface GaitPose {
  leftHipX: number;
  rightHipX: number;
  leftHipZ: number;
  rightHipZ: number;
  leftKneeX: number;
  rightKneeX: number;
  leftFootX: number;
  rightFootX: number;
  pelvisBobY: number;
  hipSwayZ: number;
  torsoYaw: number;
  torsoPitch: number;
  headYaw: number;
  headPitch: number;
  leftArmSwing: number;
  rightArmSwing: number;
  leftElbowFlex: number;
  rightElbowFlex: number;
  midBobY: number;
  midRollZ: number;
  midPitchX: number;
}

interface GaitParams {
  strideAmp: number;
  kneeFlexAmp: number;
  bobAmp: number;
  swayAmp: number;
  torsoTwist: number;
  armAmp: number;
  leanForward: number;
  cadenceMul: number;
}

const GAIT_PROFILES: Record<GaitStyle, GaitParams> = {
  stroll: {
    strideAmp: 0.44,
    kneeFlexAmp: 0.68,
    bobAmp: 0.026,
    swayAmp: 0.024,
    torsoTwist: 0.065,
    armAmp: 0.36,
    leanForward: 0.025,
    cadenceMul: 1.55,
  },
  brisk: {
    strideAmp: 0.56,
    kneeFlexAmp: 0.82,
    bobAmp: 0.032,
    swayAmp: 0.022,
    torsoTwist: 0.085,
    armAmp: 0.48,
    leanForward: 0.055,
    cadenceMul: 1.72,
  },
  heavy: {
    strideAmp: 0.42,
    kneeFlexAmp: 0.62,
    bobAmp: 0.03,
    swayAmp: 0.036,
    torsoTwist: 0.055,
    armAmp: 0.32,
    leanForward: 0.04,
    cadenceMul: 1.42,
  },
  guard: {
    strideAmp: 0.48,
    kneeFlexAmp: 0.72,
    bobAmp: 0.024,
    swayAmp: 0.018,
    torsoTwist: 0.05,
    armAmp: 0.3,
    leanForward: 0.035,
    cadenceMul: 1.6,
  },
  tactical: {
    strideAmp: 0.52,
    kneeFlexAmp: 0.88,
    bobAmp: 0.02,
    swayAmp: 0.016,
    torsoTwist: 0.04,
    armAmp: 0.24,
    leanForward: 0.095,
    cadenceMul: 1.78,
  },
  panic: {
    strideAmp: 0.78,
    kneeFlexAmp: 1.08,
    bobAmp: 0.046,
    swayAmp: 0.042,
    torsoTwist: 0.11,
    armAmp: 0.68,
    leanForward: 0.14,
    cadenceMul: 1.95,
  },
};

/** Associe un style de démarche cohérent à l'archétype et à la posture courante. */
export function resolveGaitStyle(archetype: string | undefined, posture: string | undefined): GaitStyle {
  if (posture === 'fleeing' || posture === 'sheltering' || posture === 'panic') return 'panic';
  if (posture === 'hostile' || posture === 'flanking' || posture === 'taking_cover' || posture === 'defending') {
    return 'tactical';
  }
  if (archetype === 'executive' || archetype === 'medic') return 'brisk';
  if (archetype === 'worker' || archetype === 'mariner') return 'heavy';
  if (archetype === 'civic_guard' || archetype === 'rescue_agent' || archetype === 'ally_unit' || archetype === 'elite_unit') {
    return 'guard';
  }
  return 'stroll';
}

/** Fait avancer la phase de marche à partir de la vitesse horizontale réelle (m/s). */
export function advanceWalkPhase(currentPhase: number, speed: number, dt: number, style: GaitStyle): number {
  if (speed <= 0.18) return currentPhase;
  const cfg = GAIT_PROFILES[style];
  // Fréquence angulaire proportionnelle à la vitesse réelle : les pieds ne patinent pas.
  const omega = clamp(speed * cfg.cadenceMul, 2.2, 14.5);
  return (currentPhase + omega * dt) % (Math.PI * 200);
}

/** Calcule l'angle de flexion arrière du genou (<= 0 en repère Three.js vers -Z). */
function computeKneeBend(legPhase: number, moveWeight: number, maxFlex: number, crouch: boolean): number {
  // Phase pendulaire (jambe qui passe vers l'avant : cos > 0 alors que sin monte de -1 à +1)
  const swingLift = Math.max(0, Math.sin(legPhase - 0.85));
  // Léger amorti à l'attaque du talon (sin proche de 1)
  const heelCushion = Math.max(0, Math.sin(legPhase - 0.25)) * 0.18;
  const base = crouch ? 0.42 : 0.04;
  return -(base + moveWeight * (swingLift * maxFlex + heelCushion));
}

/** Calcule la pose articulée complète pour un PNJ à cet instant. */
export function computeGaitPose(
  walkPhase: number,
  speed: number,
  style: GaitStyle,
  crouch: boolean,
  seed: number,
  time: number,
  searching = false,
  forwardVel?: number,
  strafeVel?: number
): GaitPose {
  const cfg = GAIT_PROFILES[style];
  const moveWeight = clamp((speed - 0.18) / 2.2, 0, 1);
  const sprintBoost = clamp((speed - 3.6) / 3.5, 0, 1);
  const crouchScale = crouch ? 0.62 : 1;

  // Décomposition avant/arrière + déplacement latéral dans le repère de l'acteur (zéro patinage)
  const fwdSigned = forwardVel ?? speed;
  const strSigned = strafeVel ?? 0;
  const fwdRatio = speed > 0.14 ? clamp(fwdSigned / speed, -1, 1) : 1;
  const strRatio = speed > 0.14 ? clamp(strSigned / speed, -1, 1) : 0;
  const reverseBlend = clamp((-fwdRatio - 0.08) / 0.45, 0, 1);
  const sagittalDirection = 1 - 2 * reverseBlend;
  const sagittalScale = clamp(Math.abs(fwdRatio) + 0.28 * (1 - Math.abs(fwdRatio)), 0.28, 1);

  const stride = (cfg.strideAmp + sprintBoost * 0.22) * moveWeight * crouchScale * sagittalScale * sagittalDirection;
  const leftHipX = Math.sin(walkPhase) * stride + (crouch ? 0.26 : 0);
  const rightHipX = Math.sin(walkPhase + Math.PI) * stride + (crouch ? 0.26 : 0);

  // Pas latéraux en crabe sans croisement des jambes
  const strafeAmp = (cfg.strideAmp * 0.42 + sprintBoost * 0.08) * moveWeight * crouchScale * Math.abs(strRatio);
  const leftHipZ = -((Math.sin(walkPhase) * 0.5 + 0.5) * 0.85 + 0.15 * Math.max(0, -strRatio)) * strafeAmp;
  const rightHipZ = ((Math.sin(walkPhase + Math.PI) * 0.5 + 0.5) * 0.85 + 0.15 * Math.max(0, strRatio)) * strafeAmp;

  const kneeAmp = (cfg.kneeFlexAmp + sprintBoost * 0.24) * crouchScale;
  const leftKneeFwd = computeKneeBend(walkPhase, moveWeight, kneeAmp, crouch);
  const leftKneeRev = computeKneeBend(-walkPhase, moveWeight, kneeAmp, crouch);
  const rightKneeFwd = computeKneeBend(walkPhase + Math.PI, moveWeight, kneeAmp, crouch);
  const rightKneeRev = computeKneeBend(-(walkPhase + Math.PI), moveWeight, kneeAmp, crouch);
  const leftKneeX = leftKneeFwd * (1 - reverseBlend) + leftKneeRev * reverseBlend;
  const rightKneeX = rightKneeFwd * (1 - reverseBlend) + rightKneeRev * reverseBlend;

  // Articulation des chevilles : attaque du talon en pose, poussée des orteils au décollement
  const footActive = moveWeight > 0.04 || crouch ? 1 : 0;
  const leftFootX = footActive
    ? clamp(
        -(leftHipX + leftKneeX) * (0.45 + 0.35 * moveWeight) +
          Math.sin(walkPhase) * 0.16 * sagittalDirection * moveWeight,
        -0.48,
        0.52
      )
    : 0;
  const rightFootX = footActive
    ? clamp(
        -(rightHipX + rightKneeX) * (0.45 + 0.35 * moveWeight) +
          Math.sin(walkPhase + Math.PI) * 0.16 * sagittalDirection * moveWeight,
        -0.48,
        0.52
      )
    : 0;

  // Double fréquence : le bassin monte à chaque mi-pas et s'abaisse au contact
  const idleBreath = Math.sin(time * 2.0 + seed * 0.7) * 0.007;
  const pelvisBobY = moveWeight > 0.02
    ? Math.abs(Math.sin(walkPhase)) * cfg.bobAmp * moveWeight * crouchScale + idleBreath * (1 - moveWeight)
    : idleBreath;

  const hipSwayZ = (Math.sin(walkPhase) * cfg.swayAmp + strRatio * 0.028) * moveWeight;
  const torsoYaw = -Math.sin(walkPhase) * cfg.torsoTwist * moveWeight * sagittalDirection;
  const torsoPitch =
    -(cfg.leanForward * fwdRatio + sprintBoost * 0.06 * Math.max(0, fwdRatio)) * moveWeight -
    (crouch ? 0.14 : 0);

  // Bras en opposition de phase avec la jambe homolatérale + flexion naturelle du coude
  const armWave = Math.sin(walkPhase) * (cfg.armAmp + sprintBoost * 0.18) * moveWeight * sagittalDirection;
  const idleArm = Math.sin(time * 1.6 + seed) * 0.035 * (1 - moveWeight);
  const leftArmSwing = -armWave + idleArm;
  const rightArmSwing = armWave - idleArm;
  const leftElbowFlex = -(0.14 + Math.max(0, leftArmSwing) * 0.42 + sprintBoost * 0.35 * moveWeight);
  const rightElbowFlex = -(0.14 + Math.max(0, rightArmSwing) * 0.42 + sprintBoost * 0.35 * moveWeight);

  // Micro-regards naturels de la tête (stabilisation en marche + curiosité à l'arrêt)
  const glance = Math.sin(time * 0.55 + seed * 1.9) * Math.sin(time * 0.23 + seed * 0.7);
  const headYaw = searching
    ? Math.sin(time * 1.45 + seed) * 0.28
    : glance * (moveWeight > 0.2 ? 0.14 : 0.24);
  const headPitch = Math.sin(time * 0.9 + seed) * 0.03 - torsoPitch * 0.35;

  return {
    leftHipX,
    rightHipX,
    leftHipZ,
    rightHipZ,
    leftKneeX,
    rightKneeX,
    leftFootX,
    rightFootX,
    pelvisBobY,
    hipSwayZ,
    torsoYaw,
    torsoPitch,
    headYaw,
    headPitch,
    leftArmSwing,
    rightArmSwing,
    leftElbowFlex,
    rightElbowFlex,
    midBobY: pelvisBobY * 1.15,
    midRollZ: hipSwayZ * 1.35,
    midPitchX: torsoPitch * 0.8,
  };
}
