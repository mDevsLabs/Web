/**
 * ============================================================================
 * BANCS DE POISSONS 3D ANIMÉS EN SHADER GPU & MINI-JEU DE PÊCHE [E]
 * ============================================================================
 */

import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Game } from '../game.ts';
import { clamp, seeded } from '../math.ts';
import type { Vec3 } from '../types.ts';
import { getBiomeLayouts, type PierSpec } from './biome-layouts.ts';
import { FOREST_STREAM_WATER_Y, forestStreamCenterX, LAKE_WATER_Y, terrainHeightAt, ZOO_POOL_WATER_Y, ZOO_WATER_POOLS } from './terrain.ts';

interface FishSpeciesDef {
  name: string;
  minCm: number;
  maxCm: number;
  rewardBw: number;
  color: number;
}

const CATCHABLE_SPECIES: readonly FishSpeciesDef[] = [
  { name: 'Perche Boréale', minCm: 22, maxCm: 38, rewardBw: 25, color: 0x769e54 },
  { name: 'Truite Arc-en-Ciel', minCm: 34, maxCm: 58, rewardBw: 45, color: 0xe394a6 },
  { name: 'Brochet du Lac', minCm: 62, maxCm: 108, rewardBw: 75, color: 0x5c8549 },
  { name: 'Carpe Koï Dorée', minCm: 40, maxCm: 72, rewardBw: 65, color: 0xf48c25 },
  { name: 'Saumon Royal', minCm: 74, maxCm: 120, rewardBw: 120, color: 0x91b4c9 },
];

interface FishInstanceState {
  cx: number;
  cz: number;
  waterY: number;
  depthOffset: number;
  orbitR: number;
  speed: number;
  phase: number;
  scale: number;
  color: number;
}

export interface FishingState {
  pier: PierSpec;
  phase: 'waiting' | 'bite';
  waitRemaining: number;
  biteWindow: number;
  bobberPos: Vec3;
}

export interface FishPrompt {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
}

const FISH_UNIFORMS = {
  uTime: { value: 0 },
};

function buildFishGeometry(): T.BufferGeometry {
  const parts: T.BufferGeometry[] = [];
  const paint = (g: T.BufferGeometry, topHex: number, bellyHex: number) => {
    const out = g.index ? g.toNonIndexed() : g;
    if (out !== g) g.dispose();
    const pos = out.attributes.position as T.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    const tc = new T.Color(topHex);
    const bc = new T.Color(bellyHex);
    for (let i = 0; i < pos.count; i++) {
      const py = pos.getY(i);
      const t = clamp(py * 2.8 + 0.5, 0, 1);
      const c = bc.clone().lerp(tc, t);
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }
    out.setAttribute('color', new T.BufferAttribute(cols, 3));
    return out;
  };

  // Corps fuselé orienté axe +Z (tête en +Z, queue en -Z)
  const body = new T.SphereGeometry(0.14, 10, 8);
  body.scale(0.68, 1.0, 2.55);
  parts.push(paint(body, 0x7094b8, 0xe8eff2));

  // Queue fourchue (oscille le plus dans le vertex shader grâce à position.z < -0.25)
  const tail = new T.BoxGeometry(0.03, 0.24, 0.22);
  tail.rotateX(0.3);
  tail.translate(0, 0.02, -0.4);
  parts.push(paint(tail, 0xd8a864, 0xb88648));

  // Nageoire dorsale + pectorales
  const dorsal = new T.BoxGeometry(0.028, 0.14, 0.22);
  dorsal.rotateX(-0.25);
  dorsal.translate(0, 0.16, -0.02);
  parts.push(paint(dorsal, 0x9cb4c9, 0x7094b8));

  for (const sx of [-0.09, 0.09]) {
    const pec = new T.BoxGeometry(0.14, 0.02, 0.11);
    pec.rotateY(sx > 0 ? -0.45 : 0.45);
    pec.translate(sx, -0.04, 0.08);
    parts.push(paint(pec, 0xc9dbe6, 0x9bb2c4));
  }

  const merged = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return merged;
}

export class FishSystem {
  readonly root = new T.Group();
  private readonly fishes: FishInstanceState[] = [];
  private readonly fishMesh: T.InstancedMesh;
  private readonly fishGeo: T.BufferGeometry;
  private readonly fishMat: T.MeshStandardMaterial;
  private readonly dummy = new T.Object3D();

  // Équipement visuel de pêche du joueur
  private readonly fishingGroup = new T.Group();
  private readonly bobberMesh: T.Mesh;
  private readonly rodMesh: T.Mesh;
  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];

  private fishing: FishingState | null = null;
  private fishUpdateAccum = 0.04;
  totalCaught = 0;

  constructor(private readonly game: Game) {
    this.root.name = 'aquatic-fish-schools';

    const layout = getBiomeLayouts();
    const rand = seeded(6007);

    // 1. Bancs autour des 5 pontons & du Lac Boréal (~190 poissons)
    const lakeAnchors: { x: number; z: number; waterY: number; count: number; r: number }[] = [
      ...layout.piers.map((p) => ({ x: p.x, z: p.zEnd - 12, waterY: LAKE_WATER_Y, count: 22, r: 16 })),
      { x: -120, z: -610, waterY: LAKE_WATER_Y, count: 18, r: 24 },
      { x: 110, z: -618, waterY: LAKE_WATER_Y, count: 18, r: 24 },
      { x: -290, z: -650, waterY: LAKE_WATER_Y, count: 16, r: 22 },
      { x: 280, z: -640, waterY: LAKE_WATER_Y, count: 16, r: 22 },
      // Ruisseau d'Émeraude (Forêt Est)
      { x: forestStreamCenterX(-180), z: -180, waterY: FOREST_STREAM_WATER_Y, count: 10, r: 5.5 },
      { x: forestStreamCenterX(35), z: 35, waterY: FOREST_STREAM_WATER_Y, count: 10, r: 5.5 },
      { x: forestStreamCenterX(185), z: 185, waterY: FOREST_STREAM_WATER_Y, count: 10, r: 5.5 },
      // Lagon & Banquise du Bio-Zoo Sud
      { x: ZOO_WATER_POOLS[3].x, z: ZOO_WATER_POOLS[3].z, waterY: ZOO_POOL_WATER_Y, count: 28, r: 28 },
    ];

    const fishColors = [0x9eb8cc, 0xf2a141, 0x6ea662, 0xe87b5e, 0x73c2d9, 0xd8c370];
    for (const anchor of lakeAnchors) {
      for (let i = 0; i < anchor.count; i++) {
        this.fishes.push({
          cx: anchor.x + (rand() - 0.5) * anchor.r * 0.45,
          cz: anchor.z + (rand() - 0.5) * anchor.r * 0.45,
          waterY: anchor.waterY,
          depthOffset: 0.25 + rand() * 0.95,
          orbitR: Math.max(2.5, anchor.r * (0.28 + rand() * 0.72)),
          speed: (0.45 + rand() * 0.65) * (rand() < 0.5 ? 1 : -1),
          phase: rand() * Math.PI * 2,
          scale: 0.68 + rand() * 0.95,
          color: fishColors[Math.floor(rand() * fishColors.length)],
        });
      }
    }

    this.fishGeo = buildFishGeometry();
    this.fishMat = new T.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.25,
      metalness: 0.25,
      vertexColors: true,
    });
    // Ondulation fluide en vertex shader : la queue (-Z) nage naturellement sans CPU
    this.fishMat.onBeforeCompile = (shader) => {
      shader.uniforms.uFishTime = FISH_UNIFORMS.uTime;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uFishTime;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
float swimFlex = smoothstep(0.15, -0.5, position.z);
float instPhase = 0.0;
#ifdef USE_INSTANCING
instPhase = instanceMatrix[3][0] * 0.37 + instanceMatrix[3][2] * 0.29;
#endif
transformed.x += sin(uFishTime * 9.5 + instPhase - position.z * 5.0) * 0.14 * swimFlex;`
        );
    };
    this.fishMat.customProgramCacheKey = () => 'fish-swim-v1';

    this.fishMesh = new T.InstancedMesh(this.fishGeo, this.fishMat, this.fishes.length);
    this.fishMesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.fishMesh.frustumCulled = false;
    const c = new T.Color();
    for (let i = 0; i < this.fishes.length; i++) {
      c.setHex(this.fishes[i].color);
      this.fishMesh.setColorAt(i, c);
    }
    this.root.add(this.fishMesh);

    // 2. Canne à pêche & flotteur rouge/blanc pour la pêche au ponton
    const rodGeo = new T.CylinderGeometry(0.012, 0.03, 3.2, 6);
    rodGeo.rotateX(Math.PI * 0.34);
    this.ownedGeos.push(rodGeo);
    const rodMat = new T.MeshStandardMaterial({ color: 0x3b2d22, roughness: 0.6 });
    this.ownedMats.push(rodMat);
    this.rodMesh = new T.Mesh(rodGeo, rodMat);
    this.fishingGroup.add(this.rodMesh);

    const bobGeo = new T.SphereGeometry(0.11, 10, 8);
    this.ownedGeos.push(bobGeo);
    const bobMat = new T.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xff5a45, emissiveIntensity: 0.7 });
    this.ownedMats.push(bobMat);
    this.bobberMesh = new T.Mesh(bobGeo, bobMat);
    this.fishingGroup.add(this.bobberMesh);
    this.fishingGroup.visible = false;
    this.root.add(this.fishingGroup);
  }

  get isFishing(): boolean {
    return this.fishing !== null;
  }

  get fishingPhase(): 'waiting' | 'bite' | null {
    return this.fishing?.phase ?? null;
  }

  /** Annule immédiatement la session de pêche active (téléportation, sortie forcée, reset). */
  cancelFishing(): void {
    if (!this.fishing) return;
    this.fishing = null;
    this.fishingGroup.visible = false;
  }

  nearestPrompt(pos: Vec3): FishPrompt | null {
    if (this.fishing) {
      return {
        id: 'fish-reel',
        label:
          this.fishing.phase === 'bite'
            ? 'ÇA MORD ! FERRER LE POISSON !'
            : 'RANGER LA CANNE À PÊCHE',
        x: pos.x,
        y: pos.y,
        z: pos.z,
      };
    }

    for (const pier of getBiomeLayouts().piers) {
      const s = pier.fishSpot;
      if (Math.hypot(pos.x - s.x, pos.z - s.z) < 4.5 && Math.abs(pos.y - s.y) < 2.2) {
        return {
          id: `fish-${pier.id}`,
          label: `PÊCHER DEPUIS LE ${pier.name}`,
          x: s.x,
          y: s.y,
          z: s.z,
        };
      }
    }
    return null;
  }

  toggleInteract(): boolean {
    const p = this.game.player;
    if (this.fishing) {
      if (this.fishing.phase === 'bite') {
        const sp = CATCHABLE_SPECIES[Math.floor(Math.random() * CATCHABLE_SPECIES.length)];
        const cm = Math.round(sp.minCm + Math.random() * (sp.maxCm - sp.minCm));
        this.totalCaught++;
        this.game.effects.puff(this.fishing.bobberPos, 5, 0.7, 1.1, 0xbbeeff);
        this.game.audio.footstep(true, 'water');
        this.game.blackworld?.grantReward(sp.rewardBw, `${sp.name} (${cm} cm) pêchée puis relâchée !`);
      } else {
        this.game.hooks.event('notice', { text: 'Ligne remontée.' });
      }
      this.fishing = null;
      this.fishingGroup.visible = false;
      return true;
    }

    const prompt = this.nearestPrompt(p);
    if (!prompt) return false;
    const pier = getBiomeLayouts().piers.find((item) => `fish-${item.id}` === prompt.id);
    if (!pier) return false;

    const dirX = -Math.sin(p.yaw);
    const dirZ = -Math.cos(p.yaw);
    const bobberPos: Vec3 = {
      x: p.x + dirX * 5.2,
      y: LAKE_WATER_Y + 0.04,
      z: p.z + dirZ * 5.2,
    };
    this.fishing = {
      pier,
      phase: 'waiting',
      waitRemaining: 2.5 + Math.random() * 3.5,
      biteWindow: 2.6,
      bobberPos,
    };
    this.fishingGroup.visible = true;
    this.game.audio.footstep(false, 'water');
    this.game.effects.puff(bobberPos, 3, 0.45, 0.6, 0xdff5ff);
    this.game.hooks.event('notice', { text: 'Ligne lancée dans le Lac Boréal — surveillez le flotteur…' });
    return true;
  }

  update(dt: number): void {
    const g = this.game;
    const p = g.player;
    const t = g.time;

    // 1. Animation fluide des poissons : gating par zone aquatique (lac Nord, ruisseau Est, lagon Zoo Sud)
    //    et rafraîchissement des matrices d'instance bridé à ~25 Hz (l'ondulation reste à 60 Hz côté shader GPU).
    const nearWater = p.z < -420 || p.x > 460 || p.z > 500;
    this.fishMesh.visible = nearWater;
    if (nearWater) {
      FISH_UNIFORMS.uTime.value = t;
      this.fishUpdateAccum += dt;
      if (this.fishUpdateAccum >= 0.04) {
        this.fishUpdateAccum = 0;
        for (let i = 0; i < this.fishes.length; i++) {
          const f = this.fishes[i];
          const ang = f.phase + t * (f.speed / Math.max(2, f.orbitR * 0.28));
          const x = f.cx + Math.cos(ang) * f.orbitR;
          const z = f.cz + Math.sin(ang) * f.orbitR * 0.72;
          const dx = -Math.sin(ang) * f.speed;
          const dz = Math.cos(ang) * f.speed * 0.72;
          const yaw = Math.atan2(dx, dz);
          const groundY = terrainHeightAt(x, z);
          const y = Math.max(groundY + 0.2, f.waterY - f.depthOffset + Math.sin(t * 1.4 + f.phase) * 0.12);

          this.dummy.position.set(x, y, z);
          this.dummy.rotation.set(0, yaw, 0);
          this.dummy.scale.setScalar(f.scale);
          this.dummy.updateMatrix();
          this.fishMesh.setMatrixAt(i, this.dummy.matrix);
        }
        this.fishMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // 2. Mini-jeu de pêche au ponton
    if (this.fishing) {
      const f = this.fishing;
      const p = g.player;
      if (Math.hypot(p.x - f.pier.fishSpot.x, p.z - f.pier.fishSpot.z) > 7.5) {
        this.fishing = null;
        this.fishingGroup.visible = false;
        return;
      }

      const dirX = -Math.sin(p.yaw);
      const dirZ = -Math.cos(p.yaw);
      this.rodMesh.position.set(p.x + dirX * 1.15, p.y + 1.35, p.z + dirZ * 1.15);
      this.rodMesh.rotation.set(0, p.yaw, 0);

      if (f.phase === 'waiting') {
        f.waitRemaining -= dt;
        const bobY = LAKE_WATER_Y + 0.05 + Math.sin(t * 2.5) * 0.03;
        this.bobberMesh.position.set(f.bobberPos.x, bobY, f.bobberPos.z);
        if (f.waitRemaining <= 0) {
          f.phase = 'bite';
          g.audio.tone(860, 0.14, 'triangle', 0.14);
          g.effects.puff(f.bobberPos, 4, 0.5, 0.75, 0xffffff);
          g.hooks.event('notice', { text: 'ÇA MORD ! Appuyez vite sur [E] pour ferrer !' });
        }
      } else {
        f.biteWindow -= dt;
        this.bobberMesh.position.set(
          f.bobberPos.x + Math.sin(t * 18) * 0.12,
          LAKE_WATER_Y - 0.08 + Math.sin(t * 24) * 0.08,
          f.bobberPos.z + Math.cos(t * 16) * 0.12
        );
        if (f.biteWindow <= 0) {
          f.phase = 'waiting';
          f.waitRemaining = 3.0 + Math.random() * 3.0;
          f.biteWindow = 2.6;
          g.hooks.event('notice', { text: 'Le poisson s’est décroché… attendez la prochaine touche.' });
        }
      }
    }
  }

  dispose(): void {
    this.fishGeo.dispose();
    this.fishMat.dispose();
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
  }
}
