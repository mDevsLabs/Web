/**
 * ============================================================================
 * RECHERCHE D'UN POINT DE VOYAGE PRATICABLE (GPS & VOYAGE RAPIDE)
 * ============================================================================
 *
 * Un clic sur la carte peut tomber dans l'eau, dans un mur ou à l'intérieur
 * d'un bâtiment. Avant de téléporter le joueur, on cherche en spirale le point
 * debout le plus proche : sol ferme, hors eau, hors obstacle et hors villa.
 *
 * Fonction pure (aucun état de jeu) pour être testable sans moteur 3D.
 */

import { circleBlocked } from '../math.ts';
import type { Prop } from '../types.ts';
import { roomAtHousePosition } from './player-house-layout.ts';
import { transitRoadHeightAt, waterLevelAt } from './terrain.ts';

export interface SafeTravelBuilding {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface SafeTravelWorld {
  props: Prop[];
  /** Emprises au sol des bâtiments : on ne se téléporte jamais dans un mur. */
  buildings: readonly SafeTravelBuilding[];
  halfWidth: number;
  halfDepth: number;
}

export interface SafeTravelPoint {
  x: number;
  y: number;
  z: number;
}

/**
 * Retourne le point debout le plus proche de `(x, z)`, ou `null` si aucun
 * point praticable n'existe dans le rayon demandé.
 */
export function findSafeTravelPoint(
  world: SafeTravelWorld,
  x: number,
  z: number,
  maxRadius = 64
): SafeTravelPoint | null {
  const limitX = Math.max(8, world.halfWidth - 10);
  const limitZ = Math.max(8, world.halfDepth - 10);

  const test = (px: number, pz: number): SafeTravelPoint | null => {
    if (Math.abs(px) > limitX || Math.abs(pz) > limitZ) return null;
    const ground = transitRoadHeightAt(px, pz);
    const water = waterLevelAt(px, pz);
    if (water !== null && ground < water + 0.35) return null;
    const y = ground + 0.03;
    if (roomAtHousePosition({ x: px, y, z: pz }) !== null) return null;
    for (const b of world.buildings) {
      if (
        Math.abs(px - b.x) <= b.w * 0.5 + 0.45 &&
        Math.abs(pz - b.z) <= b.d * 0.5 + 0.45
      ) {
        return null;
      }
    }
    if (circleBlocked({ x: px, z: pz }, 0.45, world.props, y, 1.63)) return null;
    return { x: px, y, z: pz };
  };

  const center = test(x, z);
  if (center) return center;

  for (let radius = 2; radius <= maxRadius; radius += 2) {
    const samples = Math.max(8, Math.round(radius * 1.5));
    for (let i = 0; i < samples; i++) {
      const angle = (i / samples) * Math.PI * 2;
      const point = test(x + Math.cos(angle) * radius, z + Math.sin(angle) * radius);
      if (point) return point;
    }
  }
  return null;
}
