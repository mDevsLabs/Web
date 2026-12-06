/**
 * Végétation haute fidélité et animée au vent GPU pour les 4 arènes classiques.
 * Réutilise les prototypes multi-essences de `vegetation.ts` via `InstancedMesh`
 * afin de combiner richesse visuelle (pins, feuillus, buissons, herbes hautes)
 * et coût minimal en draw calls (< 10 maillages par arène).
 */
import * as T from 'three';
import { circleBlocked, seeded } from '../math.ts';
import type { DistrictId, MapData, Prop } from '../types.ts';
import {
  getBushPrototype,
  getEssencePrototype,
  getGrassTuftPrototype,
  getPinePrototype,
  getTreePrototype,
  type TreePrototype,
} from './vegetation.ts';

function biomeDistrict(mapId: MapData['id']): DistrictId {
  if (mapId === 'forest') return 'foret_est';
  if (mapId === 'harbor') return 'port_aigue';
  if (mapId === 'outpost') return 'apex_chantier';
  return 'braise';
}

function addInstancedPrototype(
  root: T.Group,
  proto: TreePrototype,
  transforms: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }[],
  castShadow: boolean
): void {
  if (!transforms.length) return;
  const dummy = new T.Object3D();
  const barkMesh = new T.InstancedMesh(proto.barkGeometry, proto.barkMaterial, transforms.length);
  const leafMesh = new T.InstancedMesh(proto.leavesGeometry, proto.leavesMaterial, transforms.length);
  barkMesh.castShadow = castShadow;
  barkMesh.receiveShadow = true;
  leafMesh.castShadow = castShadow;
  leafMesh.receiveShadow = true;
  barkMesh.frustumCulled = false;
  leafMesh.frustumCulled = false;

  for (let i = 0; i < transforms.length; i++) {
    const t = transforms[i];
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(0, t.ry, 0);
    dummy.scale.set(t.sx, t.sy, t.sz);
    dummy.updateMatrix();
    barkMesh.setMatrixAt(i, dummy.matrix);
    leafMesh.setMatrixAt(i, dummy.matrix);
  }
  barkMesh.instanceMatrix.needsUpdate = true;
  leafMesh.instanceMatrix.needsUpdate = true;
  root.add(barkMesh, leafMesh);
}

/**
 * Construit toute la végétation d'une carte classique (arbres collidables + buissons + touffes d'herbe).
 * Les buissons et herbes sont purement cosmétiques (aucune collision invisible).
 */
export function buildClassicVegetation(
  map: MapData,
  root: T.Group,
  details: T.Group,
  mobile: boolean
): { owned: T.Material[] } {
  const owned: T.Material[] = [];
  const district = biomeDistrict(map.id);
  const rand = seeded(map.id === 'forest' ? 7717 : map.id === 'harbor' ? 4421 : map.id === 'outpost' ? 6131 : 8893);

  const treeProps: Prop[] = map.props.filter((p) => p.kind === 'tree');
  const primaryTrees: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }[] = [];
  const pineTrees: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }[] = [];
  const accentTrees: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }[] = [];

  for (let i = 0; i < treeProps.length; i++) {
    const p = treeProps[i];
    const scaleY = T.MathUtils.clamp(p.h / 7.5, 0.72, 1.38);
    const scaleXZ = scaleY * (0.86 + rand() * 0.24);
    const entry = { x: p.x, y: 0, z: p.z, sx: scaleXZ, sy: scaleY, sz: scaleXZ, ry: rand() * Math.PI * 2 };
    if (map.id === 'forest') {
      if (i % 3 === 0) pineTrees.push(entry);
      else if (i % 3 === 1) primaryTrees.push(entry);
      else accentTrees.push(entry);
    } else if (map.id === 'harbor') {
      if (i % 2 === 0) pineTrees.push(entry);
      else primaryTrees.push(entry);
    } else {
      primaryTrees.push(entry);
    }
  }

  // Ceinture forestière lointaine (hors bordures jouables) pour fermer l'horizon sur `forest`
  if (map.id === 'forest') {
    const ringCount = mobile ? 26 : 44;
    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * Math.PI * 2;
      const rx = map.width * 0.5 + 14 + rand() * 14;
      const rz = map.depth * 0.5 + 14 + rand() * 14;
      const s = 1.15 + rand() * 0.55;
      const entry = { x: Math.cos(a) * rx, y: 0, z: Math.sin(a) * rz, sx: s, sy: s * 1.15, sz: s, ry: rand() * Math.PI * 2 };
      if (i % 2 === 0) pineTrees.push(entry);
      else primaryTrees.push(entry);
    }
  }

  addInstancedPrototype(root, getTreePrototype(district, 0), primaryTrees, !mobile);
  if (pineTrees.length) addInstancedPrototype(root, getPinePrototype(district), pineTrees, !mobile);
  if (accentTrees.length) {
    const essence = map.id === 'forest' ? 'birch' : 'cypress';
    addInstancedPrototype(root, getEssencePrototype(district, essence), accentTrees, !mobile);
  }

  // Strate arbustive (buissons animés au vent autour des arbres, rochers et bordures)
  const bushCount = map.id === 'forest' ? (mobile ? 45 : 90) : map.id === 'outpost' ? 28 : 22;
  const bushes: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }[] = [];
  for (let i = 0; i < bushCount; i++) {
    let bx: number;
    let bz: number;
    if (treeProps.length > 0 && i < bushCount * 0.65) {
      const anchor = treeProps[i % treeProps.length];
      const ang = rand() * Math.PI * 2;
      const dist = 1.4 + rand() * 3.2;
      bx = anchor.x + Math.cos(ang) * dist;
      bz = anchor.z + Math.sin(ang) * dist;
    } else {
      bx = (rand() - 0.5) * (map.width - 10);
      bz = (rand() - 0.5) * (map.depth - 10);
    }
    if (Math.abs(bx) < 7 || Math.abs(bz) < 7) continue; // Évite les axes routiers centraux
    if (circleBlocked({ x: bx, z: bz }, 0.7, map.props)) continue;
    const s = 0.65 + rand() * 0.72;
    bushes.push({ x: bx, y: 0, z: bz, sx: s, sy: s * (0.75 + rand() * 0.4), sz: s, ry: rand() * Math.PI * 2 });
  }
  addInstancedPrototype(details, getBushPrototype(district), bushes, false);

  // Touffes d'herbes hautes animées au vent GPU (dans `details` pour être masquées en mode Performance)
  const grassCount = map.id === 'forest' ? (mobile ? 180 : 420) : map.id === 'outpost' ? (mobile ? 80 : 180) : (mobile ? 70 : 150);
  const grassProto = getGrassTuftPrototype();
  const grassMat = grassProto.material.clone();
  grassMat.color.setHex(
    map.id === 'forest' ? 0x567d42 : map.id === 'outpost' ? 0x9c8f5c : map.id === 'harbor' ? 0x5d7252 : 0x6a6c4e
  );
  owned.push(grassMat);

  const grassPositions: { x: number; z: number; sx: number; sy: number; ry: number }[] = [];
  for (let i = 0; i < grassCount; i++) {
    const gx = (rand() - 0.5) * (map.width - 4);
    const gz = (rand() - 0.5) * (map.depth - 4);
    // Ne pousse pas sur les routes principales en croix
    if (Math.abs(gx) < 6.4 || Math.abs(gz) < 6.8) continue;
    if (circleBlocked({ x: gx, z: gz }, 0.35, map.props)) continue;
    grassPositions.push({
      x: gx,
      z: gz,
      sx: 0.8 + rand() * 0.9,
      sy: (map.id === 'forest' ? 0.95 : 0.65) + rand() * 0.75,
      ry: rand() * Math.PI * 2,
    });
  }
  if (grassPositions.length) {
    const grassMesh = new T.InstancedMesh(grassProto.geometry, grassMat, grassPositions.length);
    grassMesh.frustumCulled = false;
    const dummy = new T.Object3D();
    for (let i = 0; i < grassPositions.length; i++) {
      const g = grassPositions[i];
      dummy.position.set(g.x, 0, g.z);
      dummy.rotation.set(0, g.ry, 0);
      dummy.scale.set(g.sx, g.sy, g.sx);
      dummy.updateMatrix();
      grassMesh.setMatrixAt(i, dummy.matrix);
    }
    grassMesh.instanceMatrix.needsUpdate = true;
    details.add(grassMesh);
  }

  return { owned };
}
