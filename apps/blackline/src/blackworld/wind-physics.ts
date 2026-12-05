/**
 * ============================================================================
 * CHAMP DE VENT LÉGER & MICRO-PHYSIQUE DES ACCESSOIRES (PUR TS, TESTABLE)
 * ============================================================================
 *
 * Modélise un vent urbain cohérent par quartier (brise douce + rafales locales)
 * qui pilote à la fois :
 *  - Le shader vertex GPU des arbres, buissons, plantes grimpantes et graminées ;
 *  - L'oscillation pendulaire des guirlandes, lanternes suspendues et carillons ;
 *  - La dérive des particules ambiantes et les éclaboussures de fontaines ;
 *  - Une micro-physique rigide légère pour petits objets décoratifs mobiles
 *    (petits pots en terre cuite, lanternes posées, cônes) réagissant aux tirs,
 *    explosions ou bousculades sans jamais gêner la navigation PNJ.
 */

import { clamp } from '../math.ts';
import type { DistrictId, Vec3 } from '../types.ts';

export interface WindSample {
  dirX: number;
  dirZ: number;
  /** Force normalisée globale (0.2..1.5). */
  strength: number;
  /** Intensité de rafale instantanée (0..1). */
  gust: number;
  /** Angle azimutal en radians. */
  angle: number;
  /** Facteur de frémissement haute fréquence (0..1). */
  flutter: number;
}

const DISTRICT_WIND_BASE: Record<DistrictId, { base: number; gustAmp: number; heading: number }> = {
  owl: { base: 0.42, gustAmp: 0.28, heading: 0.55 },
  sylva: { base: 0.48, gustAmp: 0.34, heading: 0.72 },
  givremur: { base: 0.68, gustAmp: 0.46, heading: -0.45 },
  apex_chantier: { base: 0.5, gustAmp: 0.3, heading: 0.25 },
  port_aigue: { base: 0.72, gustAmp: 0.42, heading: 1.15 },
  braise: { base: 0.54, gustAmp: 0.36, heading: -1.1 },
  foret_est: { base: 0.46, gustAmp: 0.32, heading: 0.68 },
  montagnes_ouest: { base: 0.78, gustAmp: 0.52, heading: -0.35 },
  lac_nord: { base: 0.58, gustAmp: 0.35, heading: 0.95 },
  zoo_sud: { base: 0.38, gustAmp: 0.22, heading: 0.4 },
};

/** Échantillonne le champ de vent léger en un point monde et un instant donnés. */
export function sampleWind(time: number, x: number, z: number, district: DistrictId = 'owl'): WindSample {
  const cfg = DISTRICT_WIND_BASE[district];
  const spatialPhase = x * 0.014 + z * 0.011;
  const headingDrift = Math.sin(time * 0.14 + spatialPhase * 0.4) * 0.35 + Math.cos(time * 0.07) * 0.18;
  const angle = cfg.heading + headingDrift;
  const waveA = 0.5 + 0.5 * Math.sin(time * 0.48 - spatialPhase);
  const waveB = 0.5 + 0.5 * Math.sin(time * 1.12 + x * 0.025 - z * 0.019);
  const gust = clamp(waveA * 0.65 + waveB * 0.35, 0, 1);
  const strength = clamp(cfg.base + gust * cfg.gustAmp, 0.2, 1.5);
  const flutter = clamp(0.35 + waveB * 0.65, 0, 1);
  return {
    dirX: Math.cos(angle),
    dirZ: Math.sin(angle),
    strength,
    gust,
    angle,
    flutter,
  };
}

/** Calcule l'angle de balancement pendulaire amorti d'un élément suspendu (carillon, lanterne, guirlande). */
export function pendulumSway(
  time: number,
  x: number,
  z: number,
  wind: WindSample,
  naturalFreq = 2.6,
  amplitude = 0.16
): { rx: number; rz: number } {
  const phase = x * 0.37 + z * 0.29;
  const osc = Math.sin(time * naturalFreq + phase) * 0.65 + Math.sin(time * naturalFreq * 1.73 + phase * 1.4) * 0.35;
  const push = (0.35 + wind.gust * 0.65) * wind.strength * amplitude;
  return {
    rx: wind.dirZ * push * (0.55 + osc * 0.45),
    rz: -wind.dirX * push * (0.55 + osc * 0.45),
  };
}

export type DynamicPropKind = 'small_pot' | 'lantern_ground' | 'cone';

export interface DynamicPropBody {
  id: number;
  kind: DynamicPropKind;
  homeX: number;
  homeY: number;
  homeZ: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  rz: number;
  vrx: number;
  vrz: number;
  radius: number;
  mass: number;
  sleeping: boolean;
  disturbedAt: number;
}

export function createDynamicPropBody(
  id: number,
  kind: DynamicPropKind,
  x: number,
  y: number,
  z: number
): DynamicPropBody {
  return {
    id,
    kind,
    homeX: x,
    homeY: y,
    homeZ: z,
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    rz: 0,
    vrx: 0,
    vrz: 0,
    radius: kind === 'small_pot' ? 0.24 : kind === 'lantern_ground' ? 0.16 : 0.22,
    mass: kind === 'small_pot' ? 1.8 : kind === 'lantern_ground' ? 1.1 : 0.9,
    sleeping: true,
    disturbedAt: -999,
  };
}

/** Applique une impulsion physique (tir, explosion, bousculade) sur un accessoire léger. */
export function applyPropImpulse(
  body: DynamicPropBody,
  ix: number,
  iy: number,
  iz: number,
  now: number
): void {
  const invMass = 1 / Math.max(0.4, body.mass);
  body.vx = clamp(body.vx + ix * invMass, -9, 9);
  body.vy = clamp(body.vy + iy * invMass, -4, 7);
  body.vz = clamp(body.vz + iz * invMass, -9, 9);
  body.vrx = clamp(body.vrx + iz * invMass * 2.4, -10, 10);
  body.vrz = clamp(body.vrz - ix * invMass * 2.4, -10, 10);
  body.sleeping = false;
  body.disturbedAt = now;
}

/** Intègre un pas physique (gravité, rebond amorti, frottement sol, collision décors et bascule). */
export function stepDynamicProp(
  body: DynamicPropBody,
  dt: number,
  obstacles?: readonly { x: number; z: number; w: number; d: number; h: number; y?: number; solid?: boolean }[]
): boolean {
  if (body.sleeping) return false;
  const g = 14.5;
  body.vy -= g * dt;
  const nx = body.x + body.vx * dt;
  const ny = body.y + body.vy * dt;
  const nz = body.z + body.vz * dt;
  body.rx = clamp(body.rx + body.vrx * dt, -1.48, 1.48);
  body.rz = clamp(body.rz + body.vrz * dt, -1.48, 1.48);

  if (obstacles?.length) {
    let blockedX = false;
    let blockedZ = false;
    const r = body.radius;
    for (const b of obstacles) {
      if (b.solid === false) continue;
      const by = b.y ?? 0;
      if (ny >= by + b.h || ny + 0.45 <= by) continue;
      if (
        Math.hypot(nx - clamp(nx, b.x - b.w / 2, b.x + b.w / 2), body.z - clamp(body.z, b.z - b.d / 2, b.z + b.d / 2)) <
        r
      ) {
        blockedX = true;
      }
      if (
        Math.hypot(body.x - clamp(body.x, b.x - b.w / 2, b.x + b.w / 2), nz - clamp(nz, b.z - b.d / 2, b.z + b.d / 2)) <
        r
      ) {
        blockedZ = true;
      }
    }
    if (blockedX) body.vx *= -0.45;
    else body.x = nx;
    if (blockedZ) body.vz *= -0.45;
    else body.z = nz;
  } else {
    body.x = nx;
    body.z = nz;
  }
  body.y = ny;

  // Maintien dans un rayon de 8 m autour de son point d'origine (évite d'envahir la chaussée)
  const dx = body.x - body.homeX;
  const dz = body.z - body.homeZ;
  const dist = Math.hypot(dx, dz);
  if (dist > 8) {
    const s = 8 / dist;
    body.x = body.homeX + dx * s;
    body.z = body.homeZ + dz * s;
    body.vx *= -0.35;
    body.vz *= -0.35;
  }

  // Contact sol avec rebond amorti & frottement
  if (body.y <= body.homeY) {
    body.y = body.homeY;
    if (body.vy < -0.55) {
      body.vy = -body.vy * 0.34;
    } else {
      body.vy = 0;
    }
    const drag = Math.exp(-5.5 * dt);
    body.vx *= drag;
    body.vz *= drag;
    const rotDrag = Math.exp(-4.8 * dt);
    body.vrx *= rotDrag;
    body.vrz *= rotDrag;
  }

  const speedSq = body.vx * body.vx + body.vy * body.vy + body.vz * body.vz;
  const angSq = body.vrx * body.vrx + body.vrz * body.vrz;
  if (body.y <= body.homeY + 0.002 && speedSq < 0.004 && angSq < 0.006) {
    body.vx = body.vy = body.vz = 0;
    body.vrx = body.vrz = 0;
    body.sleeping = true;
  }
  return true;
}

/** Applique une impulsion radiale (ex. explosion ou tir proche) à une liste d'accessoires mobiles. */
export function impulsePropsNear(
  bodies: readonly DynamicPropBody[],
  origin: Vec3,
  radius: number,
  force: number,
  now: number
): number {
  let affected = 0;
  for (const b of bodies) {
    const dx = b.x - origin.x;
    const dz = b.z - origin.z;
    const d = Math.hypot(dx, b.y - origin.y, dz);
    if (d > radius) continue;
    const falloff = 1 - d / Math.max(0.01, radius);
    const invD = 1 / Math.max(0.15, Math.hypot(dx, dz));
    applyPropImpulse(
      b,
      dx * invD * force * falloff,
      (0.55 + falloff * 0.9) * force * 0.55,
      dz * invD * force * falloff,
      now
    );
    affected++;
  }
  return affected;
}
