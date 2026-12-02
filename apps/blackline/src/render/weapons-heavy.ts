import * as T from 'three';
import type { UpgradeId } from '../progression.ts';
import type { SkinId } from '../skin-catalog.ts';
import { applyWeaponSkin } from '../skins.ts';
import { finishMaterial } from '../surfaces.ts';
import type { WeaponSpec } from '../types.ts';
import { createMuzzleFlash } from '../viewmodel.ts';
import { addReflexOptic,addSniperOptic } from './optic-detail.ts';
import { material, meshBeveledBox, meshBox, meshCylinder, optimizeModel } from './primitives.ts';
import { opticGlass } from './weapon-common.ts';
import { addWeaponAttachments, addWeaponDetails } from './weapon-detail.ts';

function finalizeHeavy(
  root: T.Group,
  w: WeaponSpec,
  firstPerson: boolean,
  skin: SkinId,
  steel: number,
  body: number,
  tan: number,
  equipped: UpgradeId[]
) {
  addWeaponDetails(root, w);
  addWeaponAttachments(root, w, equipped);
  root.traverse((o) => {
    if (!(o instanceof T.Mesh) || !(o.material instanceof T.MeshStandardMaterial) || o.material.transparent) return;
    const c = o.material.color.getHex();
    if (c === steel) o.material = material(steel, 0.65, 0.38);
    else if (c === body) o.material = material(body, 0.48, 0.48);
    else if (c === tan) o.material = material(tan, 0.12, 0.72);
  });
  root.traverse((o) => {
    if (o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial && !o.material.transparent) {
      finishMaterial(o.material, o.material.metalness >= 0.5 ? 'metal' : 'polymer');
    }
  });
  root.userData.weaponId = w.id;
  applyWeaponSkin(root, body, skin);
  optimizeModel(root);
  if (firstPerson) {
    root.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.castShadow = false;
        o.receiveShadow = false;
        o.frustumCulled = false;
      }
    });
    const flash = createMuzzleFlash();
    flash.position.copy(root.userData.muzzle as T.Vector3);
    root.add(flash);
  }
  return root;
}

function addFirstPersonHands(root: T.Group, gripPos: [number, number, number], supportPos: [number, number, number]) {
  const glove = 0x343b34;
  const sleeve = 0x525a4a;
  const right = meshCylinder(0.072, 0.088, 0.28, sleeve, root, gripPos[0] + 0.07, gripPos[1] - 0.07, gripPos[2] + 0.18);
  right.rotation.x = -0.52;
  meshBox(0.105, 0.1, 0.125, gripPos[0], gripPos[1], gripPos[2], glove, root);
  const support = new T.Group();
  support.name = 'support-hand';
  support.position.set(supportPos[0], supportPos[1], supportPos[2]);
  root.add(support);
  const left = meshCylinder(0.068, 0.09, 0.4, sleeve, support);
  left.rotation.z = -0.38;
  left.rotation.x = 0.72;
  meshBox(0.11, 0.092, 0.15, 0.06, 0.11, -0.18, glove, support);
}

/** Construit la carabine compacte modulaire CR-9 AURORA distincte du M4 Sentinel. */
export function createCarbine(w: WeaponSpec, firstPerson: boolean, skin: SkinId, equipped: UpgradeId[] = []): T.Group {
  const root = new T.Group();
  const body = w.color;
  const steel = 0x181e22;
  const tan = 0x998e6b;
  meshBeveledBox(0.135, 0.165, 0.52, 0, 0, -0.14, body, root, 0.6, 0.4);
  meshBox(0.11, 0.082, 0.42, 0, 0.06, -0.18, steel, root, 0.6, 0.4);
  // Garde-main ajouré M-LOK bicolore + frein de bouche court
  meshBox(0.108, 0.125, 0.34, 0, 0.005, -0.57, body, root, 0.45, 0.5);
  for (let i = 0; i < 6; i++) {
    meshBox(0.122, 0.022, 0.032, 0, 0.01, -0.43 - i * 0.052, tan, root);
    meshBox(0.14, 0.018, 0.02, 0, 0.118, -0.05 - i * 0.07, steel, root);
  }
  const barrel = meshCylinder(0.024, 0.024, 0.34, steel, root, 0, 0.01, -0.9, 12);
  barrel.rotation.x = Math.PI / 2;
  const comp = meshBox(0.062, 0.058, 0.12, 0, 0.01, -1.08, steel, root);
  comp.name = 'comp';
  // Crosse squelette repliable
  meshBox(0.095, 0.032, 0.34, 0, 0.035, 0.28, steel, root);
  meshBox(0.085, 0.028, 0.32, 0, -0.075, 0.27, steel, root);
  meshBeveledBox(0.115, 0.21, 0.06, 0, -0.02, 0.44, tan, root);
  const mag = new T.Group();
  mag.name = 'magazine';
  mag.position.set(0, -0.19, -0.11);
  mag.rotation.x = -0.1;
  root.add(mag);
  meshBeveledBox(0.082, 0.23, 0.125, 0, 0, 0, tan, mag, 0.25);
  meshBox(0.086, 0.03, 0.13, 0, -0.12, 0, steel, mag);
  const grip = meshBox(0.085, 0.2, 0.095, 0, -0.17, 0.085, tan, root);
  grip.rotation.x = -0.25;
  const handle = new T.Group();
  handle.name = 'charging-handle';
  handle.position.set(0.09, 0.03, 0.03);
  root.add(handle);
  meshBox(0.04, 0.02, 0.045, 0, 0, 0, steel, handle);
  addReflexOptic(root, 0.23, -0.08, steel, 0.056);
  root.userData.muzzle = new T.Vector3(0, 0.01, -1.16);
  if (firstPerson) addFirstPersonHands(root, [0.075, -0.16, 0.082], [-0.12, -0.18, -0.24]);
  return finalizeHeavy(root, w, firstPerson, skin, steel, body, tan, equipped);
}

/** Construit le fusil de précision à verrou S-96 HORIZON distinct du SR-25. */
export function createMarksman(w: WeaponSpec, firstPerson: boolean, skin: SkinId, equipped: UpgradeId[] = []): T.Group {
  const root = new T.Group();
  const body = w.color;
  const steel = 0x161b1e;
  const tan = 0x80846f;
  meshBeveledBox(0.145, 0.17, 0.72, 0, 0, -0.16, body, root, 0.45, 0.55);
  meshBox(0.11, 0.08, 0.65, 0, 0.068, -0.2, steel, root, 0.65, 0.35);
  // Crosse sniper thumbhole réglable + appui-joue
  meshBeveledBox(0.12, 0.13, 0.4, 0, -0.025, 0.36, body, root);
  meshBox(0.115, 0.05, 0.22, 0, 0.065, 0.34, tan, root);
  meshBox(0.125, 0.24, 0.065, 0, -0.04, 0.55, steel, root);
  // Châssis de précision, rail supérieur et crosse pliable sur charnière.
  meshBox(0.14, 0.035, 0.52, 0, 0.11, -0.26, steel, root, 0.7, 0.35);
  for (let i = 0; i < 9; i++) meshBox(0.148, 0.014, 0.022, 0, 0.132, -0.02 - i * 0.055, steel, root);
  meshBox(0.132, 0.055, 0.2, 0, -0.075, 0.2, body, root, 0.5, 0.5);
  meshBox(0.02, 0.09, 0.035, 0, -0.01, 0.56, steel, root);
  meshBox(0.11, 0.028, 0.2, 0, 0.045, 0.64, tan, root);
  meshBox(0.09, 0.022, 0.18, 0, -0.075, 0.64, steel, root);
  const barrel = meshCylinder(0.028, 0.024, 0.74, steel, root, 0, 0.02, -0.88, 16, true);
  barrel.rotation.x = Math.PI / 2;
  // Canonnage cannelé : six nervures longitudinales.
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const flute = meshBox(0.007, 0.007, 0.62, Math.cos(angle) * 0.026, 0.02 + Math.sin(angle) * 0.026, -0.9, steel, root, 0.6, 0.4);
    flute.rotation.x = Math.PI / 2;
  }
  // Frein de bouche lourd rectangulaire à évents latéraux.
  meshBox(0.082, 0.062, 0.15, 0, 0.02, -1.3, steel, root);
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) meshBox(0.09, 0.012, 0.022, 0, 0.02, -1.25 - i * 0.045, steel, root);
  // Bipied replié sous le garde-main, avec charnières visibles.
  for (const side of [-1, 1]) {
    const hinge = meshCylinder(0.018, 0.018, 0.025, steel, root, side * 0.072, -0.025, -0.8, 10);
    hinge.rotation.z = Math.PI / 2;
    meshBox(0.016, 0.02, 0.3, side * 0.072, -0.04, -0.66, steel, root);
  }
  const bolt = new T.Group();
  bolt.name = 'charging-handle';
  bolt.position.set(0.11, 0.03, 0.04);
  root.add(bolt);
  const stem = meshCylinder(0.012, 0.012, 0.09, steel, bolt, 0, 0, 0, 10);
  stem.rotation.z = Math.PI / 2;
  meshCylinder(0.024, 0.024, 0.04, tan, bolt, 0.05, -0.02, 0, 12);
  const mag = new T.Group();
  mag.name = 'magazine';
  mag.position.set(0, -0.16, -0.14);
  root.add(mag);
  meshBeveledBox(0.088, 0.18, 0.13, 0, 0, 0, steel, mag);
  const grip = meshBox(0.09, 0.2, 0.1, 0, -0.17, 0.11, tan, root);
  grip.rotation.x = -0.22;
  addSniperOptic(root, 0.21, -0.18, steel, body, 0.048, 0.07);
  root.userData.muzzle = new T.Vector3(0, 0.02, -1.39);
  if (firstPerson) addFirstPersonHands(root, [0.075, -0.15, 0.1], [-0.12, -0.19, -0.26]);
  return finalizeHeavy(root, w, firstPerson, skin, steel, body, tan, equipped);
}

/** Construit le fusil d'assaut bullpup FA-X7 VORTEX (chargeur arrière). */
export function createBurstBullpup(w: WeaponSpec, firstPerson: boolean, skin: SkinId, equipped: UpgradeId[] = []): T.Group {
  const root = new T.Group();
  const body = w.color;
  const steel = 0x181e22;
  const tan = 0x6f7f70;
  // Boîtier bullpup allongé vers l'arrière (plaque de couche intégrée)
  meshBeveledBox(0.148, 0.21, 0.78, 0, -0.01, -0.02, body, root, 0.45, 0.55);
  meshBox(0.13, 0.24, 0.08, 0, -0.03, 0.39, steel, root);
  meshBox(0.11, 0.065, 0.54, 0, 0.098, -0.14, steel, root);
  for (let i = 0; i < 8; i++) meshBox(0.126, 0.018, 0.024, 0, 0.132, -0.04 - i * 0.055, steel, root);
  const barrel = meshCylinder(0.024, 0.024, 0.44, steel, root, 0, 0.02, -0.62, 14);
  barrel.rotation.x = Math.PI / 2;
  const suppressor = meshCylinder(0.04, 0.04, 0.24, 0x202826, root, 0, 0.02, -0.94, 14);
  suppressor.rotation.x = Math.PI / 2;
  // Chargeur positionné à l'arrière de la poignée (architecture bullpup)
  const mag = new T.Group();
  mag.name = 'magazine';
  mag.position.set(0, -0.22, 0.22);
  mag.rotation.x = -0.1;
  root.add(mag);
  meshBeveledBox(0.085, 0.26, 0.13, 0, 0, 0, steel, mag);
  const grip = meshBox(0.088, 0.21, 0.1, 0, -0.18, -0.06, body, root);
  grip.rotation.x = -0.22;
  const foregrip = meshBox(0.078, 0.15, 0.075, 0, -0.16, -0.34, tan, root);
  foregrip.rotation.x = 0.24;
  const handle = new T.Group();
  handle.name = 'charging-handle';
  handle.position.set(-0.092, 0.05, -0.28);
  root.add(handle);
  meshBox(0.045, 0.022, 0.042, 0, 0, 0, tan, handle);
  addReflexOptic(root, 0.23, -0.1, steel, 0.058);
  root.userData.muzzle = new T.Vector3(0, 0.02, -1.07);
  if (firstPerson) addFirstPersonHands(root, [0.072, -0.16, -0.06], [-0.12, -0.18, -0.25]);
  return finalizeHeavy(root, w, firstPerson, skin, steel, body, tan, equipped);
}

/** Construit le pistolet-mitrailleur compact PDW-57 KESTREL (chargeur horizontal supérieur). */
export function createPdw(w: WeaponSpec, firstPerson: boolean, skin: SkinId, equipped: UpgradeId[] = []): T.Group {
  const root = new T.Group();
  const body = w.color;
  const steel = 0x171c20;
  const tan = 0x8ea1a8;
  meshBeveledBox(0.15, 0.21, 0.72, 0, -0.02, -0.04, body, root, 0.38, 0.62);
  meshBox(0.135, 0.22, 0.06, 0, -0.02, 0.34, steel, root);
  // Poignée P90 intégrée avec découpe thumbhole
  meshBox(0.095, 0.2, 0.11, 0, -0.17, -0.1, body, root);
  meshBox(0.085, 0.14, 0.08, 0, -0.16, -0.28, body, root);
  // Chargeur horizontal 50 coups translucide posé sur le châssis
  const mag = new T.Group();
  mag.name = 'magazine';
  mag.position.set(0, 0.105, -0.14);
  root.add(mag);
  meshBeveledBox(0.115, 0.055, 0.44, 0, 0, 0, 0x3b484f, mag, 0.3);
  for (let i = 0; i < 6; i++) meshBox(0.092, 0.016, 0.02, 0, 0.025, -0.15 + i * 0.06, 0xb89c62, mag);
  const barrel = meshCylinder(0.022, 0.022, 0.34, steel, root, 0, 0.01, -0.56, 14);
  barrel.rotation.x = Math.PI / 2;
  const suppressor = meshCylinder(0.042, 0.042, 0.24, 0x20272a, root, 0, 0.01, -0.82, 14);
  suppressor.rotation.x = Math.PI / 2;
  const handle = new T.Group();
  handle.name = 'charging-handle';
  handle.position.set(0.09, 0.03, -0.22);
  root.add(handle);
  meshBox(0.04, 0.022, 0.045, 0, 0, 0, steel, handle);
  addReflexOptic(root, 0.23, -0.1, steel, 0.052);
  root.userData.muzzle = new T.Vector3(0, 0.01, -0.96);
  if (firstPerson) addFirstPersonHands(root, [0.072, -0.16, -0.09], [-0.12, -0.17, -0.24]);
  return finalizeHeavy(root, w, firstPerson, skin, steel, body, tan, equipped);
}

/** Construit le revolver lourd gros calibre MAG-44 CONDOR (barillet 6 chambres). */
export function createRevolver(w: WeaponSpec, firstPerson: boolean, skin: SkinId, equipped: UpgradeId[] = []): T.Group {
  const root = new T.Group();
  const body = w.color;
  const steel = 0x1e252b;
  const tan = 0x6f4a32;
  // Carcasse haute & canon long ventilé
  meshBeveledBox(0.095, 0.11, 0.34, 0, 0.045, -0.08, body, root, 0.72, 0.3);
  meshBox(0.072, 0.08, 0.36, 0, 0.075, -0.34, body, root, 0.78, 0.25);
  const barrel = meshCylinder(0.026, 0.026, 0.36, steel, root, 0, 0.088, -0.36, 14, true);
  barrel.rotation.x = Math.PI / 2;
  // Barillet 6 coups dans 'magazine'
  const mag = new T.Group();
  mag.name = 'magazine';
  mag.position.set(0, 0.058, -0.1);
  root.add(mag);
  const drum = meshCylinder(0.068, 0.068, 0.145, steel, mag, 0, 0, 0, 12);
  drum.rotation.x = Math.PI / 2;
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    meshCylinder(0.014, 0.014, 0.15, 0xb89c62, mag, Math.cos(angle) * 0.044, Math.sin(angle) * 0.044, 0, 8).rotation.x = Math.PI / 2;
  }
  const hammer = new T.Group();
  hammer.name = 'charging-handle';
  hammer.position.set(0, 0.105, 0.09);
  root.add(hammer);
  meshBox(0.024, 0.042, 0.036, 0, 0, 0, steel, hammer);
  const grip = meshBeveledBox(0.085, 0.22, 0.1, 0, -0.13, 0.09, tan, root, 0.2, 0.7);
  grip.rotation.x = -0.26;
  const triggerGuard = new T.Mesh(new T.TorusGeometry(0.048, 0.008, 6, 14, Math.PI * 1.4), material(steel, 0.6, 0.4));
  triggerGuard.rotation.y = Math.PI / 2;
  triggerGuard.rotation.z = Math.PI;
  triggerGuard.position.set(0, -0.045, -0.02);
  root.add(triggerGuard);
  // Optique ouverte compacte à hauteur pistolet (y = 0.16)
  meshBox(0.056, 0.022, 0.065, 0, 0.118, -0.02, steel, root);
  const glass = new T.Mesh(new T.CircleGeometry(0.03, 20), opticGlass);
  glass.position.set(0, 0.16, -0.019);
  root.add(glass);
  const rim = new T.Mesh(new T.TorusGeometry(0.035, 0.0045, 8, 20), material(steel, 0.6, 0.4));
  rim.position.copy(glass.position);
  root.add(rim);
  root.userData.muzzle = new T.Vector3(0, 0.088, -0.55);
  if (firstPerson) addFirstPersonHands(root, [0.06, -0.13, 0.08], [-0.075, -0.15, 0.05]);
  return finalizeHeavy(root, w, firstPerson, skin, steel, body, tan, equipped);
}

/** Construit le lance-grenades à barillet MGL-40 PYRO. */
export function createLauncher(w: WeaponSpec, firstPerson: boolean, skin: SkinId, equipped: UpgradeId[] = []): T.Group {
  const root = new T.Group();
  const body = w.color;
  const steel = 0x191f22;
  const tan = 0x827358;
  meshBeveledBox(0.16, 0.16, 0.56, 0, 0.03, -0.05, body, root, 0.5, 0.5);
  // Tambour rotatif 6 grenades 40 mm
  const mag = new T.Group();
  mag.name = 'magazine';
  mag.position.set(0, -0.04, -0.15);
  root.add(mag);
  const drum = meshCylinder(0.125, 0.125, 0.22, steel, mag, 0, 0, 0, 14);
  drum.rotation.x = Math.PI / 2;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const cap = meshCylinder(0.034, 0.034, 0.23, 0xc7954b, mag, Math.cos(a) * 0.076, Math.sin(a) * 0.076, 0, 10);
    cap.rotation.x = Math.PI / 2;
  }
  const barrel = meshCylinder(0.048, 0.048, 0.52, steel, root, 0, 0.035, -0.56, 16, true);
  barrel.rotation.x = Math.PI / 2;
  const shroud = meshBox(0.12, 0.11, 0.36, 0, 0.02, -0.45, body, root);
  shroud.name = 'shroud';
  meshBox(0.11, 0.045, 0.34, 0, 0.02, 0.34, steel, root);
  meshBeveledBox(0.13, 0.24, 0.06, 0, -0.03, 0.51, tan, root);
  const grip = meshBox(0.09, 0.2, 0.1, 0, -0.18, 0.08, tan, root);
  grip.rotation.x = -0.24;
  meshBox(0.075, 0.16, 0.075, 0, -0.16, -0.42, steel, root);
  const handle = new T.Group();
  handle.name = 'charging-handle';
  handle.position.set(0.1, 0.04, 0.02);
  root.add(handle);
  meshBox(0.045, 0.028, 0.045, 0, 0, 0, steel, handle);
  addReflexOptic(root, 0.23, -0.1, steel, 0.06);
  root.userData.muzzle = new T.Vector3(0, 0.035, -0.84);
  if (firstPerson) addFirstPersonHands(root, [0.075, -0.16, 0.08], [-0.11, -0.18, -0.34]);
  return finalizeHeavy(root, w, firstPerson, skin, steel, body, tan, equipped);
}

/** Construit le couteau tactique de mêlée LAME-09 SPECTRE visible en 1P et 3P. */
export function createKnife(w: WeaponSpec, firstPerson: boolean, skin: SkinId, equipped: UpgradeId[] = []): T.Group {
  const root = new T.Group();
  const body = w.color;
  const steel = 0x9aa9b2;
  const tan = 0x3b4442;
  // Lame carbone + tranchant acier + garde + manche ergonomique
  const bladeGroup = new T.Group();
  bladeGroup.name = 'charging-handle';
  bladeGroup.position.set(0, 0.02, -0.06);
  root.add(bladeGroup);
  meshBeveledBox(0.028, 0.072, 0.36, 0, 0.01, -0.22, steel, bladeGroup, 0.85, 0.22);
  meshBox(0.032, 0.02, 0.3, 0, 0.038, -0.2, body, bladeGroup, 0.6, 0.45);
  meshBox(0.09, 0.11, 0.032, 0, 0, -0.03, body, bladeGroup);
  // Groupe 'magazine' maintenu neutre pour compatibilité d'animation de base
  const mag = new T.Group();
  mag.name = 'magazine';
  mag.position.set(0, -0.04, 0.09);
  root.add(mag);
  meshBeveledBox(0.056, 0.068, 0.2, 0, 0.04, 0, tan, mag, 0.2, 0.78);
  meshBox(0.064, 0.078, 0.04, 0, 0.04, 0.11, body, mag);
  root.userData.muzzle = new T.Vector3(0, 0.02, -0.46);
  if (firstPerson) {
    addFirstPersonHands(root, [0.045, -0.03, 0.08], [-0.14, -0.14, -0.1]);
  }
  return finalizeHeavy(root, w, firstPerson, skin, steel, body, tan, equipped);
}
