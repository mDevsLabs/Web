/**
 * Découpe de terrain d'un portail de tunnel.
 *
 * POURQUOI CE MODULE
 *
 * Les découpes étaient centrées sur le point de transition surface → tunnel :
 * la moitié extérieure de la boîte (4,75 m pour T3, 5,75 m pour B3) était donc
 * découpée dans l'esplanade plate qui précède le portail. On voyait un carré
 * de terrain manquant face à la gare T3.
 *
 * Le plan du portail n'est pas le point de surface : c'est l'endroit où le
 * terrain atteint le seuil de classification du tunnel (`rail + 0,25 m`). On
 * l'interpole entre les deux échantillons, puis on décale la découpe de sa
 * demi-profondeur VERS L'INTÉRIEUR du tunnel. Le bord extérieur reste ainsi
 * posé sur le plan du portail, et l'approche plate n'est plus touchée.
 */

import {
  type GroundCutoutSpec,
  terrainHeightAt,
} from "./terrain.ts";

/** Point minimal d'une voie (surface ou tunnel) nécessaire au calcul. */
export interface PortalCutoutPoint {
  x: number;
  y: number;
  z: number;
}

/** Découpe sans identifiant : l'appelant fournit le nom du portail. */
export type PortalCutout = Omit<GroundCutoutSpec, "id">;

/**
 * Construit la découpe d'un portail de tunnel entre deux échantillons
 * consécutifs de voie : `surface` est le point encore classé surface,
 * `tunnel` le premier (ou dernier) point classé tunnel.
 *
 * Retourne `null` si les deux points ne chevauchent pas réellement le seuil :
 * une découpe inventée vaudrait mieux qu'une découpe qui perce l'esplanade.
 */
export function tunnelPortalCutout({
  clearance = 0.25,
  crown = 6.5,
  depth,
  samples,
  surface,
  tunnel,
  width,
}: {
  clearance?: number;
  crown?: number;
  depth: number;
  /** Points de la voie, pour trouver le rail le plus bas DANS l'emprise. */
  samples: readonly PortalCutoutPoint[];
  surface: PortalCutoutPoint;
  tunnel: PortalCutoutPoint;
  width: number;
}): PortalCutout | null {
  const dx = tunnel.x - surface.x;
  const dz = tunnel.z - surface.z;
  const horizontal = Math.hypot(dx, dz);
  if (horizontal < 1e-3) {
    return null;
  }

  const ux = dx / horizontal;
  const uz = dz / horizontal;

  // g(t) = hauteur de rail - hauteur de terrain + seuil.
  // g >= 0 : encore en surface ; g < 0 : dans le tunnel.
  const gap = (t: number): number => {
    const x = surface.x + dx * t;
    const z = surface.z + dz * t;
    const y = surface.y + (tunnel.y - surface.y) * t;
    return y - terrainHeightAt(x, z) + clearance;
  };

  if (gap(0) < 0 || gap(1) >= 0) {
    return null;
  }

  // Douze itérations donnent une précision inférieure au centimètre sur la
  // distance entre deux échantillons (2 à 3 m).
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) * 0.5;
    if (gap(mid) >= 0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const t = (lo + hi) * 0.5;

  const portalX = surface.x + dx * t;
  const portalZ = surface.z + dz * t;
  const portalY = surface.y + (tunnel.y - surface.y) * t;

  // Le centre est à demi-profondeur DANS le tunnel : le bord extérieur de la
  // boîte est le plan du portail, pas le milieu de la pente. La marge de
  // 0,75 m évite qu'un point de surface tombe encore dans la boîte, y compris
  // sur la voie opposée dont le dernier point est décalé latéralement.
  const inwardOffset = depth * 0.5 + 0.75;
  const x = portalX + ux * inwardOffset;
  const z = portalZ + uz * inwardOffset;
  const rotY = Math.atan2(uz, ux);

  // Le plancher doit passer sous le point le plus bas de la voie dans toute
  // l'emprise, pas seulement sous les deux échantillons du portail : sur une
  // pente, le point situé 5 m plus loin dans le tunnel peut être plus bas que
  // les deux extrémités et laisser un bourrelet de terrain sous le rail.
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  let floorY = portalY;
  for (const point of samples) {
    const dx = point.x - x;
    const dz = point.z - z;
    const lx = cos * dx + sin * dz;
    const lz = -sin * dx + cos * dz;
    if (
      Math.abs(lx) <= width * 0.5 &&
      Math.abs(lz) <= depth * 0.5 &&
      point.y < floorY
    ) {
      floorY = point.y;
    }
  }

  return {
    d: depth,
    maxY: portalY + crown,
    minY: floorY - 0.35,
    rotY,
    w: width,
    x,
    z,
  };
}
