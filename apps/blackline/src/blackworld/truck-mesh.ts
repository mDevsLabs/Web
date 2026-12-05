/**
 * Maillage 3D détaillé du camion de livraison porteur 7,5 t BlackFreight (calqué sur `bus-mesh.ts`).
 *
 * Comporte :
 *  - Châssis, roues avant directrices et essieu arrière jumelé ;
 *  - Cabine 1P jouable complète : pare-brise, essuie-glaces, tableau de bord lumineux +
 *    écran GPS, volant 3 branches rotatif, rétroviseurs latéraux, porte conducteur ;
 *  - Caisse cargo isolée et éclairée avec 2 portes arrière battantes + hayon élévateur
 *    hydraulique animé `[O]` ;
 *  - 6 emplacements cargo visibles en temps réel selon les colis réellement chargés ;
 *  - Gyrophares ambre de toiture, feux stop, feux de recul, clignotants/détresse et chauffeur PNJ.
 */

import * as T from 'three';
import {
  TRUCK_CAB_FLOOR_Y,
  TRUCK_HEIGHT,
  TRUCK_LENGTH,
  TRUCK_MAX_CARGO_SLOTS,
  TRUCK_WHEEL_RADIUS,
  TRUCK_WIDTH,
  type ParcelKind,
} from './truck-layout.ts';
import type { TruckPhysicsState } from './truck-physics.ts';
import { buildDetailedVehicleDriverMesh } from './vehicle-occupant-mesh.ts';

function makeTruckSignTexture(code: string, subtitle: string, primaryHex: string): T.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = primaryHex;
    ctx.fillRect(14, 18, 96, 92);
    ctx.fillStyle = '#071019';
    ctx.font = 'bold 34px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(code, 62, 76);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 30px "JetBrains Mono", monospace';
    ctx.fillText('BLACKFREIGHT', 128, 56);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 22px "JetBrains Mono", monospace';
    ctx.fillText(subtitle, 128, 96);
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

export interface TruckVisual {
  root: T.Group;
  bodyGroup: T.Group;
  wheels: T.Group[];
  frontWheels: T.Group[];
  steeringWheel: T.Group;
  cabDoorPivot: T.Group;
  doorLeftPivot: T.Group;
  doorRightPivot: T.Group;
  tailgatePivot: T.Group;
  cargoSlotGroups: { group: T.Group; body: T.Mesh; tape: T.Mesh }[];
  npcDriver: T.Group;
  cabEyeLocal: { x: number; y: number; z: number };
  cargoEyeLocal: { x: number; y: number; z: number };
  updateVisual: (
    state: TruckPhysicsState,
    timeSec: number,
    playerInCab: boolean,
    cargoKinds: readonly ParcelKind[],
    bodyHeightY?: number
  ) => void;
  dispose: () => void;
}

export function buildTruckVisual(opts: { code: string; isNpc: boolean }): TruckVisual {
  const root = new T.Group();
  const bodyGroup = new T.Group();
  root.add(bodyGroup);

  const geos: T.BufferGeometry[] = [];
  const mats: T.Material[] = [];
  const texs: T.Texture[] = [];

  const geo = <G extends T.BufferGeometry>(g: G): G => {
    geos.push(g);
    return g;
  };
  const mat = <M extends T.Material>(m: M): M => {
    mats.push(m);
    return m;
  };
  const box = (
    parent: T.Object3D,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    m: T.Material
  ): T.Mesh => {
    const mesh = new T.Mesh(geo(new T.BoxGeometry(w, h, d)), m);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  const hw = TRUCK_WIDTH * 0.5;
  const hl = TRUCK_LENGTH * 0.5;

  // Palette BlackFreight (Bleu ardoise + Blanc technique + Bandes haute visibilité ambre/cyan)
  const cabBodyMat = mat(
    new T.MeshStandardMaterial({
      color: opts.isNpc ? 0x1e3a5f : 0x244668,
      roughness: 0.36,
      metalness: 0.25,
    })
  );
  const cargoWallMat = mat(new T.MeshStandardMaterial({ color: 0xe6edf2, roughness: 0.48, metalness: 0.08 }));
  const cargoInnerMat = mat(new T.MeshStandardMaterial({ color: 0xb9c3cc, roughness: 0.72 }));
  const cargoFloorMat = mat(new T.MeshStandardMaterial({ color: 0x5c4734, roughness: 0.88 }));
  const chassisMat = mat(new T.MeshStandardMaterial({ color: 0x1d232b, roughness: 0.75, metalness: 0.45 }));
  const chromeMat = mat(new T.MeshStandardMaterial({ color: 0xb8c4ce, roughness: 0.26, metalness: 0.8 }));
  const stripeMat = mat(new T.MeshStandardMaterial({ color: opts.isNpc ? 0xf59e0b : 0x22d3ee, roughness: 0.35 }));
  const darkTrimMat = mat(new T.MeshStandardMaterial({ color: 0x171c22, roughness: 0.72 }));
  const tireMat = mat(new T.MeshStandardMaterial({ color: 0x15181b, roughness: 0.9 }));
  const glassMat = mat(
    new T.MeshStandardMaterial({ color: 0x1e3645, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.34 })
  );

  // Matériaux émissifs animés
  const headMat = mat(new T.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0xfff3d1, emissiveIntensity: 0.45 }));
  const tailMat = mat(new T.MeshStandardMaterial({ color: 0x991b1b, emissive: 0xef4444, emissiveIntensity: 0.45 }));
  const revMat = mat(new T.MeshStandardMaterial({ color: 0xcbd5e1, emissive: 0xffffff, emissiveIntensity: 0.05 }));
  const blinkLMat = mat(new T.MeshStandardMaterial({ color: 0x92400e, emissive: 0xf59e0b, emissiveIntensity: 0.05 }));
  const blinkRMat = mat(new T.MeshStandardMaterial({ color: 0x92400e, emissive: 0xf59e0b, emissiveIntensity: 0.05 }));
  const beaconMat = mat(new T.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.2 }));
  const cargoLampMat = mat(new T.MeshStandardMaterial({ color: 0xe2e8f0, emissive: 0xfef08a, emissiveIntensity: 0.2 }));

  // 1. Châssis longerons & pare-chocs avant/arrière
  box(bodyGroup, 1.15, 0.24, TRUCK_LENGTH - 0.3, 0, 0.56, 0, chassisMat);
  box(bodyGroup, TRUCK_WIDTH - 0.06, 0.36, 0.26, 0, 0.56, hl - 0.14, chassisMat);
  box(bodyGroup, 0.65, 0.2, 0.06, 0, 0.55, hl + 0.01, chromeMat);
  // Coffres latéraux inter-essieux
  for (const sx of [-1, 1]) {
    box(bodyGroup, 0.28, 0.34, 1.85, sx * (hw - 0.18), 0.58, 0.15, darkTrimMat);
  }

  // 2. Trains roulants (avant directeur + arrière jumelé)
  const wheels: T.Group[] = [];
  const frontWheels: T.Group[] = [];
  const wheelGeo = geo(new T.CylinderGeometry(TRUCK_WHEEL_RADIUS, TRUCK_WHEEL_RADIUS, 0.28, 16));
  const rimGeo = geo(new T.CylinderGeometry(0.24, 0.24, 0.3, 12));
  wheelGeo.rotateZ(Math.PI / 2);
  rimGeo.rotateZ(Math.PI / 2);

  const addWheel = (wx: number, wz: number, isFront: boolean, dual = false) => {
    const pivot = new T.Group();
    pivot.position.set(wx, TRUCK_WHEEL_RADIUS, wz);
    const spinGroup = new T.Group();
    pivot.add(spinGroup);
    const offsets = dual ? [-0.15, 0.15] : [0];
    for (const ox of offsets) {
      const tire = new T.Mesh(wheelGeo, tireMat);
      tire.position.x = ox;
      const rim = new T.Mesh(rimGeo, chromeMat);
      rim.position.x = ox;
      spinGroup.add(tire, rim);
    }
    bodyGroup.add(pivot);
    wheels.push(spinGroup);
    if (isFront) frontWheels.push(pivot);
  };
  addWheel(hw - 0.18, 2.3, true, false);
  addWheel(-hw + 0.18, 2.3, true, false);
  addWheel(hw - 0.24, -2.05, false, true);
  addWheel(-hw + 0.24, -2.05, false, true);

  // 3. Caisse cargo arrière (z = -3.58 .. +1.42, longueur 5.0 m, plancher y = 0.88)
  const cargoZMin = -hl + 0.15; // -3.575
  const cargoZMax = 1.42;
  const cargoLen = cargoZMax - cargoZMin;
  const cargoMidZ = (cargoZMin + cargoZMax) * 0.5;
  const cargoRoofY = TRUCK_HEIGHT;
  const cargoWallH = cargoRoofY - 0.88;
  const cargoWallMidY = 0.88 + cargoWallH * 0.5;

  // Plancher cargo & paroi avant
  box(bodyGroup, TRUCK_WIDTH - 0.08, 0.1, cargoLen, 0, 0.85, cargoMidZ, cargoFloorMat);
  box(bodyGroup, TRUCK_WIDTH - 0.08, cargoWallH, 0.08, 0, cargoWallMidY, cargoZMax - 0.04, cargoWallMat);
  // Plafond cargo + plafonnier intérieur
  box(bodyGroup, TRUCK_WIDTH - 0.04, 0.1, cargoLen, 0, cargoRoofY - 0.05, cargoMidZ, cargoWallMat);
  box(bodyGroup, 0.36, 0.04, 1.4, 0, cargoRoofY - 0.11, cargoMidZ, cargoLampMat);

  // Parois latérales cargo (extérieures + doublure intérieure + rails d'arrimage)
  for (const sx of [-1, 1]) {
    box(bodyGroup, 0.08, cargoWallH, cargoLen, sx * (hw - 0.04), cargoWallMidY, cargoMidZ, cargoWallMat);
    box(bodyGroup, 0.02, cargoWallH - 0.2, cargoLen - 0.2, sx * (hw - 0.09), cargoWallMidY, cargoMidZ, cargoInnerMat);
    box(bodyGroup, 0.04, 0.09, cargoLen - 0.3, sx * (hw - 0.1), 1.45, cargoMidZ, chromeMat);
    // Bande couleur latérale & logo
    box(bodyGroup, 0.02, 0.16, cargoLen - 0.12, sx * (hw + 0.01), 1.05, cargoMidZ, stripeMat);
  }
  // Encadrement de baie arrière
  for (const sx of [-1, 1]) {
    box(bodyGroup, 0.14, cargoWallH, 0.12, sx * (hw - 0.07), cargoWallMidY, cargoZMin + 0.04, steelMatOrChrome(chromeMat));
  }
  box(bodyGroup, TRUCK_WIDTH, 0.16, 0.14, 0, cargoRoofY - 0.08, cargoZMin + 0.04, chromeMat);

  // Pancartes latérales BlackFreight
  const sideTex = makeTruckSignTexture(opts.code, opts.isNpc ? 'TOURNÉE VILLE' : 'LIVRAISON PRIORITAIRE', opts.isNpc ? '#f59e0b' : '#22d3ee');
  if (sideTex) texs.push(sideTex);
  const sideSignMat = mat(
    new T.MeshStandardMaterial(
      sideTex ? { map: sideTex, roughness: 0.45 } : { color: 0x1e293b, roughness: 0.45 }
    )
  );
  for (const sx of [-1, 1]) {
    const sign = new T.Mesh(geo(new T.BoxGeometry(0.02, 0.72, 3.2)), sideSignMat);
    sign.position.set(sx * (hw + 0.01), 2.15, cargoMidZ);
    if (sx < 0) sign.rotation.y = Math.PI;
    bodyGroup.add(sign);
  }

  // Portes arrière battantes (gondées à z = cargoZMin)
  const doorH = cargoWallH - 0.14;
  const doorW = (TRUCK_WIDTH - 0.28) * 0.5;
  const doorLeftPivot = new T.Group();
  doorLeftPivot.position.set(hw - 0.14, cargoWallMidY - 0.04, cargoZMin);
  const leftLeaf = box(doorLeftPivot, doorW, doorH, 0.06, -doorW * 0.5, 0, -0.02, cargoWallMat);
  box(leftLeaf, 0.05, 0.65, 0.08, -doorW * 0.32, 0, -0.02, chromeMat);
  bodyGroup.add(doorLeftPivot);

  const doorRightPivot = new T.Group();
  doorRightPivot.position.set(-hw + 0.14, cargoWallMidY - 0.04, cargoZMin);
  const rightLeaf = box(doorRightPivot, doorW, doorH, 0.06, doorW * 0.5, 0, -0.02, cargoWallMat);
  box(rightLeaf, 0.05, 0.65, 0.08, doorW * 0.32, 0, -0.02, chromeMat);
  bodyGroup.add(doorRightPivot);

  // Hayon élévateur hydraulique articulé à z = cargoZMin - 0.08, y = 0.86
  const tailgatePivot = new T.Group();
  tailgatePivot.position.set(0, 0.86, cargoZMin - 0.08);
  const plateLen = 1.15;
  // Quand pos = 0 -> relevé vertical (+Y), quand pos = 1 -> abaissé horizontal (-Z)
  box(tailgatePivot, TRUCK_WIDTH - 0.24, plateLen, 0.07, 0, plateLen * 0.5, 0, chromeMat);
  box(tailgatePivot, TRUCK_WIDTH - 0.3, 0.12, 0.08, 0, plateLen - 0.08, -0.01, stripeMat);
  bodyGroup.add(tailgatePivot);

  // 4. 6 emplacements de colis visibles en soute (2 colonnes × 3 rangées)
  const crateMatStd = mat(new T.MeshStandardMaterial({ color: 0xa67c52, roughness: 0.78 }));
  const crateMatFrag = mat(new T.MeshStandardMaterial({ color: 0xd9b36c, roughness: 0.72 }));
  const crateMatUrg = mat(new T.MeshStandardMaterial({ color: 0x334155, roughness: 0.68 }));
  const tapeMatStd = mat(new T.MeshStandardMaterial({ color: 0x6b4c2e, roughness: 0.4 }));
  const tapeMatFrag = mat(new T.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, emissive: 0x92400e, emissiveIntensity: 0.4 }));
  const tapeMatUrg = mat(new T.MeshStandardMaterial({ color: 0x22d3ee, roughness: 0.3, emissive: 0x0891b2, emissiveIntensity: 0.55 }));

  const cargoSlotGroups: { group: T.Group; body: T.Mesh; tape: T.Mesh }[] = [];
  for (let i = 0; i < TRUCK_MAX_CARGO_SLOTS; i++) {
    const col = i % 2 === 0 ? -0.58 : 0.58;
    const row = Math.floor(i / 2);
    const slotZ = cargoZMax - 0.85 - row * 1.35;
    const g = new T.Group();
    g.position.set(col, 1.13, slotZ);
    const bMesh = new T.Mesh(geo(new T.BoxGeometry(0.68, 0.46, 0.64)), crateMatStd);
    const tMesh = new T.Mesh(geo(new T.BoxGeometry(0.7, 0.08, 0.16)), tapeMatStd);
    tMesh.position.y = 0.14;
    g.add(bMesh, tMesh);
    g.visible = false;
    bodyGroup.add(g);
    cargoSlotGroups.push({ group: g, body: bMesh, tape: tMesh });
  }

  // 5. Cabine avant détaillée (z = +1.52 .. +3.62)
  const cabZMin = 1.52;
  const cabZMax = hl - 0.06;
  const cabLen = cabZMax - cabZMin;
  const cabMidZ = (cabZMin + cabZMax) * 0.5;
  const cabH = 2.02;

  // Plancher, cloison arrière cabine, toit cabine + déflecteur aérodynamique
  box(bodyGroup, TRUCK_WIDTH - 0.1, 0.1, cabLen, 0, TRUCK_CAB_FLOOR_Y, cabMidZ, darkTrimMat);
  box(bodyGroup, TRUCK_WIDTH - 0.12, cabH, 0.1, 0, TRUCK_CAB_FLOOR_Y + cabH * 0.5, cabZMin + 0.05, cabBodyMat);
  box(bodyGroup, TRUCK_WIDTH - 0.12, 0.1, cabLen, 0, TRUCK_CAB_FLOOR_Y + cabH, cabMidZ, cabBodyMat);
  // Déflecteur toit cabine
  const spoiler = box(bodyGroup, TRUCK_WIDTH - 0.24, 0.36, 1.15, 0, TRUCK_CAB_FLOOR_Y + cabH + 0.16, cabMidZ - 0.2, cabBodyMat);
  spoiler.rotation.x = 0.24;

  // Bas de porte passager (-X) & calandre avant (+Z)
  box(bodyGroup, 0.1, 0.92, cabLen, -hw + 0.06, TRUCK_CAB_FLOOR_Y + 0.46, cabMidZ, cabBodyMat);
  box(bodyGroup, 0.04, 0.92, cabLen * 0.72, -hw + 0.06, TRUCK_CAB_FLOOR_Y + 1.4, cabMidZ + 0.08, glassMat);
  // Face avant sous pare-brise + calandre + pare-brise panoramique
  box(bodyGroup, TRUCK_WIDTH - 0.1, 0.95, 0.12, 0, TRUCK_CAB_FLOOR_Y + 0.48, cabZMax - 0.06, cabBodyMat);
  box(bodyGroup, 1.55, 0.52, 0.06, 0, TRUCK_CAB_FLOOR_Y + 0.42, cabZMax + 0.01, darkTrimMat);
  box(bodyGroup, TRUCK_WIDTH - 0.22, 0.98, 0.05, 0, TRUCK_CAB_FLOOR_Y + 1.46, cabZMax - 0.08, glassMat);
  for (const sx of [-1, 1]) {
    box(bodyGroup, 0.1, 1.05, 0.12, sx * (hw - 0.07), TRUCK_CAB_FLOOR_Y + 1.45, cabZMax - 0.08, darkTrimMat);
  }

  // Porte conducteur articulée côté gauche (+X)
  const cabDoorPivot = new T.Group();
  cabDoorPivot.position.set(hw - 0.06, TRUCK_CAB_FLOOR_Y + 0.95, cabZMax - 0.14);
  box(cabDoorPivot, 0.09, 0.92, 1.25, 0, -0.45, -0.66, cabBodyMat);
  box(cabDoorPivot, 0.04, 0.88, 1.05, 0, 0.46, -0.66, glassMat);
  box(cabDoorPivot, 0.04, 0.1, 1.18, 0.02, -0.08, -0.66, stripeMat);
  bodyGroup.add(cabDoorPivot);

  // Rétroviseurs latéraux externes sur bras
  for (const sx of [-1, 1]) {
    box(bodyGroup, 0.26, 0.04, 0.04, sx * (hw + 0.1), TRUCK_CAB_FLOOR_Y + 1.55, cabZMax - 0.2, steelMatOrChrome(chromeMat));
    box(bodyGroup, 0.07, 0.36, 0.18, sx * (hw + 0.2), TRUCK_CAB_FLOOR_Y + 1.38, cabZMax - 0.2, darkTrimMat);
  }

  // Essuie-glaces
  const wipers: T.Mesh[] = [];
  for (const wx of [-0.46, 0.46]) {
    const wp = box(bodyGroup, 0.04, 0.62, 0.03, wx, TRUCK_CAB_FLOOR_Y + 1.22, cabZMax - 0.02, darkTrimMat);
    wipers.push(wp);
  }

  // Poste de conduite 1P (conducteur à gauche cabX = +0.58)
  const cabX = 0.58;
  const cabSeatZ = cabMidZ - 0.15;
  box(bodyGroup, TRUCK_WIDTH - 0.28, 0.56, 0.48, 0, TRUCK_CAB_FLOOR_Y + 0.38, cabZMax - 0.32, darkTrimMat);
  // Volant rotatif incliné
  const steeringCol = box(bodyGroup, 0.09, 0.48, 0.09, cabX, TRUCK_CAB_FLOOR_Y + 0.58, cabZMax - 0.5, darkTrimMat);
  steeringCol.rotation.x = 0.48;
  const steeringWheel = new T.Group();
  steeringWheel.position.set(cabX, TRUCK_CAB_FLOOR_Y + 0.78, cabZMax - 0.62);
  steeringWheel.rotation.x = 0.96;
  const wheelRim = new T.Mesh(geo(new T.TorusGeometry(0.22, 0.024, 8, 22)), darkTrimMat);
  const wheelHub = new T.Mesh(geo(new T.CylinderGeometry(0.065, 0.065, 0.035, 12)), darkTrimMat);
  wheelHub.rotation.x = Math.PI / 2;
  steeringWheel.add(wheelRim, wheelHub);
  for (const ang of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
    const spoke = new T.Mesh(geo(new T.BoxGeometry(0.03, 0.2, 0.02)), chromeMat);
    spoke.position.set(Math.sin(ang) * 0.1, Math.cos(ang) * 0.1, 0);
    spoke.rotation.z = -ang;
    steeringWheel.add(spoke);
  }
  bodyGroup.add(steeringWheel);

  // Écran GPS / Télémétrie embarquée sur console centrale
  const gpsDashMat = mat(new T.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x0284c7, emissiveIntensity: 0.9 }));
  const dashScreen = box(bodyGroup, 0.28, 0.18, 0.04, cabX - 0.42, TRUCK_CAB_FLOOR_Y + 0.72, cabZMax - 0.54, gpsDashMat);
  dashScreen.rotation.y = 0.32;

  // Siège conducteur & passager
  for (const sx of [cabX, -cabX]) {
    box(bodyGroup, 0.48, 0.12, 0.46, sx, TRUCK_CAB_FLOOR_Y + 0.42, cabSeatZ, darkTrimMat);
    box(bodyGroup, 0.46, 0.68, 0.1, sx, TRUCK_CAB_FLOOR_Y + 0.8, cabSeatZ - 0.22, darkTrimMat);
  }

  // 6. Feux, clignotants, recul & gyrophares toiture
  for (const sx of [-1, 1]) {
    box(bodyGroup, 0.3, 0.18, 0.06, sx * (hw - 0.26), TRUCK_CAB_FLOOR_Y + 0.28, cabZMax + 0.01, headMat);
    box(bodyGroup, 0.28, 0.16, 0.05, sx * (hw - 0.24), 0.72, cargoZMin - 0.02, tailMat);
    box(bodyGroup, 0.14, 0.14, 0.05, sx * (hw - 0.48), 0.72, cargoZMin - 0.02, revMat);
    // Clignotants avant & arrière
    const blMat = sx > 0 ? blinkLMat : blinkRMat;
    box(bodyGroup, 0.14, 0.14, 0.06, sx * (hw - 0.1), TRUCK_CAB_FLOOR_Y + 0.28, cabZMax + 0.01, blMat);
    box(bodyGroup, 0.14, 0.16, 0.05, sx * (hw - 0.1), 0.72, cargoZMin - 0.02, blMat);
    // Gyrophares toiture cabine
    const bc = new T.Mesh(geo(new T.CylinderGeometry(0.11, 0.13, 0.14, 12)), beaconMat);
    bc.position.set(sx * 0.62, TRUCK_CAB_FLOOR_Y + cabH + 0.12, cabMidZ + 0.25);
    bodyGroup.add(bc);
  }

  // 7. Chauffeur PNJ assis articulé en tenue haute visibilité (masqué quand le joueur conduit)
  const driverRig = buildDetailedVehicleDriverMesh({
    role: 'truck',
    seed: opts.code.charCodeAt(0) + opts.code.charCodeAt(opts.code.length - 1),
    scale: 0.96,
    geos,
    mats,
  });
  const npcDriver = driverRig.group;
  npcDriver.position.set(cabX, TRUCK_CAB_FLOOR_Y + 0.5, cabSeatZ);
  bodyGroup.add(npcDriver);

  const cabEyeLocal = { x: cabX, y: TRUCK_CAB_FLOOR_Y + 1.38, z: cabSeatZ + 0.05 };
  const cargoEyeLocal = { x: 0, y: 2.38, z: cargoZMin - 2.3 };

  return {
    root,
    bodyGroup,
    wheels,
    frontWheels,
    steeringWheel,
    cabDoorPivot,
    doorLeftPivot,
    doorRightPivot,
    tailgatePivot,
    cargoSlotGroups,
    npcDriver,
    cabEyeLocal,
    cargoEyeLocal,
    updateVisual(state, timeSec, playerInCab, cargoKinds, bodyHeightY = 0) {
      root.position.set(state.x, bodyHeightY, state.z);
      root.rotation.y = state.yaw;
      bodyGroup.rotation.x = state.pitchRoll.pitch;
      bodyGroup.rotation.z = state.pitchRoll.roll;

      // Roues & volant
      const spin = state.odometer / TRUCK_WHEEL_RADIUS;
      for (const w of wheels) w.rotation.x = spin;
      for (const fw of frontWheels) fw.rotation.y = state.steerAngle;
      steeringWheel.rotation.z = -state.steeringWheelAngle;

      // Porte conducteur & portes battantes arrière & hayon élévateur
      cabDoorPivot.rotation.y = -state.cabDoorPos * 1.05;
      doorLeftPivot.rotation.y = -state.cargoDoorPos * 2.25;
      doorRightPivot.rotation.y = state.cargoDoorPos * 2.25;
      // Le hayon bascule de vertical (0) à abaissé horizontal (PI/2) puis touche légèrement le sol
      tailgatePivot.rotation.x = -state.tailgatePos * (Math.PI * 0.56);
      tailgatePivot.position.y = 0.86 - Math.max(0, state.tailgatePos - 0.55) * 1.45;

      // Essuie-glaces
      const wipeRot = state.wiperPhase > 0.01 ? Math.sin(state.wiperPhase) * 0.68 : 0;
      for (const wp of wipers) wp.rotation.z = wipeRot;

      // Feux, clignotants, recul, gyrophares et éclairage de soute
      const blinkPulse = Math.sin(timeSec * 8.5) > 0 ? 2.4 : 0.06;
      blinkLMat.emissiveIntensity = state.hazards || state.blinker === 'left' ? blinkPulse : 0.05;
      blinkRMat.emissiveIntensity = state.hazards || state.blinker === 'right' ? blinkPulse : 0.05;
      headMat.emissiveIntensity = state.headlights ? 2.4 : 0.45;
      tailMat.emissiveIntensity = state.parkingBrake || state.speed < 0 ? 1.85 : state.headlights ? 1.0 : 0.35;
      revMat.emissiveIntensity = state.gear === 'R' ? 2.2 : 0.05;
      beaconMat.emissiveIntensity = state.hazards ? blinkPulse : state.gpsAssist ? 1.4 : 0.25;
      cargoLampMat.emissiveIntensity = state.cargoDoorPos > 0.08 ? 2.1 : 0.2;

      npcDriver.visible = !playerInCab;
      if (!playerInCab) {
        const steerPush = Math.max(-0.2, Math.min(0.2, state.steeringWheelAngle * 0.14));
        driverRig.leftArmPivot.rotation.x = driverRig.baseLeftArmPitch + steerPush;
        driverRig.rightArmPivot.rotation.x = driverRig.baseRightArmPitch - steerPush;
        driverRig.headGroup.rotation.y = state.steerAngle * 0.2;
      }

      // Synchronisation visuelle des 6 emplacements de colis en soute
      for (let i = 0; i < cargoSlotGroups.length; i++) {
        const slot = cargoSlotGroups[i];
        const kind = cargoKinds[i];
        slot.group.visible = Boolean(kind);
        if (kind) {
          slot.body.material = kind === 'fragile' ? crateMatFrag : kind === 'urgent' ? crateMatUrg : crateMatStd;
          slot.tape.material = kind === 'fragile' ? tapeMatFrag : kind === 'urgent' ? tapeMatUrg : tapeMatStd;
        }
      }
    },
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of texs) t.dispose();
    },
  };
}

function steelMatOrChrome(m: T.Material): T.Material {
  return m;
}
