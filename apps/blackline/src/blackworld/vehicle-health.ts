/**
 * Vie d'un véhicule BlackWorld (module pur, sans Three.js).
 *
 * Intact → endommagé → fumée (< 45 %) → feu (≤ 18 %) → explosion.
 * Une fois en feu, le véhicule se consume pendant `BURN_FUSE` secondes :
 * c'est le délai laissé au conducteur pour sauter avant l'explosion.
 */

export type VehicleCondition = 'intact' | 'damaged' | 'smoking' | 'burning' | 'destroyed';

export interface VehicleHealth {
  hp: number;
  max: number;
  /** Secondes écoulées depuis le début de l'incendie (−1 si pas de feu). */
  burnTime: number;
  condition: VehicleCondition;
}

/** Délai entre le départ de feu et l'explosion (s). */
export const BURN_FUSE = 6;
/** Délai minimal avant explosion quand les PV tombent d'un coup à 0 (s). */
export const MIN_FUSE_LEFT = 2;
/** Réapparition d'un véhicule détruit ou abandonné à sa place d'origine (s). */
export const VEHICLE_RESPAWN_DELAY = 120;
/** Rayon létal de l'explosion (m). */
export const EXPLOSION_RADIUS = 8;

export const SMOKE_RATIO = 0.45;
export const FIRE_RATIO = 0.18;

export function createVehicleHealth(max: number): VehicleHealth {
  const m = Math.max(1, Math.round(Number.isFinite(max) ? max : 1));
  return { hp: m, max: m, burnTime: -1, condition: 'intact' };
}

export function healthRatio(h: VehicleHealth): number {
  return h.max > 0 ? Math.max(0, Math.min(1, h.hp / h.max)) : 0;
}

function conditionOf(h: VehicleHealth): VehicleCondition {
  if (h.condition === 'destroyed') return 'destroyed';
  if (h.burnTime >= 0) return 'burning';
  const r = healthRatio(h);
  if (r <= FIRE_RATIO) return 'burning';
  if (r < SMOKE_RATIO) return 'smoking';
  return r < 0.999 ? 'damaged' : 'intact';
}

/** Applique des dégâts ; renvoie vrai si le véhicule vient de prendre feu. */
export function damageVehicle(h: VehicleHealth, amount: number): boolean {
  if (h.condition === 'destroyed' || !(amount > 0)) return false;
  const wasBurning = h.burnTime >= 0;
  h.hp = Math.max(0, h.hp - amount);
  if (!wasBurning && healthRatio(h) <= FIRE_RATIO) h.burnTime = 0;
  // Coup fatal : la mèche raccourcit, sans jamais supprimer le délai pour sauter.
  if (h.hp <= 0) h.burnTime = Math.max(h.burnTime, BURN_FUSE - MIN_FUSE_LEFT);
  h.condition = conditionOf(h);
  return !wasBurning && h.burnTime >= 0;
}

/** Fait avancer l'incendie ; renvoie vrai à l'instant de l'explosion. */
export function tickVehicleHealth(h: VehicleHealth, dt: number): boolean {
  if (h.condition === 'destroyed' || h.burnTime < 0 || !(dt > 0)) return false;
  h.burnTime += dt;
  // Le feu consume les PV restants jusqu'à 0 à la fin de la mèche.
  const left = Math.max(0, BURN_FUSE - h.burnTime);
  h.hp = Math.min(h.hp, (h.max * FIRE_RATIO * left) / BURN_FUSE);
  if (h.burnTime >= BURN_FUSE) {
    h.hp = 0;
    h.condition = 'destroyed';
    return true;
  }
  h.condition = 'burning';
  return false;
}

/** Secondes restantes avant l'explosion (null si pas de feu). */
export function fuseLeft(h: VehicleHealth): number | null {
  if (h.condition === 'destroyed') return 0;
  return h.burnTime >= 0 ? Math.max(0, BURN_FUSE - h.burnTime) : null;
}

/** Dégâts de l'explosion selon la distance (mortelle au contact, nulle au-delà du rayon). */
export function explosionDamage(distance: number): number {
  if (!(distance >= 0) || distance >= EXPLOSION_RADIUS) return 0;
  const t = 1 - distance / EXPLOSION_RADIUS;
  return Math.round(25 + 155 * t * t);
}

/** Part des dégâts reçus par le conducteur qu'absorbe la carrosserie. */
export function bodyworkShare(kind: 'car' | 'motorcycle'): number {
  return kind === 'motorcycle' ? 0.2 : 0.7;
}
