/**
 * ============================================================================
 * CONTRÔLEUR DE SESSION BLACKWORLD 2.1 (BLACKOWL VIVANT & IA TACTIQUE)
 * ============================================================================
 *
 * Orchestre tout ce qui fait de Blackowl un monde ouvert ultra-vivant 100 % PNJ :
 *  - Pool de 40 PNJ actifs (citoyens, défenseurs, Sentinelles alliées, factions hostiles) ;
 *  - Routines quotidiennes réalistes (marche sur trottoirs, visites de boutiques/cafés,
 *    lèche-vitrine, repos sur places, discussions en petits groupes de 2–3 PNJ) ;
 *  - IA de combat tactique : mise à couvert derrière murs/voitures/conteneurs,
 *    contournement latéral (flank), appel de renforts radio, refuge des civils
 *    À L'INTÉRIEUR des bâtiments en fusillade et célébrations après victoire ;
 *  - Interactions complètes dans les 88 bâtiments visitables (Boutiques BW, Armureries,
 *    Mode, Tech-Store, Cliniques, Pharmacies, Cafés/Restos, Banques, Métros, Postes…) ;
 *  - Réapparition à la clinique ou pharmacie la plus proche en cas de mort.
 */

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
import { supportHeight, verticalStep, resolveSafeSpawnPosition } from '../traversal.ts';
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

export { type ActiveDialogueState, type BlackWorldSnapshot, type ContextPrompt, type OpenWorldNpc, SECURITY_GUARD_BUILDINGS } from './blackworld-controller-types.ts';
import {
  acceptLogisticsContract,
  callValetService,
  cancelLogisticsContract,
  claimAllMailbox,
  claimDailyHouseSafe,
  getLogisticsOverview,
  hasUnreadMail,
  preloadWarehouseParcelsToTruck,
  quickStartTruckDelivery,
  recordBankEntry,
  refreshHomeRoute,
  requestTeleportHome,
  resetHouseProps,
  serviceGarageVehicles,
  setGpsTarget,
  setRadio,
  shouldHideWeapon,
  staminaBoostFactor,
  syncGarageFromProfile,
  teleportHome,
  toggleGarageDoor,
  toggleHouseSecurity,
  toggleHouseStereo,
  toggleRoomLight,
  tryDropHeldParcel,
  tryMinigameAction,
  tryThrowHeldProp,
} from './blackworld-controller-house.ts';
import { chooseDialogue, closeDialogue, interact, registerArcadeShot } from './blackworld-controller-interact.ts';
import {
  balanceSkirmishTeams,
  notePlayerShot,
  onActorKilled,
  onEventStarted,
  populateAroundPlayer,
  removeNpc,
  spawnBuildingSecurityGuards,
  spawnBuildingVendors,
  spawnBusStopNpcsAndEnemies,
  spawnNpc,
  spawnTramStopEnemies,
} from './blackworld-controller-spawn.ts';
import { noteTrafficAccident, onCarjack, reactAround, sitOnSeat, snapshot, standUp, step, updateSeatedPlayer } from './blackworld-controller-step.ts';

export class BlackWorldController {
  readonly city: BlackowlCityData;
  readonly nav: WorldNavigation;
  readonly director = new ShootoutDirector();
  readonly missions: MissionManager;
  vehicles: VehicleController = createVehicleStub();
  trams: TramSystem = createTramStub();
  metro: MetroSystem = createMetroStub();
  buses: BusSystem = createBusStub();
  readonly logistics: LogisticsState;
  readonly warehouseVisual: WarehouseLogisticsVisual;
  readonly parcelCarryVisuals: ParcelCarryVisualSystem;
  trucks: TruckSystem = createTruckStub();
  transitLoaded = false;
  transitPromise: Promise<void> | null = null;
  disposed = false;
  readonly housePhysics: PlayerHousePhysicsWorld;
  readonly sleds: SledController;
  readonly watercraft: WatercraftController;
  readonly fish: FishSystem;
  readonly zooAnimals: ZooAndWildlifeSystem;
  readonly minigames: CityMinigamesSystem;
  aircraftDowned = 0;
  airTargetHud: { label: string; hp: number; maxHp: number; retaliating: boolean; until: number } | null = null;

  npcs = new Map<number, OpenWorldNpc>();
  currentDistrict: DistrictId = 'owl';
  activeBuilding: BuildingSpec | null = null;
  activeDialogue: ActiveDialogueState | null = null;
  currentPrompt: ContextPrompt | null = null;
  seated: SeatSpot | null = null;
  seatReturnPos: Vec3 | null = null;
  reputation: Record<DistrictId, number> = {
    owl: 20,
    sylva: 0,
    givremur: 0,
    braise: 0,
    port_aigue: 0,
    apex_chantier: 0,
    foret_est: 10,
    montagnes_ouest: 10,
    lac_nord: 10,
    zoo_sud: 10,
  };
  discoveredDistricts = new Set<DistrictId>(['owl']);
  visitedBuildings = new Set<string>();
  claimedCivicVenues = new Set<string>();
  safehouseVisits = 0;
  greenhouseHarvests = 0;
  arcadeBestMs = 0;
  viewpoints = new Set<string>();
  codexDistricts = new Set<DistrictId>();
  safehouseOpenedAt = new Map<string, number>();
  arcade: ArcadeChallengeState | null = null;
  /** Conversations terminées par script (mémoire locale des PNJ). */
  npcMemory: Record<string, number> = {};

  nextNpcId = 100;
  spawnTimer = 0;
  /** Identifiant de l'émissaire allié d'une mission `escort_vip` en cours. */
  escortVipId: number | null = null;
  rand = seeded(0xb1ac_7777);
  lastPlayerShot = -99;
  lastShootoutWonAt = -99;
  playSecondsAccum = 0;
  combatQuietUntil = 0;
  nextAmbientSkirmish = 0;
  ambientSkirmish: { ids: number[]; center: Vec2; until: number } | null = null;
  usedNames = new Set<string>();
  lastNoticeAt = -99;
  alertScore = 0;
  gpsTarget: Vec2 | null = null;
  houseLights: Record<HouseRoomId, boolean> = defaultHouseLights();
  garageDoorOpen = true;
  houseSecurityArmed = false;
  houseStereoOn = false;
  radioStation: RadioStationId = 'off';
  lastRadioStation: Exclude<RadioStationId, 'off'> = 'synthwave';
  radioVolume = 0.55;
  tvOn = true;
  pcOn = true;
  personalVehicle: PersonalVehicleModelId = DEFAULT_PERSONAL_VEHICLE;
  garageSlots: [string | null, string | null] = [DEFAULT_PERSONAL_VEHICLE, null];
  vehicleColors: Record<string, number> = {};
  mailboxClaimed = new Set<string>();
  bankHistory: BankTransactionEntry[] = [];
  currentHouseRoom: HouseRoomSpec | null = null;
  sessionKills = 0;
  sessionDistance = 0;
  lastTrackPos: Vec2 | null = null;
  pendingTeleport: { dest: HomeTeleportTarget; elapsed: number; duration: number; swapped: boolean } | null = null;
  buildingCooldowns = new Map<string, number>();
  postShootoutRecoveryUntil = -99;
  cachedHomeRoute: Vec2[] = [];
  lastHomeRouteOrigin: Vec2 | null = null;
  houseStaminaBoostUntil = 0;

  // Tampons réutilisables sans allocation GC sur le pas fixe 120 Hz
  readonly actorGrid = new SpatialActorGrid<Actor>(8);
  readonly nearbyActorsBuf: Actor[] = [];
  readonly nearColsBuf: Box[] = [];
  readonly dynPropsBuf: Box[] = [];
  readonly movingBodiesBuf: ReturnType<VehicleController['movingBodies']>[number][] = [];
  readonly tramObstaclesBuf: Box[] = [];
  readonly dynamicVehicleBoxesBuf: Box[] = [];
  readonly busObstaclesBuf: Box[] = [];
  readonly truckObstaclesBuf: Box[] = [];
  readonly npcPeersBuf: RoutinePeer[] = [];
  readonly npcPeerPool: RoutinePeer[] = [];
  readonly npcGoalsBuf: Vec2[] = [];
  readonly npcGoalPool: Vec2[] = [];
  readonly activeHostilePosBuf: Vec2[] = [];
  readonly activeHostilePosPool: Vec2[] = [];
  readonly doorActorPosBuf: Vec2[] = [];
  readonly doorActorPosPool: Vec2[] = [];
  readonly eyeABuf: Vec3 = { x: 0, y: 0, z: 0 };
  readonly eyePBuf: Vec3 = { x: 0, y: 0, z: 0 };
  readonly eyeOtherBuf: Vec3 = { x: 0, y: 0, z: 0 };
  readonly probeBufB: Vec2 = { x: 0, z: 0 };
  readonly probeBufC: Vec2 = { x: 0, z: 0 };
  readonly fanEven = [0.32, -0.32, 0.66, -0.66, 1.02, -1.02, 1.42, -1.42, 1.9, -1.9, 2.5];
  readonly fanOdd = [-0.32, 0.32, -0.66, 0.66, -1.02, 1.02, -1.42, 1.42, -1.9, 1.9, -2.5];
  auxAccum = 0;


  staminaBoostFactor(): number { return staminaBoostFactor(this); }
  get radioState(): { station: RadioStationId; volume: number } {
    return { station: this.radioStation, volume: this.radioVolume };
  }
  get npcCap(): number {
    const tier: Quality = this.game.software
      ? 'performance'
      : this.game.settings.quality === 'auto'
        ? (this.game.autoQuality?.tier ?? 'balanced')
        : this.game.settings.quality;
    return tier === 'performance' ? 24 : tier === 'balanced' ? 44 : NPC_CAP_ULTRA;
  }
  get difficulty(): BlackWorldDifficultyProfile {
    return difficultyProfile(this.game.bwDifficulty);
  }
  setRadio(station: RadioStationId, volume?: number) { return setRadio(this, station, volume); }
  toggleHouseSecurity(): boolean { return toggleHouseSecurity(this); }
  toggleHouseStereo(): boolean { return toggleHouseStereo(this); }
  claimDailyHouseSafe(profile?: Profile) { return claimDailyHouseSafe(this, profile); }
  serviceGarageVehicles(profile?: Profile): void { serviceGarageVehicles(this, profile); }
  setGpsTarget(pos: Vec2 | null): void { setGpsTarget(this, pos); }
  syncGarageFromProfile(profile?: Pick<Profile, 'collection' | 'blackworld'>): void { syncGarageFromProfile(this, profile); }
  recordBankEntry(label: string, delta: number, profile?: Profile): void { recordBankEntry(this, label, delta, profile); }
  toggleGarageDoor(forceOpen?: boolean): boolean { return toggleGarageDoor(this, forceOpen); }
  toggleRoomLight(roomId: HouseRoomId): boolean { return toggleRoomLight(this, roomId); }
  claimAllMailbox() { return claimAllMailbox(this); }
  hasUnreadMail(): boolean { return hasUnreadMail(this); }
  resetHouseProps(): void { resetHouseProps(this); }
  shouldHideWeapon(): boolean { return shouldHideWeapon(this); }
  tryMinigameAction(): boolean { return tryMinigameAction(this); }
  tryDropHeldParcel(): boolean { return tryDropHeldParcel(this); }
  acceptLogisticsContract(contractId: string): boolean { return acceptLogisticsContract(this, contractId); }
  cancelLogisticsContract(): boolean { return cancelLogisticsContract(this); }
  preloadWarehouseParcelsToTruck(): number { return preloadWarehouseParcelsToTruck(this); }
  quickStartTruckDelivery(contractId: string): boolean { return quickStartTruckDelivery(this, contractId); }
  getLogisticsOverview() { return getLogisticsOverview(this); }
  tryThrowHeldProp(): boolean { return tryThrowHeldProp(this); }
  teleportHome(destination: HomeTeleportTarget = 'entree'): boolean { return teleportHome(this, destination); }
  requestTeleportHome(destination: HomeTeleportTarget = 'entree'): boolean { return requestTeleportHome(this, destination); }
  callValetService(slotOrModel: 0 | 1 | PersonalVehicleModelId) { return callValetService(this, slotOrModel); }

  combatGain(base: number, step = 5): number {
    return scaleReward(base, this.game.bwDifficulty, step);
  }

  constructor(readonly game: Game) {
    this.city = getBlackowlCity();
    this.nav = new WorldNavigation(this.city.navNodes);
    this.missions = new MissionManager(this.city);
    this.missions.difficulty = game.bwDifficulty;
    this.director.difficulty = game.bwDifficulty;
    this.logistics = createLogisticsState(this.city.logisticsNetwork.destinations);
    this.warehouseVisual = new WarehouseLogisticsVisual();
    this.parcelCarryVisuals = new ParcelCarryVisualSystem();
    this.game.scene.add(this.warehouseVisual.root);
    this.game.scene.add(this.parcelCarryVisuals.root);
    this.housePhysics = new PlayerHousePhysicsWorld(
      (pos, intensity) => {
        const d = Math.hypot(pos.x - this.game.player.x, pos.z - this.game.player.z);
        if (d < 18) this.game.audio.tone(210 + intensity * 140, 0.06, 'sine', 0.035 * intensity);
      },
      (prop, mat, pos) => {
        const d = Math.hypot(pos.x - this.game.player.x, pos.z - this.game.player.z);
        if (mat === 'glass') this.game.audio.shatterGlass?.(d);
        else this.game.audio.shatterCeramic?.(d);
        const dir = { x: prop.vx || 0, y: 0.25, z: prop.vz || 0 };
        const mag = Math.hypot(dir.x, dir.y, dir.z) || 1;
        this.game.effects.shatterBurst?.(pos, { x: dir.x / mag, y: dir.y / mag, z: dir.z / mag }, mat);
        this.game.effects.addVillaFloorShards?.(pos, mat, 5);
      }
    );
    this.sleds = new SledController(game);
    this.watercraft = new WatercraftController(game);
    this.fish = new FishSystem(game);
    this.zooAnimals = new ZooAndWildlifeSystem(game);
    this.minigames = new CityMinigamesSystem(game, this.city.recreationZones);
    this.game.scene.add(this.sleds.root, this.watercraft.root, this.fish.root, this.zooAnimals.root, this.minigames.root);
  }

  /** Vrai lorsque le joueur pilote/monte une activité biome (luge, télésiège, barque, train Zoo). */
  isRidingActivity(): boolean {
    return this.sleds.isRiding || this.watercraft.isRiding || this.zooAnimals.isRidingTrain;
  }

  /** Attribue une récompense BW/XP d'exploration ou d'activité nature avec notification et relevé bancaire. */
  grantReward(bw: number, label: string): void {
    const cleanBw = Math.max(0, Math.round(bw));
    if (cleanBw > 0) {
      recordBankEntry(this, label, cleanBw);
      this.game.hooks.event('bw-reward', { bw: cleanBw, xp: Math.round(cleanBw * 1.5) });
    }
    this.game.audio.tone(720, 0.14, 'triangle', 0.1);
    this.game.hooks.event('notice', { text: `${label} (+${cleanBw} BW)` });
  }

  /** Charge à la demande les contrôleurs 3D de transit & trafic (Chunk `blackworld-transit`). */
  async ensureTransitRuntime(): Promise<void> {
    if (this.transitLoaded || this.disposed) return;
    if (this.transitPromise) return this.transitPromise;
    this.transitPromise = import('./transit-runtime.ts')
      .then((rt) => {
        if (this.disposed || this.transitLoaded) return;
        this.transitLoaded = true;
        this.vehicles = new rt.VehicleController(this.game, this.city, {
          onCarjack: (pos) => onCarjack(this, pos),
          onReaction: (event, pos) => reactAround(this, event, pos),
        });
        this.trams = new rt.TramSystem(this.game, this.city);
        this.metro = new rt.MetroSystem(this.game, this.city);
        this.buses = new rt.BusSystem(this.game, this.city);
        this.trucks = new rt.TruckSystem(this.game, this.city, this.logistics);
        this.game.world?.openWorld?.attachTransit?.(rt.AerialTrafficSystem, rt.RoadTrafficSystem);
        this.game.world?.openWorld?.setVehicleHeadlightHook((pos) => this.vehicles.headlightSources(pos));
        syncGarageFromProfile(this, this.game.profileRef);
        this.vehicles.step(0);
      })
      .finally(() => {
        this.transitPromise = null;
      });
    return this.transitPromise;
  }

  /** Initialise une session BlackWorld à partir de la sauvegarde locale. */
  start(saved?: Partial<BlackWorldSave>): void {
    this.clear();
    if (typeof document !== 'undefined' && typeof HTMLElement !== 'undefined') void import('../ui/bw-session-style.ts');
    void this.ensureTransitRuntime();
    this.director.reset();
    this.housePhysics.resetAll();
    this.combatQuietUntil = this.game.time + 60;
    this.nextAmbientSkirmish = this.game.time + 300;
    this.ambientSkirmish = null;
    this.aircraftDowned = saved?.aircraftDowned ?? 0;
    this.safehouseVisits = saved?.safehouseVisits ?? 0;
    this.greenhouseHarvests = saved?.greenhouseHarvests ?? 0;
    this.arcadeBestMs = saved?.arcadeBestMs ?? 0;
    this.logistics.totalDelivered = saved?.deliveriesCompleted ?? 0;
    this.logistics.perfectDeliveries = saved?.perfectDeliveries ?? 0;
    this.logistics.totalEarnedBw = saved?.logisticsEarningsBw ?? 0;
    this.viewpoints = new Set(saved?.viewpoints ?? []);
    this.codexDistricts = new Set(saved?.codexDistricts ?? []);
    this.houseLights = { ...defaultHouseLights(), ...(saved?.houseLights ?? {}) };
    this.garageDoorOpen = saved?.garageDoorOpen ?? true;
    this.mailboxClaimed = new Set(saved?.mailboxClaimed ?? []);
    this.bankHistory = [...(saved?.bankHistory ?? [])];
    const doorProp = this.city.map.props.find((pr) => pr.kind === 'garage_door' && pr.buildingId === PLAYER_HOUSE_ID);
    if (doorProp) {
      doorProp.solid = !this.garageDoorOpen;
      doorProp.y = 0;
      doorProp.h = PLAYER_HOUSE_LOT.garageDoorHeight;
    }
    this.game.world.openWorld?.setHouseImpulseHook((o, r, f) => this.housePhysics.impulseAt(o, r, f));
    this.game.world.openWorld?.setVehicleHeadlightHook((pos) => this.vehicles.headlightSources(pos));
    if (this.game.world.openWorld) {
      this.game.world.openWorld.houseVisualState = {
        lights: { ...this.houseLights },
        garageDoorOpen: this.garageDoorOpen,
        hasUnreadMail: this.hasUnreadMail(),
        tvOn: this.tvOn,
        pcOn: this.pcOn,
      };
      this.game.world.openWorld.syncGarageDoorInitial(this.garageDoorOpen);
    }
    this.safehouseOpenedAt.clear();
    this.arcade = null;
    this.npcMemory = { ...(saved?.npcMemory ?? {}) };
    if (saved?.discoveredDistricts) {
      for (const d of saved.discoveredDistricts) this.discoveredDistricts.add(d);
    }
    if (saved?.visitedBuildings) {
      for (const b of saved.visitedBuildings) this.visitedBuildings.add(b);
    }
    if (saved?.reputation) {
      this.reputation = { ...this.reputation, ...saved.reputation };
    }
    const defaultSpawn = { x: 87.5, y: 0.08, z: 95.4 };
    const rawSpawn = saved?.lastPosition ?? defaultSpawn;
    const clampedSpawn = {
      x: clamp(rawSpawn.x, -BLACKOWL_HALF + 12, BLACKOWL_HALF - 12),
      y: rawSpawn.y,
      z: clamp(rawSpawn.z, -BLACKOWL_HALF + 12, BLACKOWL_HALF - 12),
    };
    const safeSpawn = resolveSafeSpawnPosition(
      clampedSpawn,
      defaultSpawn,
      this.city.map.props,
      terrainHeightAt
    );
    const validSpawn =
      Number.isFinite(safeSpawn.x) &&
      Number.isFinite(safeSpawn.y) &&
      Number.isFinite(safeSpawn.z) &&
      safeSpawn.y > -30 &&
      safeSpawn.y < 120
        ? safeSpawn
        : defaultSpawn;
    this.game.player.x = validSpawn.x;
    this.game.player.y = validSpawn.y;
    this.game.player.z = validSpawn.z;
    this.currentDistrict = districtAt(this.game.player.x, this.game.player.z);
    this.discoveredDistricts.add(this.currentDistrict);
    this.missions.init(
      saved?.completedMissions,
      saved?.contractsCompleted ?? 0,
      this.currentDistrict,
      saved?.completedSideMissions,
      saved?.missionGrades,
      saved?.claimedChapters
    );
    this.syncMissionBeacon();

    // Synchronise les 2 véhicules stockés dans le garage de la villa
    const owned = ownedVehicles(this.game.collection);
    this.personalVehicle = (saved?.personalVehicle && ownsVehicle(this.game.collection, saved.personalVehicle)
      ? saved.personalVehicle
      : DEFAULT_PERSONAL_VEHICLE) as PersonalVehicleModelId;
    this.garageSlots = normalizeGarageSlots(saved?.garageSlots, owned, this.personalVehicle);
    this.vehicleColors = { ...(saved?.vehicleColors ?? {}) };
    this.vehicles.syncGarageVehicles(this.garageSlots, this.vehicleColors);

    populateAroundPlayer(this, true);
    spawnBuildingSecurityGuards(this);
    spawnBuildingVendors(this);
    spawnTramStopEnemies(this);
    spawnBusStopNpcsAndEnemies(this);
    this.game.hooks.event('bw-district', {
      district: this.currentDistrict,
      name: DISTRICTS[this.currentDistrict].name,
      tagline: DISTRICTS[this.currentDistrict].tagline,
      discovered: true,
    });
  }

  clear(): void {
    for (const npc of this.npcs.values()) {
      const v = this.game.visuals.get(npc.actor.id);
      if (v) {
        this.game.scene.remove(v.root);
        disposeModel(v.root);
        this.game.visuals.delete(npc.actor.id);
      }
    }
    this.forceExitAllVehicles();
    this.vehicles.reset();
    this.minigames.reset();
    this.trams.forceExit();
    this.metro.forceExit();
    this.buses.forceExit();
    this.trucks.forceExit();
    this.npcs.clear();
    this.activeDialogue = null;
    this.currentPrompt = null;
    this.activeBuilding = null;
    this.pendingTeleport = null;
    this.escortVipId = null;
    this.arcade = null;
    this.alertScore = 0;
    this.gpsTarget = null;
    this.buildingCooldowns.clear();
    this.usedNames.clear();
    this.ambientSkirmish = null;
    this.airTargetHud = null;
    this.lastNoticeAt = -99;
    this.game.world.openWorld?.setGpsBeacon(null);
    this.game.world.openWorld?.setMissionBeacon?.(null);
    this.game.world.openWorld?.setObjectiveProps?.(null, []);
  }

  /** Synchronise la balise 3D dorée de mission avec l'étape ou le prochain point d'indice courant. */
  syncMissionBeacon(): void {
    const pos = this.missions.activeTargetPos();
    if (pos) {
      const ground = transitRoadHeightAt(pos.x, pos.z);
      const water = waterLevelAt(pos.x, pos.z);
      const y = (water !== null ? Math.max(ground, water) : ground) + 0.55;
      this.game.world.openWorld?.setMissionBeacon?.({ x: pos.x, y, z: pos.z });
    } else {
      this.game.world.openWorld?.setMissionBeacon?.(null);
    }
    const props = this.missions.activeObjectiveProps();
    this.game.world.openWorld?.setObjectiveProps?.(
      props?.kind ?? null,
      (props?.points ?? []).map((p) => ({ x: p.x, z: p.z, y: supportHeight(p, 0, this.city.map.props) }))
    );
  }

  /** Libellé de la touche du journal (remappable), pour les messages affichés au joueur. */
  missionsKeyLabel(): string {
    return keyLabel(this.game.settings.bindings?.missions?.[0] ?? 'KeyJ');
  }

  /** Gère l'avancement, la réussite ou l'échec d'une mission/contrat. */
  handleMissionOutcome(outcome: MissionEventOutcome | null): void {
    if (!outcome) return;
    if (outcome.kind === 'step_advanced') {
      this.game.audio.ui();
      if (outcome.nextStep?.spawnAmbush) {
        const focus = outcome.nextStep.targetPos ?? this.game.player;
        balanceSkirmishTeams(this, focus, outcome.mission.district, outcome.nextStep.spawnAmbush, 1);
      }
      // Étape d'escorte VIP : fait apparaître un émissaire allié qui suit le joueur
      if (outcome.nextStep?.kind === 'escort_vip' && this.npcs.size < this.npcCap) {
        const p = this.game.player;
        const vipPos = { x: p.x + 2.2, z: p.z + 1.8 };
        const vip = spawnNpc(this, 'citizen', this.currentDistrict, vipPos);
        if (vip) {
          vip.recruited = true;
          vip.posture = 'following';
          this.escortVipId = vip.actor.id;
          this.game.hooks.event('notice', {
            text: `Escorte lancée : ${vip.actor.name} vous suit vers le point d’arrivée.`,
          });
        }
      }
      this.game.hooks.event('notice', {
        text: `Mission · ${outcome.mission.title} : ${outcome.nextStep?.label ?? 'Étape suivante'}`,
      });
      this.syncMissionBeacon();
    } else if (outcome.kind === 'completed') {
      const m = outcome.mission;
      const bwTotal = this.combatGain(outcome.totalBw ?? m.rewardBw);
      const xpTotal = this.combatGain(outcome.totalXp ?? m.rewardXp, 10);
      const scoreTotal = this.combatGain(m.rewardScore, 10);
      this.game.playerScore += scoreTotal;
      this.reputation[m.district] = clamp((this.reputation[m.district] ?? 0) + m.rewardRep, -100, 100);
      this.game.audio.tone(820, 0.25, 'triangle', 0.14);
      this.game.hooks.event('bw-mission-complete', {
        id: m.id,
        title: m.title,
        kind: m.kind,
        grade: outcome.grade,
        bonusMet: outcome.bonusMet,
        debrief: m.debrief,
        bw: bwTotal,
        xp: xpTotal,
        score: scoreTotal,
        completedMissions: [...this.missions.completedCampaignIds],
        completedSideMissions: [...this.missions.completedSideIds],
        missionGrades: { ...this.missions.missionGrades },
        contractsCompleted: this.missions.contractsCompleted,
        claimedChapters: [...this.missions.claimedChapters],
        chapter: outcome.chapter ?? null,
      });
      this.escortVipId = null;
      this.syncMissionBeacon();
    } else if (outcome.kind === 'failed') {
      this.escortVipId = null;
      this.game.hooks.event('notice', {
 text:
          outcome.reason === 'detected'
     ? `Vous avez été repéré : ${outcome.mission.title} échoue — ouvrez [${this.missionsKeyLabel()}] pour la relancer.`
     : outcome.reason === 'vip_lost'
     ? `L’émissaire a été perdu : ${outcome.mission.title} échoue — ouvrez [${this.missionsKeyLabel()}] pour la relancer.`
     : `Mission expirée : ${outcome.mission.title} — ouvrez [${this.missionsKeyLabel()}] pour la relancer.`,
      });
      this.syncMissionBeacon();
    }
  }

  /** Appelé à chaque explosion : détruit les caches d'une étape `destroy_cache` dans le souffle. */
  onExplosion(origin: Vec3, radius: number, byPlayer: boolean): void {
    if (!byPlayer) return;
    const { destroyed, outcome } = this.missions.recordBlast({ x: origin.x, z: origin.z }, radius);
    if (destroyed === 0) return;
    this.game.hooks.event('notice', {
      text: destroyed > 1 ? `${destroyed} caches détruites.` : 'Cache détruite.',
    });
    if (outcome) this.handleMissionOutcome(outcome);
    else this.syncMissionBeacon();
  }

  /** Appelé lorsqu'un appareil aérien est endommagé par le joueur. */
  noteAircraftHit(label: string, hp: number, maxHp: number, retaliating: boolean): void {
    this.airTargetHud = {
      label,
      hp: Math.max(0, Math.ceil(hp)),
      maxHp: Math.ceil(maxHp),
      retaliating,
      until: this.game.time + 4.5,
    };
  }

  /** Appelé lorsqu'un avion ou hélicoptère est abattu : récompense + alerte + progression mission. */
  onAircraftDowned(info: { label: string; bw: number; xp: number; score: number }): void {
    this.aircraftDowned += 1;
    this.airTargetHud = null;
    this.alertScore = Math.min(10, this.alertScore + 2.4);
    const score = this.combatGain(info.score, 10);
    this.game.playerScore += score;
    this.game.audio.kill();
    this.game.hooks.event('bw-aircraft-down', {
      label: info.label,
      bw: this.combatGain(info.bw),
      xp: this.combatGain(info.xp, 10),
      score,
      aircraftDowned: this.aircraftDowned,
    });
    this.handleMissionOutcome(this.missions.recordEvent('down_aircraft', 1));
  }

  /** Point de réapparition à la clinique / pharmacie la plus proche du joueur. */
  nearestRespawnPoint(): { x: number; z: number; label: string } {
    const p = this.game.player;
    let best: BuildingSpec | null = null;
    let bestD = Infinity;
    for (const b of this.city.buildings) {
      if (!b.enterable) continue;
      if (b.archetype !== 'clinic' && b.archetype !== 'pharmacy') continue;
      const d = distance(p, b);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (best) {
      return { x: best.x, z: best.z + best.d / 2 + 2.8, label: best.name };
    }
    const ft = DISTRICTS[this.currentDistrict].fastTravel;
    return { x: ft.x, z: ft.z, label: DISTRICTS[this.currentDistrict].name };
  }


  notePlayerShot(): void { notePlayerShot(this); }
  onActorKilled(victim: Actor, killer: Actor, headshot: boolean): void { onActorKilled(this, victim, killer, headshot); }
  removeNpc(id: number): void { removeNpc(this, id); }

  fastTravel(district: DistrictId): boolean {
    if (!this.discoveredDistricts.has(district)) return false;
    const dest = DISTRICTS[district].fastTravel;
    const safe = this.findTravelPoint(dest.x, dest.z);
    if (!safe) {
      this.game.hooks.event('notice', {
        text: `Voyage rapide impossible vers ${DISTRICTS[district].name} : aucun point praticable à proximité.`,
      });
      return false;
    }
    this.teleportToTravelPoint(safe, district, `Voyage rapide vers ${DISTRICTS[district].name}.`);
    return true;
  }

  /** Voyage immédiat vers la balise GPS posée sur la carte ou le téléphone. */
  travelToGps(): boolean {
    const target = this.gpsTarget;
    if (!target) {
      this.game.hooks.event('notice', { text: 'Aucun point GPS actif : touchez la carte pour en poser un.' });
      return false;
    }
    const safe = this.findTravelPoint(target.x, target.z);
    if (!safe) {
      this.game.hooks.event('notice', {
        text: 'Point GPS inaccessible : choisissez un point sur la terre ferme, hors bâtiment.',
      });
      return false;
    }
    const district = districtAt(safe.x, safe.z);
    this.teleportToTravelPoint(safe, district, 'Voyage GPS effectué.');
    return true;
  }

  findTravelPoint(x: number, z: number): SafeTravelPoint | null {
    return findSafeTravelPoint(
      {
        props: this.city.map.props,
        buildings: this.city.buildings,
        halfWidth: this.city.map.width * 0.5,
        halfDepth: this.city.map.depth * 0.5,
      },
      x,
      z
    );
  }

  /** Sort immédiatement de tout véhicule, siège, échelle, pêche, mini-jeu ou activité de déplacement. */
  forceExitAllVehicles(): void {
    if (this.vehicles.active) this.vehicles.exit(false);
    if (this.trams.isPlayerInTram) this.trams.forceExit();
    if (this.metro.isPlayerInMetro) this.metro.forceExit();
    if (this.buses.isPlayerInBus) this.buses.forceExit();
    if (this.trucks.isPlayerInTruck) this.trucks.forceExit();
    if (this.sleds.isRiding) this.sleds.toggleInteract();
    if (this.watercraft.isRiding) this.watercraft.toggleInteract();
    if (this.zooAnimals.isRidingTrain) this.zooAnimals.toggleInteract();
    if (this.fish.isFishing) this.fish.cancelFishing();
    if (this.minigames.isPlaying) this.minigames.reset();
    if (this.seated) this.standUp();
    this.seated = null;
    this.seatReturnPos = null;
  }

  teleportToTravelPoint(safe: SafeTravelPoint, district: DistrictId, message: string): void {
    this.forceExitAllVehicles();
    this.game.activeLadder = null;
    this.game.climbEntry = null;
    this.game.climbExit = null;
    this.game.slideTime = 0;
    const p = this.game.player;
    p.x = safe.x;
    p.y = safe.y;
    p.z = safe.z;
    p.vx = 0;
    p.vz = 0;
    p.pitch = -0.04;
    this.game.velocityY = 0;
    this.game.grounded = true;
    this.game.isSwimming = false;
    this.game.moveVx = 0;
    this.game.moveVz = 0;
    this.currentDistrict = district;
    this.currentHouseRoom = roomAtHousePosition(p);
    this.activeDialogue = null;
    this.seated = null;
    this.seatReturnPos = null;
    this.lastHomeRouteOrigin = null;
    refreshHomeRoute(this, p);
    this.game.world.openWorld?.streamAround(p, 9);
    this.vehicles.step(0);
    populateAroundPlayer(this, true);
    spawnBuildingSecurityGuards(this);
    spawnBuildingVendors(this);
    spawnTramStopEnemies(this);
    spawnBusStopNpcsAndEnemies(this);
    this.game.audio.teleportWarp?.();
    this.game.hooks.event('notice', { text: message });
    this.game.hooks.event('bw-district', {
      district,
      name: DISTRICTS[district].name,
      tagline: DISTRICTS[district].tagline,
      discovered: false,
    });
  }

  /** Autorise le joueur à blesser/neutraliser n'importe quel PNJ actif en BlackWorld (avec conséquences). */
  canDamageNpc(actorId: number): boolean {
    return this.npcs.has(actorId);
  }

  /** Indique si un acteur correspond à une menace hostile active en BlackWorld (évite le tir auto sur les PNJ calmes). */
  isHostile(actor: { id: number; team: number }): boolean {
    const npc = this.npcs.get(actor.id);
    if (!npc) return actor.team !== 0;
    if (npc.role === 'defender' || npc.role === 'ally') {
      return npc.posture === 'hostile';
    }
    if (npc.role !== 'enemy') return false;
    // Pendant un évènement, seules les cibles rattachées sont hostiles ; les
    // autres ennemis du quartier restent neutres jusqu'à provocation.
    if (this.director.active?.targetIds.includes(actor.id)) return true;
    return (
      this.game.time < npc.provokedUntil ||
      isProvoked(npc.provocation, this.game.time, distance(this.game.player, npc.actor))
    );
  }

  /** Recharge sans jamais réduire la réserve déjà présente. */

  interact(): boolean { return interact(this); }
  chooseDialogue(index: 0 | 1): boolean { return chooseDialogue(this, index); }
  closeDialogue(): void { closeDialogue(this); }
  registerArcadeShot(): void { registerArcadeShot(this); }
  /** Visite tous les visuels de transport déplacés à 120 Hz pour interpolation visuelle fluide. */
  visitTransportVisuals(cb: (obj: Object3D) => void): void {
    this.vehicles.visitVisuals(cb);
    this.trams.visitVisuals(cb);
    this.buses.visitVisuals(cb);
    this.metro.visitVisuals(cb);
    this.trucks.visitVisuals(cb);
  }

  step(dt: number): void { step(this, dt); }
  noteTrafficAccident(kind: 'vehicle' | 'decor', pos: Vec3): void { noteTrafficAccident(this, kind, pos); }
  sitOnSeat(seat: SeatSpot): void { sitOnSeat(this, seat); }
  standUp(): void { standUp(this); }
  updateSeatedPlayer(dt: number): void { updateSeatedPlayer(this, dt); }
  snapshot(): BlackWorldSnapshot { return snapshot(this); }
  dispose(): void {
    this.disposed = true;
    this.clear();
    this.vehicles.dispose();
    this.sleds.root.parent?.remove(this.sleds.root);
    this.sleds.dispose();
    this.watercraft.root.parent?.remove(this.watercraft.root);
    this.watercraft.dispose();
    this.fish.root.parent?.remove(this.fish.root);
    this.fish.dispose();
    this.zooAnimals.root.parent?.remove(this.zooAnimals.root);
    this.zooAnimals.dispose();
    this.minigames.root.parent?.remove(this.minigames.root);
    this.minigames.dispose();
    this.trams.dispose();
    this.metro.dispose();
    this.buses.dispose();
    this.trucks.dispose();
    this.warehouseVisual.root.parent?.remove(this.warehouseVisual.root);
    this.warehouseVisual.dispose();
    this.parcelCarryVisuals.root.parent?.remove(this.parcelCarryVisuals.root);
    this.parcelCarryVisuals.dispose();
  }
}
