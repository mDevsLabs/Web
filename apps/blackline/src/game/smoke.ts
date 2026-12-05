/**
 * Cycle de vie et occlusion des nuages fumigènes.
 *
 * POURQUOI CE MODULE
 *
 * Le nuage était jusqu'ici une liste de sphères transparentes dont la durée
 * vivait dans `ordnance.ts`, et dont seule l'IA comprenait la présence. Le
 * joueur voyait à travers. Ici, la durée, la densité et l'occlusion sont
 * calculées au même endroit, sans Three.js : les tests peuvent vérifier le
 * contrat sans GPU, et le rendu ne fait que lire cet état.
 *
 * CONTRAT
 *
 * - 0,9 s de déploiement ;
 * - 10 s de fumée utile ;
 * - 3 s de dissipation progressive ;
 * - suppression à 13 s après la naissance du nuage.
 *
 * Les balles ne sont jamais bloquées : seule la vue est concernée.
 */

import { clamp } from '../math.ts';
import type { Vec3 } from '../types.ts';

export const SMOKE_FUSE = 1.5;
export const SMOKE_DEPLOY = 0.9;
export const SMOKE_ACTIVE = 10;
export const SMOKE_FADE = 3;
export const SMOKE_LIFETIME = SMOKE_ACTIVE + SMOKE_FADE;
export const SMOKE_RADIUS = 4.5;
/** Densité minimale à laquelle un segment de vue est considéré masqué. */
export const SMOKE_OCCLUSION_THRESHOLD = 0.18;

export interface SmokeCloud {
  x: number;
  y: number;
  z: number;
  radius: number;
  /** Instant de naissance du nuage (après la mèche). */
  bornAt: number;
  /** Multiplicateur de densité, 1 par défaut. */
  intensity?: number;
  /** Dérive horizontale lente (m/s). */
  windX?: number;
  windZ?: number;
}

export type SmokePhase = 'deploy' | 'active' | 'fading' | 'gone';

export function smokeAge(cloud: SmokeCloud, time: number): number {
  return time - cloud.bornAt;
}

export function smokePhase(cloud: SmokeCloud, time: number): SmokePhase {
  const age = smokeAge(cloud, time);
  if (age < 0 || age >= SMOKE_LIFETIME) return 'gone';
  if (age < SMOKE_DEPLOY) return 'deploy';
  if (age < SMOKE_ACTIVE) return 'active';
  return 'fading';
}

/** Rayon courant : croissance nette au déploiement, puis expansion lente. */
export function smokeRadius(cloud: SmokeCloud, time: number): number {
  const age = smokeAge(cloud, time);
  if (age < 0 || age >= SMOKE_LIFETIME) return 0;
  const base = Math.max(0, cloud.radius);
  if (age < SMOKE_DEPLOY) return base * (0.35 + 0.65 * (age / SMOKE_DEPLOY));
  if (age < SMOKE_ACTIVE) {
    const progress = (age - SMOKE_DEPLOY) / (SMOKE_ACTIVE - SMOKE_DEPLOY);
    return base * (1 + 0.06 * progress);
  }
  return base * (1.06 + 0.1 * ((age - SMOKE_ACTIVE) / SMOKE_FADE));
}

/** Opacité globale du nuage, 0 à 1 : elle porte le déploiement et la dissipation. */
export function smokeStrength(cloud: SmokeCloud, time: number): number {
  const age = smokeAge(cloud, time);
  if (age < 0 || age >= SMOKE_LIFETIME) return 0;
  const intensity = clamp(cloud.intensity ?? 1, 0, 1.5);
  if (age < SMOKE_DEPLOY) return intensity * clamp(age / SMOKE_DEPLOY, 0, 1);
  if (age < SMOKE_ACTIVE) return intensity;
  return intensity * clamp(1 - (age - SMOKE_ACTIVE) / SMOKE_FADE, 0, 1);
}

function smooth01(value: number): number {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Densité en un point. Le profil est volontairement bas et large : un
 * fumigène au sol masque davantage les jambes que le ciel, et son cœur est
 * plus dense que sa périphérie.
 */
export function smokeDensity(cloud: SmokeCloud, point: Vec3, time: number): number {
  const strength = smokeStrength(cloud, time);
  if (strength <= 0) return 0;
  const radius = smokeRadius(cloud, time);
  if (radius <= 0) return 0;
  const age = Math.max(0, smokeAge(cloud, time));
  const driftX = (cloud.windX ?? 0) * age * 0.12;
  const driftZ = (cloud.windZ ?? 0) * age * 0.12;
  const dx = point.x - (cloud.x + driftX);
  const dz = point.z - (cloud.z + driftZ);
  const dy = point.y - cloud.y;
  const horizontal = Math.hypot(dx, dz) / radius;
  const vertical = Math.abs(dy) / Math.max(0.1, radius * 0.78);
  if (horizontal >= 1 || vertical >= 1) return 0;
  const edge = 1 - smooth01(horizontal);
  const height = 1 - smooth01(vertical);
  return clamp(strength * edge * height, 0, 1);
}

function closestPointOnSegment(from: Vec3, to: Vec3, point: Vec3): Vec3 {
  const abx = to.x - from.x;
  const aby = to.y - from.y;
  const abz = to.z - from.z;
  const lengthSq = abx * abx + aby * aby + abz * abz;
  if (lengthSq < 1e-6) return from;
  const t = clamp(
    ((point.x - from.x) * abx + (point.y - from.y) * aby + (point.z - from.z) * abz) / lengthSq,
    0,
    1
  );
  return { x: from.x + abx * t, y: from.y + aby * t, z: from.z + abz * t };
}

/**
 * Vrai si le segment de vue traverse un nuage suffisamment dense.
 * Signature conservée depuis `ai.ts` : `(from, to, clouds, time)`.
 */
export function obscuredBySmoke(
  from: Vec3,
  to: Vec3,
  clouds?: SmokeCloud[],
  time = 0,
  threshold = SMOKE_OCCLUSION_THRESHOLD
): boolean {
  if (!clouds?.length) return false;
  for (const cloud of clouds) {
    if (smokeStrength(cloud, time) <= 0) continue;
    const point = closestPointOnSegment(from, to, cloud);
    if (smokeDensity(cloud, point, time) >= threshold) return true;
  }
  return false;
}

/**
 * Densité maximale rencontrée le long du regard, utilisée par le voile HUD.
 * Les échantillons sont bornés : cette fonction est appelée à chaque image.
 */
export function smokeViewDensity(
  clouds: SmokeCloud[] | undefined,
  eye: Vec3,
  direction: Vec3,
  time: number
): number {
  if (!clouds?.length) return 0;
  const length = Math.hypot(direction.x, direction.y, direction.z);
  if (length < 1e-6) return 0;
  const dir = { x: direction.x / length, y: direction.y / length, z: direction.z / length };
  let density = 0;
  for (const cloud of clouds) {
    if (smokeStrength(cloud, time) <= 0) continue;
    for (const distance of [1, 2.5, 4.5, 7, 10]) {
      const point = {
        x: eye.x + dir.x * distance,
        y: eye.y + dir.y * distance,
        z: eye.z + dir.z * distance,
      };
      density = Math.max(density, smokeDensity(cloud, point, time));
    }
  }
  return clamp(density, 0, 1);
}
