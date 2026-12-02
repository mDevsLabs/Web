// BLACKLINE — QUAI PILOTE DE PORT-AIGUE
// Proposition à intégrer sur la branche ouverte, sans modifier les fichiers générés.
// Le document contient deux nouveaux fichiers et trois raccords ciblés.

// ── 1. Nouveau fichier : src/blackworld/east-quay.ts ───────────────────────────
import { Batch, material } from '../render/primitives.ts';
import { BLACKOWL_HALF } from './districts.ts';

// Source commune du parapet et de l’habillage, en mètres.
export const WORLD_PARAPET = { offset: 0.5, width: 0.8, height: 2.2 } as const;
export const EAST_QUAY = {
  wallX: BLACKOWL_HALF + WORLD_PARAPET.offset,
  minZ: 412,
  maxZ: 472,
  waterY: -0.45,
} as const;

const seaFaceX = EAST_QUAY.wallX + WORLD_PARAPET.width / 2;
const landFaceX = EAST_QUAY.wallX - WORLD_PARAPET.width / 2;

// Un tronçon pilote, à découper selon les bornes du chunk propriétaire.
export function eastQuayStations(minZ: number, maxZ: number): number[] {
  const stations: number[] = [];
  for (let z = EAST_QUAY.minZ + 3; z < EAST_QUAY.maxZ; z += 6) {
    if (z >= minZ && z < maxZ) stations.push(z);
  }
  return stations;
}

// Les chiffres sont détourés en une couleur, sans image ni police externe.
const digits = {
  zero: ['111', '101', '101', '101', '111'],
  one: ['010', '110', '010', '010', '111'],
  two: ['111', '001', '111', '100', '111'],
  three: ['111', '001', '111', '001', '111'],
} as const;
const berthNumbers = [digits.one, digits.two, digits.three];

function paintDigit(batch: Batch, rows: readonly string[], z: number, paint: ReturnType<typeof material>) {
  const cell = 0.1;
  for (let row = 0; row < rows.length; row++) {
    for (let col = 0; col < rows[row].length; col++) {
      if (rows[row][col] !== '1') continue;
      batch.box(0.004, cell, cell, landFaceX - 0.003, 1.75 - row * cell, z + col * cell, paint);
    }
  }
}

export function renderEastQuay(near: Batch, middle: Batch, minZ: number, maxZ: number): void {
  const stations = eastQuayStations(minZ, maxZ);
  if (stations.length === 0) return;

  const rubber = material(0x262a2b, 0, 1);
  const wetConcrete = material(0x343d3d, 0, 0.75);
  const steel = material(0x696b63, 0.5, 0.75);
  const paint = material(0xdacb9e, 0, 0.75);

  for (const z of stations) {
    const x = seaFaceX + 0.18;
    for (const batch of [near, middle]) {
      batch.box(0.4, 1.18, 0.46, x, 0.66, z, rubber);
    }
    near.box(0.48, 0.7, 0.32, x, 0.66, z, rubber);
    for (const y of [0.09, 1.23]) {
      near.box(0.09, 0.1, 0.62, seaFaceX + 0.038, y, z, steel);
    }
    // Traces ponctuelles sous les fixations, sans transparence ni texture.
    const index = (z - EAST_QUAY.minZ - 3) / 6;
    near.box(0.004, 0.22 + (index % 3) * 0.07, 0.52, seaFaceX + 0.003, 0.18, z + 0.31, wetConcrete);

    if (index % 3 !== 1) continue;
    const berth = berthNumbers[Math.floor(index / 3)];
    // Numéros tournés vers la ville, lisibles depuis le côté accessible.
    paintDigit(near, digits.zero, z - 0.34, paint);
    paintDigit(near, berth, z + 0.06, paint);
    // Peinture d’usure et fausse grille affleurante sur la tablette existante.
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

// ── 2. Raccords dans src/blackworld/chunk-streamer.ts ─────────────────────────
// Import : ajouter CHUNK_SIZE à l’import existant de './districts.ts', et ajouter :
// import { EAST_QUAY, renderEastQuay, WORLD_PARAPET } from './east-quay.ts';
//
// Remplacer le -0.45 de rimWater.position.set(760, -0.45, 120)
// par EAST_QUAY.waterY (aucun déplacement de l’eau).
//
// Dans la boucle du parapet, conserver borderMat et les dimensions existantes :
// const { offset, width, height } = WORLD_PARAPET;
// for (const side of [-1, 1]) {
//   const center = side * (BLACKOWL_HALF + offset);
//   roadBatch.box(BLACKOWL_SIZE + 4, height, width, 0, height / 2, center, borderMat);
//   roadBatch.box(width, height, BLACKOWL_SIZE + 4, center, height / 2, 0, borderMat);
// }
//
// Dans buildChunk, immédiatement après renderDistrictFlavor(content, b0) :
// if (content.centerX + CHUNK_SIZE / 2 === BLACKOWL_HALF) {
//   const half = CHUNK_SIZE / 2;
//   renderEastQuay(b0, b1, content.centerZ - half, content.centerZ + half);
// }
// Cela réutilise la fusion et la libération des géométries existantes.

// ── 3. Nouveau fichier : tests/blackworld-east-quay.test.ts ───────────────────
// Importer en début de fichier :
// import assert from 'node:assert/strict';
// import { test } from 'node:test';
// import { Box3, Group } from 'three';
// import { Batch } from '../src/render/primitives.ts';
// import { EAST_QUAY, eastQuayStations, renderEastQuay, WORLD_PARAPET } from '../src/blackworld/east-quay.ts';
//
// test('les stations appartiennent chacune à un seul intervalle et restent stables', () => {
//   const all = eastQuayStations(400, 500);
//   assert.equal(all.length, 10);
//   assert.deepEqual(all, eastQuayStations(400, 500));
//   assert.deepEqual(all, [...eastQuayStations(400, 445), ...eastQuayStations(445, 500)]);
//   assert.deepEqual(eastQuayStations(300, 400), []);
// });
//
// test('le décor reste contre le parapet et le niveau intermédiaire ne garde que les défenses', () => {
//   const near = new Batch();
//   const middle = new Batch();
//   renderEastQuay(near, middle, 400, 500);
//   const closeGroup = new Group();
//   const middleGroup = new Group();
//   near.finish(closeGroup);
//   middle.finish(middleGroup);
//   const bounds = new Box3().setFromObject(closeGroup);
//   assert.ok(bounds.min.x > EAST_QUAY.wallX - WORLD_PARAPET.width / 2 - 0.01);
//   assert.ok(bounds.min.y > EAST_QUAY.waterY);
//   assert.ok(bounds.min.z >= EAST_QUAY.minZ && bounds.max.z <= EAST_QUAY.maxZ);
//   assert.equal(middleGroup.children.length, 1);
//   assert.ok(closeGroup.children.length <= 4);
// });

// ── 4. Recette à consigner dans docs/6-blackline/INTEGRATION.md ───────────────
// Avant/après, même appareil, qualité, heure du jeu et cadrage :
// • Longer le côté ville à x ≈ 498, de z ≈ 405 à z ≈ 480. Prendre un plan des
//   numéros et une vue oblique depuis le nord/sud ; vérifier la face mer avec
//   les outils de développement du jeu, si une caméra libre est disponible.
// • Contrôler le rendu de jour et de nuit, puis les transitions de qualité et
//   le passage z = 400. La géométrie lointaine conserve les défenses uniquement.
// • Vérifier les accès, la circulation et les limites physiques ; le patch ne
//   touche ni les colliders, ni les routes, ni la navigation des PNJ.
// • Relever sur ordinateur et mobile les appels de rendu, le temps d’image
//   médian et le 95e percentile, à cadrage comparable. Vérifier également
//   plusieurs ouvertures/fermetures sous /blackline et en version autonome.
// • Vérifications locales : npm run typecheck, npm test, npm run build,
//   npm run check:bundle dans apps/blackline ; vérifications hôte avec pnpm
//   check, pnpm typecheck, et tests unitaires/Playwright pertinents, via le
//   processus d’intégration prévu par le dépôt pour construire /blackline.
// • Ne pas généraliser avant validation visuelle et mesure. Ensuite, traiter
//   les hangars de Port-Aigue (signalétique et marques de service), puis
//   chaque quartier selon ses matériaux et usages, avec la même recette.
// Aucun média tiers intégré. Aucun test ou rendu revendiqué comme exécuté.