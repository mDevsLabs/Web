/**
 * Contrôleur global des camions de livraison BlackFreight (Joueur + Flotte PNJ IA).
 *
 * Calqué sur l'architecture hybride de `bus-controller.ts` :
 *  - Gère 2 porteurs joueur stationnés sur `QUAI 01` et `QUAI 02` à Port-Aigue ;
 *  - Gère 4 camions IA effectuant des tournées autonomes Entrepôt <-> Bâtiments/Boutiques
 *    avec feux de détresse, ouverture du hayon arrière et descente d'un PNJ livreur
 *    portant son colis jusque dans les commerces ;
 *  - Pilote la conduite hybride (boîte D/N/R, hayon [O], GPS Pure-Pursuit [V],
 *    3 caméras [C] Cabine 1P / Extérieur 3P / Soute, clignotants/détresse/phares/klaxon) ;
 *  - Contrairement au bus/tram, NE confère PAS d'immunité contre les factions hostiles.
 */

import * as T from 'three';
import type { Game } from '../game.ts';
import { clamp, damp, circleBlocked } from '../math.ts';
import { advanceWalkPhase, computeGaitPose } from '../render/character-gait.ts';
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

import {
  type NpcCourierActor,
  type NpcTruckPhase,
  type TruckAction,
  type TruckHudSnapshot,
  type TruckMapMarker,
  type TruckPromptOption,
  type TruckQuickContractSummary,
  type TruckUnit,
  stepTruckSystemUpdate,
  syncGpsRoute,
} from './truck-controller-step.ts';
export type { TruckAction, TruckHudSnapshot, TruckMapMarker, TruckPromptOption, TruckQuickContractSummary };

export class TruckSystem {
  readonly root = new T.Group();
  readonly units: TruckUnit[] = [];
  readonly destinations: DeliveryDestinationSpec[];
  readonly routeRefreshCacheKey = { destId: '', quantizedX: 0, quantizedZ: 0 };
  activeGpsRoute: Vec2[] = [];

  drivingUnit: TruckUnit | null = null;
  cameraMode: TruckCameraMode = 'cab';
  cabLookYawOffset = 0;
  cabLookPitch = 0;
  exteriorOrbitYaw = 0;
  blinkTimer = 0;
  lastBlinkOn = false;
  shockNoticeCooldown = 0;
  timeSec = 0;

  readonly courierGeos: T.BufferGeometry[] = [];
  readonly courierMats: T.Material[] = [];
  readonly colliderCache: Box[] = [];
  readonly obstacleCache: { x: number; y: number; z: number }[] = [];

  constructor(
    readonly game: Game,
    readonly city: BlackowlCityData,
    readonly logistics: LogisticsState
  ) {
    this.root.name = 'TruckFleetSystem';
    game.scene.add(this.root);
    this.destinations = city.logisticsNetwork?.destinations ?? [];
    this.spawnInitialFleet();
  }

  getActiveCourierPositions(): Vec2[] {
    const out: Vec2[] = [];
    for (const u of this.units) {
      if (u.courier && u.courier.visual.root.visible) {
        out.push({ x: u.courier.x, z: u.courier.z });
      }
    }
    return out;
  }

  get isPlayerInTruck(): boolean {
    return this.drivingUnit !== null;
  }

  get isPlayerDriving(): boolean {
    return this.drivingUnit !== null;
  }

  get activeTruckId(): string | null {
    return this.drivingUnit?.id ?? null;
  }

  getActiveGpsRoute(): readonly Vec2[] {
    return this.activeGpsRoute;
  }

  isNpcDockBusy(): boolean {
    return this.units.some((u) => u.role === 'npc' && u.npcPhase === 'loading_at_dock');
  }

  pickRandomDestination(seed: number, preferPort = false): DeliveryDestinationSpec | null {
    if (this.destinations.length === 0) return null;
    const pool = preferPort
      ? this.destinations.filter((d) => d.district === 'port_aigue')
      : this.destinations;
    const list = pool.length > 0 ? pool : this.destinations;
    return list[Math.abs(seed) % list.length] ?? null;
  }

  createCourierActor(seed: number, kind: ParcelKind): NpcCourierActor {
    const archetype = seed % 2 === 0 ? 'courier' : 'postal_worker';
    const visual = createBlackworldNpcVisual('citizen', 'port_aigue', 400 + seed, WEAPONS[3], archetype);
    visual.root.visible = false;
    visual.weapon.visible = false;
    visual.carryingParcel = false;
    this.root.add(visual.root);

    const droppedCrate = buildParcelVisualMesh(kind, this.courierGeos, this.courierMats);
    droppedCrate.visible = false;
    droppedCrate.scale.setScalar(0.85);
    this.root.add(droppedCrate);

    return {
      visual,
      droppedCrate,
      droppedCrateTimer: 0,
      x: WAREHOUSE_HUB.docks[2].parkPose.x,
      z: WAREHOUSE_HUB.docks[2].parkPose.z,
      yaw: 0,
      walkPhase: 0,
      cargoKind: kind,
    };
  }

  spawnInitialFleet(): void {
    // 1. Deux camions joueur prêts aux quais QUAI 01 et QUAI 02
    const playerDocks = WAREHOUSE_HUB.docks.filter((d) => d.role === 'player');
    for (const d of playerDocks) {
      const state = createTruckPhysicsState({
        id: `truck-${d.id}`,
        code: d.truckCode,
        x: d.parkPose.x,
        z: d.parkPose.z,
        yaw: d.parkPose.yaw,
        headlights: false,
      });
      const visual = buildTruckVisual({ code: d.truckCode, isNpc: false });
      this.root.add(visual.root);
      this.units.push({
        id: state.id,
        code: state.code,
        role: 'player',
        dockId: d.id,
        state,
        visual,
        npcCargoKinds: [],
        routePoints: [],
        npcPhase: 'loading_at_dock',
        phaseTimer: 0,
        routeProgressS: 0,
        targetDest: null,
        stopsRemaining: 0,
        courier: null,
        hornCooldown: 0,
      });
    }

    // 2. Quatre camions PNJ IA : IA-01 charge au Quai 03, IA-02..IA-04 déjà en tournée en ville
    const dockNpc = WAREHOUSE_HUB.docks.find((d) => d.role === 'npc') ?? WAREHOUSE_HUB.docks[2];
    for (let i = 0; i < 4; i++) {
      const code = `IA-0${i + 1}`;
      const id = `truck-npc-${i + 1}`;
      const startDest = this.pickRandomDestination(i * 19 + 3, i === 1);
      const isDockUnit = i === 0;
      const route =
        startDest && !isDockUnit
          ? computeTruckRoutePoints(WAREHOUSE_HUB.docks[2].parkPose, startDest.truckParkPose)
          : [];
      const initS = route.length > 4 ? Math.min(route.length * 1.4, (i * 55) % Math.max(40, route.length * 2.2)) : 0;
      const sample =
        !isDockUnit && route.length >= 2
          ? sampleTruckRouteAt(route, initS)
          : { x: dockNpc.parkPose.x, z: dockNpc.parkPose.z, yaw: dockNpc.parkPose.yaw, done: false };

      const state = createTruckPhysicsState({
        id,
        code,
        x: sample.x,
        z: sample.z,
        yaw: sample.yaw,
        headlights: false,
      });
      state.parkingBrake = isDockUnit;
      state.gear = isDockUnit ? 'N' : 'D';
      state.cargoOpenTarget = isDockUnit;
      state.cargoDoorPos = isDockUnit ? 1 : 0;
      state.tailgatePos = isDockUnit ? 1 : 0;

      const visual = buildTruckVisual({ code, isNpc: true });
      this.root.add(visual.root);

      const cargoKind: ParcelKind = i % 3 === 0 ? 'urgent' : i % 2 === 0 ? 'fragile' : 'standard';
      const npcCargoKinds: ParcelKind[] = [cargoKind, 'standard'];
      const courier = this.createCourierActor(i + 1, cargoKind);

      this.units.push({
        id,
        code,
        role: 'npc',
        dockId: 'dock-3',
        state,
        visual,
        npcCargoKinds,
        routePoints: route,
        npcPhase: isDockUnit ? 'loading_at_dock' : 'driving_to_drop',
        phaseTimer: isDockUnit ? 7.5 : 0,
        routeProgressS: initS,
        targetDest: startDest,
        stopsRemaining: 2,
        courier,
        hornCooldown: 0,
      });
    }
  }

  /** Rappelle le camion principal joueur au Quai 01 si abandonné ou bloqué en ville. */
  recallPlayerTruck(): boolean {
    if (this.drivingUnit) return false;
    const dock = WAREHOUSE_HUB.docks[0];
    const u = this.units.find((x) => x.role === 'player');
    if (!u || !dock) return false;
    u.state.x = dock.parkPose.x;
    u.state.z = dock.parkPose.z;
    u.state.yaw = dock.parkPose.yaw;
    u.state.speed = 0;
    u.state.gear = 'N';
    u.state.parkingBrake = true;
    u.state.hullHp = 100;
    this.game.audio.ui();
    return true;
  }

  getCargoZoneWorld(u: TruckUnit): { x: number; z: number } {
    const backOffset = -(TRUCK_LENGTH * 0.5 + 0.65);
    return {
      x: u.state.x + Math.sin(u.state.yaw) * backOffset,
      z: u.state.z + Math.cos(u.state.yaw) * backOffset,
    };
  }

  getCabZoneWorld(u: TruckUnit): { x: number; z: number } {
    const cabFwd = 2.15;
    const cosY = Math.cos(u.state.yaw);
    const sinY = Math.sin(u.state.yaw);
    return {
      x: u.state.x + 1.35 * cosY + cabFwd * sinY,
      z: u.state.z - 1.35 * sinY + cabFwd * cosY,
    };
  }

  findClosestPlayerTruck(pos: Vec3, maxDist: number): TruckUnit | null {
    let best: TruckUnit | null = null;
    let bestD = maxDist;
    for (const u of this.units) {
      if (u.role !== 'player') continue;
      const d = Math.hypot(pos.x - u.state.x, pos.z - u.state.z);
      if (d < bestD) {
        bestD = d;
        best = u;
      }
    }
    return best;
  }

  findParcelToUnload(u: TruckUnit, pos: Vec3): ParcelItem | null {
    const onboard = getTruckParcels(this.logistics, u.id);
    if (onboard.length === 0) return null;
    let best = onboard[0];
    let bestD = Infinity;
    for (const p of onboard) {
      const d = Math.hypot(pos.x - p.dropAnchor.x, pos.z - p.dropAnchor.z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  promptFor(playerPos: Vec3): TruckPromptOption | null {
    if (this.drivingUnit) {
      return {
        kind: 'truck_exit',
        label: 'QUITTER LE VOLANT',
        sublabel:
          Math.abs(this.drivingUnit.state.speed) * 3.6 < 4.5
            ? 'ARRÊTÉ · DESCENDRE DU CAMION'
            : 'IMMOBILISEZ LE CAMION (< 4 KM/H)',
        unitId: this.drivingUnit.id,
      };
    }

    const nearby = this.findClosestPlayerTruck(playerPos, 6.2);
    if (!nearby) return null;

    const rear = this.getCargoZoneWorld(nearby);
    const rearDist = Math.hypot(playerPos.x - rear.x, playerPos.z - rear.z);
    const cargoList = getTruckParcels(this.logistics, nearby.id);

    // 1. Interaction à l'arrière : Hayon [O]/[E] + Chargement / Déchargement de colis [E]
    if (rearDist < 2.65) {
      if (!nearby.state.cargoOpenTarget || nearby.state.tailgatePos < 0.5) {
        return {
          kind: 'truck_tailgate',
          label: 'OUVRIR HAYON & PORTES',
          sublabel: `${nearby.code} · [E] OU [O] POUR ACCÉDER À LA SOUTE`,
          unitId: nearby.id,
        };
      }
      if (this.logistics.heldParcelId && cargoList.length < TRUCK_MAX_CARGO_SLOTS) {
        return {
          kind: 'truck_load',
          label: 'CHARGER LE COLIS EN SOUTE',
          sublabel: `${nearby.code} · ${cargoList.length}/${TRUCK_MAX_CARGO_SLOTS} PLACES OCCUPÉES`,
          unitId: nearby.id,
        };
      }
      if (!this.logistics.heldParcelId && cargoList.length > 0) {
        const nextP = this.findParcelToUnload(nearby, playerPos) ?? cargoList[0];
        return {
          kind: 'truck_unload',
          label: `PRENDRE : ${nextP.label.toUpperCase()}`,
          sublabel: `DEST. : ${nextP.destinationName}`,
          unitId: nearby.id,
        };
      }
      return {
        kind: 'truck_tailgate',
        label: 'FERMER HAYON & PORTES',
        sublabel: `${nearby.code} · VERROUILLER POUR PRENDRE LA ROUTE`,
        unitId: nearby.id,
      };
    }

    // 2. Interaction côté cabine : Monter au volant
    const cab = this.getCabZoneWorld(nearby);
    const cabDist = Math.hypot(playerPos.x - cab.x, playerPos.z - cab.z);
    const centerDist = Math.hypot(playerPos.x - nearby.state.x, playerPos.z - nearby.state.z);
    if (cabDist < 3.1 || centerDist < 4.2) {
      if (this.logistics.heldParcelId) {
        return {
          kind: 'truck_tailgate',
          label: 'DÉPOSEZ D’ABORD LE COLIS À L’ARRIÈRE',
          sublabel: `${nearby.code} · CONTOURNEZ VERS LE HAYON OU [G] POSER AU SOL`,
          unitId: nearby.id,
        };
      }
      return {
        kind: 'truck_drive',
        label: `MONTER AU VOLANT (${nearby.code})`,
        sublabel: `${cargoList.length} COLIS CHARGÉ${cargoList.length > 1 ? 'S' : ''} · BOÎTE D/N/R · GPS [V]`,
        unitId: nearby.id,
      };
    }

    return null;
  }

  interact(playerPos: Vec3): boolean {
    if (this.drivingUnit) {
      return this.exitDriver();
    }
    const prompt = this.promptFor(playerPos);
    if (!prompt) return false;
    const u = this.units.find((x) => x.id === prompt.unitId);
    if (!u) return false;

    if (prompt.kind === 'truck_tailgate') {
      toggleTruckCargoBay(u.state);
      this.game.audio.truckTailgate?.(u.state.cargoOpenTarget);
      return true;
    }
    if (prompt.kind === 'truck_load') {
      const loaded = loadHeldParcelIntoTruck(this.logistics, u.id, TRUCK_MAX_CARGO_SLOTS);
      if (!loaded) return false;
      this.game.audio.tone(420, 0.09, 'triangle', 0.11);
      this.game.hooks.event('notice', {
        text: `Colis chargé dans ${u.code} → ${loaded.destinationName}. Fermez le hayon [O] avant de partir.`,
      });
      return true;
    }
    if (prompt.kind === 'truck_unload') {
      const target = this.findParcelToUnload(u, playerPos);
      const taken = takeParcelFromTruck(this.logistics, u.id, target?.id);
      if (!taken) return false;
      this.game.audio.tone(520, 0.08, 'sine', 0.1);
      this.game.hooks.event('notice', {
        text: `Colis pris : ${taken.label} → Déposez-le : ${taken.dropAnchor.label}`,
      });
      return true;
    }
    if (prompt.kind === 'truck_drive') {
      if (this.logistics.heldParcelId) {
        this.game.hooks.event('notice', { text: 'Chargez le colis par le hayon arrière ou posez-le [G] avant de conduire.' });
        return true;
      }
      return this.boardDriver(u);
    }
    return false;
  }

  boardDriver(u: TruckUnit): boolean {
    const g = this.game;
    this.drivingUnit = u;
    this.cameraMode = 'cab';
    this.cabLookYawOffset = 0;
    this.cabLookPitch = 0;
    this.exteriorOrbitYaw = 0;

    u.state.cabDoorTarget = false;
    u.state.hazards = false;
    g.gun.visible = false;
    g.aimAmount = 0;
    g.crouchToggled = false;
    g.isSprinting = false;
    g.audio.ui();

    const cargoCount = getTruckParcels(this.logistics, u.id).length;
    g.hooks.event('notice', {
      text: `${u.code} · [Space] Frein de parc, [R] Boîte D/N/R, [O] Hayon, [V] GPS Auto, [C] Caméra · ${cargoCount} colis`,
    });
    return true;
  }

  exitDriver(): boolean {
    if (!this.drivingUnit) return false;
    const u = this.drivingUnit;
    if (Math.abs(u.state.speed) * 3.6 >= 4.5) {
      this.game.hooks.event('notice', { text: 'Immobilisez le camion (< 4 km/h) avant de descendre.' });
      return false;
    }
    u.state.speed = 0;
    u.state.parkingBrake = true;
    u.state.hornActive = false;

    const cosY = Math.cos(u.state.yaw);
    const sinY = Math.sin(u.state.yaw);
    const candidates: readonly [number, number][] = [
      [1.75, 2.0],
      [-1.75, 2.0],
      [0, -4.6],
    ];
    const gh = this.game.world.map.groundHeight;
    const cols = this.game.collisionBoxes({ x: u.state.x, z: u.state.z }, 6);
    const maxBound = BLACKOWL_HALF - 4;
    let spot: { x: number; z: number } | null = null;
    for (const [lx, lz] of candidates) {
      const ex = u.state.x + lx * cosY + lz * sinY;
      const ez = u.state.z - lx * sinY + lz * cosY;
      // Ne descend pas dans un mur/décor : on teste la ligne de vue du point de
      // sortie (auparavant le premier candidat était pris sans vérification).
      if (
        Math.abs(ex) < maxBound &&
        Math.abs(ez) < maxBound &&
        !circleBlocked({ x: ex, z: ez }, 0.36, cols, (gh ? gh(ex, ez, 0) : 0) + 0.05, 1.6)
      ) {
        spot = { x: ex, z: ez };
        break;
      }
    }
    if (!spot) spot = { x: u.state.x, z: u.state.z };
    this.game.player.x = spot.x;
    this.game.player.z = spot.z;
    // Hauteur dérivée du sol (et non 0 codé en dur : un viaduc/quai laissait
    // le joueur spawner sous le tablier).
    this.game.player.y = gh ? gh(spot.x, spot.z, 0) : 0;
    this.game.player.vx = 0;
    this.game.player.vz = 0;
    this.game.player.yaw = u.state.yaw + Math.PI;
    this.game.player.pitch = 0;
    this.game.gun.visible = !this.logistics.heldParcelId;

    this.drivingUnit = null;
    this.game.audio.updateTruck?.({
      active: false,
      speed: 0,
      throttle: 0,
      braking: false,
      reverse: false,
      cargoMoving: false,
      interior: false,
    });
    this.game.audio.ui();
    return true;
  }

  forceExit(): void {
    if (!this.drivingUnit) return;
    this.drivingUnit.state.speed = 0;
    this.drivingUnit.state.parkingBrake = true;
    this.drivingUnit = null;
    this.game.gun.visible = !this.logistics.heldParcelId;
    this.game.audio.updateTruck?.({
      active: false,
      speed: 0,
      throttle: 0,
      braking: false,
      reverse: false,
      cargoMoving: false,
      interior: false,
    });
  }

  handleAction(action: TruckAction): boolean {
    if (action === 'recall_truck') return this.recallPlayerTruck();
    if (!this.drivingUnit) return false;
    const u = this.drivingUnit;
    const st = u.state;

    switch (action) {
      case 'exit':
        return this.exitDriver();
      case 'camera':
        this.cameraMode = this.cameraMode === 'cab' ? 'exterior' : this.cameraMode === 'exterior' ? 'cargo' : 'cab';
        this.cabLookYawOffset = 0;
        this.cabLookPitch = 0;
        this.exteriorOrbitYaw = 0;
        this.game.audio.ui();
        return true;
      case 'gear': {
        const next = st.gear === 'N' ? 'D' : st.gear === 'D' ? 'R' : 'N';
        if (setTruckGear(st, next)) {
          this.game.audio.ui();
          return true;
        }
        return false;
      }
      case 'gear_d':
        if (setTruckGear(st, 'D')) {
          this.game.audio.ui();
          return true;
        }
        return false;
      case 'gear_n':
        if (setTruckGear(st, 'N')) {
          this.game.audio.ui();
          return true;
        }
        return false;
      case 'gear_r':
        if (setTruckGear(st, 'R')) {
          this.game.audio.ui();
          return true;
        }
        return false;
      case 'parking_brake':
        st.parkingBrake = !st.parkingBrake;
        this.game.audio.burst?.(0.09, 950, 0.07);
        return true;
      case 'tailgate': {
        if (!toggleTruckCargoBay(st)) {
          this.game.hooks.event('notice', { text: 'Arrêtez le camion avant d’ouvrir le hayon arrière.' });
          return false;
        }
        this.game.audio.truckTailgate?.(st.cargoOpenTarget);
        return true;
      }
      case 'gps_assist':
        st.gpsAssist = !st.gpsAssist;
        this.game.audio.ui();
        this.game.hooks.event('notice', {
          text: st.gpsAssist
            ? 'Assistance GPS activée : le volant suit votre tournée (reprise libre au volant).'
            : 'Assistance GPS coupée : conduite 100 % manuelle.',
        });
        return true;
      case 'blinker_left':
        st.blinker = st.blinker === 'left' ? 'off' : 'left';
        this.game.audio.ui();
        return true;
      case 'blinker_right':
        st.blinker = st.blinker === 'right' ? 'off' : 'right';
        this.game.audio.ui();
        return true;
      case 'hazards':
        st.hazards = !st.hazards;
        this.game.audio.ui();
        return true;
      case 'headlights':
        st.headlights = !st.headlights;
        this.game.audio.ui();
        return true;
      case 'wipers':
        st.wipers = !st.wipers;
        this.game.audio.ui();
        return true;
      case 'horn':
        this.game.audio.busHorn?.(0);
        return true;
    }
  }

  handleKeyDown(code: string): boolean {
    if (!this.drivingUnit) return false;
    if (code === 'KeyE') return this.interact(this.game.player);
    if (code === 'KeyC') return this.handleAction('camera');
    if (code === 'Space') return this.handleAction('parking_brake');
    if (code === 'KeyO') return this.handleAction('tailgate');
    if (code === 'KeyR') return this.handleAction('gear');
    if (code === 'KeyV') return this.handleAction('gps_assist');
    if (code === 'KeyG') return this.handleAction('blinker_left');
    if (code === 'KeyY') return this.handleAction('blinker_right');
    if (code === 'KeyU') return this.handleAction('hazards');
    if (code === 'KeyF') return this.handleAction('headlights');
    if (code === 'KeyB') return this.handleAction('wipers');
    if (code === 'KeyH') return this.handleAction('horn');
    return false;
  }

  applyLook(dx: number, dy: number): void {
    const sens = 0.002 * this.game.settings.sensitivity;
    const inv = this.game.settings.invertY ? -1 : 1;
    if (this.cameraMode === 'exterior') {
      this.exteriorOrbitYaw -= dx * sens;
      this.cabLookPitch = clamp(this.cabLookPitch - dy * sens * inv, -0.55, 0.25);
    } else {
      this.cabLookYawOffset = clamp(this.cabLookYawOffset - dx * sens, -1.9, 1.9);
      this.cabLookPitch = clamp(this.cabLookPitch - dy * sens * inv, -0.75, 0.72);
    }
  }

  updatePlayerInTruck(dt: number): void {
    const u = this.drivingUnit;
    if (!u) return;
    const g = this.game;
    const p = g.player;
    g.gun.visible = false;
    g.aimAmount = 0;

    const cosY = Math.cos(u.state.yaw);
    const sinY = Math.sin(u.state.yaw);
    const eyeLocal = u.visual.cabEyeLocal;
    const wx = u.state.x + eyeLocal.x * cosY + eyeLocal.z * sinY;
    const wz = u.state.z - eyeLocal.x * sinY + eyeLocal.z * cosY;
    const wy = eyeLocal.y;

    p.x = wx;
    p.y = wy - 1.55;
    p.z = wz;
    p.vx = Math.sin(u.state.yaw) * u.state.speed;
    p.vz = Math.cos(u.state.yaw) * u.state.speed;
    p.yaw = u.state.yaw + Math.PI;

    if (this.cameraMode === 'cab') {
      g.camera.position.set(wx, wy, wz);
      g.camera.rotation.set(this.cabLookPitch, u.state.yaw + Math.PI + this.cabLookYawOffset, 0, 'YXZ');
    } else if (this.cameraMode === 'cargo') {
      // Vue soute & hayon : pratique pour reculer au quai ou inspecter les colis chargés
      const cLocal = u.visual.cargoEyeLocal;
      const cx = u.state.x + cLocal.x * cosY + cLocal.z * sinY;
      const cz = u.state.z - cLocal.x * sinY + cLocal.z * cosY;
      g.camera.position.set(cx, cLocal.y, cz);
      const lookX = u.state.x + sinY * 0.5;
      const lookZ = u.state.z + cosY * 0.5;
      g.camera.lookAt(lookX, 1.25, lookZ);
    } else {
      this.exteriorOrbitYaw = damp(this.exteriorOrbitYaw, 0, 1.4, dt);
      const orbitYaw = u.state.yaw + this.exteriorOrbitYaw;
      const camDist = 11.2;
      const camH = 4.1 + Math.sin(clamp(-this.cabLookPitch, -0.3, 0.5)) * 3.5;
      g.camera.position.set(u.state.x - Math.sin(orbitYaw) * camDist, camH, u.state.z - Math.cos(orbitYaw) * camDist);
      g.camera.lookAt(u.state.x, 1.65, u.state.z);
    }
  }

  private syncGpsRoute(origin: Vec2): void { syncGpsRoute(this, origin); }
  update(dt: number, playerPos: Vec3, eveningFactor: number, tramCrossings: readonly ActiveCrossingBlock[], dynamicVehicleBoxes: readonly Box[] = []): void {
    stepTruckSystemUpdate(this, dt, playerPos, eveningFactor, tramCrossings, dynamicVehicleBoxes);
  }
  getColliders(): Box[] {
    const boxes = this.colliderCache;
    while (boxes.length < this.units.length) {
      boxes.push({ x: 0, y: 0, z: 0, w: TRUCK_WIDTH, d: TRUCK_LENGTH, h: 3.1, kind: 'truck' });
    }
    let k = 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u === this.drivingUnit) continue;
      const eastWest = Math.abs(Math.sin(u.state.yaw)) > 0.7;
      const box = boxes[k++];
      box.x = u.state.x;
      box.y = 0;
      box.z = u.state.z;
      box.w = eastWest ? TRUCK_LENGTH : TRUCK_WIDTH;
      box.d = eastWest ? TRUCK_WIDTH : TRUCK_LENGTH;
      box.h = 3.1;
    }
    boxes.length = k;
    return boxes;
  }

  trafficObstacles(): { x: number; y: number; z: number }[] {
    const out = this.obstacleCache;
    while (out.length < this.units.length) out.push({ x: 0, y: 0, z: 0 });
    for (let i = 0; i < this.units.length; i++) {
      const slot = out[i];
      slot.x = this.units[i].state.x;
      slot.y = 0;
      slot.z = this.units[i].state.z;
    }
    out.length = this.units.length;
    return out;
  }

  hudSnapshot(): TruckHudSnapshot | null {
    const u = this.drivingUnit;
    if (!u) return null;
    const st = u.state;
    const cargo = getTruckParcels(this.logistics, u.id);
    const nextP =
      cargo[0] ?? getNextPendingParcel(this.logistics);
    let minInt = 100;
    for (const p of cargo) {
      if (p.integrity < minInt) minInt = p.integrity;
    }

    let nextStopName: string | null = null;
    let nextStopDist = 0;
    let alignedAtDrop: string | null = null;
    if (nextP) {
      nextStopName = `${nextP.destinationName} (${nextP.categoryLabel})`;
      nextStopDist = Math.round(Math.hypot(nextP.truckParkPose.x - st.x, nextP.truckParkPose.z - st.z));
      if (nextStopDist < 7.5 && Math.abs(st.speed) * 3.6 < 4) {
        alignedAtDrop = nextP.destinationName;
      }
    } else if (this.logistics.activeContract?.completed) {
      nextStopName = WAREHOUSE_HUB.name;
      nextStopDist = Math.round(Math.hypot(WAREHOUSE_HUB.docks[0].parkPose.x - st.x, WAREHOUSE_HUB.docks[0].parkPose.z - st.z));
    }

    const alignedAtDock =
      Math.hypot(WAREHOUSE_HUB.docks[0].parkPose.x - st.x, WAREHOUSE_HUB.docks[0].parkPose.z - st.z) < 6.5 ||
      Math.hypot(WAREHOUSE_HUB.docks[1].parkPose.x - st.x, WAREHOUSE_HUB.docks[1].parkPose.z - st.z) < 6.5;

    const c = this.logistics.activeContract;
    const hasRunningContract = Boolean(c && !c.completed);
    const contractTimeLeftSec =
      c && !c.completed && c.timeLimitSec !== null ? Math.max(0, Math.round(c.timeLimitSec - c.elapsedSec)) : null;
    const quickContracts: TruckQuickContractSummary[] = hasRunningContract
      ? []
      : this.logistics.availableContracts.map((item) => ({
          id: item.id,
          title: item.title,
          tierLabel: item.tierLabel,
          parcelCount: item.parcels.length,
          rewardBw: item.rewardBw,
          rewardXp: item.rewardXp,
          timeLimitSec: item.timeLimitSec,
          firstDestination: item.parcels[0]?.destinationName ?? 'Blackowl',
        }));

    return {
      unitId: u.id,
      unitCode: u.code,
      speedKmh: Math.round(Math.abs(st.speed) * 3.6),
      speedLimitKmh: st.speedLimitKmh,
      overspeed: st.overspeed,
      gear: st.gear,
      parkingBrake: st.parkingBrake,
      cargoOpen: st.cargoOpenTarget,
      cargoMoving: Math.abs(st.tailgatePos - (st.cargoOpenTarget ? 1 : 0)) > 0.04,
      tailgatePos: st.tailgatePos,
      lockedByCargoDoor: st.lockedByCargoDoor,
      gpsAssist: st.gpsAssist,
      gpsSteerOverride: st.gpsSteerOverride,
      blinker: st.blinker,
      hazards: st.hazards,
      headlights: st.headlights,
      wipers: st.wipers,
      cameraMode: this.cameraMode,
      hullHp: Math.round(st.hullHp),
      cargoCount: cargo.length,
      maxCargo: TRUCK_MAX_CARGO_SLOTS,
      minCargoIntegrity: Math.round(minInt),
      nextStopName,
      nextStopDist,
      contractTimeLeftSec,
      alignedAtDrop,
      alignedAtDock,
      activeContractTitle: hasRunningContract && c ? c.title : null,
      quickContracts,
    };
  }

  mapTrucks(): TruckMapMarker[] {
    return this.units.map((u) => {
      const dock = WAREHOUSE_HUB.docks.find((d) => d.id === u.dockId);
      const parked = Boolean(dock && Math.hypot(u.state.x - dock.parkPose.x, u.state.z - dock.parkPose.z) < 3.5);
      const cargoCount = u.role === 'player' ? getTruckParcels(this.logistics, u.id).length : u.npcCargoKinds.length;
      return {
        id: u.id,
        code: u.code,
        x: u.state.x,
        z: u.state.z,
        yaw: u.state.yaw,
        isPlayer: u === this.drivingUnit,
        isNpc: u.role === 'npc',
        isParkedAtDock: parked && u !== this.drivingUnit,
        hasCargo: cargoCount > 0,
      };
    });
  }

  /** Parcourt les groupes visuels des camions actifs pour l'interpolation 120→affichage Hz. */
  visitVisuals(cb: (obj: T.Object3D) => void): void {
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.visual.root.visible) cb(u.visual.root);
    }
  }

  dispose(): void {
    this.game.audio.updateTruck?.({
      active: false,
      speed: 0,
      throttle: 0,
      braking: false,
      reverse: false,
      cargoMoving: false,
      interior: false,
    });
    for (const u of this.units) {
      if (u.courier) disposeModel(u.courier.visual.root);
      u.visual.dispose();
    }
    this.root.parent?.remove(this.root);
    for (const g of this.courierGeos) g.dispose();
    for (const m of this.courierMats) m.dispose();
    this.courierGeos.length = 0;
    this.courierMats.length = 0;
    this.units.length = 0;
    this.drivingUnit = null;
  }
}
