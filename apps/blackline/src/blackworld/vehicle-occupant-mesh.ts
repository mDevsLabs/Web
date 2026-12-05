import * as T from 'three';

/** Rôle d'un conducteur PNJ installé dans une cabine de véhicule ou un transport en commun. */
export type VehicleDriverRole =
  | 'tram'
  | 'bus'
  | 'truck'
  | 'car'
  | 'taxi'
  | 'patrol'
  | 'ambulance'
  | 'utility';

export interface DetailedDriverOptions {
  role: VehicleDriverRole;
  seed?: number;
  scale?: number;
  geos?: T.BufferGeometry[];
  mats?: T.Material[];
}

export interface DetailedDriverRig {
  group: T.Group;
  headGroup: T.Group;
  leftArmPivot: T.Group;
  rightArmPivot: T.Group;
  baseLeftArmPitch: number;
  baseRightArmPitch: number;
}

export interface AnimatableOnboardPassenger {
  group: T.Group;
  baseYaw?: number;
  phase?: number;
}

const SKIN_PALETTES = [0xd9b092, 0xc69072, 0xe8c7b0, 0x9b6b4c, 0x6f4732, 0xd4a483];
const HAIR_PALETTES = [0x1c1715, 0x3b281c, 0x61442c, 0x16191e, 0x7b5e42, 0x524c48];
const CIVILIAN_COATS = [0x2e4a62, 0x6b323e, 0x3b5842, 0x8c6d46, 0x46395c, 0x252c36, 0xa8553a, 0x2a666e, 0x49515a];
const PANTS_PALETTES = [0x1d232b, 0x252c34, 0x1a1e24, 0x322b26, 0x27323f];

function trackGeo<G extends T.BufferGeometry>(g: G, geos?: T.BufferGeometry[]): G {
  if (geos) geos.push(g);
  return g;
}

function trackMat<M extends T.Material>(m: M, mats?: T.Material[]): M {
  if (mats) mats.push(m);
  return m;
}

function stdMat(
  color: number,
  roughness: number,
  metalness: number,
  mats?: T.Material[],
  emissive = 0x000000,
  emissiveIntensity = 0
): T.MeshStandardMaterial {
  return trackMat(
    new T.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      emissive,
      emissiveIntensity,
    }),
    mats
  );
}

function addBox(
  parent: T.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  material: T.Material,
  geos?: T.BufferGeometry[],
  rx = 0,
  ry = 0,
  rz = 0
): T.Mesh {
  const m = new T.Mesh(trackGeo(new T.BoxGeometry(w, h, d), geos), material);
  m.position.set(x, y, z);
  if (rx !== 0 || ry !== 0 || rz !== 0) m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function addCyl(
  parent: T.Object3D,
  rt: number,
  rb: number,
  h: number,
  segs: number,
  x: number,
  y: number,
  z: number,
  material: T.Material,
  geos?: T.BufferGeometry[],
  rx = 0,
  ry = 0,
  rz = 0
): T.Mesh {
  const m = new T.Mesh(trackGeo(new T.CylinderGeometry(rt, rb, h, segs), geos), material);
  m.position.set(x, y, z);
  if (rx !== 0 || ry !== 0 || rz !== 0) m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function addSculptedHead(
  parent: T.Object3D,
  yOffset: number,
  skinColor: number,
  hairColor: number,
  seed: number,
  geos?: T.BufferGeometry[],
  mats?: T.Material[],
  opts?: {
    capColor?: number;
    visorColor?: number;
    pipingColor?: number;
    hasHeadset?: boolean;
    hasGlasses?: boolean;
    hasHardHat?: boolean;
  }
): T.Group {
  const headGroup = new T.Group();
  headGroup.position.set(0, yOffset, 0.01);
  const skinMat = stdMat(skinColor, 0.62, 0.04, mats);
  const hairMat = stdMat(hairColor, 0.78, 0.05, mats);
  const darkMat = stdMat(0x16191e, 0.45, 0.25, mats);

  // Cou + crâne + mâchoire légèrement modelée
  addCyl(headGroup, 0.058, 0.068, 0.09, 8, 0, -0.09, 0, skinMat, geos);
  const cranium = new T.Mesh(trackGeo(new T.SphereGeometry(0.118, 10, 8), geos), skinMat);
  cranium.scale.set(0.95, 1.06, 0.98);
  cranium.position.set(0, 0.02, 0.01);
  headGroup.add(cranium);

  // Nez, arcades sourcilières & yeux sombres vers +Z
  addBox(headGroup, 0.028, 0.036, 0.026, 0, 0.005, 0.118, skinMat, geos);
  addBox(headGroup, 0.032, 0.016, 0.016, 0.036, 0.028, 0.112, darkMat, geos);
  addBox(headGroup, 0.032, 0.016, 0.016, -0.036, 0.028, 0.112, darkMat, geos);
  addBox(headGroup, 0.044, 0.012, 0.014, 0.038, 0.045, 0.111, hairMat, geos);
  addBox(headGroup, 0.044, 0.012, 0.014, -0.038, 0.045, 0.111, hairMat, geos);
  // Oreilles
  addBox(headGroup, 0.022, 0.044, 0.032, 0.112, 0.014, -0.005, skinMat, geos);
  addBox(headGroup, 0.022, 0.044, 0.032, -0.112, 0.014, -0.005, skinMat, geos);

  if (opts?.hasGlasses) {
    const lensMat = stdMat(0x10161d, 0.18, 0.72, mats);
    addBox(headGroup, 0.044, 0.028, 0.012, 0.038, 0.028, 0.123, lensMat, geos);
    addBox(headGroup, 0.044, 0.028, 0.012, -0.038, 0.028, 0.123, lensMat, geos);
    addBox(headGroup, 0.11, 0.008, 0.01, 0, 0.032, 0.122, darkMat, geos);
  }

  // Cheveux / couvre-chef
  if (opts?.hasHardHat) {
    const hatMat = stdMat(opts.capColor ?? 0xf2c94c, 0.34, 0.16, mats);
    addCyl(headGroup, 0.125, 0.132, 0.085, 10, 0, 0.105, 0.004, hatMat, geos);
    addBox(headGroup, 0.05, 0.024, 0.24, 0, 0.145, 0.005, hatMat, geos);
    addBox(headGroup, 0.23, 0.016, 0.08, 0, 0.072, 0.125, hatMat, geos);
  } else if (opts?.capColor !== undefined) {
    const capMat = stdMat(opts.capColor, 0.56, 0.12, mats);
    const visorMat = stdMat(opts.visorColor ?? 0x101418, 0.25, 0.25, mats);
    addCyl(headGroup, 0.122, 0.126, 0.082, 10, 0, 0.095, -0.005, capMat, geos);
    addBox(headGroup, 0.21, 0.016, 0.11, 0, 0.064, 0.115, visorMat, geos, 0.12, 0, 0);
    if (opts.pipingColor !== undefined) {
      const pipeMat = stdMat(opts.pipingColor, 0.35, 0.25, mats);
      addCyl(headGroup, 0.127, 0.127, 0.02, 10, 0, 0.068, -0.002, pipeMat, geos);
    }
  } else {
    // Coiffure citoyenne variée
    addBox(headGroup, 0.215, 0.075, 0.215, 0, 0.102, -0.005, hairMat, geos);
    addBox(headGroup, 0.215, 0.095, 0.08, 0, 0.04, -0.09, hairMat, geos);
    if (seed % 4 === 0) {
      // Barbe légère ou collier pileux
      addBox(headGroup, 0.15, 0.042, 0.08, 0, -0.045, 0.06, hairMat, geos);
    }
  }

  if (opts?.hasHeadset) {
    const hsMat = stdMat(0x181d22, 0.32, 0.52, mats);
    addBox(headGroup, 0.026, 0.056, 0.048, -0.126, 0.02, 0, hsMat, geos);
    addBox(headGroup, 0.014, 0.014, 0.135, -0.118, -0.012, 0.062, hsMat, geos, 0.18, 0.24, 0);
    const micGlow = stdMat(0x22d3ee, 0.3, 0.2, mats, 0x22d3ee, 0.55);
    addBox(headGroup, 0.018, 0.018, 0.02, -0.082, -0.032, 0.124, micGlow, geos);
  }

  parent.add(headGroup);
  return headGroup;
}

/**
 * Construit un conducteur PNJ articulé (jambes assises, buste en uniforme ou civil,
 * visage sculpté, micro-casque / casquette, et bras articulés tenant le volant ou le manipulateur).
 */
export function buildDetailedVehicleDriverMesh(opts: DetailedDriverOptions): DetailedDriverRig {
  const seed = Math.abs(opts.seed ?? 0);
  const group = new T.Group();
  const scale = opts.scale ?? 1;
  if (scale !== 1) group.scale.setScalar(scale);

  const skinColor = SKIN_PALETTES[seed % SKIN_PALETTES.length];
  const hairColor = HAIR_PALETTES[(seed * 3) % HAIR_PALETTES.length];

  let jacketColor = CIVILIAN_COATS[seed % CIVILIAN_COATS.length];
  let pantsColor = PANTS_PALETTES[seed % PANTS_PALETTES.length];
  let shirtColor = 0xe9eef2;
  let tieColor: number | undefined;
  let vestColor: number | undefined;
  let capColor: number | undefined;
  let pipingColor: number | undefined;
  let badgeColor: number | undefined;
  let hasHeadset = false;
  let hasHardHat = false;
  let hasGlasses = seed % 4 === 1;
  let gloveColor = skinColor;

  switch (opts.role) {
    case 'tram':
      jacketColor = 0x193148;
      pantsColor = 0x142230;
      tieColor = 0xd9383a;
      capColor = 0x162a3d;
      pipingColor = 0x28c7b8;
      badgeColor = 0xe3be58;
      hasHeadset = true;
      break;
    case 'bus':
      jacketColor = 0x245588;
      pantsColor = 0x192534;
      tieColor = 0x1f3a5c;
      capColor = 0x1a304a;
      pipingColor = 0xe3be58;
      badgeColor = 0xf2c94c;
      hasHeadset = true;
      break;
    case 'truck':
      jacketColor = 0x1f3856;
      pantsColor = 0x1f252b;
      vestColor = 0xf59e0b;
      capColor = 0x1e2c3a;
      pipingColor = 0xedf2f5;
      hasHeadset = seed % 2 === 0;
      break;
    case 'patrol':
      jacketColor = 0x1d2b3b;
      pantsColor = 0x151e28;
      capColor = 0x152230;
      pipingColor = 0x62b6ff;
      badgeColor = 0xf0c954;
      hasHeadset = true;
      hasGlasses = true;
      gloveColor = 0x1d2228;
      break;
    case 'ambulance':
      jacketColor = 0x1d3f5e;
      pantsColor = 0x192836;
      vestColor = 0xd9383a;
      badgeColor = 0xf7fafb;
      capColor = 0x1a344c;
      pipingColor = 0xf7fafb;
      hasHeadset = true;
      gloveColor = 0xc5e4f5;
      break;
    case 'taxi':
      jacketColor = 0x2b3138;
      pantsColor = 0x1c2026;
      tieColor = 0xe8b422;
      capColor = 0x20252b;
      pipingColor = 0xe8b422;
      break;
    case 'utility':
      jacketColor = 0x28394a;
      pantsColor = 0x20262c;
      vestColor = 0xf08c24;
      hasHardHat = true;
      capColor = 0xf2c94c;
      break;
    case 'car':
    default:
      shirtColor = seed % 2 === 0 ? 0xdbe2e8 : 0x353b42;
      if (seed % 5 === 0) capColor = 0x2b333b;
      break;
  }

  const jacketMat = stdMat(jacketColor, 0.72, 0.08, opts.mats);
  const pantsMat = stdMat(pantsColor, 0.78, 0.05, opts.mats);
  const shirtMat = stdMat(shirtColor, 0.65, 0.05, opts.mats);
  const skinMat = stdMat(skinColor, 0.62, 0.04, opts.mats);
  const gloveMat = stdMat(gloveColor, 0.58, 0.08, opts.mats);

  // Bassin et cuisses assises vers +Z (plus de tronc coupé flottant)
  addBox(group, 0.34, 0.14, 0.24, 0, 0.09, 0.01, pantsMat, opts.geos);
  addBox(group, 0.135, 0.13, 0.34, 0.095, 0.075, 0.17, pantsMat, opts.geos);
  addBox(group, 0.135, 0.13, 0.34, -0.095, 0.075, 0.17, pantsMat, opts.geos);

  // Buste profilé + épaules
  addBox(group, 0.39, 0.44, 0.22, 0, 0.35, 0, jacketMat, opts.geos);
  addBox(group, 0.44, 0.13, 0.22, 0, 0.51, 0, jacketMat, opts.geos);
  // Col de chemise & ouverture V
  addBox(group, 0.14, 0.14, 0.04, 0, 0.50, 0.102, shirtMat, opts.geos);

  if (tieColor !== undefined) {
    const tieMat = stdMat(tieColor, 0.55, 0.12, opts.mats);
    addBox(group, 0.052, 0.20, 0.028, 0, 0.42, 0.118, tieMat, opts.geos);
  }

  if (vestColor !== undefined) {
    const vestMat = stdMat(vestColor, 0.52, 0.14, opts.mats);
    const stripeMat = stdMat(0xe6eff5, 0.32, 0.24, opts.mats);
    addBox(group, 0.41, 0.34, 0.235, 0, 0.36, 0, vestMat, opts.geos);
    addBox(group, 0.415, 0.036, 0.24, 0, 0.27, 0, stripeMat, opts.geos);
    addBox(group, 0.415, 0.036, 0.24, 0, 0.40, 0, stripeMat, opts.geos);
  }

  if (badgeColor !== undefined) {
    const badgeMat = stdMat(badgeColor, 0.3, 0.65, opts.mats);
    addBox(group, 0.056, 0.068, 0.022, 0.115, 0.45, 0.122, badgeMat, opts.geos);
  }

  if (opts.role === 'tram' || opts.role === 'bus' || opts.role === 'patrol') {
    const micMat = stdMat(0x161a1f, 0.42, 0.35, opts.mats);
    addBox(group, 0.042, 0.075, 0.028, -0.15, 0.55, 0.095, micMat, opts.geos);
  }

  const headGroup = addSculptedHead(group, 0.72, skinColor, hairColor, seed, opts.geos, opts.mats, {
    capColor,
    pipingColor,
    hasHeadset,
    hasGlasses,
    hasHardHat,
  });

  // Bras articulés (épaules -> avant-bras -> mains gantées posées sur volant / pupitre)
  const buildArm = (sideX: number, pitchRad: number, yawIn: number): T.Group => {
    const pivot = new T.Group();
    pivot.position.set(sideX * 0.245, 0.52, 0.02);
    pivot.rotation.set(pitchRad, yawIn, sideX * -0.08);
    // Bras supérieur + avant-bras orientés vers -Y dans le pivot, puis courbés vers +Z
    addBox(pivot, 0.098, 0.22, 0.098, 0, -0.11, 0.02, jacketMat, opts.geos, -0.22, 0, 0);
    const forearmMat = opts.role === 'car' && seed % 3 === 0 ? skinMat : jacketMat;
    addBox(pivot, 0.086, 0.086, 0.25, 0, -0.21, 0.145, forearmMat, opts.geos, 0.18, 0, 0);
    addBox(pivot, 0.076, 0.068, 0.084, 0, -0.225, 0.278, gloveMat, opts.geos);
    group.add(pivot);
    return pivot;
  };

  const baseLeftArmPitch = opts.role === 'tram' ? -0.46 : -0.58;
  const baseRightArmPitch = opts.role === 'tram' ? -0.34 : -0.58;
  const leftArmPivot = buildArm(1, baseLeftArmPitch, -0.18);
  const rightArmPivot = buildArm(-1, baseRightArmPitch, 0.18);

  return {
    group,
    headGroup,
    leftArmPivot,
    rightArmPivot,
    baseLeftArmPitch,
    baseRightArmPitch,
  };
}

/**
 * Construit un passager PNJ détaillé (assis ou debout) pour tramway et bus,
 * avec jambes, bras articulés et accessoires (téléphone, casque audio, sac à dos, tasse).
 */
export function buildDetailedVehiclePassengerMesh(
  seed: number,
  seated: boolean,
  geos?: T.BufferGeometry[],
  mats?: T.Material[]
): T.Group {
  const s = Math.abs(seed);
  const g = new T.Group();

  const skinColor = SKIN_PALETTES[s % SKIN_PALETTES.length];
  const hairColor = HAIR_PALETTES[(s * 5) % HAIR_PALETTES.length];
  const coatColor = CIVILIAN_COATS[s % CIVILIAN_COATS.length];
  const pantsColor = PANTS_PALETTES[(s * 2) % PANTS_PALETTES.length];

  const coatMat = stdMat(coatColor, 0.72, 0.08, mats);
  const pantsMat = stdMat(pantsColor, 0.78, 0.05, mats);
  const skinMat = stdMat(skinColor, 0.62, 0.04, mats);
  const shoeMat = stdMat(0x16181c, 0.7, 0.1, mats);

  if (seated) {
    // Jambes assises (bassin y=0.45, cuisses horizontales + mollets verticaux)
    addBox(g, 0.30, 0.10, 0.22, 0, 0.45, 0.02, pantsMat, geos);
    addBox(g, 0.115, 0.115, 0.32, 0.085, 0.45, 0.17, pantsMat, geos);
    addBox(g, 0.115, 0.115, 0.32, -0.085, 0.45, 0.17, pantsMat, geos);
    addBox(g, 0.11, 0.36, 0.115, 0.085, 0.22, 0.30, pantsMat, geos);
    addBox(g, 0.11, 0.36, 0.115, -0.085, 0.22, 0.30, pantsMat, geos);
    addBox(g, 0.12, 0.075, 0.19, 0.085, 0.04, 0.335, shoeMat, geos);
    addBox(g, 0.12, 0.075, 0.19, -0.085, 0.04, 0.335, shoeMat, geos);
  } else {
    // Jambes debout
    addBox(g, 0.30, 0.10, 0.20, 0, 0.80, 0, pantsMat, geos);
    addBox(g, 0.12, 0.72, 0.125, 0.085, 0.42, 0, pantsMat, geos);
    addBox(g, 0.12, 0.72, 0.125, -0.085, 0.42, 0, pantsMat, geos);
    addBox(g, 0.125, 0.08, 0.20, 0.085, 0.04, 0.035, shoeMat, geos);
    addBox(g, 0.125, 0.08, 0.20, -0.085, 0.04, 0.035, shoeMat, geos);
  }

  const hipY = seated ? 0.50 : 0.84;
  // Torse + épaules + écharpe éventuelle
  addBox(g, 0.34, 0.44, 0.20, 0, hipY + 0.22, 0, coatMat, geos);
  addBox(g, 0.38, 0.12, 0.20, 0, hipY + 0.38, 0, coatMat, geos);

  if (s % 3 === 0) {
    const scarfColors = [0x9e323c, 0x2d6d68, 0xc7923c, 0x4b5563];
    const scarfMat = stdMat(scarfColors[s % scarfColors.length], 0.82, 0.04, mats);
    addBox(g, 0.22, 0.075, 0.22, 0, hipY + 0.45, 0.015, scarfMat, geos);
  }

  // Sac à dos urbain sur une partie des passagers
  if (s % 3 === 1) {
    const packMat = stdMat(s % 2 === 0 ? 0x2b3e4c : 0x5c3c2e, 0.78, 0.08, mats);
    addBox(g, 0.26, 0.34, 0.14, 0, hipY + 0.24, seated ? 0.16 : -0.15, packMat, geos);
  }

  // Tête sculptée + casque audio éventuel
  const headY = hipY + 0.58;
  const headGroup = addSculptedHead(g, headY, skinColor, hairColor, s, geos, mats, {
    capColor: s % 5 === 0 ? 0x2b343d : undefined,
    hasGlasses: s % 6 === 2,
  });

  if (s % 4 === 2) {
    const hpMat = stdMat(0x1f252b, 0.35, 0.4, mats);
    addBox(headGroup, 0.255, 0.025, 0.032, 0, 0.12, 0, hpMat, geos);
    addBox(headGroup, 0.03, 0.064, 0.056, 0.125, 0.015, 0, hpMat, geos);
    addBox(headGroup, 0.03, 0.064, 0.056, -0.125, 0.015, 0, hpMat, geos);
  }

  // Bras gauche et droit complets selon posture
  const hasPhone = s % 2 === 0;
  const addPassengerArm = (sideX: number, pitchX: number, yawY: number, raiseHold = false) => {
    const pivot = new T.Group();
    pivot.position.set(sideX * 0.22, hipY + 0.39, 0.01);
    pivot.rotation.set(pitchX, yawY, sideX * -0.06);
    addBox(pivot, 0.088, 0.22, 0.088, 0, -0.11, 0, coatMat, geos);
    addBox(pivot, 0.078, 0.20, 0.078, 0, -0.25, raiseHold ? 0.05 : 0.07, coatMat, geos, raiseHold ? -0.35 : -0.58, 0, 0);
    addBox(pivot, 0.066, 0.068, 0.07, 0, -0.34, raiseHold ? 0.10 : 0.15, skinMat, geos);
    g.add(pivot);
  };

  if (seated) {
    if (hasPhone) {
      addPassengerArm(1, -0.55, -0.26);
      addPassengerArm(-1, -0.55, 0.26);
      // Téléphone lumineux tenu devant la poitrine
      const phoneCase = stdMat(0x14181e, 0.3, 0.5, mats);
      const phoneScreen = stdMat(0x8be9fd, 0.2, 0.1, mats, 0x56c7e6, 0.65);
      addBox(g, 0.07, 0.115, 0.014, 0, hipY + 0.16, 0.265, phoneCase, geos, -0.55, 0, 0);
      addBox(g, 0.058, 0.098, 0.008, 0, hipY + 0.162, 0.26, phoneScreen, geos, -0.55, 0, 0);
    } else {
      addPassengerArm(1, -0.28, -0.1);
      addPassengerArm(-1, -0.28, 0.1);
    }
  } else if (s % 2 === 0) {
    // Passager debout tenant une barre en hauteur + bras le long du corps
    addPassengerArm(1, -2.15, 0.05, true);
    addPassengerArm(-1, -0.15, 0.08);
  } else {
    // Passager debout consultant son smartphone
    addPassengerArm(1, -0.45, -0.24);
    addPassengerArm(-1, -0.45, 0.24);
    const phoneCase = stdMat(0x14181e, 0.3, 0.5, mats);
    const phoneScreen = stdMat(0xa5f3fc, 0.2, 0.1, mats, 0x56c7e6, 0.55);
    addBox(g, 0.068, 0.11, 0.014, 0, hipY + 0.18, 0.24, phoneCase, geos, -0.5, 0, 0);
    addBox(g, 0.056, 0.094, 0.008, 0, hipY + 0.182, 0.235, phoneScreen, geos, -0.5, 0, 0);
  }

  return g;
}

/** Libère toutes les géométries et matériaux d'un groupe conducteur/passager retiré dynamiquement. */
export function disposeOccupantGroup(group: T.Group): void {
  group.traverse((obj) => {
    if (obj instanceof T.Mesh) {
      obj.geometry.dispose();
      const m = obj.material;
      if (Array.isArray(m)) m.forEach((item) => item.dispose());
      else m.dispose();
    }
  });
}

/** Anime légèrement les passagers à bord selon la cadence de marche/roulage du véhicule. */
export function animateOnboardPassengers(
  passengers: readonly AnimatableOnboardPassenger[],
  timeSec: number,
  speedMps: number
): void {
  const amp = Math.min(1, Math.abs(speedMps) / 10);
  for (let i = 0; i < passengers.length; i++) {
    const p = passengers[i];
    const phase = p.phase ?? i * 1.7;
    const sway = Math.sin(timeSec * 2.1 + phase) * (0.012 + 0.028 * amp);
    const nod = Math.sin(timeSec * 1.45 + phase * 1.3) * (0.01 + 0.018 * amp);
    p.group.rotation.z = sway;
    p.group.rotation.x = nod;
    if (p.baseYaw !== undefined) {
      p.group.rotation.y = p.baseYaw + Math.sin(timeSec * 0.7 + phase) * 0.04;
    }
  }
}
