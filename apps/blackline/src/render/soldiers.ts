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
import type { SoldierProfile } from './soldier-profiles.ts';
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
  /** Constructeurs paresseux pour mid/far : un seul niveau LOD monté à la fois dans la scène. */
  lodFactory?: { mid: () => T.Group; far: () => T.Group };
  /** Maillage de colis porté à deux mains devant le torse (livreurs PNJ). */
  carriedParcel?: T.Group;
  /** Indique si le personnage porte actuellement un colis devant lui. */
  carryingParcel?: boolean;
}

/** Instancie à la demande le niveau LOD actif et n'en garde qu'un seul monté dans `root`. */
export function applySoldierLod(visual: SoldierVisual, tier: SoldierLod): void {
  visual.lod = tier;
  if (tier === 'mid' && !visual.mid && visual.lodFactory) {
    visual.mid = visual.lodFactory.mid();
    const groups = (visual.root.userData.lodGroups as T.Object3D[] | undefined) ?? [];
    groups.push(visual.mid);
    visual.root.userData.lodGroups = groups;
    if (visual.fadeMaterials) visual.fadeMaterials = undefined;
  } else if (tier === 'far' && !visual.far && visual.lodFactory) {
    visual.far = visual.lodFactory.far();
    const groups = (visual.root.userData.lodGroups as T.Object3D[] | undefined) ?? [];
    groups.push(visual.far);
    visual.root.userData.lodGroups = groups;
    if (visual.fadeMaterials) visual.fadeMaterials = undefined;
  }
  const syncAttach = (grp: T.Group | undefined, active: boolean) => {
    if (!grp) return;
    grp.visible = active;
    if (active) {
      if (grp.parent !== visual.root) visual.root.add(grp);
    } else if (grp.parent === visual.root) {
      visual.root.remove(grp);
    }
  };
  if (visual.lodFactory) {
    syncAttach(visual.full, tier === 'full');
    syncAttach(visual.mid, tier === 'mid');
    syncAttach(visual.far, tier === 'far');
  } else {
    if (visual.full) visual.full.visible = tier === 'full';
    if (visual.mid) visual.mid.visible = tier === 'mid';
    if (visual.far) visual.far.visible = tier === 'far';
  }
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
  skinId: SkinId = 'factory',
  profile?: SoldierProfile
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
  const build = profile?.build ?? 'standard';
  const widthFactor = build === 'broad' ? 1.1 : build === 'slim' ? 0.92 : 1.0;

  // Torse anatomique sculpté + porte-plaques profilé épousant le buste + équipement distinctif par rôle
  buildSculptedTorso(root, uniformMat, uniformMat, true, build);
  const rigKey = profile?.heavyArmor ? 'soldier-rig-heavy' : profile?.lightRig ? 'soldier-rig-light' : 'soldier-rig';
  const rigMesh = new T.Mesh(
    buildContouredGarment(
      rigKey,
      profile?.heavyArmor ? 0.26 : 0.24,
      profile?.lightRig ? -0.18 : -0.22,
      (profile?.heavyArmor ? 0.236 : profile?.lightRig ? 0.205 : 0.218) * widthFactor,
      (profile?.heavyArmor ? 0.195 : profile?.lightRig ? 0.165 : 0.175) * widthFactor,
      (profile?.heavyArmor ? 0.206 : profile?.lightRig ? 0.176 : 0.188) * widthFactor,
      1.2,
      profile?.heavyArmor ? 0.9 : 0.84
    ),
    armorMat
  );
  rigMesh.position.set(0, 1.13, 0);
  rigMesh.castShadow = true;
  rigMesh.receiveShadow = true;
  root.add(rigMesh);

  // Poches chargeurs (lourdes, standards ou bandoulière légère pour flanker)
  const pouchCount = profile?.lightRig ? 2 : 3;
  for (let i = 0; i < pouchCount; i++) {
    const offset = pouchCount === 2 ? (i === 0 ? -0.095 : 0.095) : (i - 1) * 0.125;
    meshBeveledBox(0.105, profile?.heavyArmor ? 0.165 : 0.145, profile?.heavyArmor ? 0.068 : 0.055, offset, 1.04, -0.175 * widthFactor, armor, root);
  }
  if (profile?.lightRig) {
    // Bandoulière diagonale tactique sur le torse (réutilise le matériau `armor` pour le batching)
    const strap = meshBox(0.055, 0.5, 0.025, 0, 1.18, -0.165, armor, root);
    strap.rotation.z = 0.62;
  }
  if (profile?.heavyArmor) {
    // Collier balistique renforcé autour de la nuque
    meshBeveledBox(0.26, 0.085, 0.22, 0, 1.41, 0.01, armor, root);
  }

  const beltMesh = new T.Mesh(buildContouredGarment('soldier-belt', 0.04, -0.04, 0.185 * widthFactor, 0.185 * widthFactor, 0.19 * widthFactor, 1.22, 0.84), armorMat);
  beltMesh.position.set(0, 0.85, 0);
  root.add(beltMesh);

  // Sac dorsal adapté au rôle (grand sac radio pour anchor, compact pour flanker, standard pour assault)
  const packW = profile?.heavyArmor ? 0.36 : profile?.lightRig ? 0.25 : 0.32;
  const packH = profile?.heavyArmor ? 0.36 : profile?.lightRig ? 0.24 : 0.28;
  const packD = profile?.heavyArmor ? 0.17 : profile?.lightRig ? 0.1 : 0.13;
  meshBeveledBox(packW, packH, packD, 0, 1.24, 0.23, armor, root);
  // Radio latérale + antenne fouet
  meshBox(0.08, 0.18, 0.04, -0.26 * widthFactor, 1.26, 0.14, armor, root);
  if (profile?.radioAntenna !== false) {
    const antLen = profile?.heavyArmor ? 0.42 : 0.24;
    meshCylinder(0.008, 0.008, antLen, armor, root, -0.26 * widthFactor, 1.35 + antLen * 0.5, 0.14, 6);
  }

  // Col, coutures d'épaule, bande de nom et boucle de ceinture.
  meshBox(0.18, 0.035, 0.025, 0, 1.39, -0.145, armor, root);
  for (const side of [-1, 1]) meshBox(0.018, 0.2, 0.018, side * 0.225 * widthFactor, 1.21, -0.01, armor, root);
  meshBox(0.12, 0.025, 0.012, 0, 1.24, -0.185 * widthFactor, teamPatch, root);
  meshBox(0.055, 0.04, 0.018, 0, 0.86, -0.145 * widthFactor, teamPatch, root);

  // Jambes sculptées (cuisses, genouillères tactiques, genou & cheville articulés, bottes détaillées)
  const leftLeg = new T.Group();
  const rightLeg = new T.Group();
  let leftKnee: T.Group | undefined;
  let rightKnee: T.Group | undefined;
  let leftFoot: T.Group | undefined;
  let rightFoot: T.Group | undefined;
  for (const [leg, lx, isLeft] of [
    [leftLeg, -0.13 * widthFactor, true],
    [rightLeg, 0.13 * widthFactor, false],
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
    meshBox(0.125, profile?.heavyArmor ? 0.135 : 0.11, 0.09, 0, -0.37, -0.075, armor, leg);
    meshBox(0.13, 0.025, 0.025, 0, -0.29, -0.095, armor, leg);
    meshBox(0.15, 0.02, 0.02, 0, -0.26, -0.095, 0x232826, knee);
    root.add(leg);
  }

  // Visage humain complet sous couvre-chef tactique varié (casque ouvert, casquette ou bonnet)
  head.position.set(0, 1.59, 0);
  const face = profile?.face;
  buildDetailedHumanHead(head, {
    skinColor: face?.skinColor ?? (team === 0 ? 0xc2987c : 0xb3896e),
    hairColor: face?.hairColor ?? 0x26201c,
    irisColor: face?.irisColor ?? (team === 0 ? 0x3b6e8c : 0x5c402d),
    hairStyle: face?.hairStyle ?? 'buzz',
    headwear: face?.headwear ?? 'helmet_open',
    headwearColor: armor,
    facialHair: face?.facialHair ?? (team === 0 ? 'none' : 'stubble'),
    glasses: face?.glasses ?? false,
    browMood: face?.browMood ?? 'stern',
  });
  // Visière tactique relevée sur le front du casque pour `anchor` et certains `assault`
  if (profile?.tacticalVisor && (face?.headwear ?? 'helmet_open') === 'helmet_open') {
    meshBox(0.18, 0.045, 0.05, 0, 0.095, -0.115, armor, head);
  }
  root.add(head);

  // Bras articulés + gants avec pouce & doigts + épaulières proportionnées au rôle
  const leftArm = new T.Group();
  const rightArm = new T.Group();
  leftArm.position.set(-0.29 * widthFactor, 1.36, 0);
  rightArm.position.set(0.29 * widthFactor, 1.36, 0);
  buildSculptedArm(leftArm, -1, uniformMat, uniformMat, gloveMat);
  buildSculptedArm(rightArm, 1, uniformMat, uniformMat, gloveMat);
  for (const arm of [leftArm, rightArm]) {
    meshBox(0.105, 0.035, 0.125, 0, -0.255, 0, armor, arm);
    // Épaulière renforcée pour `anchor`, profilée pour `flanker`
    meshBox(
      profile?.heavyArmor ? 0.16 : 0.13,
      profile?.heavyArmor ? 0.075 : 0.04,
      profile?.heavyArmor ? 0.175 : 0.15,
      0,
      0.045,
      0,
      armor,
      arm
    );
  }
  root.add(leftArm, rightArm);

  const gun = createWeapon(weapon, false, skinId);
  gun.scale.setScalar(0.8);
  gun.position.set(0.1, 1.16, -0.23);
  root.add(gun);

  const patch = meshBox(0.015, 0.07, 0.095, (team === 0 ? -0.365 : 0.365) * widthFactor, 1.25, -0.01, teamPatch, root);
  patch.castShadow = false;
  meshBox(0.17, 0.045, 0.014, 0, 1.38, 0.29, teamPatch, root);

  root.traverse((o) => {
    if (o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial) {
      const color = o.material.color.getHex();
      if (color === uniform) o.material = finishMaterial(o.material, 'camo');
      else if (color === armor) o.material = finishMaterial(o.material, 'fabric');
    }
  });
  root.userData.outfit = outfit;
  if (profile?.role) root.userData.role = profile.role;

  optimizeModel(root);
  const heightScale = profile?.heightScale ?? 1;
  if (heightScale !== 1) root.scale.setScalar(heightScale);
  const visual: SoldierVisual = { root, leftLeg, rightLeg, leftKnee, rightKnee, leftFoot, rightFoot, leftArm, rightArm, head, weapon: gun, heightScale };
  aimSoldierArms(visual);
  return visual;
}
