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

export interface ArcadeChallengeState {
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

export const NPC_CAP_ULTRA = 68;
export const ELITE_UNIT_CAP = 2;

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
