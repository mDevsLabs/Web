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
import { supportHeight, verticalStep } from '../traversal.ts';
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
import { populateAroundPlayer } from './blackworld-controller-spawn.ts';

  /** Facteur d'endurance actif (boosts du BlackWorld Pass + cuisine/sport de la Villa). */
export function staminaBoostFactor(
    self: BlackWorldController,): number {
    const now = self.game.time;
    const houseBonus = now < self.houseStaminaBoostUntil ? 0.2 : 0;
    const passBonus = activeBoostBonus(self.game.profileRef, 'stamina') / 100;
    return 1 + houseBonus + passBonus;
  }

  /** Change la chaîne ou le volume de la radio Blackowl FM et synchronise la Hi-Fi. */
export function setRadio(
    self: BlackWorldController,station: RadioStationId, volume?: number): { station: RadioStationId; volume: number } {
    self.radioStation = station;
    if (station !== 'off') self.lastRadioStation = station;
    if (typeof volume === 'number' && Number.isFinite(volume)) {
      self.radioVolume = clamp(volume, 0, 1);
    }
    self.houseStereoOn = self.radioStation !== 'off';
    self.game.audio.updateRadio?.(self.radioState);
    return self.radioState;
  }

  /** Active ou coupe l'alarme / mode sécurité de la Villa. */
export function toggleHouseSecurity(
    self: BlackWorldController,): boolean {
    self.houseSecurityArmed = !self.houseSecurityArmed;
    if (self.houseSecurityArmed && self.garageDoorOpen) {
      toggleGarageDoor(self, false);
    }
    self.game.audio.tone(self.houseSecurityArmed ? 740 : 420, 0.14, 'triangle', 0.1);
    return self.houseSecurityArmed;
  }

  /** Active ou coupe la chaîne Hi-Fi du salon de la Villa (synchronisée avec Radio Blackowl FM). */
export function toggleHouseStereo(
    self: BlackWorldController,): boolean {
    const nextStation: RadioStationId = self.radioStation === 'off' ? self.lastRadioStation : 'off';
    setRadio(self, nextStation);
    self.game.audio.tone(self.houseStereoOn ? 520 : 310, 0.18, 'sine', 0.09);
    return self.houseStereoOn;
  }

  /** Réclame la rente quotidienne sécurisée du coffre-fort de la Villa (+120 BW / jour). */
export function claimDailyHouseSafe(
    self: BlackWorldController,profile?: Profile): { ok: boolean; bw: number; message: string } {
    const target = profile ?? self.game.profileRef;
    const today = new Date().toISOString().slice(0, 10);
    if (target?.blackworld?.lastSafeClaimDay === today) {
      return { ok: false, bw: 0, message: 'Coffre-fort : rente quotidienne déjà récupérée aujourd’hui.' };
    }
    const bwGain = 120;
    if (target) {
      target.bwBonus = (target.bwBonus ?? 0) + bwGain;
      recordBankEntry(self, 'Coffre-fort Villa · Rente quotidienne', bwGain, target);
      if (target.blackworld) target.blackworld.lastSafeClaimDay = today;
      self.game.bwBalance = wallet(target);
    }
    self.game.audio.tone(660, 0.22, 'triangle', 0.12);
    return { ok: true, bw: bwGain, message: `Coffre-fort Villa : +${bwGain} BW sécurisés !` };
  }

  /** Entretien & réparation à l'atelier du garage (+15 % résistance véhicule pendant 15 min). */
export function serviceGarageVehicles(
    self: BlackWorldController,profile?: Profile): void {
    const target = profile ?? self.game.profileRef;
    if (target) {
      addTimedBoost(
        target,
        { id: 'villa-garage-service', kind: 'vehicle_durability', label: 'Entretien Garage +15 %', value: 15 },
        15
      );
    }
    self.vehicles.repairAllPersonal?.();
    self.game.audio.tone(480, 0.2, 'triangle', 0.1);
  }

  /** Recalcule (avec cache) l'itinéraire routier permanent vers la Villa du joueur. */
export function refreshHomeRoute(
    self: BlackWorldController,p: Vec3 | Vec2): void {
    const py = 'y' in p ? p.y : 0;
    if (roomAtHousePosition({ x: p.x, y: py, z: p.z }) !== null) {
      self.cachedHomeRoute = [];
      self.lastHomeRouteOrigin = { x: p.x, z: p.z };
      return;
    }
    const dest = PLAYER_HOUSE_LOT.drivewayDelivery;
    if (distance(p, dest) < 8 && !crossesPlayerHousePerimeter(p.x, p.z, dest.x, dest.z)) {
      self.cachedHomeRoute = [{ x: dest.x, z: dest.z }];
      self.lastHomeRouteOrigin = { x: p.x, z: p.z };
      return;
    }
    if (
      self.lastHomeRouteOrigin &&
      self.cachedHomeRoute.length > 0 &&
      distance(p, self.lastHomeRouteOrigin) < 4.5
    ) {
      return;
    }
    self.cachedHomeRoute = self.nav.path(p, dest, self.city.map.props);
    self.lastHomeRouteOrigin = { x: p.x, z: p.z };
  }

  /** Place ou retire le marqueur GPS sur la métropole Blackowl. */
export function setGpsTarget(
    self: BlackWorldController,pos: Vec2 | null): void {
    self.gpsTarget = pos;
    if (!pos) {
      self.game.world.openWorld?.setGpsBeacon(null);
      return;
    }
    // La balise était plantée à y = 0, donc sous le relief/tablier. On la pose
    // à la hauteur réelle du sol (ou de la surface de l'eau pour un point lacustre).
    const ground = transitRoadHeightAt(pos.x, pos.z);
    const water = waterLevelAt(pos.x, pos.z);
    const y = (water !== null ? Math.max(ground, water) : ground) + 0.55;
    self.game.world.openWorld?.setGpsBeacon({ x: pos.x, y, z: pos.z });
  }

  /** Synchronise les véhicules stockés dans les 2 emplacements du garage avec le profil. */
export function syncGarageFromProfile(
    self: BlackWorldController,profile?: Pick<Profile, 'collection' | 'blackworld'>): void {
    if (profile) {
      const owned = ownedVehicles(profile.collection);
      const pv = profile.blackworld?.personalVehicle;
      self.personalVehicle = (pv && ownsVehicle(profile.collection, pv) ? pv : DEFAULT_PERSONAL_VEHICLE) as PersonalVehicleModelId;
      self.garageSlots = normalizeGarageSlots(profile.blackworld?.garageSlots, owned, self.personalVehicle);
      self.vehicleColors = { ...(profile.blackworld?.vehicleColors ?? {}) };
    }
    self.vehicles.syncGarageVehicles(self.garageSlots, self.vehicleColors);
  }

  /** Journalise une opération BW pour l'application Banque du smartphone. */
export function recordBankEntry(
    self: BlackWorldController,label: string, delta: number, profile?: Profile): void {
    const entry: BankTransactionEntry = { label, delta: Math.round(delta), at: Date.now() };
    self.bankHistory = [entry, ...self.bankHistory].slice(0, 30);
    const target = profile ?? self.game.profileRef;
    if (target) {
      target.blackworld = target.blackworld ?? ({ lastDistrict: self.currentDistrict, difficulty: self.game.bwDifficulty, discoveredDistricts: [...self.discoveredDistricts], visitedBuildings: [...self.visitedBuildings], dialoguesCompleted: 0, shootoutsWon: 0, eventsWon: 0, reputation: { ...self.reputation }, playSeconds: 0, completedMissions: [], completedSideMissions: [], missionGrades: {}, contractsCompleted: 0, aircraftDowned: 0, npcMemory: {}, nightSeconds: 0, safehouseVisits: 0, greenhouseHarvests: 0, arcadeBestMs: 0, viewpoints: [], codexDistricts: [] });
      target.blackworld.bankHistory = [...self.bankHistory];
    }
  }

  /** Ouvre ou ferme la porte sectionnelle motorisée du garage et met à jour sa collision. */
export function toggleGarageDoor(
    self: BlackWorldController,forceOpen?: boolean): boolean {
    self.garageDoorOpen = forceOpen ?? !self.garageDoorOpen;
    const doorProp = self.city.map.props.find((pr) => pr.kind === 'garage_door' && pr.buildingId === PLAYER_HOUSE_ID);
    if (doorProp) {
      doorProp.solid = !self.garageDoorOpen;
      if (!self.garageDoorOpen) {
        doorProp.y = 0;
        doorProp.h = PLAYER_HOUSE_LOT.garageDoorHeight;
        // Écarte en douceur le joueur à pied s'il se tient pile sous le tablier à la fermeture
        if (!self.vehicles.active) {
          const p = self.game.player;
          if (Math.abs(p.x - doorProp.x) <= doorProp.w / 2 + 0.36 && Math.abs(p.z - doorProp.z) <= 0.55) {
            p.z = p.z < doorProp.z ? doorProp.z - 0.62 : doorProp.z + 0.62;
          }
        }
      }
    }
    const ow = self.game.world.openWorld;
    if (ow) ow.houseVisualState.garageDoorOpen = self.garageDoorOpen;
    self.game.audio.tone(self.garageDoorOpen ? 310 : 220, 0.22, 'triangle', 0.08);
    return self.garageDoorOpen;
  }

  /** Allume ou éteint la lumière d'une pièce de la maison. */
export function toggleRoomLight(
    self: BlackWorldController,roomId: HouseRoomId): boolean {
    const next = !(self.houseLights[roomId] !== false);
    self.houseLights[roomId] = next;
    const ow = self.game.world.openWorld;
    if (ow) ow.houseVisualState.lights = { ...self.houseLights };
    self.game.audio.ui();
    return next;
  }

  /** Relève tous les courriers non réclamés de la boîte aux lettres. */
export function claimAllMailbox(
    self: BlackWorldController,): { claimedCount: number; bwTotal: number; xpTotal: number } {
    let claimedCount = 0;
    let bwTotal = 0;
    let xpTotal = 0;
    for (const m of PLAYER_MAILBOX_ENTRIES) {
      if (self.mailboxClaimed.has(m.id)) continue;
      self.mailboxClaimed.add(m.id);
      claimedCount++;
      bwTotal += m.rewardBw;
      xpTotal += m.rewardXp;
    }
    if (claimedCount > 0) {
      self.game.hooks.event('bw-reward', { bw: bwTotal, xp: xpTotal, label: 'Boîte aux lettres' });
      recordBankEntry(self, 'Colis Boîte aux lettres', bwTotal);
      self.game.audio.tone(760, 0.2, 'triangle', 0.12);
    }
    const ow = self.game.world.openWorld;
    if (ow) ow.houseVisualState.hasUnreadMail = hasUnreadMail(self, );
    return { claimedCount, bwTotal, xpTotal };
  }

export function hasUnreadMail(
    self: BlackWorldController,): boolean {
    return PLAYER_MAILBOX_ENTRIES.some((m) => !self.mailboxClaimed.has(m.id));
  }

  /** Replace tous les objets physiques de la maison à leur place d'origine et répare vitres & portes. */
export function resetHouseProps(
    self: BlackWorldController,): void {
    self.housePhysics.resetAll();
    const ow = self.game.world.openWorld;
    ow?.glassPanels.repairBuilding(PLAYER_HOUSE_ID);
    ow?.doors.repairBuildingDoors(PLAYER_HOUSE_ID);
    self.game.effects.clearVillaShards?.();
    self.game.audio.ui();
  }

  /** Vrai lorsque l'arme du joueur doit être masquée (conduite, assis, activité biome, pêche, mini-jeu ou port d'un colis à deux mains). */
export function shouldHideWeapon(
    self: BlackWorldController,): boolean {
    return Boolean(
      self.logistics.heldParcelId ||
        self.trucks.isPlayerInTruck ||
        self.buses.isPlayerInBus ||
        self.trams.isPlayerInTram ||
        self.metro.isPlayerInMetro ||
        self.vehicles.active ||
        self.seated ||
        self.isRidingActivity() ||
        self.fish.isFishing ||
        self.minigames.shouldHideWeapon
    );
  }

  /** Déclenche une action du mini-jeu sportif en cours au clic gauche. */
export function tryMinigameAction(
    self: BlackWorldController,): boolean {
    if (!self.minigames.isPlaying) return false;
    return self.minigames.tryPerformAction();
  }

  /** Pose temporairement le colis porté au sol [G] pour permettre de dégainer et combattre. */
export function tryDropHeldParcel(
    self: BlackWorldController,): boolean {
    if (!self.logistics.heldParcelId || self.trucks.isPlayerInTruck) return false;
    const p = self.game.player;
    const dropped = dropHeldParcelAt(self.logistics, p.x, p.y, p.z);
    if (!dropped) return false;
    self.game.gun.visible = true;
    self.game.audio.tone(240, 0.08, 'triangle', 0.07);
    self.game.hooks.event('notice', {
      text: `Colis posé au sol (${dropped.label}) · [E] pour le ramasser.`,
    });
    return true;
  }

export function acceptLogisticsContract(
    self: BlackWorldController,contractId: string): boolean {
    const c = acceptContract(self.logistics, contractId, self.city.logisticsNetwork.destinations);
    if (!c) {
      self.game.hooks.event('notice', { text: 'Terminez ou annulez votre tournée en cours avant d’en accepter une autre.' });
      return false;
    }
    self.game.audio.ui();
    self.game.hooks.event('notice', {
      text: `Contrat accepté : ${c.title} · Prenez vos colis sur les rayonnages de Port-Aigue (${c.parcels.length} colis).`,
    });
    return true;
  }

export function cancelLogisticsContract(
    self: BlackWorldController,): boolean {
    const ok = cancelActiveContract(self.logistics);
    if (ok) {
      self.game.gun.visible = !shouldHideWeapon(self, );
      self.game.audio.ui();
      self.game.hooks.event('notice', { text: 'Tournée logistique annulée.' });
    }
    return ok;
  }

export function preloadWarehouseParcelsToTruck(
    self: BlackWorldController,): number {
    const truckId = self.trucks.activeTruckId ?? 'truck-dock-1';
    const moved = preloadContractIntoTruck(self.logistics, truckId);
    if (moved > 0) {
      self.game.audio.tone(420, 0.1, 'triangle', 0.1);
      self.game.hooks.event('notice', {
        text: `${moved} colis pré-chargé${moved > 1 ? 's' : ''} dans le camion ${truckId === 'truck-dock-2' ? 'BF-02 (Quai 02)' : 'BF-01 (Quai 01)'}.`,
      });
    }
    return moved;
  }

  /**
   * Sélection simplifiée 1-clic d'une tournée de livraison : accepte le contrat,
   * charge automatiquement les colis dans la soute du camion actif et règle le GPS.
   */
export function quickStartTruckDelivery(
    self: BlackWorldController,contractId: string): boolean {
    const truckId = self.trucks.activeTruckId ?? 'truck-dock-1';
    const res = acceptAndLoadContractForTruck(
      self.logistics,
      contractId,
      truckId,
      self.city.logisticsNetwork.destinations
    );
    if (!res) {
      self.game.hooks.event('notice', { text: 'Terminez ou annulez votre tournée en cours avant d’en choisir une autre.' });
      return false;
    }
    const first = res.contract.parcels[0];
    if (first) {
      setGpsTarget(self, { x: first.truckParkPose.x, z: first.truckParkPose.z });
    }
    self.game.audio.tone(520, 0.1, 'triangle', 0.11);
    self.game.hooks.event('notice', {
      text: `Tournée lancée : ${res.contract.title} · ${res.loadedCount} colis chargés · GPS actif vers ${first?.destinationName ?? 'destination'}.`,
    });
    return true;
  }

export function getLogisticsOverview(
    self: BlackWorldController,) {
    return {
      rackOccupied: getOccupiedRackCount(self.logistics),
      rackTotal: self.logistics.racks.length,
      availableContracts: self.logistics.availableContracts,
      activeContract: self.logistics.activeContract,
      heldParcel: findParcelById(self.logistics, self.logistics.heldParcelId),
      totalDelivered: self.logistics.totalDelivered,
      perfectDeliveries: self.logistics.perfectDeliveries,
      totalEarnedBw: self.logistics.totalEarnedBw,
      nearHub: Math.hypot(self.game.player.x - WAREHOUSE_HUB.buildingCenter.x, self.game.player.z - WAREHOUSE_HUB.buildingCenter.z) < 42,
    };
  }

  /** Lance l'objet actuellement porté en main s'il y en a un (clic gauche). */
export function tryThrowHeldProp(
    self: BlackWorldController,): boolean {
    if (!self.housePhysics.getHeld()) return false;
    const res = self.housePhysics.releaseHeld(self.game.player.yaw, 8.8);
    if (!res) return false;
    self.game.audio.tone(360, 0.12, 'triangle', 0.08);
    return true;
  }

  /** Téléporte le joueur directement dans le Hall ou le Garage de sa Villa d'Owl. */
export function teleportHome(
    self: BlackWorldController,destination: HomeTeleportTarget = 'entree'): boolean {
    const dest = destination === 'garage' ? PLAYER_HOUSE_LOT.garageSpawn : PLAYER_HOUSE_LOT.homeSpawn;
    self.forceExitAllVehicles();
    self.game.activeLadder = null;
    self.game.climbEntry = null;
    self.game.climbExit = null;
    self.game.slideTime = 0;
    self.game.player.x = dest.x;
    self.game.player.z = dest.z;
    self.game.player.y = dest.y;
    self.game.player.vx = 0;
    self.game.player.vz = 0;
    self.game.player.yaw = 0;
    self.game.player.pitch = -0.04;
    self.game.velocityY = 0;
    self.game.grounded = true;
    self.game.isSwimming = false;
    self.game.moveVx = 0;
    self.game.moveVz = 0;
    self.currentDistrict = 'owl';
    self.activeDialogue = null;
    self.lastHomeRouteOrigin = null;
    self.currentHouseRoom = roomAtHousePosition(self.game.player);
    refreshHomeRoute(self, self.game.player);
    self.game.world.openWorld?.streamAround(self.game.player, 9);
    self.vehicles.step(0);
    populateAroundPlayer(self, true);
    return true;
  }

  /** Lance une téléportation animée vers la Villa (Hall ou Garage), instantanée si animations désactivées. */
export function requestTeleportHome(
    self: BlackWorldController,destination: HomeTeleportTarget = 'entree'): boolean {
    const noAnim = Boolean(self.game.settings.reduceMotion || self.game.settings.motionLevel === 'off');
    self.game.audio.teleportWarp?.();
    if (noAnim) {
      return teleportHome(self, destination);
    }
    self.pendingTeleport = { dest: destination, elapsed: 0, duration: 0.62, swapped: false };
    self.game.hooks.event('bw-tp-anim', { phase: 'start', dest: destination });
    return true;
  }

  /** Service Voiturier : livre un slot du garage ou un véhicule possédé sur la voie libre la plus proche. */
export function callValetService(
    self: BlackWorldController,slotOrModel: 0 | 1 | PersonalVehicleModelId): { ok: boolean; message: string; distMeters: number } {
    const p = self.game.player;
    const atVilla = roomAtHousePosition(p) !== null || distance(p, PLAYER_HOUSE_LOT.drivewayDelivery) < 28;
    let spot: { x: number; y: number; z: number; rotY: number } = { ...PLAYER_HOUSE_LOT.drivewayDelivery };

    if (!atVilla) {
      let found: { x: number; y: number; z: number; rotY: number } | null = null;
      const radii = [7, 10, 14, 18];
      const maxValet = BLACKOWL_HALF - 14;
      for (const r of radii) {
        if (found) break;
        for (let k = 0; k < 8; k++) {
          const ang = p.yaw + (k * Math.PI) / 4;
          const cx = clamp(p.x - Math.sin(ang) * r, -maxValet, maxValet);
          const cz = clamp(p.z - Math.cos(ang) * r, -maxValet, maxValet);
          const gy = terrainHeightAt(cx, cz);
          if (isInHarborWater(cx, cz) || waterLevelAt(cx, cz) !== null || roomAtHousePosition({ x: cx, y: 0, z: cz }) !== null) continue;
          if (!circleBlocked({ x: cx, z: cz }, 2.35, self.city.map.props, gy, 2.2)) {
            found = { x: cx, y: gy + 0.05, z: cz, rotY: p.yaw };
            break;
          }
        }
      }
      if (found) spot = found;
      else {
        const fx = clamp(p.x - Math.sin(p.yaw) * 6, -maxValet, maxValet);
        const fz = clamp(p.z - Math.cos(p.yaw) * 6, -maxValet, maxValet);
        spot = {
          x: fx,
          y: terrainHeightAt(fx, fz) + 0.05,
          z: fz,
          rotY: p.yaw,
        };
      }
    }

    const res = self.vehicles.deliverValetVehicle(slotOrModel, spot, self.vehicleColors);
    if (!res.ok) {
      return {
        ok: false,
        message: 'Voiturier indisponible : descendez d’abord de ce véhicule ou assignez un slot du garage.',
        distMeters: 0,
      };
    }
    if (typeof slotOrModel === 'string' && !self.garageSlots.includes(slotOrModel)) {
      self.garageSlots[0] = slotOrModel;
    }
    if (!self.garageDoorOpen && atVilla) {
      toggleGarageDoor(self, true);
    }
    setGpsTarget(self, { x: spot.x, z: spot.z });
    const distMeters = Math.max(1, Math.round(distance(p, spot)));
    self.game.audio.tone(660, 0.14, 'triangle', 0.09);
    return {
      ok: true,
      message: atVilla
        ? `Voiturier : ${res.label} stationné(e) devant votre allée (${distMeters} m).`
        : `Voiturier : ${res.label} livré(e) à proximité (${distMeters} m · balise GPS posée).`,
      distMeters,
    };
  }

  /** Gain de combat (BW pas de 5, XP/score pas de 10) majoré selon la difficulté. */
