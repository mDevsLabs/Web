import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { vehicleFootprint, type CarVariant } from './city-layout.ts';
import type { StreetMaterials } from './street-props.ts';
import type { PersonalVehicleModelId } from './vehicle-catalog.ts';
import type { HeadlightSourceSample, VehicleMeshParts } from './vehicle-destructibles.ts';
import { buildDetailedVehicleDriverMesh } from './vehicle-occupant-mesh.ts';
import type { DrivableMesh } from './road-traffic.ts';

export const TRAFFIC_COLORS = [
  0xc93b32, 0x2a5b88, 0xe0e6e8, 0x2b3338, 0x3b7256,
  0xdba63a, 0x748590, 0x8f4630, 0x463d68, 0x347682,
];

/**
 * Fusionne par matériau les sous-parties statiques d'un véhicule du trafic (carrosserie,
 * châssis, chromes, plaques, galerie…) tout en conservant séparés les roues, vitres
 * destructibles, phares/feux de freinage, gyrophare, clignotants et conducteur.
 */
export function mergeStaticVehicleMeshes(
  group: T.Group,
  preserved: Set<T.Object3D>,
  hazardMat: T.Material,
  shadowMat: T.Material,
  ownedGeos: T.BufferGeometry[]
): void {
  const toMerge: T.Mesh[] = [];
  for (let i = 0; i < group.children.length; i++) {
    const child = group.children[i];
    if (!(child instanceof T.Mesh)) continue;
    if (preserved.has(child)) continue;
    if (Array.isArray(child.material) || child.material === hazardMat) continue;
    toMerge.push(child);
  }
  const buckets = new Map<T.Material, { list: T.BufferGeometry[]; shadowCaster: boolean }>();
  const removedGeos = new Set<T.BufferGeometry>();
  for (let i = 0; i < toMerge.length; i++) {
    const m = toMerge[i];
    const mat = m.material as T.Material;
    m.updateMatrix();
    const g = m.geometry.clone().applyMatrix4(m.matrix);
    let bucket = buckets.get(mat);
    if (!bucket) {
      bucket = { list: [], shadowCaster: mat !== shadowMat };
      buckets.set(mat, bucket);
    }
    bucket.list.push(g);
    removedGeos.add(m.geometry);
    m.geometry.dispose();
    group.remove(m);
  }
  if (removedGeos.size > 0) {
    let write = 0;
    for (let i = 0; i < ownedGeos.length; i++) {
      if (!removedGeos.has(ownedGeos[i])) ownedGeos[write++] = ownedGeos[i];
    }
    ownedGeos.length = write;
  }
  for (const [mat, bucket] of buckets) {
    const list = bucket.list;
    const mixed = list.some((g) => g.index) && list.some((g) => !g.index);
    if (mixed) {
      for (let i = 0; i < list.length; i++) {
        if (list[i].index) {
          const orig = list[i];
          list[i] = orig.toNonIndexed();
          orig.dispose();
        }
      }
    }
    const merged = mergeGeometries(list, false);
    for (let i = 0; i < list.length; i++) list[i].dispose();
    if (!merged) continue;
    ownedGeos.push(merged);
    const mesh = new T.Mesh(merged, mat);
    mesh.castShadow = bucket.shadowCaster;
    mesh.receiveShadow = bucket.shadowCaster;
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
}

export function buildTrafficVehicleMesh(
  variant: CarVariant,
  color: number,
  sm: StreetMaterials,
  ownedGeos: T.BufferGeometry[],
  ownedMats: T.Material[],
  personalModelId?: PersonalVehicleModelId,
  driverSeed = Math.abs(color) % 97
): {
  group: T.Group;
  wheels: T.Object3D[];
  frontWheels?: T.Object3D[];
  brakeMesh: T.Mesh;
  brakeMat: T.MeshStandardMaterial;
  blueBeacon?: T.MeshStandardMaterial;
  redBeacon?: T.MeshStandardMaterial;
  amberBeacon?: T.MeshStandardMaterial;
  hazardMat?: T.MeshStandardMaterial;
  riderGroup?: T.Group;
  driverGroup?: T.Group;
  kickstandGroup?: T.Group;
  parts: VehicleMeshParts;
} {
  const group = new T.Group();
  const paint = sm.getCarPaint(color);
  const fp = vehicleFootprint(variant);

  const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: T.Material, rx = 0) => {
    const g = new T.BoxGeometry(w, h, d);
    ownedGeos.push(g);
    const m = new T.Mesh(g, mat);
    m.position.set(x, y, z);
    if (rx) m.rotation.x = rx;
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  const cyl = (r: number, h: number, x: number, y: number, z: number, mat: T.Material, rz = 0, rx = 0, seg = 10) => {
    const g = new T.CylinderGeometry(r, r, h, seg);
    if (rz) g.rotateZ(rz);
    if (rx) g.rotateX(rx);
    ownedGeos.push(g);
    const m = new T.Mesh(g, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  const brakeMat = new T.MeshStandardMaterial({
    color: 0xff4236,
    emissive: 0xe6291c,
    emissiveIntensity: 1.8,
  });
  const hazardMat = new T.MeshStandardMaterial({
    color: 0xffa629,
    emissive: 0xff8c14,
    emissiveIntensity: 0.15,
  });
  ownedMats.push(brakeMat, hazardMat);

  const parts: VehicleMeshParts = {
    windshield: [],
    rearWindow: [],
    sideGlassL: [],
    sideGlassR: [],
    headlightL: [],
    headlightR: [],
    taillightL: [],
    taillightR: [],
    lightbar: [],
    headlightMat: sm.headlight,
    taillightMat: brakeMat,
    deadOpticMat: sm.deadOptic,
  };

  const wheels: T.Object3D[] = [];
  const frontWheels: T.Object3D[] = [];
  const addWheel = (
    wx: number,
    wy: number,
    wz: number,
    steerable: boolean,
    tireGeo: T.BufferGeometry,
    rimGeo: T.BufferGeometry,
    hubGeo?: T.BufferGeometry
  ) => {
    const spin = new T.Group();
    spin.rotation.order = 'YXZ';
    spin.add(new T.Mesh(tireGeo, sm.tire), new T.Mesh(rimGeo, sm.rim));
    if (hubGeo) spin.add(new T.Mesh(hubGeo, sm.chrome));
    if (steerable) {
      // Pivot parent dédié au braquage (Y), séparé du moyeu enfant de roulement (X) pour éviter tout cumul XYZ.
      const steer = new T.Group();
      steer.rotation.order = 'YXZ';
      steer.position.set(wx, wy, wz);
      steer.add(spin);
      group.add(steer);
      frontWheels.push(steer);
    } else {
      spin.position.set(wx, wy, wz);
      group.add(spin);
    }
    wheels.push(spin);
  };
  let blueBeacon: T.MeshStandardMaterial | undefined;
  let redBeacon: T.MeshStandardMaterial | undefined;
  let amberBeacon: T.MeshStandardMaterial | undefined;

  if (variant === 'motorcycle') {
    const wheelR = 0.31;
    const tireGeo = new T.CylinderGeometry(wheelR, wheelR, 0.14, 14);
    tireGeo.rotateZ(Math.PI / 2);
    const rimGeo = new T.CylinderGeometry(wheelR * 0.62, wheelR * 0.62, 0.16, 10);
    rimGeo.rotateZ(Math.PI / 2);
    ownedGeos.push(tireGeo, rimGeo);

    box(0.8, 0.014, 2.2, 0, 0.015, 0, sm.shadow);
    for (const wz of [-0.74, 0.74]) {
      addWheel(0, wheelR, wz, wz > 0, tireGeo, rimGeo);
    }
    // Châssis, bloc moteur chromé, fourche avant, réservoir clearcoat, selle, guidon & pilote
    box(0.26, 0.28, 0.88, 0, 0.44, 0, sm.pole);
    box(0.32, 0.22, 0.44, 0, 0.42, 0.06, sm.chrome);
    box(0.28, 0.22, 0.56, 0, 0.72, 0.22, paint, 0.14);
    box(0.26, 0.12, 0.68, 0, 0.66, -0.34, sm.tire, -0.06);
    cyl(0.032, 0.68, 0, 0.62, 0.58, sm.chrome, 0, -0.36, 8);
    box(0.68, 0.045, 0.06, 0, 0.92, 0.48, sm.pole);
    parts.headlightL.push(box(0.16, 0.12, 0.08, 0, 0.82, 0.68, sm.headlight));
    parts.windshield.push(box(0.18, 0.14, 0.08, 0, 0.95, 0.56, sm.carGlass, -0.5));
    cyl(0.04, 0.76, 0.17, 0.36, -0.42, sm.chrome, 0, Math.PI / 2, 8);
    const brakeMesh = box(0.16, 0.08, 0.06, 0, 0.68, -0.82, brakeMat);
    parts.taillightL.push(brakeMesh);
    // Garde-boue peints, second silencieux, rétroviseurs et pare-carter
    box(0.18, 0.04, 0.42, 0, 0.66, 0.74, paint, -0.12);
    box(0.2, 0.04, 0.46, 0, 0.7, -0.76, paint, 0.2);
    cyl(0.04, 0.76, -0.17, 0.36, -0.42, sm.chrome, 0, Math.PI / 2, 8);
    for (const side of [-1, 1]) {
      box(0.08, 0.06, 0.02, side * 0.3, 1.02, 0.5, sm.chrome);
      box(0.05, 0.16, 0.36, side * 0.2, 0.36, 0.12, sm.pole);
    }
    // Béquille latérale rabattable (visible à l'arrêt/garée, repliée quand pilotée)
    const kickstandGroup = new T.Group();
    kickstandGroup.name = 'moto-kickstand';
    const ksGeo = new T.BoxGeometry(0.035, 0.38, 0.035);
    ownedGeos.push(ksGeo);
    const ksMesh = new T.Mesh(ksGeo, sm.pole);
    ksMesh.position.set(0.22, 0.17, -0.06);
    ksMesh.rotation.z = -0.35;
    kickstandGroup.add(ksMesh);
    kickstandGroup.visible = false;
    group.add(kickstandGroup);

    // Pilote casqué isolé dans son propre sous-groupe (masqué immédiatement quand le joueur descend)
    const riderGroup = new T.Group();
    riderGroup.name = 'moto-rider';
    const riderBox = (w: number, h: number, d: number, x: number, y: number, z: number, mat: T.Material, rx = 0) => {
      const g = new T.BoxGeometry(w, h, d);
      ownedGeos.push(g);
      const m = new T.Mesh(g, mat);
      m.position.set(x, y, z);
      if (rx) m.rotation.x = rx;
      m.castShadow = true;
      m.receiveShadow = true;
      riderGroup.add(m);
      return m;
    };
    for (const side of [-1, 1]) {
      // Pilote : cuisses, tibias sur les repose-pieds, bras tendus vers le guidon
      riderBox(0.13, 0.13, 0.44, side * 0.17, 0.8, -0.04, sm.pole, 0.08);
      riderBox(0.12, 0.4, 0.12, side * 0.2, 0.52, 0.16, sm.pole, -0.35);
      riderBox(0.09, 0.09, 0.46, side * 0.22, 1.12, 0.22, sm.pole, 0.5);
    }
    riderBox(0.38, 0.52, 0.24, 0, 1.05, -0.18, sm.pole, 0.34);
    const helmetGeo = new T.SphereGeometry(0.14, 10, 8);
    ownedGeos.push(helmetGeo);
    const helmet = new T.Mesh(helmetGeo, paint);
    helmet.position.set(0, 1.38, -0.04);
    helmet.castShadow = true;
    riderGroup.add(helmet);
    riderBox(0.22, 0.09, 0.1, 0, 1.37, 0.08, sm.carGlass);
    group.add(riderGroup);
    if (personalModelId === 'moto_viper') {
      // Carénage sportif profilé + bulle racing teintée + sabot bas
      box(0.42, 0.34, 0.62, 0, 0.72, 0.34, paint, -0.22);
      box(0.32, 0.24, 0.14, 0, 0.98, 0.56, sm.carGlass, -0.68);
      box(0.36, 0.16, 0.64, 0, 0.28, 0.04, sm.pole);
    } else if (personalModelId === 'moto_lynx') {
      // Sabot protection aluminium + garde-boue haut + top-case arrière scrambler
      box(0.34, 0.12, 0.55, 0, 0.26, 0.08, sm.chrome);
      box(0.22, 0.05, 0.48, 0, 0.74, 0.78, paint, -0.2);
      box(0.32, 0.2, 0.36, 0, 0.78, -0.66, sm.pole);
    } else if (personalModelId === 'scooter_300') {
      // Tablier avant caréné, plancher plat et top-case urbain
      box(0.46, 0.54, 0.22, 0, 0.62, 0.46, paint, -0.18);
      box(0.42, 0.06, 0.64, 0, 0.32, 0.05, sm.pole);
      box(0.36, 0.24, 0.36, 0, 0.84, -0.68, sm.pole);
      box(0.38, 0.26, 0.08, 0, 1.02, 0.54, sm.carGlass, -0.45);
    } else if (personalModelId === 'moto_caferacer') {
      // Phare rond vintage chromé, réservoir sculpté allongé & dosseret de selle
      cyl(0.11, 0.12, 0, 0.84, 0.68, sm.chrome, 0, Math.PI / 2, 12);
      box(0.32, 0.24, 0.66, 0, 0.75, 0.2, paint, 0.05);
      box(0.26, 0.16, 0.28, 0, 0.74, -0.62, paint, -0.16);
    }
    const preserved = new Set<T.Object3D>([
      brakeMesh,
      ...parts.windshield,
      ...parts.rearWindow,
      ...parts.sideGlassL,
      ...parts.sideGlassR,
      ...parts.headlightL,
      ...parts.headlightR,
      ...parts.taillightL,
      ...parts.taillightR,
      ...parts.lightbar,
    ]);
    mergeStaticVehicleMeshes(group, preserved, hazardMat, sm.shadow, ownedGeos);
    return { group, wheels, frontWheels, brakeMesh, brakeMat, riderGroup, kickstandGroup, parts };
  }

  if (variant === 'bus') {
    const w = fp.width - 0.06;
    const len = fp.length - 0.12;
    const h = 2.42;
    box(w + 0.32, 0.015, len + 0.3, 0, 0.02, 0, sm.shadow);
    box(w - 0.08, 0.22, len - 0.3, 0, 0.38, 0, sm.pole);
    // Bas de caisse, toit, volume arrière passagers & poste de conduite ouvert derrière pare-brise
    box(w, 0.96, len, 0, 0.93, 0, paint);
    box(w, 0.48, len, 0, 2.63, 0, paint);
    box(w, h, len - 1.5, 0, 0.45 + h / 2, -0.75, paint);
    for (const side of [-1, 1]) {
      box(0.16, 1.02, 0.16, side * (w / 2 - 0.08), 1.9, len / 2 - 0.08, sm.pole);
    }
    box(0.84, 0.32, 0.38, 0.48, 1.24, len / 2 - 0.24, sm.pole);
    box(0.28, 0.28, 0.05, 0.52, 1.56, len / 2 - 0.38, sm.pole, 0.65);
    const busDriverRig = buildDetailedVehicleDriverMesh({
      role: 'bus',
      seed: driverSeed,
      scale: 0.94,
      geos: ownedGeos,
      mats: ownedMats,
    });
    const driverGroup = busDriverRig.group;
    driverGroup.position.set(0.52, 1.18, len / 2 - 0.64);
    group.add(driverGroup);
    // Baies panoramiques gauche/droite + pare-brise + girouette lumineuse avant
    parts.sideGlassL.push(box(0.06, 0.96, len - 0.65, -w / 2 + 0.01, 1.88, -0.1, sm.carGlass));
    parts.sideGlassR.push(box(0.06, 0.96, len - 0.65, w / 2 - 0.01, 1.88, -0.1, sm.carGlass));
    parts.windshield.push(box(w - 0.18, 1.25, 0.09, 0, 1.72, len / 2 + 0.01, sm.carGlass, -0.05));
    box(1.42, 0.22, 0.08, 0, 2.58, len / 2 + 0.03, sm.trafficAmber);
    // Climatisation toit, rétroviseurs latéraux sur bras, portes vitrées, feux & clignotants
    box(w * 0.55, 0.2, 1.8, 0, 2.97, -0.9, sm.stone);
    box(w * 0.55, 0.2, 1.8, 0, 2.97, 1.6, sm.stone);
    for (const side of [-1, 1]) {
      box(0.05, 0.36, 0.14, side * (w / 2 + 0.14), 2.05, len / 2 - 0.18, sm.pole);
      box(0.16, 0.04, 0.04, side * (w / 2 + 0.08), 2.18, len / 2 - 0.18, sm.pole);
      box(0.2, 0.1, 0.08, side * w * 0.43, 0.78, len / 2 + 0.04, hazardMat);
      box(0.2, 0.12, 0.08, side * w * 0.43, 0.88, -len / 2 - 0.04, hazardMat);
    }
    // Portes d'embarquement vitrées côté trottoir
    parts.sideGlassR.push(
      box(0.06, 2.05, 1.15, w / 2 + 0.02, 1.52, len * 0.32, sm.carGlass),
      box(0.06, 2.05, 1.15, w / 2 + 0.02, 1.52, -len * 0.05, sm.carGlass)
    );
    box(0.56, 0.12, 0.04, 0, 0.52, len / 2 + 0.03, sm.plate);
    box(0.56, 0.12, 0.04, 0, 0.52, -len / 2 - 0.03, sm.plate);
    parts.headlightL.push(box(0.36, 0.16, 0.08, -w * 0.34, 0.78, len / 2 + 0.04, sm.headlight));
    parts.headlightR.push(box(0.36, 0.16, 0.08, w * 0.34, 0.78, len / 2 + 0.04, sm.headlight));
    const brakeMesh = box(0.42, 0.18, 0.08, -w * 0.34, 0.88, -len / 2 - 0.04, brakeMat);
    parts.taillightL.push(brakeMesh);
    parts.taillightR.push(box(0.42, 0.18, 0.08, w * 0.34, 0.88, -len / 2 - 0.04, brakeMat));
    const wheelR = 0.44;
    const tireGeo = new T.CylinderGeometry(wheelR, wheelR, 0.28, 14);
    tireGeo.rotateZ(Math.PI / 2);
    const rimGeo = new T.CylinderGeometry(wheelR * 0.56, wheelR * 0.56, 0.3, 10);
    rimGeo.rotateZ(Math.PI / 2);
    ownedGeos.push(tireGeo, rimGeo);
    for (const wx of [-w / 2 + 0.02, w / 2 - 0.02]) {
      for (const wz of [-len * 0.34, len * 0.34]) {
        addWheel(wx, wheelR, wz, wz > 0, tireGeo, rimGeo);
      }
    }
    const preserved = new Set<T.Object3D>([
      brakeMesh,
      ...parts.windshield,
      ...parts.rearWindow,
      ...parts.sideGlassL,
      ...parts.sideGlassR,
      ...parts.headlightL,
      ...parts.headlightR,
      ...parts.taillightL,
      ...parts.taillightR,
      ...parts.lightbar,
    ]);
    mergeStaticVehicleMeshes(group, preserved, hazardMat, sm.shadow, ownedGeos);
    return { group, wheels, frontWheels, brakeMesh, brakeMat, hazardMat, driverGroup, parts };
  }

  if (variant === 'truck') {
    const w = fp.width - 0.06;
    const len = fp.length - 0.15;
    box(w + 0.34, 0.015, len + 0.3, 0, 0.02, 0, sm.shadow);
    box(w - 0.14, 0.24, len - 0.3, 0, 0.48, 0, sm.pole);
    // Caisse fret arrière haute + nervures + feux de gabarit + barre anti-encastrement + crémones
    const boxL = len * 0.66;
    const boxZ = -len * 0.16;
    box(w, 2.28, boxL, 0, 1.88, boxZ, paint);
    box(w + 0.04, 0.1, boxL + 0.04, 0, 3.04, boxZ, sm.chrome);
    for (let r = -2; r <= 2; r++) {
      box(w + 0.06, 2.16, 0.1, 0, 1.88, boxZ + r * (boxL * 0.22), sm.pole);
    }
    // Portes arrière avec barres de fermeture chromées + barre anti-encastrement
    for (const sx of [-0.36, 0.36]) {
      cyl(0.022, 2.05, sx, 1.88, boxZ - boxL / 2 - 0.04, sm.chrome, 0, 0, 6);
    }
    box(w * 0.86, 0.12, 0.1, 0, 0.44, -len / 2 - 0.04, sm.chrome);
    box(0.52, 0.12, 0.04, 0, 0.62, -len / 2 - 0.04, sm.plate);
    // Réservoirs carburant cylindriques chromés latéraux + garde-boue
    for (const side of [-1, 1]) {
      cyl(0.24, 1.15, side * (w * 0.44), 0.62, len * 0.06, sm.chrome, 0, Math.PI / 2, 10);
      box(0.08, 0.08, 0.08, side * (w * 0.46), 2.98, boxZ + boxL / 2 - 0.1, sm.trafficAmber);
      box(0.08, 0.08, 0.08, side * (w * 0.46), 2.98, boxZ - boxL / 2 + 0.1, sm.taillight);
    }
    // Cabine haute avant ouverte au niveau du pare-brise avec chauffeur fret + volant
    const cabZ = len * 0.34;
    const cabPaint = sm.getCarPaint(0xdce2e5);
    box(w * 0.94, 0.98, 2.02, 0, 1.12, cabZ, cabPaint);
    box(w * 0.94, 0.24, 2.02, 0, 2.49, cabZ, cabPaint);
    box(w * 0.94, 1.16, 0.78, 0, 1.98, cabZ - 0.62, cabPaint);
    for (const side of [-1, 1]) {
      box(0.14, 0.92, 0.14, side * (w * 0.42), 2.02, cabZ + 0.94, cabPaint);
    }
    box(0.68, 0.24, 0.32, 0.48, 1.62, cabZ + 0.72, sm.pole);
    box(0.26, 0.26, 0.05, 0.48, 1.84, cabZ + 0.56, sm.pole, 0.6);
    const truckDriverRig = buildDetailedVehicleDriverMesh({
      role: 'truck',
      seed: driverSeed,
      scale: 0.92,
      geos: ownedGeos,
      mats: ownedMats,
    });
    const driverGroup = truckDriverRig.group;
    driverGroup.position.set(0.48, 1.46, cabZ + 0.26);
    group.add(driverGroup);
    // Déflecteur aérodynamique profilé sur le toit de la cabine
    box(w * 0.86, 0.44, 1.45, 0, 2.8, cabZ - 0.18, cabPaint, 0.24);
    parts.windshield.push(box(w * 0.86, 0.84, 0.1, 0, 2.02, cabZ + 1.0, sm.carGlass, -0.08));
    // Pare-soleil de cabine + calandre lamellée chromée + pare-chocs + plaque avant
    box(w * 0.88, 0.14, 0.24, 0, 2.46, cabZ + 1.06, sm.pole, 0.22);
    box(w * 0.68, 0.52, 0.1, 0, 1.12, cabZ + 1.01, sm.pole);
    for (let g = 0; g < 3; g++) {
      box(w * 0.62, 0.035, 0.12, 0, 0.96 + g * 0.15, cabZ + 1.02, sm.chrome);
    }
    box(w * 0.98, 0.26, 0.2, 0, 0.62, cabZ + 1.04, sm.pole);
    box(0.52, 0.12, 0.04, 0, 0.62, cabZ + 1.15, sm.plate);
    // Vitres latérales cabine G/D + rétroviseurs verticaux + cheminées d'échappement arrière cabine
    parts.sideGlassL.push(box(0.06, 0.72, 1.1, -(w * 0.47), 2.0, cabZ + 0.18, sm.carGlass));
    parts.sideGlassR.push(box(0.06, 0.72, 1.1, w * 0.47, 2.0, cabZ + 0.18, sm.carGlass));
    for (const side of [-1, 1]) {
      box(0.06, 0.42, 0.14, side * (w * 0.56), 1.98, cabZ + 0.84, sm.pole);
      box(0.18, 0.04, 0.04, side * (w * 0.5), 2.16, cabZ + 0.84, sm.pole);
      cyl(0.055, 2.25, side * (w * 0.46), 1.95, cabZ - 0.98, sm.chrome, 0, 0, 8);
      box(0.22, 0.14, 0.08, side * w * 0.42, 0.86, cabZ + 1.02, hazardMat);
      box(0.22, 0.14, 0.08, side * w * 0.42, 0.8, -len / 2 - 0.04, hazardMat);
    }
    parts.headlightL.push(box(0.32, 0.16, 0.08, -w * 0.3, 0.86, cabZ + 1.02, sm.headlight));
    parts.headlightR.push(box(0.32, 0.16, 0.08, w * 0.3, 0.86, cabZ + 1.02, sm.headlight));
    const brakeMesh = box(0.4, 0.18, 0.08, -w * 0.32, 0.8, -len / 2 - 0.03, brakeMat);
    parts.taillightL.push(brakeMesh);
    parts.taillightR.push(box(0.4, 0.18, 0.08, w * 0.32, 0.8, -len / 2 - 0.03, brakeMat));
    const wheelR = 0.46;
    const tireGeo = new T.CylinderGeometry(wheelR, wheelR, 0.3, 14);
    tireGeo.rotateZ(Math.PI / 2);
    const rimGeo = new T.CylinderGeometry(wheelR * 0.54, wheelR * 0.54, 0.32, 10);
    rimGeo.rotateZ(Math.PI / 2);
    ownedGeos.push(tireGeo, rimGeo);
    for (const wx of [-w / 2 + 0.02, w / 2 - 0.02]) {
      for (const wz of [-len * 0.38, -len * 0.14, cabZ + 0.15]) {
        addWheel(wx, wheelR, wz, wz > 0, tireGeo, rimGeo);
      }
    }
    const preserved = new Set<T.Object3D>([
      brakeMesh,
      ...parts.windshield,
      ...parts.rearWindow,
      ...parts.sideGlassL,
      ...parts.sideGlassR,
      ...parts.headlightL,
      ...parts.headlightR,
      ...parts.taillightL,
      ...parts.taillightR,
      ...parts.lightbar,
    ]);
    mergeStaticVehicleMeshes(group, preserved, hazardMat, sm.shadow, ownedGeos);
    return { group, wheels, frontWheels, brakeMesh, brakeMat, hazardMat, driverGroup, parts };
  }

  // Berlines, SUV, Patrouilles, Fourgons, Utilitaires & Ambulances haute fidélité
  const isSuv = variant === 'suv';
  const isPatrol = variant === 'patrol';
  const isVan = variant === 'van';
  const isUtility = variant === 'utility';
  const isAmbulance = variant === 'ambulance';
  const isHighRoof = isVan || isUtility || isAmbulance;
  const isTaxi = variant === 'sedan' && color === 0xdba63a;
  const bodyW = fp.width - 0.06;
  const bodyL = fp.length - 0.1;
  const bodyH = isAmbulance ? 1.55 : isUtility ? 1.38 : isVan ? 1.32 : isSuv ? 0.68 : 0.56;
  const cabinL = isHighRoof ? bodyL * 0.68 : isSuv ? 2.28 : 1.78;
  const cabinH = isHighRoof ? 0.44 : isSuv ? 0.62 : 0.52;
  const deckY = 0.34 + bodyH;
  let carDriverGroup: T.Group | undefined;

  box(bodyW + 0.3, 0.015, bodyL + 0.3, 0, 0.02, 0, sm.shadow);
  box(bodyW - 0.06, 0.16, bodyL - 0.28, 0, 0.28, 0, sm.pole);

  if (!isHighRoof) {
    // Berlines, SUV, Break, Pick-up, Coupés & Patrouilles : carrosserie sculptée multi-niveaux
    box(bodyW, bodyH * 0.72, bodyL - 0.18, 0, 0.34 + bodyH * 0.36, 0, paint);
    // Haut d'aile légèrement rentrant (galbe latéral réaliste, fini le pavé droit)
    box(bodyW - 0.08, bodyH * 0.36, bodyL - 0.28, 0, 0.34 + bodyH * 0.82, -0.02, paint);
    // Jupes latérales bas de caisse + nervure de flanc
    for (const side of [-1, 1]) {
      box(0.05, 0.12, bodyL * 0.48, side * (bodyW / 2 + 0.01), 0.31, 0, sm.pole);
      box(0.03, 0.03, bodyL * 0.68, side * (bodyW / 2 + 0.012), 0.34 + bodyH * 0.58, -0.02, sm.chrome);
      // Passages de roues / arches moulées autour des 4 roues
      for (const wz of [-bodyL * 0.31, bodyL * 0.31]) {
        box(0.07, 0.08, 0.74, side * (bodyW / 2 + 0.01), 0.68, wz, sm.pole);
        box(0.07, 0.22, 0.1, side * (bodyW / 2 + 0.01), 0.54, wz - 0.34, sm.pole, 0.36);
        box(0.07, 0.22, 0.1, side * (bodyW / 2 + 0.01), 0.54, wz + 0.34, sm.pole, -0.36);
      }
    }
    // Capot avant profilé 2 plans + coffre arrière affiné + appuie-têtes habitacle + vitres latérales séparées
    box(bodyW - 0.14, 0.12, bodyL * 0.34, 0, deckY + 0.01, bodyL * 0.27, paint, 0.09);
    box(bodyW - 0.24, cabinH * 0.2, cabinL * 0.88, 0, deckY + cabinH - 0.05, -0.18, paint);
    for (const sx of [-0.32, 0.32]) {
      box(0.26, cabinH * 0.52, 0.18, sx, deckY + cabinH * 0.26, -0.12, sm.pole);
    }
    parts.sideGlassL.push(box(0.06, cabinH - 0.14, cabinL - 0.18, -(bodyW / 2 - 0.15), deckY + cabinH / 2 - 0.03, -0.18, sm.carGlass));
    parts.sideGlassR.push(box(0.06, cabinH - 0.14, cabinL - 0.18, bodyW / 2 - 0.15, deckY + cabinH / 2 - 0.03, -0.18, sm.carGlass));
    // Montants A/B/C + poignées affleurantes + antenne requin
    for (const side of [-1, 1]) {
      for (const pz of [-0.18 - cabinL * 0.42, -0.18, -0.18 + cabinL * 0.42]) {
        box(0.055, cabinH - 0.04, 0.09, side * (bodyW / 2 - 0.13), deckY + cabinH / 2 - 0.02, pz, sm.pole);
      }
      box(0.035, 0.038, 0.18, side * (bodyW / 2 + 0.012), deckY - 0.14, 0.28, sm.chrome);
      box(0.035, 0.038, 0.18, side * (bodyW / 2 + 0.012), deckY - 0.14, -0.62, sm.chrome);
    }
    box(0.045, 0.11, 0.2, 0, deckY + cabinH + 0.04, -0.18 - cabinL * 0.36, sm.pole);
    // Pare-brise incliné + double essuie-glaces + lunette arrière
    parts.windshield.push(box(bodyW - 0.28, cabinH + 0.05, 0.07, 0, deckY + cabinH * 0.46, -0.18 + cabinL / 2 + 0.21, sm.carGlass, -0.6));
    box(bodyW * 0.52, 0.024, 0.04, 0, deckY + 0.07, -0.18 + cabinL / 2 + 0.36, sm.pole);
    parts.rearWindow.push(box(bodyW - 0.28, cabinH + 0.02, 0.07, 0, deckY + cabinH * 0.46, -0.18 - cabinL / 2 - 0.17, sm.carGlass, 0.5));
    if (isSuv) {
      // Barres de toit longitudinales + 2 traverses + marchepieds latéraux tubulaires + sabots alu avant/arrière
      for (const side of [-1, 1]) {
        box(0.055, 0.065, cabinL * 0.84, side * (bodyW * 0.36), deckY + cabinH + 0.045, -0.18, sm.chrome);
        // Marchepied latéral aluminium antidérapant sous les portières
        box(0.14, 0.045, bodyL * 0.44, side * (bodyW / 2 + 0.07), 0.28, -0.02, sm.chrome);
      }
      for (const tz of [-0.68, 0.32]) {
        box(bodyW * 0.74, 0.04, 0.07, 0, deckY + cabinH + 0.075, tz, sm.pole);
      }
      // Sabots de protection tout-terrain avant & arrière + pare-buffle discret
      box(bodyW * 0.64, 0.14, 0.16, 0, 0.31, bodyL / 2 + 0.06, sm.chrome, 0.25);
      box(bodyW * 0.64, 0.14, 0.16, 0, 0.31, -bodyL / 2 - 0.06, sm.chrome, -0.25);
      box(bodyW * 0.52, 0.045, 0.05, 0, 0.78, bodyL / 2 + 0.11, sm.chrome);
      for (const sx of [-bodyW * 0.24, bodyW * 0.24]) {
        box(0.045, 0.32, 0.05, sx, 0.62, bodyL / 2 + 0.11, sm.chrome);
      }
      // Roue de secours carénée sur le hayon arrière (sauf pick-up à benne)
      if (personalModelId !== 'titan_pickup') {
        cyl(0.32, 0.2, 0, 0.84, -bodyL / 2 - 0.11, sm.pole, 0, Math.PI / 2, 12);
        cyl(0.24, 0.22, 0, 0.84, -bodyL / 2 - 0.12, paint, 0, Math.PI / 2, 10);
      }
      // Bandeau LED arrière reliant les feux
      box(bodyW * 0.66, 0.045, 0.04, 0, 0.72, -bodyL / 2 - 0.035, brakeMat);
    }
    if (isTaxi) {
      box(0.42, 0.14, 0.16, 0, deckY + cabinH + 0.06, -0.02, sm.trafficAmber);
    }
    // Volant & conducteur PNJ assis derrière le pare-brise (visible de l'extérieur)
    box(0.24, 0.24, 0.05, 0.32, deckY + 0.02, 0.28, sm.pole, 0.52);
    const carDriverRig = buildDetailedVehicleDriverMesh({
      role: isPatrol ? 'patrol' : isTaxi ? 'taxi' : 'car',
      seed: driverSeed,
      scale: isSuv ? 0.78 : 0.72,
      geos: ownedGeos,
      mats: ownedMats,
    });
    carDriverGroup = carDriverRig.group;
    carDriverGroup.position.set(0.32, deckY - 0.14, 0.01);
    group.add(carDriverGroup);
  } else {
    // Fourgons, Utilitaires & Ambulances : vrai profil réaliste avec cabine vitrée ouverte sur conducteur
    const rearL = bodyL * 0.72;
    const rearZ = -bodyL * 0.13;
    const hoodL = bodyL * 0.26;
    const hoodZ = bodyL * 0.36;
    // Partie basse + volume cargo supérieur reculé pour dégager la cabine avant
    box(bodyW, bodyH * 0.56, rearL, 0, 0.34 + bodyH * 0.28, rearZ, paint);
    box(bodyW - 0.1, bodyH * 0.42, rearL - 0.68, 0, 0.34 + bodyH * 0.76, rearZ - 0.28, paint);
    box(bodyW - 0.16, 0.14, 0.68, 0, deckY - 0.06, bodyL * 0.06, paint);
    // Volant & conducteur PNJ en cabine utilitaire / ambulance
    box(0.25, 0.25, 0.05, 0.36, 1.18, bodyL * 0.17, sm.pole, 0.5);
    const vanDriverRig = buildDetailedVehicleDriverMesh({
      role: isAmbulance ? 'ambulance' : isUtility ? 'utility' : 'car',
      seed: driverSeed,
      scale: 0.78,
      geos: ownedGeos,
      mats: ownedMats,
    });
    carDriverGroup = vanDriverRig.group;
    carDriverGroup.position.set(0.36, 0.90, bodyL * 0.02);
    group.add(carDriverGroup);
    // Pavillon biseauté sur le toit
    box(bodyW - 0.22, 0.1, rearL - 0.26, 0, deckY + 0.03, rearZ, paint);
    // Capot avant galbé 2 pans
    box(bodyW - 0.06, 0.62, hoodL, 0, 0.66, hoodZ, paint, 0.14);
    box(bodyW - 0.16, 0.12, hoodL * 0.86, 0, 0.99, hoodZ - 0.04, paint, 0.18);
    // Pare-brise profilé + montants A + vitres latérales cabine G/D
    parts.windshield.push(box(bodyW - 0.16, 0.7, 0.08, 0, 1.38, bodyL * 0.23, sm.carGlass, -0.38));
    parts.sideGlassL.push(box(0.06, 0.54, 1.06, -(bodyW / 2 - 0.02), 1.36, bodyL * 0.08, sm.carGlass));
    parts.sideGlassR.push(box(0.06, 0.54, 1.06, bodyW / 2 - 0.02, 1.36, bodyL * 0.08, sm.carGlass));
    // Passages de roues, bas de caisse noir mat, baguettes latérales & poignées
    for (const side of [-1, 1]) {
      box(0.06, 0.14, bodyL * 0.44, side * (bodyW / 2 + 0.01), 0.35, -0.02, sm.pole);
      box(0.04, 0.06, rearL * 0.86, side * (bodyW / 2 + 0.012), 0.68, rearZ, sm.pole);
      box(0.035, 0.04, rearL * 0.56, side * (bodyW / 2 + 0.015), 1.12, rearZ - 0.14, sm.pole);
      box(0.035, 0.04, 0.18, side * (bodyW / 2 + 0.016), 1.02, bodyL * 0.06, sm.chrome);
      // Montants de pare-brise
      box(0.06, 0.7, 0.09, side * (bodyW / 2 - 0.08), 1.38, bodyL * 0.23, sm.pole, -0.38);
      // Arches de roues avant/arrière moulées
      for (const wz of [-bodyL * 0.31, bodyL * 0.31]) {
        box(0.08, 0.08, 0.82, side * (bodyW / 2 + 0.015), 0.76, wz, sm.pole);
        box(0.08, 0.26, 0.1, side * (bodyW / 2 + 0.015), 0.58, wz - 0.38, sm.pole, 0.34);
        box(0.08, 0.26, 0.1, side * (bodyW / 2 + 0.015), 0.58, wz + 0.38, sm.pole, -0.34);
      }
    }
    // Rail de porte coulissante latérale (côté droit) + poignée + charnières arrière + feux de gabarit hauts
    box(0.045, 0.055, rearL * 0.52, bodyW / 2 + 0.025, 0.96, rearZ + 0.12, sm.chrome);
    box(0.045, 0.16, 0.05, bodyW / 2 + 0.028, 1.02, rearZ + rearL * 0.18, sm.pole);
    for (const side of [-1, 1]) {
      // Feux de gabarit de toit (ambre avant, rouge arrière)
      box(0.11, 0.065, 0.08, side * (bodyW * 0.42), deckY + 0.04, bodyL * 0.16, sm.trafficAmber);
      box(0.11, 0.065, 0.08, side * (bodyW * 0.42), deckY + 0.04, -bodyL / 2 + 0.06, brakeMat);
      // Charnières de doubles portes arrière
      for (const hy of [0.76, 1.42]) {
        box(0.06, 0.12, 0.06, side * (bodyW * 0.48), hy, -bodyL / 2 - 0.02, sm.pole);
      }
      // Vitres rectangulaires hautes sur les portes arrière (fourgons & ambulances)
      if (!isUtility) {
        box(bodyW * 0.36, 0.42, 0.05, side * (bodyW * 0.24), deckY - 0.34, -bodyL / 2 - 0.015, sm.carGlass);
      }
    }
    // Joint vertical de double porte arrière + 3e feu stop haut + marchepied arrière + grille capot
    box(bodyW * 0.56, 0.03, 0.16, 0, 1.05, hoodZ - 0.08, sm.pole, 0.18);
    box(0.03, bodyH * 0.86, 0.04, 0, 0.34 + bodyH * 0.48, -bodyL / 2 - 0.01, sm.pole);
    box(0.32, 0.06, 0.05, 0, deckY - 0.06, -bodyL / 2 - 0.02, brakeMat);
    box(bodyW * 0.78, 0.08, 0.18, 0, 0.32, -bodyL / 2 - 0.1, sm.chrome);
    if (isAmbulance) {
      const stripeMat = new T.MeshStandardMaterial({ color: 0xd9382e, emissive: 0x701610, emissiveIntensity: 0.45 });
      ownedMats.push(stripeMat);
      box(bodyW + 0.03, 0.18, rearL * 0.94, 0, 1.05, rearZ, stripeMat);
      for (const side of [-1, 1]) {
        box(0.04, 0.48, 0.14, side * (bodyW / 2 + 0.02), 1.48, rearZ - 0.2, stripeMat);
        box(0.04, 0.14, 0.48, side * (bodyW / 2 + 0.02), 1.48, rearZ - 0.2, stripeMat);
      }
    } else if (isUtility) {
      // Galerie de toit complète avec traverses, rouleau arrière, échelle & tube de chantier
      for (const side of [-1, 1]) {
        box(0.06, 0.08, rearL * 0.84, side * (bodyW * 0.38), deckY + 0.08, rearZ, sm.chrome);
      }
      for (const tz of [-rearL * 0.36, -rearL * 0.1, rearL * 0.16, rearL * 0.38]) {
        box(bodyW * 0.78, 0.05, 0.06, 0, deckY + 0.11, rearZ + tz, sm.chrome);
      }
      box(0.55, 0.06, rearL * 0.78, -0.18, deckY + 0.15, rearZ, sm.chrome);
      cyl(0.09, rearL * 0.82, 0.38, deckY + 0.18, rearZ, sm.pole, 0, Math.PI / 2, 8);
    }
  }

  for (const side of [-1, 1]) {
    // Rétroviseurs sur bras articulé (double bras sur fourgons)
    const mirrorY = isHighRoof ? 1.32 : deckY + 0.12;
    box(0.18, isHighRoof ? 0.16 : 0.1, 0.13, side * (bodyW / 2 + 0.12), mirrorY, bodyL * 0.18, paint);
    box(0.12, 0.035, 0.04, side * (bodyW / 2 + 0.04), mirrorY - 0.02, bodyL * 0.18, sm.pole);
    if (isHighRoof) {
      box(0.12, 0.035, 0.04, side * (bodyW / 2 + 0.04), mirrorY + 0.06, bodyL * 0.18, sm.pole);
    }
    // Clignotants / feux de détresse ambre avant & arrière
    box(0.14, 0.1, 0.06, side * (bodyW * 0.44), 0.68, bodyL / 2 + 0.04, hazardMat);
    box(0.14, 0.11, 0.06, side * (bodyW * 0.44), 0.7, -bodyL / 2 - 0.04, hazardMat);
  }

  // Pare-chocs, calandre détaillée à lamelles, feux de jour LED, plaques avant/arrière & double échappement
  box(bodyW - 0.04, 0.24, 0.16, 0, 0.42, bodyL / 2 + 0.02, sm.pole);
  box(bodyW - 0.04, 0.24, 0.16, 0, 0.42, -bodyL / 2 - 0.02, sm.pole);
  box(bodyW * 0.48, 0.22, 0.06, 0, 0.64, bodyL / 2 + 0.04, sm.pole);
  for (const gy of [0.56, 0.64, 0.72]) {
    box(bodyW * 0.46, 0.025, 0.07, 0, gy, bodyL / 2 + 0.05, sm.chrome);
  }
  box(0.46, 0.11, 0.04, 0, 0.42, bodyL / 2 + 0.1, sm.plate);
  box(0.46, 0.11, 0.04, 0, 0.52, -bodyL / 2 - 0.1, sm.plate);
  for (const ex of [-bodyW * 0.28, bodyW * 0.28]) {
    cyl(0.042, 0.16, ex, 0.3, -bodyL / 2 - 0.07, sm.chrome, 0, Math.PI / 2, 8);
  }
  parts.headlightL.push(
    box(0.32, 0.14, 0.06, -bodyW * 0.32, 0.68, bodyL / 2 + 0.04, sm.headlight),
    box(0.34, 0.032, 0.065, -bodyW * 0.32, 0.76, bodyL / 2 + 0.045, sm.headlight)
  );
  parts.headlightR.push(
    box(0.32, 0.14, 0.06, bodyW * 0.32, 0.68, bodyL / 2 + 0.04, sm.headlight),
    box(0.34, 0.032, 0.065, bodyW * 0.32, 0.76, bodyL / 2 + 0.045, sm.headlight)
  );

  const brakeMesh = box(0.36, 0.13, 0.06, -bodyW * 0.32, 0.7, -bodyL / 2 - 0.04, brakeMat);
  parts.taillightL.push(brakeMesh);
  parts.taillightR.push(box(0.36, 0.13, 0.06, bodyW * 0.32, 0.7, -bodyL / 2 - 0.04, brakeMat));

  const wheelR = isHighRoof || isSuv ? 0.35 : 0.31;
  const tireGeo = new T.CylinderGeometry(wheelR, wheelR, 0.24, 14);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new T.CylinderGeometry(wheelR * 0.58, wheelR * 0.58, 0.26, 10);
  rimGeo.rotateZ(Math.PI / 2);
  const hubGeo = new T.CylinderGeometry(wheelR * 0.22, wheelR * 0.22, 0.275, 8);
  hubGeo.rotateZ(Math.PI / 2);
  ownedGeos.push(tireGeo, rimGeo, hubGeo);

  for (const wx of [-bodyW / 2 + 0.02, bodyW / 2 - 0.02]) {
    for (const wz of [-bodyL * 0.31, bodyL * 0.31]) {
      addWheel(wx, wheelR, wz, wz > 0, tireGeo, rimGeo, hubGeo);
    }
  }

  if (isPatrol || isAmbulance) {
    blueBeacon = new T.MeshStandardMaterial({ color: 0x4ec4ff, emissive: 0x2aa8ff, emissiveIntensity: 3.0 });
    redBeacon = new T.MeshStandardMaterial({ color: 0xff4c3d, emissive: 0xff2e22, emissiveIntensity: 3.0 });
    ownedMats.push(blueBeacon, redBeacon);
    const barY = isAmbulance ? deckY + 0.08 : deckY + cabinH + 0.07;
    const barZ = isAmbulance ? bodyL * 0.14 : -0.18;
    parts.lightbar.push(
      box(0.45, 0.13, 0.24, -0.25, barY, barZ, blueBeacon),
      box(0.45, 0.13, 0.24, 0.25, barY, barZ, redBeacon)
    );
  } else if (isUtility) {
    amberBeacon = new T.MeshStandardMaterial({ color: 0xffba38, emissive: 0xff9a1a, emissiveIntensity: 2.6 });
    ownedMats.push(amberBeacon);
    parts.lightbar.push(box(0.48, 0.12, 0.22, 0, deckY + 0.08, bodyL * 0.14, amberBeacon));
  }

  if (personalModelId === 'solaris_x' || personalModelId === 'apex_coupe' || personalModelId === 'gt8_coupe') {
    const wingY = deckY + (personalModelId === 'solaris_x' ? 0.28 : 0.18);
    box(bodyW - 0.12, 0.055, 0.32, 0, wingY, -bodyL / 2 + 0.18, sm.pole);
    for (const sx of [-bodyW * 0.28, bodyW * 0.28]) {
      box(0.075, wingY - deckY, 0.11, sx, deckY + (wingY - deckY) / 2, -bodyL / 2 + 0.18, sm.pole);
    }
    if (personalModelId === 'solaris_x' || personalModelId === 'gt8_coupe') {
      box(0.26, 0.025, bodyL * 0.84, 0, deckY + 0.09, 0.18, sm.chrome);
      box(bodyW - 0.14, 0.08, 0.16, 0, 0.26, -bodyL / 2 - 0.06, sm.pole);
    }
  } else if (personalModelId === 'sentinel_gt') {
    box(bodyW - 0.08, 0.06, 0.18, 0, 0.24, bodyL / 2 + 0.04, sm.pole);
  } else if (personalModelId === 'touring_v6') {
    // Pavillon break prolongé jusqu'au hayon + barres de toit chromées
    box(bodyW - 0.26, cabinH * 0.82, bodyL * 0.28, 0, deckY + cabinH * 0.42, -bodyL * 0.32, paint);
    box(bodyW - 0.24, cabinH * 0.56, bodyL * 0.24, 0, deckY + cabinH * 0.46, -bodyL * 0.32, sm.carGlass);
    for (const side of [-1, 1]) {
      box(0.045, 0.055, bodyL * 0.62, side * (bodyW * 0.34), deckY + cabinH + 0.04, -0.35, sm.chrome);
    }
  } else if (personalModelId === 'titan_pickup') {
    // Arceau de benne chromé + pare-buffle avant + benne renforcée
    box(bodyW * 0.68, 0.42, 0.1, 0, 0.56, bodyL / 2 + 0.1, sm.chrome);
    for (const side of [-1, 1]) {
      cyl(0.045, 0.68, side * (bodyW * 0.4), deckY + 0.34, -bodyL * 0.16, sm.chrome, 0, 0, 8);
    }
    box(bodyW * 0.82, 0.07, 0.07, 0, deckY + 0.66, -bodyL * 0.16, sm.chrome);
  } else if (personalModelId === 'nomad_suv') {
    box(bodyW * 0.64, 0.38, 0.1, 0, 0.54, bodyL / 2 + 0.09, sm.chrome);
    box(bodyW - 0.38, 0.08, cabinL * 0.78, 0, deckY + cabinH + 0.04, -0.18, sm.pole);
  }

  const preserved = new Set<T.Object3D>([
    brakeMesh,
    ...parts.windshield,
    ...parts.rearWindow,
    ...parts.sideGlassL,
    ...parts.sideGlassR,
    ...parts.headlightL,
    ...parts.headlightR,
    ...parts.taillightL,
    ...parts.taillightR,
    ...parts.lightbar,
  ]);
  mergeStaticVehicleMeshes(group, preserved, hazardMat, sm.shadow, ownedGeos);

  return {
    group,
    wheels,
    frontWheels,
    brakeMesh,
    brakeMat,
    blueBeacon,
    redBeacon,
    amberBeacon,
    hazardMat,
    driverGroup: carDriverGroup,
    parts,
  };
}

