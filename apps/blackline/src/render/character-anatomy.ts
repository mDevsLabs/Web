/**
 * ============================================================================
 * ANATOMIE 3D SCULPTÉE & VISAGES HUMAINS DÉTAILLÉS (ZÉRO VISAGE CARRÉ VIDE)
 * ============================================================================
 *
 * Construit des têtes, mains, pieds, torses et membres anatomiques fidèles
 * orientés vers l'avant (-Z local), tout en partageant strictement un petit
 * ensemble de matériaux par groupe afin qu'après `optimizeModel(root)`, chaque
 * personnage reste bien en dessous de 32 maillages (budget 140 FPS & tests).
 */

import * as T from 'three';
import { geometries, material } from './primitives.ts';

export type HairStyle =
  | 'crop'
  | 'pompadour'
  | 'sidepart'
  | 'bob'
  | 'bun'
  | 'wavy'
  | 'buzz';

export type HeadwearKind =
  | 'none'
  | 'helmet_open'
  | 'hardhat'
  | 'beanie'
  | 'cap'
  | 'beret';

export interface FaceProfile {
  skinColor: number;
  hairColor: number;
  irisColor: number;
  hairStyle: HairStyle;
  headwear: HeadwearKind;
  headwearColor?: number;
  facialHair?: 'none' | 'stubble' | 'mustache' | 'beard';
  glasses?: boolean;
  browMood?: 'neutral' | 'alert' | 'stern';
}

function cachedGeo(key: string, build: () => T.BufferGeometry): T.BufferGeometry {
  let g = geometries.get(key);
  if (!g) {
    g = build();
    geometries.set(key, g);
  }
  return g;
}

/** Sphère unitaire partagée pour les volumes organiques sculptés. */
function unitSphere(): T.BufferGeometry {
  return cachedGeo('anat-sphere-14x10', () => new T.SphereGeometry(1, 14, 10));
}

/** Torse humain sculpté anatomiquement (pectoraux, omoplates, creux lombaire, taille cintrée, hanches). */
function sculptedTorsoGeo(): T.BufferGeometry {
  return cachedGeo('anat-torso-sculpted-v2', () => {
    const pts = [
      new T.Vector2(0.01, -0.32),
      new T.Vector2(0.168, -0.30),
      new T.Vector2(0.162, -0.22),
      new T.Vector2(0.146, -0.12),
      new T.Vector2(0.172, 0.04),
      new T.Vector2(0.198, 0.16),
      new T.Vector2(0.208, 0.23),
      new T.Vector2(0.162, 0.285),
      new T.Vector2(0.068, 0.305),
      new T.Vector2(0.01, 0.315),
    ];
    const g = new T.LatheGeometry(pts, 18);
    g.scale(1.16, 1.0, 0.72);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      const y = pos.getY(i);
      let z = pos.getZ(i);
      const r = Math.hypot(x, z);
      if (r > 0.02) {
        const chestBand = Math.exp(-Math.pow((y - 0.14) / 0.11, 2));
        const waistBand = Math.exp(-Math.pow((y + 0.11) / 0.1, 2));
        const backBand = Math.exp(-Math.pow((y - 0.16) / 0.12, 2));
        // Pectoraux et relief thoracique vers l'avant (-Z)
        if (z < 0) z -= chestBand * 0.024 * Math.max(0, 1 - Math.abs(x) / 0.22);
        // Creux lombaire et galbe dorsal (+Z)
        if (z > 0) {
          z -= waistBand * 0.02 * Math.max(0, 1 - Math.abs(x) / 0.2);
          z += backBand * 0.016 * Math.max(0, 1 - Math.abs(x) / 0.22);
        }
        // Pincement anatomique léger des hanches au niveau de la taille
        x *= 1 - waistBand * 0.05;
      }
      pos.setXYZ(i, x, y, z);
    }
    g.computeVertexNormals();
    return g;
  });
}

/** Enveloppe vestimentaire/tactique sculptée épousant le galbe du torse sans arêtes cubiques. */
export function buildContouredGarment(
  key: string,
  topY: number,
  bottomY: number,
  topRadius: number,
  waistRadius: number,
  bottomRadius: number,
  xScale = 1.18,
  zScale = 0.78
): T.BufferGeometry {
  return cachedGeo(`anat-garment-${key}`, () => {
    const midY = (topY + bottomY) * 0.5;
    const midUpper = (topY + midY) * 0.5;
    const midLower = (bottomY + midY) * 0.5;
    const pts = [
      new T.Vector2(Math.max(0.02, bottomRadius * 0.94), bottomY),
      new T.Vector2(bottomRadius, bottomY + 0.025),
      new T.Vector2((bottomRadius + waistRadius) * 0.5, midLower),
      new T.Vector2(waistRadius, midY),
      new T.Vector2((waistRadius + topRadius) * 0.52, midUpper),
      new T.Vector2(topRadius, topY - 0.02),
      new T.Vector2(Math.max(0.02, topRadius * 0.9), topY),
    ];
    const g = new T.LatheGeometry(pts, 16);
    g.scale(xScale, 1.0, zScale);
    g.computeVertexNormals();
    return g;
  });
}

function addPart(
  geo: T.BufferGeometry,
  mat: T.Material,
  parent: T.Group,
  px: number,
  py: number,
  pz: number,
  sx = 1,
  sy = 1,
  sz = 1,
  rx = 0,
  ry = 0,
  rz = 0
): T.Mesh {
  const m = new T.Mesh(geo, mat);
  m.position.set(px, py, pz);
  m.scale.set(sx, sy, sz);
  if (rx !== 0 || ry !== 0 || rz !== 0) m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function mixHex(c1: number, c2: number, t: number): number {
  const col = new T.Color(c1).lerp(new T.Color(c2), t);
  return col.getHex();
}

/**
 * Construit une tête humaine complète avec crâne sculpté, cou, mâchoire/menton,
 * oreilles (pavillon + conque), yeux (orbite, sclérotique, iris, pupille,
 * paupières, sourcils), nez (arête, pointe, narines), bouche/lèvres, coiffure et couvre-chef.
 * Limite strictement le nombre de matériaux dans `head` (<= 6) pour `optimizeModel`.
 */
export function buildDetailedHumanHead(head: T.Group, profile: FaceProfile): void {
  const sphere = unitSphere();
  const cyl = cachedGeo('anat-cyl-12', () => new T.CylinderGeometry(1, 1, 1, 12));
  const box = cachedGeo('box', () => new T.BoxGeometry(1, 1, 1));

  // Pool restreint à 5–6 matériaux dans le groupe `head` pour rester sous le budget draw-calls
  const skinMat = material(profile.skinColor, 0.05, 0.65);
  const creaseMat = material(mixHex(profile.skinColor, 0x3b1e19, 0.36), 0.05, 0.78);
  const lipMat = material(mixHex(profile.skinColor, 0xa84f48, 0.44), 0.08, 0.52);
  const scleraMat = material(0xf2ede4, 0.05, 0.35);
  const darkDetailMat = material(0x181a1f, 0.15, 0.35);
  const hairMat = material(profile.hairColor, 0.05, 0.8);
  const irisMat = material(profile.irisColor, 0.1, 0.25);

  // 1. Cou anatomique & base nuque
  addPart(cyl, skinMat, head, 0, -0.145, 0.012, 0.056, 0.115, 0.058);

  // 2. Crâne ovoïde, pommettes & arcade sourcilière
  addPart(sphere, skinMat, head, 0, 0.032, 0.008, 0.108, 0.128, 0.118);
  // Mâchoire inférieure & menton sculpté (-Z = avant)
  addPart(sphere, skinMat, head, 0, -0.054, -0.022, 0.09, 0.072, 0.094);
  addPart(sphere, skinMat, head, 0, -0.09, -0.068, 0.044, 0.036, 0.046);
  // Pommettes & arcade sourcilière
  for (const side of [-1, 1]) {
    addPart(sphere, skinMat, head, side * 0.058, -0.006, -0.076, 0.038, 0.03, 0.034);
    addPart(sphere, skinMat, head, side * 0.038, 0.05, -0.086, 0.042, 0.016, 0.024);
  }

  // 3. Oreilles gauche & droite (hélix extérieur + conque intérieure)
  for (const side of [-1, 1]) {
    addPart(sphere, skinMat, head, side * 0.106, -0.002, 0.006, 0.016, 0.042, 0.026, 0, side * 0.28, 0);
    addPart(sphere, creaseMat, head, side * 0.109, -0.002, 0.004, 0.009, 0.025, 0.015, 0, side * 0.28, 0);
  }

  // 4. Nez sculpté : arête nasale, pointe arrondie, ailes & narines
  addPart(cyl, skinMat, head, 0, 0.008, -0.107, 0.012, 0.052, 0.014, -0.34, 0, 0);
  addPart(sphere, skinMat, head, 0, -0.017, -0.119, 0.02, 0.017, 0.022);
  for (const side of [-1, 1]) {
    addPart(sphere, skinMat, head, side * 0.015, -0.022, -0.112, 0.012, 0.011, 0.012);
    addPart(sphere, creaseMat, head, side * 0.01, -0.026, -0.116, 0.006, 0.005, 0.007);
  }

  // 5. Yeux complets : orbite, sclérotique blanche, iris coloré, pupille, paupières & sourcils
  const browTilt =
    profile.browMood === 'stern' ? -0.19 : profile.browMood === 'alert' ? 0.12 : -0.04;
  for (const side of [-1, 1]) {
    // Creux orbital + ombre
    addPart(sphere, creaseMat, head, side * 0.042, 0.024, -0.095, 0.025, 0.017, 0.012);
    // Globe oculaire (sclérotique)
    addPart(sphere, scleraMat, head, side * 0.042, 0.024, -0.099, 0.02, 0.013, 0.012);
    // Iris coloré
    addPart(sphere, irisMat, head, side * 0.042, 0.024, -0.107, 0.0115, 0.0115, 0.006);
    // Pupille
    addPart(sphere, darkDetailMat, head, side * 0.042, 0.024, -0.111, 0.006, 0.006, 0.004);
    // Paupières supérieure & inférieure
    addPart(box, skinMat, head, side * 0.042, 0.035, -0.102, 0.042, 0.009, 0.018, 0.15, 0, side * -0.06);
    addPart(box, creaseMat, head, side * 0.042, 0.03, -0.106, 0.04, 0.0035, 0.012);
    // Sourcil expressif
    addPart(
      box,
      hairMat,
      head,
      side * 0.043,
      0.049,
      -0.104,
      0.045,
      0.01,
      0.016,
      0,
      side * 0.12,
      side * browTilt
    );
  }

  // 6. Bouche sculptée : lèvre supérieure (arc de Cupidon), pli buccal & lèvre inférieure
  addPart(sphere, lipMat, head, -0.012, -0.048, -0.105, 0.018, 0.0085, 0.013);
  addPart(sphere, lipMat, head, 0.012, -0.048, -0.105, 0.018, 0.0085, 0.013);
  addPart(box, creaseMat, head, 0, -0.053, -0.111, 0.044, 0.0035, 0.009);
  addPart(sphere, lipMat, head, 0, -0.059, -0.103, 0.025, 0.009, 0.014);

  // Pilosité faciale optionnelle (bouc, moustache, barbe taillée)
  if (profile.facialHair === 'mustache') {
    addPart(box, hairMat, head, 0, -0.036, -0.112, 0.052, 0.011, 0.015);
  } else if (profile.facialHair === 'beard' || profile.facialHair === 'stubble') {
    const thick = profile.facialHair === 'beard' ? 1.0 : 0.42;
    addPart(sphere, hairMat, head, 0, -0.072, -0.046, 0.092, 0.058 * thick + 0.025, 0.082);
  }

  // Lunettes citadines fines optionnelles
  if (profile.glasses) {
    for (const side of [-1, 1]) {
      addPart(box, darkDetailMat, head, side * 0.043, 0.038, -0.118, 0.042, 0.005, 0.006);
      addPart(box, darkDetailMat, head, side * 0.043, 0.012, -0.118, 0.042, 0.005, 0.006);
      addPart(box, darkDetailMat, head, side * 0.062, 0.025, -0.118, 0.005, 0.028, 0.006);
      addPart(box, darkDetailMat, head, side * 0.024, 0.025, -0.118, 0.005, 0.028, 0.006);
      addPart(box, darkDetailMat, head, side * 0.092, 0.028, -0.055, 0.005, 0.006, 0.11);
    }
    addPart(box, darkDetailMat, head, 0, 0.029, -0.118, 0.022, 0.005, 0.006);
  }

  // 7. Coiffure variée (jamais au travers du visage : calée >= y=0.055 et à l'arrière +Z)
  if (profile.headwear === 'none' || profile.headwear === 'cap' || profile.headwear === 'helmet_open') {
    // Base capillaire arrière + tempes
    addPart(sphere, hairMat, head, 0, 0.056, 0.022, 0.112, 0.105, 0.116);
    if (profile.hairStyle === 'pompadour' && profile.headwear === 'none') {
      addPart(sphere, hairMat, head, 0, 0.128, -0.028, 0.088, 0.058, 0.102, -0.25, 0, 0);
    } else if (profile.hairStyle === 'sidepart' && profile.headwear === 'none') {
      addPart(sphere, hairMat, head, -0.025, 0.125, -0.012, 0.095, 0.045, 0.105);
    } else if (profile.hairStyle === 'bob' && profile.headwear === 'none') {
      addPart(sphere, hairMat, head, 0, 0.015, 0.038, 0.122, 0.132, 0.105);
    } else if (profile.hairStyle === 'bun' && profile.headwear === 'none') {
      addPart(sphere, hairMat, head, 0, 0.092, 0.118, 0.052, 0.052, 0.052);
    } else if (profile.hairStyle === 'wavy' && profile.headwear === 'none') {
      addPart(sphere, hairMat, head, 0, 0.065, 0.028, 0.122, 0.112, 0.122);
      addPart(sphere, hairMat, head, -0.065, 0.095, -0.02, 0.055, 0.045, 0.065);
    }
  }

  // 8. Couvre-chefs (toujours au-dessus des sourcils pour laisser le visage lisible !)
  if (profile.headwear !== 'none') {
    const hatColor = profile.headwearColor ?? profile.hairColor;
    const hatMat = material(hatColor, 0.1, 0.7);
    if (profile.headwear === 'helmet_open') {
      const helmetGeo = cachedGeo(
        'anat-helmet-open',
        () => new T.SphereGeometry(0.145, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56)
      );
      addPart(helmetGeo, hatMat, head, 0, 0.055, 0.012, 1, 1.05, 1.08);
      // Visière tactique relevée sur le front + jugulaire de nuque
      addPart(box, hatMat, head, 0, 0.115, -0.135, 0.18, 0.036, 0.055, -0.25, 0, 0);
      addPart(box, darkDetailMat, head, 0, 0.15, -0.148, 0.06, 0.055, 0.04);
      for (const side of [-1, 1]) {
        addPart(box, hatMat, head, side * 0.135, 0.025, 0.015, 0.025, 0.09, 0.06);
      }
    } else if (profile.headwear === 'hardhat') {
      const hatDome = cachedGeo(
        'anat-hardhat',
        () => new T.SphereGeometry(0.135, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52)
      );
      addPart(hatDome, hatMat, head, 0, 0.072, 0.005, 1, 1.0, 1.05);
      addPart(box, hatMat, head, 0, 0.076, -0.125, 0.19, 0.016, 0.075, 0.08, 0, 0);
    } else if (profile.headwear === 'beanie') {
      const dome = cachedGeo(
        'anat-beanie',
        () => new T.SphereGeometry(0.124, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58)
      );
      addPart(dome, hatMat, head, 0, 0.068, 0.012, 1.02, 1.15, 1.06);
      addPart(cyl, hatMat, head, 0, 0.078, 0.01, 0.126, 0.042, 0.126);
    } else if (profile.headwear === 'cap') {
      const dome = cachedGeo(
        'anat-cap',
        () => new T.SphereGeometry(0.122, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52)
      );
      addPart(dome, hatMat, head, 0, 0.072, 0.01, 1, 1.0, 1.06);
      addPart(box, hatMat, head, 0, 0.075, -0.135, 0.175, 0.014, 0.105, 0.12, 0, 0);
    } else if (profile.headwear === 'beret') {
      addPart(sphere, hatMat, head, 0.018, 0.122, 0.01, 0.135, 0.044, 0.132, 0.08, 0, -0.16);
    }
  }
}

export type BodyBuild = 'slim' | 'standard' | 'broad';

/**
 * Construit un torse humain sculpté + hanches sur `root` avec morphologie variée.
 */
export function buildSculptedTorso(
  root: T.Group,
  topMat: T.Material,
  pantsMat: T.Material,
  metalnessShirt = false,
  build: BodyBuild = 'standard'
): void {
  const sphere = unitSphere();
  const torsoGeo = sculptedTorsoGeo();
  const widthScale = build === 'slim' ? 0.9 : build === 'broad' ? 1.12 : 1.0;
  const depthScale = build === 'slim' ? 0.92 : build === 'broad' ? 1.08 : 1.0;
  const torso = new T.Mesh(torsoGeo, topMat);
  torso.position.set(0, 1.12, 0);
  torso.scale.set(widthScale, 1, depthScale);
  torso.castShadow = true;
  torso.receiveShadow = true;
  if (metalnessShirt && topMat instanceof T.MeshStandardMaterial) {
    topMat.roughness = 0.58;
    topMat.metalness = 0.08;
  }
  root.add(torso);

  // Épaules arrondies (deltoïdes), clavicules & base de col
  for (const side of [-1, 1]) {
    addPart(sphere, topMat, root, side * 0.235 * widthScale, 1.35, 0, 0.086 * widthScale, 0.094, 0.092 * depthScale);
  }
  addPart(sphere, topMat, root, 0, 1.39, 0.008, 0.115 * widthScale, 0.052, 0.085 * depthScale);
  // Bassin / hanches raccordant les jambes sans coupure
  addPart(sphere, pantsMat, root, 0, 0.81, 0, 0.195 * (build === 'slim' ? 0.96 : widthScale), 0.112, 0.138 * depthScale);
}

/**
 * Construit une jambe anatomique articulée en 3 niveaux (`leg` = hanche/cuisse/rotule,
 * sous-groupe `'lower-leg'` = genou/mollet/cheville, et `'foot'` = chaussure/botte articulée vers -Z).
 */
export function buildSculptedLeg(
  leg: T.Group,
  pantsMat: T.Material,
  bootMat: T.Material,
  soleMat: T.Material
): T.Group {
  const sphere = unitSphere();
  const thigh = cachedGeo('anat-thigh-sculpt', () => {
    const pts = [
      new T.Vector2(0.072, -0.18),
      new T.Vector2(0.082, -0.09),
      new T.Vector2(0.096, 0.04),
      new T.Vector2(0.102, 0.16),
      new T.Vector2(0.088, 0.19),
    ];
    const g = new T.LatheGeometry(pts, 12);
    g.computeVertexNormals();
    return g;
  });
  const calf = cachedGeo('anat-calf-sculpt', () => {
    const pts = [
      new T.Vector2(0.054, -0.165),
      new T.Vector2(0.062, -0.09),
      new T.Vector2(0.081, 0.04),
      new T.Vector2(0.079, 0.13),
      new T.Vector2(0.07, 0.165),
    ];
    const g = new T.LatheGeometry(pts, 12);
    g.computeVertexNormals();
    return g;
  });
  const shoeUpper = cachedGeo('anat-shoe-upper', () => {
    const g = new T.SphereGeometry(1, 10, 8);
    g.scale(0.068, 0.046, 0.135);
    g.computeVertexNormals();
    return g;
  });
  const shoeSole = cachedGeo('anat-shoe-sole', () => {
    const pts = [
      new T.Vector2(0.01, -0.016),
      new T.Vector2(0.074, -0.016),
      new T.Vector2(0.072, 0.014),
      new T.Vector2(0.01, 0.016),
    ];
    const g = new T.LatheGeometry(pts, 10);
    g.scale(1.0, 1.0, 1.95);
    g.computeVertexNormals();
    return g;
  });

  // Segment supérieur : articulation hanche + cuisse musculaire + rotule
  addPart(sphere, pantsMat, leg, 0, -0.02, 0, 0.096, 0.098, 0.098);
  addPart(thigh, pantsMat, leg, 0, -0.19, 0, 1, 1, 1);
  addPart(sphere, pantsMat, leg, 0, -0.37, -0.008, 0.078, 0.074, 0.08);

  // Segment inférieur articulé au genou (y = -0.37) : mollet galbé + cheville + pied articulé
  const lowerLeg = new T.Group();
  lowerLeg.name = 'lower-leg';
  lowerLeg.position.set(0, -0.37, 0);
  addPart(calf, pantsMat, lowerLeg, 0, -0.16, 0.008, 1, 1, 1);
  addPart(sphere, pantsMat, lowerLeg, 0, -0.31, 0.004, 0.062, 0.038, 0.066);

  const foot = new T.Group();
  foot.name = 'foot';
  foot.position.set(0, -0.34, 0);
  addPart(shoeUpper, bootMat, foot, 0, -0.025, -0.042, 1, 1, 1);
  addPart(shoeSole, soleMat, foot, 0, -0.068, -0.036, 1, 1, 1);
  lowerLeg.add(foot);
  leg.add(lowerLeg);
  return lowerLeg;
}

/**
 * Construit un bras articulé complet (`arm` + `forearm`) avec deltoïde, avant-bras fuselé et main anatomique sculptée.
 */
export function buildSculptedArm(
  arm: T.Group,
  side: -1 | 1,
  sleeveMat: T.Material,
  forearmMat: T.Material,
  handMat: T.Material
): void {
  const sphere = unitSphere();
  const upperGeo = cachedGeo('anat-upper-arm-sculpt', () => {
    const pts = [
      new T.Vector2(0.058, -0.14),
      new T.Vector2(0.068, -0.04),
      new T.Vector2(0.076, 0.07),
      new T.Vector2(0.072, 0.14),
    ];
    const g = new T.LatheGeometry(pts, 11);
    g.computeVertexNormals();
    return g;
  });
  const lowerGeo = cachedGeo('anat-lower-arm-sculpt', () => {
    const pts = [
      new T.Vector2(0.044, -0.13),
      new T.Vector2(0.054, -0.02),
      new T.Vector2(0.064, 0.09),
      new T.Vector2(0.058, 0.13),
    ];
    const g = new T.LatheGeometry(pts, 11);
    g.computeVertexNormals();
    return g;
  });

  addPart(sphere, sleeveMat, arm, 0, -0.01, 0, 0.076, 0.078, 0.076);
  addPart(upperGeo, sleeveMat, arm, 0, -0.15, 0, 1, 1, 1);
  addPart(sphere, forearmMat, arm, 0, -0.29, 0.01, 0.058, 0.054, 0.058);

  const forearm = new T.Group();
  forearm.name = 'forearm';
  forearm.position.y = -0.3;
  addPart(lowerGeo, forearmMat, forearm, 0, -0.13, 0, 1, 1, 1);

  // Main sculptée souple (paume ovoïde + doigts groupés + pouce articulé, sans angles vifs)
  addPart(sphere, handMat, forearm, 0, -0.282, -0.004, 0.036, 0.044, 0.026);
  addPart(sphere, handMat, forearm, 0, -0.326, -0.016, 0.032, 0.038, 0.02, 0.22, 0, 0);
  addPart(sphere, handMat, forearm, -side * 0.038, -0.285, -0.028, 0.014, 0.028, 0.014, 0.25, 0, side * 0.35);

  arm.add(forearm);
}
