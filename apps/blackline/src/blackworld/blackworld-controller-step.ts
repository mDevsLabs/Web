import { createActor, type Actor } from '../ai.ts';
import { moveCharacter, resolveActorSeparation, unstickActorFromProps } from '../character-physics.ts';
import type { Game } from '../game.ts';
import { pruneInterpolationActor } from '../game/runtime.ts';
import { angleDiff, circleBlocked, clamp, damp, distance, seeded, visible } from '../math.ts';
import type { Object3D } from 'three';
import { keyLabel, pressed } from '../keybindings.ts';
import { clampSeatedYaw, findNearestSeat, type SeatSpot } from './seating.ts';
import { steerCrowd } from '../npc-steering.ts';
import { combineCollisionBoxes, SpatialActorGrid } from '../spatial.ts';
import { friendlyInLine } from '../tactics.ts';
import { clampCameraBelowCeiling, supportHeight, verticalStep } from '../traversal.ts';
import type { BankTransactionEntry, BlackWorldSave, Box, DistrictId, Profile, Quality, Vec2, Vec3 } from '../types.ts';
import { WEAPONS, weaponById } from '../types.ts';
import { disposeModel, type SoldierVisual } from '../world.ts';
import {
  ARCHETYPE_LABELS,
  buildingHeight,
  type BuildingInteraction,
  type BuildingSpec,
} from './buildings-data.ts';
import { getBlackowlCity, type BlackowlCityData } from './city-generator.ts';
import { isInHarborWater } from './city-layout.ts';
import { panicDuration, reactionLine, vehicleDodge, type NpcReactionEvent } from './npc-reactions.ts';
import {
  defaultHouseLights,
  nearestHouseInteraction,
  PLAYER_MAILBOX_ENTRIES,
  type HouseInteractionPoint,
} from './player-house-interactions.ts';
import type { RadioStationId } from '../audio.ts';
import {
  crossesPlayerHousePerimeter,
  PLAYER_HOUSE_ID,
  PLAYER_HOUSE_LOT,
  PLAYER_HOUSE_NAME,
  roomAtHousePosition,
  type HomeTeleportTarget,
  type HouseRoomId,
  type HouseRoomSpec,
} from './player-house-layout.ts';
import { PlayerHousePhysicsWorld } from './player-house-physics.ts';
import {
  addTimedBoost,
  activeBoostBonus,
} from './blackworld-pass.ts';
import {
  DEFAULT_PERSONAL_VEHICLE,
  normalizeGarageSlots,
  type PersonalVehicleModelId,
} from './vehicle-catalog.ts';
import { ownedVehicles, ownsVehicle, wallet } from '../../lib/game/shop-catalog.js';
import type { VehicleController, VehicleHud } from './vehicle-controller.ts';
import type {
  TramSystem,
  TramHudSnapshot,
  TramMapMarker,
} from './tram-controller.ts';
import type {
  BusSystem,
  BusHudSnapshot,
  BusMapMarker,
} from './bus-controller.ts';
import {
  createBusStub,
  createMetroStub,
  createTramStub,
  createTruckStub,
  createVehicleStub,
} from './transit-stubs.ts';
import {
  acceptAndLoadContractForTruck,
  acceptContract,
  cancelActiveContract,
  createLogisticsState,
  deliverHeldParcel,
  dropHeldParcelAt,
  findParcelById,
  getNextPendingParcel,
  getOccupiedRackCount,
  pickParcelFromRack,
  pickupGroundParcel,
  preloadContractIntoTruck,
  tickLogisticsState,
  type LogisticsState,
  type ParcelItem,
} from './logistics-contracts.ts';
import { ParcelCarryVisualSystem } from './parcel-carry.ts';
import { WAREHOUSE_HUB } from './truck-layout.ts';
import type {
  TruckSystem,
  TruckHudSnapshot,
  TruckMapMarker,
} from './truck-controller.ts';
import { WarehouseLogisticsVisual } from './warehouse-logistics.ts';
import type { MetroSystem, MetroMapMarker } from './metro-controller.ts';
import type { WorldPhase } from './world-time.ts';
import { realTimeHours } from './world-time.ts';
import { pickDialogueForNpc, type DialogueChoice, type DialogueScript } from './dialogue-catalog.ts';
import {
  type BlackWorldDifficultyProfile,
  difficultyProfile,
  scaleEnemyCount,
  scaleReward,
} from './difficulty.ts';
import { BLACKOWL_HALF, DISTRICTS, districtAt, isPerimeterBiome } from './districts.ts';
import { SledController } from './sled-controller.ts';
import { terrainHeightAt, transitRoadHeightAt, waterLevelAt } from './terrain.ts';
import { findSafeTravelPoint, type SafeTravelPoint } from './safe-travel.ts';
import { WatercraftController } from './watercraft-controller.ts';
import { FishSystem } from './fish-system.ts';
import { ZooAndWildlifeSystem } from './zoo-animals.ts';
import { CityMinigamesSystem, type CityMinigameHudSnapshot } from './city-minigames.ts';
import { ZOO_ENCLOSURES } from './biome-layouts.ts';
import {
  DIALOGUE_STEPS,
  dialogueLine,
  dialogueRewardScale,
  type DialogueContext,
  type DialogueLine,
} from './dialogue-tree.ts';
import {
  ARCADE_MISS_MS,
  ARCADE_ROUNDS,
  ARCADE_TIMEOUT_SEC,
  CODEX_LORE,
  SAFEHOUSE_MIN_STASH,
  arcadeReward,
  compassLabel,
  safehouseStash,
  supplyProfile,
} from './building-activities.ts';
import { DISTRICT_NPC_RATIO, evaluateNpcDecision, type NpcPosture, type NpcRole } from './npc-disposition.ts';
import {
  findNearestShelter,
  pickNextRoutine,
  type NpcRoutineState,
  type RoutinePeer,
} from './npc-routines.ts';
import {
  applySoldierLod,
  createBlackworldNpcVisual,
  equipNpcWeapon,
  resolveNpcArchetype,
  type NpcWardrobeArchetype,
} from './npc-visuals.ts';
import { NPC_LOD, NPC_LOD_MOBILE, visualTier } from './visual-lod.ts';
import {
  BUS_LINE_ENEMIES,
  BUS_NETWORK_NPCS,
  pickNpcIdentity,
  TRAM_NETWORK_NPCS,
  VENDOR_NPCS,
  type NpcIdentity,
} from './npc-identities.ts';
import {
  createProvocationMemory,
  isProvoked,
  noteAim,
  noteDamage,
  noteFactionKill,
  noteShot,
  notePrime,
  tickProvocation,
  type ProvocationMemory,
} from './provocation.ts';
import { ShootoutDirector, type ActiveShootoutEvent } from './shootout-director.ts';
import { MissionManager, type MissionEventOutcome, type MissionHudSnapshot } from './missions.ts';
import { computeSquadBalance, pickDistributedCombatGoal, type CombatUnitInput } from './squad-balancer.ts';
import { WorldNavigation } from './world-navigation.ts';

import {
  type ActiveDialogueState,
  type ArcadeChallengeState,
  type BlackWorldSnapshot,
  type ContextPrompt,
  ELITE_UNIT_CAP,
  NPC_CAP_ULTRA,
  type OpenWorldNpc,
  SECURITY_GUARD_BUILDINGS,
} from './blackworld-controller-types.ts';

import type { BlackWorldController } from './blackworld-controller.ts';
import { callValetService, hasUnreadMail, refreshHomeRoute, shouldHideWeapon, staminaBoostFactor, teleportHome } from './blackworld-controller-house.ts';
import { closeDialogue, emitSaveTick, stepArcade } from './blackworld-controller-interact.ts';
import { stepNpcs } from './blackworld-controller-npcs.ts';
import { onEventOutcome, populateAroundPlayer, spawnBusStopNpcsAndEnemies, spawnNpc, spawnTramStopEnemies, stepAmbientSkirmish } from './blackworld-controller-spawn.ts';

const promptThrottleStates = new WeakMap<BlackWorldController, { lastAt: number }>();
function getPromptThrottleState(self: BlackWorldController): { lastAt: number } {
  let state = promptThrottleStates.get(self);
  if (!state) {
    state = { lastAt: -1 };
    promptThrottleStates.set(self, state);
  }
  return state;
}

export function step(
    self: BlackWorldController,dt: number): void {
    const p = self.game.player;
    self.director.difficulty = self.game.bwDifficulty;
    self.missions.difficulty = self.game.bwDifficulty;
    if (self.lastTrackPos) {
      const stepDist = Math.hypot(p.x - self.lastTrackPos.x, p.z - self.lastTrackPos.z);
      if (stepDist > 0.001 && stepDist < 25) self.sessionDistance += stepDist;
    }
    self.lastTrackPos = { x: p.x, z: p.z };

    if (self.pendingTeleport) {
      self.pendingTeleport.elapsed += dt;
      if (!self.pendingTeleport.swapped && self.pendingTeleport.elapsed >= 0.28) {
        self.pendingTeleport.swapped = true;
        teleportHome(self, self.pendingTeleport.dest);
        self.lastTrackPos = { x: self.game.player.x, z: self.game.player.z };
      }
      if (self.pendingTeleport.elapsed >= self.pendingTeleport.duration) {
        const dest = self.pendingTeleport.dest;
        self.pendingTeleport = null;
        self.game.hooks.event('bw-tp-anim', { phase: 'done', dest });
      }
    }

    self.playSecondsAccum += dt;
    if (self.playSecondsAccum >= 10) {
      self.playSecondsAccum -= 10;
      emitSaveTick(self, 10);
    }

    if (self.activeDialogue) {
      const speaker = self.npcs.get(self.activeDialogue.npcId);
      if (
        !speaker ||
        !speaker.actor.alive ||
        distance(p, speaker.actor) > 8
      ) {
        self.activeDialogue = null;
      }
    }

    stepArcade(self);
    self.vehicles.step(dt);
    self.sleds.update(dt);
    self.watercraft.update(dt);
    self.auxAccum += dt;
    const stepAux = self.auxAccum >= 1 / 60;
    const auxDt = stepAux ? Math.min(0.05, self.auxAccum) : 0;
    if (stepAux) {
      self.auxAccum = 0;
      self.fish.update(auxDt);
      self.zooAnimals.update(auxDt);
    }
    self.minigames.update(dt);
    const dayF = self.game.world.openWorld?.dayFactor() ?? 0.8;
    const tramEvening = clamp(1 - (dayF - 0.16) / 0.72, 0, 1);
    const roadColliders = self.game.world.openWorld?.roadTraffic?.getColliders();
    const vehicleColliders = self.vehicles.vehicleBoxes();
    const busColliders = self.buses.getColliders();
    const truckColliders = self.trucks.getColliders();
    const tramColliders = self.trams.getAllColliders();

    const tramObstacles = self.tramObstaclesBuf;
    tramObstacles.length = 0;
    if (roadColliders) for (let i = 0; i < roadColliders.length; i++) tramObstacles.push(roadColliders[i]);
    for (let i = 0; i < vehicleColliders.length; i++) tramObstacles.push(vehicleColliders[i]);
    for (let i = 0; i < busColliders.length; i++) tramObstacles.push(busColliders[i]);
    for (let i = 0; i < truckColliders.length; i++) tramObstacles.push(truckColliders[i]);
    self.trams.step(dt, tramEvening, tramObstacles);
    self.metro.step(dt);
    tickLogisticsState(self.logistics, dt);
    if (stepAux) {
      self.warehouseVisual.sync(self.logistics, self.trucks.isNpcDockBusy(), auxDt);
    }
    const dynamicVehicleBoxes = self.dynamicVehicleBoxesBuf;
    dynamicVehicleBoxes.length = 0;
    if (roadColliders) for (let i = 0; i < roadColliders.length; i++) dynamicVehicleBoxes.push(roadColliders[i]);
    for (let i = 0; i < vehicleColliders.length; i++) dynamicVehicleBoxes.push(vehicleColliders[i]);
    for (let i = 0; i < tramColliders.length; i++) dynamicVehicleBoxes.push(tramColliders[i]);

    const busObstacles = self.busObstaclesBuf;
    busObstacles.length = 0;
    for (let i = 0; i < dynamicVehicleBoxes.length; i++) busObstacles.push(dynamicVehicleBoxes[i]);
    for (let i = 0; i < truckColliders.length; i++) busObstacles.push(truckColliders[i]);
    self.buses.update(dt, p, tramEvening, self.trams.activeCrossings(), busObstacles);

    const truckObstacles = self.truckObstaclesBuf;
    truckObstacles.length = 0;
    for (let i = 0; i < dynamicVehicleBoxes.length; i++) truckObstacles.push(dynamicVehicleBoxes[i]);
    for (let i = 0; i < busColliders.length; i++) truckObstacles.push(busColliders[i]);
    self.trucks.update(dt, p, tramEvening, self.trams.activeCrossings(), truckObstacles);
    self.parcelCarryVisuals.sync(
      self.logistics,
      {
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: p.yaw,
        pitch: p.pitch,
        moving: Math.hypot(p.vx, p.vz) > 0.35,
        inVehicle:
          self.trucks.isPlayerInTruck ||
          self.buses.isPlayerInBus ||
          self.trams.isPlayerInTram ||
          self.metro.isPlayerInMetro ||
          Boolean(self.vehicles.active),
      },
      getNextPendingParcel(self.logistics),
      dt
    );
    self.game.world.openWorld?.destructibles.update(dt, p, self.game.effects, (x, z) =>
      self.game.world.openWorld?.rebuildChunkAt(x, z)
    );

    // Portes interactives [E] + portiques de sécurité et caméras CCTV
    const doors = self.game.world.openWorld?.doors;
    if (doors) {
      const npcPosList = self.doorActorPosBuf;
      npcPosList.length = 0;
      let dpIdx = 0;
      const courierPos = self.trucks.getActiveCourierPositions();
      for (let i = 0; i < courierPos.length; i++) npcPosList.push(courierPos[i]);
      for (const n of self.npcs.values()) {
        if (!n.actor.alive) continue;
        let slot = self.doorActorPosPool[dpIdx];
        if (!slot) {
          slot = { x: n.actor.x, z: n.actor.z };
          self.doorActorPosPool[dpIdx] = slot;
        } else {
          slot.x = n.actor.x;
          slot.z = n.actor.z;
        }
        dpIdx++;
        npcPosList.push(slot);
      }
      doors.update(dt, p, npcPosList, self.alertScore, (ev) => {
        self.game.audio.tone(880, 0.22, 'sawtooth', 0.14);
        self.game.audio.tone(660, 0.24, 'sawtooth', 0.12);
        self.game.hooks.event('notice', {
          text: `Alerte sécurité · ${ev.buildingName} : le portique a détecté votre avis de recherche !`,
        });
        for (const npc of self.npcs.values()) {
          if (npc.guardBuildingId === ev.buildingId && npc.actor.alive) {
            npc.provokedUntil = Math.max(npc.provokedUntil, self.game.time + 22);
            npc.alertedUntil = Math.max(npc.alertedUntil, self.game.time + 22);
            const vis = self.game.visuals.get(npc.actor.id);
            if (vis) vis.weapon.visible = true;
          }
        }
      });
    }

    // Capteur automatique d'ouverture de porte de garage lorsqu'un véhicule du joueur s'en approche
    if (self.vehicles.active && !self.garageDoorOpen) {
      const gd = PLAYER_HOUSE_LOT.garageDoorCenter;
      if (Math.hypot(p.x - gd.x, p.z - gd.z) < 6.2) {
        self.toggleGarageDoor(true);
      }
    }

    // Physique 3D des objets de la maison & synchronisation visuelle
    const effectiveGarageOpen =
      self.garageDoorOpen &&
      (self.game.world.openWorld?.playerHouseRig.garageDoorFraction ?? (self.garageDoorOpen ? 1 : 0)) >= 0.65;
    self.housePhysics.step(dt, p, { vx: p.vx, vz: p.vz }, p.yaw, effectiveGarageOpen, self.vehicles.vehicleBoxes());
    self.game.world.openWorld?.playerHouseRig.syncPhysicsProps(self.housePhysics.props);
    self.currentHouseRoom = roomAtHousePosition(p);
    refreshHomeRoute(self, p);

    // 1. Changement de quartier
    const distNow = districtAt(p.x, p.z);
    if (distNow !== self.currentDistrict) {
      self.currentDistrict = distNow;
      const newlyDiscovered = !self.discoveredDistricts.has(distNow);
      self.discoveredDistricts.add(distNow);
      self.game.hooks.event('bw-district', {
        district: distNow,
        name: DISTRICTS[distNow].name,
        tagline: DISTRICTS[distNow].tagline,
        discovered: newlyDiscovered,
      });
      if (newlyDiscovered) {
        self.game.hooks.event('bw-quest-progress', { mesure: 'quartiers_visites', delta: 1 });
      }
    }

    // BL-54 : throttle du scan des bâtiments + prompt contextuel à ~12 Hz (au lieu de chaque pas 120 Hz).
    const now = self.game.time;
    const promptState = getPromptThrottleState(self);
    if (now - promptState.lastAt >= 0.08) {
      promptState.lastAt = now;
      // 2. Détection d'entrée dans l’un des 88 bâtiments visitables (exclut les toits)
      let inside: BuildingSpec | null = null;
      for (const b of self.city.buildings) {
        if (!b.enterable) continue;
        if (
          Math.abs(p.x - b.x) < b.w / 2 - 0.25 &&
          Math.abs(p.z - b.z) < b.d / 2 - 0.25 &&
          p.y <= buildingHeight(b) - 0.15
        ) {
          inside = b;
          break;
        }
      }
      if (inside?.id !== self.activeBuilding?.id) {
        self.activeBuilding = inside;
        if (inside) {
          const firstVisit = !self.visitedBuildings.has(inside.id);
          self.visitedBuildings.add(inside.id);
          self.game.hooks.event('bw-building-enter', {
            id: inside.id,
            name: inside.name,
            archetype: ARCHETYPE_LABELS[inside.archetype],
            firstVisit,
          });
          if (firstVisit) {
            self.game.hooks.event('bw-quest-progress', { mesure: 'batiments_explores', delta: 1 });
          }
        }
      }

      // 3. Invite contextuelle [E] (comptoirs / terminaux / citoyens)
      updateContextPrompt(self, );
    }

    // 4. Directeur de fusillades, alerte & GPS
    self.alertScore = Math.max(0, self.alertScore - dt * 0.14);
    if (self.gpsTarget && Math.hypot(p.x - self.gpsTarget.x, p.z - self.gpsTarget.z) < 11) {
      self.setGpsTarget(null);
      self.game.audio.ui();
      self.game.hooks.event('notice', { text: 'GPS : Destination atteinte.' });
    }
    const activeHostilePositions = self.activeHostilePosBuf;
    activeHostilePositions.length = 0;
    if (self.director.active) {
      let hpIdx = 0;
      const tIds = self.director.active.targetIds;
      for (let i = 0; i < tIds.length; i++) {
        const n = self.npcs.get(tIds[i]);
        if (!n || !n.actor.alive) continue;
        let pos = self.activeHostilePosPool[hpIdx];
        if (!pos) {
          pos = { x: n.actor.x, z: n.actor.z };
          self.activeHostilePosPool[hpIdx] = pos;
        } else {
          pos.x = n.actor.x;
          pos.z = n.actor.z;
        }
        hpIdx++;
        activeHostilePositions.push(pos);
      }
    }
    if (self.director.active?.kind === 'protect_citizens') {
      const aliveProtected = self.director.active.protectedIds.filter((pid) => self.npcs.get(pid)?.actor.alive).length;
      const protOutcome = self.director.recordProtectedCitizenState(aliveProtected);
      if (protOutcome) onEventOutcome(self, protOutcome);
    }
    const evOutcome = self.director.step(dt, p, activeHostilePositions);
    if (evOutcome) onEventOutcome(self, evOutcome);
    self.minigames.syncEventDropZone(self.director.active, self.game.time);

    // 4b. Progression des missions guidées & contrats actifs
    // Étape 0 d'une mission fraîchement acceptée : honore l'embuscade et
    // l'escorte VIP initiales (auparavant traitées au seul `step_advanced`).
    const initialStep = self.missions.consumeInitialStep();
    if (initialStep && self.missions.active) {
      self.handleMissionOutcome({ kind: 'step_advanced', mission: self.missions.active.def, nextStep: initialStep });
    }
    const vipNpc = self.escortVipId !== null ? self.npcs.get(self.escortVipId) : undefined;
    const missionOutcome = self.missions.step(dt, p, self.activeBuilding?.id ?? null, self.alertScore, vipNpc ? { pos: vipNpc.actor, alive: vipNpc.actor.alive } : undefined);
    if (missionOutcome) self.handleMissionOutcome(missionOutcome);
    if (self.airTargetHud && self.game.time > self.airTargetHud.until) {
      self.airTargetHud = null;
    }

    // 5. Peuplement dynamique autour du joueur. Les renforts d'un évènement
    // sont recrutés une seule fois au démarrage, pas toutes les 2,2 s.
    self.spawnTimer -= dt;
    if (self.spawnTimer <= 0) {
      self.spawnTimer = 2.2;
      populateAroundPlayer(self, false);
      spawnTramStopEnemies(self);
      spawnBusStopNpcsAndEnemies(self);
    }

    // 6. Escarmouche PNJ-PNJ lointaine (rare, sans lien avec le joueur).
    stepAmbientSkirmish(self);

    // 7. Routines vivantes & IA tactique des 40 PNJ
    stepNpcs(self, dt);
  }

  /** Le conducteur d'une voiture volée sort côté trottoir, râle et s'enfuit. */
export function onCarjack(
    self: BlackWorldController,pos: Vec2): void {
    const now = self.game.time;
    const driver = spawnNpc(self, 'citizen', districtAt(pos.x, pos.z), pos);
    if (driver) {
      driver.panicUntil = now + panicDuration('carjacked', 0);
      driver.alertedUntil = now + 20;
      driver.posture = 'fleeing';
      driver.nextThink = now;
      bark(self, driver, 'carjacked', true);
    }
    reactAround(self, 'carjacked', pos, driver?.actor.id);
    self.alertScore = Math.min(10, self.alertScore + 0.6);
  }

  /** Appelé lorsqu'un véhicule PNJ provoque un accident dans la circulation (entre PNJ ou contre un décor). */
export function noteTrafficAccident(
    self: BlackWorldController,kind: 'vehicle' | 'decor', pos: Vec3): void {
    reactAround(self, 'crash_nearby', pos);
    const dPlayer = Math.hypot(pos.x - self.game.player.x, pos.z - self.game.player.z);
    if (dPlayer < 48 && self.game.time - self.lastNoticeAt > 12) {
      self.lastNoticeAt = self.game.time;
      self.game.hooks.event('notice', {
        text:
          kind === 'vehicle'
            ? 'Accrochage signalé dans la circulation à proximité !'
            : 'Un conducteur PNJ a fait une embardée dans le mobilier urbain !',
      });
    }
  }

  /** Les civils proches d'un évènement paniquent ; l'un d'eux réagit à voix haute. */
export function reactAround(
    self: BlackWorldController,event: NpcReactionEvent, pos: Vec2, except?: number): void {
    const now = self.game.time;
    let speaker: OpenWorldNpc | null = null;
    let best = Infinity;
    for (const npc of self.npcs.values()) {
      if (!npc.actor.alive || npc.actor.id === except || npc.role !== 'citizen') continue;
      const d = distance(npc.actor, pos);
      const panic = panicDuration(event, d);
      if (panic <= 0) continue;
      npc.panicUntil = Math.max(npc.panicUntil, now + panic);
      npc.nextThink = Math.min(npc.nextThink, now + 0.1);
      if (d < best && now - npc.barkedAt > 10) {
        best = d;
        speaker = npc;
      }
    }
    if (speaker && best < 22) bark(self, speaker, event);
  }

  /** Réplique d'un PNJ (limitée pour ne pas inonder les notifications). */
export function bark(
    self: BlackWorldController,npc: OpenWorldNpc, event: NpcReactionEvent, force = false): void {
    const now = self.game.time;
    npc.barkedAt = now;
    if (!force && now - self.lastNoticeAt < 3) return;
    if (distance(npc.actor, self.game.player) > 30) return;
    self.lastNoticeAt = now;
    self.game.hooks.event('notice', { text: `${npc.actor.name} : « ${reactionLine(event, self.rand())} »` });
  }

  /** Installe le joueur sur un banc, une chaise de terrasse, un fauteuil de cinéma ou un canapé. */
export function sitOnSeat(
    self: BlackWorldController,seat: SeatSpot): void {
    const g = self.game;
    const p = g.player;
    if (!p.alive || self.vehicles.active) return;
    self.seatReturnPos = { x: p.x, y: p.y, z: p.z };
    self.seated = seat;
    p.x = seat.x;
    p.y = seat.y;
    p.z = seat.z;
    p.vx = 0;
    p.vz = 0;
    p.yaw = seat.facingYaw;
    p.pitch = -0.04;
    p.crouch = false;
    g.aimDown = false;
    g.touch.aim = false;
    g.touch.crouch = false;
    g.crouchToggled = false;
    g.isSprinting = false;
    g.sprintBlend = 0;
    g.moveVx = 0;
    g.moveVz = 0;
    g.velocityY = 0;
    g.grounded = true;
    g.audio.tone(320, 0.09, 'triangle', 0.06);
  }

  /** Relève le joueur de son siège vers un point dégagé devant l'assise. */
export function standUp(
    self: BlackWorldController,): void {
    const seat = self.seated;
    if (!seat) return;
    const g = self.game;
    const p = g.player;
    self.seated = null;
    const cols = g.collisionBoxes ? g.collisionBoxes(p, 5) : self.city.map.props;
    const candidates = [
      { x: seat.exitX, z: seat.exitZ },
      ...(self.seatReturnPos ? [{ x: self.seatReturnPos.x, z: self.seatReturnPos.z }] : []),
    ];
    const spot = candidates.find((c) => !circleBlocked(c, 0.34, cols, seat.y + 0.05, 1.55)) ?? candidates[0];
    const maxBound = BLACKOWL_HALF - 4;
    p.x = clamp(spot.x, -maxBound, maxBound);
    p.z = clamp(spot.z, -maxBound, maxBound);
    p.y = supportHeight(p, seat.y + 0.5, cols, terrainHeightAt);
    p.vx = 0;
    p.vz = 0;
    g.grounded = true;
    g.velocityY = 0;
    g.gun.visible = true;
    self.seatReturnPos = null;
    g.audio.tone(420, 0.08, 'triangle', 0.05);
  }

  /** Met à jour le joueur lorsqu'il est assis (caméra abaissée, récupération, sortie fluide). */
export function updateSeatedPlayer(
    self: BlackWorldController,dt: number): void {
    const seat = self.seated;
    if (!seat) return;
    const g = self.game;
    const p = g.player;
    if (!p.alive || g.time - p.lastDamaged < 0.25) {
      standUp(self, );
      return;
    }
    const binds = g.settings.bindings;
    const forward = (pressed(g.keys, 'forward', binds) ? 1 : 0) - (pressed(g.keys, 'back', binds) ? 1 : 0) + g.touch.forward;
    const side = (pressed(g.keys, 'right', binds) ? 1 : 0) - (pressed(g.keys, 'left', binds) ? 1 : 0) + g.touch.side;
    if (Math.abs(forward) > 0.35 || Math.abs(side) > 0.35 || pressed(g.keys, 'jump', binds) || g.jumpBuffer > 0) {
      g.jumpBuffer = 0;
      standUp(self, );
      return;
    }
    p.x = damp(p.x, seat.x, 14, dt);
    p.z = damp(p.z, seat.z, 14, dt);
    p.y = seat.y;
    p.vx = 0;
    p.vz = 0;
    p.yaw = clampSeatedYaw(p.yaw, seat.facingYaw);
    p.pitch = clamp(p.pitch, -0.85, 0.95);
    g.eyeHeight = damp(g.eyeHeight, seat.seatHeight + 0.64, 12, dt);
    g.aimAmount = damp(g.aimAmount, 0, 12, dt);
    g.stamina = clamp(g.stamina + 40 * dt, 0, 100);
    if (p.hp < 100 && g.time - p.lastDamaged > 3.5) p.hp = Math.min(100, p.hp + dt * 12);
    g.camera.fov = damp(g.camera.fov, g.settings.fov, 10, dt);
    g.camera.updateProjectionMatrix();
    const breathY = Math.sin(g.time * 1.6) * 0.005;
    const seatedCamY = clampCameraBelowCeiling(p, p.y + g.eyeHeight + breathY, self.city.map.props);
    g.camera.position.set(p.x, seatedCamY, p.z);
    g.camera.rotation.order = 'YXZ';
    g.camera.rotation.set(p.pitch + breathY * 0.3, p.yaw, 0);
    g.gun.visible = false;
    g.mouseX *= 0.8;
    g.mouseY *= 0.8;
  }

export function updateContextPrompt(
    self: BlackWorldController,): void {
    const p = self.game.player;
    if (self.trams.isPlayerInTram) {
      const tramP = self.trams.promptFor(p);
      self.currentPrompt = tramP ? { kind: 'tram', label: tramP.label, sublabel: tramP.sublabel } : null;
      return;
    }
    if (self.metro.isPlayerInMetro) {
      const metroP = self.metro.promptFor(p);
      self.currentPrompt = metroP ? { kind: 'metro', label: metroP.label, sublabel: metroP.sublabel } : null;
      return;
    }
    if (self.buses.isPlayerInBus) {
      const busP = self.buses.promptFor(p);
      self.currentPrompt = busP ? { kind: 'bus', label: busP.label, sublabel: busP.sublabel } : null;
      return;
    }
    if (self.trucks.isPlayerInTruck) {
      const truckP = self.trucks.promptFor(p);
      self.currentPrompt = truckP ? { kind: 'truck', label: truckP.label, sublabel: truckP.sublabel } : null;
      return;
    }
    if (self.sleds.isRiding) {
      const sp = self.sleds.nearestPrompt(p);
      self.currentPrompt = sp ? { kind: sp.kind, label: sp.label, sublabel: 'MONTAGNES OUEST' } : null;
      return;
    }
    if (self.watercraft.isRiding) {
      const wp = self.watercraft.nearestPrompt(p);
      self.currentPrompt = wp ? { kind: 'watercraft', label: wp.label, sublabel: 'LAC BORÉAL NORD' } : null;
      return;
    }
    if (self.zooAnimals.isRidingTrain) {
      const zp = self.zooAnimals.nearestPrompt(p);
      self.currentPrompt = zp ? { kind: 'zoo_train', label: zp.label, sublabel: 'PETIT TRAIN DU BIO-ZOO' } : null;
      return;
    }
    if (self.fish.isFishing) {
      const fp = self.fish.nearestPrompt(p);
      self.currentPrompt = fp ? { kind: 'fish', label: fp.label, sublabel: 'PÊCHE SUR PONTON' } : null;
      return;
    }
    if (self.minigames.isPlaying) {
      const snap = self.minigames.hudSnapshot();
      self.currentPrompt = snap ? { kind: 'minigame', label: snap.actionHint, sublabel: snap.subtitle } : null;
      return;
    }
    if (self.vehicles.active) {
      const exit = self.vehicles.promptFor(p);
      self.currentPrompt = exit ? { kind: 'vehicle', ...exit } : null;
      return;
    }
    if (self.seated) {
      self.currentPrompt = {
        kind: 'seat',
        label: 'SE LEVER',
        sublabel: self.seated.label,
        seat: self.seated,
      };
      return;
    }
    const heldProp = self.housePhysics.getHeld();
    if (heldProp) {
      self.currentPrompt = {
        kind: 'house_held',
        label: `POSER ${heldProp.label.toUpperCase()} · [CLIC] LANCER`,
        sublabel: 'OBJET EN MAIN',
      };
      return;
    }

    // Priorité aux objectifs interactifs de mission (scan d'indices, sabotage, reconnaissance)
    const missionPrompt = self.missions.canInteractObjective(p);
    if (missionPrompt) {
      self.currentPrompt = {
        kind: 'mission_objective',
        label: missionPrompt.label,
        sublabel: missionPrompt.sublabel,
      };
      return;
    }

    // Dans le garage ou devant l'allée, pouvoir monter directement dans ses véhicules personnels
    const nearRideInHouse = self.currentHouseRoom?.id === 'garage' || self.currentHouseRoom?.id === 'exterieur'
      ? self.vehicles.promptFor(p)
      : null;
    if (nearRideInHouse) {
      self.currentPrompt = { kind: 'vehicle', ...nearRideInHouse };
      return;
    }

    const nearDoor = self.game.world.openWorld?.doors.nearestDoor(p, 2.55) ?? null;
    const housePt = nearestHouseInteraction(p);
    // Priorité à une porte fermée devant le joueur face à un interrupteur mural adjacent
    if (nearDoor && !nearDoor.open && (!housePt || housePt.kind === 'light_switch')) {
      self.currentPrompt = {
        kind: 'door',
        label: `OUVRIR LA PORTE · ${nearDoor.buildingName}`,
        sublabel: nearDoor.hasSecurity ? 'ENTRÉE SÉCURISÉE' : 'ENTRÉE DE BÂTIMENT',
        doorId: nearDoor.id,
        doorOpen: false,
      };
      return;
    }

    if (housePt) {
      self.currentPrompt = {
        kind: 'house_point',
        label: housePt.label,
        sublabel: PLAYER_HOUSE_NAME,
        housePoint: housePt,
      };
      return;
    }

    const grabbable = self.housePhysics.nearestGrabbable(p);
    if (grabbable) {
      self.currentPrompt = {
        kind: 'house_prop',
        label: `SAISIR · ${grabbable.label.toUpperCase()}`,
        sublabel: 'OBJET PHYSIQUE DE LA VILLA',
        housePropId: grabbable.id,
      };
      return;
    }

    // Porte fermée (hors interaction prioritaire de la villa)
    if (nearDoor && !nearDoor.open) {
      self.currentPrompt = {
        kind: 'door',
        label: `OUVRIR LA PORTE · ${nearDoor.buildingName}`,
        sublabel: nearDoor.hasSecurity ? 'ENTRÉE SÉCURISÉE' : 'ENTRÉE DE BÂTIMENT',
        doorId: nearDoor.id,
        doorOpen: false,
      };
      return;
    }

    // Activités & explorations des 4 grands biomes (Luges, Télésiège, Barques/Kayaks, Pêche, Bio-Zoo)
    const nearZoo = self.zooAnimals.nearestPrompt(p);
    if (nearZoo) {
      self.currentPrompt = {
        kind: nearZoo.kind === 'train' ? 'zoo_train' : nearZoo.kind === 'aviary_gate' ? 'aviary_gate' : 'zoo_plaque',
        label: nearZoo.label,
        sublabel: 'GRAND BIO-ZOO SUD',
      };
      return;
    }
    const nearFish = self.fish.nearestPrompt(p);
    if (nearFish) {
      self.currentPrompt = { kind: 'fish', label: nearFish.label, sublabel: 'LAC BORÉAL NORD' };
      return;
    }
    const nearMinigame = self.minigames.nearestSpot(p);
    if (nearMinigame) {
      self.currentPrompt = { kind: 'minigame', label: nearMinigame.label, sublabel: nearMinigame.sublabel };
      return;
    }
    const nearCraft = self.watercraft.nearestPrompt(p);
    if (nearCraft) {
      self.currentPrompt = { kind: 'watercraft', label: nearCraft.label, sublabel: 'NAVIGATION LAC NORD' };
      return;
    }
    const nearSled = self.sleds.nearestPrompt(p);
    if (nearSled) {
      self.currentPrompt = { kind: nearSled.kind, label: nearSled.label, sublabel: 'MONTAGNES DE L’OUEST' };
      return;
    }

    let bestInter: BuildingInteraction | null = null;
    let bestInterD = Infinity;
    for (const inter of self.city.interactions) {
      const d = distance(p, inter.position);
      if (d <= inter.radius && Math.abs(p.y - inter.position.y) < 1.9 && d < bestInterD) {
        bestInter = inter;
        bestInterD = d;
      }
    }
    if (bestInter) {
      self.currentPrompt = {
        kind: 'building',
        label: bestInter.label,
        sublabel: ARCHETYPE_LABELS[bestInter.archetype],
        interaction: bestInter,
      };
      return;
    }

    let bestNpc: OpenWorldNpc | null = null;
    let bestNpcD = 4.4;

    for (const npc of self.npcs.values()) {
      if (!npc.actor.alive) continue;
      if (npc.role !== 'citizen' && npc.role !== 'defender') continue;
      if (npc.posture === 'fleeing' || npc.posture === 'sheltering' || npc.posture === 'defending' || npc.posture === 'taking_cover' || npc.posture === 'flanking') continue;
      const d = distance(p, npc.actor);
      if (d < bestNpcD && Math.abs(p.y - npc.actor.y) < 1.8) {
        bestNpc = npc;
        bestNpcD = d;
      }
    }
    if (bestNpc) {
      self.currentPrompt = {
        kind: 'dialogue',
        label: `PARLER À ${bestNpc.actor.name}`,
        sublabel: `${bestNpc.identity.profession.toUpperCase()} · CHOIX [1]/[2]`,
        npcId: bestNpc.actor.id,
      };
      return;
    }

    const tramPrompt = self.trams.promptFor(p);
    if (tramPrompt) {
      self.currentPrompt = { kind: 'tram', label: tramPrompt.label, sublabel: tramPrompt.sublabel };
      return;
    }

    const metroPrompt = self.metro.promptFor(p);
    if (metroPrompt) {
      self.currentPrompt = { kind: 'metro', label: metroPrompt.label, sublabel: metroPrompt.sublabel };
      return;
    }

    const busPrompt = self.buses.promptFor(p);
    if (busPrompt) {
      self.currentPrompt = { kind: 'bus', label: busPrompt.label, sublabel: busPrompt.sublabel };
      return;
    }

    // Interactions Logistique : dépôt de colis porté en main, camion/hayon, rayonnages, terminal entrepôt
    const heldParcel = findParcelById(self.logistics, self.logistics.heldParcelId);
    if (heldParcel) {
      const dropDist = Math.hypot(p.x - heldParcel.dropAnchor.x, p.z - heldParcel.dropAnchor.z);
      if (dropDist < 2.65 && Math.abs(p.y - (heldParcel.dropAnchor.y ?? 0)) < 1.6) {
        self.currentPrompt = {
          kind: 'parcel_deliver',
          label: `DÉPOSER LE COLIS (${heldParcel.label.toUpperCase()})`,
          sublabel: `${heldParcel.dropAnchor.label} · INTÉGRITÉ ${Math.round(heldParcel.integrity)}%`,
          parcelId: heldParcel.id,
        };
        return;
      }
    }

    const truckPrompt = self.trucks.promptFor(p);
    if (truckPrompt) {
      self.currentPrompt = { kind: 'truck', label: truckPrompt.label, sublabel: truckPrompt.sublabel };
      return;
    }

    if (!heldParcel && self.logistics.activeContract) {
      for (const pkg of self.logistics.activeContract.parcels) {
        if (pkg.status === 'ground' && Math.hypot(p.x - pkg.worldX, p.z - pkg.worldZ) < 2.3) {
          self.currentPrompt = {
            kind: 'parcel_ground',
            label: `RAMASSER : ${pkg.label.toUpperCase()}`,
            sublabel: `DEST. : ${pkg.destinationName}`,
            parcelId: pkg.id,
          };
          return;
        }
        if (pkg.status === 'rack' && Math.hypot(p.x - pkg.worldX, p.z - pkg.worldZ) < 2.45 && Math.abs(p.y - (pkg.worldY ?? 0)) < 1.6) {
          self.currentPrompt = {
            kind: 'parcel_rack',
            label: `PRENDRE SUR ÉTAGÈRE : ${pkg.label.toUpperCase()}`,
            sublabel: `DEST. : ${pkg.destinationName} · CHARGER EN QUAI 01/02`,
            parcelId: pkg.id,
          };
          return;
        }
      }
    }

    const dDisp = Math.hypot(p.x - WAREHOUSE_HUB.dispatchTerminal.x, p.z - WAREHOUSE_HUB.dispatchTerminal.z);
    const dDock = Math.hypot(p.x - WAREHOUSE_HUB.dockTerminal.x, p.z - WAREHOUSE_HUB.dockTerminal.z);
    if (dDisp < 2.55 || dDock < 2.55) {
      self.currentPrompt = {
        kind: 'logistics_terminal',
        label: 'TERMINAL LOGISTIQUE BLACKFREIGHT',
        sublabel: `${getOccupiedRackCount(self.logistics)}/${self.logistics.racks.length} COLIS EN STOCK · CONTRATS & FLOTTE`,
      };
      return;
    }

    const ride = self.vehicles.promptFor(p);
    if (ride) {
      self.currentPrompt = { kind: 'vehicle', ...ride };
      return;
    }

    const nearSeat = findNearestSeat(p, self.city.seats, 2.05);
    if (nearSeat) {
      self.currentPrompt = {
        kind: 'seat',
        label: `S'ASSEOIR · ${nearSeat.label}`,
        sublabel: 'REPOS & RÉCUPÉRATION',
        seat: nearSeat,
      };
      return;
    }

    if (nearDoor && nearDoor.open && Math.hypot(p.x - nearDoor.x, p.z - nearDoor.z) < 2.35) {
      self.currentPrompt = {
        kind: 'door',
        label: `FERMER LA PORTE · ${nearDoor.buildingName}`,
        sublabel: 'ENTRÉE DE BÂTIMENT',
        doorId: nearDoor.id,
        doorOpen: true,
      };
      return;
    }

    self.currentPrompt = null;
  }

  /** Poste des agents de sécurité dédiés devant/à l'entrée des bâtiments clés. */

export function snapshot(
    self: BlackWorldController,): BlackWorldSnapshot {
    const dSpec = DISTRICTS[self.currentDistrict];
    const minigameSnap = self.minigames.hudSnapshot();
    const counts = { citizens: 0, defenders: 0, allies: 0, enemies: 0 };
    const npcs: BlackWorldSnapshot['npcs'] = [];
    for (const npc of self.npcs.values()) {
      if (!npc.actor.alive) continue;
      if (npc.role === 'citizen') counts.citizens++;
      else if (npc.role === 'defender') counts.defenders++;
      else if (npc.role === 'ally') counts.allies++;
      else counts.enemies++;
      npcs.push({
        x: npc.actor.x,
        z: npc.actor.z,
        role: npc.role,
        posture: npc.posture,
        alive: npc.actor.alive,
      });
    }
    const alertLevel: 0 | 1 | 2 | 3 =
      self.alertScore >= 7 ? 3 : self.alertScore >= 3.5 ? 2 : self.alertScore >= 1.2 ? 1 : 0;
    const phaseLabel: WorldPhase = self.game.world.openWorld?.phaseLabel() ?? 'JOUR';
    return {
      district: self.currentDistrict,
      districtName: dSpec.name,
      districtTagline: dSpec.tagline,
      districtAccent: dSpec.accentHex,
      dangerLevel: dSpec.dangerLevel,
      alertLevel,
      timePhaseLabel: phaseLabel,
      gpsTarget: self.gpsTarget,
      homePos: { x: PLAYER_HOUSE_LOT.drivewayDelivery.x, z: PLAYER_HOUSE_LOT.drivewayDelivery.z },
      homeRoute: self.cachedHomeRoute,
      showHomeRoute: self.game.settings.showHomeRoute !== false,
      reputation: self.reputation[self.currentDistrict] ?? 0,
      activeBuilding: self.activeBuilding
        ? {
            id: self.activeBuilding.id,
            name: self.activeBuilding.name,
            archetypeLabel:
              self.activeBuilding.id === PLAYER_HOUSE_ID && self.currentHouseRoom
                ? `VILLA · ${self.currentHouseRoom.label.toUpperCase()}`
                : ARCHETYPE_LABELS[self.activeBuilding.archetype],
          }
        : null,
      prompt: self.currentPrompt,
      dialogue: self.activeDialogue,
      event: self.director.active,
      mission: self.missions.snapshot(self.game.player),
      airTarget: self.airTargetHud
        ? {
            label: self.airTargetHud.label,
            hp: self.airTargetHud.hp,
            maxHp: self.airTargetHud.maxHp,
            retaliating: self.airTargetHud.retaliating,
          }
        : null,
      counts,
      npcs,
      vehicle: self.vehicles.hud(),
      tram: self.metro.isPlayerInMetro ? self.metro.hudSnapshot() : self.trams.hudSnapshot(),
      trams: self.trams.mapTrams(),
      metros: self.metro.mapMetros(),
      bus: self.buses.hudSnapshot(),
      buses: self.buses.mapBuses(),
      truck: self.trucks.hudSnapshot(),
      trucks: self.trucks.mapTrucks(),
      heldParcel: (() => {
        const hp = findParcelById(self.logistics, self.logistics.heldParcelId);
        return hp
          ? {
              id: hp.id,
              label: hp.label,
              kind: hp.kind,
              destinationName: hp.destinationName,
              integrity: Math.round(hp.integrity),
              dropLabel: hp.dropAnchor.label,
            }
          : null;
      })(),
      warehouseHub: { x: WAREHOUSE_HUB.buildingCenter.x, z: WAREHOUSE_HUB.buildingCenter.z, name: WAREHOUSE_HUB.name },
      logisticsRoute: [...self.trucks.getActiveGpsRoute()],
      logisticsStops: (self.logistics.activeContract?.parcels ?? [])
        .filter((pkg) => pkg.status !== 'delivered')
        .map((pkg) => ({
          id: pkg.id,
          x: pkg.status === 'rack' || pkg.status === 'ground' ? pkg.worldX : pkg.dropAnchor.x,
          z: pkg.status === 'rack' || pkg.status === 'ground' ? pkg.worldZ : pkg.dropAnchor.z,
          label: pkg.destinationName,
          kind: pkg.kind,
          status: pkg.status,
        })),
      seated: self.seated !== null,
      biomeActivity: self.sleds.activeSledBody
        ? {
            kind: 'sled',
            label: 'DESCENTE EN LUGE',
            detail: `${Math.round(self.sleds.activeSledBody.speed * 3.6)} km/h${
              self.sleds.activeSledBody.activeTrackId
                ? ` · ${self.sleds.activeSledBody.runTime.toFixed(1)} s`
                : ''
            }`,
          }
        : self.sleds.isRiding
          ? { kind: 'chairlift', label: 'TÉLÉSIÈGE ALPIN', detail: 'MONTÉE VERS SOMMET 44 M' }
          : self.watercraft.isRiding
            ? {
                kind: 'watercraft',
                label: self.watercraft.activeCraftName ?? 'NAVIGATION',
                detail: `${Math.round(self.watercraft.activeCraftSpeed * 3.6)} km/h`,
              }
            : self.fish.isFishing
              ? {
                  kind: 'fish',
                  label: 'PÊCHE AU PONTON',
                  detail: self.fish.fishingPhase === 'bite' ? 'ÇA MORD ! [E]' : 'EN ATTENTE…',
                }
              : self.zooAnimals.isRidingTrain
                ? { kind: 'zoo_train', label: 'PETIT TRAIN BIO-ZOO', detail: 'VISITE PANORAMIQUE' }
                : minigameSnap
                  ? {
                      kind: minigameSnap.kind,
                      label: minigameSnap.title,
                      detail: `${minigameSnap.score} PTS · ${minigameSnap.remainingSec} S`,
                    }
                  : null,
      minigame: minigameSnap,
      fishCaught: self.fish.totalCaught,
      bestSledTimes: { ...self.sleds.currentBestTimes },
    };
  }

