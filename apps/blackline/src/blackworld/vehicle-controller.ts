/**
 * ============================================================================
 * VÉHICULES CONDUCTIBLES — BLACKWORLD
 * ============================================================================
 *
 * Fait le lien entre la physique pure (`vehicle-physics.ts`), la vie des
 * véhicules (`vehicle-health.ts`) et le jeu :
 *  - `E` près d'une voiture garée ou du trafic pour monter, `E` pour descendre ;
 *  - voler une voiture du trafic éjecte son conducteur, qui fuit en râlant ;
 *  - Sprint = boost, Saut = frein à main, pas de tir au volant ;
 *  - caméra 3ᵉ personne orbitale avec recalage automatique derrière le véhicule ;
 *  - chocs, tirs et explosions abîment le véhicule (fumée → feu → explosion) ;
 *  - un véhicule détruit ou abandonné réapparaît à sa place après ~2 min.
 */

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

import {
  type EntryCandidate,
  type ManagedVehicle,
  SkidMarks,
  VEHICLE_LABELS,
  ENTER_REACH,
  MAX_CARJACK_SPEED,
  MAX_MANAGED,
  SAFE_EXIT_SPEED,
  type VehicleHooks,
  type VehicleHud,
  type VehicleOrigin,
  WRECK_FADE_SECONDS,
  WRECK_LINGER_SECONDS,
  damage as applyVehicleDamage,
  engineRpm,
  exitCandidates,
  explode,
  simulate,
  syncLodVisibility,
  syncVisual,
  tickHealth,
  tickWreck,
} from './vehicle-controller-sim.ts';
export { VEHICLE_LABELS, ENTER_REACH, SAFE_EXIT_SPEED, MAX_CARJACK_SPEED, WRECK_LINGER_SECONDS, engineRpm, exitCandidates, type VehicleHud, type VehicleHooks };

export class VehicleController {
  readonly root = new T.Group();
  readonly vehicles: ManagedVehicle[] = [];
  driving: ManagedVehicle | null = null;
  readonly skids: SkidMarks;
  nextId = 1;
  handbrakeUntil = -1;
  shake = 0;
  prevYaw = 0;
  lastLookAt = -99;
  wasDriving = false;
  readonly obstacleCache: Vec3[] = [];
  readonly bodyCache: MovingBody[] = [];
  readonly boxCache: Box[] = [];
  readonly obstaclePool: Vec3[] = [];
  readonly bodyPool: MovingBody[] = [];
  readonly camTarget = new T.Vector3();
  readonly charredMat = new T.MeshStandardMaterial({ color: 0x1a1918, roughness: 0.96, metalness: 0.22 });

  constructor(
    readonly game: Game,
    readonly city: BlackowlCityData,
    readonly hooks: VehicleHooks
  ) {
    this.root.name = 'drivable-vehicles';
    this.skids = new SkidMarks(game.mobile ? 160 : 420);
    this.root.add(this.skids.mesh);
    game.scene.add(this.root);
  }

  /** Vrai quand le joueur est au volant. */
  get active(): boolean {
    return this.driving !== null;
  }

  // ── Montée / descente ────────────────────────────────────────────────────

  nearestEntry(p: Vec3): EntryCandidate | null {
    if (p.y > 1.2) return null;
    let best: EntryCandidate | null = null;
    for (const v of this.vehicles) {
      if (v.health.condition === 'destroyed' || v.health.burnTime >= 0) continue;
      const gap = obbGap(p.x, p.z, v.state.x, v.state.z, v.state.yaw, v.spec.halfW, v.spec.halfL);
      if (gap <= ENTER_REACH && (!best || gap < best.gap)) best = { kind: 'managed', vehicle: v, gap };
    }
    const { cx, cz } = chunkCoords(p.x, p.z);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const content = this.city.chunks.get(`${cx + dx},${cz + dz}`);
        if (!content) continue;
        for (const c of content.cars) {
          const fp = vehicleSpecFor(c.variant);
          const gap = obbGap(p.x, p.z, c.x, c.z, c.rotY, fp.halfW, fp.halfL);
          if (gap <= ENTER_REACH && (!best || gap < best.gap)) best = { kind: 'parked', placement: c, gap };
        }
      }
    }
    const traffic = this.game.world.openWorld?.roadTraffic?.nearestCar(p.x, p.z, ENTER_REACH);
    if (traffic && (!best || traffic.gap < best.gap)) best = { kind: 'traffic', ...traffic };
    return best;
  }

  /** Libellé de l'invite `E` (null si aucun véhicule accessible). */
  promptFor(p: Vec3): { label: string; sublabel: string } | null {
    const v = this.driving;
    if (v) {
      const fast = vehicleSpeed(v.state) > SAFE_EXIT_SPEED;
      return { label: fast ? 'SAUTER DU VÉHICULE' : 'DESCENDRE', sublabel: VEHICLE_LABELS[v.variant] };
    }
    const entry = this.nearestEntry(p);
    if (!entry) return null;
    if (entry.kind === 'traffic') {
      return entry.speed > MAX_CARJACK_SPEED ? null : { label: 'VOLER LE VÉHICULE', sublabel: 'TRAFIC · LE CONDUCTEUR SERA ÉJECTÉ' };
    }
    const variant = entry.kind === 'managed' ? entry.vehicle.variant : entry.placement.variant;
    const customLabel = entry.kind === 'managed' ? entry.vehicle.customLabel : undefined;
    return {
      label: `CONDUIRE · ${customLabel ?? VEHICLE_LABELS[variant]}`,
      sublabel: entry.kind === 'managed' && entry.vehicle.origin.kind === 'garage' ? 'VÉHICULE PERSONNEL · GARAGE' : 'VÉHICULE',
    };
  }

  /** Bascule `E` : descend si l'on conduit, sinon monte dans le véhicule le plus proche. */
  toggle(): boolean {
    if (this.driving) {
      this.exit();
      return true;
    }
    return this.enterNearest();
  }

  enterNearest(): boolean {
    const g = this.game;
    const p = g.player;
    if (!p.alive || g.activeLadder || g.climbExit) return false;
    const entry = this.nearestEntry(p);
    if (!entry) return false;
    let v: ManagedVehicle | null = null;
    if (entry.kind === 'managed') v = entry.vehicle;
    else if (entry.kind === 'parked') v = this.takeParked(entry.placement);
    else {
      if (entry.speed > MAX_CARJACK_SPEED) {
        g.hooks.event('notice', { text: 'Ce véhicule roule trop vite pour monter à bord.' });
        return true;
      }
      v = this.takeTraffic(entry.index);
    }
    if (!v) return false;
    this.board(v);
    return true;
  }

  board(v: ManagedVehicle): void {
    const g = this.game;
    const p = g.player;
    this.driving = v;
    v.idleSince = -1;
    if (v.mesh.riderGroup) v.mesh.riderGroup.visible = true;
    if (v.mesh.kickstandGroup) v.mesh.kickstandGroup.visible = false;
    p.yaw = v.state.yaw + Math.PI;
    p.pitch = -0.12;
    p.crouch = false;
    this.prevYaw = p.yaw;
    this.lastLookAt = -99;
    g.aimDown = false;
    g.touch.aim = false;
    g.touch.crouch = false;
    g.crouchToggled = false;
    g.mouseDown = false;
    g.slideTime = 0;
    g.audio.tone(140, 0.18, 'sawtooth', 0.05);
    const keys = g.settings.bindings;
    const key = (action: 'sprint' | 'jump' | 'interact', fallback: string) =>
      (keys?.[action]?.[0] ?? fallback).replace(/^Key/, '').replace(/Left$|Right$/, '').toUpperCase();
    g.hooks.event('notice', {
      text: g.mobile
        ? `${VEHICLE_LABELS[v.variant]} · Joystick direction · Pédales GAZ / FREIN · BOOST · DESCENDRE`
        : `${VEHICLE_LABELS[v.variant]} · ZQSD conduire · ${key('sprint', 'Shift')} boost · ${key('jump', 'Space')} frein à main · ${key('interact', 'KeyE')} descendre`,
    });
  }

  /** Descend (ou saute) du véhicule ; `thrown` = éjection forcée. */
  exit(thrown = false): void {
    const v = this.driving;
    if (!v) return;
    const g = this.game;
    const p = g.player;
    const s = v.state;
    const speed = vehicleSpeed(s);
    const cols = g.collisionBoxes({ x: s.x, z: s.z }, v.spec.halfL + 4).filter((b) => b !== v.box);
    const maxBound = BLACKOWL_HALF - 4;
    const spot =
      exitCandidates(s, v.spec).find(
        (c) => Math.abs(c.x) < maxBound && Math.abs(c.z) < maxBound && !circleBlocked(c, 0.36, cols, terrainHeightAt(c.x, c.z) + 0.05, 1.6)
      ) ?? { x: s.x, z: s.z };
    this.driving = null;
    if (v.mesh.riderGroup) v.mesh.riderGroup.visible = false;
    if (v.mesh.kickstandGroup) v.mesh.kickstandGroup.visible = true;
    v.idleSince = g.time;
    v.input = { ...NO_INPUT };
    p.x = clamp(spot.x, -maxBound, maxBound);
    p.z = clamp(spot.z, -maxBound, maxBound);
    p.y = supportHeight(p, terrainHeightAt(p.x, p.z) + 0.6, cols, terrainHeightAt);
    p.vx = 0;
    p.vz = 0;
    p.yaw = s.yaw + Math.PI;
    p.pitch = 0;
    g.grounded = true;
    g.velocityY = 0;
    g.moveVx = thrown || speed > SAFE_EXIT_SPEED ? s.vx * 0.35 : 0;
    g.moveVz = thrown || speed > SAFE_EXIT_SPEED ? s.vz * 0.35 : 0;
    this.prevYaw = p.yaw;
    if (speed > SAFE_EXIT_SPEED) {
      this.hurtPlayer(Math.round((speed - SAFE_EXIT_SPEED) * 3));
      this.shake = Math.min(1.4, this.shake + 0.6);
      this.vibrate(120);
    }
    g.audio.tone(110, 0.12, 'triangle', 0.05);
  }

  takeParked(c: CarPlacement): ManagedVehicle | null {
    const renderer = this.game.world.openWorld;
    const roadTraffic = renderer?.roadTraffic;
    if (!renderer || !roadTraffic) return null;
    this.recycleIfFull();
    const content = this.city.chunks.get(chunkCoords(c.x, c.z).key);
    const at = content ? content.cars.indexOf(c) : -1;
    if (!content || at < 0) return null;
    content.cars.splice(at, 1);
    // Le collider statique de la voiture garée est neutralisé tant qu'elle est déplacée.
    const prop =
      nearBoxes(this.city.map.props, { x: c.x, z: c.z }, 0.6).find(
        (b) => b.x === c.x && b.z === c.z && (b as Box & { collisionOnly?: boolean }).collisionOnly === true
      ) ?? null;
    if (prop) prop.solid = false;
    renderer.rebuildChunkAt(c.x, c.z);
    const geos: T.BufferGeometry[] = [];
    const mats: T.Material[] = [];
    const mesh = buildTrafficVehicleMesh(c.variant, c.color, renderer.streetMats, geos, mats);
    if (mesh.riderGroup) mesh.riderGroup.visible = false;
    if (mesh.driverGroup) mesh.driverGroup.visible = false;
    if (mesh.kickstandGroup) mesh.kickstandGroup.visible = true;
    this.root.add(mesh.group);
    const spec = vehicleSpecFor(c.variant);
    const state = createVehicleState(c.x, c.z, c.rotY);
    const box = roadTraffic.addCollider({ x: c.x, z: c.z, w: 1, d: 1, h: spec.height, solid: true, topWalkable: true });
    const v = this.manage(c.variant, spec, state, mesh, box, { kind: 'parked', placement: c, prop }, { geos, mats });
    const prevMask = renderer.consumeParkedCarDamage(parkedCarKey(c));
    if (prevMask) {
      v.damageMask = { ...prevMask };
      applyMeshDamageVisuals(v.mesh.parts, v.damageMask);
    }
    syncVisual(this, v, 0);
    return v;
  }

  takeTraffic(index: number): ManagedVehicle | null {
    const traffic = this.game.world.openWorld?.roadTraffic;
    if (!traffic) return null;
    this.recycleIfFull();
    const req = traffic.requisition(index);
    const spec = vehicleSpecFor(req.variant);
    const state = createVehicleState(req.x, req.z, req.yaw);
    state.vx = Math.sin(req.yaw) * req.speed;
    state.vz = Math.cos(req.yaw) * req.speed;
    const v = this.manage(req.variant, spec, state, req.mesh, req.box, { kind: 'traffic', index }, null);
    if (req.damageMask) {
      v.damageMask = { ...req.damageMask };
      applyMeshDamageVisuals(v.mesh.parts, v.damageMask);
    }
    // Le conducteur est éjecté côté trottoir… et n'est pas content.
    const spot = exitCandidates(state, spec)[0];
    this.hooks.onCarjack(spot, req.variant);
    syncVisual(this, v, 0);
    return v;
  }

  manage(
    variant: CarVariant,
    spec: VehicleSpec,
    state: VehicleState,
    mesh: DrivableMesh,
    box: Box,
    origin: VehicleOrigin,
    owned: ManagedVehicle['owned']
  ): ManagedVehicle {
    mesh.group.rotation.order = 'YXZ';
    mesh.group.visible = true;
  const v: ManagedVehicle = {
      id: this.nextId++,
      variant,
      spec,
      state,
      input: { ...NO_INPUT },
      health: createVehicleHealth(scaleVehicleHealth(spec.baseHealth, this.game.bwDifficulty)),
      mesh,
      box,
      origin,
      owned,
      idleSince: origin.kind === 'garage' ? -1 : this.game.time,
      destroyedAt: -1,
      wreckFxTimer: 0,
      wreckFaded: false,
      fxTimer: 0,
      skidDist: 0,
      hits: new Map(),
      lastHitByPlayer: false,
      damageMask: {},
    };
    this.vehicles.push(v);
    return v;
  }

  /** Libère le plus ancien véhicule abandonné quand la flotte gérée est pleine. */
  recycleIfFull(): void {
    if (this.vehicles.length < MAX_MANAGED) return;
    let oldest: ManagedVehicle | null = null;
    for (const v of this.vehicles) {
      if (v === this.driving || v.origin.kind === 'garage') continue;
      if (!oldest || v.idleSince < oldest.idleSince) oldest = v;
    }
    if (oldest) {
      this.returnToOrigin(oldest);
      return;
    }
    // Aucun véhicule abandonné à libérer : on force le retour d'un véhicule de
    // garage non conduit pour ne pas laisser la flotte croître sans borne.
    const garage = this.vehicles.find((v) => v !== this.driving && v.origin.kind === 'garage');
    if (garage) this.returnToOrigin(garage);
  }

  returnToOrigin(v: ManagedVehicle, disposePermanent = false): void {
    const renderer = this.game.world.openWorld;
    if (v.savedMaterials) {
      for (const [mesh, mat] of v.savedMaterials.entries()) mesh.material = mat;
      v.savedMaterials.clear();
    }
    v.mesh.group.scale.setScalar(1);
    v.mesh.group.rotation.set(0, 0, 0);
    for (const w of v.mesh.wheels) w.rotation.set(0, 0, 0);
    for (const fw of v.mesh.frontWheels ?? []) fw.rotation.set(0, 0, 0);
    v.mesh.group.position.y = 0;
    v.mesh.group.visible = true;

    // Un véhicule du garage abandonné ou détruit revient proprement dans sa travée au lieu d'être supprimé.
    if (v.origin.kind === 'garage' && !disposePermanent) {
      if (v === this.driving) this.driving = null;
      const bay = PLAYER_HOUSE_LOT.garageBays[v.origin.slotIndex];
      v.state = createVehicleState(bay.x, bay.z, bay.rotY, bay.y);
      v.input = { ...NO_INPUT };
      v.health = createVehicleHealth(scaleVehicleHealth(v.spec.baseHealth, this.game.bwDifficulty));
      v.destroyedAt = -1;
      v.wreckFxTimer = 0;
      v.wreckFaded = false;
      v.fxTimer = 0;
      v.skidDist = 0;
      v.idleSince = -1;
      v.lastHitByPlayer = false;
      v.hits.clear();
      v.damageMask = {};
      applyMeshDamageVisuals(v.mesh.parts, v.damageMask);
      v.box.solid = true;
      syncVisual(this, v, 0);
      return;
    }

    const at = this.vehicles.indexOf(v);
    if (at >= 0) this.vehicles.splice(at, 1);
    if (v === this.driving) this.driving = null;
    if (v.origin.kind === 'traffic') {
      renderer?.roadTraffic?.restore(v.origin.index);
      return;
    }
    this.root.remove(v.mesh.group);
    for (const geo of v.owned?.geos ?? []) geo.dispose();
    for (const mat of v.owned?.mats ?? []) mat.dispose();
    renderer?.roadTraffic?.removeCollider(v.box);
    if (v.origin.kind === 'garage') return;
    const c = v.origin.placement;
    if (v.origin.prop) v.origin.prop.solid = true;
    const content = this.city.chunks.get(chunkCoords(c.x, c.z).key);
    if (content && !content.cars.includes(c)) content.cars.push(c);
    renderer?.rebuildChunkAt(c.x, c.z);
  }

  /**
   * Synchronise les 2 emplacements physiques du garage de la villa du joueur.
   * Les voitures et motos choisies apparaissent directement garées dans les travées.
   */
  syncGarageVehicles(slots: readonly [string | null, string | null], vehicleColors?: Record<string, number>): void {
    const renderer = this.game.world.openWorld;
    const roadTraffic = renderer?.roadTraffic;
    if (!renderer || !roadTraffic) return;
    for (const idx of [0, 1] as const) {
      const modelId = slots[idx] as PersonalVehicleModelId | null;
      const existing = this.vehicles.find(
        (v) => v.origin.kind === 'garage' && v.origin.slotIndex === idx
      );
      if (!modelId) {
        if (existing && existing !== this.driving) this.returnToOrigin(existing, true);
        continue;
      }
      const catalog = personalVehicleById(modelId);
      const color = vehicleColors?.[catalog.id] ?? catalog.defaultColor;
      const bay = PLAYER_HOUSE_LOT.garageBays[idx];
      if (existing) {
        if (existing === this.driving) continue;
        this.returnToOrigin(existing, true);
      }
      const geos: T.BufferGeometry[] = [];
      const mats: T.Material[] = [];
      const built = buildTrafficVehicleMesh(
        catalog.baseVariant,
        color,
        renderer.streetMats,
        geos,
        mats,
        catalog.id
      );
      const mesh: DrivableMesh = {
        group: built.group,
        wheels: built.wheels,
        frontWheels: built.frontWheels,
        brakeMat: built.brakeMat,
        blueBeacon: built.blueBeacon,
        redBeacon: built.redBeacon,
        amberBeacon: built.amberBeacon,
        hazardMat: built.hazardMat,
        riderGroup: built.riderGroup,
        driverGroup: built.driverGroup,
        kickstandGroup: built.kickstandGroup,
        parts: built.parts,
      };
      if (mesh.driverGroup) mesh.driverGroup.visible = false;
      this.root.add(mesh.group);
      const spec = personalVehicleSpec(catalog.id);
      const state = createVehicleState(bay.x, bay.z, bay.rotY, bay.y);
      const box = roadTraffic.addCollider({
        x: bay.x,
        y: bay.y,
        z: bay.z,
        w: spec.halfW * 2,
        d: spec.halfL * 2,
        h: spec.height,
        solid: true,
        topWalkable: true,
      });
      const v = this.manage(
        catalog.baseVariant,
        spec,
        state,
        mesh,
        box,
        { kind: 'garage', slotIndex: idx, modelId: catalog.id },
        { geos, mats }
      );
      v.personalModelId = catalog.id;
      v.customLabel = catalog.name;
      syncVisual(this, v, 0);
    }
  }

  /** Répare intégralement tous les véhicules personnels (atelier garage de la Villa). */
  repairAllPersonal(): void {
    for (const v of this.vehicles) {
      if (v.origin.kind === 'garage') {
        if (v.savedMaterials) {
          for (const [mesh, mat] of v.savedMaterials.entries()) mesh.material = mat;
          v.savedMaterials.clear();
        }
        v.mesh.group.scale.setScalar(1);
        v.health.hp = v.health.max;
        v.health.burnTime = -1;
        v.health.condition = 'intact';
        v.destroyedAt = -1;
        v.damageMask = {};
        applyMeshDamageVisuals(v.mesh.parts, v.damageMask);
        syncVisual(this, v, 0);
      }
    }
  }

  placeValetTarget(v: ManagedVehicle, x: number, y: number, z: number, rotY: number): void {
    if (v.savedMaterials) {
      for (const [mesh, mat] of v.savedMaterials.entries()) mesh.material = mat;
      v.savedMaterials.clear();
    }
    v.mesh.group.scale.setScalar(1);
    v.mesh.group.rotation.set(0, 0, 0);
    for (const w of v.mesh.wheels) w.rotation.set(0, 0, 0);
    for (const fw of v.mesh.frontWheels ?? []) fw.rotation.set(0, 0, 0);
    v.state = createVehicleState(x, z, rotY, y);
    v.input = { ...NO_INPUT };
    v.health = createVehicleHealth(scaleVehicleHealth(v.spec.baseHealth, this.game.bwDifficulty));
    v.destroyedAt = -1;
    v.wreckFxTimer = 0;
    v.wreckFaded = false;
    v.idleSince = this.game.time;
    v.box.solid = true;
    syncVisual(this, v, 0);
  }

  /** Livre ou rappelle le véhicule personnel directement dans l'allée devant la villa sans écraser l'emplacement 2. */
  deliverPersonalToDriveway(modelId: PersonalVehicleModelId, vehicleColors?: Record<string, number>): boolean {
    const spot = PLAYER_HOUSE_LOT.drivewayDelivery;
    return this.deliverValetVehicle(modelId, spot, vehicleColors).ok;
  }

  /** Service Voiturier : livre le slot du garage (ou le modèle possédé) au point cible sans perdre le second slot. */
  deliverValetVehicle(
    slotOrModel: 0 | 1 | PersonalVehicleModelId,
    spot: { x: number; y: number; z: number; rotY: number },
    vehicleColors?: Record<string, number>
  ): { ok: boolean; label: string; slotIndex: 0 | 1 } {
    const renderer = this.game.world.openWorld;
    if (!renderer) return { ok: false, label: '', slotIndex: 0 };
    let target =
      typeof slotOrModel === 'number'
        ? this.vehicles.find((v) => v.origin.kind === 'garage' && v.origin.slotIndex === slotOrModel)
        : this.vehicles.find((v) => v.origin.kind === 'garage' && v.personalModelId === slotOrModel);
    if (target === this.driving) {
      return { ok: false, label: target?.customLabel ?? '', slotIndex: target.origin.kind === 'garage' ? target.origin.slotIndex : 0 };
    }
    if (!target && typeof slotOrModel === 'string') {
      const slot1 =
        this.vehicles.find((v) => v.origin.kind === 'garage' && v.origin.slotIndex === 1)?.personalModelId ?? null;
      this.syncGarageVehicles([slotOrModel, slot1 === slotOrModel ? null : slot1], vehicleColors);
      target = this.vehicles.find((v) => v.origin.kind === 'garage' && v.origin.slotIndex === 0);
    }
    if (!target || target === this.driving) {
      return { ok: false, label: '', slotIndex: 0 };
    }
    this.placeValetTarget(target, spot.x, spot.y, spot.z, spot.rotY);
    const slotIndex = target.origin.kind === 'garage' ? target.origin.slotIndex : 0;
    return { ok: true, label: target.customLabel ?? VEHICLE_LABELS[target.variant], slotIndex };
  }

  /** Réarme le frein à main pendant un court instant (bouton tactile Saut). */
  handbrakePulse(): void {
    this.handbrakeUntil = this.game.time + 0.45;
  }

  // ── Conduite (appelée à la place du déplacement à pied) ──────────────────

  /** Pilote le véhicule du joueur : entrée, physique, caméra. */
  updateDriver(dt: number): void {
    const v = this.driving;
    if (!v) return;
    const g = this.game;
    const p = g.player;
    const binds = g.settings.bindings;
    const kbForward = (pressed(g.keys, 'forward', binds) ? 1 : 0) - (pressed(g.keys, 'back', binds) ? 1 : 0);
    const kbSide = (pressed(g.keys, 'right', binds) ? 1 : 0) - (pressed(g.keys, 'left', binds) ? 1 : 0);
    // Séparation stricte PC vs mobile : sur mobile, les pédales dédiées GAZ/FREIN prennent la main (avec repli fluide sur le joystick) ; sur PC, ZQSD uniquement.
    const mobileThrottle = g.mobile
      ? (g.touch.gas ? 1 : 0) - (g.touch.brake ? 1 : 0) || g.touch.forward
      : 0;
    const forward = g.mobile ? kbForward + mobileThrottle : kbForward;
    const side = g.mobile ? kbSide + g.touch.side : kbSide;
    const burning = v.health.burnTime >= 0;
    v.input.throttle = clamp(forward, -1, 1) * (burning ? 0.6 : 1);
    v.input.steer = clamp(side, -1, 1);
    v.input.boost = (pressed(g.keys, 'sprint', binds) || (g.mobile && g.touch.sprint)) && !burning;
    v.input.handbrake = pressed(g.keys, 'jump', binds) || (g.mobile && g.time < this.handbrakeUntil);
    simulate(this, v, dt);
    if (this.driving !== v) return;

    const s = v.state;
    p.x = s.x;
    p.z = s.z;
    p.y = s.y;
    p.vx = s.vx;
    p.vz = s.vz;
    p.crouch = false;
    g.isSprinting = false;
    g.sprintBlend = 0;
    g.aimAmount = 0;
    g.stamina = clamp(g.stamina + 25 * dt, 0, 100);
    g.gun.visible = false;
    if (p.hp < 100 && g.time - p.lastDamaged > 5.2) p.hp = Math.min(100, p.hp + dt * 16);
    this.updateCamera(v, dt);
    this.updateAudio(v);
  }

  updateCamera(v: ManagedVehicle, dt: number): void {
    const g = this.game;
    const p = g.player;
    const s = v.state;
    const speed = vehicleSpeed(s);
    // Recalage derrière le véhicule si le joueur ne touche plus à la caméra.
    const looked = Math.abs(p.yaw - this.prevYaw) > 1e-5;
    if (looked) this.lastLookAt = g.time;
    if (g.time - this.lastLookAt > 1.3 && speed > 2.5) {
      const back = forwardSpeed(s) < -1 ? s.yaw : s.yaw + Math.PI;
      p.yaw = dampAngle(p.yaw, back, 2.4, dt);
      p.pitch = damp(p.pitch, -0.12, 2, dt);
    }
    p.pitch = clamp(p.pitch, -0.9, 0.5);
    this.prevYaw = p.yaw;

    const moto = v.spec.kind === 'motorcycle';
    const dist = moto ? 4.4 : Math.max(5.6, v.spec.halfL * 1.55 + 1.8);
    const height = moto ? 1.25 : v.spec.height * 0.85 + 0.4;
    const elev = clamp(0.2 - p.pitch * 0.75, 0.04, 1.05);
    const lookX = -Math.sin(p.yaw);
    const lookZ = -Math.cos(p.yaw);
    this.camTarget.set(s.x, s.y + height, s.z);
    const dir = { x: -lookX * Math.cos(elev), y: Math.sin(elev), z: -lookZ * Math.cos(elev) };
    let reach = dist;
    for (const b of nearBoxes(g.world.map.props, s, dist + 2)) {
      if ((b.y ?? 0) + b.h < 0.6) continue;
      const t = rayBox(this.camTarget, dir, b, reach);
      if (t !== null && t > 0.15) reach = Math.max(1.4, t - 0.35);
    }
    const motion = g.settings.cameraShake && !g.settings.reduceMotion;
    this.shake = Math.max(0, this.shake - dt * 2.6);
    const jitter = motion ? this.shake * 0.18 : 0;
    g.camera.position.set(
      this.camTarget.x + dir.x * reach + (Math.random() - 0.5) * jitter,
      this.camTarget.y + dir.y * reach + (Math.random() - 0.5) * jitter,
      this.camTarget.z + dir.z * reach + (Math.random() - 0.5) * jitter
    );
    g.camera.rotation.order = 'YXZ';
    g.camera.lookAt(this.camTarget);
    // FOV dynamique : sensation de vitesse, accentuée en boost.
    const fovKick = motion ? clamp(speed * 0.42, 0, 16) + (v.input.boost ? 5 : 0) : 0;
    g.camera.fov = damp(g.camera.fov, g.settings.fov - 4 + fovKick, 4, dt);
    g.camera.updateProjectionMatrix();
  }

  updateAudio(v: ManagedVehicle | null): void {
    const g = this.game;
    if (!v) {
      if (this.wasDriving) g.audio.updateVehicle?.({ active: false, rpm: 0, load: 0, motorcycle: false, skid: 0 });
      this.wasDriving = false;
      return;
    }
    this.wasDriving = true;
    const s = v.state;
    g.audio.updateVehicle?.({
      active: v.health.condition !== 'destroyed',
      rpm: engineRpm(forwardSpeed(s), v.spec.maxSpeed, v.input.throttle),
      load: Math.abs(v.input.throttle) * (v.input.boost ? 1 : 0.75),
      motorcycle: v.spec.kind === 'motorcycle',
      skid: s.skidding ? clamp(vehicleSpeed(s) / 18, 0.2, 1) : 0,
    });
  }

  // ── Simulation de tous les véhicules gérés ───────────────────────────────

  /** Pas de simulation BlackWorld : véhicules abandonnés, incendies, réapparitions. */
  step(dt: number): void {
    const g = this.game;
    const p = g.player;
    if (this.driving && !p.alive) this.exit(true);
    if (!this.driving) this.updateAudio(null);
    for (const v of [...this.vehicles]) {
      if (v === this.driving) continue;
      if (v.health.condition === 'destroyed') {
        const elapsed = g.time - v.destroyedAt;
        tickWreck(this, v, dt, elapsed);
        if (elapsed > VEHICLE_RESPAWN_DELAY) this.returnToOrigin(v);
        continue;
      }
      const moving = vehicleSpeed(v.state) > 0.05 || Math.abs(v.state.suspensionVel) > 0.01;
      if (moving) {
        simulate(this, v, dt);
      } else {
        tickHealth(this, v, dt);
        // Maintient la visibilité LOD à jour même à l'arrêt (ex. retour/téléportation vers la villa).
        syncLodVisibility(this, v);
      }
      if (v.origin.kind === 'garage') {
        const bay = PLAYER_HOUSE_LOT.garageBays[v.origin.slotIndex];
        if (Math.hypot(v.state.x - bay.x, v.state.z - bay.z) < 1.25) v.idleSince = -1;
      }
      const far = Math.hypot(v.state.x - p.x, v.state.z - p.z) > 60;
      if (v.idleSince >= 0 && g.time - v.idleSince > VEHICLE_RESPAWN_DELAY && far) this.returnToOrigin(v);
    }
  }

  private damage(v: ManagedVehicle, amount: number, byPlayer: boolean): void { applyVehicleDamage(this, v, amount, byPlayer); }
  private explode(v: ManagedVehicle): void { explode(this, v); }
  private syncLodVisibility(v: ManagedVehicle): void { syncLodVisibility(this, v); }
  private syncVisual(v: ManagedVehicle, dt: number): void { syncVisual(this, v, dt); }
  absorbPlayerDamage(amount: number): number {
    const v = this.driving;
    if (!v || !(amount > 0)) return amount;
    const share = bodyworkShare(v.spec.kind);
    applyVehicleDamage(this, v, amount * share, false);
    this.shake = Math.min(1.2, this.shake + 0.15);
    return amount * (1 - share);
  }

  /** Une balle a touché une boîte de collision : abîme le véhicule correspondant. */
  bulletHit(box: Box | null | undefined, damage: number, byPlayer: boolean): boolean {
    if (!box) return false;
    const v = this.vehicles.find((x) => x.box === box);
    if (!v) return false;
    applyVehicleDamage(this, v, damage * 0.6, byPlayer);
    return true;
  }

  /** Retourne les données destructibles d'un véhicule géré/garé/conduit correspondant à `box`. */
  findManagedByBox(box: Box | null | undefined): {
    variant: CarVariant;
    x: number;
    y: number;
    z: number;
    yaw: number;
    halfW: number;
    halfL: number;
    height: number;
    damageMask: VehicleDamageMask;
    applyPart: (part: VehiclePartId) => void;
    damageVehicle: (dmg: number, byPlayer: boolean) => void;
  } | null {
    if (!box) return null;
    const v = this.vehicles.find((x) => x.box === box);
    if (!v || v.health.condition === 'destroyed') return null;
    return {
      variant: v.variant,
      x: v.state.x,
      y: v.state.y,
      z: v.state.z,
      yaw: v.state.yaw,
      halfW: v.spec.halfW,
      halfL: v.spec.halfL,
      height: v.spec.height,
      damageMask: v.damageMask,
      applyPart: (part) => {
        v.damageMask[part] = true;
        applyMeshDamageVisuals(v.mesh.parts, v.damageMask);
      },
      damageVehicle: (dmg, byPlayer) => applyVehicleDamage(this, v, dmg, byPlayer),
    };
  }

  /** Sources lumineuses de phares pour le véhicule conduit et les véhicules proches récents/garés. */
  headlightSources(playerPos: Vec3): HeadlightSourceSample[] {
    const out: HeadlightSourceSample[] = [];
    for (const v of this.vehicles) {
      if (v.health.condition === 'destroyed') continue;
      const dist = Math.hypot(v.state.x - playerPos.x, v.state.z - playerPos.z);
      if (dist > 68) continue;
      // En conduite active, priorité maximale ; sinon véhicule récemment utilisé (< 30s) ou dans le garage
      const activeOrRecent =
        v === this.driving ||
        v.origin.kind === 'garage' ||
        v.idleSince < 0 ||
        this.game.time - v.idleSince < 30;
      if (!activeOrRecent) continue;
      out.push({
        x: v.state.x,
        y: v.state.y,
        z: v.state.z,
        yaw: v.state.yaw,
        halfW: v.spec.halfW,
        halfL: v.spec.halfL,
        motorcycle: v.spec.kind === 'motorcycle',
        headlightLBroken: !!v.damageMask.headlightL,
        headlightRBroken: !!v.damageMask.headlightR,
        priority: v === this.driving ? -10 : 5 + dist,
      });
    }
    return out;
  }

  /** Souffle d'explosion (grenade, roquette) sur les véhicules proches. */
  blast(pos: Vec3, radius: number, byPlayer: boolean): void {
    for (const v of this.vehicles) {
      const d = Math.hypot(v.state.x - pos.x, v.state.z - pos.z);
      if (d < radius) applyVehicleDamage(this, v, 140 * (1 - d / radius), byPlayer);
    }
  }

  /** Un véhicule du trafic a percuté le joueur au volant. */
  trafficHit(damage: number, pushX: number, pushZ: number): void {
    const v = this.driving;
    if (!v) return;
    applyVehicleDamage(this, v, damage * 1.5, false);
    const k = 1 / Math.max(1, v.spec.mass);
    v.state.vx += pushX * k;
    v.state.vz += pushZ * k;
    this.shake = Math.min(1.4, this.shake + 0.5);
    this.vibrate(140);
  }

  hurtPlayer(amount: number): void {
    if (!(amount > 0)) return;
    this.game.damage(this.game.player, amount, this.accidentSource(), false, 'melee');
  }

  /** Source fictive des dégâts d'accident (jamais absorbés par la carrosserie). */
  accidentSource(name = 'ACCIDENT'): Actor {
    return { ...this.game.player, id: -98, name, team: 1, player: false } as Actor;
  }

  vibrate(ms: number): void {
    const g = this.game;
    if (!g.mobile || g.settings.vibration === false || g.settings.reduceMotion) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(ms);
  }

  // ── Lecture pour le reste du jeu ─────────────────────────────────────────

  /** Véhicules immobiles ou abandonnés que le trafic doit contourner. */
  trafficObstacles(): readonly Vec3[] {
    this.obstacleCache.length = 0;
    let poolIdx = 0;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v === this.driving || v.health.condition === 'destroyed' || v.origin.kind === 'traffic') continue;
      const slot = this.obstaclePool[poolIdx] ?? (this.obstaclePool[poolIdx] = { x: 0, y: 0, z: 0 });
      poolIdx++;
      slot.x = v.state.x;
      slot.y = v.state.y;
      slot.z = v.state.z;
      this.obstacleCache.push(slot);
    }
    return this.obstacleCache;
  }

  /** Véhicules en mouvement (pour l'esquive des piétons). */
  movingBodies(): readonly MovingBody[] {
    this.bodyCache.length = 0;
    let poolIdx = 0;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.health.condition === 'destroyed' || vehicleSpeed(v.state) < 3.5) continue;
      const slot = this.bodyPool[poolIdx] ?? (this.bodyPool[poolIdx] = { x: 0, z: 0, vx: 0, vz: 0, halfW: 0 });
      poolIdx++;
      slot.x = v.state.x;
      slot.z = v.state.z;
      slot.vx = v.state.vx;
      slot.vz = v.state.vz;
      slot.halfW = v.spec.halfW;
      this.bodyCache.push(slot);
    }
    return this.bodyCache;
  }

  hud(): VehicleHud | null {
    const v = this.driving;
    if (!v) return null;
    return {
      label: v.customLabel ?? VEHICLE_LABELS[v.variant],
      hp: Math.ceil(v.health.hp),
      max: v.health.max,
      speedKmh: Math.round(vehicleSpeed(v.state) * 3.6),
      condition: v.health.condition,
      fuse: fuseLeft(v.health),
      boost: v.input.boost,
      motorcycle: v.spec.kind === 'motorcycle',
    };
  }

  /** Boîtes de collision dynamiques des véhicules actifs (y compris ceux garés au garage). */
  vehicleBoxes(): readonly Box[] {
    this.boxCache.length = 0;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.box.solid && v.health.condition !== 'destroyed') this.boxCache.push(v.box);
    }
    return this.boxCache;
  }

  /** État résumé des véhicules actuellement présents au garage ou gérés pour les slots du joueur. */
  garageSummary(): { slotIndex: 0 | 1; modelId: PersonalVehicleModelId; label: string; condition: VehicleCondition; hp: number; maxHp: number; x: number; z: number }[] {
    const out: { slotIndex: 0 | 1; modelId: PersonalVehicleModelId; label: string; condition: VehicleCondition; hp: number; maxHp: number; x: number; z: number }[] = [];
    for (const v of this.vehicles) {
      if (v.origin.kind !== 'garage') continue;
      out.push({
        slotIndex: v.origin.slotIndex,
        modelId: v.origin.modelId,
        label: v.customLabel ?? VEHICLE_LABELS[v.variant],
        condition: v.health.condition,
        hp: Math.ceil(v.health.hp),
        maxHp: v.health.max,
        x: v.state.x,
        z: v.state.z,
      });
    }
    return out.sort((a, b) => a.slotIndex - b.slotIndex);
  }

  /** Parcourt les groupes visuels actifs des véhicules pour l'interpolation 120→affichage Hz. */
  visitVisuals(cb: (obj: T.Object3D) => void): void {
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.mesh.group.visible) cb(v.mesh.group);
    }
  }

  /** Remet toute la flotte à sa place (fin de session). */
  reset(): void {
    if (this.driving) this.driving = null;
    for (const v of [...this.vehicles]) this.returnToOrigin(v, true);
    this.skids.clear();
    this.updateAudio(null);
    this.wasDriving = false;
  }

  dispose(): void {
    this.reset();
    this.skids.dispose();
    this.charredMat.dispose();
    this.game.scene.remove(this.root);
  }
}
