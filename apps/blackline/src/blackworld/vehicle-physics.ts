/**
 * ============================================================================
 * PHYSIQUE DES VÉHICULES PILOTABLES — VOITURES & MOTOS (BLACKOWL)
 * ============================================================================
 *
 * Module pur (zéro Three.js, 100 % testable) partagé par le contrôleur de
 * conduite, le trafic et les effets :
 *  - Modèle « bicyclette » : accélération, freinage, marche arrière, boost ;
 *  - Adhérence latérale bornée, frein à main → glisse / drift ;
 *  - Inclinaison de la moto dans les virages, roulis/tangage de la caisse ;
 *  - Suspension ressort-amortisseur excitée par l'accélération et les chocs ;
 *  - Collisions contre les colliders (OBB compris) et entre véhicules :
 *    expulsion, rebond, frottement, rotation selon le point d'impact ;
 *  - Dégâts (véhicule et occupant) selon la vitesse d'impact.
 *
 * Repère : `yaw` suit `rotation.y` de Three.js avec l'avant sur l'axe local +Z.
 * Avant = (sin yaw, cos yaw) ; droite = (−cos yaw, sin yaw).
 * `steer` > 0 tourne à droite (le yaw diminue en marche avant).
 */

import { clamp, damp } from '../math.ts';
import { nearBoxes } from '../spatial.ts';
import type { Box } from '../types.ts';
import { type CarVariant, vehicleFootprint } from './city-layout.ts';
import { personalVehicleById, type PersonalVehicleModelId } from './vehicle-catalog.ts';

export type VehicleKind = 'car' | 'motorcycle';

export interface VehicleSpec {
  kind: VehicleKind;
  variant: CarVariant;
  /** Masse relative (berline = 1) : répartit les impulsions entre véhicules. */
  mass: number;
  halfW: number;
  halfL: number;
  height: number;
  /** m/s */
  maxSpeed: number;
  reverseMax: number;
  /** m/s² */
  accel: number;
  brake: number;
  /** Multiplicateur d'accélération et de vitesse max pendant le boost. */
  boostMult: number;
  /** Braquage maximal des roues (rad). */
  steerMax: number;
  wheelBase: number;
  /** Amortissement de la vitesse latérale (1/s) : élevé = colle à la route. */
  grip: number;
  handbrakeGrip: number;
  /** Accélération latérale maximale transmissible (m/s²). */
  maxLateralAccel: number;
  drag: number;
  rolling: number;
  restitution: number;
  /** Inclinaison maximale (moto) ou roulis maximal de la caisse (voiture), rad. */
  maxLean: number;
  suspensionK: number;
  suspensionDamp: number;
  /** Points de vie de base (avant la difficulté). */
  baseHealth: number;
}

export interface VehicleState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  yawRate: number;
  /** Angle de braquage courant (rad), lissé. */
  steer: number;
  /** Moto : inclinaison ; voiture : roulis de caisse (rad, > 0 = penche à droite). */
  lean: number;
  pitch: number;
  /** Compression de suspension (m, > 0 = écrasée) et sa vitesse. */
  suspension: number;
  suspensionVel: number;
  drifting: boolean;
  /** Vrai quand les pneus laissent des traces (glisse, freinage fort, frein à main). */
  skidding: boolean;
}

export interface VehicleInput {
  /** −1 (frein / marche arrière) … 1 (accélérateur). */
  throttle: number;
  /** −1 (gauche) … 1 (droite). */
  steer: number;
  boost: boolean;
  handbrake: boolean;
}

export interface VehicleImpact {
  /** Vitesse le long de la normale au moment du choc (m/s, ≥ 0). */
  speed: number;
  nx: number;
  nz: number;
  x: number;
  z: number;
  box?: Box;
}

export const NO_INPUT: Readonly<VehicleInput> = { throttle: 0, steer: 0, boost: false, handbrake: false };

const GRAVITY = 9.81;
const MAX_SUBSTEP = 1 / 60;
/** Les obstacles plus bas sont franchis (bordures, plaques, petits décors). */
const STEP_HEIGHT = 0.32;

export function vehicleKind(variant: CarVariant): VehicleKind {
  return variant === 'motorcycle' ? 'motorcycle' : 'car';
}

/** Caractéristiques de conduite d'un modèle (encombrement partagé avec le rendu). */
export function vehicleSpecFor(variant: CarVariant): VehicleSpec {
  const fp = vehicleFootprint(variant);
  const base = {
    variant,
    halfW: fp.width / 2,
    halfL: fp.length / 2,
    height: fp.height,
    wheelBase: fp.length * 0.62,
    drag: 0.0016,
    rolling: 0.55,
    handbrakeGrip: 0.9,
    suspensionK: 120,
    suspensionDamp: 14,
  };
  switch (variant) {
    case 'motorcycle':
      return {
        ...base,
        kind: 'motorcycle',
        mass: 0.28,
        maxSpeed: 46,
        reverseMax: 2.5,
        accel: 13,
        brake: 20,
        boostMult: 1.3,
        steerMax: 0.5,
        wheelBase: 1.42,
        grip: 11,
        handbrakeGrip: 2.4,
        maxLateralAccel: 11.5,
        drag: 0.0013,
        restitution: 0.2,
        maxLean: 0.78,
        suspensionK: 150,
        suspensionDamp: 12,
        baseHealth: 380,
      };
    case 'truck':
    case 'bus':
      return {
        ...base,
        kind: 'car',
        mass: variant === 'bus' ? 4.2 : 3.6,
        maxSpeed: 16.5,
        reverseMax: 4.2,
        accel: 3.4,
        brake: 9,
        boostMult: 1.1,
        steerMax: 0.5,
        grip: 7,
        handbrakeGrip: 1.6,
        maxLateralAccel: 5.5,
        restitution: 0.12,
        maxLean: 0.08,
        suspensionK: 70,
        suspensionDamp: 11,
        baseHealth: 1600,
      };
    case 'van':
    case 'utility':
    case 'ambulance':
      return {
        ...base,
        kind: 'car',
        mass: 1.7,
        maxSpeed: 22,
        reverseMax: 5.8,
        accel: 5.2,
        brake: 13,
        boostMult: 1.14,
        steerMax: 0.56,
        grip: 8,
        maxLateralAccel: 7.5,
        restitution: 0.18,
        maxLean: 0.1,
        baseHealth: 1050,
      };
    case 'suv':
    case 'patrol':
      return {
        ...base,
        kind: 'car',
        mass: variant === 'suv' ? 1.35 : 1.15,
        maxSpeed: variant === 'patrol' ? 29 : 25.5,
        reverseMax: 6.5,
        accel: variant === 'patrol' ? 7.4 : 6.4,
        brake: 16,
        boostMult: 1.18,
        steerMax: 0.6,
        grip: 9,
        maxLateralAccel: 9,
        restitution: 0.22,
        maxLean: 0.075,
        baseHealth: 880,
      };
    default:
      return {
        ...base,
        kind: 'car',
        mass: 1,
        maxSpeed: 27,
        reverseMax: 6.5,
        accel: 7.0,
        brake: 16,
        boostMult: 1.18,
        steerMax: 0.62,
        grip: 9.5,
        maxLateralAccel: 9.5,
        restitution: 0.25,
        maxLean: 0.06,
        baseHealth: 760,
      };
  }
}

/** Retourne les caractéristiques de conduite personnalisées d'un modèle de la boutique. */
export function personalVehicleSpec(modelId: PersonalVehicleModelId): VehicleSpec {
  const catalog = personalVehicleById(modelId);
  const base = vehicleSpecFor(catalog.baseVariant);
  return {
    ...base,
    maxSpeed: Math.round(base.maxSpeed * catalog.speedMult),
    accel: Math.round(base.accel * catalog.accelMult * 10) / 10,
    baseHealth: Math.round(base.baseHealth * catalog.healthMult),
  };
}

export function createVehicleState(x: number, z: number, yaw: number, y = 0): VehicleState {
  return {
    x,
    y,
    z,
    yaw,
    vx: 0,
    vz: 0,
    yawRate: 0,
    steer: 0,
    lean: 0,
    pitch: 0,
    suspension: 0,
    suspensionVel: 0,
    drifting: false,
    skidding: false,
  };
}

/** Vitesse signée le long de l'axe du véhicule (m/s, < 0 en marche arrière). */
export function forwardSpeed(s: VehicleState): number {
  return s.vx * Math.sin(s.yaw) + s.vz * Math.cos(s.yaw);
}

/** Vitesse latérale (m/s, > 0 = glisse vers la droite). */
export function lateralSpeed(s: VehicleState): number {
  return -s.vx * Math.cos(s.yaw) + s.vz * Math.sin(s.yaw);
}

export function vehicleSpeed(s: VehicleState): number {
  return Math.hypot(s.vx, s.vz);
}

/** Collider OBB solidaire de la carrosserie (même convention que le trafic). */
export function vehicleBox(s: VehicleState, spec: VehicleSpec, kind = 'vehicle'): Box {
  return {
    x: s.x,
    z: s.z,
    y: s.y,
    w: spec.halfW * 2,
    d: spec.halfL * 2,
    h: spec.height,
    rotY: s.yaw,
    obb: true,
    kind,
  } as Box;
}

/** Cercles couvrant l'empreinte (décalages le long de l'axe avant). */
function hullOffsets(spec: VehicleSpec): number[] {
  const r = spec.halfW;
  const reach = Math.max(0, spec.halfL - r);
  const n = Math.max(1, Math.ceil((reach * 2) / Math.max(0.4, r * 1.2)) + 1);
  if (n === 1) return [0];
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(-reach + (2 * reach * i) / (n - 1));
  return out;
}

/** Point de `box` le plus proche de (px, pz), OBB comprise. */
function closestOnBox(px: number, pz: number, b: Box): { x: number; z: number; inside: boolean } {
  if (b.obb && b.rotY) {
    const cos = Math.cos(b.rotY);
    const sin = Math.sin(b.rotY);
    const dx = px - b.x;
    const dz = pz - b.z;
    // Même convention que `pointInBoxXZ` (math.ts).
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    const cx = clamp(lx, -b.w / 2, b.w / 2);
    const cz = clamp(lz, -b.d / 2, b.d / 2);
    const inside = cx === lx && cz === lz;
    return { x: b.x + cx * cos + cz * sin, z: b.z - cx * sin + cz * cos, inside };
  }
  const cx = clamp(px, b.x - b.w / 2, b.x + b.w / 2);
  const cz = clamp(pz, b.z - b.d / 2, b.z + b.d / 2);
  return { x: cx, z: cz, inside: cx === px && cz === pz };
}

/** Sortie minimale d'un cercle dont le centre est À L'INTÉRIEUR d'une boîte. */
function insideExit(px: number, pz: number, b: Box): { nx: number; nz: number; depth: number } {
  const rot = b.obb && b.rotY ? b.rotY : 0;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const dx = px - b.x;
  const dz = pz - b.z;
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  const ex = b.w / 2 - Math.abs(lx);
  const ez = b.d / 2 - Math.abs(lz);
  // Normale locale vers la face la plus proche, ramenée dans le monde.
  const [lnx, lnz, depth] = ex < ez ? [Math.sign(lx) || 1, 0, ex] : [0, Math.sign(lz) || 1, ez];
  return { nx: lnx * cos + lnz * sin, nz: -lnx * sin + lnz * cos, depth };
}

function blocksVehicle(b: Box, s: VehicleState, spec: VehicleSpec): boolean {
  if (b.solid === false) return false;
  const bottom = b.y ?? 0;
  const top = bottom + b.h;
  // Une dalle basse franchissable (topWalkable) ne bloque pas le véhicule.
  if (b.topWalkable && top <= s.y + STEP_HEIGHT) return false;
  return top > s.y + STEP_HEIGHT && bottom < s.y + spec.height;
}

/** Applique une impulsion de choc au point (ox, oz) relatif au centre. */
function applyImpulse(s: VehicleState, spec: VehicleSpec, jx: number, jz: number, ox: number, oz: number): void {
  s.vx += jx;
  s.vz += jz;
  // Moment autour de +Y : τ = oz·Jx − ox·Jz, inertie d'une plaque rectangulaire.
  const inertia = (spec.halfL * spec.halfL + spec.halfW * spec.halfW) / 3;
  s.yawRate = clamp(s.yawRate + ((oz * jx - ox * jz) / inertia) * 0.55, -6, 6);
}

/**
 * Résout les collisions contre le décor ; renvoie le choc le plus violent de chaque boîte.
 */
export function resolveVehicleCollisions(s: VehicleState, spec: VehicleSpec, boxes: Box[]): VehicleImpact[] {
  const r = spec.halfW;
  const fx = Math.sin(s.yaw);
  const fz = Math.cos(s.yaw);
  const impacts = new Map<Box, VehicleImpact>();
  for (let pass = 0; pass < 2; pass++) {
    let moved = false;
    for (const off of hullOffsets(spec)) {
      const px = s.x + fx * off;
      const pz = s.z + fz * off;
      for (const b of nearBoxes(boxes, { x: px, z: pz }, r + 0.5)) {
        if (!blocksVehicle(b, s, spec)) continue;
        const c = closestOnBox(px, pz, b);
        let nx: number;
        let nz: number;
        let depth: number;
        if (c.inside) {
          ({ nx, nz, depth } = insideExit(px, pz, b));
          depth += r;
        } else {
          const dx = px - c.x;
          const dz = pz - c.z;
          const dist = Math.hypot(dx, dz);
          if (dist >= r || dist < 1e-6) continue;
          nx = dx / dist;
          nz = dz / dist;
          depth = r - dist;
        }
        // Levier du point de contact dans le repère du centre AVANT déplacement :
        // le calculer après `s.x += …` mélangeait position pré/post et pouvait
        // inverser le couple sur un impact frontal.
        const ox = px - s.x;
        const oz = pz - s.z;
        s.x += nx * depth;
        s.z += nz * depth;
        moved = true;
        const vn = s.vx * nx + s.vz * nz;
        if (vn < 0) {
          const j = -(1 + spec.restitution) * vn;
          // Frottement le long de la paroi (raclement).
          const tx = s.vx - vn * nx;
          const tz = s.vz - vn * nz;
          const scrape = Math.min(1, (0.25 * -vn) / Math.max(0.5, Math.hypot(tx, tz)));
          applyImpulse(s, spec, nx * j - tx * scrape, nz * j - tz * scrape, ox, oz);
          const prev = impacts.get(b);
          if (!prev || prev.speed < -vn) impacts.set(b, { speed: -vn, nx, nz, x: c.x, z: c.z, box: b });
        }
      }
    }
    if (!moved) break;
  }
  return [...impacts.values()];
}

/**
 * Choc entre deux véhicules (impulsion répartie selon la masse).
 * Renvoie la vitesse relative d'impact (0 si pas de contact).
 */
export function resolveVehiclePair(a: VehicleState, sa: VehicleSpec, b: VehicleState, sb: VehicleSpec): number {
  const afx = Math.sin(a.yaw);
  const afz = Math.cos(a.yaw);
  const bfx = Math.sin(b.yaw);
  const bfz = Math.cos(b.yaw);
  let best: { nx: number; nz: number; depth: number; oa: number; ob: number } | null = null;
  for (const oa of hullOffsets(sa)) {
    for (const ob of hullOffsets(sb)) {
      const dx = a.x + afx * oa - (b.x + bfx * ob);
      const dz = a.z + afz * oa - (b.z + bfz * ob);
      const dist = Math.hypot(dx, dz);
      const depth = sa.halfW + sb.halfW - dist;
      if (depth > 0 && (!best || depth > best.depth)) {
        const n = dist > 1e-6 ? { nx: dx / dist, nz: dz / dist } : { nx: 1, nz: 0 };
        best = { ...n, depth, oa, ob };
      }
    }
  }
  if (!best) return 0;
  const { nx, nz, depth } = best;
  const inv = 1 / sa.mass + 1 / sb.mass;
  const shareA = 1 / sa.mass / inv;
  a.x += nx * depth * shareA;
  a.z += nz * depth * shareA;
  b.x -= nx * depth * (1 - shareA);
  b.z -= nz * depth * (1 - shareA);
  const vrel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (vrel >= 0) return 0;
  const e = Math.min(sa.restitution, sb.restitution);
  const j = (-(1 + e) * vrel) / inv;
  applyImpulse(a, sa, (nx * j) / sa.mass, (nz * j) / sa.mass, afx * best.oa, afz * best.oa);
  applyImpulse(b, sb, (-nx * j) / sb.mass, (-nz * j) / sb.mass, bfx * best.ob, bfz * best.ob);
  a.suspensionVel += Math.min(3, -vrel * 0.12);
  b.suspensionVel += Math.min(3, -vrel * 0.12);
  return -vrel;
}

function integrate(s: VehicleState, spec: VehicleSpec, input: VehicleInput, dt: number): void {
  const fx = Math.sin(s.yaw);
  const fz = Math.cos(s.yaw);
  const rx = -fz;
  const rz = fx;
  let vF = s.vx * fx + s.vz * fz;
  let vR = s.vx * rx + s.vz * rz;
  const throttle = clamp(input.throttle, -1, 1);
  const boost = input.boost && throttle > 0 ? spec.boostMult : 1;
  const maxSpeed = spec.maxSpeed * boost;

  // ── Longitudinal ───────────────────────────────────────────────────────
  let aF = 0;
  if (throttle > 0) {
    if (vF < -0.5) aF = spec.brake * throttle;
    else aF = spec.accel * boost * throttle * clamp(1 - vF / maxSpeed, 0, 1);
  } else if (throttle < 0) {
    if (vF > 0.5) aF = spec.brake * throttle;
    else aF = spec.accel * 0.6 * throttle * clamp(1 + vF / spec.reverseMax, 0, 1);
  }
  const resist = spec.rolling + spec.drag * vF * vF + (input.handbrake ? spec.brake * 0.45 : 0);
  const prevF = vF;
  vF += aF * dt;
  // Les résistances ne font jamais repartir le véhicule dans l'autre sens.
  const slow = resist * dt;
  if (throttle === 0 || input.handbrake) vF = Math.abs(vF) <= slow ? 0 : vF - Math.sign(vF) * slow;
  else {
    // Moteur en charge : la courbe d'accélération modélise déjà la vitesse de pointe ;
    // la traînée complète ne s'applique qu'au-delà (fin de boost).
    const dragShare = Math.abs(vF) > maxSpeed ? 1 : 0.15;
    vF -= Math.sign(vF) * Math.min(Math.abs(vF), (spec.rolling * 0.1 + spec.drag * vF * vF * dragShare) * dt);
  }
  const longAccel = (vF - prevF) / dt;

  // ── Direction ──────────────────────────────────────────────────────────
  const speedFactor = 1 / (1 + Math.abs(vF) / 20);
  s.steer = damp(s.steer, clamp(input.steer, -1, 1) * spec.steerMax * speedFactor, 9, dt);
  let targetYawRate = (-vF * Math.tan(s.steer)) / spec.wheelBase;
  // Plafond d'adhérence : |v·ω| ≤ accélération latérale maximale.
  const latCap = spec.maxLateralAccel * (input.handbrake ? 1.6 : 1);
  if (Math.abs(vF) > 0.5) targetYawRate = clamp(targetYawRate, -latCap / Math.abs(vF), latCap / Math.abs(vF));
  const drift = input.handbrake && spec.kind === 'car' && Math.abs(vF) > 6;
  if (drift) targetYawRate *= 1.45; // survirage : l'arrière décroche
  s.yawRate = damp(s.yawRate, targetYawRate, drift ? 3.5 : 10, dt);
  s.yaw += s.yawRate * dt;

  // ── Latéral : adhérence bornée ─────────────────────────────────────────
  if (drift) {
    // L'arrière décroche : la vitesse ne pivote plus avec la caisse, d'où la glisse.
    const wx = fx * vF + rx * vR;
    const wz = fz * vF + rz * vR;
    const nf = { x: Math.sin(s.yaw), z: Math.cos(s.yaw) };
    vF = wx * nf.x + wz * nf.z;
    vR = -wx * nf.z + wz * nf.x;
  }
  const grip = input.handbrake ? spec.handbrakeGrip : spec.grip;
  const wanted = vR * (1 - Math.exp(-grip * dt));
  const maxCorr = spec.maxLateralAccel * (input.handbrake ? 0.45 : 1.15) * dt;
  vR -= clamp(wanted, -maxCorr, maxCorr);

  // Recomposition dans le NOUVEAU repère : une voiture qui adhère tourne avec sa vitesse.
  const nfx = Math.sin(s.yaw);
  const nfz = Math.cos(s.yaw);
  s.vx = nfx * vF - nfz * vR;
  s.vz = nfz * vF + nfx * vR;
  s.x += s.vx * dt;
  s.z += s.vz * dt;

  s.drifting = Math.abs(vR) > 2.2 && Math.abs(vF) > 4;
  s.skidding = s.drifting || (input.handbrake && Math.abs(vF) > 3) || (Math.abs(longAccel) > spec.brake * 0.85 && Math.abs(vF) > 6);

  // ── Inclinaison, roulis, tangage, suspension ───────────────────────────
  const latAccel = vF * s.yawRate; // > 0 en virage à gauche
  if (spec.kind === 'motorcycle') {
    // Équilibre de la moto : tan(lean) = v²/(R·g), penche vers l'intérieur.
    const target = clamp(Math.atan(-latAccel / GRAVITY), -spec.maxLean, spec.maxLean);
    s.lean = damp(s.lean, target, 7, dt);
  } else {
    // La caisse roule vers l'extérieur du virage.
    s.lean = damp(s.lean, clamp((latAccel / GRAVITY) * 0.09, -spec.maxLean, spec.maxLean), 6, dt);
  }
  s.pitch = damp(s.pitch, clamp((-longAccel / GRAVITY) * 0.05, -0.08, 0.08), 6, dt);
  const springForce = -spec.suspensionK * s.suspension - spec.suspensionDamp * s.suspensionVel;
  s.suspensionVel += (springForce + Math.abs(longAccel) * 0.25) * dt;
  s.suspension = clamp(s.suspension + s.suspensionVel * dt, -0.12, 0.16);
}

/**
 * Avance la simulation de `dt` secondes (sous-pas ≤ 1/60 s) et renvoie les chocs.
 */
export function stepVehicle(
  s: VehicleState,
  spec: VehicleSpec,
  input: VehicleInput,
  dt: number,
  colliders: Box[] = [],
  groundHeight?: (x: number, z: number) => number,
  groundNormal?: (x: number, z: number) => { x: number; y: number; z: number }
): VehicleImpact[] {
  const total = clamp(dt, 0, 0.25);
  const steps = Math.max(1, Math.ceil(total / MAX_SUBSTEP));
  const h = total / steps;
  const impacts: VehicleImpact[] = [];
  if (h <= 0) return impacts;
  for (let i = 0; i < steps; i++) {
    integrate(s, spec, input, h);
    if (colliders.length) {
      for (const hit of resolveVehicleCollisions(s, spec, colliders)) {
        s.suspensionVel += Math.min(3, hit.speed * 0.12);
        impacts.push(hit);
      }
    }
    if (groundHeight) {
      const gy = groundHeight(s.x, s.z);
      if (s.y > gy + 0.35) {
        s.y = Math.max(gy, s.y - 12 * h);
      } else {
        s.y = gy;
      }
      if (groundNormal) {
        const gn = groundNormal(s.x, s.z);
        const fx = Math.sin(s.yaw);
        const fz = Math.cos(s.yaw);
        const slopePitch = clamp(Math.atan2(gn.x * fx + gn.z * fz, gn.y), -0.58, 0.58);
        const slopeLean = clamp(-Math.atan2(gn.x * fz - gn.z * fx, gn.y), -0.45, 0.45);
        s.pitch = clamp(s.pitch + slopePitch * 0.32, -0.62, 0.62);
        if (spec.kind === 'car') s.lean = clamp(s.lean + slopeLean * 0.28, -0.48, 0.48);
      }
    }
  }
  return impacts;
}

/** Dégâts subis par le véhicule pour un choc à `speed` m/s (0 sous 3 m/s). */
export function vehicleImpactDamage(speed: number, spec: VehicleSpec): number {
  if (!(speed > 3)) return 0;
  const k = spec.kind === 'motorcycle' ? 2.4 : 1.6;
  return Math.round(Math.pow(speed - 3, 1.55) * k);
}

/** Dégâts subis par le conducteur (la moto protège beaucoup moins). */
export function occupantImpactDamage(speed: number, spec: VehicleSpec): number {
  const threshold = spec.kind === 'motorcycle' ? 9 : 15;
  if (!(speed > threshold)) return 0;
  return Math.min(100, Math.round((speed - threshold) * (spec.kind === 'motorcycle' ? 6 : 3.2)));
}

/** Un motard est éjecté au-delà de ce choc. */
export function ejectsRider(speed: number, spec: VehicleSpec): boolean {
  return spec.kind === 'motorcycle' && speed > 12;
}

/** Dégâts infligés à un piéton percuté (renversé au-delà de ~6 m/s). */
export function pedestrianImpactDamage(speed: number, spec: VehicleSpec): number {
  if (!(speed > 2.5)) return 0;
  return Math.min(100, Math.round((speed - 2.5) * 7 * Math.sqrt(spec.mass)));
}

/** Distance (m) entre un point et la carrosserie orientée d'un véhicule (0 si le point est dessous). */
export function obbGap(px: number, pz: number, x: number, z: number, yaw: number, halfW: number, halfL: number): number {
  const dx = px - x;
  const dz = pz - z;
  const along = Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw));
  const across = Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw));
  return Math.hypot(Math.max(0, across - halfW), Math.max(0, along - halfL));
}
