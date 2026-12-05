/**
 * ============================================================================
 * TRAFIC AÉRIEN HAUTE FIDÉLITÉ — AVIONS & HÉLICOPTÈRES DESTRUCTIBLES (BLACKOWL)
 * ============================================================================
 *
 * Remplace les anciennes navettes cubiques par de véritables appareils 3D :
 *  1. Avion de ligne biréacteur (fuselage profilé, cockpit vitré, ailes en flèche
 *     avec winglets, 2 turbofans sous ailes, empennage, feux nav, traînées) ;
 *  2. Jet tactique supersonique (cellule furtive, verrière bulle, entrées d'air,
 *     ailes delta, double dérive inclinée, postcombustion lumineuse) ;
 *  3. Hélicoptère tactique de patrouille (fuselage blindé, nez vitré, patins,
 *     turbines, rotor principal 4 pales & rotor de queue animés, projecteur).
 *
 * Gameplay :
 *  - Apparitions périodiques naturelles à travers le ciel de Blackowl ;
 *  - Destructibles par toutes les armes (bonus sniper ×1,6 · lance-roquettes ×2,5) ;
 *  - Fumée / flammes progressives, chute en vrille, explosion aérienne et prime BW/XP/Score ;
 *  - Riposte des hélicoptères tactiques s'ils sont attaqués par le joueur.
 */

import * as T from 'three';
import { clamp, raySphere } from '../math.ts';
import type { Vec3 } from '../types.ts';

export type AircraftKind = 'airliner' | 'jet' | 'helicopter';

export interface AircraftCatalogSpec {
  kind: AircraftKind;
  label: string;
  maxHp: number;
  hitRadius: number;
  cruiseSpeed: number;
  altitudeMin: number;
  altitudeMax: number;
  rewardBw: number;
  rewardXp: number;
  rewardScore: number;
  canRetaliate: boolean;
}

export const AIRCRAFT_CATALOG: Record<AircraftKind, AircraftCatalogSpec> = {
  airliner: {
    kind: 'airliner',
    label: 'AVION DE LIGNE A-320 OWL',
    maxHp: 240,
    hitRadius: 8.5,
    cruiseSpeed: 32,
    altitudeMin: 92,
    altitudeMax: 116,
    rewardBw: 220,
    rewardXp: 300,
    rewardScore: 450,
    canRetaliate: false,
  },
  jet: {
    kind: 'jet',
    label: 'JET TACTIQUE F-29 APEX',
    maxHp: 180,
    hitRadius: 6.2,
    cruiseSpeed: 42,
    altitudeMin: 68,
    altitudeMax: 92,
    rewardBw: 260,
    rewardXp: 360,
    rewardScore: 520,
    canRetaliate: false,
  },
  helicopter: {
    kind: 'helicopter',
    label: 'HÉLICOPTÈRE TACTIQUE UH-8',
    maxHp: 200,
    hitRadius: 5.8,
    cruiseSpeed: 18,
    altitudeMin: 44,
    altitudeMax: 64,
    rewardBw: 300,
    rewardXp: 420,
    rewardScore: 620,
    canRetaliate: true,
  },
};

/** Calcule les dégâts effectifs contre un appareil aérien selon l'arme utilisée. */
export function computeAircraftDamage(rawDamage: number, weaponId: string, explosive = false): number {
  if (!Number.isFinite(rawDamage) || rawDamage <= 0) return 0;
  const mult = explosive || weaponId === 'launcher' ? 2.5 : weaponId === 'dmr' || weaponId === 'marksman' ? 1.6 : 1.0;
  return rawDamage * mult;
}

export interface AircraftHitResult {
  id: number;
  label: string;
  kind: AircraftKind;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  retaliating: boolean;
  point: Vec3;
  reward?: { label: string; bw: number; xp: number; score: number };
}

export interface AerialCallbacks {
  onExplosion?: (pos: Vec3) => void;
  onCrashTrail?: (pos: Vec3, burning: boolean) => void;
  onRetaliateShot?: (from: Vec3, to: Vec3) => void;
}

interface ManagedAircraft {
  id: number;
  spec: AircraftCatalogSpec;
  group: T.Group;
  mainRotor?: T.Object3D;
  tailRotor?: T.Object3D;
  strobeMat: T.MeshStandardMaterial;
  smokeMesh: T.Mesh;
  fireMesh: T.Mesh;
  state: 'flying' | 'crashing' | 'respawning';
  hp: number;
  pos: T.Vector3;
  vel: T.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  orbitCenterX: number;
  orbitCenterZ: number;
  orbitRx: number;
  orbitRz: number;
  orbitDir: 1 | -1;
  angle: number;
  altitude: number;
  crashTimer: number;
  trailTimer: number;
  respawnTimer: number;
  retaliateUntil: number;
  nextShotAt: number;
}

function addPart(
  parent: T.Object3D,
  geo: T.BufferGeometry,
  mat: T.Material,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0
): T.Mesh {
  const m = new T.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

/** Construit un avion de ligne biréacteur très réaliste (avant vers +Z). */
function buildAirlinerMesh(
  ownedGeos: T.BufferGeometry[],
  ownedMats: T.Material[]
): { group: T.Group; strobeMat: T.MeshStandardMaterial } {
  const g = new T.Group();
  const trackG = <TGeo extends T.BufferGeometry>(geo: TGeo) => {
    ownedGeos.push(geo);
    return geo;
  };
  const trackM = <TMat extends T.Material>(m: TMat) => {
    ownedMats.push(m);
    return m;
  };

  const whiteHull = trackM(new T.MeshPhysicalMaterial({ color: 0xeef3f5, metalness: 0.25, roughness: 0.28, clearcoat: 0.9 }));
  const bellyMetal = trackM(new T.MeshStandardMaterial({ color: 0x9aa9b2, metalness: 0.58, roughness: 0.36 }));
  const liveryBlue = trackM(new T.MeshStandardMaterial({ color: 0x1d4f7a, metalness: 0.32, roughness: 0.34 }));
  const liveryGold = trackM(new T.MeshStandardMaterial({ color: 0xe6b94c, metalness: 0.45, roughness: 0.32 }));
  const wingMetal = trackM(new T.MeshStandardMaterial({ color: 0xd3dce0, metalness: 0.48, roughness: 0.32 }));
  const darkGlass = trackM(new T.MeshPhysicalMaterial({ color: 0x101f2b, roughness: 0.08, metalness: 0.35, clearcoat: 1 }));
  const chrome = trackM(new T.MeshStandardMaterial({ color: 0xdbe3e8, metalness: 0.92, roughness: 0.16 }));
  const exhaustGlow = trackM(new T.MeshStandardMaterial({ color: 0xffa652, emissive: 0xff7b29, emissiveIntensity: 1.8 }));
  const navRed = trackM(new T.MeshStandardMaterial({ color: 0xff3b2d, emissive: 0xff2b1f, emissiveIntensity: 3.2 }));
  const navGreen = trackM(new T.MeshStandardMaterial({ color: 0x38f278, emissive: 0x26e668, emissiveIntensity: 3.2 }));
  const strobeMat = trackM(new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xeaf8ff, emissiveIntensity: 3.6 }));
  const contrailMat = trackM(new T.MeshBasicMaterial({ color: 0xf4f8fa, transparent: true, opacity: 0.28, depthWrite: false }));

  // Fuselage principal cylindrique + nez ogival + cône arrière effilé
  addPart(g, trackG(new T.CylinderGeometry(1.45, 1.45, 14.5, 16)), whiteHull, 0, 0, 0, Math.PI / 2);
  addPart(g, trackG(new T.CylinderGeometry(0.18, 1.45, 4.2, 16)), whiteHull, 0, -0.1, 9.3, Math.PI / 2);
  addPart(g, trackG(new T.SphereGeometry(0.32, 10, 8)), liveryBlue, 0, -0.14, 11.35);
  addPart(g, trackG(new T.CylinderGeometry(1.45, 0.38, 5.2, 16)), whiteHull, 0, 0.2, -9.8, Math.PI / 2);
  // Carénage ventral + bande livrée
  addPart(g, trackG(new T.BoxGeometry(2.55, 0.65, 9.5)), bellyMetal, 0, -1.15, 0.2);
  addPart(g, trackG(new T.BoxGeometry(2.96, 0.24, 13.8)), liveryBlue, 0, -0.22, 0.1);
  addPart(g, trackG(new T.BoxGeometry(2.98, 0.1, 13.6)), liveryGold, 0, -0.02, 0.1);
  // Cockpit panoramique + hublots
  addPart(g, trackG(new T.BoxGeometry(1.75, 0.62, 1.85)), darkGlass, 0, 0.65, 8.15, 0.28);
  addPart(g, trackG(new T.BoxGeometry(2.97, 0.26, 11.4)), darkGlass, 0, 0.36, 0.6);

  // Ailes en flèche avec dièdre positif + winglets + 2 réacteurs turbofan suspendus
  for (const side of [-1, 1]) {
    const wing = new T.Group();
    wing.position.set(side * 1.1, -0.35, 1.1);
    wing.rotation.set(0, side * -0.36, side * 0.08);
    addPart(wing, trackG(new T.BoxGeometry(9.6, 0.28, 3.1)), wingMetal, side * 4.6, 0, 0);
    addPart(wing, trackG(new T.BoxGeometry(0.22, 1.55, 1.3)), liveryBlue, side * 9.35, 0.68, -0.35, 0, 0, side * -0.22);
    // Feu de navigation rouge (bâbord +X vu de l'arrière) / vert (tribord)
    addPart(wing, trackG(new T.SphereGeometry(0.24, 8, 8)), side > 0 ? navRed : navGreen, side * 9.45, 0.1, 0.6);
    g.add(wing);

    // Nacelle turbofan + pylône + entrée chromée + tuyère + traînée de condensation
    addPart(g, trackG(new T.BoxGeometry(0.42, 0.9, 1.9)), bellyMetal, side * 4.2, -0.78, 1.15);
    addPart(g, trackG(new T.CylinderGeometry(0.76, 0.68, 2.85, 14)), whiteHull, side * 4.2, -1.25, 1.6, Math.PI / 2);
    addPart(g, trackG(new T.CylinderGeometry(0.78, 0.78, 0.28, 14)), chrome, side * 4.2, -1.25, 3.05, Math.PI / 2);
    addPart(g, trackG(new T.CylinderGeometry(0.56, 0.44, 0.7, 12)), exhaustGlow, side * 4.2, -1.25, -0.05, Math.PI / 2);
    addPart(g, trackG(new T.CylinderGeometry(0.22, 0.95, 22, 8)), contrailMat, side * 4.2, -1.25, -12.5, Math.PI / 2);

    // Stabilisateur horizontal arrière
    addPart(g, trackG(new T.BoxGeometry(4.2, 0.2, 1.65)), wingMetal, side * 2.2, 0.48, -10.5, 0, side * -0.4, side * 0.06);
  }

  // Grande dérive verticale arrière + feux stroboscopiques
  addPart(g, trackG(new T.BoxGeometry(0.32, 4.4, 3.3)), liveryBlue, 0, 2.55, -10.4, -0.34);
  addPart(g, trackG(new T.BoxGeometry(0.36, 0.55, 2.5)), liveryGold, 0, 3.2, -10.6, -0.34);
  addPart(g, trackG(new T.SphereGeometry(0.26, 8, 8)), strobeMat, 0, 4.7, -11.4);
  addPart(g, trackG(new T.SphereGeometry(0.24, 8, 8)), strobeMat, 0, -1.52, 0);

  return { group: g, strobeMat };
}

/** Construit un jet tactique furtif biréacteur haute précision (avant vers +Z). */
function buildJetMesh(
  ownedGeos: T.BufferGeometry[],
  ownedMats: T.Material[]
): { group: T.Group; strobeMat: T.MeshStandardMaterial } {
  const g = new T.Group();
  const trackG = <TGeo extends T.BufferGeometry>(geo: TGeo) => {
    ownedGeos.push(geo);
    return geo;
  };
  const trackM = <TMat extends T.Material>(m: TMat) => {
    ownedMats.push(m);
    return m;
  };

  const stealth = trackM(new T.MeshPhysicalMaterial({ color: 0x3b4752, metalness: 0.62, roughness: 0.34, clearcoat: 0.45 }));
  const darkPanel = trackM(new T.MeshStandardMaterial({ color: 0x222a31, metalness: 0.7, roughness: 0.38 }));
  const accent = trackM(new T.MeshStandardMaterial({ color: 0x45e6d2, emissive: 0x29bfa8, emissiveIntensity: 1.4 }));
  const canopy = trackM(new T.MeshPhysicalMaterial({ color: 0x8a7538, metalness: 0.45, roughness: 0.08, clearcoat: 1 }));
  const burner = trackM(new T.MeshStandardMaterial({ color: 0x70d8ff, emissive: 0x42baff, emissiveIntensity: 3.4 }));
  const navRed = trackM(new T.MeshStandardMaterial({ color: 0xff3b2d, emissive: 0xff2b1f, emissiveIntensity: 3.2 }));
  const navGreen = trackM(new T.MeshStandardMaterial({ color: 0x38f278, emissive: 0x26e668, emissiveIntensity: 3.2 }));
  const strobeMat = trackM(new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdff6ff, emissiveIntensity: 3.5 }));
  const trailMat = trackM(new T.MeshBasicMaterial({ color: 0x99e8ff, transparent: true, opacity: 0.24, depthWrite: false }));

  // Fuselage fuselé + nez radar pointu + verrière bulle dorée
  addPart(g, trackG(new T.BoxGeometry(2.2, 0.92, 10.4)), stealth, 0, 0, 0);
  addPart(g, trackG(new T.ConeGeometry(1.02, 4.4, 8)), stealth, 0, -0.05, 7.3, Math.PI / 2);
  addPart(g, trackG(new T.CapsuleGeometry(0.55, 2.2, 6, 12)), canopy, 0, 0.64, 2.7, Math.PI / 2);

  // Entrées d'air latérales, ailes en flèche, emports sous ailes & double dérive inclinée
  for (const side of [-1, 1]) {
    addPart(g, trackG(new T.BoxGeometry(0.82, 0.72, 4.2)), darkPanel, side * 1.38, -0.1, 1.1);
    addPart(g, trackG(new T.BoxGeometry(5.8, 0.16, 3.6)), stealth, side * 3.8, -0.06, -1.2, 0, side * -0.52);
    addPart(g, trackG(new T.BoxGeometry(0.24, 0.24, 2.4)), accent, side * 6.45, -0.04, -2.5);
    addPart(g, trackG(new T.SphereGeometry(0.18, 8, 8)), side > 0 ? navRed : navGreen, side * 6.55, -0.04, -1.5);
    // Double dérive oblique + stabilisateur arrière
    addPart(g, trackG(new T.BoxGeometry(0.18, 2.45, 2.2)), stealth, side * 1.35, 1.35, -4.3, -0.3, 0, side * -0.28);
    addPart(g, trackG(new T.BoxGeometry(2.4, 0.14, 1.4)), darkPanel, side * 2.1, 0.0, -5.0, 0, side * -0.42);
    // Double réacteur + postcombustion lumineuse + traînée
    addPart(g, trackG(new T.CylinderGeometry(0.46, 0.54, 1.3, 12)), darkPanel, side * 0.62, 0, -5.5, Math.PI / 2);
    addPart(g, trackG(new T.CylinderGeometry(0.36, 0.18, 1.4, 10)), burner, side * 0.62, 0, -6.5, Math.PI / 2);
    addPart(g, trackG(new T.CylinderGeometry(0.16, 0.55, 16, 8)), trailMat, side * 0.62, 0, -14.8, Math.PI / 2);
  }
  addPart(g, trackG(new T.SphereGeometry(0.2, 8, 8)), strobeMat, 0, 0.62, -4.6);

  return { group: g, strobeMat };
}

/** Construit un hélicoptère tactique multi-pièces avec rotors principal et anti-couple animés (avant vers +Z). */
function buildHelicopterMesh(
  ownedGeos: T.BufferGeometry[],
  ownedMats: T.Material[]
): { group: T.Group; mainRotor: T.Object3D; tailRotor: T.Object3D; strobeMat: T.MeshStandardMaterial } {
  const g = new T.Group();
  const trackG = <TGeo extends T.BufferGeometry>(geo: TGeo) => {
    ownedGeos.push(geo);
    return geo;
  };
  const trackM = <TMat extends T.Material>(m: TMat) => {
    ownedMats.push(m);
    return m;
  };

  const hull = trackM(new T.MeshPhysicalMaterial({ color: 0x2c383d, metalness: 0.52, roughness: 0.36, clearcoat: 0.4 }));
  const accent = trackM(new T.MeshStandardMaterial({ color: 0xe6b94c, metalness: 0.35, roughness: 0.42 }));
  const darkSteel = trackM(new T.MeshStandardMaterial({ color: 0x1a2024, metalness: 0.72, roughness: 0.34 }));
  const glass = trackM(new T.MeshPhysicalMaterial({ color: 0x152c38, roughness: 0.06, metalness: 0.28, clearcoat: 1 }));
  const rotorBlur = trackM(new T.MeshBasicMaterial({ color: 0xc2d0d4, transparent: true, opacity: 0.18, side: T.DoubleSide, depthWrite: false }));
  const searchLight = trackM(new T.MeshBasicMaterial({ color: 0xfff6d6, transparent: true, opacity: 0.14, depthWrite: false }));
  const navRed = trackM(new T.MeshStandardMaterial({ color: 0xff3b2d, emissive: 0xff2b1f, emissiveIntensity: 3.2 }));
  const navGreen = trackM(new T.MeshStandardMaterial({ color: 0x38f278, emissive: 0x26e668, emissiveIntensity: 3.2 }));
  const strobeMat = trackM(new T.MeshStandardMaterial({ color: 0xff5a42, emissive: 0xff3b24, emissiveIntensity: 3.5 }));

  // Cellule principale + nez cockpit profilé + verrière + tourelle optique ventrale
  addPart(g, trackG(new T.BoxGeometry(2.35, 1.85, 5.4)), hull, 0, 0, 0.2);
  addPart(g, trackG(new T.BoxGeometry(2.05, 1.25, 2.2)), hull, 0, -0.25, 3.6, 0.22);
  addPart(g, trackG(new T.BoxGeometry(2.08, 1.15, 2.25)), glass, 0, 0.36, 3.25, 0.42);
  addPart(g, trackG(new T.BoxGeometry(2.42, 0.22, 5.1)), accent, 0, -0.35, 0.2);
  addPart(g, trackG(new T.SphereGeometry(0.42, 10, 8)), darkSteel, 0, -1.05, 3.4);

  // Double carénage turbine dorsal + échappements
  for (const side of [-1, 1]) {
    addPart(g, trackG(new T.CylinderGeometry(0.42, 0.48, 2.8, 10)), darkSteel, side * 0.62, 1.15, -0.4, Math.PI / 2);
    // Patins d'atterrissage + jambes
    addPart(g, trackG(new T.CylinderGeometry(0.08, 0.08, 5.6, 8)), darkSteel, side * 1.28, -1.62, 0.5, Math.PI / 2);
    addPart(g, trackG(new T.BoxGeometry(0.12, 0.95, 0.14)), darkSteel, side * 1.12, -1.2, 1.65, 0, 0, side * -0.26);
    addPart(g, trackG(new T.BoxGeometry(0.12, 0.95, 0.14)), darkSteel, side * 1.12, -1.2, -0.85, 0, 0, side * -0.26);
    // Ailettes latérales + feux nav
    addPart(g, trackG(new T.BoxGeometry(1.15, 0.16, 0.85)), hull, side * 1.65, -0.15, 0.2);
    addPart(g, trackG(new T.SphereGeometry(0.16, 8, 8)), side > 0 ? navRed : navGreen, side * 2.22, -0.15, 0.2);
  }

  // Poutre de queue effilée + empennage horizontal + dérive verticale + feux
  addPart(g, trackG(new T.CylinderGeometry(0.56, 0.26, 6.2, 10)), hull, 0, 0.22, -5.4, Math.PI / 2);
  addPart(g, trackG(new T.BoxGeometry(2.6, 0.12, 0.72)), hull, 0, 0.28, -6.2);
  addPart(g, trackG(new T.BoxGeometry(0.24, 2.15, 1.25)), hull, 0, 0.95, -8.35, -0.25);
  addPart(g, trackG(new T.BoxGeometry(0.28, 0.28, 1.1)), accent, 0, 1.55, -8.5, -0.25);
  addPart(g, trackG(new T.SphereGeometry(0.2, 8, 8)), strobeMat, 0, 2.08, -8.7);

  // Faisceau projecteur discret
  addPart(g, trackG(new T.ConeGeometry(2.8, 16, 12, 1, true)), searchLight, 0, -8.8, 6.4, 0.32);

  // Mât & rotor principal 4 pales animé
  addPart(g, trackG(new T.CylinderGeometry(0.18, 0.22, 0.95, 10)), darkSteel, 0, 1.48, 0.2);
  const mainRotor = new T.Group();
  mainRotor.position.set(0, 1.96, 0.2);
  addPart(mainRotor, trackG(new T.CylinderGeometry(0.38, 0.42, 0.22, 10)), darkSteel);
  const bladeGeo = trackG(new T.BoxGeometry(11.6, 0.06, 0.34));
  addPart(mainRotor, bladeGeo, darkSteel, 0, 0, 0, 0.08, 0, 0);
  addPart(mainRotor, bladeGeo, darkSteel, 0, 0, 0, 0.08, Math.PI / 2, 0);
  addPart(mainRotor, trackG(new T.CircleGeometry(5.8, 24)), rotorBlur, 0, -0.02, 0, -Math.PI / 2);
  g.add(mainRotor);

  // Rotor anti-couple arrière 4 pales animé
  const tailRotor = new T.Group();
  tailRotor.position.set(0.28, 1.28, -8.4);
  const tailBladeGeo = trackG(new T.BoxGeometry(0.05, 2.1, 0.18));
  addPart(tailRotor, tailBladeGeo, darkSteel, 0, 0, 0);
  addPart(tailRotor, tailBladeGeo, darkSteel, 0, 0, 0, Math.PI / 2);
  g.add(tailRotor);

  return { group: g, mainRotor, tailRotor, strobeMat };
}

export class AerialTrafficSystem {
  readonly root = new T.Group();
  private readonly aircraft: ManagedAircraft[] = [];
  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];
  private time = 0;

  constructor() {
    const smokeGeo = new T.SphereGeometry(1.8, 8, 8);
    const fireGeo = new T.SphereGeometry(1.4, 8, 8);
    this.ownedGeos.push(smokeGeo, fireGeo);

    const configs: { kind: AircraftKind; cx: number; cz: number; rx: number; rz: number; dir: 1 | -1; alt: number; phase: number }[] = [
      { kind: 'airliner', cx: 0, cz: 0, rx: 390, rz: 330, dir: 1, alt: 104, phase: 0.4 },
      { kind: 'jet', cx: 60, cz: -40, rx: 320, rz: 270, dir: -1, alt: 78, phase: 2.3 },
      { kind: 'helicopter', cx: -60, cz: 40, rx: 220, rz: 195, dir: 1, alt: 52, phase: 1.1 },
      { kind: 'helicopter', cx: 140, cz: 80, rx: 245, rz: 215, dir: -1, alt: 58, phase: 4.1 },
    ];

    configs.forEach((cfg, idx) => {
      const spec = AIRCRAFT_CATALOG[cfg.kind];
      let group: T.Group;
      let mainRotor: T.Object3D | undefined;
      let tailRotor: T.Object3D | undefined;
      let strobeMat: T.MeshStandardMaterial;

      if (cfg.kind === 'airliner') {
        const built = buildAirlinerMesh(this.ownedGeos, this.ownedMats);
        group = built.group;
        strobeMat = built.strobeMat;
      } else if (cfg.kind === 'jet') {
        const built = buildJetMesh(this.ownedGeos, this.ownedMats);
        group = built.group;
        strobeMat = built.strobeMat;
      } else {
        const built = buildHelicopterMesh(this.ownedGeos, this.ownedMats);
        group = built.group;
        mainRotor = built.mainRotor;
        tailRotor = built.tailRotor;
        strobeMat = built.strobeMat;
      }

      const smokeMat = new T.MeshStandardMaterial({ color: 0x2a2d30, transparent: true, opacity: 0.72, roughness: 0.95 });
      const fireMat = new T.MeshBasicMaterial({ color: 0xff6e24, transparent: true, opacity: 0.85 });
      this.ownedMats.push(smokeMat, fireMat);
      const smokeMesh = new T.Mesh(smokeGeo, smokeMat);
      smokeMesh.position.set(0, 0.5, -3.5);
      smokeMesh.visible = false;
      const fireMesh = new T.Mesh(fireGeo, fireMat);
      fireMesh.position.set(0, 0.2, -1.5);
      fireMesh.visible = false;
      group.add(smokeMesh, fireMesh);

      this.aircraft.push({
        id: 900 + idx,
        spec,
        group,
        mainRotor,
        tailRotor,
        strobeMat,
        smokeMesh,
        fireMesh,
        state: 'flying',
        hp: spec.maxHp,
        pos: new T.Vector3(cfg.cx + Math.cos(cfg.phase) * cfg.rx, cfg.alt, cfg.cz + Math.sin(cfg.phase) * cfg.rz),
        vel: new T.Vector3(),
        yaw: 0,
        pitch: 0,
        roll: 0,
        orbitCenterX: cfg.cx,
        orbitCenterZ: cfg.cz,
        orbitRx: cfg.rx,
        orbitRz: cfg.rz,
        orbitDir: cfg.dir,
        angle: cfg.phase,
        altitude: cfg.alt,
        crashTimer: 0,
        trailTimer: 0,
        respawnTimer: 0,
        retaliateUntil: -99,
        nextShotAt: 0,
      });
      this.root.add(group);
    });
  }

  /** Teste un tir raycast contre tous les appareils actifs en vol. */
  raycastHit(
    origin: Vec3,
    dir: Vec3,
    maxDist: number,
    rawDamage: number,
    weaponId: string,
    explosive = false
  ): { dist: number; result: AircraftHitResult } | null {
    let bestDist = maxDist;
    let hitAc: ManagedAircraft | null = null;
    for (const ac of this.aircraft) {
      if (ac.state !== 'flying') continue;
      const hit = raySphere(origin, dir, { x: ac.pos.x, y: ac.pos.y, z: ac.pos.z }, ac.spec.hitRadius);
      if (hit !== null && hit < bestDist) {
        bestDist = hit;
        hitAc = ac;
      }
    }
    if (!hitAc) return null;
    const point: Vec3 = {
      x: origin.x + dir.x * bestDist,
      y: origin.y + dir.y * bestDist,
      z: origin.z + dir.z * bestDist,
    };
    const result = this.applyDamage(hitAc, rawDamage, weaponId, explosive, point);
    return { dist: bestDist, result };
  }

  /** Applique des dégâts d'explosion (roquette / souffle) aux appareils à portée. */
  blastDamage(center: Vec3, radius: number, maxDamage: number): AircraftHitResult[] {
    const hits: AircraftHitResult[] = [];
    for (const ac of this.aircraft) {
      if (ac.state !== 'flying') continue;
      const d = Math.hypot(ac.pos.x - center.x, ac.pos.y - center.y, ac.pos.z - center.z);
      if (d <= radius + ac.spec.hitRadius) {
        const ratio = clamp(1 - d / (radius + ac.spec.hitRadius + 1), 0.35, 1);
        hits.push(
          this.applyDamage(ac, maxDamage * ratio, 'launcher', true, {
            x: ac.pos.x,
            y: ac.pos.y,
            z: ac.pos.z,
          })
        );
      }
    }
    return hits;
  }

  private applyDamage(
    ac: ManagedAircraft,
    rawDamage: number,
    weaponId: string,
    explosive: boolean,
    point: Vec3
  ): AircraftHitResult {
    const dmg = computeAircraftDamage(rawDamage, weaponId, explosive);
    ac.hp = Math.max(0, ac.hp - dmg);
    if (ac.spec.canRetaliate && ac.hp > 0) {
      ac.retaliateUntil = Math.max(ac.retaliateUntil, this.time + 18);
    }
    const destroyed = ac.hp <= 0;
    if (destroyed) {
      ac.state = 'crashing';
      ac.crashTimer = 0;
      ac.retaliateUntil = -99;
      ac.vel.set(Math.sin(ac.yaw) * ac.spec.cruiseSpeed * 0.7, -9, Math.cos(ac.yaw) * ac.spec.cruiseSpeed * 0.7);
    }
    return {
      id: ac.id,
      label: ac.spec.label,
      kind: ac.spec.kind,
      hp: ac.hp,
      maxHp: ac.spec.maxHp,
      destroyed,
      retaliating: ac.spec.canRetaliate && this.time < ac.retaliateUntil && !destroyed,
      point,
      reward: destroyed
        ? {
            label: ac.spec.label,
            bw: ac.spec.rewardBw,
            xp: ac.spec.rewardXp,
            score: ac.spec.rewardScore,
          }
        : undefined,
    };
  }

  update(dt: number, playerPos?: Vec3, callbacks?: AerialCallbacks): void {
    this.time += dt;

    for (const ac of this.aircraft) {
      if (ac.state === 'respawning') {
        ac.respawnTimer -= dt;
        if (ac.respawnTimer <= 0) {
          ac.state = 'flying';
          ac.hp = ac.spec.maxHp;
          ac.angle = (ac.angle + 2.1) % (Math.PI * 2);
          ac.altitude =
            ac.spec.altitudeMin +
            ((ac.id * 17 + Math.floor(this.time)) % 10) * 0.1 * (ac.spec.altitudeMax - ac.spec.altitudeMin);
          ac.pitch = 0;
          ac.roll = 0;
          ac.smokeMesh.visible = false;
          ac.fireMesh.visible = false;
          ac.group.visible = true;
        }
        continue;
      }

      if (ac.mainRotor) ac.mainRotor.rotation.y += dt * 24;
      if (ac.tailRotor) ac.tailRotor.rotation.x += dt * 36;
      ac.strobeMat.emissiveIntensity = Math.sin(this.time * 7 + ac.id) > 0.72 ? 4.5 : 0.4;

      if (ac.state === 'crashing') {
        ac.crashTimer += dt;
        ac.trailTimer -= dt;
        ac.vel.y -= 14 * dt;
        ac.pos.addScaledVector(ac.vel, dt);
        ac.roll += dt * 3.4;
        ac.pitch = clamp(ac.pitch + dt * 0.7, -0.3, 0.85);
        ac.smokeMesh.visible = true;
        ac.fireMesh.visible = true;
        const pulse = 1.1 + Math.sin(this.time * 28) * 0.35;
        ac.fireMesh.scale.setScalar(pulse * 1.65);
        ac.smokeMesh.scale.setScalar(1.5 + ac.crashTimer * 0.8);
        ac.group.position.copy(ac.pos);
        ac.group.rotation.set(ac.pitch, ac.yaw, ac.roll, 'YXZ');

        if (ac.trailTimer <= 0) {
          ac.trailTimer = 0.08;
          callbacks?.onCrashTrail?.({ x: ac.pos.x, y: ac.pos.y, z: ac.pos.z }, true);
        }

        if (ac.pos.y <= 14 || ac.crashTimer >= 2.6) {
          callbacks?.onExplosion?.({ x: ac.pos.x, y: ac.pos.y, z: ac.pos.z });
          ac.state = 'respawning';
          ac.respawnTimer = 20 + (ac.id % 3) * 8;
          ac.group.visible = false;
        }
        continue;
      }

      // État 'flying' : vol normal en boucle majestueuse ou orbite tactique de riposte
      const retaliating = ac.spec.canRetaliate && this.time < ac.retaliateUntil && !!playerPos;
      if (retaliating && playerPos) {
        const orbitR = 54;
        ac.angle += dt * 0.45 * ac.orbitDir;
        const targetX = clamp(playerPos.x + Math.cos(ac.angle) * orbitR, -450, 450);
        const targetZ = clamp(playerPos.z + Math.sin(ac.angle) * orbitR, -450, 450);
        const dx = targetX - ac.pos.x;
        const dz = targetZ - ac.pos.z;
        const dist = Math.max(0.1, Math.hypot(dx, dz));
        const step = Math.min(dist, ac.spec.cruiseSpeed * 1.25 * dt);
        ac.pos.x += (dx / dist) * step;
        ac.pos.z += (dz / dist) * step;
        ac.pos.y += (38 - ac.pos.y) * Math.min(1, dt * 1.8);
        // Nez orienté vers le joueur pendant la riposte
        ac.yaw = Math.atan2(playerPos.x - ac.pos.x, playerPos.z - ac.pos.z);
        ac.pitch = 0.16;
        ac.roll = -0.22 * ac.orbitDir;

        if (this.time >= ac.nextShotAt) {
          ac.nextShotAt = this.time + 1.35;
          const distP = Math.hypot(playerPos.x - ac.pos.x, playerPos.z - ac.pos.z);
          if (distP < 120) {
            callbacks?.onRetaliateShot?.(
              { x: ac.pos.x, y: ac.pos.y - 1.1, z: ac.pos.z },
              { x: playerPos.x, y: playerPos.y + 1.3, z: playerPos.z }
            );
          }
        }
      } else {
        const angularSpeed = ac.spec.cruiseSpeed / Math.max(120, (ac.orbitRx + ac.orbitRz) * 0.5);
        ac.angle += angularSpeed * ac.orbitDir * dt;
        const nx = ac.orbitCenterX + Math.cos(ac.angle) * ac.orbitRx;
        const nz = ac.orbitCenterZ + Math.sin(ac.angle) * ac.orbitRz;
        const vx = -Math.sin(ac.angle) * ac.orbitRx * angularSpeed * ac.orbitDir;
        const vz = Math.cos(ac.angle) * ac.orbitRz * angularSpeed * ac.orbitDir;
        ac.pos.set(nx, ac.altitude + Math.sin(ac.angle * 2) * 2.4, nz);
        ac.yaw = Math.atan2(vx, vz);
        ac.pitch = ac.spec.kind === 'helicopter' ? 0.08 : 0;
        ac.roll = (ac.spec.kind === 'jet' ? 0.34 : ac.spec.kind === 'airliner' ? 0.16 : 0.12) * -ac.orbitDir;
        if (ac.spec.kind === 'helicopter') {
          // Un hélicoptère n'est jamais parfaitement stable : roulis et tangage respirent.
          ac.roll += Math.sin(this.time * 0.9 + ac.id) * 0.03;
          ac.pitch += Math.sin(this.time * 0.7 + ac.id * 2.1) * 0.025;
          ac.pos.y += Math.sin(this.time * 1.3 + ac.id) * 0.35;
        }
      }

      // Effets de fumée et flammes progressifs selon les PV restants
      const hpRatio = ac.hp / ac.spec.maxHp;
      ac.smokeMesh.visible = hpRatio < 0.65;
      ac.fireMesh.visible = hpRatio < 0.32;
      if (ac.smokeMesh.visible) {
        ac.smokeMesh.scale.setScalar(0.9 + Math.sin(this.time * 12 + ac.id) * 0.25);
        ac.trailTimer -= dt;
        if (ac.trailTimer <= 0) {
          ac.trailTimer = hpRatio < 0.32 ? 0.14 : 0.24;
          callbacks?.onCrashTrail?.({ x: ac.pos.x, y: ac.pos.y, z: ac.pos.z }, hpRatio < 0.32);
        }
      }
      if (ac.fireMesh.visible) {
        ac.fireMesh.scale.setScalar(0.8 + Math.sin(this.time * 22 + ac.id) * 0.3);
      }

      ac.group.position.copy(ac.pos);
      ac.group.rotation.set(ac.pitch, ac.yaw, ac.roll, 'YXZ');
    }
  }

  dispose(): void {
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
  }
}
