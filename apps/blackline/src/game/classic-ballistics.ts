/**
 * Balistique avancée pour les modes classiques (module pur, sans Three.js) :
 * - Chute de balle longue portée (au-delà de 35 m)
 * - Pénétration légère des matériaux fins (caisses bois, sacs de sable, tôle d'épaves)
 * - Ricochets métalliques à angle rasant (conteneurs, voitures cassées, chariots, camions)
 * - Résolution du matériau d'impact par type de prop classique
 */
import type { ImpactMaterialKind } from '../effects.ts';
import type { Box, Vec3, WeaponSpec } from '../types.ts';

const METAL_KINDS = new Set(['container', 'truck', 'wreck_car', 'wreck_van', 'forklift', 'generator', 'barrel']);

/** Retourne la chute verticale (m) due à la gravité balistique au-delà de 35 m. */
export function ballisticDrop(distance: number, weaponId: string): number {
  if (distance <= 35) return 0;
  const excess = distance - 35;
  const velocityFactor =
    weaponId === 'marksman' || weaponId === 'dmr'
      ? 0.00018
      : weaponId === 'ar' || weaponId === 'carbine' || weaponId === 'burst' || weaponId === 'lmg'
        ? 0.00028
        : 0.00045;
  return excess * excess * velocityFactor;
}

/**
 * Multiplicateur de dégâts si la balle traverse un couvert léger (0 = bloqué).
 * Les fusils d'assaut, mitrailleuses, DMR et snipers percent les caisses en bois,
 * les sacs de sable et les tôles fines d'épaves avec perte d'énergie.
 */
export function penetrationModifier(box: Box, weapon: WeaponSpec): number {
  if (weapon.melee || weapon.explosive || (weapon.pellets ?? 1) > 1) return 0;
  const heavyCaliber =
    weapon.id === 'dmr' || weapon.id === 'marksman' || weapon.id === 'lmg' || weapon.id === 'revolver';
  const rifleCaliber =
    heavyCaliber || weapon.id === 'ar' || weapon.id === 'carbine' || weapon.id === 'burst';
  if (!rifleCaliber) return 0;

  if (box.kind === 'crate') return heavyCaliber ? 0.68 : 0.52;
  if (box.kind === 'sandbags') return heavyCaliber ? 0.55 : 0.4;
  if (box.kind === 'wreck_car') return heavyCaliber ? 0.5 : 0.35;
  return 0;
}

/** Matériau d'impact précis pour les props des arènes classiques. */
export function classicImpactMaterial(kind?: string): ImpactMaterialKind {
  if (!kind) return 'stone';
  if (kind === 'crate' || kind === 'wood') return 'wood';
  if (kind === 'tree' || kind === 'bush') return 'foliage';
  if (METAL_KINDS.has(kind)) return 'metal';
  return 'stone';
}

/**
 * Si un tir frappe une surface métallique à angle rasant (< ~28° de la tangente),
 * retourne la direction unitaire du ricochet ; sinon `null`.
 */
export function ricochetVector(shotDir: Vec3, normal: Vec3, materialKind: ImpactMaterialKind): Vec3 | null {
  if (materialKind !== 'metal') return null;
  const dot = shotDir.x * normal.x + shotDir.y * normal.y + shotDir.z * normal.z;
  // Angle rasant : le rayon arrive presque tangentiellement à la surface (dot ∈ [-0.48, -0.04])
  if (dot > -0.04 || dot < -0.48) return null;
  const rx = shotDir.x - 2 * dot * normal.x;
  const ry = shotDir.y - 2 * dot * normal.y + 0.08;
  const rz = shotDir.z - 2 * dot * normal.z;
  const len = Math.hypot(rx, ry, rz);
  if (len < 1e-4) return null;
  return { x: rx / len, y: ry / len, z: rz / len };
}
