/**
 * ============================================================================
 * MODÈLES ANATOMIQUES 3D ARTICULÉS DE LA FAUNE & DU BIO-ZOO (22 ESPÈCES)
 * ============================================================================
 */

import * as T from 'three';

export type AnimalSpeciesId =
  | 'lion'
  | 'giraffe'
  | 'zebra'
  | 'elephant'
  | 'polar_bear'
  | 'penguin'
  | 'seal'
  | 'brown_bear'
  | 'wolf'
  | 'deer'
  | 'ibex'
  | 'tiger'
  | 'crocodile'
  | 'tortoise'
  | 'flamingo'
  | 'parrot'
  | 'toucan'
  | 'eagle'
  | 'dolphin'
  | 'manta_ray'
  | 'squirrel'
  | 'duck'
  | 'rhino'
  | 'hippo'
  | 'arctic_fox'
  | 'giant_panda'
  | 'kangaroo'
  | 'gorilla'
  | 'hammerhead_shark'
  | 'sea_turtle';

export type LocomotionKind = 'quadruped' | 'bird_walk' | 'bird_fly' | 'swim' | 'crawl' | 'waddle';

export interface AnimalVisual {
  root: T.Group;
  full: T.Group;
  mid: T.Group;
  legs: T.Object3D[];
  wings: T.Object3D[];
  headGroup: T.Object3D | null;
  tail: T.Object3D | null;
  locomotion: LocomotionKind;
}

export class AnimalModelFactory {
  private readonly geos = new Map<string, T.BufferGeometry>();
  private readonly mats = new Map<string, T.MeshStandardMaterial>();

  private box(w: number, h: number, d: number): T.BufferGeometry {
    const k = `b:${w}:${h}:${d}`;
    let g = this.geos.get(k);
    if (!g) {
      g = new T.BoxGeometry(w, h, d);
      this.geos.set(k, g);
    }
    return g;
  }

  private cyl(rt: number, rb: number, h: number, seg = 8): T.BufferGeometry {
    const k = `c:${rt}:${rb}:${h}:${seg}`;
    let g = this.geos.get(k);
    if (!g) {
      g = new T.CylinderGeometry(rt, rb, h, seg);
      this.geos.set(k, g);
    }
    return g;
  }

  private sph(r: number, seg = 10): T.BufferGeometry {
    const k = `s:${r}:${seg}`;
    let g = this.geos.get(k);
    if (!g) {
      g = new T.SphereGeometry(r, seg, Math.max(6, Math.floor(seg * 0.75)));
      this.geos.set(k, g);
    }
    return g;
  }

  private cone(r: number, h: number, seg = 8): T.BufferGeometry {
    const k = `k:${r}:${h}:${seg}`;
    let g = this.geos.get(k);
    if (!g) {
      g = new T.ConeGeometry(r, h, seg);
      this.geos.set(k, g);
    }
    return g;
  }

  private mat(color: number, rough = 0.78, metal = 0.04): T.MeshStandardMaterial {
    const k = `${color}:${rough}:${metal}`;
    let m = this.mats.get(k);
    if (!m) {
      m = new T.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
      this.mats.set(k, m);
    }
    return m;
  }

  private mesh(g: T.BufferGeometry, m: T.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): T.Mesh {
    const out = new T.Mesh(g, m);
    out.position.set(x, y, z);
    out.rotation.set(rx, ry, rz);
    return out;
  }

  private createPivotLeg(x: number, y: number, z: number, r: number, len: number, mat: T.Material, hoofMat?: T.Material): T.Group {
    const p = new T.Group();
    p.position.set(x, y, z);
    // Cuisse / bras supérieur légèrement musclé + articulation + canon inférieur
    const upperLen = len * 0.54;
    const lowerLen = len * 0.48;
    const upper = this.mesh(this.cyl(r * 1.12, r * 0.9, upperLen, 8), mat, 0, -upperLen * 0.5, 0);
    const knee = this.mesh(this.sph(r * 0.92, 7), mat, 0, -upperLen, 0.01);
    const lower = this.mesh(this.cyl(r * 0.86, r * 0.74, lowerLen, 8), mat, 0, -upperLen - lowerLen * 0.48, 0);
    p.add(upper, knee, lower);
    if (hoofMat) {
      const foot = this.mesh(this.cyl(r * 0.82, r * 0.98, Math.min(0.15, len * 0.2), 8), hoofMat, 0, -len + 0.05, 0.015);
      p.add(foot);
    } else {
      const paw = this.mesh(this.sph(r * 0.92, 7), mat, 0, -len + r * 0.55, r * 0.35);
      paw.scale.set(1.05, 0.65, 1.35);
      p.add(paw);
    }
    return p;
  }

  build(species: AnimalSpeciesId, scale = 1): AnimalVisual {
    const root = new T.Group();
    root.scale.setScalar(scale);
    const full = new T.Group();
    const mid = new T.Group();
    const legs: T.Object3D[] = [];
    const wings: T.Object3D[] = [];
    let headGroup: T.Object3D | null = null;
    let tail: T.Object3D | null = null;
    let locomotion: LocomotionKind = 'quadruped';

    const eyeMat = this.mat(0x14171a, 0.25, 0.2);

    const addQuadrupedBase = (
      bodyW: number,
      bodyH: number,
      bodyLen: number,
      legH: number,
      legR: number,
      bodyHex: number,
      bellyHex: number,
      neckLen: number,
      neckPitch: number,
      headW: number,
      headH: number,
      headL: number,
      hoofHex?: number
    ) => {
      const mainMat = this.mat(bodyHex);
      const underMat = this.mat(bellyHex);
      const hoofMat = hoofHex ? this.mat(hoofHex, 0.85) : undefined;

      // Torse + épaules + croupe + ventre arrondis (silhouette anatomique organique)
      const torso = this.mesh(this.sph(0.5, 12), mainMat, 0, legH + bodyH * 0.46, 0);
      torso.scale.set(bodyW, bodyH, bodyLen);
      full.add(torso);
      const shoulders = this.mesh(this.sph(0.45, 10), mainMat, 0, legH + bodyH * 0.52, bodyLen * 0.24);
      shoulders.scale.set(bodyW * 0.96, bodyH * 0.94, bodyLen * 0.46);
      full.add(shoulders);
      const haunches = this.mesh(this.sph(0.44, 10), mainMat, 0, legH + bodyH * 0.48, -bodyLen * 0.25);
      haunches.scale.set(bodyW * 0.92, bodyH * 0.9, bodyLen * 0.44);
      full.add(haunches);
      const chest = this.mesh(this.sph(0.42, 9), underMat, 0, legH + bodyH * 0.28, bodyLen * 0.14);
      chest.scale.set(bodyW * 0.82, bodyH * 0.7, bodyLen * 0.68);
      full.add(chest);

      // 4 membres articulés
      for (const sz of [bodyLen * 0.33, -bodyLen * 0.33]) {
        for (const sx of [-bodyW * 0.36, bodyW * 0.36]) {
          const leg = this.createPivotLeg(sx, legH + 0.08, sz, legR, legH + 0.08, mainMat, hoofMat);
          full.add(leg);
          legs.push(leg);
        }
      }

      // Cou + tête sculptée (crâne arrondi + museau distinct + truffe + yeux détaillés)
      headGroup = new T.Group();
      headGroup.position.set(0, legH + bodyH * 0.65, bodyLen * 0.42);
      const neck = this.mesh(this.cyl(headW * 0.54, headW * 0.76, neckLen, 9), mainMat, 0, Math.cos(neckPitch) * neckLen * 0.45, Math.sin(neckPitch) * neckLen * 0.45, neckPitch);
      headGroup.add(neck);
      const hy = Math.cos(neckPitch) * neckLen * 0.92;
      const hz = Math.sin(neckPitch) * neckLen * 0.92;
      const cranium = this.mesh(this.sph(0.5, 10), mainMat, 0, hy + headH * 0.06, hz + headL * 0.18);
      cranium.scale.set(headW * 1.02, headH * 1.02, headL * 0.78);
      headGroup.add(cranium);
      const muzzle = this.mesh(this.sph(0.5, 9), underMat, 0, hy - headH * 0.1, hz + headL * 0.52);
      muzzle.scale.set(headW * 0.68, headH * 0.62, headL * 0.66);
      headGroup.add(muzzle);
      const nose = this.mesh(this.sph(headW * 0.16, 7), eyeMat, 0, hy - headH * 0.04, hz + headL * 0.82);
      nose.scale.set(1.2, 0.85, 0.8);
      headGroup.add(nose);
      const glintMat = this.mat(0xffffff, 0.1, 0.3);
      for (const sx of [-headW * 0.38, headW * 0.38]) {
        headGroup.add(this.mesh(this.sph(headW * 0.13, 7), eyeMat, sx, hy + headH * 0.18, hz + headL * 0.44));
        headGroup.add(this.mesh(this.sph(headW * 0.045, 5), glintMat, sx * 1.05, hy + headH * 0.21, hz + headL * 0.52));
      }
      full.add(headGroup);

      // Queue articulée effilée
      tail = new T.Group();
      tail.position.set(0, legH + bodyH * 0.58, -bodyLen * 0.46);
      const tailStick = this.mesh(this.cyl(0.028, 0.055, Math.max(0.45, bodyLen * 0.45), 7), mainMat, 0, -0.22, -0.14, -0.55);
      tail.add(tailStick);
      full.add(tail);

      // Silhouette LOD1 (mid)
      const midBody = this.mesh(this.box(bodyW * 0.9, bodyH * 0.9, bodyLen * 1.15), mainMat, 0, legH + bodyH * 0.42, 0);
      mid.add(midBody);
      const midHead = this.mesh(this.box(headW, headH * 1.1, headL * 1.2), mainMat, 0, legH + bodyH * 0.65 + hy * 0.75, bodyLen * 0.52 + hz * 0.6);
      mid.add(midHead);

      return { hy, hz, mainMat, underMat };
    };

    switch (species) {
      case 'lion': {
        const { hy, hz, mainMat } = addQuadrupedBase(0.66, 0.58, 1.55, 0.62, 0.095, 0xd4a455, 0xebd09a, 0.48, 0.75, 0.36, 0.34, 0.45);
        const maneMat = this.mat(0x63391a, 0.9);
        const maneOuter = this.mat(0x7c4821, 0.92);
        const maneCore = this.mesh(this.sph(0.39, 10), maneMat, 0, hy - 0.03, hz + 0.02);
        maneCore.scale.set(1.08, 1.12, 0.92);
        headGroup!.add(maneCore);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          headGroup!.add(this.mesh(this.sph(0.18, 7), i % 2 === 0 ? maneMat : maneOuter, Math.cos(a) * 0.28, hy + Math.sin(a) * 0.28, hz - 0.04));
        }
        for (const sx of [-0.17, 0.17]) {
          headGroup!.add(this.mesh(this.sph(0.075, 7), mainMat, sx, hy + 0.24, hz + 0.08));
        }
        tail!.add(this.mesh(this.sph(0.085, 7), maneMat, 0, -0.44, -0.29));
        break;
      }

      case 'tiger': {
        const { hy, hz, mainMat } = addQuadrupedBase(0.68, 0.58, 1.65, 0.62, 0.1, 0xe37224, 0xf2e4d0, 0.42, 0.85, 0.36, 0.32, 0.44);
        const stripeMat = this.mat(0x1b1613);
        for (const sz of [-0.52, -0.28, -0.04, 0.2, 0.44]) {
          const ring = this.mesh(this.cyl(0.35, 0.35, 0.07, 10), stripeMat, 0, 0.94, sz, Math.PI / 2);
          ring.scale.set(1.0, 1.0, 0.82);
          full.add(ring);
        }
        for (const sx of [-0.16, 0.16]) {
          headGroup!.add(this.mesh(this.sph(0.07, 7), mainMat, sx, hy + 0.2, hz + 0.06));
          headGroup!.add(this.mesh(this.box(0.08, 0.04, 0.12), stripeMat, sx * 1.05, hy + 0.06, hz + 0.16));
        }
        tail!.add(this.mesh(this.cyl(0.035, 0.042, 0.14, 6), stripeMat, 0, -0.34, -0.22, -0.55));
        break;
      }

      case 'giraffe': {
        const { hy, hz, mainMat } = addQuadrupedBase(0.75, 0.82, 1.85, 1.48, 0.085, 0xdeb254, 0xf5e8c2, 2.25, 0.34, 0.32, 0.32, 0.54, 0x3b2f26);
        const patchMat = this.mat(0x7a4722);
        for (const [px, py, pz, sr] of [
          [-0.28, 2.08, 0.26, 0.14],
          [0.28, 2.02, -0.25, 0.15],
          [-0.24, 1.85, -0.45, 0.13],
          [0.26, 2.15, 0.48, 0.12],
          [0, 2.75, 0.88, 0.12],
          [-0.1, 3.15, 1.04, 0.11],
          [0.1, 3.55, 1.18, 0.1],
        ] as const) {
          full.add(this.mesh(this.sph(sr, 7), patchMat, px, py, pz));
        }
        // Crinière dorsale courte le long du cou + ossicônes + oreilles latérales
        headGroup!.add(this.mesh(this.box(0.06, 1.9, 0.12), patchMat, 0, hy * 0.5, hz * 0.46 - 0.12, 0.34));
        for (const sx of [-0.09, 0.09]) {
          headGroup!.add(this.mesh(this.cyl(0.025, 0.032, 0.24, 6), patchMat, sx, hy + 0.23, hz + 0.08));
          headGroup!.add(this.mesh(this.sph(0.035, 6), patchMat, sx, hy + 0.35, hz + 0.08));
          headGroup!.add(this.mesh(this.cone(0.055, 0.2, 6), mainMat, sx * 2.1, hy + 0.12, hz + 0.02, 0, 0, sx > 0 ? -1.1 : 1.1));
        }
        break;
      }

      case 'zebra': {
        const { hy, hz, mainMat } = addQuadrupedBase(0.62, 0.68, 1.65, 0.82, 0.075, 0xf2f4f7, 0xe3e7eb, 0.72, 0.55, 0.28, 0.28, 0.48, 0x1d2024);
        const stripe = this.mat(0x181b1f);
        for (const sz of [-0.58, -0.38, -0.18, 0.02, 0.22, 0.42]) {
          const band = this.mesh(this.cyl(0.33, 0.33, 0.065, 10), stripe, 0, 1.15, sz, Math.PI / 2);
          band.scale.set(0.98, 1.0, 1.02);
          full.add(band);
        }
        headGroup!.add(this.mesh(this.box(0.07, 0.68, 0.14), stripe, 0, hy - 0.18, hz - 0.1, -0.45));
        for (const sx of [-0.11, 0.11]) {
          headGroup!.add(this.mesh(this.cone(0.045, 0.18, 6), mainMat, sx, hy + 0.22, hz + 0.04));
        }
        break;
      }

      case 'elephant': {
        const { hy, hz, mainMat } = addQuadrupedBase(1.45, 1.25, 2.5, 1.05, 0.24, 0x73777a, 0x626669, 0.5, 0.9, 0.68, 0.72, 0.75, 0x4b4e52);
        const ivory = this.mat(0xf5f0de, 0.42, 0.1);
        for (const sx of [-0.52, 0.52]) {
          const ear = this.mesh(this.sph(0.46, 9), mainMat, sx, hy + 0.04, hz + 0.14, 0, sx > 0 ? -0.35 : 0.35);
          ear.scale.set(0.18, 1.05, 0.85);
          headGroup!.add(ear);
        }
        // Trompe articulée 3 segments & défenses d'ivoire courbées
        const trunk1 = this.mesh(this.cyl(0.15, 0.11, 0.76, 9), mainMat, 0, hy - 0.34, hz + 0.56, 0.32);
        const trunk2 = this.mesh(this.cyl(0.11, 0.08, 0.62, 8), mainMat, 0, hy - 0.82, hz + 0.7, -0.18);
        const trunk3 = this.mesh(this.cyl(0.075, 0.055, 0.36, 8), mainMat, 0, hy - 1.18, hz + 0.64, -0.62);
        headGroup!.add(trunk1, trunk2, trunk3);
        for (const sx of [-0.2, 0.2]) {
          headGroup!.add(this.mesh(this.cone(0.068, 0.82, 8), ivory, sx, hy - 0.26, hz + 0.76, 1.12, sx > 0 ? 0.14 : -0.14));
        }
        break;
      }

      case 'polar_bear': {
        const { hy, hz, mainMat } = addQuadrupedBase(0.95, 0.86, 1.95, 0.68, 0.16, 0xedf4f7, 0xe0ebf0, 0.58, 0.72, 0.42, 0.38, 0.58);
        for (const sx of [-0.16, 0.16]) {
          headGroup!.add(this.mesh(this.sph(0.07, 6), mainMat, sx, hy + 0.22, hz + 0.06));
        }
        headGroup!.add(this.mesh(this.sph(0.07, 6), eyeMat, 0, hy - 0.02, hz + 0.62));
        break;
      }

      case 'brown_bear': {
        const { hy, hz, mainMat } = addQuadrupedBase(0.98, 0.88, 1.9, 0.64, 0.16, 0x5c3e29, 0x4b3120, 0.52, 0.75, 0.44, 0.4, 0.54);
        for (const sx of [-0.16, 0.16]) {
          headGroup!.add(this.mesh(this.sph(0.075, 6), mainMat, sx, hy + 0.22, hz + 0.06));
        }
        break;
      }

      case 'wolf': {
        const { hy, hz, mainMat } = addQuadrupedBase(0.46, 0.44, 1.25, 0.54, 0.065, 0x7a8085, 0xbec4c7, 0.4, 0.68, 0.26, 0.24, 0.42);
        for (const sx of [-0.09, 0.09]) {
          headGroup!.add(this.mesh(this.cone(0.055, 0.16, 4), mainMat, sx, hy + 0.18, hz + 0.04));
        }
        break;
      }

      case 'deer': {
        const { hy, hz, mainMat } = addQuadrupedBase(0.54, 0.56, 1.48, 0.85, 0.06, 0x8f5d38, 0xd9c2a3, 0.64, 0.42, 0.25, 0.26, 0.44, 0x261e18);
        const antler = this.mat(0xbfa98e);
        for (const sx of [-0.1, 0.1]) {
          headGroup!.add(this.mesh(this.cyl(0.02, 0.03, 0.55, 5), antler, sx * 1.4, hy + 0.34, hz + 0.04, -0.25, 0, sx > 0 ? -0.38 : 0.38));
          headGroup!.add(this.mesh(this.cyl(0.015, 0.02, 0.28, 5), antler, sx * 2.2, hy + 0.46, hz + 0.14, 0.3));
        }
        void mainMat;
        break;
      }

      case 'ibex': {
        const { hy, hz } = addQuadrupedBase(0.48, 0.48, 1.28, 0.64, 0.065, 0x7d6e5d, 0x5c4f41, 0.45, 0.48, 0.24, 0.24, 0.38, 0x24201c);
        const horn = this.mat(0x3a322b);
        for (const sx of [-0.08, 0.08]) {
          headGroup!.add(this.mesh(this.cyl(0.022, 0.045, 0.65, 6), horn, sx * 1.3, hy + 0.32, hz - 0.1, -0.75, 0, sx > 0 ? -0.18 : 0.18));
        }
        break;
      }

      case 'squirrel': {
        const { hy, hz, mainMat } = addQuadrupedBase(0.18, 0.16, 0.34, 0.14, 0.025, 0x994e26, 0xe8cfb5, 0.1, 0.6, 0.12, 0.11, 0.14);
        for (const sx of [-0.04, 0.04]) headGroup!.add(this.mesh(this.cone(0.022, 0.06, 4), mainMat, sx, hy + 0.08, hz));
        // Grande queue en panache relevée
        tail!.add(this.mesh(this.sph(0.14, 7), mainMat, 0, 0.22, -0.1));
        break;
      }

      case 'penguin': {
        locomotion = 'waddle';
        const black = this.mat(0x1b2126);
        const white = this.mat(0xf2f5f7);
        const orange = this.mat(0xe68422);
        full.add(this.mesh(this.cyl(0.2, 0.24, 0.72, 9), black, 0, 0.44, 0));
        full.add(this.mesh(this.cyl(0.17, 0.2, 0.62, 8), white, 0, 0.42, 0.07));
        headGroup = new T.Group();
        headGroup.position.set(0, 0.85, 0.02);
        headGroup.add(this.mesh(this.sph(0.16, 8), black, 0, 0, 0));
        headGroup.add(this.mesh(this.cone(0.045, 0.16, 6), orange, 0, -0.02, 0.18, Math.PI / 2));
        headGroup.add(this.mesh(this.sph(0.025, 5), eyeMat, -0.08, 0.04, 0.12));
        headGroup.add(this.mesh(this.sph(0.025, 5), eyeMat, 0.08, 0.04, 0.12));
        full.add(headGroup);
        for (const sx of [-0.24, 0.24]) {
          const fin = this.mesh(this.box(0.06, 0.38, 0.14), black, sx, 0.45, 0, 0, 0, sx > 0 ? -0.18 : 0.18);
          full.add(fin);
          wings.push(fin);
        }
        for (const sx of [-0.1, 0.1]) {
          const foot = this.mesh(this.box(0.1, 0.05, 0.16), orange, sx, 0.04, 0.06);
          full.add(foot);
          legs.push(foot);
        }
        mid.add(this.mesh(this.cyl(0.22, 0.24, 0.85, 7), black, 0, 0.45, 0));
        break;
      }

      case 'seal': {
        locomotion = 'crawl';
        const coat = this.mat(0x78848c);
        const body = this.mesh(this.cyl(0.24, 0.34, 1.45, 10), coat, 0, 0.28, 0, Math.PI / 2);
        full.add(body);
        headGroup = new T.Group();
        headGroup.position.set(0, 0.38, 0.72);
        headGroup.add(this.mesh(this.sph(0.21, 8), coat, 0, 0, 0.06));
        headGroup.add(this.mesh(this.sph(0.03, 5), eyeMat, -0.1, 0.05, 0.18));
        headGroup.add(this.mesh(this.sph(0.03, 5), eyeMat, 0.1, 0.05, 0.18));
        full.add(headGroup);
        for (const sx of [-0.34, 0.34]) {
          const flip = this.mesh(this.box(0.32, 0.06, 0.24), coat, sx, 0.12, 0.25, 0, sx > 0 ? -0.3 : 0.3);
          full.add(flip);
          wings.push(flip);
        }
        mid.add(this.mesh(this.box(0.55, 0.42, 1.5), coat, 0, 0.26, 0));
        break;
      }

      case 'crocodile': {
        locomotion = 'crawl';
        const scaleMat = this.mat(0x465c36);
        const belly = this.mat(0x949669);
        full.add(this.mesh(this.box(0.58, 0.24, 1.65), scaleMat, 0, 0.22, 0));
        full.add(this.mesh(this.box(0.54, 0.1, 1.55), belly, 0, 0.1, 0));
        headGroup = new T.Group();
        headGroup.position.set(0, 0.22, 0.85);
        headGroup.add(this.mesh(this.box(0.4, 0.2, 0.85), scaleMat, 0, 0, 0.38));
        full.add(headGroup);
        tail = new T.Group();
        tail.position.set(0, 0.2, -0.82);
        tail.add(this.mesh(this.cone(0.2, 1.35, 6), scaleMat, 0, -0.02, -0.65, -Math.PI / 2));
        full.add(tail);
        for (const sz of [0.48, -0.48]) {
          for (const sx of [-0.36, 0.36]) {
            const leg = this.createPivotLeg(sx, 0.22, sz, 0.08, 0.22, scaleMat);
            full.add(leg);
            legs.push(leg);
          }
        }
        mid.add(this.mesh(this.box(0.58, 0.26, 2.8), scaleMat, 0, 0.22, 0));
        break;
      }

      case 'tortoise': {
        locomotion = 'crawl';
        const shell = this.mat(0x634d34);
        const skin = this.mat(0x5d6b47);
        const dome = this.mesh(this.sph(0.55, 10), shell, 0, 0.32, 0);
        dome.scale.set(0.95, 0.65, 1.15);
        full.add(dome);
        headGroup = new T.Group();
        headGroup.position.set(0, 0.28, 0.58);
        headGroup.add(this.mesh(this.cyl(0.08, 0.1, 0.32, 7), skin, 0, 0.04, 0.12, Math.PI / 2.4));
        headGroup.add(this.mesh(this.sph(0.11, 7), skin, 0, 0.12, 0.28));
        full.add(headGroup);
        for (const sz of [0.32, -0.32]) {
          for (const sx of [-0.36, 0.36]) {
            const leg = this.createPivotLeg(sx, 0.28, sz, 0.09, 0.28, skin);
            full.add(leg);
            legs.push(leg);
          }
        }
        mid.add(this.mesh(this.sph(0.55, 6), shell, 0, 0.32, 0));
        break;
      }

      case 'flamingo': {
        locomotion = 'bird_walk';
        const pink = this.mat(0xf27ea3);
        const beakBlack = this.mat(0x22262b);
        const legMat = this.mat(0xe08d99);
        for (const sx of [-0.09, 0.09]) {
          const leg = this.createPivotLeg(sx, 0.72, 0, 0.022, 0.72, legMat);
          full.add(leg);
          legs.push(leg);
        }
        const torso = this.mesh(this.sph(0.24, 9), pink, 0, 0.85, 0);
        torso.scale.set(0.85, 0.85, 1.45);
        full.add(torso);
        headGroup = new T.Group();
        headGroup.position.set(0, 0.92, 0.22);
        headGroup.add(this.mesh(this.cyl(0.032, 0.045, 0.65, 7), pink, 0, 0.32, 0.08, 0.25));
        headGroup.add(this.mesh(this.sph(0.08, 7), pink, 0, 0.65, 0.18));
        headGroup.add(this.mesh(this.cone(0.038, 0.16, 6), beakBlack, 0, 0.58, 0.26, 2.1));
        full.add(headGroup);
        mid.add(this.mesh(this.box(0.32, 1.15, 0.52), pink, 0, 0.75, 0));
        break;
      }

      case 'parrot':
      case 'toucan':
      case 'eagle': {
        locomotion = 'bird_fly';
        const bodyHex = species === 'parrot' ? 0xd93829 : species === 'toucan' ? 0x1a1d21 : 0x5c3e26;
        const wingHex = species === 'parrot' ? 0x2b6ec9 : species === 'toucan' ? 0x262a30 : 0x47301e;
        const beakHex = species === 'parrot' ? 0xf2e3ba : species === 'toucan' ? 0xff7b1c : 0xe3b33d;
        const headHex = species === 'eagle' ? 0xf2f4f7 : species === 'toucan' ? 0xffd038 : bodyHex;
        const bMat = this.mat(bodyHex);
        const wMat = this.mat(wingHex);

        const body = this.mesh(this.sph(0.16, 8), bMat, 0, 0, 0);
        body.scale.set(0.85, 0.85, 1.85);
        full.add(body);
        headGroup = new T.Group();
        headGroup.position.set(0, 0.08, 0.24);
        headGroup.add(this.mesh(this.sph(0.11, 8), this.mat(headHex), 0, 0.04, 0.04));
        const beakLen = species === 'toucan' ? 0.26 : 0.12;
        headGroup.add(this.mesh(this.cone(0.05, beakLen, 6), this.mat(beakHex), 0, 0.02, 0.14 + beakLen * 0.4, Math.PI / 2));
        full.add(headGroup);

        const wingSpan = species === 'eagle' ? 1.15 : 0.52;
        for (const sx of [-1, 1] as const) {
          const wp = new T.Group();
          wp.position.set(sx * 0.12, 0.04, 0.04);
          wp.add(this.mesh(this.box(wingSpan, 0.03, 0.34), wMat, sx * wingSpan * 0.5, 0, -0.04));
          full.add(wp);
          wings.push(wp);
        }
        full.add(this.mesh(this.box(0.14, 0.03, 0.44), bMat, 0, 0, -0.38));
        mid.add(this.mesh(this.box(wingSpan * 1.8, 0.1, 0.45), wMat, 0, 0, 0));
        break;
      }

      case 'duck': {
        locomotion = 'bird_walk';
        const bodyMat = this.mat(0x7d6b58);
        const headMat = this.mat(0x1f6e49);
        const billMat = this.mat(0xe69c24);
        const body = this.mesh(this.sph(0.22, 8), bodyMat, 0, 0.22, 0);
        body.scale.set(0.85, 0.78, 1.4);
        full.add(body);
        headGroup = new T.Group();
        headGroup.position.set(0, 0.34, 0.26);
        headGroup.add(this.mesh(this.sph(0.11, 8), headMat, 0, 0.12, 0.04));
        headGroup.add(this.mesh(this.box(0.08, 0.04, 0.14), billMat, 0, 0.1, 0.16));
        full.add(headGroup);
        mid.add(this.mesh(this.box(0.32, 0.28, 0.55), bodyMat, 0, 0.24, 0));
        break;
      }

      case 'dolphin': {
        locomotion = 'swim';
        const dMat = this.mat(0x4b7799, 0.28, 0.2);
        const bellyMat = this.mat(0xdcebf2, 0.3);
        full.add(this.mesh(this.cyl(0.18, 0.28, 1.8, 10), dMat, 0, 0, 0, Math.PI / 2));
        full.add(this.mesh(this.cyl(0.14, 0.22, 1.5, 8), bellyMat, 0, -0.08, 0, Math.PI / 2));
        full.add(this.mesh(this.cone(0.12, 0.45, 5), dMat, 0, 0.28, -0.05, -0.35)); // aileron dorsal
        full.add(this.mesh(this.cone(0.1, 0.42, 7), dMat, 0, -0.04, 1.05, Math.PI / 2)); // rostre
        tail = new T.Group();
        tail.position.set(0, 0, -0.92);
        tail.add(this.mesh(this.box(0.68, 0.04, 0.28), dMat, 0, 0, -0.14));
        full.add(tail);
        mid.add(this.mesh(this.box(0.45, 0.42, 2.0), dMat, 0, 0, 0));
        break;
      }

      case 'manta_ray': {
        locomotion = 'swim';
        const topMat = this.mat(0x283645, 0.4, 0.15);
        const bellyMat = this.mat(0xdcebf2, 0.45);
        const core = this.mesh(this.sph(0.55, 10), topMat, 0, 0, 0);
        core.scale.set(0.95, 0.22, 1.15);
        full.add(core);
        full.add(this.mesh(this.box(0.85, 0.06, 1.05), bellyMat, 0, -0.08, 0));
        // Lobes céphaliques avant caractéristiques de la raie manta
        for (const sx of [-0.26, 0.26]) {
          full.add(this.mesh(this.cone(0.08, 0.38, 6), topMat, sx, -0.02, 0.72, Math.PI / 2, sx > 0 ? -0.15 : 0.15));
        }
        for (const sx of [-1, 1] as const) {
          const wp = new T.Group();
          wp.position.set(sx * 0.4, 0, 0.05);
          const fin = this.mesh(this.cone(0.65, 1.35, 4), topMat, sx * 0.65, 0, 0, 0, 0, sx > 0 ? -Math.PI / 2 : Math.PI / 2);
          fin.scale.set(0.24, 1, 1);
          wp.add(fin);
          full.add(wp);
          wings.push(wp);
        }
        tail = new T.Group();
        tail.position.set(0, 0, -0.58);
        tail.add(this.mesh(this.cyl(0.01, 0.035, 1.45, 5), topMat, 0, 0, -0.7, Math.PI / 2));
        full.add(tail);
        mid.add(this.mesh(this.box(2.4, 0.12, 1.2), topMat, 0, 0, 0));
        break;
      }

      case 'rhino': {
        // Rhinocéros blanc : silhouette cuirassée massive, double corne nasale, oreilles tubulaires
        const { hy, hz, mainMat } = addQuadrupedBase(1.12, 0.96, 2.25, 0.78, 0.19, 0x6e7378, 0x5c6166, 0.46, 0.95, 0.54, 0.48, 0.76, 0x3b3e42);
        const hornMat = this.mat(0xd8d0bf, 0.52, 0.08);
        // Plaques d'épaule et de croupe façon cuirasse
        const armorFront = this.mesh(this.sph(0.55, 10), this.mat(0x63686d), 0, 1.24, 0.46);
        armorFront.scale.set(1.16, 0.96, 0.75);
        full.add(armorFront);
        // Double corne nasale (grande avant + petite arrière)
        headGroup!.add(this.mesh(this.cone(0.095, 0.68, 8), hornMat, 0, hy + 0.16, hz + 0.66, 0.35));
        headGroup!.add(this.mesh(this.cone(0.068, 0.34, 7), hornMat, 0, hy + 0.12, hz + 0.42, 0.22));
        for (const sx of [-0.22, 0.22]) {
          headGroup!.add(this.mesh(this.cone(0.06, 0.22, 6), mainMat, sx, hy + 0.28, hz + 0.08));
        }
        break;
      }

      case 'hippo': {
        // Hippopotame : corps massif en tonneau, large museau carré, petites oreilles, pattes courtes
        const { hy, hz, mainMat } = addQuadrupedBase(1.18, 0.96, 2.15, 0.52, 0.2, 0x6f6770, 0x8c7b82, 0.34, 1.02, 0.64, 0.52, 0.72, 0x453f47);
        const wideSnout = this.mesh(this.box(0.58, 0.4, 0.46), this.mat(0x7c7079), 0, hy - 0.08, hz + 0.56);
        headGroup!.add(wideSnout);
        for (const sx of [-0.22, 0.22]) {
          headGroup!.add(this.mesh(this.sph(0.065, 6), mainMat, sx, hy + 0.28, hz + 0.1));
        }
        break;
      }

      case 'arctic_fox': {
        // Renard arctique : pelage blanc polaire, oreilles pointues, queue panache épaisse
        const { hy, hz, mainMat } = addQuadrupedBase(0.36, 0.34, 0.92, 0.42, 0.052, 0xf2f7fa, 0xe1ebf0, 0.3, 0.66, 0.22, 0.2, 0.36);
        for (const sx of [-0.085, 0.085]) {
          headGroup!.add(this.mesh(this.cone(0.052, 0.15, 5), mainMat, sx, hy + 0.15, hz + 0.04));
        }
        const plume = this.mesh(this.sph(0.14, 8), mainMat, 0, -0.26, -0.22);
        plume.scale.set(0.85, 0.85, 1.85);
        tail!.add(plume);
        break;
      }

      case 'giant_panda': {
        // Panda géant : robe blanche, oreilles/yeux/épaules/membres noirs distinctifs
        const { hy, hz } = addQuadrupedBase(0.86, 0.82, 1.56, 0.56, 0.15, 0xf2f4f5, 0xe8ecee, 0.36, 0.76, 0.44, 0.42, 0.46);
        const blackMat = this.mat(0x181b1f, 0.85);
        // Bande noire des épaules + oreilles rondes + taches oculaires + pattes noires
        const shoulderBand = this.mesh(this.cyl(0.45, 0.45, 0.34, 10), blackMat, 0, 1.0, 0.32, Math.PI / 2);
        shoulderBand.scale.set(1.0, 1.0, 0.95);
        full.add(shoulderBand);
        for (const leg of legs) {
          leg.traverse((ch) => {
            if (ch instanceof T.Mesh) ch.material = blackMat;
          });
        }
        for (const sx of [-0.18, 0.18]) {
          headGroup!.add(this.mesh(this.sph(0.095, 7), blackMat, sx, hy + 0.24, hz + 0.06));
          headGroup!.add(this.mesh(this.sph(0.08, 7), blackMat, sx * 0.82, hy + 0.07, hz + 0.22));
        }
        break;
      }

      case 'kangaroo': {
        // Kangourou roux : posture bipède inclinée, longues pattes arrière, queue balancier épaisse
        locomotion = 'bird_walk';
        const fur = this.mat(0xb86a3b);
        const belly = this.mat(0xe6cfb5);
        const torso = this.mesh(this.sph(0.42, 10), fur, 0, 0.92, -0.05, 0.32);
        torso.scale.set(0.75, 1.32, 0.85);
        full.add(torso);
        const chest = this.mesh(this.sph(0.32, 8), belly, 0, 0.88, 0.16, 0.25);
        chest.scale.set(0.65, 1.1, 0.65);
        full.add(chest);
        // Grandes pattes arrière + pieds allongés
        for (const sx of [-0.22, 0.22]) {
          const leg = this.createPivotLeg(sx, 0.72, -0.04, 0.085, 0.72, fur);
          leg.add(this.mesh(this.box(0.12, 0.07, 0.44), fur, 0, -0.68, 0.16));
          full.add(leg);
          legs.push(leg);
        }
        // Petits bras avant repliés
        for (const sx of [-0.24, 0.24]) {
          full.add(this.mesh(this.cyl(0.045, 0.035, 0.36, 6), fur, sx, 1.12, 0.24, 0.85));
        }
        headGroup = new T.Group();
        headGroup.position.set(0, 1.38, 0.12);
        headGroup.add(this.mesh(this.cyl(0.09, 0.14, 0.36, 8), fur, 0, 0.16, 0.06, 0.2));
        headGroup.add(this.mesh(this.sph(0.14, 8), fur, 0, 0.36, 0.14));
        headGroup.add(this.mesh(this.box(0.12, 0.1, 0.22), belly, 0, 0.32, 0.28));
        for (const sx of [-0.08, 0.08]) {
          headGroup.add(this.mesh(this.cone(0.045, 0.26, 6), fur, sx, 0.54, 0.12, -0.1, 0, sx > 0 ? -0.2 : 0.2));
          headGroup.add(this.mesh(this.sph(0.025, 5), eyeMat, sx * 1.15, 0.39, 0.22));
        }
        full.add(headGroup);
        tail = new T.Group();
        tail.position.set(0, 0.58, -0.28);
        tail.add(this.mesh(this.cone(0.11, 1.22, 8), fur, 0, -0.24, -0.52, -1.15));
        full.add(tail);
        mid.add(this.mesh(this.box(0.55, 1.45, 0.9), fur, 0, 0.82, 0));
        break;
      }

      case 'gorilla': {
        // Gorille dos argenté : épaules larges, dos argenté, bras longs puissants, arcade marquée
        const darkFur = this.mat(0x232528, 0.88);
        const silverBack = this.mat(0xa8b0b8, 0.84);
        const faceMat = this.mat(0x302e30, 0.72);
        const torso = this.mesh(this.sph(0.52, 10), darkFur, 0, 0.96, 0.04, 0.45);
        torso.scale.set(1.05, 1.18, 0.95);
        full.add(torso);
        const saddle = this.mesh(this.sph(0.44, 9), silverBack, 0, 1.02, -0.18, 0.45);
        saddle.scale.set(0.92, 0.86, 0.65);
        full.add(saddle);
        // Bras longs porteurs (avant) + jambes courtes (arrière)
        for (const sx of [-0.46, 0.46]) {
          const arm = this.createPivotLeg(sx, 1.18, 0.34, 0.135, 1.16, darkFur);
          full.add(arm);
          legs.push(arm);
        }
        for (const sx of [-0.32, 0.32]) {
          const leg = this.createPivotLeg(sx, 0.68, -0.34, 0.13, 0.68, darkFur);
          full.add(leg);
          legs.push(leg);
        }
        headGroup = new T.Group();
        headGroup.position.set(0, 1.38, 0.36);
        headGroup.add(this.mesh(this.sph(0.24, 9), darkFur, 0, 0.08, 0.04));
        headGroup.add(this.mesh(this.box(0.26, 0.18, 0.2), faceMat, 0, 0.02, 0.18));
        headGroup.add(this.mesh(this.box(0.28, 0.07, 0.14), darkFur, 0, 0.14, 0.18));
        for (const sx of [-0.08, 0.08]) {
          headGroup.add(this.mesh(this.sph(0.028, 6), eyeMat, sx, 0.08, 0.26));
        }
        full.add(headGroup);
        mid.add(this.mesh(this.box(0.95, 1.35, 1.05), darkFur, 0, 0.82, 0));
        break;
      }

      case 'hammerhead_shark': {
        // Requin-marteau : tête céphalofoil en T, haute nageoire dorsale, nageoire caudale asymétrique
        locomotion = 'swim';
        const topMat = this.mat(0x4c5d6b, 0.32, 0.18);
        const bellyMat = this.mat(0xdce4ea, 0.35);
        full.add(this.mesh(this.cyl(0.18, 0.32, 2.25, 10), topMat, 0, 0, 0, Math.PI / 2));
        full.add(this.mesh(this.cyl(0.15, 0.25, 1.85, 8), bellyMat, 0, -0.09, 0.04, Math.PI / 2));
        // Tête en marteau (céphalofoil) + yeux aux extrémités
        full.add(this.mesh(this.box(1.12, 0.14, 0.28), topMat, 0, -0.02, 1.12));
        for (const sx of [-0.55, 0.55]) {
          full.add(this.mesh(this.sph(0.045, 6), eyeMat, sx, -0.01, 1.15));
        }
        // Grande nageoire dorsale + nageoires pectorales
        full.add(this.mesh(this.cone(0.16, 0.72, 5), topMat, 0, 0.42, 0.08, -0.35));
        for (const sx of [-1, 1] as const) {
          const wp = new T.Group();
          wp.position.set(sx * 0.26, -0.08, 0.32);
          const fin = this.mesh(this.cone(0.18, 0.74, 4), topMat, sx * 0.34, -0.04, -0.08, 0, 0, sx > 0 ? -1.35 : 1.35);
          fin.scale.set(0.32, 1, 1);
          wp.add(fin);
          full.add(wp);
          wings.push(wp);
        }
        tail = new T.Group();
        tail.position.set(0, 0, -1.12);
        tail.add(this.mesh(this.cone(0.14, 0.78, 5), topMat, 0, 0.22, -0.26, -0.92));
        tail.add(this.mesh(this.cone(0.1, 0.42, 5), topMat, 0, -0.14, -0.2, 1.05));
        full.add(tail);
        mid.add(this.mesh(this.box(0.8, 0.55, 2.6), topMat, 0, 0, 0));
        break;
      }

      case 'sea_turtle': {
        // Tortue marine : carapace hydrodynamique vert olive, longues nageoires avant battantes
        locomotion = 'swim';
        const shellMat = this.mat(0x3c6946, 0.42, 0.12);
        const rimMat = this.mat(0x7d8a58, 0.5);
        const skinMat = this.mat(0x52754f, 0.48);
        const dome = this.mesh(this.sph(0.58, 10), shellMat, 0, 0.06, 0);
        dome.scale.set(0.95, 0.36, 1.22);
        full.add(dome);
        const rim = this.mesh(this.cyl(0.56, 0.58, 0.08, 10), rimMat, 0, -0.02, 0);
        rim.scale.set(0.96, 1, 1.24);
        full.add(rim);
        headGroup = new T.Group();
        headGroup.position.set(0, 0, 0.7);
        headGroup.add(this.mesh(this.sph(0.14, 8), skinMat, 0, 0.02, 0.12));
        headGroup.add(this.mesh(this.sph(0.028, 5), eyeMat, -0.09, 0.05, 0.2));
        headGroup.add(this.mesh(this.sph(0.028, 5), eyeMat, 0.09, 0.05, 0.2));
        full.add(headGroup);
        for (const sx of [-1, 1] as const) {
          const wp = new T.Group();
          wp.position.set(sx * 0.45, -0.02, 0.28);
          wp.add(this.mesh(this.box(0.72, 0.05, 0.24), skinMat, sx * 0.36, 0, -0.08, 0, sx > 0 ? -0.25 : 0.25));
          full.add(wp);
          wings.push(wp);
          full.add(this.mesh(this.box(0.28, 0.04, 0.2), skinMat, sx * 0.34, -0.04, -0.58, 0, sx > 0 ? 0.35 : -0.35));
        }
        mid.add(this.mesh(this.box(1.4, 0.28, 1.35), shellMat, 0, 0, 0));
        break;
      }
    }

    root.add(full);
    root.add(mid);
    mid.visible = false;
    return { root, full, mid, legs, wings, headGroup, tail, locomotion };
  }

  dispose(): void {
    for (const g of this.geos.values()) g.dispose();
    for (const m of this.mats.values()) m.dispose();
  }
}
