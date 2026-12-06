/**
 * Rendu batché des nouveaux éléments de décor tactiques des arènes classiques :
 * voitures cassées/calcinées, fourgonnettes abandonnées, chariots élévateurs,
 * sacs de sable, décombres avec ferraille, rochers sculptés, groupes électrogènes
 * et bidons explosifs réactifs.
 *
 * Tout passe par `Batch` (sauf les bidons dynamiques qui disparaissent à l'explosion)
 * afin de rester bien sous le budget de maillages (< 170) par arène.
 */
import * as T from 'three';
import { seeded } from '../math.ts';
import type { MapId, Prop } from '../types.ts';
import { type Batch, material } from './primitives.ts';

function addLocalBox(
  batch: Batch,
  cx: number,
  cz: number,
  rotY: number,
  w: number,
  h: number,
  d: number,
  lx: number,
  ly: number,
  lz: number,
  mat: T.Material,
  tiltX = 0,
  tiltZ = 0
): void {
  const geo = new T.BoxGeometry(w, h, d);
  if (tiltX) geo.rotateX(tiltX);
  if (tiltZ) geo.rotateZ(tiltZ);
  geo.translate(lx, ly, lz);
  if (rotY) geo.rotateY(rotY);
  geo.translate(cx, 0, cz);
  batch.add(geo, mat);
}

function addLocalWheel(
  batch: Batch,
  cx: number,
  cz: number,
  rotY: number,
  radius: number,
  width: number,
  lx: number,
  ly: number,
  lz: number,
  tireMat: T.Material,
  hubMat: T.Material,
  tiltZ = 0
): void {
  const tire = new T.CylinderGeometry(radius, radius, width, 12);
  tire.rotateX(Math.PI / 2);
  if (tiltZ) tire.rotateZ(tiltZ);
  tire.translate(lx, ly, lz);
  if (rotY) tire.rotateY(rotY);
  tire.translate(cx, 0, cz);
  batch.add(tire, tireMat);

  const hub = new T.CylinderGeometry(radius * 0.52, radius * 0.52, width + 0.02, 8);
  hub.rotateX(Math.PI / 2);
  if (tiltZ) hub.rotateZ(tiltZ);
  hub.translate(lx, ly, lz);
  if (rotY) hub.rotateY(rotY);
  hub.translate(cx, 0, cz);
  batch.add(hub, hubMat);
}

/** Voiture cassée / calcinée : châssis affaissé, capot entrouvert, vitres brisées, roues tordues. */
export function buildWreckCar(p: Prop, b: Batch, detail: Batch): void {
  const { x, z, w, d } = p;
  const len = Math.max(w, d);
  const wid = Math.min(w, d);
  const rot = (d > w ? Math.PI / 2 : 0) + (p.rotY ?? 0);
  const bodyColor = p.color ?? 0x5c6366;
  const rand = seeded(Math.round((x + 200) * 193 + (z + 200) * 71));

  const body = material(0x5a6266, 0.32, 0.84);
  const rust = material(0x5c3c2b, 0.25, 0.94);
  const charMat = material(0x222526, 0.12, 0.96);
  const tire = material(0x1a1e1e, 0.06, 0.92);
  const rim = material(0x6e736e, 0.5, 0.55);
  const brokenGlass = material(0x526b70, 0.4, 0.22);
  const bumper = material(0x3a403f, 0.45, 0.72);

  const listTilt = (rand() - 0.5) * 0.09;
  // Bas de caisse + carrosserie principale affaissée d'un côté
  addLocalBox(b, x, z, rot, len * 0.94, 0.48, wid * 0.94, 0, 0.54, 0, body, listTilt, -0.04);
  addLocalBox(b, x, z, rot, len * 0.98, 0.16, wid * 0.98, 0, 0.34, 0, charMat, listTilt, -0.04);

  // Capot avant tordu / entrouvert laissant entrevoir le bloc moteur noirci
  addLocalBox(b, x, z, rot, len * 0.32, 0.08, wid * 0.86, len * 0.28, 0.88, 0, rust, listTilt, 0.22);
  addLocalBox(detail, x, z, rot, len * 0.22, 0.32, wid * 0.52, len * 0.26, 0.66, 0, charMat, 0, 0);

  // Habitacle (montants + toit + coffre arrière)
  addLocalBox(b, x, z, rot, len * 0.44, 0.1, wid * 0.82, -len * 0.05, 1.36, 0, body, listTilt * 1.1, -0.02);
  addLocalBox(b, x, z, rot, len * 0.24, 0.28, wid * 0.88, -len * 0.34, 0.82, 0, rust, listTilt, 0.05);
  // Montants de toit (A, B, C)
  for (const side of [-1, 1]) {
    addLocalBox(b, x, z, rot, 0.09, 0.58, 0.09, len * 0.15, 1.07, side * wid * 0.38, body, 0, 0.28);
    addLocalBox(b, x, z, rot, 0.09, 0.56, 0.09, -len * 0.04, 1.08, side * wid * 0.38, body, 0, 0);
    addLocalBox(b, x, z, rot, 0.11, 0.58, 0.09, -len * 0.25, 1.07, side * wid * 0.38, body, 0, -0.24);
  }
  // Restes de pare-brise fissuré
  addLocalBox(detail, x, z, rot, 0.04, 0.44, wid * 0.34, len * 0.15, 1.06, -wid * 0.18, brokenGlass, 0, 0.34);
  addLocalBox(detail, x, z, rot, 0.04, 0.24, wid * 0.28, len * 0.14, 0.95, wid * 0.2, brokenGlass, 0, 0.34);
  // Sièges intérieurs calcinés
  addLocalBox(detail, x, z, rot, 0.42, 0.46, 0.46, 0.02, 0.88, -wid * 0.2, charMat, 0, -0.15);
  addLocalBox(detail, x, z, rot, 0.42, 0.46, 0.46, 0.02, 0.88, wid * 0.2, charMat, 0, -0.15);

  // Pare-chocs décroché & phares brisés
  addLocalBox(detail, x, z, rot, 0.14, 0.2, wid * 0.94, len * 0.49, 0.36, 0, bumper, 0.1, 0.08);
  addLocalBox(detail, x, z, rot, 0.14, 0.2, wid * 0.92, -len * 0.49, 0.42, 0, bumper, -0.05, 0);
  for (const side of [-1, 1]) {
    addLocalBox(detail, x, z, rot, 0.06, 0.14, 0.24, len * 0.46, 0.64, side * wid * 0.32, side > 0 ? charMat : brokenGlass);
    addLocalBox(detail, x, z, rot, 0.05, 0.12, 0.22, -len * 0.47, 0.68, side * wid * 0.32, rust);
  }

  // 3 roues montées + 1 roue crevée/tombée à côté
  const wheelCoords: [number, number, boolean][] = [
    [len * 0.31, wid * 0.46, false],
    [len * 0.31, -wid * 0.46, true],
    [-len * 0.31, wid * 0.46, false],
    [-len * 0.31, -wid * 0.46, false],
  ];
  for (const [wx, wz, skewed] of wheelCoords) {
    addLocalWheel(b, x, z, rot, 0.34, 0.21, wx, skewed ? 0.28 : 0.34, wz, tire, rim, skewed ? 0.32 : 0);
  }
}

/** Fourgonnette abandonnée / utilitaire cassé (couverture moyenne haute). */
export function buildWreckVan(p: Prop, b: Batch, detail: Batch): void {
  const { x, z, w, d } = p;
  const len = Math.max(w, d);
  const wid = Math.min(w, d);
  const rot = (d > w ? Math.PI / 2 : 0) + (p.rotY ?? 0);
  const bodyColor = p.color ?? 0x5c6668;

  const body = material(0x5c6668, 0.28, 0.82);
  const rust = material(0x5c3c2b, 0.25, 0.94);
  const dark = material(0x222526, 0.12, 0.96);
  const tire = material(0x1a1e1e, 0.06, 0.92);
  const rim = material(0x6e736e, 0.5, 0.55);
  const glass = material(0x526b70, 0.4, 0.22);

  // Châssis + caisse arrière + cabine avant
  addLocalBox(b, x, z, rot, len * 0.96, 0.22, wid * 0.94, 0, 0.42, 0, dark);
  addLocalBox(b, x, z, rot, len * 0.64, 1.65, wid * 0.94, -len * 0.16, 1.32, 0, body, 0.02, 0);
  addLocalBox(b, x, z, rot, len * 0.34, 0.72, wid * 0.92, len * 0.31, 0.88, 0, body, 0.02, 0);
  addLocalBox(b, x, z, rot, len * 0.26, 0.78, wid * 0.88, len * 0.22, 1.56, 0, rust, 0.02, 0.08);
  // Pare-brise & vitres latérales cabine
  addLocalBox(detail, x, z, rot, 0.06, 0.64, wid * 0.76, len * 0.35, 1.56, 0, glass, 0, 0.2);
  // Nervures latérales & galerie de toit
  for (const side of [-1, 1]) {
    addLocalBox(detail, x, z, rot, len * 0.58, 0.1, 0.05, -len * 0.16, 1.12, side * wid * 0.48, rust);
    addLocalBox(detail, x, z, rot, len * 0.56, 0.06, 0.06, -len * 0.16, 2.22, side * wid * 0.4, dark);
  }
  // Porte arrière entrouverte
  addLocalBox(detail, x, z, rot, 0.08, 1.48, wid * 0.44, -len * 0.51, 1.26, wid * 0.24, rust, 0, 0);
  // 4 roues
  for (const wx of [-len * 0.32, len * 0.32]) {
    for (const wz of [-wid * 0.47, wid * 0.47]) {
      addLocalWheel(b, x, z, rot, 0.4, 0.23, wx, 0.4, wz, tire, rim);
    }
  }
}

/** Chariot élévateur portuaire / industriel. */
export function buildForklift(p: Prop, b: Batch, detail: Batch): void {
  const { x, z } = p;
  const rot = p.rotY ?? 0;
  const yellow = material(p.color ?? 0xb88b32, 0.28, 0.68);
  const dark = material(0x272d2d, 0.45, 0.7);
  const steel = material(0x6e7573, 0.65, 0.45);
  const tire = material(0x181c1c, 0.05, 0.94);

  // Corps & contrepoids arrière
  addLocalBox(b, x, z, rot, 1.65, 0.76, 1.28, -0.22, 0.62, 0, yellow);
  addLocalBox(b, x, z, rot, 0.55, 0.86, 1.32, -0.82, 0.72, 0, dark);
  // Arceau de sécurité cabine (4 montants + toit grillagé)
  for (const sx of [-0.6, 0.35]) {
    for (const sz of [-0.54, 0.54]) {
      addLocalBox(b, x, z, rot, 0.08, 1.35, 0.08, sx, 1.62, sz, dark);
    }
  }
  addLocalBox(b, x, z, rot, 1.05, 0.07, 1.16, -0.12, 2.28, 0, dark);
  addLocalBox(detail, x, z, rot, 0.44, 0.45, 0.48, -0.25, 1.18, 0, dark);
  // Mât vertical + fourches métalliques
  for (const sz of [-0.36, 0.36]) {
    addLocalBox(b, x, z, rot, 0.12, 2.3, 0.1, 0.66, 1.25, sz, steel);
    addLocalBox(detail, x, z, rot, 1.05, 0.05, 0.14, 1.18, 0.16, sz * 0.85, steel);
  }
  addLocalBox(detail, x, z, rot, 0.08, 0.45, 0.92, 0.72, 0.36, 0, dark);
  // 4 roues compactes
  for (const wx of [-0.72, 0.45]) {
    for (const wz of [-0.62, 0.62]) {
      addLocalWheel(b, x, z, rot, wx > 0 ? 0.32 : 0.26, 0.22, wx, wx > 0 ? 0.32 : 0.26, wz, tire, steel);
    }
  }
}

/** Rempart de sacs de sable empilés en quinconce. */
export function buildSandbags(p: Prop, b: Batch): void {
  const { x, z, w, d, h } = p;
  const wide = w >= d;
  const length = wide ? w : d;
  const bagMat = material(p.color ?? 0x9c8e6d, 0.04, 0.96);
  const bagDark = material(new T.Color(p.color ?? 0x9c8e6d).multiplyScalar(0.84).getHex(), 0.04, 0.98);
  const rows = Math.max(3, Math.round(h / 0.26));
  const cols = Math.max(2, Math.floor(length / 0.66));

  for (let r = 0; r < rows; r++) {
    const ry = 0.14 + r * 0.25;
    const count = r % 2 === 0 ? cols : Math.max(1, cols - 1);
    const span = count * 0.66;
    for (let c = 0; c < count; c++) {
      const offset = -span / 2 + (c + 0.5) * 0.66;
      const geo = new T.SphereGeometry(1, 8, 5);
      const sx = wide ? 0.36 : 0.28;
      const sz = wide ? 0.28 : 0.36;
      geo.scale(sx, 0.15, sz);
      geo.translate(
        x + (wide ? offset : (r % 2 ? 0.05 : -0.05)),
        ry,
        z + (wide ? (r % 2 ? 0.05 : -0.05) : offset)
      );
      b.add(geo, (r + c) % 2 === 0 ? bagMat : bagDark);
    }
  }
}

/** Tas de décombres béton + tiges de ferraille. */
export function buildRubble(p: Prop, b: Batch, detail: Batch): void {
  const { x, z, w, d, h } = p;
  const rand = seeded(Math.round((x + 300) * 137 + (z + 300) * 89));
  const conc = material(p.color ?? 0x767a75, 0.06, 0.96);
  const darkConc = material(new T.Color(p.color ?? 0x767a75).multiplyScalar(0.76).getHex(), 0.08, 0.98);
  const rebar = material(0x5c3e30, 0.55, 0.72);

  // Dalles brisées imbriquées
  for (let i = 0; i < 9; i++) {
    const bw = w * (0.26 + rand() * 0.36);
    const bd = d * (0.26 + rand() * 0.36);
    const bh = h * (0.28 + rand() * 0.52) * (i < 3 ? 1.05 : 0.72);
    const ox = (rand() - 0.5) * (w - bw) * 0.85;
    const oz = (rand() - 0.5) * (d - bd) * 0.85;
    const geo = new T.BoxGeometry(bw, bh, bd);
    geo.rotateX((rand() - 0.5) * 0.42);
    geo.rotateZ((rand() - 0.5) * 0.42);
    geo.rotateY(rand() * Math.PI);
    geo.translate(x + ox, bh * 0.42, z + oz);
    b.add(geo, i % 2 === 0 ? conc : darkConc);
  }
  // Ferrailles saillantes
  for (let i = 0; i < 6; i++) {
    const bar = new T.CylinderGeometry(0.018, 0.018, 0.7 + rand() * 0.8, 5);
    bar.rotateZ((rand() - 0.5) * 1.1);
    bar.rotateX((rand() - 0.5) * 0.9);
    bar.translate(x + (rand() - 0.5) * w * 0.55, h * 0.48 + rand() * 0.35, z + (rand() - 0.5) * d * 0.55);
    detail.add(bar, rebar);
  }
}

/** Rochers naturels polyédriques (forêt & désert). */
export function buildRock(p: Prop, b: Batch, mapId: MapId): void {
  const { x, z, w, d, h } = p;
  const rand = seeded(Math.round((x + 250) * 211 + (z + 250) * 97));
  const baseHex = p.color ?? (mapId === 'forest' ? 0x626b5e : 0x8e7e64);
  const rockMat = material(baseHex, 0.04, 0.95);
  const accentMat = material(new T.Color(baseHex).multiplyScalar(0.82).getHex(), 0.04, 0.97);

  for (let i = 0; i < 3; i++) {
    const scale = i === 0 ? 1 : 0.58 + rand() * 0.24;
    const geo = new T.DodecahedronGeometry(1, 1);
    const pos = geo.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const px = pos.getX(v);
      const py = pos.getY(v);
      const pz = pos.getZ(v);
      const n = 0.84 + Math.sin(px * 4.1 + i * 2.1 + x) * 0.12 + Math.cos(pz * 3.7 + py * 2.9 + z) * 0.1;
      pos.setXYZ(v, px * (w * 0.46) * scale * n, Math.max(-0.2, py) * (h * 0.82) * scale * n, pz * (d * 0.46) * scale * n);
    }
    geo.computeVertexNormals();
    const ox = i === 0 ? 0 : (i === 1 ? -w * 0.24 : w * 0.24);
    const oz = i === 0 ? 0 : (i === 1 ? d * 0.16 : -d * 0.18);
    geo.translate(x + ox, h * 0.22 * scale, z + oz);
    b.add(geo, i === 0 ? rockMat : accentMat);
  }
}

/** Groupe électrogène / transformateur industriel. */
export function buildGenerator(p: Prop, b: Batch, detail: Batch): void {
  const { x, z, w, d, h } = p;
  const body = material(p.color ?? 0x526158, 0.35, 0.72);
  const dark = material(0x28302d, 0.4, 0.82);
  const steel = material(0x7c837d, 0.6, 0.5);
  const warn = material(0xc49c42, 0.15, 0.7);

  b.box(w, h * 0.16, d, x, h * 0.08, z, dark);
  b.box(w * 0.94, h * 0.76, d * 0.9, x, h * 0.54, z, body);
  b.box(w * 0.96, h * 0.08, d * 0.94, x, h * 0.95, z, dark);
  // Tuyau d'échappement & grilles latérales
  detail.cylinder(0.08, 0.75, x - w * 0.32, h + 0.32, z, steel);
  detail.box(w * 0.82, 0.09, 0.04, x, h * 0.82, z + d * 0.46, warn);
  for (let i = 0; i < 5; i++) {
    detail.box(w * 0.24, 0.04, 0.04, x + w * 0.18, h * 0.32 + i * 0.12, z + d * 0.46, dark);
    detail.box(w * 0.24, 0.04, 0.04, x - w * 0.18, h * 0.32 + i * 0.12, z - d * 0.46, dark);
  }
}

/** Construit le maillage individuel d'un bidon explosif (2 maillages seulement, suivi par ClassicDestructibles). */
export function createBarrelMesh(p: Prop): T.Group {
  const group = new T.Group();
  group.position.set(p.x, p.y ?? 0, p.z);
  group.userData.barrelId = p.barrelId;

  const bodyMat = material(p.color ?? 0xb83a2d, 0.38, 0.58);
  const bandMat = material(0xd8b44c, 0.22, 0.65);

  const cyl = new T.Mesh(new T.CylinderGeometry(0.36, 0.36, p.h, 12), bodyMat);
  cyl.position.y = p.h * 0.5;
  cyl.castShadow = true;
  cyl.receiveShadow = true;
  group.add(cyl);

  const band = new T.Mesh(new T.CylinderGeometry(0.374, 0.374, p.h * 0.22, 12), bandMat);
  band.position.y = p.h * 0.54;
  group.add(band);

  return group;
}
