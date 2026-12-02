import * as T from 'three';
import { geometries, material, meshBeveledBox, meshBox, optimizeModel } from './primitives.ts';

export interface NpcLodPalette {
  top: number;
  pants: number;
  skin: number;
  boot: number;
  trim: number;
  hat?: number;
  hair?: number;
}

function cachedLodGeo(key: string, build: () => T.BufferGeometry): T.BufferGeometry {
  let g = geometries.get(key);
  if (!g) {
    g = build();
    geometries.set(key, g);
  }
  return g;
}

function addLodPart(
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
): void {
  const m = new T.Mesh(geo, mat);
  m.position.set(px, py, pz);
  m.scale.set(sx, sy, sz);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  parent.add(m);
}

/**
 * Version 20–60 m : humanoïde sculpté (tête ovoïde, cou, épaules arrondies,
 * membres fuselés, posture légèrement en mouvement) fusionné sous <= 8 maillages.
 */
export function createMidNpc(palette: NpcLodPalette, armed: boolean, hostile = false): T.Group {
  const root = new T.Group();
  root.position.y = 0;

  const sphere = cachedLodGeo('lod-mid-sphere', () => new T.SphereGeometry(1, 10, 8));
  const cyl = cachedLodGeo('lod-mid-cyl', () => new T.CylinderGeometry(1, 0.82, 1, 8));
  const torsoCyl = cachedLodGeo('lod-mid-torso-sculpted', () => {
    const pts = [
      new T.Vector2(0.02, -0.27),
      new T.Vector2(0.165, -0.25),
      new T.Vector2(0.148, -0.06),
      new T.Vector2(0.195, 0.14),
      new T.Vector2(0.205, 0.24),
      new T.Vector2(0.08, 0.27),
    ];
    const g = new T.LatheGeometry(pts, 12);
    g.scale(1.14, 1, 0.72);
    g.computeVertexNormals();
    return g;
  });

  const topMat = material(palette.top, 0.06, 0.78);
  const pantsMat = material(palette.pants, 0.05, 0.8);
  const skinMat = material(palette.skin, 0.02, 0.7);
  const bootMat = material(palette.boot, 0.08, 0.7);
  const trimMat = hostile
    ? new T.MeshStandardMaterial({
        color: palette.trim,
        emissive: palette.trim,
        emissiveIntensity: 0.75,
        roughness: 0.45,
        metalness: 0.2,
      })
    : material(palette.trim, 0.06, 0.68);
  const hairOrHatColor = palette.hat ?? palette.hair;

  // Torse fuselé + épaules arrondies + bassin (+ visière/brassard signature hostile)
  addLodPart(torsoCyl, topMat, root, 0, 1.13, 0, 1.0, 1.0, 1.0);
  for (const side of [-1, 1]) {
    addLodPart(sphere, hostile ? trimMat : topMat, root, side * 0.23, 1.34, 0, 0.085, 0.09, 0.085);
  }
  addLodPart(sphere, pantsMat, root, 0, 0.82, 0, 0.19, 0.105, 0.13);
  addLodPart(sphere, trimMat, root, 0, 1.34, -0.04, 0.155, 0.055, 0.13);

  // Cou + tête ovoïde naturelle + coiffure ou couvre-chef + visière optique hostile
  addLodPart(cyl, skinMat, root, 0, 1.44, 0.008, 0.056, 0.11, 0.058);
  addLodPart(sphere, skinMat, root, 0, 1.6, -0.004, 0.108, 0.128, 0.116);
  if (hostile) {
    addLodPart(sphere, trimMat, root, 0, 1.618, -0.108, 0.075, 0.024, 0.028);
  }
  if (hairOrHatColor !== undefined) {
    const capMat = material(hairOrHatColor, 0.08, 0.76);
    addLodPart(sphere, capMat, root, 0, 1.655, 0.015, 0.116, 0.092, 0.12);
  }

  // Jambes fuselées + chaussures arrondies + bras légèrement écartés du buste
  for (const side of [-1, 1]) {
    addLodPart(cyl, pantsMat, root, side * 0.12, 0.48, 0, 0.086, 0.68, 0.09);
    addLodPart(sphere, bootMat, root, side * 0.12, 0.085, -0.042, 0.078, 0.065, 0.145);
    addLodPart(cyl, topMat, root, side * 0.275, 1.12, armed ? -0.04 : 0, 0.066, 0.5, 0.068, armed ? 0.22 : 0.04, 0, side * 0.06);
    addLodPart(sphere, skinMat, root, side * 0.285, 0.84, armed ? -0.1 : 0, 0.048, 0.056, 0.046);
  }

  if (armed) {
    meshBox(0.08, 0.11, 0.48, 0.15, 1.15, -0.27, 0x1c2427, root, 0.55, 0.42);
    meshBox(0.05, 0.05, 0.46, 0.15, 1.18, -0.52, 0x1c2427, root, 0.65, 0.34);
  }
  optimizeModel(root);
  root.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });
  return root;
}

/**
 * Version 60–170 m : silhouette fusionnée en un seul maillage (`=== 1`).
 * Les ennemis gardent une teinte sombre cramoisie très contrastée face aux civils.
 */
export function createFarNpc(palette: NpcLodPalette, armed: boolean, hostile = false): T.Group {
  const root = new T.Group();
  root.position.y = -0.13;
  const tone = hostile ? 0x6b2220 : palette.top;
  meshBeveledBox(hostile ? 0.48 : 0.43, 0.52, 0.27, 0, 1.14, 0, tone, root, 0.04, 0.86);
  meshBox(0.31, 0.1, 0.24, 0, 0.86, 0, tone, root, 0.04, 0.86);
  meshBox(0.19, 0.2, 0.2, 0, 1.62, 0, tone, root, 0.02, 0.78);
  if (palette.hat !== undefined || hostile) meshBox(0.22, 0.06, 0.22, 0, 1.74, 0, tone, root, 0.06, 0.78);
  for (const side of [-1, 1]) {
    meshBox(0.15, 0.7, 0.18, side * 0.125, 0.48, 0, tone, root, 0.04, 0.86);
    meshBox(0.12, 0.54, 0.14, side * 0.275, 1.13, 0, tone, root, 0.04, 0.86);
  }
  if (armed) {
    meshBox(0.08, 0.11, 0.64, 0.18, 1.18, -0.34, tone, root, 0.04, 0.86);
    meshBox(0.055, 0.055, 0.54, 0.18, 1.2, -0.68, tone, root, 0.04, 0.86);
  }
  optimizeModel(root);
  root.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });
  return root;
}
