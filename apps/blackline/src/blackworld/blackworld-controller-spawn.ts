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
import { refillReserve } from './blackworld-controller-interact.ts';

export function notePlayerShot(
    self: BlackWorldController,): void {
    self.lastPlayerShot = self.game.time;
    if (self.arcade) {
      // Tir de stand d'arcade : aucune alerte ni témoin (règle 8 : pas de fusillade sans provocation).
      self.registerArcadeShot();
      return;
    }
    self.alertScore = Math.min(10, self.alertScore + 0.65);
    if (self.game.time < self.combatQuietUntil) return;
    if (isPerimeterBiome(self.currentDistrict)) return;
    // Un tir dans le vide ne déclenche pas une fusillade : il faut une cible
    // hostile ou un témoin armé à portée.
    const p = self.game.player;
    const eyeP = { x: p.x, y: p.y + 1.55, z: p.z };
    const witness = [...self.npcs.values()].some((n) => {
      if (!n.actor.alive || n.role === 'citizen') return false;
      if (distance(p, n.actor) > 45) return false;
      return visible(eyeP, { x: n.actor.x, y: n.actor.y + 1.55, z: n.actor.z }, self.city.map.props);
    });
    if (!witness) return;
    const ev = self.director.registerGunfire(p, self.currentDistrict, 0.8);
    if (ev) onEventStarted(self, ev);
  }

export function onActorKilled(
    self: BlackWorldController,victim: Actor, killer: Actor, headshot: boolean): void {
    const npc = self.npcs.get(victim.id);
    if (!npc) return;

    if (npc.role === 'enemy') {
      if (killer.player) self.alertScore = Math.min(10, self.alertScore + 1.4);
      if (killer.player) {
        self.sessionKills++;
        self.game.hooks.event('bw-quest-progress', { mesure: 'eliminations', delta: 1 });
        if (headshot) {
          self.missions.recordHeadshot();
          self.game.hooks.event('bw-quest-progress', { mesure: 'tirs_tete', delta: 1 });
        }
        self.game.hooks.event('bw-reward', {
          bw: self.combatGain(headshot ? 15 : 10),
          xp: self.combatGain(headshot ? 45 : 30, 10),
        });
        self.handleMissionOutcome(self.missions.recordEvent('eliminate_hostiles', 1));
        // Les camarades proches riposteront : la mort d'un allié est une
        // provocation, pas un prétexte à déclencher un évènement mondial.
        for (const other of self.npcs.values()) {
          if (!other.actor.alive || other.role !== 'enemy' || other === npc) continue;
          if (distance(other.actor, victim) < 42) {
            other.provokedUntil = Math.max(other.provokedUntil, self.game.time + 18);
            other.aggro = Math.max(other.aggro, 0.65);
            noteFactionKill(other.provocation, self.game.time);
          }
        }
      }
      const outcome = self.director.recordEnemyKill(victim, headshot, killer.player);
      if (outcome) onEventOutcome(self, outcome);
    } else if ((npc.role === 'citizen' || npc.role === 'defender') && killer.player) {
      const isCivilian = npc.role === 'citizen';
      if (isCivilian) self.missions.recordCivilianHarm();
      self.alertScore = Math.min(10, self.alertScore + (isCivilian ? 3.2 : 2.6));
      const repLoss = isCivilian ? 15 : 10;
      self.reputation[self.currentDistrict] = clamp(self.reputation[self.currentDistrict] - repLoss, -100, 100);
      self.game.hooks.event('notice', {
        text: isCivilian
          ? `Attention : vous avez touché un habitant de ${DISTRICTS[self.currentDistrict].short} (−15 réputation).`
          : `Attention : vous avez neutralisé un agent de sécurité de ${DISTRICTS[self.currentDistrict].short} (−10 réputation).`,
      });
      if (npc.protectEventId && self.director.active?.id === npc.protectEventId) {
        const aliveProtected = self.director.active.protectedIds.filter((pid) => self.npcs.get(pid)?.actor.alive).length;
        const protOutcome = self.director.recordProtectedCitizenState(aliveProtected);
        if (protOutcome) onEventOutcome(self, protOutcome);
      }
      // Les collègues armés présents ripostent : la mort d'un des leurs est
      // une provocation explicite, pas une fusillade aléatoire.
      for (const other of self.npcs.values()) {
        if (!other.actor.alive || (other.role !== 'defender' && other.role !== 'ally')) continue;
        if (distance(other.actor, victim) < 32) {
          other.provokedUntil = Math.max(other.provokedUntil, self.game.time + 20);
          other.aggro = Math.max(other.aggro, 0.72);
          other.posture = 'hostile';
          other.target = null;
          noteFactionKill(other.provocation, self.game.time);
        }
      }
    }
  }

export function callRadioBackup(
    self: BlackWorldController,caller: OpenWorldNpc): void {
    const now = self.game.time;
    let alerted = 0;
    for (const other of self.npcs.values()) {
      if (other === caller || !other.actor.alive || other.role !== 'enemy') continue;
      if (distance(caller.actor, other.actor) < 48) {
        other.alertedUntil = Math.max(other.alertedUntil, now + 14);
        other.aggro = Math.max(other.aggro, 0.82);
        alerted++;
      }
    }
    if (alerted > 0 && now - caller.warnedAt > 14) {
      caller.warnedAt = now;
      self.game.hooks.event('notice', {
        text: `${caller.actor.name} appelle des renforts radio dans ${DISTRICTS[self.currentDistrict].short} !`,
      });
    }
  }

  /**
   * Recrute les deux camps d'un évènement, une seule fois, avec un plafond
   * strict. Aucun renfort périodique : les cibles sont mémorisées par ID.
   */
export function balanceSkirmishTeams(
    self: BlackWorldController,
    focus: Vec2,
    district: DistrictId,
    maxEnemies = 3,
    maxDefenders = 2
  ): { enemies: number[]; defenders: number[] } {
    const enemies: number[] = [];
    const defenders: number[] = [];
    const units: CombatUnitInput[] = [];
    if (self.game.player.alive && distance(self.game.player, focus) < 85) {
      units.push({
        id: self.game.player.id,
        team: 0,
        x: self.game.player.x,
        z: self.game.player.z,
        hpRatio: self.game.player.hp / 100,
        reloading: false,
      });
    }
    for (const n of self.npcs.values()) {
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
    const plan = computeSquadBalance(units, focus, self.city.map.props, self.difficulty.maxCombatants, self.rand);
    for (const order of plan.spawnsNeeded) {
      if (self.npcs.size >= self.npcCap) break;
      const role: NpcRole = order.team === 1 ? 'enemy' : 'defender';
      if (role === 'enemy' && enemies.length >= maxEnemies) continue;
      if (role === 'defender' && defenders.length >= maxDefenders) continue;
      const spawned = spawnNpc(self, role, district, order.position);
      if (!spawned) continue;
      spawned.provokedUntil = self.game.time + 35;
      spawned.alertedUntil = self.game.time + 22;
      spawned.ambientSkirmish = false;
      spawned.eventReinforcement = true;
      if (role === 'enemy') {
        spawned.aggro = 0.92;
        spawned.posture = order.role.startsWith('flank') ? 'flanking' : 'hostile';
        notePrime(spawned.provocation, self.game.time);
        enemies.push(spawned.actor.id);
      } else {
        spawned.posture = order.role.startsWith('flank') ? 'flanking' : 'defending';
        const vis = self.game.visuals.get(spawned.actor.id);
        if (vis) vis.weapon.visible = true;
        defenders.push(spawned.actor.id);
      }
    }
    return { enemies, defenders };
  }

export function onEventStarted(
    self: BlackWorldController,ev: ActiveShootoutEvent): void {
    // Un évènement majeur remplace l'escarmouche ambiante : jamais deux
    // affrontements simultanés autour du joueur.
    if (self.ambientSkirmish) {
      for (const id of self.ambientSkirmish.ids) removeNpc(self, id);
      self.ambientSkirmish = null;
    }
    const squad = balanceSkirmishTeams(self, ev.position, ev.district, ev.targetCount, 2);
    if (squad.enemies.length === 0) {
      // Plus de place dans le pool : mieux vaut ne pas ouvrir un évènement
      // impossible à terminer qu'afficher une barre de progression figée.
      ev.failed = true;
      self.director.active = null;
      self.director.cooldown = 30;
      self.game.hooks.event('notice', { text: 'Secteur saturé : la fusillade est reportée.' });
      return;
    }
    ev.targetIds = squad.enemies;
    ev.targetCount = squad.enemies.length;

    // Différenciation gameplay des 4 évènements temporaires & rôles PNJ associés
    if (ev.kind === 'bounty' && squad.enemies.length > 0) {
      const boss = self.npcs.get(squad.enemies[0]);
      if (boss) {
        boss.actor.armor = Math.max(boss.actor.armor ?? 0, 95);
        boss.actor.hp = Math.max(boss.actor.hp, 155);
        boss.actor.name = `${boss.actor.name} · CHEF`;
        ev.bossTargetId = boss.actor.id;
        ev.bossLabel = boss.actor.name;
        ev.statusDetail = `Cible : ${boss.actor.name}`;
      }
    } else if (ev.kind === 'protect_citizens') {
      const nearbyCitizens = [...self.npcs.values()]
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

    self.game.hooks.event('bw-event-start', {
      title: ev.title,
      description: ev.description,
      rewardBw: ev.rewardBw,
    });
  }

export function onEventOutcome(
    self: BlackWorldController,outcome: {
    event: ActiveShootoutEvent;
    victory: boolean;
    totalBw: number;
    totalXp: number;
  }): void {
    const now = self.game.time;
    // Phase de retour à la normale post-fusillade : apaise les civils, libère
    // les renforts excédentaires et restaure la concentration normale du quartier.
    self.postShootoutRecoveryUntil = now + 20;
    self.alertScore = Math.min(self.alertScore, 0.5);
    const p = self.game.player;
    let medicHealed = false;
    for (const [id, npc] of [...self.npcs.entries()]) {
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
          self.game.hooks.event('notice', { text: `${npc.actor.name} : soins d’urgence appliqués (+20 PV) !` });
        }
      } else if (npc.eventReinforcement && !npc.guardBuildingId && !npc.recruited) {
        if (distance(p, npc.actor) > 34 || !outcome.victory) {
          removeNpc(self, id);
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
    populateAroundPlayer(self, false, true);

    if (outcome.victory) {
      if (outcome.event.kind === 'supply_drop') {
        p.armor = Math.min(100, (p.armor ?? 0) + 40);
        refillReserve(self, 2);
        self.game.audio.armorPlate();
      }
      self.lastShootoutWonAt = now;
      self.reputation[outcome.event.district] = clamp(
        self.reputation[outcome.event.district] + 15,
        -100,
        100
      );
      self.game.hooks.event('bw-event-end', {
        victory: true,
        title: outcome.event.title,
        bw: outcome.totalBw,
        xp: outcome.totalXp,
        district: outcome.event.district,
      });
    } else {
      self.game.hooks.event('bw-event-end', {
        victory: false,
        title: outcome.event.title,
        bw: 0,
        xp: 0,
        district: outcome.event.district,
      });
    }
  }


const sidewalkNodeCache = new WeakMap<readonly { x: number; z: number; tag?: string }[], { x: number; z: number; tag?: string }[]>();
function getCachedSidewalkNodes<T extends { x: number; z: number; tag?: string }>(navNodes: T[]): T[] {
  const hit = sidewalkNodeCache.get(navNodes);
  if (hit) return hit as T[];
  const filtered = navNodes.filter((n) => n.tag === 'sidewalk' || n.tag === 'plaza');
  sidewalkNodeCache.set(navNodes, filtered);
  return filtered;
}

export function spawnBuildingSecurityGuards(
    self: BlackWorldController,): void {
    const guarded = new Set<string>();
    for (const npc of self.npcs.values()) {
      if (npc.guardBuildingId && npc.actor.alive) guarded.add(npc.guardBuildingId);
    }
    for (const bId of SECURITY_GUARD_BUILDINGS) {
      // BL-61 : respecte le plafond global `npcCap` lors du placement des gardes.
      if (self.npcs.size >= self.npcCap) break;
      if (guarded.has(bId)) continue;
      const b = self.city.buildings.find((item) => item.id === bId);
      if (!b || !b.enterable) continue;
      // Posté à droite de l'entrée, jamais au milieu du seuil
      const sideOff = Math.min(b.w * 0.28, 2.75);
      const pos: Vec2 = { x: b.x + sideOff, z: b.z + b.d / 2 + 1.15 };
      const guard = spawnNpc(self, 'defender', b.district, pos, { guardBuildingId: b.id });
      if (guard) {
        guard.actor.yaw = Math.PI; // Fait face à la rue (+Z)
        guarded.add(bId);
      }
    }
  }

  /** Poste un vendeur au comptoir de chaque commerce/équipement public dédié. */
export function spawnBuildingVendors(
    self: BlackWorldController,): void {
    const present = new Set<string>();
    for (const npc of self.npcs.values()) {
      if (npc.vendorBuildingId && npc.actor.alive) present.add(npc.vendorBuildingId);
    }
    for (const v of VENDOR_NPCS) {
      if (present.has(v.buildingId)) continue;
      const b = self.city.buildings.find((item) => item.id === v.buildingId);
      if (!b || !b.enterable) continue;
      if (self.npcs.size >= self.npcCap) break;
      // Posté juste derrière son comptoir, à l'intérieur, face à l'entrée (+Z).
      const pos: Vec2 = { x: b.x - b.w * 0.14, z: b.z - b.d * 0.24 + 0.6 };
      const vendor = spawnNpc(self, 'citizen', b.district, pos, { identity: v, vendorBuildingId: b.id });
      if (vendor) {
        vendor.actor.yaw = Math.PI;
        present.add(v.buildingId);
      }
    }
  }

  /** Poste des usagers/wattmen nommés et quelques ennemis aux abords des arrêts de tramway proches. */
export function spawnTramStopEnemies(
    self: BlackWorldController,): void {
    const p = self.game.player;
    const citizensByStop = new Map<string, number>();
    const countsByStop = new Map<string, number>();
    for (const npc of self.npcs.values()) {
      if (npc.tramStopId && npc.actor.alive) {
        if (npc.role === 'enemy') countsByStop.set(npc.tramStopId, (countsByStop.get(npc.tramStopId) ?? 0) + 1);
        else citizensByStop.set(npc.tramStopId, (citizensByStop.get(npc.tramStopId) ?? 0) + 1);
      }
    }
    let tramCitizenIdx = 0;
    for (const st of self.city.tramNetwork.allStops) {
      if (distance(p, st) > 260) continue;

      // 1. 1 voyageur, wattman ou contrôleur nommé aux abords des stations proches
      if ((citizensByStop.get(st.id) ?? 0) < 1 && self.npcs.size < self.npcCap) {
        const pl = st.platforms[0];
        const cx = clamp(pl.x - pl.faceX * (st.platformWidth * 0.5 + 1.1), -BLACKOWL_HALF + 16, BLACKOWL_HALF - 16);
        const cz = clamp(pl.z - pl.faceZ * (st.platformWidth * 0.5 + 1.1), -BLACKOWL_HALF + 16, BLACKOWL_HALF - 16);
        if (!circleBlocked({ x: cx, z: cz }, 0.45, self.city.map.props, 0, 1.63)) {
          const named = TRAM_NETWORK_NPCS[tramCitizenIdx++ % TRAM_NETWORK_NPCS.length];
          const identity = self.usedNames.has(named.id) ? undefined : named;
          const cit = spawnNpc(self, 'citizen', st.district, { x: cx, z: cz }, identity ? { identity } : undefined);
          if (cit) cit.tramStopId = st.id;
        }
      }

      if (st.enemyCount <= 0) continue;
      if (distance(p, st) > 260) continue;
      const desired = Math.min(2, scaleEnemyCount(st.enemyCount, self.game.bwDifficulty));
      let cur = countsByStop.get(st.id) ?? 0;
      for (let i = cur; i < desired; i++) {
        if (self.npcs.size >= self.npcCap) break;
        const pl = st.platforms[i % st.platforms.length];
        // Posté sur le trottoir juste derrière le quai (hors rails)
        const sx = clamp(pl.x - pl.faceX * (st.platformWidth * 0.5 + 1.35) + (st.axis === 'x' ? (i === 0 ? -5.5 : 5.5) : 0), -BLACKOWL_HALF + 16, BLACKOWL_HALF - 16);
        const sz = clamp(pl.z - pl.faceZ * (st.platformWidth * 0.5 + 1.35) + (st.axis === 'z' ? (i === 0 ? -5.5 : 5.5) : 0), -BLACKOWL_HALF + 16, BLACKOWL_HALF - 16);
        if (circleBlocked({ x: sx, z: sz }, 0.55, self.city.map.props, 0, 1.63)) continue;
        const enemy = spawnNpc(self, 'enemy', st.district, { x: sx, z: sz });
        if (enemy) {
          enemy.tramStopId = st.id;
          cur++;
        }
      }
    }
  }

  /** Poste des voyageurs/chauffeurs nommés et quelques ennemis aux abords des arrêts de bus (jamais hostiles au volant). */
export function spawnBusStopNpcsAndEnemies(
    self: BlackWorldController,): void {
    const p = self.game.player;
    const citizensByStop = new Map<string, number>();
    const enemiesByStop = new Map<string, number>();
    for (const npc of self.npcs.values()) {
      if (!npc.busStopId || !npc.actor.alive) continue;
      if (npc.role === 'enemy') enemiesByStop.set(npc.busStopId, (enemiesByStop.get(npc.busStopId) ?? 0) + 1);
      else citizensByStop.set(npc.busStopId, (citizensByStop.get(npc.busStopId) ?? 0) + 1);
    }

    let commuterIdx = 0;
    let enemyIdx = 0;
    for (const st of self.city.busNetwork.stops) {
      if (distance(p, st) > 260) continue;

      // 1. 1 voyageur ou chauffeur nommé attendant à chaque arrêt / gare routière proche
      if ((citizensByStop.get(st.id) ?? 0) < 1 && self.npcs.size < self.npcCap) {
        const bulb = st.bulbs[0];
        const spot = bulb.waitPoint;
        if (!circleBlocked(spot, 0.45, self.city.map.props, 0.25, 1.63)) {
          const named = BUS_NETWORK_NPCS[commuterIdx++ % BUS_NETWORK_NPCS.length];
          const identity = self.usedNames.has(named.id) ? undefined : named;
          const cit = spawnNpc(self, 'citizen', st.district, spot, identity ? { identity } : undefined);
          if (cit) cit.busStopId = st.id;
        }
      }

      // 2. Quelques ennemis aux arrêts sensibles (en retrait derrière l'avancée, jamais agressifs contre un bus conduit)
      if (st.enemyCount <= 0) continue;
      const desiredEnemies = Math.min(2, scaleEnemyCount(st.enemyCount, self.game.bwDifficulty));
      let curE = enemiesByStop.get(st.id) ?? 0;
      for (let i = curE; i < desiredEnemies; i++) {
        if (self.npcs.size >= self.npcCap) break;
        const bulb = st.bulbs[i % st.bulbs.length];
        const sx = clamp(bulb.x - bulb.faceX * 2.8 + (st.axis === 'x' ? (i === 0 ? -4.5 : 4.5) : 0), -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14);
        const sz = clamp(bulb.z - bulb.faceZ * 2.8 + (st.axis === 'z' ? (i === 0 ? -4.5 : 4.5) : 0), -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14);
        if (circleBlocked({ x: sx, z: sz }, 0.52, self.city.map.props, 0, 1.63)) continue;
        const namedEnemy = BUS_LINE_ENEMIES[enemyIdx++ % BUS_LINE_ENEMIES.length];
        const identity = self.usedNames.has(namedEnemy.id) ? undefined : namedEnemy;
        const en = spawnNpc(self, 'enemy', st.district, { x: sx, z: sz }, identity ? { identity } : undefined);
        if (en) {
          en.busStopId = st.id;
          curE++;
        }
      }
    }
  }

export function populateAroundPlayer(
    self: BlackWorldController,initial: boolean, postShootoutRestore = false): void {
    const p = self.game.player;
    const recovering = postShootoutRestore || self.game.time < self.postShootoutRecoveryUntil;
    for (const [id, npc] of [...self.npcs.entries()]) {
      // BL-50 / Q7-A : les vendeurs de bâtiment sont permanents comme les gardes.
      const tooFar = !npc.recruited && !npc.guardBuildingId && !npc.vendorBuildingId && distance(p, npc.actor) > 300;
      const staleReinforcement =
        recovering &&
        npc.eventReinforcement &&
        !npc.recruited &&
        !npc.guardBuildingId &&
        !npc.vendorBuildingId &&
        distance(p, npc.actor) > 38;
      const deadDone = !npc.actor.alive && npc.actor.respawnTime <= 0;
      if (tooFar || deadDone || staleReinforcement) {
        removeNpc(self, id);
      }
    }

    const ratio = DISTRICT_NPC_RATIO[self.currentDistrict];
    const counts = { citizen: 0, defender: 0, ally: 0, enemy: 0 };
    for (const npc of self.npcs.values()) counts[npc.role]++;

    const needed: NpcRole[] = [];
    const totalW = ratio.citizens + ratio.defenders + ratio.allies + ratio.enemies;
    const pushNeeded = (role: NpcRole, target: number) => {
      const cap = Math.min(target, Math.ceil((target / Math.max(1, totalW)) * self.npcCap));
      for (let i = counts[role]; i < cap; i++) needed.push(role);
    };
    pushNeeded('citizen', ratio.citizens);
    pushNeeded('defender', ratio.defenders);
    pushNeeded('ally', ratio.allies);
    // Densité d'hostiles ambiants selon la difficulté (Facile : moins, Difficile : plus).
    pushNeeded('enemy', scaleEnemyCount(ratio.enemies, self.game.bwDifficulty));

    const maxSpawnNow = initial ? 34 : recovering ? 18 : 7;
    let spawned = 0;
    const sidewalkNodes = getCachedSidewalkNodes(self.city.navNodes);
    for (const role of needed) {
      if (self.npcs.size >= self.npcCap || spawned >= maxSpawnNow) break;
      const minR = initial ? (role === 'enemy' ? 80 : 14) : recovering && role === 'citizen' ? 28 : 80;
      const maxR = initial ? 145 : recovering && role === 'citizen' ? 145 : 210;
      let sx = 0;
      let sz = 0;
      // Privilégie les nœuds de trottoirs/places réels pour que les PNJ circulent dès l'apparition
      const ringNodes = sidewalkNodes.filter((n) => {
        const d = distance(p, n);
        return d >= minR && d <= maxR;
      });
      if (ringNodes.length > 0 && self.rand() < 0.8) {
        const pick = ringNodes[Math.floor(self.rand() * ringNodes.length)];
        sx = clamp(pick.x + (self.rand() - 0.5) * 1.4, -BLACKOWL_HALF + 16, BLACKOWL_HALF - 16);
        sz = clamp(pick.z + (self.rand() - 0.5) * 1.4, -BLACKOWL_HALF + 16, BLACKOWL_HALF - 16);
      } else {
        const angle = self.rand() * Math.PI * 2;
        const radius = minR + self.rand() * (maxR - minR);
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
      let tooCloseToNpc = false;
      for (const other of self.npcs.values()) {
        if (distance(other.actor, { x: sx, z: sz }) < 3.0) {
          tooCloseToNpc = true;
          break;
        }
      }
      if (tooCloseToNpc) continue;
      if (circleBlocked({ x: sx, z: sz }, 0.65, self.city.map.props, sy, 1.63)) continue;
      if (spawnNpc(self, role, districtAt(sx, sz), { x: sx, z: sz })) {
        spawned++;
      }
    }
  }

export function spawnNpc(
    self: BlackWorldController,
    role: NpcRole,
    district: DistrictId,
    pos: Vec2,
    opts?: { guardBuildingId?: string; identity?: NpcIdentity; vendorBuildingId?: string }
  ): OpenWorldNpc | null {
    if (isInHarborWater(pos.x, pos.z, 1.5) || waterLevelAt(pos.x, pos.z) !== null) return null;
    const id = self.nextNpcId++;
    const team = role === 'enemy' ? 1 : 0;
    const identity = opts?.identity ?? pickNpcIdentity(role, district, self.usedNames, id, !!opts?.guardBuildingId);
    self.usedNames.add(identity.id);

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
    actor.y = supportHeight(pos, terrainHeightAt(pos.x, pos.z), self.city.map.props, terrainHeightAt);
    actor.armor = identity.armor ?? 0;
    actor.protectedTime = 0.5;
    actor.yaw = self.rand() * Math.PI * 2;

    // L'unité d'élite tactique reste très rare (cap <= 2 et près d'un QG / poste Sentinelles)
    let activeElites = 0;
    for (const existing of self.npcs.values()) {
      if (existing.wardrobe === 'elite_unit') activeElites++;
    }
    const nearSecurityPost = self.city.buildings.some(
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
      distance(self.game.player, actor),
      undefined,
      self.game.mobile ? NPC_LOD_MOBILE : NPC_LOD
    );
    applySoldierLod(visual, initialTier);
    visual.root.visible = initialTier !== 'cull';

    self.game.visuals.set(id, visual);
    self.game.scene.add(visual.root);
    self.game.actors.push(actor);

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
      nextThink: self.game.time + self.rand() * 0.25,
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
    self.npcs.set(id, npc);
    return npc;
  }

  /** Retire un PNJ de la scène, de la carte et de la liste des acteurs. */
export function removeNpc(
    self: BlackWorldController,id: number): void {
    const npc = self.npcs.get(id);
    if (!npc) return;
    self.usedNames.delete(npc.identity.id);
    const v = self.game.visuals.get(id);
    if (v) {
      self.game.scene.remove(v.root);
      disposeModel(v.root);
      self.game.visuals.delete(id);
    }
    self.npcs.delete(id);
    pruneInterpolationActor(self.game, id);
    const idx = self.game.actors.indexOf(npc.actor);
    if (idx >= 0) self.game.actors.splice(idx, 1);
  }

  /**
   * Une seule escarmouche PNJ-PNJ à la fois, au plus une toutes les 5 min,
   * à plus de 80 m et hors du cône de vision. Elle se dissipe si le joueur
   * approche à moins de 50 m.
   */
export function stepAmbientSkirmish(
    self: BlackWorldController,): void {
    const now = self.game.time;
    const p = self.game.player;
    const active = self.ambientSkirmish;
    if (active) {
      if (now >= active.until || !p.alive || distance(p, active.center) < 50) {
        for (const id of active.ids) removeNpc(self, id);
        self.ambientSkirmish = null;
      }
      return;
    }
    if (now < self.nextAmbientSkirmish || self.director.active) return;
    if (!p.alive || DISTRICTS[self.currentDistrict].dangerLevel < 2) return;
    const angle = self.rand() * Math.PI * 2;
    const radius = 90 + self.rand() * 45;
    const center = {
      x: clamp(p.x + Math.cos(angle) * radius, -BLACKOWL_HALF + 20, BLACKOWL_HALF - 20),
      z: clamp(p.z + Math.sin(angle) * radius, -BLACKOWL_HALF + 20, BLACKOWL_HALF - 20),
    };
    if (isInHarborWater(center.x, center.z, 3)) return;
    const ids: number[] = [];
    const spawnSide = (role: NpcRole) => {
      for (let attempt = 0; attempt < 8; attempt++) {
        const a = self.rand() * Math.PI * 2;
        const r = 2 + self.rand() * 7;
        const pos = { x: center.x + Math.cos(a) * r, z: center.z + Math.sin(a) * r };
        if (circleBlocked(pos, 0.65, self.city.map.props)) continue;
        const npc = spawnNpc(self, role, districtAt(pos.x, pos.z), pos);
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
    self.nextAmbientSkirmish = now + 300;
    if (ids.length >= 2) {
      self.ambientSkirmish = { ids, center, until: now + 45 };
      if (now - self.lastNoticeAt > 8) {
        self.lastNoticeAt = now;
        self.game.hooks.event('notice', {
          text: `Tirs lointains signalés dans ${DISTRICTS[self.currentDistrict].short} : une escarmouche oppose deux groupes.`,
        });
      }
    } else {
      for (const id of ids) removeNpc(self, id);
    }
  }

