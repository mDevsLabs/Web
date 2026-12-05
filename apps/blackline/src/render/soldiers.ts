import * as T from 'three';
import type { SkinId } from '../skin-catalog.ts';
import { finishMaterial } from '../surfaces.ts';
import type { Team, WeaponSpec } from '../types.ts';
import {
  buildContouredGarment,
  buildDetailedHumanHead,
  buildSculptedArm,
  buildSculptedLeg,
  buildSculptedTorso,
} from './character-anatomy.ts';
import { material, meshBeveledBox, meshBox, meshCylinder, optimizeModel } from './primitives.ts';
import { aimSoldierArms } from './soldier-pose.ts';
import { createWeapon } from './weapons.ts';

export type SoldierLod = 'full' | 'mid' | 'far' | 'cull';

export interface SoldierVisual {
  root: T.Group;
  leftLeg: T.Group;
  rightLeg: T.Group;
  leftKnee?: T.Group;
  rightKnee?: T.Group;
  leftFoot?: T.Group;
  rightFoot?: T.Group;
  leftArm: T.Group;
  rightArm: T.Group;
  head: T.Group;
  weapon: T.Group;
  /** Corps complet (le seul animé membre par membre). */
  full?: T.Group;
  mid?: T.Group;
  far?: T.Group;
  lod?: SoldierLod;
  /** Phase cumulée de marche (rad) pilotée par la vitesse réelle. */
  walkPhase?: number;
  /** Transition lissée vers le port d'arme en joue (0 = low-ready, 1 = en joue). */
  aimBlend?: number;
  /** Facteur de taille naturel du personnage (0.94..1.06). */
  heightScale?: number;
  /** Archétype de garde-robe pour adapter le style de démarche. */
  gaitArchetype?: string;
  /** Durée écoulée depuis le décès (pilote la chute articulée et le lâcher d'arme). */
  deathTime?: number;
  /** Matériaux clonés localement pour le fondu d'opacité final (jamais partagés). */
  fadeMaterials?: T.Material[];
  /** Maillage de colis porté à deux mains devant le torse (livreurs PNJ). */
  carriedParcel?: T.Group;
  /** Indique si le personnage porte actuellement un colis devant lui. */
  carryingParcel?: boolean;
}

/** Bascule les trois représentations d'un PNJ sans reconstruire son matériel. */
export function applySoldierLod(visual: SoldierVisual, tier: SoldierLod): void {
  visual.lod = tier;
  if (visual.full) visual.full.visible = tier === 'full';
  if (visual.mid) visual.mid.visible = tier === 'mid';
  if (visual.far) visual.far.visible = tier === 'far';
}

const OUTFIT_PALETTES: Record<string, [number, number]> = {
  urban: [0x586574, 0x303e50],
  desert: [0xb29b71, 0x6d604a],
  arctic: [0xb4c5c9, 0x596c77],
  sylva: [0x426646, 0x283e2b],
  port: [0x3b6073, 0x1f3542],
  cryo: [0xa8d4e3, 0x496d7f],
  braise: [0x4c2d26, 0x8f3f26],
  owl: [0x252b2c, 0xb89649],
  cyber: [0x2c3947, 0x27877d],
};

export function createSoldier(
  team: Team,
  weapon: WeaponSpec,
  outfit = 'ranger',
  skinId: SkinId = 'factory'
): SoldierVisual {
  // Différencie clairement l'Équipe 0 et l'Équipe 1 même avec la tenue par défaut `'ranger'`
  const rangerPalette: [number, number] =
    team === 0 ? [0x4a6352, 0x2d3f35] : [0x6e5446, 0x3f332d];
  const palette = outfit === 'ranger' ? rangerPalette : OUTFIT_PALETTES[outfit] ?? rangerPalette;

  const uniform = palette[0];
  const armor = palette[1];
  const root = new T.Group();
  const head = new T.Group();

  const uniformMat = material(uniform, 0.1, 0.7);
  const armorMat = material(armor, 0.1, 0.7);
  const bootMat = material(0x232826, 0.1, 0.7);
  const soleMat = bootMat;
  const gloveMat = bootMat;
  const teamPatch = team === 0 ? 0x67d9b8 : 0xe87d56;

  // Torse anatomique sculpté + porte-plaques profilé épousant le buste + poches tactiques + sac
  buildSculptedTorso(root, uniformMat, uniformMat, true);
  const rigMesh = new T.Mesh(buildContouredGarment('soldier-rig', 0.24, -0.22, 0.218, 0.175, 0.188, 1.2, 0.84), armorMat);
  rigMesh.position.set(0, 1.13, 0);
  rigMesh.castShadow = true;
  rigMesh.receiveShadow = true;
  root.add(rigMesh);
  for (let i = -1; i <= 1; i++) {
    meshBeveledBox(0.105, 0.145, 0.055, i * 0.125, 1.04, -0.175, armor, root);
  }
  const beltMesh = new T.Mesh(buildContouredGarment('soldier-belt', 0.04, -0.04, 0.185, 0.185, 0.19, 1.22, 0.84), armorMat);
  beltMesh.position.set(0, 0.85, 0);
  root.add(beltMesh);
  meshBeveledBox(0.32, 0.28, 0.13, 0, 1.24, 0.23, armor, root);
  meshBox(0.08, 0.18, 0.04, -0.26, 1.26, 0.14, armor, root);
  meshCylinder(0.008, 0.008, 0.22, armor, root, -0.26, 1.44, 0.14, 6);
  // Col, coutures d'épaule, bande de nom et boucle de ceinture.
  meshBox(0.18, 0.035, 0.025, 0, 1.39, -0.145, armor, root);
  for (const side of [-1, 1]) meshBox(0.018, 0.2, 0.018, side * 0.225, 1.21, -0.01, armor, root);
  meshBox(0.12, 0.025, 0.012, 0, 1.24, -0.185, teamPatch, root);
  meshBox(0.055, 0.04, 0.018, 0, 0.86, -0.145, teamPatch, root);

  // Jambes sculptées (cuisses, genouillères tactiques, genou & cheville articulés, bottes détaillées)
  const leftLeg = new T.Group();
  const rightLeg = new T.Group();
  let leftKnee: T.Group | undefined;
  let rightKnee: T.Group | undefined;
  let leftFoot: T.Group | undefined;
  let rightFoot: T.Group | undefined;
  for (const [leg, lx, isLeft] of [
    [leftLeg, -0.13, true],
    [rightLeg, 0.13, false],
  ] as const) {
    leg.position.set(lx, 0.8, 0);
    const knee = buildSculptedLeg(leg, uniformMat, bootMat, soleMat);
    const foot = knee.getObjectByName('foot') as T.Group | undefined;
    if (isLeft) {
      leftKnee = knee;
      leftFoot = foot;
    } else {
      rightKnee = knee;
      rightFoot = foot;
    }
    // Holster de cuisse (droite) et poche de rangement (gauche), du côté extérieur de chaque jambe.
    if (isLeft) meshBox(0.05, 0.14, 0.11, -0.1, -0.1, 0.02, armor, leg);
    else {
      meshBox(0.045, 0.19, 0.095, 0.1, -0.12, 0.02, armor, leg);
      meshBox(0.05, 0.03, 0.1, 0.1, -0.03, 0.02, armor, leg);
    }
    meshBox(0.125, 0.11, 0.09, 0, -0.37, -0.075, armor, leg);
    meshBox(0.13, 0.025, 0.025, 0, -0.29, -0.095, armor, leg);
    meshBox(0.15, 0.02, 0.02, 0, -0.26, -0.095, 0x232826, knee);
    root.add(leg);
  }

  // Visage humain complet sous casque tactique ouvert (yeux, nez, oreilles, bouche visibles !)
  head.position.set(0, 1.59, 0);
  buildDetailedHumanHead(head, {
    skinColor: team === 0 ? 0xc2987c : 0xb3896e,
    hairColor: 0x26201c,
    irisColor: team === 0 ? 0x3b6e8c : 0x5c402d,
    hairStyle: 'buzz',
    headwear: 'helmet_open',
    headwearColor: armor,
    facialHair: team === 0 ? 'none' : 'stubble',
    browMood: 'stern',
  });
  root.add(head);

  // Bras articulés + gants avec pouce & doigts
  const leftArm = new T.Group();
  const rightArm = new T.Group();
  leftArm.position.set(-0.29, 1.36, 0);
  rightArm.position.set(0.29, 1.36, 0);
  buildSculptedArm(leftArm, -1, uniformMat, uniformMat, gloveMat);
  buildSculptedArm(rightArm, 1, uniformMat, uniformMat, gloveMat);
  for (const arm of [leftArm, rightArm]) {
    meshBox(0.105, 0.035, 0.125, 0, -0.255, 0, armor, arm);
    // Épaulière.
    meshBox(0.13, 0.04, 0.15, 0, 0.045, 0, armor, arm);
  }
  root.add(leftArm, rightArm);

  const gun = createWeapon(weapon, false, skinId);
  gun.scale.setScalar(0.8);
  gun.position.set(0.1, 1.16, -0.23);
  root.add(gun);

  const patch = meshBox(0.015, 0.07, 0.095, team === 0 ? -0.365 : 0.365, 1.25, -0.01, teamPatch, root);
  patch.castShadow = false;
  meshBox(0.17, 0.045, 0.014, 0, 1.38, 0.29, teamPatch, root);

  root.traverse((o) => {
    if (o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial) {
      const color = o.material.color.getHex();
      if (color === uniform) finishMaterial(o.material, 'camo');
      else if (color === armor) finishMaterial(o.material, 'fabric');
    }
  });
  root.userData.outfit = outfit;

  optimizeModel(root);
  const visual: SoldierVisual = { root, leftLeg, rightLeg, leftKnee, rightKnee, leftFoot, rightFoot, leftArm, rightArm, head, weapon: gun };
  aimSoldierArms(visual);
  return visual;
}
