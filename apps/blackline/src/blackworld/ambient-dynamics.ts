/**
 * ============================================================================
 * DYNAMIQUE ENVIRONNEMENTALE : FONTAINES ANIMÉES, CARILLONS & MICRO-PHYSIQUE
 * ============================================================================
 *
 * Anime à faible coût GPU (InstancedMesh partagés) :
 *  - Jets d'eau paraboliques, gouttelettes et rides concentriques des fontaines/bassins ;
 *  - Tubes oscillants des carillons éoliens pilotés par le champ de vent léger ;
 *  - Accessoires légers physiques (petits pots en terre cuite, lanternes posées, cônes)
 *    réagissant aux bousculades en sprint, tirs proches et explosions.
 */

import * as T from 'three';
import { clamp, raySphere } from '../math.ts';
import { nearBoxes } from '../spatial.ts';
import type { Box, Vec3 } from '../types.ts';
import type {
  GardenAccessoryPlacement,
  MovableMicroPropSpec,
  WaterFeaturePlacement,
} from './landscape-layout.ts';
import {
  applyPropImpulse,
  createDynamicPropBody,
  impulsePropsNear,
  pendulumSway,
  stepDynamicProp,
  type DynamicPropBody,
  type WindSample,
} from './wind-physics.ts';

interface ChimeRig {
  x: number;
  y: number;
  z: number;
  group: T.Group;
}

const DROPLETS_PER_FOUNTAIN = 14;
const MAX_ACTIVE_FOUNTAINS = 26;

export class AmbientDynamicsSystem {
  readonly root = new T.Group();
  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];

  private readonly waterFeatures: readonly WaterFeaturePlacement[];
  private readonly staticProps: Box[];
  private readonly dropletMesh: T.InstancedMesh;
  private readonly rippleMesh: T.InstancedMesh;
  private readonly chimes: ChimeRig[] = [];

  private readonly bodies: DynamicPropBody[] = [];
  private readonly potBodies: DynamicPropBody[] = [];
  private readonly lanternBodies: DynamicPropBody[] = [];
  private readonly coneBodies: DynamicPropBody[] = [];
  private readonly potInst: T.InstancedMesh | null = null;
  private readonly lanternInst: T.InstancedMesh | null = null;
  private readonly coneInst: T.InstancedMesh | null = null;

  private readonly dummy = new T.Object3D();
  private readonly mat4 = new T.Matrix4();
  private readonly zeroMat = new T.Matrix4().makeScale(0, 0, 0);
  private readonly brokenBodies = new Map<DynamicPropBody, { at: number; homeX: number; homeY: number; homeZ: number }>();
  private time = 0;

  constructor(
    waterFeatures: readonly WaterFeaturePlacement[],
    accessories: readonly GardenAccessoryPlacement[],
    movableProps: readonly MovableMicroPropSpec[],
    staticProps: Box[] = []
  ) {
    this.waterFeatures = waterFeatures;
    this.staticProps = staticProps;

    // 1. Gouttelettes paraboliques de fontaines (1 seul InstancedMesh pour toute la ville)
    const dropGeo = new T.SphereGeometry(0.06, 6, 5);
    const dropMat = new T.MeshStandardMaterial({
      color: 0xdff7ff,
      emissive: 0x7ad9f0,
      emissiveIntensity: 0.45,
      roughness: 0.12,
      metalness: 0.05,
      transparent: true,
      opacity: 0.86,
    });
    this.ownedGeos.push(dropGeo);
    this.ownedMats.push(dropMat);
    this.dropletMesh = new T.InstancedMesh(dropGeo, dropMat, MAX_ACTIVE_FOUNTAINS * DROPLETS_PER_FOUNTAIN);
    this.dropletMesh.frustumCulled = false;
    this.dropletMesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.root.add(this.dropletMesh);

    // 2. Rides concentriques animées à la surface des bassins (1 seul InstancedMesh)
    const rippleGeo = new T.RingGeometry(0.32, 0.42, 18);
    rippleGeo.rotateX(-Math.PI / 2);
    const rippleMat = new T.MeshBasicMaterial({
      color: 0xe6fbff,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      side: T.DoubleSide,
    });
    this.ownedGeos.push(rippleGeo);
    this.ownedMats.push(rippleMat);
    this.rippleMesh = new T.InstancedMesh(rippleGeo, rippleMat, MAX_ACTIVE_FOUNTAINS * 2);
    this.rippleMesh.frustumCulled = false;
    this.rippleMesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.root.add(this.rippleMesh);

    // 3. Tubes oscillants des carillons éoliens (groupes légers animés au vent)
    const tubeGeo = new T.CylinderGeometry(0.014, 0.014, 0.54, 6);
    const tubeMat = new T.MeshStandardMaterial({ color: 0xd6c79c, roughness: 0.24, metalness: 0.84 });
    this.ownedGeos.push(tubeGeo);
    this.ownedMats.push(tubeMat);
    for (const acc of accessories) {
      if (acc.kind !== 'wind_chime') continue;
      const g = new T.Group();
      g.position.set(acc.x, acc.h - 0.16, acc.z + 0.44);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const tube = new T.Mesh(tubeGeo, tubeMat);
        tube.position.set(Math.cos(a) * 0.075, -0.28 - (i % 2) * 0.06, Math.sin(a) * 0.075);
        tube.scale.y = 0.82 + (i % 3) * 0.18;
        g.add(tube);
      }
      this.chimes.push({ x: acc.x, y: acc.h - 0.16, z: acc.z + 0.44, group: g });
      this.root.add(g);
    }

    // 4. Micro-accessoires physiques mobiles (petits pots terre cuite, lanternes posées, cônes)
    for (const spec of movableProps) {
      const body = createDynamicPropBody(spec.id, spec.kind, spec.x, spec.y, spec.z);
      this.bodies.push(body);
      if (spec.kind === 'small_pot') this.potBodies.push(body);
      else if (spec.kind === 'lantern_ground') this.lanternBodies.push(body);
      else this.coneBodies.push(body);
    }

    if (this.potBodies.length > 0) {
      const potGeo = new T.CylinderGeometry(0.21, 0.14, 0.34, 10);
      potGeo.translate(0, 0.17, 0);
      const potMat = new T.MeshStandardMaterial({ color: 0xc26641, roughness: 0.82, metalness: 0.04 });
      this.ownedGeos.push(potGeo);
      this.ownedMats.push(potMat);
      this.potInst = new T.InstancedMesh(potGeo, potMat, this.potBodies.length);
      this.potInst.castShadow = true;
      this.potInst.receiveShadow = true;
      this.syncInstancedBodies(this.potInst, this.potBodies);
      this.root.add(this.potInst);
    }

    if (this.lanternBodies.length > 0) {
      const lanGeo = new T.BoxGeometry(0.2, 0.3, 0.2);
      lanGeo.translate(0, 0.15, 0);
      const lanMat = new T.MeshStandardMaterial({
        color: 0xffe8bf,
        emissive: 0xffa642,
        emissiveIntensity: 1.4,
        roughness: 0.3,
        metalness: 0.15,
      });
      this.ownedGeos.push(lanGeo);
      this.ownedMats.push(lanMat);
      this.lanternInst = new T.InstancedMesh(lanGeo, lanMat, this.lanternBodies.length);
      this.lanternInst.castShadow = true;
      this.syncInstancedBodies(this.lanternInst, this.lanternBodies);
      this.root.add(this.lanternInst);
    }

    if (this.coneBodies.length > 0) {
      const coneGeo = new T.ConeGeometry(0.22, 0.62, 8);
      coneGeo.translate(0, 0.31, 0);
      const coneMat = new T.MeshStandardMaterial({ color: 0xee6c21, roughness: 0.62, metalness: 0.06 });
      this.ownedGeos.push(coneGeo);
      this.ownedMats.push(coneMat);
      this.coneInst = new T.InstancedMesh(coneGeo, coneMat, this.coneBodies.length);
      this.coneInst.castShadow = true;
      this.syncInstancedBodies(this.coneInst, this.coneBodies);
      this.root.add(this.coneInst);
    }
  }

  private syncInstancedBodies(mesh: T.InstancedMesh | null, list: readonly DynamicPropBody[]): void {
    if (!mesh) return;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (this.brokenBodies.has(b)) {
        mesh.setMatrixAt(i, this.zeroMat);
        continue;
      }
      this.dummy.position.set(b.x, b.y, b.z);
      this.dummy.rotation.set(b.rx, 0, b.rz);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** Applique une impulsion physique (tir, explosion) sur les accessoires mobiles proches. */
  impulseAt(origin: Vec3, radius: number, force: number): number {
    return impulsePropsNear(this.bodies, origin, radius, force, this.time);
  }

  /** Teste un tir direct contre les micro-accessoires (pots terre cuite, lanternes, cônes). */
  raycastAndHit(
    origin: Vec3,
    dir: Vec3,
    maxDist: number,
    effects?: {
      impact(pos: Vec3, body?: boolean, normal?: Vec3, metal?: boolean, kind?: 'terracotta' | 'glass' | 'plastic'): void;
      shatterBurst?(pos: Vec3, dir: Vec3, kind?: 'terracotta' | 'glass' | 'plastic'): void;
    },
    audio?: { shatterCeramic?(d?: number): void; shatterGlass?(d?: number): void },
    playerPos?: Vec3
  ): { dist: number; point: Vec3 } | null {
    let best: DynamicPropBody | null = null;
    let bestDist = maxDist;
    for (const b of this.bodies) {
      if (this.brokenBodies.has(b)) continue;
      if (Math.hypot(b.x - origin.x, b.z - origin.z) > maxDist + 1) continue;
      const center = { x: b.x, y: b.y + (b.kind === 'cone' ? 0.3 : 0.16), z: b.z };
      const hit = raySphere(origin, dir, center, b.radius + 0.14);
      if (hit !== null && hit > 0 && hit < bestDist) {
        bestDist = hit;
        best = b;
      }
    }
    if (!best) return null;
    const pt: Vec3 = {
      x: origin.x + dir.x * bestDist,
      y: origin.y + dir.y * bestDist,
      z: origin.z + dir.z * bestDist,
    };
    const dist = playerPos ? Math.hypot(pt.x - playerPos.x, pt.z - playerPos.z) : bestDist;
    if (best.kind === 'small_pot' || best.kind === 'lantern_ground') {
      this.brokenBodies.set(best, { at: this.time, homeX: best.x, homeY: best.y, homeZ: best.z });
      if (best.kind === 'small_pot') {
        effects?.shatterBurst ? effects.shatterBurst(pt, dir, 'terracotta') : effects?.impact(pt, false, undefined, false, 'terracotta');
        audio?.shatterCeramic?.(dist);
        this.syncInstancedBodies(this.potInst, this.potBodies);
      } else {
        effects?.shatterBurst ? effects.shatterBurst(pt, dir, 'glass') : effects?.impact(pt, false, undefined, false, 'glass');
        audio?.shatterGlass?.(dist);
        this.syncInstancedBodies(this.lanternInst, this.lanternBodies);
      }
    } else {
      applyPropImpulse(best, dir.x * 8.5, 4.2, dir.z * 8.5, this.time);
      effects?.impact(pt, false, { x: -dir.x, y: -dir.y, z: -dir.z }, false, 'plastic');
      this.syncInstancedBodies(this.coneInst, this.coneBodies);
    }
    return { dist: bestDist, point: pt };
  }

  /** Calcule la proximité sonore des fontaines et carillons autour du joueur (0..1). */
  sampleSoundProximity(playerPos: Vec3): { fountainProximity: number; chimeProximity: number } {
    let bestWater = Infinity;
    for (const wf of this.waterFeatures) {
      const d = Math.hypot(wf.x - playerPos.x, wf.z - playerPos.z);
      if (d < bestWater) bestWater = d;
    }
    let bestChime = Infinity;
    for (const ch of this.chimes) {
      const d = Math.hypot(ch.x - playerPos.x, ch.z - playerPos.z);
      if (d < bestChime) bestChime = d;
    }
    const fountainProximity = bestWater < 22 ? clamp(1 - bestWater / 22, 0, 1) : 0;
    const chimeProximity = bestChime < 18 ? clamp(1 - bestChime / 18, 0, 1) : 0;
    return { fountainProximity, chimeProximity };
  }

  update(dt: number, playerPos: Vec3, wind: WindSample, eveningFactor: number): void {
    this.time += dt;

    // 1. Animation des jets d'eau & rides des fontaines visibles (< 120 m)
    let fSlot = 0;
    for (let fi = 0; fi < this.waterFeatures.length && fSlot < MAX_ACTIVE_FOUNTAINS; fi++) {
      const wf = this.waterFeatures[fi];
      const dist = Math.hypot(wf.x - playerPos.x, wf.z - playerPos.z);
      if (dist > 120) continue;

      const nozzleY = wf.kind === 'fountain_tiered' ? 2.58 : wf.kind === 'cascade_basin' ? 1.96 : 1.52;
      const basinY = wf.kind === 'mirror_basin' ? 0.47 : 0.54;
      const spreadR = wf.radius * 0.62;

      for (let d = 0; d < DROPLETS_PER_FOUNTAIN; d++) {
        const idx = fSlot * DROPLETS_PER_FOUNTAIN + d;
        const cycle = (this.time * 0.92 + d / DROPLETS_PER_FOUNTAIN + fi * 0.17) % 1;
        const arcAngle = (d / DROPLETS_PER_FOUNTAIN) * Math.PI * 2 + fi;
        const radial = cycle * spreadR;
        // Légère dérive des gouttelettes sous l'effet du vent
        const windDrift = cycle * cycle * wind.strength * 0.28;
        const x = wf.x + Math.cos(arcAngle) * radial + wind.dirX * windDrift;
        const z = wf.z + Math.sin(arcAngle) * radial + wind.dirZ * windDrift;
        // Parabole réaliste : montée depuis la buse puis retombée dans le bassin
        const peak = wf.kind === 'mirror_basin' ? 0.55 : 0.95;
        const y = nozzleY + peak * 4 * cycle * (1 - cycle) - cycle * cycle * (nozzleY - basinY);
        const s = 0.65 + Math.sin(cycle * Math.PI) * 0.65;
        this.dummy.position.set(x, Math.max(basinY, y), z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(s * 0.75, s * 1.45, s * 0.75);
        this.dummy.updateMatrix();
        this.dropletMesh.setMatrixAt(idx, this.dummy.matrix);
      }

      // 2 anneaux de rides concentriques qui s'élargissent sur la surface de l'eau
      for (let r = 0; r < 2; r++) {
        const rIdx = fSlot * 2 + r;
        const phase = (this.time * 0.55 + r * 0.5 + fi * 0.13) % 1;
        const scale = 0.45 + phase * wf.radius * 1.45;
        this.dummy.position.set(wf.x, basinY + 0.02, wf.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(scale, 1, scale);
        this.dummy.updateMatrix();
        this.rippleMesh.setMatrixAt(rIdx, this.dummy.matrix);
      }
      fSlot++;
    }

    for (let i = fSlot * DROPLETS_PER_FOUNTAIN; i < MAX_ACTIVE_FOUNTAINS * DROPLETS_PER_FOUNTAIN; i++) {
      this.dropletMesh.setMatrixAt(i, this.zeroMat);
    }
    for (let i = fSlot * 2; i < MAX_ACTIVE_FOUNTAINS * 2; i++) {
      this.rippleMesh.setMatrixAt(i, this.zeroMat);
    }
    this.dropletMesh.instanceMatrix.needsUpdate = true;
    this.rippleMesh.instanceMatrix.needsUpdate = true;

    // 2. Balancement pendulaire des carillons éoliens proches (< 75 m)
    for (const ch of this.chimes) {
      const d = Math.hypot(ch.x - playerPos.x, ch.z - playerPos.z);
      ch.group.visible = d < 75;
      if (!ch.group.visible) continue;
      const sway = pendulumSway(this.time, ch.x, ch.z, wind, 2.9, 0.22);
      ch.group.rotation.set(sway.rx, 0, sway.rz);
    }

    // 3. Micro-physique des petits objets mobiles (bousculade joueur + gravité/rebonds)
    let dirtyPot = false;
    let dirtyLantern = false;
    let dirtyCone = false;
    if (this.brokenBodies.size > 0) {
      for (const [b, rec] of [...this.brokenBodies.entries()]) {
        if (this.time - rec.at < 120) continue;
        if (Math.hypot(rec.homeX - playerPos.x, rec.homeZ - playerPos.z) < 62) continue;
        b.x = rec.homeX;
        b.y = rec.homeY;
        b.z = rec.homeZ;
        b.vx = b.vy = b.vz = b.rx = b.rz = 0;
        this.brokenBodies.delete(b);
        if (b.kind === 'small_pot') dirtyPot = true;
        else if (b.kind === 'lantern_ground') dirtyLantern = true;
      }
    }
    for (const b of this.bodies) {
      if (this.brokenBodies.has(b)) continue;
      const dx = b.x - playerPos.x;
      const dz = b.z - playerPos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.72 && Math.abs(playerPos.y - b.y) < 1.2) {
        const inv = 1 / Math.max(0.1, d);
        applyPropImpulse(b, dx * inv * 3.8, 1.45, dz * inv * 3.8, this.time);
      }
      const nearby = !b.sleeping && this.staticProps.length ? nearBoxes(this.staticProps, b, 2.5) : undefined;
      if (stepDynamicProp(b, dt, nearby)) {
        if (b.kind === 'small_pot') dirtyPot = true;
        else if (b.kind === 'lantern_ground') dirtyLantern = true;
        else dirtyCone = true;
      }
    }
    if (dirtyPot) this.syncInstancedBodies(this.potInst, this.potBodies);
    if (dirtyLantern) this.syncInstancedBodies(this.lanternInst, this.lanternBodies);
    if (dirtyCone) this.syncInstancedBodies(this.coneInst, this.coneBodies);

    if (this.lanternInst) {
      (this.lanternInst.material as T.MeshStandardMaterial).emissiveIntensity = 0.75 + eveningFactor * 3.4;
    }
    void this.mat4;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.dropletMesh.dispose();
    this.rippleMesh.dispose();
    this.potInst?.dispose();
    this.lanternInst?.dispose();
    this.coneInst?.dispose();
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
  }
}
