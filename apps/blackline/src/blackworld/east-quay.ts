/**
 * Quai pilote de Port-Aigue, contre le parapet Est de Blackowl.
 *
 * Décor purement visuel : défenses côté mer, traces d'humidité, numéros de
 * poste peints côté ville, usure et grille affleurante sur la tablette.
 * Aucun collider, aucune route ni navigation PNJ n'est modifié.
 * Les géométries passent par les lots `Batch` du chunk : fusion et libération
 * sont celles du streaming existant. Le LOD intermédiaire ne garde que les défenses.
 */

import { Batch, material } from '../render/primitives.ts';
import { BLACKOWL_HALF } from './districts.ts';

/** Source commune du parapet et de son habillage, en mètres. */
export const WORLD_PARAPET = { offset: 0.5, width: 0.8, height: 2.2 } as const;

export const EAST_QUAY = {
  wallX: BLACKOWL_HALF + WORLD_PARAPET.offset,
  minZ: 412,
  maxZ: 472,
  waterY: -0.45,
} as const;

const STATION_START = 3;
const STATION_STEP = 6;
const seaFaceX = EAST_QUAY.wallX + WORLD_PARAPET.width / 2;
const landFaceX = EAST_QUAY.wallX - WORLD_PARAPET.width / 2;

/** Stations du tronçon pilote dans [minZ, maxZ[ : chacune appartient à un seul chunk. */
export function eastQuayStations(minZ: number, maxZ: number): number[] {
  const stations: number[] = [];
  for (let z = EAST_QUAY.minZ + STATION_START; z < EAST_QUAY.maxZ; z += STATION_STEP) {
    if (z >= minZ && z < maxZ) stations.push(z);
  }
  return stations;
}

// Chiffres en pixels 3 × 5, peints d'une couleur, sans image ni police externe.
const digits = {
  zero: ['111', '101', '101', '101', '111'],
  one: ['010', '110', '010', '010', '111'],
  two: ['111', '001', '111', '100', '111'],
  three: ['111', '001', '111', '001', '111'],
} as const;
const berthNumbers = [digits.one, digits.two, digits.three];

function paintDigit(batch: Batch, rows: readonly string[], z: number, paint: ReturnType<typeof material>): void {
  const cell = 0.1;
  for (let row = 0; row < rows.length; row++) {
    for (let col = 0; col < rows[row].length; col++) {
      if (rows[row][col] !== '1') continue;
      batch.box(0.004, cell, cell, landFaceX - 0.003, 1.75 - row * cell, z + col * cell, paint);
    }
  }
}

/** Dessine les stations du tronçon comprises dans [minZ, maxZ[. */
export function renderEastQuay(near: Batch, middle: Batch, minZ: number, maxZ: number): void {
  const stations = eastQuayStations(minZ, maxZ);
  if (stations.length === 0) return;

  const rubber = material(0x262a2b, 0, 1);
  const wetConcrete = material(0x343d3d, 0, 0.75);
  const steel = material(0x696b63, 0.5, 0.75);
  const paint = material(0xdacb9e, 0, 0.75);

  for (const z of stations) {
    const x = seaFaceX + 0.18;
    // Défense principale : seule silhouette conservée au LOD intermédiaire.
    for (const batch of [near, middle]) {
      batch.box(0.4, 1.18, 0.46, x, 0.66, z, rubber);
    }
    near.box(0.48, 0.7, 0.32, x, 0.66, z, rubber);
    for (const y of [0.09, 1.23]) {
      near.box(0.09, 0.1, 0.62, seaFaceX + 0.038, y, z, steel);
    }
    // Traces ponctuelles sous les fixations, sans transparence ni texture.
    const index = (z - EAST_QUAY.minZ - STATION_START) / STATION_STEP;
    near.box(0.004, 0.22 + (index % 3) * 0.07, 0.52, seaFaceX + 0.003, 0.18, z + 0.31, wetConcrete);

    if (index % 3 !== 1) continue;
    const berth = berthNumbers[Math.floor(index / 3)] ?? digits.zero;
    // Numéros tournés vers la ville, lisibles depuis le côté accessible.
    paintDigit(near, digits.zero, z - 0.34, paint);
    paintDigit(near, berth, z + 0.06, paint);
    // Peinture d'usure et grille affleurante sur la tablette existante.
    const top = WORLD_PARAPET.height;
    near.box(0.39, 0.006, 0.68, EAST_QUAY.wallX, top + 0.003, z + 1.3, wetConcrete);
    for (let slat = 0; slat < 5; slat++) {
      near.box(0.32, 0.004, 0.034, EAST_QUAY.wallX, top + 0.008, z + 1.07 + slat * 0.115, steel);
    }
    for (const offset of [-0.31, 0.07, 0.39]) {
      near.box(0.065, 0.004, 0.18, landFaceX + 0.07, top + 0.003, z + offset, paint);
    }
  }
}
