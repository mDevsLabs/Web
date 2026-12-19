import * as T from 'three';
import type { Game } from '../game.ts';
import { clamp, damp, circleBlocked } from '../math.ts';
import { combineCollisionBoxes } from '../spatial.ts';
import { advanceWalkPhase, computeGaitPose } from '../render/character-gait.ts';
const truckColliderBuf: Box[] = [];
import { aimSoldierArms } from '../render/soldier-pose.ts';
import { WEAPONS, type Box, type Vec2, type Vec3 } from '../types.ts';
import { disposeModel, type SoldierVisual } from '../world.ts';
import type { BlackowlCityData } from './city-generator.ts';
import {
  applyCargoTransitShock,
  consumeNpcWarehouseStock,
  getCargoWeightKg,
  getNextPendingParcel,
  getTruckParcels,
  loadHeldParcelIntoTruck,
  takeParcelFromTruck,
  type LogisticsState,
  type ParcelItem,
} from './logistics-contracts.ts';
import { createBlackworldNpcVisual } from './npc-visuals.ts';
import { BLACKOWL_HALF } from './districts.ts';
import { buildParcelVisualMesh } from './parcel-carry.ts';
import type { ActiveCrossingBlock } from './tram-controller.ts';
import {
  TRUCK_LENGTH,
  TRUCK_MAX_CARGO_SLOTS,
  TRUCK_WIDTH,
  WAREHOUSE_HUB,
  computeTruckRoutePoints,
  sampleTruckRouteAt,
  type DeliveryDestinationSpec,
  type ParcelKind,
} from './truck-layout.ts';
import { buildTruckVisual, type TruckVisual } from './truck-mesh.ts';
import {
  computeTruckPurePursuitSteer,
  createTruckPhysicsState,
  isTruckAccessOpen,
  setTruckCargoBayOpen,
  setTruckGear,
  stepTruckPhysics,
  toggleTruckCargoBay,
  type TruckCameraMode,
  type TruckPhysicsState,
} from './truck-physics.ts';

import type { TruckSystem } from './truck-controller.ts';

export type TruckAction =
  | 'camera'
  | 'gear'
  | 'gear_d'
  | 'gear_n'
  | 'gear_r'
  | 'parking_brake'
  | 'tailgate'
  | 'gps_assist'
  | 'blinker_left'
  | 'blinker_right'
  | 'hazards'
  | 'headlights'
  | 'wipers'
  | 'horn'
  | 'recall_truck'
  | 'exit';

export interface TruckPromptOption {
  kind: 'truck_drive' | 'truck_exit' | 'truck_tailgate' | 'truck_load' | 'truck_unload';
  label: string;
  sublabel: string;
  unitId: string;
}

export interface TruckQuickContractSummary {
  id: string;
  title: string;
  tierLabel: string;
  parcelCount: number;
  rewardBw: number;
  rewardXp: number;
  timeLimitSec: number | null;
  firstDestination: string;
}

export interface TruckHudSnapshot {
  unitId: string;
  unitCode: string;
  speedKmh: number;
  speedLimitKmh: number;
  overspeed: boolean;
  gear: 'D' | 'N' | 'R';
  parkingBrake: boolean;
  cargoOpen: boolean;
  cargoMoving: boolean;
  tailgatePos: number;
  lockedByCargoDoor: boolean;
  gpsAssist: boolean;
  gpsSteerOverride: boolean;
  blinker: 'off' | 'left' | 'right';
  hazards: boolean;
  headlights: boolean;
  wipers: boolean;
  cameraMode: TruckCameraMode;
  hullHp: number;
  cargoCount: number;
  maxCargo: number;
  minCargoIntegrity: number;
  nextStopName: string | null;
  nextStopDist: number;
  contractTimeLeftSec: number | null;
  alignedAtDrop: string | null;
  alignedAtDock: boolean;
  activeContractTitle: string | null;
  quickContracts: TruckQuickContractSummary[];
}

export interface TruckMapMarker {
  id: string;
  code: string;
  x: number;
  z: number;
  yaw: number;
  isPlayer: boolean;
  isNpc: boolean;
  isParkedAtDock: boolean;
  hasCargo: boolean;
}

export type NpcTruckPhase =
  | 'loading_at_dock'
  | 'driving_to_drop'
  | 'unloading_walk_in'
  | 'unloading_pause'
  | 'unloading_walk_back'
  | 'returning_to_dock';

export interface NpcCourierActor {
  visual: SoldierVisual;
  droppedCrate: T.Group;
  droppedCrateTimer: number;
  x: number;
  z: number;
  yaw: number;
  walkPhase: number;
  cargoKind: ParcelKind;
}

export interface TruckUnit {
  id: string;
  code: string;
  role: 'player' | 'npc';
  dockId: 'dock-1' | 'dock-2' | 'dock-3';
  state: TruckPhysicsState;
  visual: TruckVisual;
  npcCargoKinds: ParcelKind[];
  // Navigation & IA
  routePoints: Vec2[];
  npcPhase: NpcTruckPhase;
  phaseTimer: number;
  routeProgressS: number;
  targetDest: DeliveryDestinationSpec | null;
  stopsRemaining: number;
  courier: NpcCourierActor | null;
  hornCooldown: number;
}


  /** Recalcule l'itinéraire GPS actif vers le prochain point de tournée. */
export function syncGpsRoute(
    self: TruckSystem,origin: Vec2): void {
    const nextP = getNextPendingParcel(self.logistics);
    let targetPos: Vec2 | null = null;
    let targetKey = '';

    if (nextP) {
      if (nextP.status === 'truck') {
        targetPos = nextP.truckParkPose;
        targetKey = nextP.id;
      } else if (nextP.status === 'rack' || nextP.status === 'ground') {
        targetPos = { x: nextP.worldX, z: nextP.worldZ };
        targetKey = `rack-${nextP.id}`;
      }
    } else if (self.logistics.activeContract?.completed) {
      targetPos = WAREHOUSE_HUB.docks[0].parkPose;
      targetKey = 'return-hub';
    }

    if (!targetPos) {
      self.activeGpsRoute = [];
      self.routeRefreshCacheKey.destId = '';
      return;
    }

    const qx = Math.round(origin.x / 18);
    const qz = Math.round(origin.z / 18);
    if (
      self.routeRefreshCacheKey.destId !== targetKey ||
      Math.abs(self.routeRefreshCacheKey.quantizedX - qx) >= 2 ||
      Math.abs(self.routeRefreshCacheKey.quantizedZ - qz) >= 2 ||
      self.activeGpsRoute.length < 2
    ) {
      self.routeRefreshCacheKey.destId = targetKey;
      self.routeRefreshCacheKey.quantizedX = qx;
      self.routeRefreshCacheKey.quantizedZ = qz;
      self.activeGpsRoute = computeTruckRoutePoints(origin, targetPos);
    }
  }

export function hasObstacleAhead(
    self: TruckSystem,u: TruckUnit, tramCrossings: readonly ActiveCrossingBlock[]): boolean {
    const fwdX = Math.sin(u.state.yaw);
    const fwdZ = Math.cos(u.state.yaw);

    // 1. Passages tramway R24 actifs devant le camion
    for (const cr of tramCrossings) {
      const dx = cr.x - u.state.x;
      const dz = cr.z - u.state.z;
      const along = dx * fwdX + dz * fwdZ;
      const perp = Math.abs(dx * fwdZ - dz * fwdX);
      if (along > 3.5 && along < 16.5 && perp < 7.5) {
        return true;
      }
    }

    // 2. Autres camions, bus, trams & joueur devant le camion
    const player = self.game.player;
    const checks: { x: number; z: number }[] = [
      ...self.units.filter((o) => o !== u).map((o) => ({ x: o.state.x, z: o.state.z })),
      ...(self.game.blackworld?.buses.trafficObstacles() ?? []),
      ...(self.game.blackworld?.vehicles.trafficObstacles() ?? []),
    ];
    if (player.alive && !self.drivingUnit) checks.push({ x: player.x, z: player.z });

    for (const ob of checks) {
      const dx = ob.x - u.state.x;
      const dz = ob.z - u.state.z;
      const along = dx * fwdX + dz * fwdZ;
      const perp = Math.abs(dx * fwdZ - dz * fwdX);
      if (along > 3.0 && along < 12.5 && perp < 2.9) {
        return true;
      }
    }
    return false;
  }

export function stepNpcTruck(
    self: TruckSystem,u: TruckUnit, dt: number, tramCrossings: readonly ActiveCrossingBlock[]): void {
    const st = u.state;
    u.phaseTimer = Math.max(0, u.phaseTimer - dt);

    if (u.npcPhase === 'loading_at_dock') {
      st.parkingBrake = true;
      st.gear = 'N';
      st.hazards = true;
      setTruckCargoBayOpen(st, u.phaseTimer > 2.2);
      stepTruckPhysics(st, { throttle: false, brake: false, steerLeft: false, steerRight: false }, dt);
      if (u.phaseTimer <= 0 && !isTruckAccessOpen(st)) {
        const nextDest = self.pickRandomDestination(Math.floor(self.timeSec * 10 + self.units.indexOf(u) * 17));
        if (nextDest) {
          consumeNpcWarehouseStock(self.logistics, 1);
          const k: ParcelKind = self.units.indexOf(u) % 3 === 0 ? 'urgent' : 'standard';
          u.npcCargoKinds = [k, 'standard'];
          if (u.courier) u.courier.cargoKind = k;
          u.targetDest = nextDest;
          u.stopsRemaining = 2;
          u.routePoints = computeTruckRoutePoints({ x: st.x, z: st.z }, nextDest.truckParkPose);
          u.routeProgressS = 0;
          st.hazards = false;
          st.parkingBrake = false;
          st.gear = 'D';
          u.npcPhase = 'driving_to_drop';
        } else {
          u.phaseTimer = 4;
        }
      }
      return;
    }

    if (u.npcPhase === 'driving_to_drop' || u.npcPhase === 'returning_to_dock') {
      const blocked = hasObstacleAhead(self, u, tramCrossings);
      st.parkingBrake = false;
      st.gear = 'D';
      st.hazards = false;
      setTruckCargoBayOpen(st, false);

      const pp = computeTruckPurePursuitSteer(st, u.routePoints);
      const goal = u.routePoints[u.routePoints.length - 1];
      const distToGoal = goal ? Math.hypot(goal.x - st.x, goal.z - st.z) : 999;

      st.gpsAssist = true;
      const shouldSlow = distToGoal < 14;
      const npcCruiseCap = shouldSlow ? 4.2 : 8.2;
      const res = stepTruckPhysics(
        st,
        {
          throttle: !blocked && Math.abs(st.speed) < npcCruiseCap,
          brake: blocked || (shouldSlow && Math.abs(st.speed) > 4.2),
          steerLeft: false,
          steerRight: false,
        },
        dt,
        { routePoints: u.routePoints }
      );
      void res;

      if (blocked && u.hornCooldown <= 0) {
        u.hornCooldown = 5.5;
        const dPlayer = Math.hypot(st.x - self.game.player.x, st.z - self.game.player.z);
        if (dPlayer < 32) self.game.audio.busHorn?.(dPlayer);
      }

      if (distToGoal < 5.2 || pp.done) {
        st.speed = 0;
        st.parkingBrake = true;
        st.gear = 'N';
        if (u.npcPhase === 'driving_to_drop' && u.targetDest) {
          st.hazards = true;
          setTruckCargoBayOpen(st, true);
          u.npcPhase = 'unloading_walk_in';
          if (u.courier) {
            const back = self.getCargoZoneWorld(u);
            u.courier.x = back.x;
            u.courier.z = back.z;
            u.courier.visual.root.visible = true;
            u.courier.visual.carryingParcel = true;
            if (u.courier.visual.carriedParcel) u.courier.visual.carriedParcel.visible = true;
          }
        } else {
          // Arrivée au Quai 03 entrepôt : recalage propre au quai et réapprovisionnement
          const dock = WAREHOUSE_HUB.docks[2];
          st.x = dock.parkPose.x;
          st.z = dock.parkPose.z;
          st.yaw = dock.parkPose.yaw;
          st.hazards = true;
          setTruckCargoBayOpen(st, true);
          u.phaseTimer = 9.0;
          u.npcPhase = 'loading_at_dock';
        }
      }
      return;
    }

    // Phases déchargement à pied du PNJ livreur (hayon abaissé + feux de détresse)
    st.parkingBrake = true;
    st.hazards = true;
    setTruckCargoBayOpen(st, true);
    stepTruckPhysics(st, { throttle: false, brake: false, steerLeft: false, steerRight: false }, dt);
    stepTruckCourier(self, u, dt);
  }

export function stepTruckCourier(
    self: TruckSystem,u: TruckUnit, dt: number): void {
    const c = u.courier;
    const dest = u.targetDest;
    if (!c || !dest) return;

    if (c.droppedCrateTimer > 0) {
      c.droppedCrateTimer -= dt;
      if (c.droppedCrateTimer <= 0) c.droppedCrate.visible = false;
    }

    const back = self.getCargoZoneWorld(u);
    let targetX = back.x;
    let targetZ = back.z;

    if (u.npcPhase === 'unloading_walk_in') {
      // Passe par l'entrée de façade (déclenche BuildingDoorSystem auto-open) puis comptoir
      const distEntry = Math.hypot(c.x - dest.entryPoint.x, c.z - dest.entryPoint.z);
      const nearAnchor = Math.hypot(c.x - dest.dropAnchor.x, c.z - dest.dropAnchor.z);
      if (dest.dropAnchor.isInterior && distEntry > 1.8 && nearAnchor > 3.2) {
        targetX = dest.entryPoint.x;
        targetZ = dest.entryPoint.z;
      } else {
        targetX = dest.dropAnchor.x;
        targetZ = dest.dropAnchor.z;
      }
    } else if (u.npcPhase === 'unloading_walk_back') {
      const distBack = Math.hypot(c.x - back.x, c.z - back.z);
      const distEntry = Math.hypot(c.x - dest.entryPoint.x, c.z - dest.entryPoint.z);
      if (dest.dropAnchor.isInterior && distBack > 5.0 && c.z < dest.entryPoint.z - 0.5 && distEntry > 1.8) {
        targetX = dest.entryPoint.x;
        targetZ = dest.entryPoint.z;
      } else {
        targetX = back.x;
        targetZ = back.z;
      }
    }

    let moveSpeed = 0;
    if (u.npcPhase === 'unloading_pause') {
      if (u.phaseTimer <= 0) {
        c.visual.carryingParcel = false;
        if (c.visual.carriedParcel) c.visual.carriedParcel.visible = false;
        c.droppedCrate.visible = true;
        c.droppedCrate.position.set(dest.dropAnchor.x, dest.dropAnchor.y + 0.16, dest.dropAnchor.z);
        c.droppedCrateTimer = 4.2;
        if (u.npcCargoKinds.length > 0) u.npcCargoKinds.pop();
        u.npcPhase = 'unloading_walk_back';
      }
    } else {
      const dx = targetX - c.x;
      const dz = targetZ - c.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.75) {
        if (u.npcPhase === 'unloading_walk_in') {
          u.npcPhase = 'unloading_pause';
          u.phaseTimer = 2.0;
        } else {
          // Livreur remonté en cabine : prépare arrêt suivant ou retour hub
          c.visual.root.visible = false;
          setTruckCargoBayOpen(u.state, false);
          u.state.hazards = false;
          u.stopsRemaining--;
          if (u.stopsRemaining > 0 && u.npcCargoKinds.length > 0) {
            const nextD = self.pickRandomDestination(Math.floor(self.timeSec * 13 + u.stopsRemaining * 7));
            if (nextD) {
              u.targetDest = nextD;
              u.routePoints = computeTruckRoutePoints({ x: u.state.x, z: u.state.z }, nextD.truckParkPose);
              u.npcPhase = 'driving_to_drop';
              return;
            }
          }
          u.targetDest = null;
          u.routePoints = computeTruckRoutePoints({ x: u.state.x, z: u.state.z }, WAREHOUSE_HUB.docks[2].parkPose);
          u.npcPhase = 'returning_to_dock';
        }
      } else {
        const spd = 2.1;
        moveSpeed = spd;
        const step = Math.min(d, spd * dt);
        c.x += (dx / d) * step;
        c.z += (dz / d) * step;
        // Convention SoldierVisual (-Z local vers l'avant)
        c.yaw = Math.atan2(-dx, -dz);
      }
    }

    c.visual.root.position.set(c.x, 0, c.z);
    c.visual.root.rotation.y = c.yaw;
    c.walkPhase = advanceWalkPhase(c.walkPhase, moveSpeed, dt, 'brisk');
    const gait = computeGaitPose(c.walkPhase, moveSpeed, 'brisk', false, 11, self.timeSec);
    c.visual.leftLeg.rotation.x = gait.leftHipX;
    c.visual.rightLeg.rotation.x = gait.rightHipX;
    if (c.visual.leftKnee) c.visual.leftKnee.rotation.x = gait.leftKneeX;
    if (c.visual.rightKnee) c.visual.rightKnee.rotation.x = gait.rightKneeX;
    aimSoldierArms(
      c.visual,
      false,
      'calm',
      self.timeSec,
      11,
      moveSpeed,
      gait,
      0,
      Boolean(c.visual.carryingParcel)
    );
  }

export function stepTruckSystemUpdate(
    self: TruckSystem,
    dt: number,
    playerPos: Vec3,
    eveningFactor: number,
    tramCrossings: readonly ActiveCrossingBlock[],
    dynamicVehicleBoxes: readonly Box[] = []
  ): void {
    self.timeSec += dt;
    self.shockNoticeCooldown = Math.max(0, self.shockNoticeCooldown - dt);

    // Route GPS active dès qu'un contrat est en cours
    const refOrigin: Vec2 = self.drivingUnit
      ? { x: self.drivingUnit.state.x, z: self.drivingUnit.state.z }
      : { x: playerPos.x, z: playerPos.z };
    syncGpsRoute(self, refOrigin);

    // Cadence clignotants & bip
    self.blinkTimer += dt;
    const blinkOn = Math.floor(self.blinkTimer * 2.4) % 2 === 0;
    if (blinkOn !== self.lastBlinkOn) {
      self.lastBlinkOn = blinkOn;
      if (self.drivingUnit && (self.drivingUnit.state.blinker !== 'off' || self.drivingUnit.state.hazards)) {
        self.game.audio.busIndicatorTick?.(blinkOn);
      }
    }

    const staticColliders = self.city.map.props;
    // BL-48 : requête spatiale bornée (~32 m) au lieu de copier/scanner tous les props de la ville.
    const refPos = self.drivingUnit
      ? { x: self.drivingUnit.state.x, z: self.drivingUnit.state.z }
      : { x: playerPos.x, z: playerPos.z };
    const allColliders: readonly Box[] = combineCollisionBoxes(
      staticColliders,
      dynamicVehicleBoxes,
      refPos,
      32,
      truckColliderBuf
    );

    for (const u of self.units) {
      const isDriver = u === self.drivingUnit;
      u.state.cargoMassKg =
        u.role === 'player' ? getCargoWeightKg(self.logistics, u.id) : u.npcCargoKinds.length * 240;

      if (isDriver) {
        const binds = self.game.settings.bindings;
        const fwd =
          (binds?.forward ?? ['KeyZ', 'KeyW', 'ArrowUp']).some((c) => self.game.keys.has(c)) ||
          self.game.touch.gas ||
          self.game.touch.forward > 0.2;
        const bwd =
          (binds?.back ?? ['KeyS', 'ArrowDown']).some((c) => self.game.keys.has(c)) ||
          self.game.touch.brake ||
          self.game.touch.forward < -0.2;
        const left =
          (binds?.left ?? ['KeyQ', 'KeyA', 'ArrowLeft']).some((c) => self.game.keys.has(c)) ||
          self.game.touch.side < -0.2;
        const right =
          (binds?.right ?? ['KeyD', 'ArrowRight']).some((c) => self.game.keys.has(c)) ||
          self.game.touch.side > 0.2;

        if (fwd && u.state.parkingBrake && !isTruckAccessOpen(u.state)) {
          u.state.parkingBrake = false;
        }
        if (u.state.gear === 'N' && fwd && !u.state.parkingBrake && !isTruckAccessOpen(u.state)) {
          u.state.gear = 'D';
        }

        const res = stepTruckPhysics(
          u.state,
          { throttle: fwd, brake: bwd, steerLeft: left, steerRight: right },
          dt,
          { routePoints: self.activeGpsRoute, colliders: allColliders, isPlayer: true }
        );

        if (res.collided) {
          self.game.audio.vehicleImpact?.(0);
        }
        if (res.shockG > 0.22) {
          const loss = applyCargoTransitShock(self.logistics, u.id, res.shockG);
          if (loss >= 3 && self.shockNoticeCooldown <= 0) {
            self.shockNoticeCooldown = 3.2;
            self.game.hooks.event('notice', { text: 'Choc détecté : attention aux colis fragiles en soute !' });
          }
        }

        self.game.audio.updateTruck?.({
          active: true,
          speed: u.state.speed,
          throttle: fwd ? 1 : 0,
          braking: bwd,
          reverse: u.state.gear === 'R' && u.state.speed < -0.15,
          cargoMoving: Math.abs(u.state.tailgatePos - (u.state.cargoOpenTarget ? 1 : 0)) > 0.04,
          interior: self.cameraMode === 'cab',
        });
      } else if (u.role === 'npc') {
        stepNpcTruck(self, u, dt, tramCrossings);
      } else {
        // Camion joueur garé au repos (animations douces de hayon si manipulé à pied)
        stepTruckPhysics(u.state, { throttle: false, brake: false, steerLeft: false, steerRight: false }, dt);
      }

      if (eveningFactor > 0.45 && u.role === 'npc') u.state.headlights = true;

      const cargoKinds: ParcelKind[] =
        u.role === 'player'
          ? getTruckParcels(self.logistics, u.id).map((p) => p.kind)
          : u.npcCargoKinds;
      u.visual.updateVisual(u.state, self.timeSec, isDriver, cargoKinds, 0);
    }

    // Rafraîchit aussi le chrono disparition caisses déposées lorsque camion en route
    for (const u of self.units) {
      if (u.courier && u.courier.droppedCrateTimer > 0 && u.npcPhase !== 'unloading_walk_back' && u.npcPhase !== 'unloading_pause') {
        u.courier.droppedCrateTimer -= dt;
        if (u.courier.droppedCrateTimer <= 0) u.courier.droppedCrate.visible = false;
      }
    }
  }

  /** Boîtes de collision AABB approximatives pour éviter de traverser les camions à pied. */
