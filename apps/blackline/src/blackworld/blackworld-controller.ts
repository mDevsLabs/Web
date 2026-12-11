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

export interface OpenWorldNpc {
  actor: Actor;
  identity: NpcIdentity;
  role: NpcRole;
  wardrobe: NpcWardrobeArchetype;
  /** Bâtiment surveillé si cet agent est un agent de sécurité posté. */
  guardBuildingId?: string;
  guardPost?: Vec2;
  /** Bâtiment du commerce où ce vendeur est posté à son comptoir. */
  vendorBuildingId?: string;
  /** Vrai une fois l'effet visuel de disparition finale déclenché au sol. */
  bodyFadeTriggered?: boolean;
  posture: NpcPosture;
  district: DistrictId;
  aggro: number;
  recruited: boolean;
  talkedAt: number;
  path: Vec2[];
  waypoint: number;
  goal: Vec2 | null;
  pathGoal: Vec2 | null;
  routine: NpcRoutineState | null;
  nextThink: number;
  nextPath: number;
  target: Actor | null;
  burstLeft: number;
  burstPause: number;
  strafe: number;
  strafeUntil: number;
  warnedAt: number;
  greetedAt: number;
  alertedUntil: number;
  tacticalGoalUntil: number;
  vy: number;
  grounded: boolean;
  stuckTime: number;
  lastX: number;
  lastZ: number;
  /** Ancre de progression nette (détecte les oscillations sur place contre un arbre/trottoir). */
  dialogueTurn?: number;
  progressAnchorX: number;
  progressAnchorZ: number;
  progressTimer: number;
  /** Accumulateur de cadence adaptative (>58 m → 60 Hz, >170 m/cull → 30 Hz). */
  simAccum?: number;
  /** Ennemi posté aux abords d'un arrêt de tramway. */
  tramStopId?: string;
  /** PNJ voyageur ou ennemi rattaché à un arrêt de bus B1/B2. */
  busStopId?: string;
  /** Instant jusqu'auquel le PNJ considère le joueur comme provocateur (évènement). */
  provokedUntil: number;
  /** Civil paniqué (voiture volée, explosion, chauffard) jusqu'à cet instant. */
  panicUntil: number;
  /** Dernière réplique de réaction (anti-spam). */
  barkedAt: number;
  /** Mémoire pure des provocations du joueur (visée, tir, dégâts, faction). */
  provocation: ProvocationMemory;
  /** Escarmouche PNJ-PNJ lointaine, sans implication du joueur. */
  ambientSkirmish: boolean;
  /** Renfort temporaire apparu pour une fusillade (libéré après la fin de l'évènement). */
  eventReinforcement?: boolean;
  /** Identifiant d'évènement `protect_citizens` si ce citoyen est sous escorte. */
  protectEventId?: string;
}

export interface ActiveDialogueState {
  npcId: number;
  npcName: string;
  script: DialogueScript;
  context: DialogueContext;
  /** Échange courant (0 à 4). */
  step: number;
  /** Choix faits aux échanges précédents. */
  path: number[];
  line: DialogueLine;
  /** Multiplicateur des récompenses (1 au premier échange, 0,5 ensuite). */
  rewardScale: number;
}

export interface ContextPrompt {
  kind:
    | 'dialogue'
    | 'building'
    | 'mission_objective'
    | 'vehicle'
    | 'tram'
    | 'metro'
    | 'bus'
    | 'truck'
    | 'logistics_terminal'
    | 'parcel_rack'
    | 'parcel_ground'
    | 'parcel_deliver'
    | 'seat'
    | 'door'
    | 'house_point'
    | 'house_prop'
    | 'house_held'
    | 'sled'
    | 'chairlift'
    | 'watercraft'
    | 'fish'
    | 'zoo_train'
    | 'aviary_gate'
    | 'zoo_plaque'
    | 'minigame';
  label: string;
  sublabel: string;
  npcId?: number;
  interaction?: BuildingInteraction;
  seat?: SeatSpot;
  doorId?: string;
  doorOpen?: boolean;
  housePoint?: HouseInteractionPoint;
  housePropId?: string;
  parcelId?: string;
}

interface ArcadeChallengeState {
  buildingId: string;
  buildingName: string;
  position: Vec3;
  round: number;
  signalAt: number;
  signaled: boolean;
  ignoreShotsUntil: number;
  times: number[];
}

export interface BlackWorldSnapshot {
  district: DistrictId;
  districtName: string;
  districtTagline: string;
  districtAccent: string;
  dangerLevel: 0 | 1 | 2 | 3;
  alertLevel: 0 | 1 | 2 | 3;
  timePhaseLabel: WorldPhase;
  gpsTarget: Vec2 | null;
  /** Position de l'entrée de la Villa du joueur (marqueur permanent sur cartes). */
  homePos: Vec2;
  /** Itinéraire routier permanent vers la Villa du joueur. */
  homeRoute: Vec2[];
  /** Indique si le tracé routier permanent vers la Villa est affiché. */
  showHomeRoute: boolean;
  reputation: number;
  activeBuilding: { id: string; name: string; archetypeLabel: string } | null;
  prompt: ContextPrompt | null;
  dialogue: ActiveDialogueState | null;
  event: ActiveShootoutEvent | null;
  mission: MissionHudSnapshot | null;
  airTarget: { label: string; hp: number; maxHp: number; retaliating: boolean } | null;
  counts: { citizens: number; defenders: number; allies: number; enemies: number };
  npcs: { x: number; z: number; role: NpcRole; posture: NpcPosture; alive: boolean }[];
  /** Véhicule conduit par le joueur (null à pied). */
  vehicle: VehicleHud | null;
  /** Tramway actuellement conduit ou emprunté en passager par le joueur (null sinon). */
  tram: TramHudSnapshot | null;
  /** Position temps réel de toutes les rames T1/T2/T3 pour la mini-carte et la carte [M]. */
  trams: TramMapMarker[];
  /** Position temps réel de toutes les rames Métro M1/M2/M3 pour la mini-carte et la carte [M]. */
  metros: MetroMapMarker[];
  /** Bus actuellement conduit ou emprunté en passager par le joueur (null sinon). */
  bus: BusHudSnapshot | null;
  /** Position temps réel de tous les bus B1/B2 pour la mini-carte et la carte [M]. */
  buses: BusMapMarker[];
  /** Camion de livraison actuellement conduit par le joueur (null sinon). */
  truck: TruckHudSnapshot | null;
  /** Position temps réel des camions joueur et PNJ IA sur la mini-carte et carte [M]. */
  trucks: TruckMapMarker[];
  /** Colis actuellement porté à pied par le joueur (null sinon). */
  heldParcel: {
    id: string;
    label: string;
    kind: string;
    destinationName: string;
    integrity: number;
    dropLabel: string;
  } | null;
  /** Position du Hub Logistique BlackFreight à Port-Aigue. */
  warehouseHub: { x: number; z: number; name: string };
  /** Polyline GPS routière vers la prochaine livraison ou retour quai. */
  logisticsRoute: Vec2[];
  /** Marqueurs des destinations de colis de la tournée en cours. */
  logisticsStops: { id: string; x: number; z: number; label: string; kind: string; status: string }[];
  /** Vrai lorsque le joueur est assis sur un banc ou un siège. */
  seated: boolean;
  /** Activité biome en cours (luge, télésiège, barque, pêche, petit train Bio-Zoo). */
  biomeActivity: { kind: string; label: string; detail: string } | null;
  /** Mini-jeu sportif de ville en cours (basket, foot, handball, tennis, ping-pong, skatepark). */
  minigame: CityMinigameHudSnapshot | null;
  fishCaught: number;
  bestSledTimes: { lynx: number | null; blizzard: number | null };
}

const NPC_CAP_ULTRA = 68;
const ELITE_UNIT_CAP = 2;

/** Bâtiments clés dotés d'un agent de sécurité dédié posté à l'entrée. */
export const SECURITY_GUARD_BUILDINGS: readonly string[] = [
  'owl-hq',
  'owl-bank',
  'owl-museum',
  'owl-hotel',
  'owl-armory-main',
  'owl-clinic',
  'owl-cinema-s',
  'owl-tech',
  'owl-police',
  'apex-bank',
  'givre-banque',
];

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
  private transitLoaded = false;
  private transitPromise: Promise<void> | null = null;
  private disposed = false;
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
  private seatReturnPos: Vec3 | null = null;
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
  private safehouseOpenedAt = new Map<string, number>();
  private arcade: ArcadeChallengeState | null = null;
  /** Conversations terminées par script (mémoire locale des PNJ). */
  npcMemory: Record<string, number> = {};

  private nextNpcId = 100;
  private spawnTimer = 0;
  /** Identifiant de l'émissaire allié d'une mission `escort_vip` en cours. */
  private escortVipId: number | null = null;
  private rand = seeded(0xb1ac_7777);
  private lastPlayerShot = -99;
  private lastShootoutWonAt = -99;
  private playSecondsAccum = 0;
  private combatQuietUntil = 0;
  private nextAmbientSkirmish = 0;
  private ambientSkirmish: { ids: number[]; center: Vec2; until: number } | null = null;
  private usedNames = new Set<string>();
  private lastNoticeAt = -99;
  alertScore = 0;
  gpsTarget: Vec2 | null = null;
  houseLights: Record<HouseRoomId, boolean> = defaultHouseLights();
  garageDoorOpen = true;
  houseSecurityArmed = false;
  houseStereoOn = false;
  radioStation: RadioStationId = 'off';
  private lastRadioStation: Exclude<RadioStationId, 'off'> = 'synthwave';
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
  private lastTrackPos: Vec2 | null = null;
  private pendingTeleport: { dest: HomeTeleportTarget; elapsed: number; duration: number; swapped: boolean } | null = null;
  private buildingCooldowns = new Map<string, number>();
  private postShootoutRecoveryUntil = -99;
  private cachedHomeRoute: Vec2[] = [];
  private lastHomeRouteOrigin: Vec2 | null = null;
  private houseStaminaBoostUntil = 0;

  // Tampons réutilisables sans allocation GC sur le pas fixe 120 Hz
  private readonly actorGrid = new SpatialActorGrid<Actor>(8);
  private readonly nearbyActorsBuf: Actor[] = [];
  private readonly nearColsBuf: Box[] = [];
  private readonly dynPropsBuf: Box[] = [];
  private readonly movingBodiesBuf: ReturnType<VehicleController['movingBodies']>[number][] = [];
  private readonly tramObstaclesBuf: Box[] = [];
  private readonly dynamicVehicleBoxesBuf: Box[] = [];
  private readonly busObstaclesBuf: Box[] = [];
  private readonly truckObstaclesBuf: Box[] = [];
  private readonly npcPeersBuf: RoutinePeer[] = [];
  private readonly npcPeerPool: RoutinePeer[] = [];
  private readonly npcGoalsBuf: Vec2[] = [];
  private readonly npcGoalPool: Vec2[] = [];
  private readonly activeHostilePosBuf: Vec2[] = [];
  private readonly activeHostilePosPool: Vec2[] = [];
  private readonly doorActorPosBuf: Vec2[] = [];
  private readonly doorActorPosPool: Vec2[] = [];
  private readonly eyeABuf: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly eyePBuf: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly eyeOtherBuf: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly probeBufB: Vec2 = { x: 0, z: 0 };
  private readonly probeBufC: Vec2 = { x: 0, z: 0 };
  private readonly fanEven = [0.32, -0.32, 0.66, -0.66, 1.02, -1.02, 1.42, -1.42, 1.9, -1.9, 2.5];
  private readonly fanOdd = [-0.32, 0.32, -0.66, 0.66, -1.02, 1.02, -1.42, 1.42, -1.9, 1.9, -2.5];
  private auxAccum = 0;

  /** Facteur d'endurance actif (boosts du BlackWorld Pass + cuisine/sport de la Villa). */
  staminaBoostFactor(): number {
    const now = this.game.time;
    const houseBonus = now < this.houseStaminaBoostUntil ? 0.2 : 0;
    const passBonus = activeBoostBonus(this.game.profileRef, 'stamina') / 100;
    return 1 + houseBonus + passBonus;
  }

  /** État complet de la radio Blackowl FM (téléphone + Hi-Fi salon). */
  get radioState(): { station: RadioStationId; volume: number } {
    return { station: this.radioStation, volume: this.radioVolume };
  }

  /** Change la chaîne ou le volume de la radio Blackowl FM et synchronise la Hi-Fi. */
  setRadio(station: RadioStationId, volume?: number): { station: RadioStationId; volume: number } {
    this.radioStation = station;
    if (station !== 'off') this.lastRadioStation = station;
    if (typeof volume === 'number' && Number.isFinite(volume)) {
      this.radioVolume = clamp(volume, 0, 1);
    }
    this.houseStereoOn = this.radioStation !== 'off';
    this.game.audio.updateRadio?.(this.radioState);
    return this.radioState;
  }

  /** Active ou coupe l'alarme / mode sécurité de la Villa. */
  toggleHouseSecurity(): boolean {
    this.houseSecurityArmed = !this.houseSecurityArmed;
    if (this.houseSecurityArmed && this.garageDoorOpen) {
      this.toggleGarageDoor(false);
    }
    this.game.audio.tone(this.houseSecurityArmed ? 740 : 420, 0.14, 'triangle', 0.1);
    return this.houseSecurityArmed;
  }

  /** Active ou coupe la chaîne Hi-Fi du salon de la Villa (synchronisée avec Radio Blackowl FM). */
  toggleHouseStereo(): boolean {
    const nextStation: RadioStationId = this.radioStation === 'off' ? this.lastRadioStation : 'off';
    this.setRadio(nextStation);
    this.game.audio.tone(this.houseStereoOn ? 520 : 310, 0.18, 'sine', 0.09);
    return this.houseStereoOn;
  }

  /** Réclame la rente quotidienne sécurisée du coffre-fort de la Villa (+120 BW / jour). */
  claimDailyHouseSafe(profile?: Profile): { ok: boolean; bw: number; message: string } {
    const target = profile ?? this.game.profileRef;
    const today = new Date().toISOString().slice(0, 10);
    if (target?.blackworld?.lastSafeClaimDay === today) {
      return { ok: false, bw: 0, message: 'Coffre-fort : rente quotidienne déjà récupérée aujourd’hui.' };
    }
    const bwGain = 120;
    if (target) {
      target.bwBonus = (target.bwBonus ?? 0) + bwGain;
      this.recordBankEntry('Coffre-fort Villa · Rente quotidienne', bwGain, target);
      if (target.blackworld) target.blackworld.lastSafeClaimDay = today;
      this.game.bwBalance = wallet(target);
    }
    this.game.audio.tone(660, 0.22, 'triangle', 0.12);
    return { ok: true, bw: bwGain, message: `Coffre-fort Villa : +${bwGain} BW sécurisés !` };
  }

  /** Entretien & réparation à l'atelier du garage (+15 % résistance véhicule pendant 15 min). */
  serviceGarageVehicles(profile?: Profile): void {
    const target = profile ?? this.game.profileRef;
    if (target) {
      addTimedBoost(
        target,
        { id: 'villa-garage-service', kind: 'vehicle_durability', label: 'Entretien Garage +15 %', value: 15 },
        15
      );
    }
    this.vehicles.repairAllPersonal?.();
    this.game.audio.tone(480, 0.2, 'triangle', 0.1);
  }

  /** Recalcule (avec cache) l'itinéraire routier permanent vers la Villa du joueur. */
  private refreshHomeRoute(p: Vec3 | Vec2): void {
    const py = 'y' in p ? p.y : 0;
    if (roomAtHousePosition({ x: p.x, y: py, z: p.z }) !== null) {
      this.cachedHomeRoute = [];
      this.lastHomeRouteOrigin = { x: p.x, z: p.z };
      return;
    }
    const dest = PLAYER_HOUSE_LOT.drivewayDelivery;
    if (distance(p, dest) < 8 && !crossesPlayerHousePerimeter(p.x, p.z, dest.x, dest.z)) {
      this.cachedHomeRoute = [{ x: dest.x, z: dest.z }];
      this.lastHomeRouteOrigin = { x: p.x, z: p.z };
      return;
    }
    if (
      this.lastHomeRouteOrigin &&
      this.cachedHomeRoute.length > 0 &&
      distance(p, this.lastHomeRouteOrigin) < 4.5
    ) {
      return;
    }
    this.cachedHomeRoute = this.nav.path(p, dest, this.city.map.props);
    this.lastHomeRouteOrigin = { x: p.x, z: p.z };
  }

  /** Place ou retire le marqueur GPS sur la métropole Blackowl. */
  setGpsTarget(pos: Vec2 | null): void {
    this.gpsTarget = pos;
    if (!pos) {
      this.game.world.openWorld?.setGpsBeacon(null);
      return;
    }
    // La balise était plantée à y = 0, donc sous le relief/tablier. On la pose
    // à la hauteur réelle du sol (ou de la surface de l'eau pour un point lacustre).
    const ground = transitRoadHeightAt(pos.x, pos.z);
    const water = waterLevelAt(pos.x, pos.z);
    const y = (water !== null ? Math.max(ground, water) : ground) + 0.55;
    this.game.world.openWorld?.setGpsBeacon({ x: pos.x, y, z: pos.z });
  }

  /** Synchronise les véhicules stockés dans les 2 emplacements du garage avec le profil. */
  syncGarageFromProfile(profile?: Pick<Profile, 'collection' | 'blackworld'>): void {
    if (profile) {
      const owned = ownedVehicles(profile.collection);
      const pv = profile.blackworld?.personalVehicle;
      this.personalVehicle = (pv && ownsVehicle(profile.collection, pv) ? pv : DEFAULT_PERSONAL_VEHICLE) as PersonalVehicleModelId;
      this.garageSlots = normalizeGarageSlots(profile.blackworld?.garageSlots, owned, this.personalVehicle);
      this.vehicleColors = { ...(profile.blackworld?.vehicleColors ?? {}) };
    }
    this.vehicles.syncGarageVehicles(this.garageSlots, this.vehicleColors);
  }

  /** Journalise une opération BW pour l'application Banque du smartphone. */
  recordBankEntry(label: string, delta: number, profile?: Profile): void {
    const entry: BankTransactionEntry = { label, delta: Math.round(delta), at: Date.now() };
    this.bankHistory = [entry, ...this.bankHistory].slice(0, 30);
    const target = profile ?? this.game.profileRef;
    if (target) {
      target.blackworld = target.blackworld ?? ({ lastDistrict: this.currentDistrict, difficulty: this.game.bwDifficulty, discoveredDistricts: [...this.discoveredDistricts], visitedBuildings: [...this.visitedBuildings], dialoguesCompleted: 0, shootoutsWon: 0, eventsWon: 0, reputation: { ...this.reputation }, playSeconds: 0, completedMissions: [], completedSideMissions: [], missionGrades: {}, contractsCompleted: 0, aircraftDowned: 0, npcMemory: {}, nightSeconds: 0, safehouseVisits: 0, greenhouseHarvests: 0, arcadeBestMs: 0, viewpoints: [], codexDistricts: [] });
      target.blackworld.bankHistory = [...this.bankHistory];
    }
  }

  /** Ouvre ou ferme la porte sectionnelle motorisée du garage et met à jour sa collision. */
  toggleGarageDoor(forceOpen?: boolean): boolean {
    this.garageDoorOpen = forceOpen ?? !this.garageDoorOpen;
    const doorProp = this.city.map.props.find((pr) => pr.kind === 'garage_door' && pr.buildingId === PLAYER_HOUSE_ID);
    if (doorProp) {
      doorProp.solid = !this.garageDoorOpen;
      if (!this.garageDoorOpen) {
        doorProp.y = 0;
        doorProp.h = PLAYER_HOUSE_LOT.garageDoorHeight;
        // Écarte en douceur le joueur à pied s'il se tient pile sous le tablier à la fermeture
        if (!this.vehicles.active) {
          const p = this.game.player;
          if (Math.abs(p.x - doorProp.x) <= doorProp.w / 2 + 0.36 && Math.abs(p.z - doorProp.z) <= 0.55) {
            p.z = p.z < doorProp.z ? doorProp.z - 0.62 : doorProp.z + 0.62;
          }
        }
      }
    }
    const ow = this.game.world.openWorld;
    if (ow) ow.houseVisualState.garageDoorOpen = this.garageDoorOpen;
    this.game.audio.tone(this.garageDoorOpen ? 310 : 220, 0.22, 'triangle', 0.08);
    return this.garageDoorOpen;
  }

  /** Allume ou éteint la lumière d'une pièce de la maison. */
  toggleRoomLight(roomId: HouseRoomId): boolean {
    const next = !(this.houseLights[roomId] !== false);
    this.houseLights[roomId] = next;
    const ow = this.game.world.openWorld;
    if (ow) ow.houseVisualState.lights = { ...this.houseLights };
    this.game.audio.ui();
    return next;
  }

  /** Relève tous les courriers non réclamés de la boîte aux lettres. */
  claimAllMailbox(): { claimedCount: number; bwTotal: number; xpTotal: number } {
    let claimedCount = 0;
    let bwTotal = 0;
    let xpTotal = 0;
    for (const m of PLAYER_MAILBOX_ENTRIES) {
      if (this.mailboxClaimed.has(m.id)) continue;
      this.mailboxClaimed.add(m.id);
      claimedCount++;
      bwTotal += m.rewardBw;
      xpTotal += m.rewardXp;
    }
    if (claimedCount > 0) {
      this.game.hooks.event('bw-reward', { bw: bwTotal, xp: xpTotal, label: 'Boîte aux lettres' });
      this.recordBankEntry('Colis Boîte aux lettres', bwTotal);
      this.game.audio.tone(760, 0.2, 'triangle', 0.12);
    }
    const ow = this.game.world.openWorld;
    if (ow) ow.houseVisualState.hasUnreadMail = this.hasUnreadMail();
    return { claimedCount, bwTotal, xpTotal };
  }

  hasUnreadMail(): boolean {
    return PLAYER_MAILBOX_ENTRIES.some((m) => !this.mailboxClaimed.has(m.id));
  }

  /** Replace tous les objets physiques de la maison à leur place d'origine et répare vitres & portes. */
  resetHouseProps(): void {
    this.housePhysics.resetAll();
    const ow = this.game.world.openWorld;
    ow?.glassPanels.repairBuilding(PLAYER_HOUSE_ID);
    ow?.doors.repairBuildingDoors(PLAYER_HOUSE_ID);
    this.game.effects.clearVillaShards?.();
    this.game.audio.ui();
  }

  /** Vrai lorsque l'arme du joueur doit être masquée (conduite, assis, activité biome, pêche, mini-jeu ou port d'un colis à deux mains). */
  shouldHideWeapon(): boolean {
    return Boolean(
      this.logistics.heldParcelId ||
        this.trucks.isPlayerInTruck ||
        this.buses.isPlayerInBus ||
        this.trams.isPlayerInTram ||
        this.metro.isPlayerInMetro ||
        this.vehicles.active ||
        this.seated ||
        this.isRidingActivity() ||
        this.fish.isFishing ||
        this.minigames.shouldHideWeapon
    );
  }

  /** Déclenche une action du mini-jeu sportif en cours au clic gauche. */
  tryMinigameAction(): boolean {
    if (!this.minigames.isPlaying) return false;
    return this.minigames.tryPerformAction();
  }

  /** Pose temporairement le colis porté au sol [G] pour permettre de dégainer et combattre. */
  tryDropHeldParcel(): boolean {
    if (!this.logistics.heldParcelId || this.trucks.isPlayerInTruck) return false;
    const p = this.game.player;
    const dropped = dropHeldParcelAt(this.logistics, p.x, p.y, p.z);
    if (!dropped) return false;
    this.game.gun.visible = true;
    this.game.audio.tone(240, 0.08, 'triangle', 0.07);
    this.game.hooks.event('notice', {
      text: `Colis posé au sol (${dropped.label}) · [E] pour le ramasser.`,
    });
    return true;
  }

  acceptLogisticsContract(contractId: string): boolean {
    const c = acceptContract(this.logistics, contractId, this.city.logisticsNetwork.destinations);
    if (!c) {
      this.game.hooks.event('notice', { text: 'Terminez ou annulez votre tournée en cours avant d’en accepter une autre.' });
      return false;
    }
    this.game.audio.ui();
    this.game.hooks.event('notice', {
      text: `Contrat accepté : ${c.title} · Prenez vos colis sur les rayonnages de Port-Aigue (${c.parcels.length} colis).`,
    });
    return true;
  }

  cancelLogisticsContract(): boolean {
    const ok = cancelActiveContract(this.logistics);
    if (ok) {
      this.game.gun.visible = !this.shouldHideWeapon();
      this.game.audio.ui();
      this.game.hooks.event('notice', { text: 'Tournée logistique annulée.' });
    }
    return ok;
  }

  preloadWarehouseParcelsToTruck(): number {
    const truckId = this.trucks.activeTruckId ?? 'truck-dock-1';
    const moved = preloadContractIntoTruck(this.logistics, truckId);
    if (moved > 0) {
      this.game.audio.tone(420, 0.1, 'triangle', 0.1);
      this.game.hooks.event('notice', {
        text: `${moved} colis pré-chargé${moved > 1 ? 's' : ''} dans le camion ${truckId === 'truck-dock-2' ? 'BF-02 (Quai 02)' : 'BF-01 (Quai 01)'}.`,
      });
    }
    return moved;
  }

  /**
   * Sélection simplifiée 1-clic d'une tournée de livraison : accepte le contrat,
   * charge automatiquement les colis dans la soute du camion actif et règle le GPS.
   */
  quickStartTruckDelivery(contractId: string): boolean {
    const truckId = this.trucks.activeTruckId ?? 'truck-dock-1';
    const res = acceptAndLoadContractForTruck(
      this.logistics,
      contractId,
      truckId,
      this.city.logisticsNetwork.destinations
    );
    if (!res) {
      this.game.hooks.event('notice', { text: 'Terminez ou annulez votre tournée en cours avant d’en choisir une autre.' });
      return false;
    }
    const first = res.contract.parcels[0];
    if (first) {
      this.setGpsTarget({ x: first.truckParkPose.x, z: first.truckParkPose.z });
    }
    this.game.audio.tone(520, 0.1, 'triangle', 0.11);
    this.game.hooks.event('notice', {
      text: `Tournée lancée : ${res.contract.title} · ${res.loadedCount} colis chargés · GPS actif vers ${first?.destinationName ?? 'destination'}.`,
    });
    return true;
  }

  getLogisticsOverview() {
    return {
      rackOccupied: getOccupiedRackCount(this.logistics),
      rackTotal: this.logistics.racks.length,
      availableContracts: this.logistics.availableContracts,
      activeContract: this.logistics.activeContract,
      heldParcel: findParcelById(this.logistics, this.logistics.heldParcelId),
      totalDelivered: this.logistics.totalDelivered,
      perfectDeliveries: this.logistics.perfectDeliveries,
      totalEarnedBw: this.logistics.totalEarnedBw,
      nearHub: Math.hypot(this.game.player.x - WAREHOUSE_HUB.buildingCenter.x, this.game.player.z - WAREHOUSE_HUB.buildingCenter.z) < 42,
    };
  }

  /** Lance l'objet actuellement porté en main s'il y en a un (clic gauche). */
  tryThrowHeldProp(): boolean {
    if (!this.housePhysics.getHeld()) return false;
    const res = this.housePhysics.releaseHeld(this.game.player.yaw, 8.8);
    if (!res) return false;
    this.game.audio.tone(360, 0.12, 'triangle', 0.08);
    return true;
  }

  /** Téléporte le joueur directement dans le Hall ou le Garage de sa Villa d'Owl. */
  teleportHome(destination: HomeTeleportTarget = 'entree'): boolean {
    const dest = destination === 'garage' ? PLAYER_HOUSE_LOT.garageSpawn : PLAYER_HOUSE_LOT.homeSpawn;
    this.forceExitAllVehicles();
    this.game.activeLadder = null;
    this.game.climbEntry = null;
    this.game.climbExit = null;
    this.game.slideTime = 0;
    this.game.player.x = dest.x;
    this.game.player.z = dest.z;
    this.game.player.y = dest.y;
    this.game.player.vx = 0;
    this.game.player.vz = 0;
    this.game.player.yaw = 0;
    this.game.player.pitch = -0.04;
    this.game.velocityY = 0;
    this.game.grounded = true;
    this.game.isSwimming = false;
    this.game.moveVx = 0;
    this.game.moveVz = 0;
    this.currentDistrict = 'owl';
    this.activeDialogue = null;
    this.lastHomeRouteOrigin = null;
    this.currentHouseRoom = roomAtHousePosition(this.game.player);
    this.refreshHomeRoute(this.game.player);
    this.game.world.openWorld?.streamAround(this.game.player, 9);
    this.vehicles.step(0);
    this.populateAroundPlayer(true);
    return true;
  }

  /** Lance une téléportation animée vers la Villa (Hall ou Garage), instantanée si animations désactivées. */
  requestTeleportHome(destination: HomeTeleportTarget = 'entree'): boolean {
    const noAnim = Boolean(this.game.settings.reduceMotion || this.game.settings.motionLevel === 'off');
    this.game.audio.teleportWarp?.();
    if (noAnim) {
      return this.teleportHome(destination);
    }
    this.pendingTeleport = { dest: destination, elapsed: 0, duration: 0.62, swapped: false };
    this.game.hooks.event('bw-tp-anim', { phase: 'start', dest: destination });
    return true;
  }

  /** Service Voiturier : livre un slot du garage ou un véhicule possédé sur la voie libre la plus proche. */
  callValetService(slotOrModel: 0 | 1 | PersonalVehicleModelId): { ok: boolean; message: string; distMeters: number } {
    const p = this.game.player;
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
          if (!circleBlocked({ x: cx, z: cz }, 2.35, this.city.map.props, gy, 2.2)) {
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

    const res = this.vehicles.deliverValetVehicle(slotOrModel, spot, this.vehicleColors);
    if (!res.ok) {
      return {
        ok: false,
        message: 'Voiturier indisponible : descendez d’abord de ce véhicule ou assignez un slot du garage.',
        distMeters: 0,
      };
    }
    if (typeof slotOrModel === 'string' && !this.garageSlots.includes(slotOrModel)) {
      this.garageSlots[0] = slotOrModel;
    }
    if (!this.garageDoorOpen && atVilla) {
      this.toggleGarageDoor(true);
    }
    this.setGpsTarget({ x: spot.x, z: spot.z });
    const distMeters = Math.max(1, Math.round(distance(p, spot)));
    this.game.audio.tone(660, 0.14, 'triangle', 0.09);
    return {
      ok: true,
      message: atVilla
        ? `Voiturier : ${res.label} stationné(e) devant votre allée (${distMeters} m).`
        : `Voiturier : ${res.label} livré(e) à proximité (${distMeters} m · balise GPS posée).`,
      distMeters,
    };
  }

  /**
   * Plafond de PNJ actifs selon le palier de qualité.
   * En Performance (et en rendu logiciel, qui force Performance) on plafonne bas :
   * l'IA tactique des PNJ est le premier coût CPU par pas fixe.
   */
  private get npcCap(): number {
    const tier: Quality = this.game.software
      ? 'performance'
      : this.game.settings.quality === 'auto'
        ? (this.game.autoQuality?.tier ?? 'balanced')
        : this.game.settings.quality;
    return tier === 'performance' ? 24 : tier === 'balanced' ? 44 : NPC_CAP_ULTRA;
  }

  /** Profil de difficulté courant, relu à chaque frame : un changement en pause s'applique à chaud. */
  private get difficulty(): BlackWorldDifficultyProfile {
    return difficultyProfile(this.game.bwDifficulty);
  }

  /** Gain de combat (BW pas de 5, XP/score pas de 10) majoré selon la difficulté. */
  private combatGain(base: number, step = 5): number {
    return scaleReward(base, this.game.bwDifficulty, step);
  }

  constructor(private readonly game: Game) {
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
      this.recordBankEntry(label, cleanBw);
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
          onCarjack: (pos) => this.onCarjack(pos),
          onReaction: (event, pos) => this.reactAround(event, pos),
        });
        this.trams = new rt.TramSystem(this.game, this.city);
        this.metro = new rt.MetroSystem(this.game, this.city);
        this.buses = new rt.BusSystem(this.game, this.city);
        this.trucks = new rt.TruckSystem(this.game, this.city, this.logistics);
        this.game.world?.openWorld?.attachTransit?.(rt.AerialTrafficSystem, rt.RoadTrafficSystem);
        this.game.world?.openWorld?.setVehicleHeadlightHook((pos) => this.vehicles.headlightSources(pos));
        this.syncGarageFromProfile(this.game.profileRef);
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
    const spawn = saved?.lastPosition ?? { x: 87.5, y: 0.08, z: 95.4 };
    this.game.player.x = clamp(spawn.x, -BLACKOWL_HALF + 12, BLACKOWL_HALF - 12);
    this.game.player.z = clamp(spawn.z, -BLACKOWL_HALF + 12, BLACKOWL_HALF - 12);
    const spawnTerrain = terrainHeightAt(this.game.player.x, this.game.player.z);
    this.game.player.y = Math.max(
      spawnTerrain,
      supportHeight(this.game.player, Math.max(spawnTerrain, spawn.y), this.city.map.props, terrainHeightAt)
    );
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

    this.populateAroundPlayer(true);
    this.spawnBuildingSecurityGuards();
    this.spawnBuildingVendors();
    this.spawnTramStopEnemies();
    this.spawnBusStopNpcsAndEnemies();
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
  private missionsKeyLabel(): string {
    return keyLabel(this.game.settings.bindings?.missions?.[0] ?? 'KeyJ');
  }

  /** Gère l'avancement, la réussite ou l'échec d'une mission/contrat. */
  handleMissionOutcome(outcome: MissionEventOutcome | null): void {
    if (!outcome) return;
    if (outcome.kind === 'step_advanced') {
      this.game.audio.ui();
      if (outcome.nextStep?.spawnAmbush) {
        const focus = outcome.nextStep.targetPos ?? this.game.player;
        this.balanceSkirmishTeams(focus, outcome.mission.district, outcome.nextStep.spawnAmbush, 1);
      }
      // Étape d'escorte VIP : fait apparaître un émissaire allié qui suit le joueur
      if (outcome.nextStep?.kind === 'escort_vip' && this.npcs.size < this.npcCap) {
        const p = this.game.player;
        const vipPos = { x: p.x + 2.2, z: p.z + 1.8 };
        const vip = this.spawnNpc('citizen', this.currentDistrict, vipPos);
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

  notePlayerShot(): void {
    this.lastPlayerShot = this.game.time;
    if (this.arcade) {
      // Tir de stand d'arcade : aucune alerte ni témoin (règle 8 : pas de fusillade sans provocation).
      this.registerArcadeShot();
      return;
    }
    this.alertScore = Math.min(10, this.alertScore + 0.65);
    if (this.game.time < this.combatQuietUntil) return;
    if (isPerimeterBiome(this.currentDistrict)) return;
    // Un tir dans le vide ne déclenche pas une fusillade : il faut une cible
    // hostile ou un témoin armé à portée.
    const p = this.game.player;
    const eyeP = { x: p.x, y: p.y + 1.55, z: p.z };
    const witness = [...this.npcs.values()].some((n) => {
      if (!n.actor.alive || n.role === 'citizen') return false;
      if (distance(p, n.actor) > 45) return false;
      return visible(eyeP, { x: n.actor.x, y: n.actor.y + 1.55, z: n.actor.z }, this.city.map.props);
    });
    if (!witness) return;
    const ev = this.director.registerGunfire(p, this.currentDistrict, 0.8);
    if (ev) this.onEventStarted(ev);
  }

  onActorKilled(victim: Actor, killer: Actor, headshot: boolean): void {
    const npc = this.npcs.get(victim.id);
    if (!npc) return;

    if (npc.role === 'enemy') {
      if (killer.player) this.alertScore = Math.min(10, this.alertScore + 1.4);
      if (killer.player) {
        this.sessionKills++;
        this.game.hooks.event('bw-quest-progress', { mesure: 'eliminations', delta: 1 });
        if (headshot) {
          this.missions.recordHeadshot();
          this.game.hooks.event('bw-quest-progress', { mesure: 'tirs_tete', delta: 1 });
        }
        this.game.hooks.event('bw-reward', {
          bw: this.combatGain(headshot ? 15 : 10),
          xp: this.combatGain(headshot ? 45 : 30, 10),
        });
        this.handleMissionOutcome(this.missions.recordEvent('eliminate_hostiles', 1));
        // Les camarades proches riposteront : la mort d'un allié est une
        // provocation, pas un prétexte à déclencher un évènement mondial.
        for (const other of this.npcs.values()) {
          if (!other.actor.alive || other.role !== 'enemy' || other === npc) continue;
          if (distance(other.actor, victim) < 42) {
            other.provokedUntil = Math.max(other.provokedUntil, this.game.time + 18);
            other.aggro = Math.max(other.aggro, 0.65);
            noteFactionKill(other.provocation, this.game.time);
          }
        }
      }
      const outcome = this.director.recordEnemyKill(victim, headshot, killer.player);
      if (outcome) this.onEventOutcome(outcome);
    } else if ((npc.role === 'citizen' || npc.role === 'defender') && killer.player) {
      const isCivilian = npc.role === 'citizen';
      if (isCivilian) this.missions.recordCivilianHarm();
      this.alertScore = Math.min(10, this.alertScore + (isCivilian ? 3.2 : 2.6));
      const repLoss = isCivilian ? 15 : 10;
      this.reputation[this.currentDistrict] = clamp(this.reputation[this.currentDistrict] - repLoss, -100, 100);
      this.game.hooks.event('notice', {
        text: isCivilian
          ? `Attention : vous avez touché un habitant de ${DISTRICTS[this.currentDistrict].short} (−15 réputation).`
          : `Attention : vous avez neutralisé un agent de sécurité de ${DISTRICTS[this.currentDistrict].short} (−10 réputation).`,
      });
      if (npc.protectEventId && this.director.active?.id === npc.protectEventId) {
        const aliveProtected = this.director.active.protectedIds.filter((pid) => this.npcs.get(pid)?.actor.alive).length;
        const protOutcome = this.director.recordProtectedCitizenState(aliveProtected);
        if (protOutcome) this.onEventOutcome(protOutcome);
      }
      // Les collègues armés présents ripostent : la mort d'un des leurs est
      // une provocation explicite, pas une fusillade aléatoire.
      for (const other of this.npcs.values()) {
        if (!other.actor.alive || (other.role !== 'defender' && other.role !== 'ally')) continue;
        if (distance(other.actor, victim) < 32) {
          other.provokedUntil = Math.max(other.provokedUntil, this.game.time + 20);
          other.aggro = Math.max(other.aggro, 0.72);
          other.posture = 'hostile';
          other.target = null;
          noteFactionKill(other.provocation, this.game.time);
        }
      }
    }
  }

  private callRadioBackup(caller: OpenWorldNpc): void {
    const now = this.game.time;
    let alerted = 0;
    for (const other of this.npcs.values()) {
      if (other === caller || !other.actor.alive || other.role !== 'enemy') continue;
      if (distance(caller.actor, other.actor) < 48) {
        other.alertedUntil = Math.max(other.alertedUntil, now + 14);
        other.aggro = Math.max(other.aggro, 0.82);
        alerted++;
      }
    }
    if (alerted > 0 && now - caller.warnedAt > 14) {
      caller.warnedAt = now;
      this.game.hooks.event('notice', {
        text: `${caller.actor.name} appelle des renforts radio dans ${DISTRICTS[this.currentDistrict].short} !`,
      });
    }
  }

  /**
   * Recrute les deux camps d'un évènement, une seule fois, avec un plafond
   * strict. Aucun renfort périodique : les cibles sont mémorisées par ID.
   */
  private balanceSkirmishTeams(
    focus: Vec2,
    district: DistrictId,
    maxEnemies = 3,
    maxDefenders = 2
  ): { enemies: number[]; defenders: number[] } {
    const enemies: number[] = [];
    const defenders: number[] = [];
    const units: CombatUnitInput[] = [];
    if (this.game.player.alive && distance(this.game.player, focus) < 85) {
      units.push({
        id: this.game.player.id,
        team: 0,
        x: this.game.player.x,
        z: this.game.player.z,
        hpRatio: this.game.player.hp / 100,
        reloading: false,
      });
    }
    for (const n of this.npcs.values()) {
      if (!n.actor.alive || n.role === 'citizen') continue;
      if (distance(n.actor, focus) > 85) continue;
      units.push({
        id: n.actor.id,
        team: n.role === 'enemy' ? 1 : 0,
        x: n.actor.x,
        z: n.actor.z,
        hpRatio: n.actor.hp / 100,
        reloading: n.actor.reloadTime > 0,
      });
    }
    const plan = computeSquadBalance(units, focus, this.city.map.props, this.difficulty.maxCombatants, this.rand);
    for (const order of plan.spawnsNeeded) {
      if (this.npcs.size >= this.npcCap) break;
      const role: NpcRole = order.team === 1 ? 'enemy' : 'defender';
      if (role === 'enemy' && enemies.length >= maxEnemies) continue;
      if (role === 'defender' && defenders.length >= maxDefenders) continue;
      const spawned = this.spawnNpc(role, district, order.position);
      if (!spawned) continue;
      spawned.provokedUntil = this.game.time + 35;
      spawned.alertedUntil = this.game.time + 22;
      spawned.ambientSkirmish = false;
      spawned.eventReinforcement = true;
      if (role === 'enemy') {
        spawned.aggro = 0.92;
        spawned.posture = order.role.startsWith('flank') ? 'flanking' : 'hostile';
        notePrime(spawned.provocation, this.game.time);
        enemies.push(spawned.actor.id);
      } else {
        spawned.posture = order.role.startsWith('flank') ? 'flanking' : 'defending';
        const vis = this.game.visuals.get(spawned.actor.id);
        if (vis) vis.weapon.visible = true;
        defenders.push(spawned.actor.id);
      }
    }
    return { enemies, defenders };
  }

  private onEventStarted(ev: ActiveShootoutEvent): void {
    // Un évènement majeur remplace l'escarmouche ambiante : jamais deux
    // affrontements simultanés autour du joueur.
    if (this.ambientSkirmish) {
      for (const id of this.ambientSkirmish.ids) this.removeNpc(id);
      this.ambientSkirmish = null;
    }
    const squad = this.balanceSkirmishTeams(ev.position, ev.district, ev.targetCount, 2);
    if (squad.enemies.length === 0) {
      // Plus de place dans le pool : mieux vaut ne pas ouvrir un évènement
      // impossible à terminer qu'afficher une barre de progression figée.
      ev.failed = true;
      this.director.active = null;
      this.director.cooldown = 30;
      this.game.hooks.event('notice', { text: 'Secteur saturé : la fusillade est reportée.' });
      return;
    }
    ev.targetIds = squad.enemies;
    ev.targetCount = squad.enemies.length;

    // Différenciation gameplay des 4 évènements temporaires & rôles PNJ associés
    if (ev.kind === 'bounty' && squad.enemies.length > 0) {
      const boss = this.npcs.get(squad.enemies[0]);
      if (boss) {
        boss.actor.armor = Math.max(boss.actor.armor ?? 0, 95);
        boss.actor.hp = Math.max(boss.actor.hp, 155);
        boss.actor.name = `${boss.actor.name} · CHEF`;
        ev.bossTargetId = boss.actor.id;
        ev.bossLabel = boss.actor.name;
        ev.statusDetail = `Cible : ${boss.actor.name}`;
      }
    } else if (ev.kind === 'protect_citizens') {
      const nearbyCitizens = [...this.npcs.values()]
        .filter((n) => n.actor.alive && n.role === 'citizen' && distance(n.actor, ev.position) < 42)
        .sort((a, b) => distance(a.actor, ev.position) - distance(b.actor, ev.position))
        .slice(0, 2);
      ev.protectedIds = nearbyCitizens.map((c) => c.actor.id);
      ev.protectedInitial = nearbyCitizens.length;
      ev.protectedAlive = nearbyCitizens.length;
      for (const cit of nearbyCitizens) {
        cit.protectEventId = ev.id;
        cit.actor.hp = 100;
      }
      ev.statusDetail = ev.protectedInitial > 0 ? `Civils protégés : ${ev.protectedAlive}/${ev.protectedInitial}` : undefined;
    } else if (ev.kind === 'supply_drop') {
      ev.statusDetail = `Tenez la caisse (${ev.holdTargetSeconds} s) · 0/${ev.holdTargetSeconds} s`;
    }

    this.game.hooks.event('bw-event-start', {
      title: ev.title,
      description: ev.description,
      rewardBw: ev.rewardBw,
    });
  }

  private onEventOutcome(outcome: {
    event: ActiveShootoutEvent;
    victory: boolean;
    totalBw: number;
    totalXp: number;
  }): void {
    const now = this.game.time;
    // Phase de retour à la normale post-fusillade : apaise les civils, libère
    // les renforts excédentaires et restaure la concentration normale du quartier.
    this.postShootoutRecoveryUntil = now + 20;
    this.alertScore = Math.min(this.alertScore, 0.5);
    const p = this.game.player;
    let medicHealed = false;
    for (const [id, npc] of [...this.npcs.entries()]) {
      if (!npc.actor.alive) continue;
      npc.protectEventId = undefined;
      if (npc.role === 'citizen') {
        npc.panicUntil = Math.min(npc.panicUntil, now + 1.5);
        if (npc.posture === 'fleeing' || npc.posture === 'sheltering') {
          npc.posture = 'calm';
          npc.routine = null;
          npc.goal = null;
          npc.path = [];
          npc.pathGoal = null;
          npc.nextThink = 0;
        }
      } else if (npc.role === 'defender' && outcome.victory && !medicHealed && distance(p, npc.actor) < 28 && p.hp < 100) {
        if (npc.wardrobe === 'rescue_agent' || npc.wardrobe === 'medic') {
          medicHealed = true;
          p.hp = Math.min(100, p.hp + 20);
          this.game.hooks.event('notice', { text: `${npc.actor.name} : soins d’urgence appliqués (+20 PV) !` });
        }
      } else if (npc.eventReinforcement && !npc.guardBuildingId && !npc.recruited) {
        if (distance(p, npc.actor) > 34 || !outcome.victory) {
          this.removeNpc(id);
        } else {
          npc.provokedUntil = -99;
          npc.alertedUntil = -99;
          npc.aggro = 0;
          npc.target = null;
          npc.posture = 'calm';
          npc.routine = null;
          npc.goal = null;
        }
      }
    }
    this.populateAroundPlayer(false, true);

    if (outcome.victory) {
      if (outcome.event.kind === 'supply_drop') {
        p.armor = Math.min(100, (p.armor ?? 0) + 40);
        this.refillReserve(2);
        this.game.audio.armorPlate();
      }
      this.lastShootoutWonAt = now;
      this.reputation[outcome.event.district] = clamp(
        this.reputation[outcome.event.district] + 15,
        -100,
        100
      );
      this.game.hooks.event('bw-event-end', {
        victory: true,
        title: outcome.event.title,
        bw: outcome.totalBw,
        xp: outcome.totalXp,
        district: outcome.event.district,
      });
    } else {
      this.game.hooks.event('bw-event-end', {
        victory: false,
        title: outcome.event.title,
        bw: 0,
        xp: 0,
        district: outcome.event.district,
      });
    }
  }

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

  private findTravelPoint(x: number, z: number): SafeTravelPoint | null {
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
  private forceExitAllVehicles(): void {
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

  private teleportToTravelPoint(safe: SafeTravelPoint, district: DistrictId, message: string): void {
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
    this.refreshHomeRoute(p);
    this.game.world.openWorld?.streamAround(p, 9);
    this.vehicles.step(0);
    this.populateAroundPlayer(true);
    this.spawnBuildingSecurityGuards();
    this.spawnBuildingVendors();
    this.spawnTramStopEnemies();
    this.spawnBusStopNpcsAndEnemies();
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
  private refillReserve(packs = 2): void {
    const p = this.game.player;
    const cap = p.weapon.reserve * 2;
    p.reserve = Math.max(p.reserve, Math.min(cap, p.reserve + p.weapon.mag * packs));
  }

  /** Déclenche l'interaction contextuelle `E` (tramway, bus, dialogue, boutiques, cliniques, métro, sièges, portes). */
  interact(): boolean {
    if (this.trams.isPlayerInTram) return this.trams.interact(this.game.player);
    if (this.metro.isPlayerInMetro) return this.metro.interact(this.game.player);
    if (this.buses.isPlayerInBus) return this.buses.interact(this.game.player);
    if (this.trucks.isPlayerInTruck) return this.trucks.interact(this.game.player);
    if (this.sleds.isRiding) return this.sleds.toggleInteract();
    if (this.watercraft.isRiding) return this.watercraft.toggleInteract();
    if (this.zooAnimals.isRidingTrain) return this.zooAnimals.toggleInteract();
    if (this.vehicles.active) return this.vehicles.toggle();
    if (this.seated) {
      this.standUp();
      return true;
    }
    if (this.activeDialogue) return true;
    const prompt = this.currentPrompt;
    if (!prompt) return false;
    if (prompt.kind === 'tram') return this.trams.interact(this.game.player);
    if (prompt.kind === 'metro') return this.metro.interact(this.game.player);
    if (prompt.kind === 'bus') return this.buses.interact(this.game.player);
    if (prompt.kind === 'truck') return this.trucks.interact(this.game.player);
    if (prompt.kind === 'sled' || prompt.kind === 'chairlift') return this.sleds.toggleInteract();
    if (prompt.kind === 'watercraft') return this.watercraft.toggleInteract();
    if (prompt.kind === 'fish') return this.fish.toggleInteract();
    if (prompt.kind === 'zoo_train' || prompt.kind === 'aviary_gate' || prompt.kind === 'zoo_plaque') {
      return this.zooAnimals.toggleInteract();
    }
    if (this.minigames.isPlaying || prompt.kind === 'minigame') {
      return this.minigames.toggleInteract();
    }
    if (prompt.kind === 'logistics_terminal') {
      this.game.hooks.event('bw-open-phone', { app: 'logistics' });
      this.game.audio.ui();
      return true;
    }
    if (prompt.kind === 'parcel_rack' && prompt.parcelId) {
      const picked = pickParcelFromRack(this.logistics, prompt.parcelId);
      if (!picked) return false;
      this.game.gun.visible = false;
      this.game.audio.tone(480, 0.08, 'sine', 0.09);
      this.game.hooks.event('notice', {
        text: `Colis pris : ${picked.label} · Amenez-le au camion ouvert [O] sur QUAI 01/02.`,
      });
      return true;
    }
    if (prompt.kind === 'parcel_ground' && prompt.parcelId) {
      const picked = pickupGroundParcel(this.logistics, prompt.parcelId);
      if (!picked) return false;
      this.game.gun.visible = false;
      this.game.audio.tone(460, 0.08, 'sine', 0.09);
      return true;
    }
    if (prompt.kind === 'parcel_deliver') {
      const res = deliverHeldParcel(this.logistics);
      if (!res) return false;
      this.game.gun.visible = !this.shouldHideWeapon();
      this.reputation[res.district] = clamp((this.reputation[res.district] ?? 0) + res.repBonus, -100, 100);
      this.recordBankEntry(
        res.contractCompleted ? `Tournée BlackFreight · ${res.parcel.destinationName}` : `Livraison · ${res.parcel.destinationName}`,
        res.bwEarned
      );
      this.game.audio.parcelDeliver?.();
      this.game.hooks.event('bw-delivery-reward', {
        bw: res.bwEarned,
        xp: res.xpEarned,
        rep: res.repBonus,
        district: res.district,
        perfect: res.perfectBonus,
        contractCompleted: res.contractCompleted,
      });
      return true;
    }
    if (prompt.kind === 'vehicle') return this.vehicles.enterNearest();
    if (prompt.kind === 'seat' && prompt.seat) {
      this.sitOnSeat(prompt.seat);
      return true;
    }
    if (prompt.kind === 'door' && prompt.doorId) {
      const res = this.game.world.openWorld?.doors.toggleDoor(prompt.doorId);
      if (res) {
        this.game.audio.tone(res.open ? 520 : 340, 0.1, 'triangle', 0.08);
        return true;
      }
    }

    if (prompt.kind === 'house_held') {
      const res = this.housePhysics.releaseHeld(this.game.player.yaw, 2.0);
      if (res) this.game.hooks.event('notice', { text: `${res.prop.label} reposé.` });
      return true;
    }
    if (prompt.kind === 'house_prop' && prompt.housePropId) {
      const res = this.housePhysics.toggleGrab(prompt.housePropId, this.game.player.yaw);
      if (res) {
        this.game.audio.ui();
        this.game.hooks.event('notice', {
          text: `${res.prop.label} en main · [E] poser · [Clic gauche] lancer.`,
        });
      }
      return true;
    }
    if (prompt.kind === 'house_point' && prompt.housePoint) {
      return this.interactHousePoint(prompt.housePoint);
    }
    if (prompt.kind === 'mission_objective') {
      const outcome = this.missions.tryInteractObjective(this.game.player);
      this.game.audio.tone(760, 0.16, 'triangle', 0.12);
      if (outcome) {
        this.handleMissionOutcome(outcome);
      } else {
        this.syncMissionBeacon();
        const st = this.missions.currentStep();
        this.game.hooks.event('notice', {
          text: `Point validé (${this.missions.active?.progress ?? 1}/${st?.targetCount ?? 1}) · Suivez la balise dorée.`,
        });
      }
      return true;
    }

    if (prompt.kind === 'dialogue' && prompt.npcId !== undefined) {
      const npc = this.npcs.get(prompt.npcId);
      if (!npc || !npc.actor.alive) return false;
      const role: 'citizen' | 'defender' = npc.role === 'defender' ? 'defender' : 'citizen';
      const turn = npc.dialogueTurn ?? 0;
      const baseScript = pickDialogueForNpc(npc.district, role, npc.actor.id, turn);
      npc.dialogueTurn = turn + 1;
      const script: DialogueScript = {
        ...baseScript,
        speakerTitle: npc.identity.profession.toUpperCase(),
      };
      const memory = this.npcMemory[script.id] ?? 0;
      const context: DialogueContext = {
        script,
        npcName: npc.actor.name,
        district: npc.district,
        role,
        memory,
        night: this.isNight(),
        seed: npc.actor.id,
      };
      this.activeDialogue = {
        npcId: npc.actor.id,
        npcName: npc.actor.name,
        script,
        context,
        step: 0,
        path: [],
        line: dialogueLine(context, 0, []),
        rewardScale: dialogueRewardScale(memory),
      };
      npc.actor.yaw = Math.atan2(-(this.game.player.x - npc.actor.x), -(this.game.player.z - npc.actor.z));
      this.game.hooks.event('bw-dialogue', { active: this.activeDialogue });
      return true;
    }

    if (prompt.kind === 'building' && prompt.interaction) {
      const inter = prompt.interaction;
      if (inter.kind === 'clinic') {
        this.game.player.hp = 100;
        this.game.medkitCount = Math.max(this.game.medkitCount, 2);
        this.game.player.reserve = Math.max(this.game.player.reserve, this.game.player.weapon.reserve);
        this.game.audio.tone(740, 0.22, 'triangle', 0.12);
        this.game.hooks.event('notice', {
          text: `${inter.buildingName} : Santé 100 HP · 2 paquets de soins · munitions complètes.`,
        });
        return true;
      }
      if (inter.kind === 'restaurant') {
        this.game.player.hp = Math.min(100, this.game.player.hp + 60);
        this.game.stamina = 100;
        this.game.audio.tone(620, 0.18, 'triangle', 0.1);
        this.game.hooks.event('notice', {
          text: `${inter.buildingName} : +60 HP & endurance 100 % restaurée.`,
        });
        return true;
      }
      if (inter.kind === 'civic_bonus') {
        if (inter.archetype === 'police_hq') {
          this.game.player.armor = Math.min(100, (this.game.player.armor ?? 0) + 60);
          this.alertScore = 0;
        } else if (inter.archetype === 'fire_station') {
          this.game.smokeCount = Math.max(this.game.smokeCount ?? 0, 2);
        }
        this.refillReserve(2);
        this.game.player.hp = Math.min(100, this.game.player.hp + 30);
        this.game.audio.tone(680, 0.2, 'triangle', 0.12);
        if (!this.claimedCivicVenues.has(inter.buildingId)) {
          this.claimedCivicVenues.add(inter.buildingId);
          this.game.hooks.event('bw-reward', { bw: 35, xp: 90 });
          this.game.hooks.event('notice', {
            text: `${inter.buildingName} : +35 BW · +90 XP · munitions, armure & +30 HP récupérés !`,
          });
        } else {
          this.game.hooks.event('notice', {
            text: `${inter.buildingName} : ravitaillement tactique (+30 HP & chargeurs).`,
          });
        }
        return true;
      }
      if (inter.kind === 'bounty_terminal') {
        if (this.game.time < this.combatQuietUntil) {
          this.game.hooks.event('notice', { text: `${inter.buildingName} : aucune prime active pour le moment.` });
          return true;
        }
        const readyAt = this.buildingCooldowns.get(inter.buildingId) ?? 0;
        if (this.game.time < readyAt) {
          this.game.hooks.event('notice', { text: `${inter.buildingName} : terminal en refroidissement.` });
          return true;
        }
        this.buildingCooldowns.set(inter.buildingId, this.game.time + 75);
        const angle = this.rand() * Math.PI * 2;
        const ev = this.director.triggerEvent(
          {
            x: clamp(this.game.player.x + Math.cos(angle) * 45, -BLACKOWL_HALF + 24, BLACKOWL_HALF - 24),
            y: 0,
            z: clamp(this.game.player.z + Math.sin(angle) * 45, -BLACKOWL_HALF + 24, BLACKOWL_HALF - 24),
          },
          this.currentDistrict
        );
        this.onEventStarted(ev);
        const hackBw = this.combatGain(45);
        this.game.hooks.event('bw-reward', { bw: hackBw, xp: this.combatGain(80, 10) });
        this.game.audio.ui();
        this.game.hooks.event('notice', { text: `Piratage réussi (+${hackBw} BW) : prime localisée à proximité !` });
        return true;
      }
      if (inter.kind === 'supply_cache') {
        const readyAt = this.buildingCooldowns.get(inter.buildingId) ?? 0;
        if (this.game.time < readyAt) {
          this.game.hooks.event('notice', { text: `${inter.buildingName} : déjà récupéré, revenez plus tard.` });
          return true;
        }
        this.buildingCooldowns.set(inter.buildingId, this.game.time + 90);
        const sp = supplyProfile(inter.archetype);
        const g = this.game;
        if (sp.hp) g.player.hp = Math.min(100, g.player.hp + sp.hp);
        if (sp.armor) g.player.armor = Math.min(100, (g.player.armor ?? 0) + sp.armor);
        if (sp.fullReserve) g.player.reserve = Math.max(g.player.reserve, g.player.weapon.reserve);
        g.grenadeCount = Math.max(g.grenadeCount, Math.min(4, g.grenadeCount + sp.grenades));
        g.smokeCount = Math.max(g.smokeCount ?? 0, Math.min(4, (g.smokeCount ?? 0) + sp.smokes));
        g.flashCount = Math.max(g.flashCount ?? 0, Math.min(4, (g.flashCount ?? 0) + sp.flashes));
        g.medkitCount = Math.max(g.medkitCount, Math.min(3, g.medkitCount + sp.medkits));
        g.hooks.event('bw-reward', { bw: sp.bw, xp: sp.xp });
        if (inter.archetype === 'greenhouse') {
          this.greenhouseHarvests += 1;
          this.emitActivity('harvest');
          g.audio.tone(520, 0.24, 'triangle', 0.1);
        } else {
          g.audio.armorPlate();
        }
        g.hooks.event('notice', { text: sp.text });
        return true;
      }
      if (inter.kind === 'hotel_rest') return this.restAtHotel(inter);
      if (inter.kind === 'museum_codex') return this.readCodex(inter);
      if (inter.kind === 'cinema_briefing') return this.cinemaBriefing(inter);
      if (inter.kind === 'arcade_challenge') return this.startArcade(inter);
      if (inter.kind === 'safehouse') return this.openSafehouse(inter);
      if (inter.kind === 'panorama') return this.lookFromViewpoint(inter);
      if (inter.kind === 'library_codex') return this.readCodex(inter);
      if (inter.kind === 'grocery') {
        const readyAt = this.buildingCooldowns.get(inter.buildingId) ?? 0;
        if (this.game.time < readyAt) {
          this.game.hooks.event('notice', { text: `${inter.buildingName} : provisions déjà prises, revenez plus tard.` });
          return true;
        }
        this.buildingCooldowns.set(inter.buildingId, this.game.time + 120);
        this.game.player.hp = Math.min(100, this.game.player.hp + 40);
        this.game.stamina = 100;
        this.refillReserve(1);
        this.game.audio.tone(600, 0.2, 'triangle', 0.1);
        this.game.hooks.event('bw-reward', { bw: 20, xp: 40 });
        this.game.hooks.event('notice', { text: `${inter.buildingName} : +40 HP, endurance 100 %, 1 chargeur & +20 BW.` });
        return true;
      }
      if (inter.kind === 'town_hall') {
        this.game.player.hp = 100;
        this.refillReserve(2);
        this.game.audio.tone(700, 0.22, 'triangle', 0.12);
        if (!this.claimedCivicVenues.has(inter.buildingId)) {
          this.claimedCivicVenues.add(inter.buildingId);
          this.game.hooks.event('bw-reward', { bw: 50, xp: 120 });
          this.game.hooks.event('notice', {
            text: `${inter.buildingName} : +50 BW · +120 XP · santé complète & 2 chargeurs (prime d'accueil civique).`,
          });
        } else {
          this.game.hooks.event('notice', { text: `${inter.buildingName} : santé complète & 2 chargeurs.` });
        }
        return true;
      }
      if (inter.kind === 'auto_service') {
        const readyAt = this.buildingCooldowns.get(inter.buildingId) ?? 0;
        if (this.game.time < readyAt) {
          this.game.hooks.event('notice', { text: `${inter.buildingName} : atelier occupé, revenez dans un instant.` });
          return true;
        }
        this.buildingCooldowns.set(inter.buildingId, this.game.time + 150);
        this.serviceGarageVehicles(this.game.profileRef);
        this.game.audio.armorPlate();
        this.game.hooks.event('notice', {
          text: `${inter.buildingName} : véhicules réparés à 100 % et carrosserie renforcée (+15 % · 15 min).`,
        });
        return true;
      }
      // shop, armory, fashion_shop, tech_store, quest_terminal, metro : overlay interactif
      this.game.hooks.event('bw-open-overlay', {
        kind: inter.kind,
        buildingName: inter.buildingName,
        district: inter.district,
        defaultFilter: inter.defaultFilter,
      });
      return true;
    }
    return false;
  }

  /** Cooldown par clé (soins de la villa) : renvoie `true` si l'action est autorisée. */
  private houseCooldown(key: string, seconds: number): boolean {
    if (this.game.time < (this.buildingCooldowns.get(key) ?? 0)) return false;
    this.buildingCooldowns.set(key, this.game.time + seconds);
    return true;
  }

  private interactHousePoint(pt: HouseInteractionPoint): boolean {
    const g = this.game;
    switch (pt.kind) {
      case 'mailbox': {
        const res = this.claimAllMailbox();
        if (res.claimedCount > 0) {
          g.hooks.event('notice', {
            text: `Boîte aux lettres : ${res.claimedCount} courrier(s) relevé(s) · +${res.bwTotal} BW · +${res.xpTotal} XP !`,
          });
        } else {
          g.hooks.event('notice', { text: 'Boîte aux lettres : aucun nouveau colis (consultez vos messages sur le téléphone [T]).' });
        }
        g.hooks.event('bw-open-phone', { app: 'messages' });
        return true;
      }
      case 'garage_door': {
        const open = this.toggleGarageDoor();
        g.hooks.event('notice', { text: open ? 'Porte du garage ouverte.' : 'Porte du garage fermée.' });
        return true;
      }
      case 'garage_manage': {
        g.audio.ui();
        g.hooks.event('bw-open-phone', { app: 'house' });
        return true;
      }
      case 'garage_workbench': {
        this.serviceGarageVehicles(g.profileRef);
        g.hooks.event('notice', {
          text: 'Atelier Garage : véhicules réparés à 100 % et carrosserie renforcée (+15 % · 15 min).',
        });
        return true;
      }
      case 'security_panel': {
        const armed = this.toggleHouseSecurity();
        g.hooks.event('notice', {
          text: armed
            ? 'Sécurité Villa armée : porte de garage verrouillée et périmètre protégé.'
            : 'Sécurité Villa désarmée.',
        });
        return true;
      }
      case 'living_stereo': {
        const on = this.toggleHouseStereo();
        g.hooks.event('notice', {
          text: on ? 'Radio Hi-Fi du salon allumée (ambiance Blackowl FM).' : 'Radio Hi-Fi coupée.',
        });
        return true;
      }
      case 'home_safe': {
        const res = this.claimDailyHouseSafe(g.profileRef);
        if (res.ok) {
          this.emitSaveTick(0);
        }
        g.hooks.event('notice', { text: res.message });
        return true;
      }
      case 'light_switch': {
        const on = this.toggleRoomLight(pt.room);
        const roomLabel = pt.label.replace(/^INTERRUPTEUR\s*·\s*/i, '');
        g.hooks.event('notice', { text: `${roomLabel} : lumière ${on ? 'allumée' : 'éteinte'}.` });
        return true;
      }
      case 'living_tv': {
        this.tvOn = !this.tvOn;
        const ow = g.world.openWorld;
        if (ow) ow.houseVisualState.tvOn = this.tvOn;
        g.audio.ui();
        g.hooks.event('notice', { text: this.tvOn ? 'Téléviseur du salon allumé.' : 'Téléviseur du salon en veille.' });
        return true;
      }
      case 'kitchen_fridge': {
        if (!this.houseCooldown('heal_fridge', 90)) {
          g.hooks.event('notice', { text: 'Cuisine : patientez avant de vous resservir.' });
          return true;
        }
        g.player.hp = Math.min(100, g.player.hp + 45);
        g.stamina = 100;
        this.houseStaminaBoostUntil = Math.max(this.houseStaminaBoostUntil, g.time + 600);
        g.audio.tone(620, 0.18, 'triangle', 0.1);
        g.hooks.event('notice', { text: 'Cuisine : repas équilibré · +45 PV · endurance 100 % (+20 % récup. 10 min).' });
        return true;
      }
      case 'kitchen_sink':
      case 'bathroom_sink': {
        if (!this.houseCooldown('heal_sink', 60)) {
          g.hooks.event('notice', { text: 'Eau : patientez un instant.' });
          return true;
        }
        g.player.hp = Math.min(100, g.player.hp + 25);
        g.audio.tone(540, 0.14, 'sine', 0.08);
        g.hooks.event('notice', { text: 'Eau fraîche · +25 PV restaurés.' });
        return true;
      }
      case 'bathroom_shower': {
        if (!this.houseCooldown('heal_shower', 120)) {
          g.hooks.event('notice', { text: 'Douche : patientez avant de vous rafraîchir.' });
          return true;
        }
        g.player.hp = 100;
        g.stamina = 100;
        g.audio.tone(480, 0.28, 'sine', 0.1);
        g.hooks.event('notice', { text: 'Douche relaxante : 100 PV & endurance 100 % restaurées.' });
        return true;
      }
      case 'master_bed': {
        if (!this.houseCooldown('heal_bed', 180)) {
          g.hooks.event('notice', { text: 'Lit : patientez avant de vous reposer.' });
          return true;
        }
        g.player.hp = 100;
        g.stamina = 100;
        g.player.armor = Math.max(g.player.armor ?? 0, 50);
        this.alertScore = 0;
        g.audio.tone(420, 0.35, 'triangle', 0.1);
        this.emitSaveTick(0);
        g.hooks.event('notice', { text: 'Repos à la villa : santé pleine, armure +50 & partie sauvegardée.' });
        return true;
      }
      case 'gym_rack': {
        g.stamina = 100;
        g.player.hp = Math.min(100, g.player.hp + 15);
        this.houseStaminaBoostUntil = Math.max(this.houseStaminaBoostUntil, g.time + 600);
        g.audio.tone(320, 0.16, 'triangle', 0.09);
        g.hooks.event('notice', { text: 'Séance express : endurance 100 % et sprint renforcé (+20 % · 10 min).' });
        return true;
      }
      case 'armory_bench': {
        this.refillReserve(3);
        g.player.armor = Math.max(g.player.armor ?? 0, 75);
        g.medkitCount = Math.max(g.medkitCount, 2);
        g.audio.armorPlate();
        g.hooks.event('notice', { text: 'Arsenal de la villa : munitions & armure réapprovisionnées.' });
        g.hooks.event('bw-open-overlay', {
          kind: 'armory',
          buildingName: `${PLAYER_HOUSE_NAME} · ARSENAL`,
          district: 'owl',
          defaultFilter: 'weapons',
        });
        return true;
      }
      case 'dressing_boutique': {
        g.audio.ui();
        g.hooks.event('bw-open-overlay', {
          kind: 'fashion_shop',
          buildingName: `${PLAYER_HOUSE_NAME} · DRESSING`,
          district: 'owl',
          defaultFilter: 'outfits',
        });
        return true;
      }
      case 'office_pc': {
        g.audio.ui();
        g.hooks.event('bw-open-phone', { app: 'house' });
        return true;
      }
      default:
        // Un kind inconnu ne doit pas être traité silencieusement comme un succès.
        return false;
    }
  }

  private emitSaveTick(deltaSeconds = 10): void {
    const p = this.game.player;
    this.game.hooks.event('bw-save-tick', {
      position: { x: p.x, y: p.y, z: p.z },
      district: this.currentDistrict,
      discoveredDistricts: [...this.discoveredDistricts],
      visitedBuildings: [...this.visitedBuildings],
      reputation: { ...this.reputation },
      completedMissions: [...this.missions.completedCampaignIds],
      completedSideMissions: [...this.missions.completedSideIds],
      missionGrades: { ...this.missions.missionGrades },
      contractsCompleted: this.missions.contractsCompleted,
      aircraftDowned: this.aircraftDowned,
      night: this.isNight(),
      deltaSeconds,
      houseLights: { ...this.houseLights },
      garageDoorOpen: this.garageDoorOpen,
      personalVehicle: this.personalVehicle,
      garageSlots: [...this.garageSlots],
      vehicleColors: { ...this.vehicleColors },
      mailboxClaimed: [...this.mailboxClaimed],
      bankHistory: [...this.bankHistory],
      deliveriesCompleted: this.logistics.totalDelivered,
      perfectDeliveries: this.logistics.perfectDeliveries,
      logisticsEarningsBw: this.logistics.totalEarnedBw,
    });
  }

  private emitActivity(activity: string, data: Record<string, unknown> = {}): void {
    this.game.hooks.event('bw-building-activity', { activity, ...data });
  }

  /** Vrai la première fois que ce lieu est récompensé pendant la session. */
  private claimVenue(buildingId: string): boolean {
    if (this.claimedCivicVenues.has(buildingId)) return false;
    this.claimedCivicVenues.add(buildingId);
    return true;
  }

  private cooldownNotice(inter: BuildingInteraction, seconds: number, text: string): boolean {
    const readyAt = this.buildingCooldowns.get(inter.buildingId) ?? 0;
    if (this.game.time >= readyAt) {
      this.buildingCooldowns.set(inter.buildingId, this.game.time + seconds);
      return false;
    }
    this.game.hooks.event('notice', {
      text: `${inter.buildingName} : ${text} (${Math.ceil(readyAt - this.game.time)} s).`,
    });
    return true;
  }

  private restAtHotel(inter: BuildingInteraction): boolean {
    if (this.cooldownNotice(inter, 120, 'chambre en cours de ménage')) return true;
    const g = this.game;
    g.player.hp = 100;
    g.stamina = 100;
    g.player.armor = Math.max(g.player.armor ?? 0, 75);
    g.medkitCount = Math.max(g.medkitCount, 1);
    this.alertScore = Math.max(0, this.alertScore - 3);
    g.audio.tone(560, 0.3, 'triangle', 0.1);
    const first = this.claimVenue(inter.buildingId);
    if (first) g.hooks.event('bw-reward', { bw: 20, xp: 60 });
    g.hooks.event('notice', {
      text: `${inter.buildingName} : repos complet · 100 HP, endurance pleine & 75 armure${first ? ' · +20 BW · +60 XP' : ''}.`,
    });
    return true;
  }

  private readCodex(inter: BuildingInteraction): boolean {
    const d = inter.district;
    const fresh = !this.codexDistricts.has(d);
    if (fresh) {
      this.codexDistricts.add(d);
      this.game.hooks.event('bw-reward', { bw: 20, xp: 120 });
      this.emitActivity('codex', { district: d });
    }
    this.game.audio.ui();
    this.game.hooks.event('notice', {
      text: `Codex ${DISTRICTS[d].name} : ${CODEX_LORE[d]}${fresh ? ' · +20 BW · +120 XP' : ''}`,
    });
    return true;
  }

  private cinemaBriefing(inter: BuildingInteraction): boolean {
    const p = this.game.player;
    const active = this.missions.active;
    const next = active?.def ?? this.missions.nextCampaignMission() ?? this.missions.availableContracts[0] ?? null;
    let text = 'Briefing : aucune cible prioritaire, la ville est calme.';
    if (next) {
      const target = active ? this.missions.activeTargetPos() : null;
      const where = target
        ? `objectif à ${Math.round(distance(p, target))} m, direction ${compassLabel(target.x - p.x, target.z - p.z)}`
        : `secteur ${DISTRICTS[next.district].name}`;
      text = `Briefing : ${next.title} · ${where}.`;
    }
    this.syncMissionBeacon();
    const first = this.claimVenue(inter.buildingId);
    if (first) this.game.hooks.event('bw-reward', { bw: 30, xp: 90 });
    this.game.audio.tone(680, 0.2, 'triangle', 0.12);
    this.game.hooks.event('notice', { text: `${text}${first ? ' · +30 BW · +90 XP' : ''}` });
    return true;
  }

  private startArcade(inter: BuildingInteraction): boolean {
    if (this.arcade) {
      this.game.hooks.event('notice', { text: 'Défi en cours : attendez le signal « TIREZ ! ».' });
      return true;
    }
    this.arcade = {
      buildingId: inter.buildingId,
      buildingName: inter.buildingName,
      position: { ...inter.position },
      round: 0,
      signalAt: this.game.time + 1.5 + this.rand() * 2,
      signaled: false,
      ignoreShotsUntil: 0,
      times: [],
    };
    this.game.audio.ui();
    this.game.hooks.event('notice', {
      text: `${inter.buildingName} : défi réflexes · tirez dès le signal « TIREZ ! », pas avant (manche 1/${ARCADE_ROUNDS}).`,
    });
    return true;
  }

  private stepArcade(): void {
    const a = this.arcade;
    if (!a) return;
    const p = this.game.player;
    if (!p.alive || distance(p, a.position) > 12) {
      this.arcade = null;
      this.game.hooks.event('notice', { text: 'Défi réflexes abandonné.' });
      return;
    }
    if (!a.signaled && this.game.time >= a.signalAt) {
      a.signaled = true;
      this.game.audio.tone(980, 0.12, 'square', 0.14);
      this.game.hooks.event('notice', { text: `TIREZ ! · manche ${a.round + 1}/${ARCADE_ROUNDS}` });
      return;
    }
    if (a.signaled && this.game.time - a.signalAt > ARCADE_TIMEOUT_SEC) this.finishArcadeRound(ARCADE_MISS_MS, 'Trop lent');
  }

  private registerArcadeShot(): void {
    const a = this.arcade;
    if (!a || this.game.time < a.ignoreShotsUntil) return;
    if (!a.signaled) {
      this.finishArcadeRound(ARCADE_MISS_MS, 'Faux départ');
      return;
    }
    this.finishArcadeRound(Math.max(1, Math.round((this.game.time - a.signalAt) * 1000)), null);
  }

  private finishArcadeRound(ms: number, fault: string | null): void {
    const a = this.arcade;
    if (!a) return;
    a.times.push(ms);
    a.round += 1;
    if (a.round < ARCADE_ROUNDS) {
      a.signaled = false;
      a.ignoreShotsUntil = this.game.time + 0.35;
      a.signalAt = this.game.time + 1.2 + this.rand() * 2.2;
      this.game.hooks.event('notice', {
        text: `${fault ?? `${ms} ms`} · manche ${a.round + 1}/${ARCADE_ROUNDS}, attendez le signal…`,
      });
      return;
    }
    this.arcade = null;
    const avg = Math.round(a.times.reduce((sum, t) => sum + t, 0) / a.times.length);
    const record = this.arcadeBestMs === 0 || avg < this.arcadeBestMs;
    if (record) {
      this.arcadeBestMs = avg;
      this.emitActivity('arcade', { ms: avg });
    }
    const readyAt = this.buildingCooldowns.get(a.buildingId) ?? 0;
    let bw = 0;
    if (this.game.time >= readyAt) {
      bw = arcadeReward(avg);
      this.buildingCooldowns.set(a.buildingId, this.game.time + 120);
      this.game.hooks.event('bw-reward', { bw, xp: 50 });
    }
    this.game.audio.tone(record ? 880 : 640, 0.24, 'triangle', 0.12);
    this.game.hooks.event('notice', {
      text: `${a.buildingName} : moyenne ${avg} ms${record ? ' · nouveau record !' : ''}${bw ? ` · +${bw} BW · +50 XP` : ''}`,
    });
  }

  private openSafehouse(inter: BuildingInteraction): boolean {
    const g = this.game;
    g.player.hp = 100;
    g.stamina = 100;
    const last = this.safehouseOpenedAt.get(inter.buildingId);
    const stash = safehouseStash(last === undefined ? null : g.time - last);
    if (stash < SAFEHOUSE_MIN_STASH) {
      g.hooks.event('notice', {
        text: `${inter.buildingName} : repos pris · le coffre se remplit encore (${stash} BW).`,
      });
      return true;
    }
    this.safehouseOpenedAt.set(inter.buildingId, g.time);
    this.safehouseVisits += 1;
    g.hooks.event('bw-reward', { bw: stash, xp: 25 });
    this.emitActivity('safehouse');
    g.audio.armorPlate();
    g.hooks.event('notice', {
      text: `${inter.buildingName} : coffre de planque · +${stash} BW · santé & endurance restaurées.`,
    });
    return true;
  }

  private lookFromViewpoint(inter: BuildingInteraction): boolean {
    const p = this.game.player;
    const fresh = !this.viewpoints.has(inter.buildingId);
    if (fresh) {
      this.viewpoints.add(inter.buildingId);
      this.game.hooks.event('bw-reward', { bw: 15, xp: 70 });
      this.emitActivity('viewpoint', { id: inter.buildingId });
    }
    let target: BuildingInteraction | null = null;
    let best = 420;
    for (const other of this.city.interactions) {
      if (other.kind === 'panorama' || this.visitedBuildings.has(other.buildingId)) continue;
      const d = distance(p, other.position);
      if (d < best) {
        best = d;
        target = other;
      }
    }
    if (target) this.setGpsTarget({ x: target.position.x, z: target.position.z });
    this.game.audio.ui();
    this.game.hooks.event('notice', {
      text: `${inter.buildingName}${fresh ? ' · +15 BW · +70 XP' : ''} · ${
        target
          ? `à repérer : ${target.buildingName}, ${Math.round(best)} m direction ${compassLabel(target.position.x - p.x, target.position.z - p.z)} (balise GPS).`
          : 'tous les lieux alentour sont déjà explorés.'
      }`,
    });
    return true;
  }

  private isNight(): boolean {
    return this.game.world.openWorld?.phaseLabel() === 'NUIT';
  }

  /** Avance d'un échange ; la décision (échange 4/5) applique les effets du script. */
  chooseDialogue(index: 0 | 1): boolean {
    const dlg = this.activeDialogue;
    if (!dlg) return false;
    const npc = this.npcs.get(dlg.npcId);
    if (npc) npc.talkedAt = this.game.time;
    if (dlg.step >= DIALOGUE_STEPS - 1) {
      this.activeDialogue = null;
      return true;
    }
    if (dlg.line.decision) this.resolveDialogueDecision(dlg, index, npc);
    const path = [...dlg.path, index];
    const step = dlg.step + 1;
    this.activeDialogue = { ...dlg, step, path, line: dialogueLine(dlg.context, step, path) };
    return true;
  }

  /** Visite tous les visuels de transport déplacés à 120 Hz pour interpolation visuelle fluide. */
  visitTransportVisuals(cb: (obj: Object3D) => void): void {
    this.vehicles.visitVisuals(cb);
    this.trams.visitVisuals(cb);
    this.buses.visitVisuals(cb);
    this.metro.visitVisuals(cb);
    this.trucks.visitVisuals(cb);
  }

  private resolveDialogueDecision(dlg: ActiveDialogueState, index: 0 | 1, npc: OpenWorldNpc | undefined): void {
    const choice: DialogueChoice = dlg.script.choices[index];
    this.npcMemory[dlg.script.id] = (this.npcMemory[dlg.script.id] ?? 0) + 1;

    this.reputation[this.currentDistrict] = clamp(
      this.reputation[this.currentDistrict] + choice.reputationDelta,
      -100,
      100
    );

    if (choice.effect === 'recruit_defender' && npc && npc.actor.alive) {
      npc.recruited = true;
      npc.role = 'defender';
      npc.actor.team = 0;
      const v = this.game.visuals.get(npc.actor.id);
      if (v) {
        v.weapon.visible = true;
        equipNpcWeapon(v, npc.actor.weapon);
      }
    } else if (choice.effect === 'heal_ammo') {
      this.game.player.hp = Math.min(100, this.game.player.hp + 45);
      this.refillReserve(2);
      this.game.stamina = 100;
    } else if (choice.effect === 'trigger_event' && this.game.time >= this.combatQuietUntil) {
      const offsetAngle = this.rand() * Math.PI * 2;
      const targetPos: Vec3 = {
        x: clamp(this.game.player.x + Math.cos(offsetAngle) * 42, -BLACKOWL_HALF + 20, BLACKOWL_HALF - 20),
        y: 0,
        z: clamp(this.game.player.z + Math.sin(offsetAngle) * 42, -BLACKOWL_HALF + 20, BLACKOWL_HALF - 20),
      };
      const ev = this.director.triggerEvent(targetPos, this.currentDistrict);
      this.onEventStarted(ev);
    }


    this.game.hooks.event('bw-dialogue-resolved', {
      bw: Math.round(choice.bwReward * dlg.rewardScale),
      xp: Math.round(choice.xpReward * dlg.rewardScale),
      scriptId: dlg.script.id,
      reputationDelta: choice.reputationDelta,
      district: this.currentDistrict,
      effect: choice.effect,
    });
    this.handleMissionOutcome(this.missions.recordEvent('dialogue', 1));
  }

  closeDialogue(): void {
    this.activeDialogue = null;
  }

  step(dt: number): void {
    const p = this.game.player;
    this.director.difficulty = this.game.bwDifficulty;
    this.missions.difficulty = this.game.bwDifficulty;
    if (this.lastTrackPos) {
      const stepDist = Math.hypot(p.x - this.lastTrackPos.x, p.z - this.lastTrackPos.z);
      if (stepDist > 0.001 && stepDist < 25) this.sessionDistance += stepDist;
    }
    this.lastTrackPos = { x: p.x, z: p.z };

    if (this.pendingTeleport) {
      this.pendingTeleport.elapsed += dt;
      if (!this.pendingTeleport.swapped && this.pendingTeleport.elapsed >= 0.28) {
        this.pendingTeleport.swapped = true;
        this.teleportHome(this.pendingTeleport.dest);
        this.lastTrackPos = { x: this.game.player.x, z: this.game.player.z };
      }
      if (this.pendingTeleport.elapsed >= this.pendingTeleport.duration) {
        const dest = this.pendingTeleport.dest;
        this.pendingTeleport = null;
        this.game.hooks.event('bw-tp-anim', { phase: 'done', dest });
      }
    }

    this.playSecondsAccum += dt;
    if (this.playSecondsAccum >= 10) {
      this.playSecondsAccum -= 10;
      this.emitSaveTick(10);
    }

    if (this.activeDialogue) {
      const speaker = this.npcs.get(this.activeDialogue.npcId);
      if (
        !speaker ||
        !speaker.actor.alive ||
        distance(p, speaker.actor) > 8
      ) {
        this.activeDialogue = null;
      }
    }

    this.stepArcade();
    this.vehicles.step(dt);
    this.sleds.update(dt);
    this.watercraft.update(dt);
    this.auxAccum += dt;
    const stepAux = this.auxAccum >= 1 / 60;
    const auxDt = stepAux ? Math.min(0.05, this.auxAccum) : 0;
    if (stepAux) {
      this.auxAccum = 0;
      this.fish.update(auxDt);
      this.zooAnimals.update(auxDt);
    }
    this.minigames.update(dt);
    const dayF = this.game.world.openWorld?.dayFactor() ?? 0.8;
    const tramEvening = clamp(1 - (dayF - 0.16) / 0.72, 0, 1);
    const roadColliders = this.game.world.openWorld?.roadTraffic?.getColliders();
    const vehicleColliders = this.vehicles.vehicleBoxes();
    const busColliders = this.buses.getColliders();
    const truckColliders = this.trucks.getColliders();
    const tramColliders = this.trams.getAllColliders();

    const tramObstacles = this.tramObstaclesBuf;
    tramObstacles.length = 0;
    if (roadColliders) for (let i = 0; i < roadColliders.length; i++) tramObstacles.push(roadColliders[i]);
    for (let i = 0; i < vehicleColliders.length; i++) tramObstacles.push(vehicleColliders[i]);
    for (let i = 0; i < busColliders.length; i++) tramObstacles.push(busColliders[i]);
    for (let i = 0; i < truckColliders.length; i++) tramObstacles.push(truckColliders[i]);
    this.trams.step(dt, tramEvening, tramObstacles);
    this.metro.step(dt);
    tickLogisticsState(this.logistics, dt);
    if (stepAux) {
      this.warehouseVisual.sync(this.logistics, this.trucks.isNpcDockBusy(), auxDt);
    }
    const dynamicVehicleBoxes = this.dynamicVehicleBoxesBuf;
    dynamicVehicleBoxes.length = 0;
    if (roadColliders) for (let i = 0; i < roadColliders.length; i++) dynamicVehicleBoxes.push(roadColliders[i]);
    for (let i = 0; i < vehicleColliders.length; i++) dynamicVehicleBoxes.push(vehicleColliders[i]);
    for (let i = 0; i < tramColliders.length; i++) dynamicVehicleBoxes.push(tramColliders[i]);

    const busObstacles = this.busObstaclesBuf;
    busObstacles.length = 0;
    for (let i = 0; i < dynamicVehicleBoxes.length; i++) busObstacles.push(dynamicVehicleBoxes[i]);
    for (let i = 0; i < truckColliders.length; i++) busObstacles.push(truckColliders[i]);
    this.buses.update(dt, p, tramEvening, this.trams.activeCrossings(), busObstacles);

    const truckObstacles = this.truckObstaclesBuf;
    truckObstacles.length = 0;
    for (let i = 0; i < dynamicVehicleBoxes.length; i++) truckObstacles.push(dynamicVehicleBoxes[i]);
    for (let i = 0; i < busColliders.length; i++) truckObstacles.push(busColliders[i]);
    this.trucks.update(dt, p, tramEvening, this.trams.activeCrossings(), truckObstacles);
    this.parcelCarryVisuals.sync(
      this.logistics,
      {
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: p.yaw,
        pitch: p.pitch,
        moving: Math.hypot(p.vx, p.vz) > 0.35,
        inVehicle:
          this.trucks.isPlayerInTruck ||
          this.buses.isPlayerInBus ||
          this.trams.isPlayerInTram ||
          this.metro.isPlayerInMetro ||
          Boolean(this.vehicles.active),
      },
      getNextPendingParcel(this.logistics),
      dt
    );
    this.game.world.openWorld?.destructibles.update(dt, p, this.game.effects, (x, z) =>
      this.game.world.openWorld?.rebuildChunkAt(x, z)
    );

    // Portes interactives [E] + portiques de sécurité et caméras CCTV
    const doors = this.game.world.openWorld?.doors;
    if (doors) {
      const npcPosList = this.doorActorPosBuf;
      npcPosList.length = 0;
      let dpIdx = 0;
      const courierPos = this.trucks.getActiveCourierPositions();
      for (let i = 0; i < courierPos.length; i++) npcPosList.push(courierPos[i]);
      for (const n of this.npcs.values()) {
        if (!n.actor.alive) continue;
        let slot = this.doorActorPosPool[dpIdx];
        if (!slot) {
          slot = { x: n.actor.x, z: n.actor.z };
          this.doorActorPosPool[dpIdx] = slot;
        } else {
          slot.x = n.actor.x;
          slot.z = n.actor.z;
        }
        dpIdx++;
        npcPosList.push(slot);
      }
      doors.update(dt, p, npcPosList, this.alertScore, (ev) => {
        this.game.audio.tone(880, 0.22, 'sawtooth', 0.14);
        this.game.audio.tone(660, 0.24, 'sawtooth', 0.12);
        this.game.hooks.event('notice', {
          text: `Alerte sécurité · ${ev.buildingName} : le portique a détecté votre avis de recherche !`,
        });
        for (const npc of this.npcs.values()) {
          if (npc.guardBuildingId === ev.buildingId && npc.actor.alive) {
            npc.provokedUntil = Math.max(npc.provokedUntil, this.game.time + 22);
            npc.alertedUntil = Math.max(npc.alertedUntil, this.game.time + 22);
            const vis = this.game.visuals.get(npc.actor.id);
            if (vis) vis.weapon.visible = true;
          }
        }
      });
    }

    // Capteur automatique d'ouverture de porte de garage lorsqu'un véhicule du joueur s'en approche
    if (this.vehicles.active && !this.garageDoorOpen) {
      const gd = PLAYER_HOUSE_LOT.garageDoorCenter;
      if (Math.hypot(p.x - gd.x, p.z - gd.z) < 6.2) {
        this.toggleGarageDoor(true);
      }
    }

    // Physique 3D des objets de la maison & synchronisation visuelle
    const effectiveGarageOpen =
      this.garageDoorOpen &&
      (this.game.world.openWorld?.playerHouseRig.garageDoorFraction ?? (this.garageDoorOpen ? 1 : 0)) >= 0.65;
    this.housePhysics.step(dt, p, { vx: p.vx, vz: p.vz }, p.yaw, effectiveGarageOpen, this.vehicles.vehicleBoxes());
    this.game.world.openWorld?.playerHouseRig.syncPhysicsProps(this.housePhysics.props);
    this.currentHouseRoom = roomAtHousePosition(p);
    this.refreshHomeRoute(p);

    // 1. Changement de quartier
    const distNow = districtAt(p.x, p.z);
    if (distNow !== this.currentDistrict) {
      this.currentDistrict = distNow;
      const newlyDiscovered = !this.discoveredDistricts.has(distNow);
      this.discoveredDistricts.add(distNow);
      this.game.hooks.event('bw-district', {
        district: distNow,
        name: DISTRICTS[distNow].name,
        tagline: DISTRICTS[distNow].tagline,
        discovered: newlyDiscovered,
      });
      if (newlyDiscovered) {
        this.game.hooks.event('bw-quest-progress', { mesure: 'quartiers_visites', delta: 1 });
      }
    }

    // 2. Détection d'entrée dans l’un des 88 bâtiments visitables (exclut les toits)
    let inside: BuildingSpec | null = null;
    for (const b of this.city.buildings) {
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
    if (inside?.id !== this.activeBuilding?.id) {
      this.activeBuilding = inside;
      if (inside) {
        const firstVisit = !this.visitedBuildings.has(inside.id);
        this.visitedBuildings.add(inside.id);
        this.game.hooks.event('bw-building-enter', {
          id: inside.id,
          name: inside.name,
          archetype: ARCHETYPE_LABELS[inside.archetype],
          firstVisit,
        });
        if (firstVisit) {
          this.game.hooks.event('bw-quest-progress', { mesure: 'batiments_explores', delta: 1 });
        }
      }
    }

    // 3. Invite contextuelle [E] (comptoirs / terminaux / citoyens)
    this.updateContextPrompt();

    // 4. Directeur de fusillades, alerte & GPS
    this.alertScore = Math.max(0, this.alertScore - dt * 0.14);
    if (this.gpsTarget && Math.hypot(p.x - this.gpsTarget.x, p.z - this.gpsTarget.z) < 11) {
      this.setGpsTarget(null);
      this.game.audio.ui();
      this.game.hooks.event('notice', { text: 'GPS : Destination atteinte.' });
    }
    const activeHostilePositions = this.activeHostilePosBuf;
    activeHostilePositions.length = 0;
    if (this.director.active) {
      let hpIdx = 0;
      const tIds = this.director.active.targetIds;
      for (let i = 0; i < tIds.length; i++) {
        const n = this.npcs.get(tIds[i]);
        if (!n || !n.actor.alive) continue;
        let pos = this.activeHostilePosPool[hpIdx];
        if (!pos) {
          pos = { x: n.actor.x, z: n.actor.z };
          this.activeHostilePosPool[hpIdx] = pos;
        } else {
          pos.x = n.actor.x;
          pos.z = n.actor.z;
        }
        hpIdx++;
        activeHostilePositions.push(pos);
      }
    }
    if (this.director.active?.kind === 'protect_citizens') {
      const aliveProtected = this.director.active.protectedIds.filter((pid) => this.npcs.get(pid)?.actor.alive).length;
      const protOutcome = this.director.recordProtectedCitizenState(aliveProtected);
      if (protOutcome) this.onEventOutcome(protOutcome);
    }
    const evOutcome = this.director.step(dt, p, activeHostilePositions);
    if (evOutcome) this.onEventOutcome(evOutcome);
    this.minigames.syncEventDropZone(this.director.active, this.game.time);

    // 4b. Progression des missions guidées & contrats actifs
    // Étape 0 d'une mission fraîchement acceptée : honore l'embuscade et
    // l'escorte VIP initiales (auparavant traitées au seul `step_advanced`).
    const initialStep = this.missions.consumeInitialStep();
    if (initialStep && this.missions.active) {
      this.handleMissionOutcome({ kind: 'step_advanced', mission: this.missions.active.def, nextStep: initialStep });
    }
    const vipNpc = this.escortVipId !== null ? this.npcs.get(this.escortVipId) : undefined;
    const missionOutcome = this.missions.step(dt, p, this.activeBuilding?.id ?? null, this.alertScore, vipNpc ? { pos: vipNpc.actor, alive: vipNpc.actor.alive } : undefined);
    if (missionOutcome) this.handleMissionOutcome(missionOutcome);
    if (this.airTargetHud && this.game.time > this.airTargetHud.until) {
      this.airTargetHud = null;
    }

    // 5. Peuplement dynamique autour du joueur. Les renforts d'un évènement
    // sont recrutés une seule fois au démarrage, pas toutes les 2,2 s.
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 2.2;
      this.populateAroundPlayer(false);
      this.spawnTramStopEnemies();
      this.spawnBusStopNpcsAndEnemies();
    }

    // 6. Escarmouche PNJ-PNJ lointaine (rare, sans lien avec le joueur).
    this.stepAmbientSkirmish();

    // 7. Routines vivantes & IA tactique des 40 PNJ
    this.stepNpcs(dt);
  }

  /** Le conducteur d'une voiture volée sort côté trottoir, râle et s'enfuit. */
  private onCarjack(pos: Vec2): void {
    const now = this.game.time;
    const driver = this.spawnNpc('citizen', districtAt(pos.x, pos.z), pos);
    if (driver) {
      driver.panicUntil = now + panicDuration('carjacked', 0);
      driver.alertedUntil = now + 20;
      driver.posture = 'fleeing';
      driver.nextThink = now;
      this.bark(driver, 'carjacked', true);
    }
    this.reactAround('carjacked', pos, driver?.actor.id);
    this.alertScore = Math.min(10, this.alertScore + 0.6);
  }

  /** Appelé lorsqu'un véhicule PNJ provoque un accident dans la circulation (entre PNJ ou contre un décor). */
  noteTrafficAccident(kind: 'vehicle' | 'decor', pos: Vec3): void {
    this.reactAround('crash_nearby', pos);
    const dPlayer = Math.hypot(pos.x - this.game.player.x, pos.z - this.game.player.z);
    if (dPlayer < 48 && this.game.time - this.lastNoticeAt > 12) {
      this.lastNoticeAt = this.game.time;
      this.game.hooks.event('notice', {
        text:
          kind === 'vehicle'
            ? 'Accrochage signalé dans la circulation à proximité !'
            : 'Un conducteur PNJ a fait une embardée dans le mobilier urbain !',
      });
    }
  }

  /** Les civils proches d'un évènement paniquent ; l'un d'eux réagit à voix haute. */
  private reactAround(event: NpcReactionEvent, pos: Vec2, except?: number): void {
    const now = this.game.time;
    let speaker: OpenWorldNpc | null = null;
    let best = Infinity;
    for (const npc of this.npcs.values()) {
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
    if (speaker && best < 22) this.bark(speaker, event);
  }

  /** Réplique d'un PNJ (limitée pour ne pas inonder les notifications). */
  private bark(npc: OpenWorldNpc, event: NpcReactionEvent, force = false): void {
    const now = this.game.time;
    npc.barkedAt = now;
    if (!force && now - this.lastNoticeAt < 3) return;
    if (distance(npc.actor, this.game.player) > 30) return;
    this.lastNoticeAt = now;
    this.game.hooks.event('notice', { text: `${npc.actor.name} : « ${reactionLine(event, this.rand())} »` });
  }

  /** Installe le joueur sur un banc, une chaise de terrasse, un fauteuil de cinéma ou un canapé. */
  sitOnSeat(seat: SeatSpot): void {
    const g = this.game;
    const p = g.player;
    if (!p.alive || this.vehicles.active) return;
    this.seatReturnPos = { x: p.x, y: p.y, z: p.z };
    this.seated = seat;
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
  standUp(): void {
    const seat = this.seated;
    if (!seat) return;
    const g = this.game;
    const p = g.player;
    this.seated = null;
    const cols = g.collisionBoxes ? g.collisionBoxes(p, 5) : this.city.map.props;
    const candidates = [
      { x: seat.exitX, z: seat.exitZ },
      ...(this.seatReturnPos ? [{ x: this.seatReturnPos.x, z: this.seatReturnPos.z }] : []),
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
    this.seatReturnPos = null;
    g.audio.tone(420, 0.08, 'triangle', 0.05);
  }

  /** Met à jour le joueur lorsqu'il est assis (caméra abaissée, récupération, sortie fluide). */
  updateSeatedPlayer(dt: number): void {
    const seat = this.seated;
    if (!seat) return;
    const g = this.game;
    const p = g.player;
    if (!p.alive || g.time - p.lastDamaged < 0.25) {
      this.standUp();
      return;
    }
    const binds = g.settings.bindings;
    const forward = (pressed(g.keys, 'forward', binds) ? 1 : 0) - (pressed(g.keys, 'back', binds) ? 1 : 0) + g.touch.forward;
    const side = (pressed(g.keys, 'right', binds) ? 1 : 0) - (pressed(g.keys, 'left', binds) ? 1 : 0) + g.touch.side;
    if (Math.abs(forward) > 0.35 || Math.abs(side) > 0.35 || pressed(g.keys, 'jump', binds) || g.jumpBuffer > 0) {
      g.jumpBuffer = 0;
      this.standUp();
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
    g.camera.position.set(p.x, p.y + g.eyeHeight + breathY, p.z);
    g.camera.rotation.order = 'YXZ';
    g.camera.rotation.set(p.pitch + breathY * 0.3, p.yaw, 0);
    g.gun.visible = false;
    g.mouseX *= 0.8;
    g.mouseY *= 0.8;
  }

  private updateContextPrompt(): void {
    const p = this.game.player;
    if (this.trams.isPlayerInTram) {
      const tramP = this.trams.promptFor(p);
      this.currentPrompt = tramP ? { kind: 'tram', label: tramP.label, sublabel: tramP.sublabel } : null;
      return;
    }
    if (this.metro.isPlayerInMetro) {
      const metroP = this.metro.promptFor(p);
      this.currentPrompt = metroP ? { kind: 'metro', label: metroP.label, sublabel: metroP.sublabel } : null;
      return;
    }
    if (this.buses.isPlayerInBus) {
      const busP = this.buses.promptFor(p);
      this.currentPrompt = busP ? { kind: 'bus', label: busP.label, sublabel: busP.sublabel } : null;
      return;
    }
    if (this.trucks.isPlayerInTruck) {
      const truckP = this.trucks.promptFor(p);
      this.currentPrompt = truckP ? { kind: 'truck', label: truckP.label, sublabel: truckP.sublabel } : null;
      return;
    }
    if (this.sleds.isRiding) {
      const sp = this.sleds.nearestPrompt(p);
      this.currentPrompt = sp ? { kind: sp.kind, label: sp.label, sublabel: 'MONTAGNES OUEST' } : null;
      return;
    }
    if (this.watercraft.isRiding) {
      const wp = this.watercraft.nearestPrompt(p);
      this.currentPrompt = wp ? { kind: 'watercraft', label: wp.label, sublabel: 'LAC BORÉAL NORD' } : null;
      return;
    }
    if (this.zooAnimals.isRidingTrain) {
      const zp = this.zooAnimals.nearestPrompt(p);
      this.currentPrompt = zp ? { kind: 'zoo_train', label: zp.label, sublabel: 'PETIT TRAIN DU BIO-ZOO' } : null;
      return;
    }
    if (this.fish.isFishing) {
      const fp = this.fish.nearestPrompt(p);
      this.currentPrompt = fp ? { kind: 'fish', label: fp.label, sublabel: 'PÊCHE SUR PONTON' } : null;
      return;
    }
    if (this.minigames.isPlaying) {
      const snap = this.minigames.hudSnapshot();
      this.currentPrompt = snap ? { kind: 'minigame', label: snap.actionHint, sublabel: snap.subtitle } : null;
      return;
    }
    if (this.vehicles.active) {
      const exit = this.vehicles.promptFor(p);
      this.currentPrompt = exit ? { kind: 'vehicle', ...exit } : null;
      return;
    }
    if (this.seated) {
      this.currentPrompt = {
        kind: 'seat',
        label: 'SE LEVER',
        sublabel: this.seated.label,
        seat: this.seated,
      };
      return;
    }
    const heldProp = this.housePhysics.getHeld();
    if (heldProp) {
      this.currentPrompt = {
        kind: 'house_held',
        label: `POSER ${heldProp.label.toUpperCase()} · [CLIC] LANCER`,
        sublabel: 'OBJET EN MAIN',
      };
      return;
    }

    // Priorité aux objectifs interactifs de mission (scan d'indices, sabotage, reconnaissance)
    const missionPrompt = this.missions.canInteractObjective(p);
    if (missionPrompt) {
      this.currentPrompt = {
        kind: 'mission_objective',
        label: missionPrompt.label,
        sublabel: missionPrompt.sublabel,
      };
      return;
    }

    // Dans le garage ou devant l'allée, pouvoir monter directement dans ses véhicules personnels
    const nearRideInHouse = this.currentHouseRoom?.id === 'garage' || this.currentHouseRoom?.id === 'exterieur'
      ? this.vehicles.promptFor(p)
      : null;
    if (nearRideInHouse) {
      this.currentPrompt = { kind: 'vehicle', ...nearRideInHouse };
      return;
    }

    const nearDoor = this.game.world.openWorld?.doors.nearestDoor(p, 2.55) ?? null;
    const housePt = nearestHouseInteraction(p);
    // Priorité à une porte fermée devant le joueur face à un interrupteur mural adjacent
    if (nearDoor && !nearDoor.open && (!housePt || housePt.kind === 'light_switch')) {
      this.currentPrompt = {
        kind: 'door',
        label: `OUVRIR LA PORTE · ${nearDoor.buildingName}`,
        sublabel: nearDoor.hasSecurity ? 'ENTRÉE SÉCURISÉE' : 'ENTRÉE DE BÂTIMENT',
        doorId: nearDoor.id,
        doorOpen: false,
      };
      return;
    }

    if (housePt) {
      this.currentPrompt = {
        kind: 'house_point',
        label: housePt.label,
        sublabel: PLAYER_HOUSE_NAME,
        housePoint: housePt,
      };
      return;
    }

    const grabbable = this.housePhysics.nearestGrabbable(p);
    if (grabbable) {
      this.currentPrompt = {
        kind: 'house_prop',
        label: `SAISIR · ${grabbable.label.toUpperCase()}`,
        sublabel: 'OBJET PHYSIQUE DE LA VILLA',
        housePropId: grabbable.id,
      };
      return;
    }

    // Porte fermée (hors interaction prioritaire de la villa)
    if (nearDoor && !nearDoor.open) {
      this.currentPrompt = {
        kind: 'door',
        label: `OUVRIR LA PORTE · ${nearDoor.buildingName}`,
        sublabel: nearDoor.hasSecurity ? 'ENTRÉE SÉCURISÉE' : 'ENTRÉE DE BÂTIMENT',
        doorId: nearDoor.id,
        doorOpen: false,
      };
      return;
    }

    // Activités & explorations des 4 grands biomes (Luges, Télésiège, Barques/Kayaks, Pêche, Bio-Zoo)
    const nearZoo = this.zooAnimals.nearestPrompt(p);
    if (nearZoo) {
      this.currentPrompt = {
        kind: nearZoo.kind === 'train' ? 'zoo_train' : nearZoo.kind === 'aviary_gate' ? 'aviary_gate' : 'zoo_plaque',
        label: nearZoo.label,
        sublabel: 'GRAND BIO-ZOO SUD',
      };
      return;
    }
    const nearFish = this.fish.nearestPrompt(p);
    if (nearFish) {
      this.currentPrompt = { kind: 'fish', label: nearFish.label, sublabel: 'LAC BORÉAL NORD' };
      return;
    }
    const nearMinigame = this.minigames.nearestSpot(p);
    if (nearMinigame) {
      this.currentPrompt = { kind: 'minigame', label: nearMinigame.label, sublabel: nearMinigame.sublabel };
      return;
    }
    const nearCraft = this.watercraft.nearestPrompt(p);
    if (nearCraft) {
      this.currentPrompt = { kind: 'watercraft', label: nearCraft.label, sublabel: 'NAVIGATION LAC NORD' };
      return;
    }
    const nearSled = this.sleds.nearestPrompt(p);
    if (nearSled) {
      this.currentPrompt = { kind: nearSled.kind, label: nearSled.label, sublabel: 'MONTAGNES DE L’OUEST' };
      return;
    }

    let bestInter: BuildingInteraction | null = null;
    let bestInterD = Infinity;
    for (const inter of this.city.interactions) {
      const d = distance(p, inter.position);
      if (d <= inter.radius && Math.abs(p.y - inter.position.y) < 1.9 && d < bestInterD) {
        bestInter = inter;
        bestInterD = d;
      }
    }
    if (bestInter) {
      this.currentPrompt = {
        kind: 'building',
        label: bestInter.label,
        sublabel: ARCHETYPE_LABELS[bestInter.archetype],
        interaction: bestInter,
      };
      return;
    }

    let bestNpc: OpenWorldNpc | null = null;
    let bestNpcD = 4.4;

    for (const npc of this.npcs.values()) {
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
      this.currentPrompt = {
        kind: 'dialogue',
        label: `PARLER À ${bestNpc.actor.name}`,
        sublabel: `${bestNpc.identity.profession.toUpperCase()} · CHOIX [1]/[2]`,
        npcId: bestNpc.actor.id,
      };
      return;
    }

    const tramPrompt = this.trams.promptFor(p);
    if (tramPrompt) {
      this.currentPrompt = { kind: 'tram', label: tramPrompt.label, sublabel: tramPrompt.sublabel };
      return;
    }

    const metroPrompt = this.metro.promptFor(p);
    if (metroPrompt) {
      this.currentPrompt = { kind: 'metro', label: metroPrompt.label, sublabel: metroPrompt.sublabel };
      return;
    }

    const busPrompt = this.buses.promptFor(p);
    if (busPrompt) {
      this.currentPrompt = { kind: 'bus', label: busPrompt.label, sublabel: busPrompt.sublabel };
      return;
    }

    // Interactions Logistique : dépôt de colis porté en main, camion/hayon, rayonnages, terminal entrepôt
    const heldParcel = findParcelById(this.logistics, this.logistics.heldParcelId);
    if (heldParcel) {
      const dropDist = Math.hypot(p.x - heldParcel.dropAnchor.x, p.z - heldParcel.dropAnchor.z);
      if (dropDist < 2.65 && Math.abs(p.y - (heldParcel.dropAnchor.y ?? 0)) < 1.6) {
        this.currentPrompt = {
          kind: 'parcel_deliver',
          label: `DÉPOSER LE COLIS (${heldParcel.label.toUpperCase()})`,
          sublabel: `${heldParcel.dropAnchor.label} · INTÉGRITÉ ${Math.round(heldParcel.integrity)}%`,
          parcelId: heldParcel.id,
        };
        return;
      }
    }

    const truckPrompt = this.trucks.promptFor(p);
    if (truckPrompt) {
      this.currentPrompt = { kind: 'truck', label: truckPrompt.label, sublabel: truckPrompt.sublabel };
      return;
    }

    if (!heldParcel && this.logistics.activeContract) {
      for (const pkg of this.logistics.activeContract.parcels) {
        if (pkg.status === 'ground' && Math.hypot(p.x - pkg.worldX, p.z - pkg.worldZ) < 2.3) {
          this.currentPrompt = {
            kind: 'parcel_ground',
            label: `RAMASSER : ${pkg.label.toUpperCase()}`,
            sublabel: `DEST. : ${pkg.destinationName}`,
            parcelId: pkg.id,
          };
          return;
        }
        if (pkg.status === 'rack' && Math.hypot(p.x - pkg.worldX, p.z - pkg.worldZ) < 2.45 && Math.abs(p.y - (pkg.worldY ?? 0)) < 1.6) {
          this.currentPrompt = {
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
      this.currentPrompt = {
        kind: 'logistics_terminal',
        label: 'TERMINAL LOGISTIQUE BLACKFREIGHT',
        sublabel: `${getOccupiedRackCount(this.logistics)}/${this.logistics.racks.length} COLIS EN STOCK · CONTRATS & FLOTTE`,
      };
      return;
    }

    const ride = this.vehicles.promptFor(p);
    if (ride) {
      this.currentPrompt = { kind: 'vehicle', ...ride };
      return;
    }

    const nearSeat = findNearestSeat(p, this.city.seats, 2.05);
    if (nearSeat) {
      this.currentPrompt = {
        kind: 'seat',
        label: `S'ASSEOIR · ${nearSeat.label}`,
        sublabel: 'REPOS & RÉCUPÉRATION',
        seat: nearSeat,
      };
      return;
    }

    if (nearDoor && nearDoor.open && Math.hypot(p.x - nearDoor.x, p.z - nearDoor.z) < 2.35) {
      this.currentPrompt = {
        kind: 'door',
        label: `FERMER LA PORTE · ${nearDoor.buildingName}`,
        sublabel: 'ENTRÉE DE BÂTIMENT',
        doorId: nearDoor.id,
        doorOpen: true,
      };
      return;
    }

    this.currentPrompt = null;
  }

  /** Poste des agents de sécurité dédiés devant/à l'entrée des bâtiments clés. */
  private spawnBuildingSecurityGuards(): void {
    const guarded = new Set<string>();
    for (const npc of this.npcs.values()) {
      if (npc.guardBuildingId && npc.actor.alive) guarded.add(npc.guardBuildingId);
    }
    for (const bId of SECURITY_GUARD_BUILDINGS) {
      if (guarded.has(bId)) continue;
      const b = this.city.buildings.find((item) => item.id === bId);
      if (!b || !b.enterable) continue;
      // Posté à droite de l'entrée, jamais au milieu du seuil
      const sideOff = Math.min(b.w * 0.28, 2.75);
      const pos: Vec2 = { x: b.x + sideOff, z: b.z + b.d / 2 + 1.15 };
      const guard = this.spawnNpc('defender', b.district, pos, { guardBuildingId: b.id });
      if (guard) {
        guard.actor.yaw = Math.PI; // Fait face à la rue (+Z)
        guarded.add(bId);
      }
    }
  }

  /** Poste un vendeur au comptoir de chaque commerce/équipement public dédié. */
  private spawnBuildingVendors(): void {
    const present = new Set<string>();
    for (const npc of this.npcs.values()) {
      if (npc.vendorBuildingId && npc.actor.alive) present.add(npc.vendorBuildingId);
    }
    for (const v of VENDOR_NPCS) {
      if (present.has(v.buildingId)) continue;
      const b = this.city.buildings.find((item) => item.id === v.buildingId);
      if (!b || !b.enterable) continue;
      if (this.npcs.size >= this.npcCap) break;
      // Posté juste derrière son comptoir, à l'intérieur, face à l'entrée (+Z).
      const pos: Vec2 = { x: b.x - b.w * 0.14, z: b.z - b.d * 0.24 + 0.6 };
      const vendor = this.spawnNpc('citizen', b.district, pos, { identity: v, vendorBuildingId: b.id });
      if (vendor) {
        vendor.actor.yaw = Math.PI;
        present.add(v.buildingId);
      }
    }
  }

  /** Poste des usagers/wattmen nommés et quelques ennemis aux abords des arrêts de tramway proches. */
  private spawnTramStopEnemies(): void {
    const p = this.game.player;
    const citizensByStop = new Map<string, number>();
    const countsByStop = new Map<string, number>();
    for (const npc of this.npcs.values()) {
      if (npc.tramStopId && npc.actor.alive) {
        if (npc.role === 'enemy') countsByStop.set(npc.tramStopId, (countsByStop.get(npc.tramStopId) ?? 0) + 1);
        else citizensByStop.set(npc.tramStopId, (citizensByStop.get(npc.tramStopId) ?? 0) + 1);
      }
    }
    let tramCitizenIdx = 0;
    for (const st of this.city.tramNetwork.allStops) {
      if (distance(p, st) > 260) continue;

      // 1. 1 voyageur, wattman ou contrôleur nommé aux abords des stations proches
      if ((citizensByStop.get(st.id) ?? 0) < 1 && this.npcs.size < this.npcCap) {
        const pl = st.platforms[0];
        const cx = clamp(pl.x - pl.faceX * (st.platformWidth * 0.5 + 1.1), -BLACKOWL_HALF + 16, BLACKOWL_HALF - 16);
        const cz = clamp(pl.z - pl.faceZ * (st.platformWidth * 0.5 + 1.1), -BLACKOWL_HALF + 16, BLACKOWL_HALF - 16);
        if (!circleBlocked({ x: cx, z: cz }, 0.45, this.city.map.props, 0, 1.63)) {
          const named = TRAM_NETWORK_NPCS[tramCitizenIdx++ % TRAM_NETWORK_NPCS.length];
          const identity = this.usedNames.has(named.id) ? undefined : named;
          const cit = this.spawnNpc('citizen', st.district, { x: cx, z: cz }, identity ? { identity } : undefined);
          if (cit) cit.tramStopId = st.id;
        }
      }

      if (st.enemyCount <= 0) continue;
      if (distance(p, st) > 260) continue;
      const desired = Math.min(2, scaleEnemyCount(st.enemyCount, this.game.bwDifficulty));
      let cur = countsByStop.get(st.id) ?? 0;
      for (let i = cur; i < desired; i++) {
        if (this.npcs.size >= this.npcCap) break;
        const pl = st.platforms[i % st.platforms.length];
        // Posté sur le trottoir juste derrière le quai (hors rails)
        const sx = clamp(pl.x - pl.faceX * (st.platformWidth * 0.5 + 1.35) + (st.axis === 'x' ? (i === 0 ? -5.5 : 5.5) : 0), -BLACKOWL_HALF + 16, BLACKOWL_HALF - 16);
        const sz = clamp(pl.z - pl.faceZ * (st.platformWidth * 0.5 + 1.35) + (st.axis === 'z' ? (i === 0 ? -5.5 : 5.5) : 0), -BLACKOWL_HALF + 16, BLACKOWL_HALF - 16);
        if (circleBlocked({ x: sx, z: sz }, 0.55, this.city.map.props, 0, 1.63)) continue;
        const enemy = this.spawnNpc('enemy', st.district, { x: sx, z: sz });
        if (enemy) {
          enemy.tramStopId = st.id;
          cur++;
        }
      }
    }
  }

  /** Poste des voyageurs/chauffeurs nommés et quelques ennemis aux abords des arrêts de bus (jamais hostiles au volant). */
  private spawnBusStopNpcsAndEnemies(): void {
    const p = this.game.player;
    const citizensByStop = new Map<string, number>();
    const enemiesByStop = new Map<string, number>();
    for (const npc of this.npcs.values()) {
      if (!npc.busStopId || !npc.actor.alive) continue;
      if (npc.role === 'enemy') enemiesByStop.set(npc.busStopId, (enemiesByStop.get(npc.busStopId) ?? 0) + 1);
      else citizensByStop.set(npc.busStopId, (citizensByStop.get(npc.busStopId) ?? 0) + 1);
    }

    let commuterIdx = 0;
    let enemyIdx = 0;
    for (const st of this.city.busNetwork.stops) {
      if (distance(p, st) > 260) continue;

      // 1. 1 voyageur ou chauffeur nommé attendant à chaque arrêt / gare routière proche
      if ((citizensByStop.get(st.id) ?? 0) < 1 && this.npcs.size < this.npcCap) {
        const bulb = st.bulbs[0];
        const spot = bulb.waitPoint;
        if (!circleBlocked(spot, 0.45, this.city.map.props, 0.25, 1.63)) {
          const named = BUS_NETWORK_NPCS[commuterIdx++ % BUS_NETWORK_NPCS.length];
          const identity = this.usedNames.has(named.id) ? undefined : named;
          const cit = this.spawnNpc('citizen', st.district, spot, identity ? { identity } : undefined);
          if (cit) cit.busStopId = st.id;
        }
      }

      // 2. Quelques ennemis aux arrêts sensibles (en retrait derrière l'avancée, jamais agressifs contre un bus conduit)
      if (st.enemyCount <= 0) continue;
      const desiredEnemies = Math.min(2, scaleEnemyCount(st.enemyCount, this.game.bwDifficulty));
      let curE = enemiesByStop.get(st.id) ?? 0;
      for (let i = curE; i < desiredEnemies; i++) {
        if (this.npcs.size >= this.npcCap) break;
        const bulb = st.bulbs[i % st.bulbs.length];
        const sx = clamp(bulb.x - bulb.faceX * 2.8 + (st.axis === 'x' ? (i === 0 ? -4.5 : 4.5) : 0), -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14);
        const sz = clamp(bulb.z - bulb.faceZ * 2.8 + (st.axis === 'z' ? (i === 0 ? -4.5 : 4.5) : 0), -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14);
        if (circleBlocked({ x: sx, z: sz }, 0.52, this.city.map.props, 0, 1.63)) continue;
        const namedEnemy = BUS_LINE_ENEMIES[enemyIdx++ % BUS_LINE_ENEMIES.length];
        const identity = this.usedNames.has(namedEnemy.id) ? undefined : namedEnemy;
        const en = this.spawnNpc('enemy', st.district, { x: sx, z: sz }, identity ? { identity } : undefined);
        if (en) {
          en.busStopId = st.id;
          curE++;
        }
      }
    }
  }

  private populateAroundPlayer(initial: boolean, postShootoutRestore = false): void {
    const p = this.game.player;
    const recovering = postShootoutRestore || this.game.time < this.postShootoutRecoveryUntil;
    for (const [id, npc] of [...this.npcs.entries()]) {
      const tooFar = !npc.recruited && !npc.guardBuildingId && distance(p, npc.actor) > 300;
      const staleReinforcement =
        recovering &&
        npc.eventReinforcement &&
        !npc.recruited &&
        !npc.guardBuildingId &&
        distance(p, npc.actor) > 38;
      const deadDone = !npc.actor.alive && npc.actor.respawnTime <= 0;
      if (tooFar || deadDone || staleReinforcement) {
        this.removeNpc(id);
      }
    }

    const ratio = DISTRICT_NPC_RATIO[this.currentDistrict];
    const counts = { citizen: 0, defender: 0, ally: 0, enemy: 0 };
    for (const npc of this.npcs.values()) counts[npc.role]++;

    const needed: NpcRole[] = [];
    const totalW = ratio.citizens + ratio.defenders + ratio.allies + ratio.enemies;
    const pushNeeded = (role: NpcRole, target: number) => {
      const cap = Math.min(target, Math.ceil((target / Math.max(1, totalW)) * this.npcCap));
      for (let i = counts[role]; i < cap; i++) needed.push(role);
    };
    pushNeeded('citizen', ratio.citizens);
    pushNeeded('defender', ratio.defenders);
    pushNeeded('ally', ratio.allies);
    // Densité d'hostiles ambiants selon la difficulté (Facile : moins, Difficile : plus).
    pushNeeded('enemy', scaleEnemyCount(ratio.enemies, this.game.bwDifficulty));

    const maxSpawnNow = initial ? 34 : recovering ? 18 : 7;
    let spawned = 0;
    const sidewalkNodes = this.city.navNodes.filter((n) => n.tag === 'sidewalk' || n.tag === 'plaza');
    for (const role of needed) {
      if (this.npcs.size >= this.npcCap || spawned >= maxSpawnNow) break;
      const minR = initial ? (role === 'enemy' ? 80 : 14) : recovering && role === 'citizen' ? 28 : 80;
      const maxR = initial ? 145 : recovering && role === 'citizen' ? 145 : 210;
      let sx = 0;
      let sz = 0;
      // Privilégie les nœuds de trottoirs/places réels pour que les PNJ circulent dès l'apparition
      const ringNodes = sidewalkNodes.filter((n) => {
        const d = distance(p, n);
        return d >= minR && d <= maxR;
      });
      if (ringNodes.length > 0 && this.rand() < 0.8) {
        const pick = ringNodes[Math.floor(this.rand() * ringNodes.length)];
        sx = clamp(pick.x + (this.rand() - 0.5) * 1.4, -BLACKOWL_HALF + 16, BLACKOWL_HALF - 16);
        sz = clamp(pick.z + (this.rand() - 0.5) * 1.4, -BLACKOWL_HALF + 16, BLACKOWL_HALF - 16);
      } else {
        const angle = this.rand() * Math.PI * 2;
        const radius = minR + this.rand() * (maxR - minR);
        sx = clamp(p.x + Math.cos(angle) * radius, -BLACKOWL_HALF + 16, BLACKOWL_HALF - 16);
        sz = clamp(p.z + Math.sin(angle) * radius, -BLACKOWL_HALF + 16, BLACKOWL_HALF - 16);
      }
      const actualR = Math.hypot(sx - p.x, sz - p.z);
      if (actualR < minR - 1) continue;
      // Apparition à plus de 80 m et hors du cône de vision : plus de pop-in
      // sous le nez du joueur. En espace dégagé, on privilégie les flancs et
      // l'arrière plutôt qu'un rayon purement frontal, y compris au démarrage
      // pour les ennemis (les civils proches restent, eux, visibles).
      if (actualR >= 80 && actualR < 110) {
        const dx = (sx - p.x) / actualR;
        const dz = (sz - p.z) / actualR;
        const facing = -Math.sin(p.yaw) * dx - Math.cos(p.yaw) * dz;
        if (facing > 0.55) continue;
      }
      if (isInHarborWater(sx, sz, 2.0) || waterLevelAt(sx, sz) !== null) continue;
      if (ZOO_ENCLOSURES.some((e) => sx >= e.minX - 1.5 && sx <= e.maxX + 1.5 && sz >= e.minZ - 1.5 && sz <= e.maxZ + 1.5)) continue;
      const sy = terrainHeightAt(sx, sz);
      if ([...this.npcs.values()].some((other) => distance(other.actor, { x: sx, z: sz }) < 3.0)) continue;
      if (circleBlocked({ x: sx, z: sz }, 0.65, this.city.map.props, sy, 1.63)) continue;
      if (this.spawnNpc(role, districtAt(sx, sz), { x: sx, z: sz })) {
        spawned++;
      }
    }
  }

  private spawnNpc(
    role: NpcRole,
    district: DistrictId,
    pos: Vec2,
    opts?: { guardBuildingId?: string; identity?: NpcIdentity; vendorBuildingId?: string }
  ): OpenWorldNpc | null {
    if (isInHarborWater(pos.x, pos.z, 1.5) || waterLevelAt(pos.x, pos.z) !== null) return null;
    const id = this.nextNpcId++;
    const team = role === 'enemy' ? 1 : 0;
    const identity = opts?.identity ?? pickNpcIdentity(role, district, this.usedNames, id, !!opts?.guardBuildingId);
    this.usedNames.add(identity.id);

    const weapon = identity.weaponId
      ? weaponById(identity.weaponId)
      : role === 'enemy'
        ? WEAPONS[id % 5 === 0 ? 2 : id % 3 === 0 ? 1 : 0]
        : role === 'ally'
          ? WEAPONS[id % 2 === 0 ? 0 : 1]
          : WEAPONS[3];

    const actor = createActor(id, identity.displayName, team, weapon, false);
    actor.x = pos.x;
    actor.z = pos.z;
    actor.y = supportHeight(pos, terrainHeightAt(pos.x, pos.z), this.city.map.props, terrainHeightAt);
    actor.armor = identity.armor ?? 0;
    actor.protectedTime = 0.5;
    actor.yaw = this.rand() * Math.PI * 2;

    // L'unité d'élite tactique reste très rare (cap <= 2 et près d'un QG / poste Sentinelles)
    let activeElites = 0;
    for (const existing of this.npcs.values()) {
      if (existing.wardrobe === 'elite_unit') activeElites++;
    }
    const nearSecurityPost = this.city.buildings.some(
      (b) =>
        (b.archetype === 'hq_tower' || b.archetype === 'police_hq') &&
        Math.hypot(b.x - pos.x, b.z - pos.z) < 55
    );
    const fallbackWardrobe = resolveNpcArchetype(
      role,
      district,
      id,
      nearSecurityPost,
      activeElites < ELITE_UNIT_CAP
    );
    const wardrobe: NpcWardrobeArchetype = opts?.guardBuildingId
      ? 'building_security'
      : identity.featured || identity.wardrobe
        ? identity.wardrobe
        : fallbackWardrobe;

    const visual: SoldierVisual = createBlackworldNpcVisual(role, district, id, weapon, wardrobe);
    const initialTier = visualTier(
      distance(this.game.player, actor),
      undefined,
      this.game.mobile ? NPC_LOD_MOBILE : NPC_LOD
    );
    applySoldierLod(visual, initialTier);
    visual.root.visible = initialTier !== 'cull';

    this.game.visuals.set(id, visual);
    this.game.scene.add(visual.root);
    this.game.actors.push(actor);

    const npc: OpenWorldNpc = {
      actor,
      identity,
      role,
      wardrobe,
      guardBuildingId: opts?.guardBuildingId,
      vendorBuildingId: opts?.vendorBuildingId,
      guardPost: opts?.vendorBuildingId ? { x: pos.x, z: pos.z } : (opts?.guardBuildingId ? { x: pos.x, z: pos.z } : undefined),
      posture: 'calm',
      district,
      aggro: 0,
      recruited: false,
      talkedAt: -99,
      path: [],
      waypoint: 0,
      goal: null,
      pathGoal: null,
      routine: null,
      nextThink: this.game.time + this.rand() * 0.25,
      nextPath: 0,
      target: null,
      burstLeft: 3,
      burstPause: 0,
      strafe: 1,
      strafeUntil: 0,
      warnedAt: -99,
      greetedAt: -99,
      alertedUntil: -99,
      tacticalGoalUntil: 0,
      vy: 0,
      grounded: true,
      stuckTime: 0,
      lastX: pos.x,
      lastZ: pos.z,
      progressAnchorX: pos.x,
      progressAnchorZ: pos.z,
      progressTimer: 0,
      provokedUntil: -99,
      panicUntil: -99,
      barkedAt: -99,
      provocation: createProvocationMemory(),
      ambientSkirmish: false,
    };
    this.npcs.set(id, npc);
    return npc;
  }

  /** Retire un PNJ de la scène, de la carte et de la liste des acteurs. */
  private removeNpc(id: number): void {
    const npc = this.npcs.get(id);
    if (!npc) return;
    this.usedNames.delete(npc.identity.id);
    const v = this.game.visuals.get(id);
    if (v) {
      this.game.scene.remove(v.root);
      disposeModel(v.root);
      this.game.visuals.delete(id);
    }
    this.npcs.delete(id);
    pruneInterpolationActor(this.game, id);
    const idx = this.game.actors.indexOf(npc.actor);
    if (idx >= 0) this.game.actors.splice(idx, 1);
  }

  /**
   * Une seule escarmouche PNJ-PNJ à la fois, au plus une toutes les 5 min,
   * à plus de 80 m et hors du cône de vision. Elle se dissipe si le joueur
   * approche à moins de 50 m.
   */
  private stepAmbientSkirmish(): void {
    const now = this.game.time;
    const p = this.game.player;
    const active = this.ambientSkirmish;
    if (active) {
      if (now >= active.until || !p.alive || distance(p, active.center) < 50) {
        for (const id of active.ids) this.removeNpc(id);
        this.ambientSkirmish = null;
      }
      return;
    }
    if (now < this.nextAmbientSkirmish || this.director.active) return;
    if (!p.alive || DISTRICTS[this.currentDistrict].dangerLevel < 2) return;
    const angle = this.rand() * Math.PI * 2;
    const radius = 90 + this.rand() * 45;
    const center = {
      x: clamp(p.x + Math.cos(angle) * radius, -BLACKOWL_HALF + 20, BLACKOWL_HALF - 20),
      z: clamp(p.z + Math.sin(angle) * radius, -BLACKOWL_HALF + 20, BLACKOWL_HALF - 20),
    };
    if (isInHarborWater(center.x, center.z, 3)) return;
    const ids: number[] = [];
    const spawnSide = (role: NpcRole) => {
      for (let attempt = 0; attempt < 8; attempt++) {
        const a = this.rand() * Math.PI * 2;
        const r = 2 + this.rand() * 7;
        const pos = { x: center.x + Math.cos(a) * r, z: center.z + Math.sin(a) * r };
        if (circleBlocked(pos, 0.65, this.city.map.props)) continue;
        const npc = this.spawnNpc(role, districtAt(pos.x, pos.z), pos);
        if (!npc) continue;
        npc.ambientSkirmish = true;
        npc.provokedUntil = -99;
        npc.aggro = 0.9;
        npc.posture = role === 'enemy' ? 'hostile' : 'defending';
        npc.alertedUntil = now + 45;
        npc.target = null;
        ids.push(npc.actor.id);
        return;
      }
    };
    for (let i = 0; i < 3; i++) spawnSide('enemy');
    for (let i = 0; i < 3; i++) spawnSide('defender');
    this.nextAmbientSkirmish = now + 300;
    if (ids.length >= 2) {
      this.ambientSkirmish = { ids, center, until: now + 45 };
      if (now - this.lastNoticeAt > 8) {
        this.lastNoticeAt = now;
        this.game.hooks.event('notice', {
          text: `Tirs lointains signalés dans ${DISTRICTS[this.currentDistrict].short} : une escarmouche oppose deux groupes.`,
        });
      }
    } else {
      for (const id of ids) this.removeNpc(id);
    }
  }

  private stepNpcs(dt: number): void {
    const p = this.game.player;
    const now = this.game.time;
    const shootoutActive = this.director.active !== null;
    const playerFiredRecently = now - this.lastPlayerShot < 4.5;
    const recentlyWonShootout = now - this.lastShootoutWonAt < 10;
    const diff = this.difficulty;
    const movingBodies = this.movingBodiesBuf;
    movingBodies.length = 0;
    const vBodies = this.vehicles.movingBodies();
    const tBodies = this.trams.movingBodies();
    for (let i = 0; i < vBodies.length; i++) movingBodies.push(vBodies[i]);
    for (let i = 0; i < tBodies.length; i++) movingBodies.push(tBodies[i]);

    const playerTramBoxes = this.trams.getPlayerUnitColliders();
    // Reconstruit les colliders dynamiques UNE fois par pas dans un tampon réutilisé.
    const baseDynProps = this.game.dynamicCollisionBoxes();
    let dynProps: Box[];
    if (playerTramBoxes.length > 0) {
      dynProps = this.dynPropsBuf;
      dynProps.length = 0;
      for (let i = 0; i < baseDynProps.length; i++) dynProps.push(baseDynProps[i]);
      for (let i = 0; i < playerTramBoxes.length; i++) dynProps.push(playerTramBoxes[i]);
    } else {
      dynProps = baseDynProps;
    }

    this.actorGrid.rebuild(this.game.actors);

    const lookX = -Math.sin(p.yaw);
    const lookZ = -Math.cos(p.yaw);

    // Vue synthétique des pairs (pool sans allocation) pour les discussions sociales inter-PNJ
    const peers = this.npcPeersBuf;
    peers.length = 0;
    let peerIdx = 0;
    for (const n of this.npcs.values()) {
      if (!n.actor.alive) continue;
      let peer = this.npcPeerPool[peerIdx];
      const busy = n.posture !== 'calm' || n.routine?.activity === 'social_chat';
      if (!peer) {
        peer = { id: n.actor.id, x: n.actor.x, z: n.actor.z, role: n.role, busy };
        this.npcPeerPool[peerIdx] = peer;
      } else {
        peer.id = n.actor.id;
        peer.x = n.actor.x;
        peer.z = n.actor.z;
        peer.role = n.role;
        peer.busy = busy;
      }
      peerIdx++;
      peers.push(peer);
    }

    // Positions déjà réservées par les combattants (pool sans allocation)
    const occupiedCombatGoals = this.npcGoalsBuf;
    occupiedCombatGoals.length = 0;
    let goalIdx = 0;
    for (const n of this.npcs.values()) {
      if (!n.actor.alive || n.role === 'citizen') continue;
      if (
        n.posture === 'hostile' ||
        n.posture === 'flanking' ||
        n.posture === 'taking_cover' ||
        n.posture === 'defending'
      ) {
        if (n.goal) {
          occupiedCombatGoals.push(n.goal);
        } else {
          let fallback = this.npcGoalPool[goalIdx];
          if (!fallback) {
            fallback = { x: n.actor.x, z: n.actor.z };
            this.npcGoalPool[goalIdx] = fallback;
          } else {
            fallback.x = n.actor.x;
            fallback.z = n.actor.z;
          }
          goalIdx++;
          occupiedCombatGoals.push(fallback);
        }
      }
    }

    const cheerFocus = this.minigames.cheeringFocus(now);

    for (const npc of this.npcs.values()) {
      const a = npc.actor;
      if (!a.alive) {
        a.respawnTime -= dt;
        if (!npc.bodyFadeTriggered && a.respawnTime <= 1.65) {
          npc.bodyFadeTriggered = true;
          this.game.effects.bodyFade({ x: a.x, y: a.y, z: a.z });
        }
        continue;
      }

      if (this.activeDialogue?.npcId === a.id) {
        a.vx = 0;
        a.vz = 0;
        continue;
      }

      const dPlayer = distance(a, p);
      const visEntry = this.game.visuals.get(a.id);
      const lodTier = visEntry?.lod;
      const inActiveCombat =
        Boolean(npc.target?.alive) ||
        now < npc.provokedUntil ||
        npc.posture === 'hostile' ||
        npc.posture === 'flanking' ||
        npc.posture === 'taking_cover' ||
        npc.posture === 'defending' ||
        npc.posture === 'fleeing' ||
        Boolean(this.director.active?.targetIds.includes(a.id));

      // Cadence 120 Hz stricte sous 58 m et en combat actif ; au-delà de 58 m,
      // abaissement à 60 Hz (58-170 m) puis 30 Hz (LOD far/cull ou >= 170 m).
      let simDt = dt;
      if (dPlayer >= 58 && !inActiveCombat) {
        const targetStep = lodTier === 'far' || lodTier === 'cull' || dPlayer >= 170 ? 1 / 30 : 1 / 60;
        npc.simAccum = (npc.simAccum ?? 0) + dt;
        if (npc.simAccum + 1e-6 < targetStep) continue;
        simDt = Math.min(0.05, npc.simAccum);
        npc.simAccum = 0;
      } else {
        npc.simAccum = 0;
      }

      a.shotAge += simDt;
      a.fireTime = Math.max(0, a.fireTime - simDt);
      a.protectedTime = Math.max(0, a.protectedTime - simDt);
      npc.burstPause = Math.max(0, npc.burstPause - simDt);
      if (a.reloadTime > 0) {
        a.reloadTime = Math.max(0, a.reloadTime - simDt);
        if (a.reloadTime === 0) a.ammo = a.weapon.mag;
      }
      if (a.ammo <= 0 && a.reloadTime <= 0) a.reloadTime = a.weapon.reload;

      const thinkInterval = dPlayer < 85 ? 0.16 : 0.55;

      if (now >= npc.nextThink) {
        npc.nextThink = now + thinkInterval + this.rand() * 0.08;
        const distSpec = DISTRICTS[districtAt(a.x, a.z)];
        const eyeA = this.eyeABuf;
        eyeA.x = a.x;
        eyeA.y = a.y + 1.55;
        eyeA.z = a.z;
        const eyeP = this.eyePBuf;
        eyeP.x = p.x;
        eyeP.y = p.y + 1.55;
        eyeP.z = p.z;
        const sightRange = npc.role === 'enemy' ? 58 * diff.sightMult : 58;
        // Règle absolue transports : lorsque le joueur conduit un tramway ou un bus, AUCUN ennemi ne détecte,
        // ne provoque ni n'attaque le véhicule ou le conducteur.
        const tramDriverProtected = (this.trams.isPlayerDriving || this.metro.isPlayerDriving || this.buses.isPlayerDriving) && npc.role === 'enemy';
        const canSeeP = !tramDriverProtected && dPlayer < sightRange && visible(eyeA, eyeP, this.city.map.props);
        const toNpcX = (a.x - p.x) / Math.max(0.1, dPlayer);
        const toNpcZ = (a.z - p.z) / Math.max(0.1, dPlayer);
        // Viser réellement : le simple fait d'être à moins de 16 m ne suffit plus.
        const playerAimingAtNpc = !tramDriverProtected && this.game.aimDown && canSeeP && toNpcX * lookX + toNpcZ * lookZ > 0.94;
        const damagedByPlayer = !tramDriverProtected && now - (a.damageFrom.get(p.id) ?? -99) < 8;
        const eventTarget = !tramDriverProtected && (this.director.active?.targetIds.includes(a.id) ?? false);
        let playerThreat = !tramDriverProtected && (!npc.ambientSkirmish || now < npc.provokedUntil);

        // La visée doit être tenue 1,5 s à moins de 22 m pour provoquer.
        tickProvocation(npc.provocation, now, dPlayer, thinkInterval);
        const aimedTooLong = !tramDriverProtected && noteAim(npc.provocation, now, thinkInterval, dPlayer, playerAimingAtNpc);
        if (damagedByPlayer) noteDamage(npc.provocation, now);
        if (playerFiredRecently && !tramDriverProtected) noteShot(npc.provocation, now, dPlayer, canSeeP);
        const firedClose = !tramDriverProtected && playerFiredRecently && dPlayer < 25 && canSeeP;
        const playerProvoked = !tramDriverProtected && isProvoked(npc.provocation, now, dPlayer);
        const provoked = !tramDriverProtected && (damagedByPlayer || aimedTooLong || firedClose || playerProvoked || now < npc.provokedUntil);
        if (provoked) npc.provokedUntil = Math.max(npc.provokedUntil, now + 12);
        if (provoked || eventTarget) playerThreat = true;
        if (tramDriverProtected && npc.target === p) npc.target = null;

        let nearbyHostiles = 0;
        let nearestEnemy: Actor | null = null;
        let nearestEnemyD = 54;
        let nearbyOpponents = 0;
        let nearestOpponent: Actor | null = canSeeP && p.alive && playerThreat ? p : null;
        let nearestOpponentD = canSeeP && p.alive && playerThreat ? dPlayer : 54;

        if (npc.role === 'enemy') {
          if (canSeeP && p.alive && playerThreat) nearbyOpponents++;
          for (const other of this.npcs.values()) {
            if (!other.actor.alive || other.role === 'enemy' || other.role === 'citizen') continue;
            const d = distance(a, other.actor);
            if (d < 54) {
              this.eyeOtherBuf.x = other.actor.x;
              this.eyeOtherBuf.y = other.actor.y + 1.5;
              this.eyeOtherBuf.z = other.actor.z;
              if (visible(eyeA, this.eyeOtherBuf, this.city.map.props)) {
                nearbyOpponents++;
                if (d < nearestOpponentD) {
                  nearestOpponentD = d;
                  nearestOpponent = other.actor;
                }
              }
            }
          }
        } else {
          for (const other of this.npcs.values()) {
            if (!other.actor.alive || other.role !== 'enemy') continue;
            const otherCombat =
              other.posture === 'hostile' || other.posture === 'flanking' || other.posture === 'taking_cover';
            if (!otherCombat) continue;
            const d = distance(a, other.actor);
            if (d < 54) {
              nearbyHostiles++;
              this.eyeOtherBuf.x = other.actor.x;
              this.eyeOtherBuf.y = other.actor.y + 1.5;
              this.eyeOtherBuf.z = other.actor.z;
              if (
                d < nearestEnemyD &&
                visible(eyeA, this.eyeOtherBuf, this.city.map.props)
              ) {
                nearestEnemyD = d;
                nearestEnemy = other.actor;
              }
            }
          }
        }

        const decision = evaluateNpcDecision({
          role: npc.role,
          currentPosture: npc.posture,
          aggro: npc.aggro,
          distanceToPlayer: dPlayer,
          canSeePlayer: canSeeP,
          playerAimingAtNpc,
          playerFiredRecently,
          damagedByPlayerRecently: damagedByPlayer,
          damagedByEnemyRecently: now - a.lastDamaged < 6 && (a.damageFrom.get(p.id) ?? -99) < a.lastDamaged,
          nearbyHostileCount: nearbyHostiles,
          nearbyOpponentCount: nearbyOpponents,
          shootoutActive,
          districtDanger: distSpec.dangerLevel,
          districtReputation: this.reputation[distSpec.id] ?? 0,
          recruited: npc.recruited,
          dt: thinkInterval,
          hpRatio: a.hp / 100,
          reloading: a.reloadTime > 0,
          recentlyWonShootout,
          alliedAlertNearby: now < npc.alertedUntil,
          provoked: provoked || eventTarget,
          ambientSkirmish: npc.ambientSkirmish,
        });

        npc.aggro = decision.aggro;
        const panicking = npc.role === 'citizen' && now < npc.panicUntil;
        npc.posture = panicking ? 'fleeing' : decision.posture;
        a.crouch = decision.shouldSeekCover;

        if (decision.shouldCallBackup && npc.role === 'enemy' && !npc.ambientSkirmish) {
          this.callRadioBackup(npc);
        }

        if (decision.shouldWarnPlayer && now - npc.warnedAt > 30 && now - this.lastNoticeAt > 4) {
          npc.warnedAt = now;
          this.lastNoticeAt = now;
          this.game.hooks.event('notice', {
            text: `${a.name} vous observe avec méfiance — reculez ou préparez-vous au combat !`,
          });
        }

        // Réaction sociale chaleureuse des citoyens à haute réputation / célébration
        if (
          npc.role === 'citizen' &&
          dPlayer < 7.5 &&
          now - npc.greetedAt > 35 &&
          (decision.socialMood === 'celebrating' || (decision.socialMood === 'friendly' && this.rand() < 0.08))
        ) {
          npc.greetedAt = now;
          this.game.hooks.event('notice', {
            text:
              decision.socialMood === 'celebrating'
                ? `${a.name} vous applaudit : « Bravo ! Le quartier est en sécurité ! »`
                : `${a.name} vous salue : « Merci de veiller sur ${DISTRICTS[this.currentDistrict].short} ! »`,
          });
        }

        // ── Sélection tactique répartie de la cible et du couvert (zéro point unique) ──
        const combatUnit: CombatUnitInput = {
          id: a.id,
          team: a.team === 1 ? 1 : 0,
          x: a.x,
          z: a.z,
          hpRatio: a.hp / 100,
          reloading: a.reloadTime > 0,
        };
        if (npc.role === 'enemy' && (decision.shouldAttackPlayer || decision.shouldAttackEnemies)) {
          npc.routine = null;
          npc.target = nearestOpponent;
          const activeEv = this.director.active;
          const isEventEnemy = Boolean(activeEv?.targetIds.includes(a.id));
          if (isEventEnemy && activeEv?.kind === 'supply_drop' && now >= npc.tacticalGoalUntil) {
            // Sur un largage contesté, un hostile s'approche activement du périmètre de caisse
            const angle = (a.id % 5) * 1.25;
            npc.goal = {
              x: clamp(activeEv.position.x + Math.cos(angle) * 4.2, -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14),
              z: clamp(activeEv.position.z + Math.sin(angle) * 4.2, -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14),
            };
            npc.tacticalGoalUntil = now + 2.4;
          } else if (
            isEventEnemy &&
            activeEv?.kind === 'bounty' &&
            activeEv.bossTargetId &&
            a.id !== activeEv.bossTargetId &&
            now >= npc.tacticalGoalUntil
          ) {
            const bossNpc = this.npcs.get(activeEv.bossTargetId);
            if (bossNpc?.actor.alive && distance(a, bossNpc.actor) > 10) {
              npc.goal = {
                x: bossNpc.actor.x + ((a.id % 2 === 0 ? 1 : -1) * 4.5),
                z: bossNpc.actor.z + 3.2,
              };
              npc.tacticalGoalUntil = now + 2.2;
            }
          } else {
            const threatAnchor = nearestOpponent ?? (p.alive ? p : null);
            if (threatAnchor && now >= npc.tacticalGoalUntil) {
              const picked = pickDistributedCombatGoal(
                combatUnit,
                threatAnchor,
                this.city.map.props,
                occupiedCombatGoals
              );
              npc.goal = picked.goal;
              npc.tacticalGoalUntil = now + 2.6 + (a.id % 3) * 0.35;
            }
          }
        } else if (decision.shouldAttackPlayer && p.alive) {
          // Défenseur provoqué par un tir direct du joueur
          npc.routine = null;
          const vis = this.game.visuals.get(a.id);
          if (vis) vis.weapon.visible = true;
          npc.target = canSeeP ? p : null;
          if (now >= npc.tacticalGoalUntil) {
            const picked = pickDistributedCombatGoal(combatUnit, p, this.city.map.props, occupiedCombatGoals);
            npc.goal = picked.goal;
            npc.tacticalGoalUntil = now + 2.4;
          }
        } else if (decision.shouldAttackEnemies) {
          npc.routine = null;
          const vis = this.game.visuals.get(a.id);
          if (vis && npc.role === 'defender') vis.weapon.visible = true;
          npc.target = nearestEnemy;
          const activeEv = this.director.active;
          const isMedic = npc.role === 'defender' && (npc.wardrobe === 'rescue_agent' || npc.wardrobe === 'medic');
          if (isMedic && activeEv?.kind === 'protect_citizens' && now >= npc.tacticalGoalUntil) {
            const vip = activeEv.protectedIds
              .map((pid) => this.npcs.get(pid))
              .find((c) => c && c.actor.alive && c.actor.hp < 95);
            if (vip) {
              if (distance(a, vip.actor) < 4.5) {
                vip.actor.hp = Math.min(100, vip.actor.hp + 25);
              }
              npc.goal = { x: vip.actor.x + 1.5, z: vip.actor.z + 1.5 };
              npc.tacticalGoalUntil = now + 2.0;
            }
          }
          if ((!isMedic || !npc.goal) && nearestEnemy && now >= npc.tacticalGoalUntil) {
            const picked = pickDistributedCombatGoal(
              combatUnit,
              nearestEnemy,
              this.city.map.props,
              occupiedCombatGoals
            );
            npc.goal = picked.goal;
            npc.tacticalGoalUntil = now + 2.4 + (a.id % 3) * 0.3;
          } else if (!nearestEnemy && now >= npc.tacticalGoalUntil) {
            // Sans vue directe sur un ennemi, manœuvre autour du dernier hostile actif ou patrouille en éventail
            let closestThreat: Actor | null = null;
            let bestTd = 95;
            for (const other of this.npcs.values()) {
              if (!other.actor.alive || other.role !== 'enemy') continue;
              const d = distance(a, other.actor);
              if (d < bestTd) {
                bestTd = d;
                closestThreat = other.actor;
              }
            }
            if (closestThreat) {
              const picked = pickDistributedCombatGoal(
                combatUnit,
                closestThreat,
                this.city.map.props,
                occupiedCombatGoals
              );
              npc.goal = picked.goal;
              npc.tacticalGoalUntil = now + 2.8;
            }
          }
        } else if (decision.shouldShelter || decision.shouldFlee || panicking) {
          npc.routine = null;
          npc.target = null;
          if (npc.protectEventId && this.director.active?.id === npc.protectEventId) {
            let guard: OpenWorldNpc | undefined;
            for (const d of this.npcs.values()) {
              if (d.actor.alive && d.role === 'defender' && distance(d.actor, a) < 34) {
                guard = d;
                break;
              }
            }
            npc.goal = guard ? { x: guard.actor.x, z: guard.actor.z } : findNearestShelter(a, this.city.buildings, 95, a.id, (x, z) => circleBlocked({ x, z }, 0.4, this.city.map.props, a.y, 1.63));
          } else {
            const shelter = findNearestShelter(a, this.city.buildings, 95, a.id, (x, z) => circleBlocked({ x, z }, 0.4, this.city.map.props, a.y, 1.63));
            if (shelter) {
              npc.goal = shelter;
            } else {
              const awayX = a.x - p.x;
              const awayZ = a.z - p.z;
              const len = Math.max(1, Math.hypot(awayX, awayZ));
              npc.goal = {
                x: clamp(a.x + (awayX / len) * 34, -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14),
                z: clamp(a.z + (awayZ / len) * 34, -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14),
              };
            }
          }
        } else if (npc.posture === 'celebrating') {
          npc.target = null;
          npc.goal = null;
          a.yaw = Math.atan2(-(p.x - a.x), -(p.z - a.z));
        } else if (npc.role === 'citizen' && cheerFocus && distance(a, cheerFocus) < 22) {
          npc.target = null;
          npc.goal = null;
          a.yaw = Math.atan2(-(cheerFocus.x - a.x), -(cheerFocus.z - a.z));
        } else if (npc.posture === 'following') {
          npc.routine = null;
          npc.target = null;
          if (dPlayer > 11.5) {
            npc.goal = {
              x: p.x + Math.cos(a.id * 1.4) * 7.2,
              z: p.z + Math.sin(a.id * 1.4) * 7.2,
            };
          } else {
            npc.goal = null;
          }
        } else if (npc.guardPost) {
          // Agent de sécurité posté à l'entrée de son bâtiment : reste en faction et observe la rue
          npc.target = null;
          npc.routine = null;
          if (distance(a, npc.guardPost) > 1.8) {
            npc.goal = npc.guardPost;
          } else {
            npc.goal = null;
            npc.path = [];
            npc.pathGoal = null;
            // S'oriente vers le joueur s'il approche, sinon surveille l'avenue (+Z -> yaw = Math.PI)
            const targetYaw = dPlayer < 6.5 ? Math.atan2(-(p.x - a.x), -(p.z - a.z)) : Math.PI;
            a.yaw += angleDiff(targetYaw, a.yaw) * Math.min(1, simDt * 3.5);
          }
        } else {
          // ── Vie quotidienne réaliste via `npc-routines.ts` ──
          npc.target = null;
          if (!npc.routine) {
            npc.routine = pickNextRoutine(npc.role, a.id, a, this.city, this.rand, peers, npc.wardrobe, realTimeHours());
            npc.goal = npc.routine.goal;
          } else if (!npc.routine.arrived && distance(a, npc.routine.goal) < 2.2) {
            if (npc.routine.approachGoal) {
              // Étape 2 : une fois arrivé à la devanture, entre dans le bâtiment
              npc.routine.goal = npc.routine.approachGoal;
              npc.routine.approachGoal = undefined;
              npc.goal = npc.routine.goal;
            } else {
              npc.routine.arrived = true;
              npc.routine.pauseUntil = now + npc.routine.pauseDuration;
              npc.goal = null;
              npc.path = [];
              npc.pathGoal = null;
            }
          } else if (npc.routine.arrived && now >= npc.routine.pauseUntil) {
            npc.routine = pickNextRoutine(npc.role, a.id, a, this.city, this.rand, peers, npc.wardrobe, realTimeHours());
            npc.goal = npc.routine.goal;
          }
          const vis = this.game.visuals.get(a.id);
          if (vis) {
            vis.carryingParcel = npc.routine?.activity === 'deliver_parcel' && !npc.routine.arrived;
          }
        }
      }

      // Pathfinding macro stable : recalculé UNIQUEMENT si la destination change,
      // si le chemin est vide, ou en combat actif (plus de reset waypoint=0 toutes les 1,3 s)
      const goalChanged =
        !!npc.goal && (!npc.pathGoal || distance(npc.goal, npc.pathGoal) > 2.4);
      const inCombatMove =
        npc.posture === 'hostile' ||
        npc.posture === 'flanking' ||
        npc.posture === 'taking_cover' ||
        npc.posture === 'defending';
      if (npc.goal && (goalChanged || npc.path.length === 0 || (inCombatMove && now >= npc.nextPath))) {
        npc.nextPath = now + (inCombatMove ? 2.2 : 6.0) + this.rand() * 0.8;
        npc.path = this.nav.path(a, npc.goal, this.city.map.props);
        npc.waypoint = 0;
        npc.pathGoal = { x: npc.goal.x, z: npc.goal.z };
      }

      const nearCols = combineCollisionBoxes(this.city.map.props, dynProps, a, 12, this.nearColsBuf);
      let mx = 0;
      let mz = 0;
      if (npc.goal && npc.path.length) {
        let wp = npc.path[npc.waypoint];
        while (wp && distance(a, wp) < 2.1) {
          npc.waypoint++;
          wp = npc.path[npc.waypoint];
        }
        if (wp) {
          const wpNext = npc.path[npc.waypoint + 1];
          const d = Math.max(0.1, distance(a, wp));
          let aimX = wp.x;
          let aimZ = wp.z;
          // Lissage d'anticipation uniquement si le raccourci ne coupe aucun arbre, sapin ou poteau d'angle
          if (wpNext && d < 3.4) {
            const blend = Math.max(0, Math.min(0.5, (3.4 - d) / 3.4));
            const candX = wp.x + (wpNext.x - wp.x) * blend;
            const candZ = wp.z + (wpNext.z - wp.z) * blend;
            this.probeBufB.x = (a.x + candX) * 0.5;
            this.probeBufB.z = (a.z + candZ) * 0.5;
            this.probeBufC.x = candX;
            this.probeBufC.z = candZ;
            if (
              !circleBlocked(this.probeBufB, 0.44, nearCols, a.y, 1.63) &&
              !circleBlocked(this.probeBufC, 0.44, nearCols, a.y, 1.63)
            ) {
              aimX = candX;
              aimZ = candZ;
            }
          }
          const dAim = Math.max(0.1, Math.hypot(aimX - a.x, aimZ - a.z));
          mx = (aimX - a.x) / dAim;
          mz = (aimZ - a.z) / dAim;
        }
      }

      const probeBlocked = (ox: number, oz: number, r = 0.44) => {
        this.probeBufB.x = ox;
        this.probeBufB.z = oz;
        return circleBlocked(this.probeBufB, r, nearCols, a.y, 1.63);
      };

      if (
        Math.hypot(mx, mz) > 0.1 &&
        (probeBlocked(a.x + mx * 1.0, a.z + mz * 1.0) ||
          probeBlocked(a.x + mx * 1.9, a.z + mz * 1.9) ||
          probeBlocked(a.x + mx * 2.8, a.z + mz * 2.8))
      ) {
        // Évitement multi-rayons en éventail (11 directions, 3 sondes) : anticipe
        // les obstacles plus tôt et trouve une issue plus douce qu'un simple recul.
        const baseAng = Math.atan2(mz, mx);
        const preferredSign = a.id % 2 === 0 ? 1 : -1;
        const offsets = preferredSign > 0 ? this.fanEven : this.fanOdd;
        let foundDir = false;
        for (let oi = 0; oi < offsets.length; oi++) {
          const ang = baseAng + offsets[oi];
          const cx = Math.cos(ang);
          const cz = Math.sin(ang);
          if (
            !probeBlocked(a.x + cx * 1.0, a.z + cz * 1.0, 0.43) &&
            !probeBlocked(a.x + cx * 1.9, a.z + cz * 1.9, 0.42) &&
            !probeBlocked(a.x + cx * 2.7, a.z + cz * 2.7, 0.42)
          ) {
            mx = cx;
            mz = cz;
            foundDir = true;
            break;
          }
        }
        if (!foundDir) {
          // Recul latéral d'urgence si coincé dans une alcôve de végétation/trottoir
          const rmx = mx;
          mx = -mx * 0.5 - mz * preferredSign * 0.85;
          mz = -mz * 0.5 + rmx * preferredSign * 0.85;
        }
      }
      if (npc.target && npc.target.alive) {
        const t = npc.target;
        const dx = t.x - a.x;
        const dz = t.z - a.z;
        const dy = t.y + 1.45 - (a.y + 1.55);
        const d = Math.hypot(dx, dz);
        const desired = Math.atan2(-dx, -dz);
        const turnRate = npc.role === 'enemy' ? 8.5 / diff.reactionMult : 8.5;
        a.yaw += angleDiff(desired, a.yaw) * Math.min(1, simDt * turnRate);
        a.pitch = Math.atan2(dy, Math.max(1, d));

        if (d < 20 && npc.posture !== 'taking_cover') {
          if (now > npc.strafeUntil) {
            npc.strafe = this.rand() > 0.5 ? 1 : -1;
            npc.strafeUntil = now + 1.1 + this.rand();
          }
          const sx = (dz / Math.max(1, d)) * npc.strafe;
          const sz = (-dx / Math.max(1, d)) * npc.strafe;
          this.probeBufB.x = a.x + sx * 1.25;
          this.probeBufB.z = a.z + sz * 1.25;
          if (circleBlocked(this.probeBufB, 0.44, nearCols, a.y, 1.55)) {
            npc.strafe = (npc.strafe * -1) as 1 | -1;
            npc.strafeUntil = now + 0.9;
          }
          mx = (dz / Math.max(1, d)) * npc.strafe * 0.68;
          mz = (-dx / Math.max(1, d)) * npc.strafe * 0.68;
        }

        const eyeSelf = this.eyeABuf;
        eyeSelf.x = a.x;
        eyeSelf.y = a.y + 1.55;
        eyeSelf.z = a.z;
        const eyeTgt = this.eyeOtherBuf;
        eyeTgt.x = t.x;
        eyeTgt.y = t.y + 1.45;
        eyeTgt.z = t.z;

        if (
          npc.burstPause <= 0 &&
          a.fireTime <= 0 &&
          a.reloadTime <= 0 &&
          a.ammo > 0 &&
          d < (npc.role === 'enemy' ? 54 * diff.sightMult : 54) &&
          Math.abs(angleDiff(desired, a.yaw)) < 0.22 &&
          visible(eyeSelf, eyeTgt, this.city.map.props, dynProps) &&
          !friendlyInLine(a, t, this.game.actors)
        ) {
          const acc = npc.role === 'enemy' ? 0.052 * diff.enemySpreadMult : 0.04;
          const tx = dx + (this.rand() - 0.5) * acc * d;
          const tz = dz + (this.rand() - 0.5) * acc * d;
          const ty = dy + (this.rand() - 0.5) * acc * d * 0.4;
          const len = Math.max(0.01, Math.hypot(tx, ty, tz));
          this.game.shoot(a, { x: tx / len, y: ty / len, z: tz / len });
          a.fireTime = a.weapon.fireInterval * 1.6;
          if (--npc.burstLeft <= 0) {
            npc.burstLeft = a.weapon.automatic ? 3 : 1;
            npc.burstPause = (0.42 + this.rand() * 0.35) * (npc.role === 'enemy' ? diff.reactionMult : 1);
          }
        }
      } else if (Math.hypot(mx, mz) > 0.1) {
        a.yaw += angleDiff(Math.atan2(-mx, -mz), a.yaw) * Math.min(1, simDt * 5.2);
        a.pitch = 0;
      } else if (npc.routine?.arrived && npc.routine.lookAt) {
        // Regarde la vitrine, le comptoir, la fontaine ou l'interlocuteur pendant la pause
        const desired = Math.atan2(-(npc.routine.lookAt.x - a.x), -(npc.routine.lookAt.z - a.z));
        a.yaw += angleDiff(desired, a.yaw) * Math.min(1, simDt * 3.5);
        a.pitch = 0;
      }

      // Esquive des véhicules lancés vers le PNJ (le conducteur a moins de 2 s pour freiner).
      for (let bi = 0; bi < movingBodies.length; bi++) {
        const body = movingBodies[bi];
        const dodge = vehicleDodge(a.x, a.z, body);
        if (!dodge) continue;
        mx = mx * (1 - dodge.urgency) + dodge.x * 2.4 * dodge.urgency;
        mz = mz * (1 - dodge.urgency) + dodge.z * 2.4 * dodge.urgency;
        if (npc.role === 'citizen') npc.panicUntil = Math.max(npc.panicUntil, now + panicDuration('near_miss', 0));
        if (dodge.urgency > 0.6 && now - npc.barkedAt > 8) this.bark(npc, 'near_miss');
      }

      // Séparation ferme entre acteurs proches via la grille spatiale 8 m (O(1) au lieu de O(N))
      const nearbyActors = this.actorGrid.query(a.x, a.z, 2.6, this.nearbyActorsBuf);
      for (let i = 0; i < nearbyActors.length; i++) {
        const other = nearbyActors[i];
        if (other === a || !other.alive || Math.abs(other.y - a.y) > 1.4) continue;
        const dOther = distance(a, other);
        if (dOther < 1.35 && dOther > 0.02) {
          const push = ((1.35 - dOther) / 1.35) * 1.4;
          mx += ((a.x - other.x) / dOther) * push;
          mz += ((a.z - other.z) / dOther) * push;
        }
      }

      if (Math.hypot(mx, mz) > 0.05) {
        const steering = steerCrowd(a, mx, mz, nearbyActors);
        mx = steering.x;
        mz = steering.z;
      }

      const speed =
        npc.posture === 'fleeing' || npc.posture === 'sheltering'
          ? 5.8
          : npc.posture === 'taking_cover' || npc.posture === 'flanking'
            ? 4.4
            : npc.posture === 'hostile' || npc.posture === 'defending'
              ? 3.9
              : npc.posture === 'following'
                ? 4.7
                : 2.15 + (a.id % 5) * 0.16;

      const len = Math.max(1, Math.hypot(mx, mz));
      const actorH = a.crouch ? 1.02 : 1.63;
      const moved = moveCharacter(
        a,
        (mx / len) * speed * simDt,
        (mz / len) * speed * simDt,
        0.4,
        nearCols,
        this.city.map.width,
        this.city.map.depth,
        actorH,
        npc.grounded,
        nearbyActors,
        a,
        0.38,
        terrainHeightAt
      );
      const sep = resolveActorSeparation(
        moved,
        nearbyActors,
        a,
        nearCols,
        this.city.map.width,
        this.city.map.depth,
        0.4,
        0.38,
        actorH
      );
      // Garde-fou anti-incrustation : si le PNJ se retrouve dans un banc, une jardinière
      // ou tout autre objet du décor, l'expulse proprement vers le point libre le plus proche.
      const unstuckRaw = unstickActorFromProps(
        sep,
        0.38,
        nearCols,
        this.city.map.width,
        this.city.map.depth,
        actorH,
        (x, z) => isInHarborWater(x, z, 0.8) || waterLevelAt(x, z) !== null
      );
      // Garde-fou physique spécifique tramways (empêche tout PNJ de traverser ou s'incruster dans une rame)
      const tramPush = this.trams.pushActorOutOfTrams(unstuckRaw, 0.46);
      const unstuck = tramPush.pushed
        ? { x: clamp(tramPush.x, -BLACKOWL_HALF + 6, BLACKOWL_HALF - 6), y: unstuckRaw.y, z: clamp(tramPush.z, -BLACKOWL_HALF + 6, BLACKOWL_HALF - 6) }
        : unstuckRaw;
      if (tramPush.pushed) {
        npc.path = [];
        npc.waypoint = 0;
      }
      // Garde-fou bassin maritime Port-Aigue / Lac / Ruisseau + intégration verticale sur relief 3D
      if (!isInHarborWater(unstuck.x, unstuck.z, 0.5) && waterLevelAt(unstuck.x, unstuck.z) === null) {
        const vert = verticalStep(
          { x: unstuck.x, y: a.y, z: unstuck.z },
          npc.vy,
          npc.grounded,
          simDt,
          nearCols,
          actorH,
          terrainHeightAt
        );
        npc.vy = vert.velocity;
        npc.grounded = vert.grounded;
        a.vx = (unstuck.x - a.x) / Math.max(0.0001, simDt);
        a.vz = (unstuck.z - a.z) / Math.max(0.0001, simDt);
        a.x = unstuck.x;
        a.y = vert.y;
        a.z = unstuck.z;
      } else {
        a.vx = 0;
        a.vz = 0;
      }

      // Détection et déblocage actif : surveille à la fois l'arrêt immédiat ET la progression nette sur 1,4 s
      // (empêche les PNJ d'osciller indéfiniment contre un sapin ou une bordure de trottoir).
      const stepDist = Math.hypot(a.x - npc.lastX, a.z - npc.lastZ);
      npc.lastX = a.x;
      npc.lastZ = a.z;
      const shouldProgress = !!npc.goal && distance(a, npc.goal) > 2.4 && npc.posture !== 'taking_cover';
      if (shouldProgress) {
        npc.progressTimer += simDt;
        const netMoved = Math.hypot(a.x - npc.progressAnchorX, a.z - npc.progressAnchorZ);
        if (netMoved >= 1.1) {
          npc.progressAnchorX = a.x;
          npc.progressAnchorZ = a.z;
          npc.progressTimer = 0;
          npc.stuckTime = 0;
        } else if (stepDist < 0.28 * simDt) {
          npc.stuckTime += simDt;
        }
        if (npc.stuckTime > 1.0 || (npc.progressTimer > 1.45 && netMoved < 0.65)) {
          const freed = unstickActorFromProps(
            a,
            0.48,
            nearCols,
            this.city.map.width,
            this.city.map.depth,
            actorH,
            (x, z) => isInHarborWater(x, z, 0.8) || waterLevelAt(x, z) !== null
          );
          a.x = freed.x;
          a.z = freed.z;
          // Réplanification plutôt que téléportation : on force un recalcul A* complet
          // vers le but (le déblocage physique ci-dessus a déjà expulsé le PNJ).
          npc.progressAnchorX = a.x;
          npc.progressAnchorZ = a.z;
          npc.progressTimer = 0;
          npc.stuckTime = 0;
          npc.pathGoal = null;
          npc.nextPath = 0;
          if (npc.path.length > npc.waypoint + 1) {
            npc.waypoint++;
          } else if (npc.goal) {
            // Laisse la boucle de décision recalculer un chemin vers le but.
            npc.path = [];
          } else {
            npc.path = [];
            npc.pathGoal = null;
            npc.routine = null;
            npc.nextThink = 0;
          }
        }
      } else {
        npc.stuckTime = 0;
        npc.progressTimer = 0;
        npc.progressAnchorX = a.x;
        npc.progressAnchorZ = a.z;
      }

      if (a.hp < 100 && now - a.lastDamaged > 8) {
        a.hp = Math.min(100, a.hp + simDt * 8);
      }
    }
  }

  snapshot(): BlackWorldSnapshot {
    const dSpec = DISTRICTS[this.currentDistrict];
    const minigameSnap = this.minigames.hudSnapshot();
    const counts = { citizens: 0, defenders: 0, allies: 0, enemies: 0 };
    const npcs: BlackWorldSnapshot['npcs'] = [];
    for (const npc of this.npcs.values()) {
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
      this.alertScore >= 7 ? 3 : this.alertScore >= 3.5 ? 2 : this.alertScore >= 1.2 ? 1 : 0;
    const phaseLabel: WorldPhase = this.game.world.openWorld?.phaseLabel() ?? 'JOUR';
    return {
      district: this.currentDistrict,
      districtName: dSpec.name,
      districtTagline: dSpec.tagline,
      districtAccent: dSpec.accentHex,
      dangerLevel: dSpec.dangerLevel,
      alertLevel,
      timePhaseLabel: phaseLabel,
      gpsTarget: this.gpsTarget,
      homePos: { x: PLAYER_HOUSE_LOT.drivewayDelivery.x, z: PLAYER_HOUSE_LOT.drivewayDelivery.z },
      homeRoute: this.cachedHomeRoute,
      showHomeRoute: this.game.settings.showHomeRoute !== false,
      reputation: this.reputation[this.currentDistrict] ?? 0,
      activeBuilding: this.activeBuilding
        ? {
            id: this.activeBuilding.id,
            name: this.activeBuilding.name,
            archetypeLabel:
              this.activeBuilding.id === PLAYER_HOUSE_ID && this.currentHouseRoom
                ? `VILLA · ${this.currentHouseRoom.label.toUpperCase()}`
                : ARCHETYPE_LABELS[this.activeBuilding.archetype],
          }
        : null,
      prompt: this.currentPrompt,
      dialogue: this.activeDialogue,
      event: this.director.active,
      mission: this.missions.snapshot(this.game.player),
      airTarget: this.airTargetHud
        ? {
            label: this.airTargetHud.label,
            hp: this.airTargetHud.hp,
            maxHp: this.airTargetHud.maxHp,
            retaliating: this.airTargetHud.retaliating,
          }
        : null,
      counts,
      npcs,
      vehicle: this.vehicles.hud(),
      tram: this.metro.isPlayerInMetro ? this.metro.hudSnapshot() : this.trams.hudSnapshot(),
      trams: this.trams.mapTrams(),
      metros: this.metro.mapMetros(),
      bus: this.buses.hudSnapshot(),
      buses: this.buses.mapBuses(),
      truck: this.trucks.hudSnapshot(),
      trucks: this.trucks.mapTrucks(),
      heldParcel: (() => {
        const hp = findParcelById(this.logistics, this.logistics.heldParcelId);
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
      logisticsRoute: [...this.trucks.getActiveGpsRoute()],
      logisticsStops: (this.logistics.activeContract?.parcels ?? [])
        .filter((pkg) => pkg.status !== 'delivered')
        .map((pkg) => ({
          id: pkg.id,
          x: pkg.status === 'rack' || pkg.status === 'ground' ? pkg.worldX : pkg.dropAnchor.x,
          z: pkg.status === 'rack' || pkg.status === 'ground' ? pkg.worldZ : pkg.dropAnchor.z,
          label: pkg.destinationName,
          kind: pkg.kind,
          status: pkg.status,
        })),
      seated: this.seated !== null,
      biomeActivity: this.sleds.activeSledBody
        ? {
            kind: 'sled',
            label: 'DESCENTE EN LUGE',
            detail: `${Math.round(this.sleds.activeSledBody.speed * 3.6)} km/h${
              this.sleds.activeSledBody.activeTrackId
                ? ` · ${this.sleds.activeSledBody.runTime.toFixed(1)} s`
                : ''
            }`,
          }
        : this.sleds.isRiding
          ? { kind: 'chairlift', label: 'TÉLÉSIÈGE ALPIN', detail: 'MONTÉE VERS SOMMET 44 M' }
          : this.watercraft.isRiding
            ? {
                kind: 'watercraft',
                label: this.watercraft.activeCraftName ?? 'NAVIGATION',
                detail: `${Math.round(this.watercraft.activeCraftSpeed * 3.6)} km/h`,
              }
            : this.fish.isFishing
              ? {
                  kind: 'fish',
                  label: 'PÊCHE AU PONTON',
                  detail: this.fish.fishingPhase === 'bite' ? 'ÇA MORD ! [E]' : 'EN ATTENTE…',
                }
              : this.zooAnimals.isRidingTrain
                ? { kind: 'zoo_train', label: 'PETIT TRAIN BIO-ZOO', detail: 'VISITE PANORAMIQUE' }
                : minigameSnap
                  ? {
                      kind: minigameSnap.kind,
                      label: minigameSnap.title,
                      detail: `${minigameSnap.score} PTS · ${minigameSnap.remainingSec} S`,
                    }
                  : null,
      minigame: minigameSnap,
      fishCaught: this.fish.totalCaught,
      bestSledTimes: { ...this.sleds.currentBestTimes },
    };
  }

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
