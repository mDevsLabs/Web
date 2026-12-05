/**
 * Optiques détaillées partagées par les armes.
 *
 * POURQUOI CE MODULE
 *
 * Les lunettes étaient des cylindres nus : ni tourelles, ni bague de
 * grossissement, ni colliers, ni traitement de lentille. Ce constructeur
 * commun évite de redessiner deux fois la même optique et garde les détails
 * statiques fusibles par `optimizeModel()`.
 *
 * Les pièces sont construites dans un sous-groupe puis ramenées à deux
 * matériaux (métal et corps) avant fusion : les détails ne doivent pas faire
 * exploser le nombre de draw calls.
 */

import * as T from 'three';
import { material, meshBeveledBox, meshBox, meshCylinder } from './primitives.ts';
import { opticGlass, redDotMat } from './weapon-common.ts';

function finishOptic(root: T.Group, group: T.Group, steel: number, body?: number): void {
  const metal = material(steel, 0.65, 0.38);
  const bodyMaterial = body === undefined ? metal : material(body, 0.5, 0.5);
  group.traverse((object) => {
    if (!(object instanceof T.Mesh) || !(object.material instanceof T.MeshStandardMaterial)) return;
    if (object.material === opticGlass) return;
    object.material = body !== undefined && object.material.color.getHex() === body ? bodyMaterial : metal;
  });
  root.add(group);
}

/** Lunette de précision : tube, cloches, tourelles, colliers et levier. */
export function addSniperOptic(
  root: T.Group,
  y: number,
  z: number,
  steel: number,
  body: number,
  tubeRadius = 0.046,
  objectiveRadius = 0.068
): void {
  const group = new T.Group();
  const tube = meshCylinder(tubeRadius, tubeRadius, 0.46, steel, group, 0, y, z, 24, true);
  tube.rotation.x = Math.PI / 2;

  // Cloche d'objectif (avant, vers -Z) et oculaire (arrière, vers +Z).
  const objective = meshCylinder(objectiveRadius, tubeRadius, 0.13, body, group, 0, y, z - 0.245, 24, true);
  objective.rotation.x = Math.PI / 2;
  const ocular = meshCylinder(tubeRadius + 0.014, tubeRadius, 0.11, body, group, 0, y, z + 0.245, 24, true);
  ocular.rotation.x = Math.PI / 2;

  for (const [dz, radius] of [
    [-0.315, objectiveRadius * 0.86],
    [0.305, tubeRadius + 0.01],
  ] as const) {
    const lens = meshCylinder(radius, radius, 0.008, 0x2b6670, group, 0, y, z + dz, 28);
    lens.rotation.x = Math.PI / 2;
    lens.material = opticGlass;
  }

  // Tourelles crantées : élévation, dérive, parallaxe.
  const elevation = meshCylinder(0.019, 0.019, 0.038, steel, group, 0, y + tubeRadius + 0.028, z + 0.02, 16);
  elevation.name = 'optic-turret';
  const windage = meshCylinder(0.017, 0.017, 0.034, steel, group, tubeRadius + 0.025, y, z + 0.02, 16);
  windage.rotation.z = Math.PI / 2;
  const parallax = meshCylinder(0.015, 0.015, 0.03, steel, group, -tubeRadius - 0.022, y, z + 0.02, 14);
  parallax.rotation.z = Math.PI / 2;
  for (const [dx, dy] of [
    [0, y + tubeRadius + 0.045],
    [tubeRadius + 0.04, y],
    [-tubeRadius - 0.037, y],
  ] as const) {
    const cap = meshCylinder(0.022, 0.022, 0.008, 0x39453f, group, dx, dy, z + 0.02, 16);
    if (dx !== 0) cap.rotation.z = Math.PI / 2;
  }

  // Bague de grossissement et levier de changement de zoom.
  const ring = new T.Mesh(new T.TorusGeometry(tubeRadius + 0.008, 0.007, 8, 28), material(steel, 0.65, 0.34));
  ring.position.set(0, y, z + 0.12);
  group.add(ring);
  const knurl = new T.Mesh(new T.TorusGeometry(tubeRadius + 0.011, 0.0035, 6, 32), material(0x39453f, 0.5, 0.5));
  knurl.position.set(0, y, z + 0.145);
  group.add(knurl);
  const lever = meshBox(0.018, 0.014, 0.07, tubeRadius + 0.012, y, z + 0.12, steel, group, 0.6, 0.4);
  lever.rotation.y = 0.24;

  // Colliers de montage et embase Picatinny.
  for (const dz of [-0.12, 0.12]) {
    const ringMount = new T.Mesh(new T.TorusGeometry(tubeRadius + 0.006, 0.009, 8, 24), material(steel, 0.7, 0.3));
    ringMount.position.set(0, y, z + dz);
    group.add(ringMount);
    meshBeveledBox(0.075, 0.07, 0.038, 0, y - tubeRadius - 0.035, z + dz, steel, group, 0.7, 0.32);
    meshBox(0.095, 0.018, 0.05, 0, y - tubeRadius - 0.072, z + dz, steel, group);
    meshBox(0.014, 0.012, 0.012, 0.042, y - tubeRadius - 0.04, z + dz, 0x8b9a83, group);
  }

  // Niveau à bulle : un petit tube visible au-dessus du rail.
  meshBox(0.05, 0.016, 0.016, 0, y + 0.082, z - 0.08, steel, group, 0.6, 0.4);
  const bubble = meshCylinder(0.007, 0.007, 0.008, 0x9fd8a8, group, 0, y + 0.093, z - 0.08, 10);
  bubble.rotation.x = Math.PI / 2;

  // Capots d'objectif et d'oculaire, posés au-dessus de la lunette.
  for (const [dz, radius] of [
    [-0.35, objectiveRadius + 0.006],
    [0.335, tubeRadius + 0.016],
  ] as const) {
    const cap = meshCylinder(radius, radius * 0.72, 0.012, 0x222a26, group, 0, y + 0.075, z + dz, 20, true);
    cap.rotation.x = Math.PI / 2;
    cap.visible = false;
  }

  finishOptic(root, group, steel, body);
}

/** Viseur réflexe ouvert : boîtier, lentille traitée, point rouge, tourelles. */
export function addReflexOptic(root: T.Group, y: number, z: number, steel: number, radius = 0.056): void {
  const group = new T.Group();
  meshBeveledBox(0.09, 0.05, 0.1, 0, y - 0.088, z, steel, group, 0.65, 0.38);
  meshBox(0.102, 0.014, 0.11, 0, y - 0.06, z, steel, group);
  const tube = meshCylinder(radius + 0.012, radius + 0.012, 0.12, steel, group, 0, y, z, 24, true);
  tube.rotation.x = Math.PI / 2;
  for (const offset of [-0.06, 0.06]) {
    const rim = new T.Mesh(new T.TorusGeometry(radius + 0.008, 0.007, 8, 26), material(steel, 0.65, 0.4));
    rim.position.set(0, y, z + offset);
    group.add(rim);
  }
  const lens = new T.Mesh(new T.CircleGeometry(radius, 28), opticGlass);
  lens.position.set(0, y, z + 0.061);
  group.add(lens);
  const dot = new T.Mesh(new T.CircleGeometry(0.0042, 12), redDotMat);
  dot.position.set(0, y, z + 0.058);
  group.add(dot);
  const elevation = meshCylinder(0.012, 0.012, 0.026, steel, group, 0, y + radius + 0.018, z, 12);
  elevation.name = 'optic-turret';
  const side = meshCylinder(0.011, 0.011, 0.024, steel, group, radius + 0.02, y, z, 12);
  side.rotation.z = Math.PI / 2;
  // Levier QD du montage.
  meshBox(0.05, 0.012, 0.02, 0, y - 0.11, z - 0.06, 0x69755f, group);
  meshBox(0.014, 0.02, 0.05, 0.045, y - 0.12, z + 0.015, steel, group, 0.65, 0.4);

  finishOptic(root, group, steel);
}
