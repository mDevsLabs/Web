/**
 * ============================================================================
 * COLLISIONS OBB 3D & ANTI-TRANSPERCEMENT UNIVERSEL (PUR TS — ZÉRO THREE.JS)
 * ============================================================================
 *
 * Moteur géométrique partagé par les tramways (T1/T2/T3), bus (B1/B2/B3),
 * camions BlackFreight, trafic routier et véhicules du joueur :
 *  - Test SAT exact en plan XZ + bande verticale stricte (`verticalBand`),
 *    afin qu'une rame souterraine (-9,5 m / -14,5 m) n'interfère jamais avec
 *    un véhicule en surface, tout en bloquant tout chevauchement au même niveau ;
 *  - Prédiction de distance libre devant un véhicule (`predictForwardClearance3D`)
 *    pour un freinage anticipé réaliste aux carrefours ;
 *  - Résolution d'impact physique (`resolveVehicleImpact`) empêchant tout
 *    transpercement entre deux véhicules.
 */

import type { Box, Vec3 } from '../types.ts';

export interface Obb3D {
  x: number;
  y: number;
  z: number;
  hw: number;
  h: number;
  hd: number;
  yaw: number;
}

export function boxToObb3D(b: Box): Obb3D {
  return {
    x: b.x,
    y: b.y ?? 0,
    z: b.z,
    hw: b.w * 0.5,
    h: b.h,
    hd: b.d * 0.5,
    yaw: b.rotY ?? 0,
  };
}

/** Retourne les 4 sommets XZ d'une boîte orientée (convention Three.js `sin yaw = +X, cos yaw = +Z`). */
function obbCornersXZ(o: Obb3D): readonly [number, number][] {
  const c = Math.cos(o.yaw);
  const s = Math.sin(o.yaw);
  // Axe local +X = (c, -s), axe local +Z = (s, c)
  const ux = c * o.hw;
  const uz = -s * o.hw;
  const vx = s * o.hd;
  const vz = c * o.hd;
  return [
    [o.x - ux - vx, o.z - uz - vz],
    [o.x + ux - vx, o.z + uz - vz],
    [o.x + ux + vx, o.z + uz + vz],
    [o.x - ux + vx, o.z - uz + vz],
  ];
}

/**
 * Teste le chevauchement SAT exact en 2D (XZ) avec filtrage strict d'altitude (`y..y+h`).
 * Retourne le vecteur minimal de séparation (MTV) dans le plan XZ ou `null` s'il n'y a pas contact.
 */
export function checkObbOverlap3D(
  a: Obb3D,
  b: Obb3D,
  margin = 0.05
): { pen: number; nx: number; nz: number } | null {
  // 1. Séparation verticale stricte (évite toute fausse collision entre métro souterrain et surface).
  //    Marge quasi nulle : un obstacle bas dépassant de moins de 12 cm était ignoré (transpercement).
  if (a.y + a.h <= b.y + 0.02 || b.y + b.h <= a.y + 0.02) {
    return null;
  }

  // 2. Rejet rapide sphérique en XZ
  const radA = Math.hypot(a.hw, a.hd);
  const radB = Math.hypot(b.hw, b.hd);
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  const maxR = radA + radB + margin;
  if (dx * dx + dz * dz > maxR * maxR) return null;

  const cornersA = obbCornersXZ({ ...a, hw: a.hw + margin, hd: a.hd + margin });
  // Marge appliquée AUX DEUX boîtes : sans elle, la séparation était biaisée
  // (A « plus gros » que B) et le MTV favorisait A.
  const cornersB = obbCornersXZ({ ...b, hw: b.hw + margin, hd: b.hd + margin });

  const axes: [number, number][] = [
    [Math.cos(a.yaw), -Math.sin(a.yaw)],
    [Math.sin(a.yaw), Math.cos(a.yaw)],
    [Math.cos(b.yaw), -Math.sin(b.yaw)],
    [Math.sin(b.yaw), Math.cos(b.yaw)],
  ];

  let minPen = Infinity;
  let bestNx = 0;
  let bestNz = 0;

  for (const [ax, az] of axes) {
    let minA = Infinity;
    let maxA = -Infinity;
    for (const [cx, cz] of cornersA) {
      const p = cx * ax + cz * az;
      if (p < minA) minA = p;
      if (p > maxA) maxA = p;
    }
    let minB = Infinity;
    let maxB = -Infinity;
    for (const [cx, cz] of cornersB) {
      const p = cx * ax + cz * az;
      if (p < minB) minB = p;
      if (p > maxB) maxB = p;
    }
    const overlap = Math.min(maxA, maxB) - Math.max(minA, minB);
    if (overlap <= 0) return null;
    if (overlap < minPen) {
      minPen = overlap;
      // Oriente la normale de B vers A
      const dir = (a.x - b.x) * ax + (a.z - b.z) * az >= 0 ? 1 : -1;
      bestNx = ax * dir;
      bestNz = az * dir;
    }
  }

  return { pen: minPen, nx: bestNx, nz: bestNz };
}

export interface ForwardClearanceResult {
  /** Distance libre en mètres devant le nez du véhicule (`lookaheadDist` si voie dégagée). */
  dist: number;
  /** Boîte obstacle la plus proche sur le couloir avant, ou `null`. */
  blockingBox: Box | null;
  /** Décalage latéral signé de l'obstacle (+ droite, - gauche). */
  lateralOffset: number;
}

/**
 * Calcule la distance libre réelle devant un véhicule (nez en `origin`, cap `yaw`)
 * face à une liste de boîtes OBB 3D situées dans la même tranche d'altitude.
 */
export function predictForwardClearance3D(
  origin: Vec3,
  yaw: number,
  halfWidth: number,
  lookaheadDist: number,
  obstacles: readonly Box[],
  verticalBand = 2.6,
  minForwardOffset = 0.2
): ForwardClearanceResult {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const rx = -fz;
  const rz = fx;

  let bestDist = lookaheadDist;
  let blockingBox: Box | null = null;
  let blockingLat = 0;

  for (const b of obstacles) {
    if (b.solid === false) continue;
    const by = b.y ?? 0;
    // Ignore tout obstacle sur un autre niveau vertical (ex. métro souterrain ou viaduc haut)
    if (by > origin.y + verticalBand || by + b.h < origin.y - 0.5) continue;

    // Rejet rapide distance
    const roughR = Math.hypot(b.w, b.d) * 0.5;
    const cdx = b.x - origin.x;
    const cdz = b.z - origin.z;
    const maxCheck = lookaheadDist + roughR + 2;
    if (cdx * cdx + cdz * cdz > maxCheck * maxCheck) continue;

    // Projette les 4 sommets + le centre dans le repère local du véhicule
    const obb = boxToObb3D(b);
    const corners = obbCornersXZ(obb);
    let minFwd = Infinity;
    let maxFwd = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const [cx, cz] of corners) {
      const dx = cx - origin.x;
      const dz = cz - origin.z;
      const fwd = dx * fx + dz * fz;
      const lat = dx * rx + dz * rz;
      if (fwd < minFwd) minFwd = fwd;
      if (fwd > maxFwd) maxFwd = fwd;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }

    // L'obstacle coupe-t-il le gabarit latéral du véhicule dans la zone avant ?
    if (maxFwd < minForwardOffset || minFwd > bestDist) continue;
    if (maxLat < -halfWidth || minLat > halfWidth) continue;

    const hitDist = Math.max(0, minFwd);
    if (hitDist < bestDist) {
      bestDist = hitDist;
      blockingBox = b;
      blockingLat = (minLat + maxLat) * 0.5;
    }
  }

  return { dist: bestDist, blockingBox, lateralOffset: blockingLat };
}

/**
 * Calcule la réponse physique lors d'un impact véhicule ↔ obstacle massif (bus/tram/camion) :
 * renvoie la vitesse post-impact (rebond amorti) et la sévérité normalisée `[0..1]` pour le son/caméra.
 */
export function resolveVehicleImpact(
  speed: number,
  yaw: number,
  normalX: number,
  normalZ: number,
  restitution = 0.22
): { nextSpeed: number; impactStrength: number } {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const vx = fx * speed;
  const vz = fz * speed;
  const vn = vx * normalX + vz * normalZ;
  if (vn >= 0) {
    // S'éloigne déjà de l'obstacle
    return { nextSpeed: speed * 0.9, impactStrength: 0 };
  }
  const impactSpeed = Math.abs(vn);
  const nextSpeed = -speed * restitution;
  const impactStrength = Math.min(1, impactSpeed / 12);
  return { nextSpeed, impactStrength };
}
