import * as T from 'three';
import type { Actor } from '../ai.ts';
import type { Game } from '../game.ts';
import { pressed } from '../keybindings.ts';
import { circleBlocked, clamp, damp, dampAngle, rayBox } from '../math.ts';
export { dampAngle } from '../math.ts';
import { nearBoxes } from '../spatial.ts';
import { supportHeight } from '../traversal.ts';
import type { Box, Vec2, Vec3 } from '../types.ts';
import { chunkCoords, type BlackowlCityData } from './city-generator.ts';
import type { CarPlacement, CarVariant } from './city-layout.ts';
import { BLACKOWL_HALF } from './districts.ts';
import { scaleVehicleHealth } from './difficulty.ts';
import type { MovingBody, NpcReactionEvent } from './npc-reactions.ts';
import { buildTrafficVehicleMesh, type DrivableMesh } from './road-traffic.ts';
import { terrainHeightAt, terrainNormalAt } from './terrain.ts';
import { isDeepWaterForVehicle } from './water-physics.ts';
import {
  bodyworkShare,
  createVehicleHealth,
  damageVehicle,
  EXPLOSION_RADIUS,
  explosionDamage,
  fuseLeft,
  tickVehicleHealth,
  VEHICLE_RESPAWN_DELAY,
  type VehicleCondition,
  type VehicleHealth,
} from './vehicle-health.ts';
import {
  createVehicleState,
  ejectsRider,
  forwardSpeed,
  NO_INPUT,
  obbGap,
  occupantImpactDamage,
  pedestrianImpactDamage,
  personalVehicleSpec,
  stepVehicle,
  vehicleImpactDamage,
  vehicleSpecFor,
  vehicleSpeed,
  type VehicleInput,
  type VehicleSpec,
  type VehicleState,
} from './vehicle-physics.ts';
import { activeBoostBonus } from './blackworld-pass.ts';
import { PLAYER_HOUSE_LOT } from './player-house-layout.ts';
import { personalVehicleById, type PersonalVehicleModelId } from './vehicle-catalog.ts';
import {
  applyMeshDamageVisuals,
  parkedCarKey,
  type HeadlightSourceSample,
  type VehicleDamageMask,
  type VehiclePartId,
} from './vehicle-destructibles.ts';
import { VEHICLE_LOD, visualTier, type VisualTier } from './visual-lod.ts';

import type { VehicleController } from './vehicle-controller.ts';

export const VEHICLE_LABELS: Readonly<Record<CarVariant, string>> = {
  sedan: 'BERLINE',
  suv: 'SUV',
  van: 'FOURGON',
  patrol: 'PATROUILLE',
  motorcycle: 'MOTO',
  truck: 'CAMION',
  bus: 'BUS',
  ambulance: 'AMBULANCE',
  utility: 'UTILITAIRE',
};

/** Distance maximale (m) entre le joueur et la carrosserie pour monter. */
export const ENTER_REACH = 1.8;
/** Au-delà de cette vitesse (m/s), sauter d'un véhicule blesse. */
export const SAFE_EXIT_SPEED = 7;
/** On ne monte pas dans une voiture du trafic qui roule plus vite. */
export const MAX_CARJACK_SPEED = 6;
export const MAX_MANAGED = 6;
/** Durée pendant laquelle l'épave calcinée reste visible et fumante après explosion (s). */
export const WRECK_LINGER_SECONDS = 24;
export const WRECK_FADE_SECONDS = 3.2;

export interface VehicleHud {
  label: string;
  hp: number;
  max: number;
  speedKmh: number;
  condition: VehicleCondition;
  fuse: number | null;
  boost: boolean;
  motorcycle: boolean;
}

export interface VehicleHooks {
  /** Le conducteur d'une voiture volée est éjecté en (x, z). */
  onCarjack(pos: Vec2, variant: CarVariant): void;
  /** Évènement auquel les PNJ alentour réagissent (panique, répliques). */
  onReaction(event: NpcReactionEvent, pos: Vec2): void;
}

export type VehicleOrigin =
  | { kind: 'parked'; placement: CarPlacement; prop: Box | null }
  | { kind: 'traffic'; index: number }
  | { kind: 'garage'; slotIndex: 0 | 1; modelId: PersonalVehicleModelId };

export interface ManagedVehicle {
  id: number;
  variant: CarVariant;
  personalModelId?: PersonalVehicleModelId;
  customLabel?: string;
  spec: VehicleSpec;
  state: VehicleState;
  input: VehicleInput;
  health: VehicleHealth;
  mesh: DrivableMesh;
  box: Box;
  origin: VehicleOrigin;
  owned: { geos: T.BufferGeometry[]; mats: T.Material[] } | null;
  idleSince: number;
  destroyedAt: number;
  wreckFxTimer: number;
  wreckFaded: boolean;
  savedMaterials?: Map<T.Mesh, T.Material | T.Material[]>;
  fxTimer: number;
  skidDist: number;
  hits: Map<number, number>;
  lastHitByPlayer: boolean;
  lod?: VisualTier;
  damageMask: VehicleDamageMask;
}

export type EntryCandidate =
  | { kind: 'managed'; vehicle: ManagedVehicle; gap: number }
  | { kind: 'parked'; placement: CarPlacement; gap: number }
  | { kind: 'traffic'; index: number; gap: number; speed: number; variant?: CarVariant };

/**
 * Régime moteur simulé (0..1) sur une boîte à 5 rapports : remonte dans chaque
 * rapport, retombe au passage du suivant ; s'emballe à l'arrêt sous accélérateur.
 */
export function engineRpm(speed: number, maxSpeed: number, throttle: number): number {
  const ratio = clamp(Math.abs(speed) / Math.max(1, maxSpeed), 0, 1.3);
  const gears = 5;
  const gear = Math.min(gears - 1, Math.floor(ratio * gears));
  const within = clamp(ratio * gears - gear, 0, 1.5);
  const base = ratio < 0.02 ? 0.12 + Math.abs(throttle) * 0.35 : 0.28 + within * 0.62;
  return clamp(base, 0, 1);
}

/** Points de sortie candidats autour de la carrosserie : côté conducteur d'abord. */
export function exitCandidates(s: VehicleState, spec: VehicleSpec): Vec2[] {
  const fx = Math.sin(s.yaw);
  const fz = Math.cos(s.yaw);
  // Droite = (−cos, sin) ; le conducteur descend à gauche.
  const lx = Math.cos(s.yaw);
  const lz = -Math.sin(s.yaw);
  const side = spec.halfW + 0.75;
  const end = spec.halfL + 0.8;
  return [
    { x: s.x + lx * side, z: s.z + lz * side },
    { x: s.x - lx * side, z: s.z - lz * side },
    { x: s.x - fx * end, z: s.z - fz * end },
    { x: s.x + fx * end, z: s.z + fz * end },
  ];
}

/** Traces de pneus : pool fixe d'instances recyclées (aucune allocation par image). */
export class SkidMarks {
  readonly mesh: T.InstancedMesh;
  private cursor = 0;
  private readonly dummy = new T.Object3D();

  constructor(capacity: number) {
    const geo = new T.PlaneGeometry(0.24, 0.55);
    geo.rotateX(-Math.PI / 2);
    const mat = new T.MeshBasicMaterial({
      color: 0x101010,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.mesh = new T.InstancedMesh(geo, mat, capacity);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  add(x: number, y: number, z: number, yaw: number): void {
    const cap = this.mesh.instanceMatrix.count;
    const i = this.cursor++ % cap;
    this.dummy.position.set(x, y + 0.022, z);
    this.dummy.rotation.set(0, yaw, 0);
    this.dummy.updateMatrix();
    this.mesh.setMatrixAt(i, this.dummy.matrix);
    this.mesh.count = Math.min(cap, Math.max(this.mesh.count, i + 1));
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    this.mesh.count = 0;
    this.cursor = 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as T.Material).dispose();
  }
}


export function simulate(
    self: VehicleController,v: ManagedVehicle, dt: number): void {
    const g = self.game;
    const s = v.state;
    const prevX = s.x;
    const prevZ = s.z;
    const prevY = s.y;
    const before = vehicleSpeed(s);
    const cols = g.collisionBoxes({ x: s.x, z: s.z }, v.spec.halfL + 3).filter((b) => b !== v.box);
    const impacts = stepVehicle(s, v.spec, v.input, dt, cols, terrainHeightAt, terrainNormalAt);
    const maxBound = BLACKOWL_HALF - 4;
    s.x = clamp(s.x, -maxBound, maxBound);
    s.z = clamp(s.z, -maxBound, maxBound);
    if (isDeepWaterForVehicle(s.x, s.z)) {
      s.x = prevX;
      s.z = prevZ;
      s.y = prevY;
      s.vx *= -0.22;
      s.vz *= -0.22;
    }
    let worst = 0;
    let at: { x: number; z: number; nx: number; nz: number } | null = null;
    for (const hit of impacts) {
      if (hit.speed > worst) {
        worst = hit.speed;
        at = hit;
      }
    }
    if (at && worst > 1.5) crash(self, v, worst, at);
    if (self.vehicles.includes(v)) {
      hitPedestrians(self, v, Math.max(before, vehicleSpeed(s)));
      tickHealth(self, v, dt);
      syncVisual(self, v, dt);
      trackSkids(self, v, dt);
    }
  }

export function crash(
    self: VehicleController,v: ManagedVehicle, speed: number, at: { x: number; z: number; nx: number; nz: number }): void {
    const g = self.game;
    const dPlayer = Math.hypot(at.x - g.player.x, at.z - g.player.z);
    // Décors urbains réactifs (bascule/bris, feuilles de végétation, geyser de borne incendie)
    const decor = g.world.openWorld?.destructibles.handleVehicleImpact(
      at,
      -at.nx,
      -at.nz,
      speed,
      g.effects,
      g.audio,
      (x, z) => g.world.openWorld?.rebuildChunkAt(x, z)
    );
    const selfDmgScale = decor?.knockedSmall ? 0.45 : 1;
    damage(self, v, vehicleImpactDamage(speed, v.spec) * selfDmgScale, false);
    if (speed > 3) g.audio.vehicleImpact(clamp(dPlayer + 18 - speed, 0, 60));
    if (speed > 5 && dPlayer < 80) {
      g.effects.impact({ x: at.x, y: 0.55, z: at.z }, false, { x: at.nx, y: 0.2, z: at.nz }, true, 'metal');
      g.effects.puff({ x: at.x, y: 0.4, z: at.z }, 2, 0.5, 0.7, 0x8c877c);
    }
    if (speed > 10) self.hooks.onReaction('crash_nearby', at);
    if (v !== self.driving) return;
    self.shake = Math.min(1.6, self.shake + speed * 0.05);
    self.vibrate(Math.min(220, Math.round(speed * 9)));
    const hurt = occupantImpactDamage(speed, v.spec);
    if (hurt > 0) self.hurtPlayer(hurt);
    if (self.driving === v && ejectsRider(speed, v.spec)) {
      g.hooks.event('notice', { text: 'Choc violent : vous êtes éjecté de la moto !' });
      self.exit(true);
    }
  }

export function hitPedestrians(
    self: VehicleController,v: ManagedVehicle, speed: number): void {
    const g = self.game;
    const s = v.state;
    const reach = v.spec.halfL + 1;
    for (const a of g.actors) {
      if (a.player || !a.alive || Math.abs(a.y - s.y) > 1.6) continue;
      if (Math.abs(a.x - s.x) > reach || Math.abs(a.z - s.z) > reach) continue;
      const gap = obbGap(a.x, a.z, s.x, s.z, s.yaw, v.spec.halfW, v.spec.halfL);
      if (gap > 0.42) continue;
      const dx = a.x - s.x;
      const dz = a.z - s.z;
      const len = Math.max(0.01, Math.hypot(dx, dz));
      a.x += (dx / len) * (0.45 - gap);
      a.z += (dz / len) * (0.45 - gap);
      const last = v.hits.get(a.id) ?? -99;
      if (speed <= 2.5 || g.time - last < 0.8) continue;
      v.hits.set(a.id, g.time);
      const dmg = pedestrianImpactDamage(speed, v.spec);
      a.flinchUntil = g.time + 0.5;
      g.effects.impact({ x: a.x, y: a.y + 1, z: a.z }, true);
      g.audio.vehicleImpact(Math.hypot(a.x - g.player.x, a.z - g.player.z));
      const source = v === self.driving || v.lastHitByPlayer ? g.player : self.accidentSource();
      g.damage(a, dmg, source, false, 'melee');
      s.vx *= 0.82;
      s.vz *= 0.82;
      damage(self, v, dmg * 0.05, false);
      self.hooks.onReaction('run_over', a);
      if (v === self.driving) self.shake = Math.min(1.4, self.shake + 0.35);
    }
  }

export function tickHealth(
    self: VehicleController,v: ManagedVehicle, dt: number): void {
    const g = self.game;
    if (tickVehicleHealth(v.health, dt)) {
      explode(self, v);
      return;
    }
    const cond = v.health.condition;
    if (cond !== 'smoking' && cond !== 'burning') return;
    v.fxTimer -= dt;
    if (v.fxTimer > 0) return;
    const s = v.state;
    if (Math.hypot(s.x - g.player.x, s.z - g.player.z) > 90) {
      v.fxTimer = 0.5;
      return;
    }
    const hood = {
      x: s.x + Math.sin(s.yaw) * v.spec.halfL * 0.55,
      y: s.y + v.spec.height * 0.85,
      z: s.z + Math.cos(s.yaw) * v.spec.halfL * 0.55,
    };
    if (cond === 'smoking') {
      v.fxTimer = 0.22;
      g.effects.puff(hood, 1, 0.55, 1.6, 0x4b4b48);
    } else {
      v.fxTimer = 0.09;
      g.effects.puff(hood, 1, 0.7, 1.9, 0x1d1c1a);
      g.effects.emit(hood, 4, 0xff7a1a, 2.4, -2.5, 0.07, 0.45);
    }
  }

  /** Anime l'épave carbonisée (fumée noire, braises, puis fondu doux avant disparition). */
export function tickWreck(
    self: VehicleController,v: ManagedVehicle, dt: number, elapsed: number): void {
    const g = self.game;
    const s = v.state;
    if (elapsed >= WRECK_LINGER_SECONDS) {
      if (!v.wreckFaded) {
        v.wreckFaded = true;
        g.effects.puff({ x: s.x, y: s.y + 0.7, z: s.z }, 8, 1.8, 2.2, 0x2d2b29);
      }
      v.mesh.group.visible = false;
      v.box.solid = false;
      return;
    }
    const fadeStart = WRECK_LINGER_SECONDS - WRECK_FADE_SECONDS;
    if (elapsed > fadeStart) {
      const ratio = clamp(1 - (elapsed - fadeStart) / WRECK_FADE_SECONDS, 0.05, 1);
      v.mesh.group.scale.set(1, ratio, 1);
      v.mesh.group.position.y = s.y - (1 - ratio) * 0.4;
    }
    v.wreckFxTimer -= dt;
    if (v.wreckFxTimer <= 0 && Math.hypot(s.x - g.player.x, s.z - g.player.z) < 110) {
      const stillHot = elapsed < 12;
      v.wreckFxTimer = stillHot ? 0.16 : 0.34;
      const smokePos = { x: s.x, y: s.y + v.spec.height * 0.65, z: s.z };
      g.effects.puff(smokePos, stillHot ? 2 : 1, stillHot ? 1.15 : 0.85, 2.5, 0x1e1d1b);
      if (stillHot) {
        g.effects.emit(smokePos, 3, 0xff6e1a, 2.6, -2.2, 0.065, 0.55);
      }
    }
  }

export function explode(
    self: VehicleController,v: ManagedVehicle): void {
    const g = self.game;
    const s = v.state;
    const pos = { x: s.x, y: s.y + 0.8, z: s.z };
    if (v === self.driving) self.exit(true);
    v.destroyedAt = g.time;
    v.wreckFxTimer = 0.05;
    v.wreckFaded = false;
    v.idleSince = -1;
    v.state.vx = 0;
    v.state.vz = 0;
    // Transforme la carrosserie en épave calcinée visible qui fume au lieu de disparaître net !
    v.savedMaterials = new Map();
    v.mesh.group.traverse((o) => {
      if (o instanceof T.Mesh) {
        v.savedMaterials!.set(o, o.material);
        o.material = self.charredMat;
      }
    });
    if (v.mesh.riderGroup) v.mesh.riderGroup.visible = false;
    if (v.mesh.driverGroup) v.mesh.driverGroup.visible = false;
    v.mesh.group.visible = true;
    v.mesh.group.rotation.z += v.spec.kind === 'motorcycle' ? 1.18 : 0.09;
    v.mesh.group.position.y = s.y - 0.05;
    v.box.solid = true;
    const dPlayer = Math.hypot(pos.x - g.player.x, pos.z - g.player.z);
    g.effects.vehicleExplosion(pos);
    g.audio.explosion(dPlayer);
    g.world.openWorld?.impulsePropsAt(pos, 14, 12);
    self.shake = Math.min(1.8, self.shake + clamp(1.4 - dPlayer / 30, 0, 1.4));
    if (dPlayer < 25) self.vibrate(320);
    const source = v.lastHitByPlayer ? g.player : self.accidentSource();
    for (const a of g.actors) {
      if (!a.alive) continue;
      const dmg = explosionDamage(Math.hypot(a.x - pos.x, a.z - pos.z, a.y + 1 - pos.y));
      if (dmg > 0) g.damage(a, dmg, a.player ? self.accidentSource('EXPLOSION') : source, false, 'grenade');
    }
    for (const other of self.vehicles) {
      if (other === v || other.health.condition === 'destroyed') continue;
      const d = Math.hypot(other.state.x - pos.x, other.state.z - pos.z);
      if (d < EXPLOSION_RADIUS) damage(self, other, explosionDamage(d) * 2, v.lastHitByPlayer);
    }
    self.hooks.onReaction('explosion', pos);
  }

export function syncLodVisibility(
    self: VehicleController,v: ManagedVehicle): void {
    const g = self.game;
    const dist = Math.hypot(v.state.x - g.player.x, v.state.z - g.player.z);
    v.lod = visualTier(dist, v.lod, VEHICLE_LOD);
    v.mesh.group.visible = v.health.condition !== 'destroyed' && v.lod !== 'cull';
    const shadows = v.lod === 'full';
    if (v.mesh.group.userData.shadows !== shadows) {
      v.mesh.group.userData.shadows = shadows;
      v.mesh.group.traverse((o) => {
        if (o instanceof T.Mesh) o.castShadow = shadows;
      });
    }
  }

export function syncVisual(
    self: VehicleController,v: ManagedVehicle, dt: number): void {
    const s = v.state;
    const m = v.mesh;
    m.group.position.set(s.x, s.y + 0.01 - s.suspension * 0.6, s.z);
    m.group.rotation.set(s.pitch, s.yaw, s.lean);
    const spin = (forwardSpeed(s) * dt) / 0.34;
    for (const w of m.wheels) {
      w.rotation.order = 'YXZ';
      w.rotation.x += spin;
    }
    if (m.frontWheels) {
      for (const fw of m.frontWheels) {
        fw.rotation.order = 'YXZ';
        fw.rotation.y = -s.steer * 0.85;
      }
    }
    if (m.riderGroup) m.riderGroup.visible = v === self.driving && v.health.condition !== 'destroyed';
    // Conducteur PNJ visible pour un véhicule du trafic non conduit/garage ; masqué
    // sinon (un véhicule restauré voyait son conducteur réapparaître puis disparaître).
    if (m.driverGroup) m.driverGroup.visible = v !== self.driving && v.health.condition !== 'destroyed' && v.origin.kind !== 'garage';
    if (m.kickstandGroup) m.kickstandGroup.visible = v !== self.driving && v.health.condition !== 'destroyed';
    const braking = v.input.handbrake || (v.input.throttle < 0 && forwardSpeed(s) > 0.5);
    m.brakeMat.emissiveIntensity = braking ? 4.4 : 1.7;
    syncLodVisibility(self, v);
    const b = v.box;
    b.x = s.x;
    b.z = s.z;
    b.y = s.y;
    b.w = v.spec.halfW * 2;
    b.d = v.spec.halfL * 2;
    b.h = v.spec.height;
    b.rotY = s.yaw;
    b.obb = true;
    b.solid = v.health.condition !== 'destroyed';
  }

export function trackSkids(
    self: VehicleController,v: ManagedVehicle, dt: number): void {
    const s = v.state;
    if (!s.skidding) {
      v.skidDist = 0;
      return;
    }
    const speed = vehicleSpeed(s);
    v.skidDist += speed * dt;
    if (v.skidDist < 0.42) return;
    v.skidDist = 0;
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    const rx = -fz;
    const rz = fx;
    const rear = -v.spec.halfL * 0.62;
    const track = v.spec.kind === 'motorcycle' ? [0] : [-(v.spec.halfW - 0.25), v.spec.halfW - 0.25];
    for (const off of track) {
      const sx = s.x + fx * rear + rx * off;
      const sz = s.z + fz * rear + rz * off;
      self.skids.add(sx, terrainHeightAt(sx, sz), sz, s.yaw);
    }
    const g = self.game;
    if (speed > 4 && Math.hypot(s.x - g.player.x, s.z - g.player.z) < 60) {
      g.effects.puff({ x: s.x + fx * rear, y: s.y + 0.18, z: s.z + fz * rear }, 1, 0.4, 0.8, 0x9a948a);
    }
  }

  // ── Dégâts ────────────────────────────────────────────────────────────────

export function damage(
    self: VehicleController,v: ManagedVehicle, amount: number, byPlayer: boolean): void {
    if (!(amount > 0) || v.health.condition === 'destroyed') return;
    if (byPlayer) v.lastHitByPlayer = true;
    let finalAmount = amount;
    if (v === self.driving || v.origin.kind === 'garage') {
      const bonus = activeBoostBonus(self.game.profileRef, 'vehicle_durability');
      if (bonus > 0) finalAmount = amount / (1 + bonus / 100);
    }
    const ignited = damageVehicle(v.health, finalAmount);
    if (ignited && v === self.driving) {
      const key = (self.game.settings.bindings?.interact?.[0] ?? 'KeyE').replace(/^Key/, '');
      self.game.hooks.event('notice', {
        text: self.game.mobile
          ? 'Le véhicule prend feu ! Touchez DESCENDRE avant l’explosion !'
          : `Le véhicule prend feu ! Sautez (${key}) avant l’explosion !`,
      });
      self.vibrate(160);
    }
  }

  /** Part des dégâts reçus par le conducteur absorbée par la carrosserie ; renvoie le reste. */
