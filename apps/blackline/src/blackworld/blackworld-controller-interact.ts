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
import { onEventStarted } from './blackworld-controller-spawn.ts';

export function refillReserve(
    self: BlackWorldController,packs = 2): void {
    const p = self.game.player;
    const cap = p.weapon.reserve * 2;
    p.reserve = Math.max(p.reserve, Math.min(cap, p.reserve + p.weapon.mag * packs));
  }

  /** Déclenche l'interaction contextuelle `E` (tramway, bus, dialogue, boutiques, cliniques, métro, sièges, portes). */
export function interact(
    self: BlackWorldController,): boolean {
    if (self.trams.isPlayerInTram) return self.trams.interact(self.game.player);
    if (self.metro.isPlayerInMetro) return self.metro.interact(self.game.player);
    if (self.buses.isPlayerInBus) return self.buses.interact(self.game.player);
    if (self.trucks.isPlayerInTruck) return self.trucks.interact(self.game.player);
    if (self.sleds.isRiding) return self.sleds.toggleInteract();
    if (self.watercraft.isRiding) return self.watercraft.toggleInteract();
    if (self.zooAnimals.isRidingTrain) return self.zooAnimals.toggleInteract();
    if (self.vehicles.active) return self.vehicles.toggle();
    if (self.seated) {
      self.standUp();
      return true;
    }
    if (self.activeDialogue) return true;
    const prompt = self.currentPrompt;
    if (!prompt) return false;
    if (prompt.kind === 'tram') return self.trams.interact(self.game.player);
    if (prompt.kind === 'metro') return self.metro.interact(self.game.player);
    if (prompt.kind === 'bus') return self.buses.interact(self.game.player);
    if (prompt.kind === 'truck') return self.trucks.interact(self.game.player);
    if (prompt.kind === 'sled' || prompt.kind === 'chairlift') return self.sleds.toggleInteract();
    if (prompt.kind === 'watercraft') return self.watercraft.toggleInteract();
    if (prompt.kind === 'fish') return self.fish.toggleInteract();
    if (prompt.kind === 'zoo_train' || prompt.kind === 'aviary_gate' || prompt.kind === 'zoo_plaque') {
      return self.zooAnimals.toggleInteract();
    }
    if (self.minigames.isPlaying || prompt.kind === 'minigame') {
      return self.minigames.toggleInteract();
    }
    if (prompt.kind === 'logistics_terminal') {
      self.game.hooks.event('bw-open-phone', { app: 'logistics' });
      self.game.audio.ui();
      return true;
    }
    if (prompt.kind === 'parcel_rack' && prompt.parcelId) {
      const picked = pickParcelFromRack(self.logistics, prompt.parcelId);
      if (!picked) return false;
      self.game.gun.visible = false;
      self.game.audio.tone(480, 0.08, 'sine', 0.09);
      self.game.hooks.event('notice', {
        text: `Colis pris : ${picked.label} · Amenez-le au camion ouvert [O] sur QUAI 01/02.`,
      });
      return true;
    }
    if (prompt.kind === 'parcel_ground' && prompt.parcelId) {
      const picked = pickupGroundParcel(self.logistics, prompt.parcelId);
      if (!picked) return false;
      self.game.gun.visible = false;
      self.game.audio.tone(460, 0.08, 'sine', 0.09);
      return true;
    }
    if (prompt.kind === 'parcel_deliver') {
      const res = deliverHeldParcel(self.logistics);
      if (!res) return false;
      self.game.gun.visible = !self.shouldHideWeapon();
      self.reputation[res.district] = clamp((self.reputation[res.district] ?? 0) + res.repBonus, -100, 100);
      self.recordBankEntry(
        res.contractCompleted ? `Tournée BlackFreight · ${res.parcel.destinationName}` : `Livraison · ${res.parcel.destinationName}`,
        res.bwEarned
      );
      self.game.audio.parcelDeliver?.();
      self.game.hooks.event('bw-delivery-reward', {
        bw: res.bwEarned,
        xp: res.xpEarned,
        rep: res.repBonus,
        district: res.district,
        perfect: res.perfectBonus,
        contractCompleted: res.contractCompleted,
      });
      return true;
    }
    if (prompt.kind === 'vehicle') return self.vehicles.enterNearest();
    if (prompt.kind === 'seat' && prompt.seat) {
      self.sitOnSeat(prompt.seat);
      return true;
    }
    if (prompt.kind === 'door' && prompt.doorId) {
      const res = self.game.world.openWorld?.doors.toggleDoor(prompt.doorId);
      if (res) {
        self.game.audio.tone(res.open ? 520 : 340, 0.1, 'triangle', 0.08);
        return true;
      }
    }

    if (prompt.kind === 'house_held') {
      const res = self.housePhysics.releaseHeld(self.game.player.yaw, 2.0);
      if (res) self.game.hooks.event('notice', { text: `${res.prop.label} reposé.` });
      return true;
    }
    if (prompt.kind === 'house_prop' && prompt.housePropId) {
      const res = self.housePhysics.toggleGrab(prompt.housePropId, self.game.player.yaw);
      if (res) {
        self.game.audio.ui();
        self.game.hooks.event('notice', {
          text: `${res.prop.label} en main · [E] poser · [Clic gauche] lancer.`,
        });
      }
      return true;
    }
    if (prompt.kind === 'house_point' && prompt.housePoint) {
      return interactHousePoint(self, prompt.housePoint);
    }
    if (prompt.kind === 'mission_objective') {
      const outcome = self.missions.tryInteractObjective(self.game.player);
      self.game.audio.tone(760, 0.16, 'triangle', 0.12);
      if (outcome) {
        self.handleMissionOutcome(outcome);
      } else {
        self.syncMissionBeacon();
        const st = self.missions.currentStep();
        self.game.hooks.event('notice', {
          text: `Point validé (${self.missions.active?.progress ?? 1}/${st?.targetCount ?? 1}) · Suivez la balise dorée.`,
        });
      }
      return true;
    }

    if (prompt.kind === 'dialogue' && prompt.npcId !== undefined) {
      const npc = self.npcs.get(prompt.npcId);
      if (!npc || !npc.actor.alive) return false;
      const role: 'citizen' | 'defender' = npc.role === 'defender' ? 'defender' : 'citizen';
      const turn = npc.dialogueTurn ?? 0;
      const baseScript = pickDialogueForNpc(npc.district, role, npc.actor.id, turn);
      npc.dialogueTurn = turn + 1;
      const script: DialogueScript = {
        ...baseScript,
        speakerTitle: npc.identity.profession.toUpperCase(),
      };
      const memory = self.npcMemory[script.id] ?? 0;
      const context: DialogueContext = {
        script,
        npcName: npc.actor.name,
        district: npc.district,
        role,
        memory,
        night: isNight(self, ),
        seed: npc.actor.id,
      };
      self.activeDialogue = {
        npcId: npc.actor.id,
        npcName: npc.actor.name,
        script,
        context,
        step: 0,
        path: [],
        line: dialogueLine(context, 0, []),
        rewardScale: dialogueRewardScale(memory),
      };
      npc.actor.yaw = Math.atan2(-(self.game.player.x - npc.actor.x), -(self.game.player.z - npc.actor.z));
      self.game.hooks.event('bw-dialogue', { active: self.activeDialogue });
      return true;
    }

    if (prompt.kind === 'building' && prompt.interaction) {
      const inter = prompt.interaction;
      if (inter.kind === 'clinic') {
        self.game.player.hp = 100;
        self.game.medkitCount = Math.max(self.game.medkitCount, 2);
        self.game.player.reserve = Math.max(self.game.player.reserve, self.game.player.weapon.reserve);
        self.game.audio.tone(740, 0.22, 'triangle', 0.12);
        self.game.hooks.event('notice', {
          text: `${inter.buildingName} : Santé 100 HP · 2 paquets de soins · munitions complètes.`,
        });
        return true;
      }
      if (inter.kind === 'restaurant') {
        self.game.player.hp = Math.min(100, self.game.player.hp + 60);
        self.game.stamina = 100;
        self.game.audio.tone(620, 0.18, 'triangle', 0.1);
        self.game.hooks.event('notice', {
          text: `${inter.buildingName} : +60 HP & endurance 100 % restaurée.`,
        });
        return true;
      }
      if (inter.kind === 'civic_bonus') {
        if (inter.archetype === 'police_hq') {
          self.game.player.armor = Math.min(100, (self.game.player.armor ?? 0) + 60);
          self.alertScore = 0;
        } else if (inter.archetype === 'fire_station') {
          self.game.smokeCount = Math.max(self.game.smokeCount ?? 0, 2);
        }
        refillReserve(self, 2);
        self.game.player.hp = Math.min(100, self.game.player.hp + 30);
        self.game.audio.tone(680, 0.2, 'triangle', 0.12);
        if (!self.claimedCivicVenues.has(inter.buildingId)) {
          self.claimedCivicVenues.add(inter.buildingId);
          self.game.hooks.event('bw-reward', { bw: 35, xp: 90 });
          self.game.hooks.event('notice', {
            text: `${inter.buildingName} : +35 BW · +90 XP · munitions, armure & +30 HP récupérés !`,
          });
        } else {
          self.game.hooks.event('notice', {
            text: `${inter.buildingName} : ravitaillement tactique (+30 HP & chargeurs).`,
          });
        }
        return true;
      }
      if (inter.kind === 'bounty_terminal') {
        if (self.game.time < self.combatQuietUntil) {
          self.game.hooks.event('notice', { text: `${inter.buildingName} : aucune prime active pour le moment.` });
          return true;
        }
        const readyAt = self.buildingCooldowns.get(inter.buildingId) ?? 0;
        if (self.game.time < readyAt) {
          self.game.hooks.event('notice', { text: `${inter.buildingName} : terminal en refroidissement.` });
          return true;
        }
        self.buildingCooldowns.set(inter.buildingId, self.game.time + 75);
        const angle = self.rand() * Math.PI * 2;
        const ev = self.director.triggerEvent(
          {
            x: clamp(self.game.player.x + Math.cos(angle) * 45, -BLACKOWL_HALF + 24, BLACKOWL_HALF - 24),
            y: 0,
            z: clamp(self.game.player.z + Math.sin(angle) * 45, -BLACKOWL_HALF + 24, BLACKOWL_HALF - 24),
          },
          self.currentDistrict
        );
        onEventStarted(self, ev);
        const hackBw = self.combatGain(45);
        self.game.hooks.event('bw-reward', { bw: hackBw, xp: self.combatGain(80, 10) });
        self.game.audio.ui();
        self.game.hooks.event('notice', { text: `Piratage réussi (+${hackBw} BW) : prime localisée à proximité !` });
        return true;
      }
      if (inter.kind === 'supply_cache') {
        const readyAt = self.buildingCooldowns.get(inter.buildingId) ?? 0;
        if (self.game.time < readyAt) {
          self.game.hooks.event('notice', { text: `${inter.buildingName} : déjà récupéré, revenez plus tard.` });
          return true;
        }
        self.buildingCooldowns.set(inter.buildingId, self.game.time + 90);
        const sp = supplyProfile(inter.archetype);
        const g = self.game;
        if (sp.hp) g.player.hp = Math.min(100, g.player.hp + sp.hp);
        if (sp.armor) g.player.armor = Math.min(100, (g.player.armor ?? 0) + sp.armor);
        if (sp.fullReserve) g.player.reserve = Math.max(g.player.reserve, g.player.weapon.reserve);
        g.grenadeCount = Math.max(g.grenadeCount, Math.min(4, g.grenadeCount + sp.grenades));
        g.smokeCount = Math.max(g.smokeCount ?? 0, Math.min(4, (g.smokeCount ?? 0) + sp.smokes));
        g.flashCount = Math.max(g.flashCount ?? 0, Math.min(4, (g.flashCount ?? 0) + sp.flashes));
        g.medkitCount = Math.max(g.medkitCount, Math.min(3, g.medkitCount + sp.medkits));
        g.hooks.event('bw-reward', { bw: sp.bw, xp: sp.xp });
        if (inter.archetype === 'greenhouse') {
          self.greenhouseHarvests += 1;
          emitActivity(self, 'harvest');
          g.audio.tone(520, 0.24, 'triangle', 0.1);
        } else {
          g.audio.armorPlate();
        }
        g.hooks.event('notice', { text: sp.text });
        return true;
      }
      if (inter.kind === 'hotel_rest') return restAtHotel(self, inter);
      if (inter.kind === 'museum_codex') return readCodex(self, inter);
      if (inter.kind === 'cinema_briefing') return cinemaBriefing(self, inter);
      if (inter.kind === 'arcade_challenge') return startArcade(self, inter);
      if (inter.kind === 'safehouse') return openSafehouse(self, inter);
      if (inter.kind === 'panorama') return lookFromViewpoint(self, inter);
      if (inter.kind === 'library_codex') return readCodex(self, inter);
      if (inter.kind === 'grocery') {
        const readyAt = self.buildingCooldowns.get(inter.buildingId) ?? 0;
        if (self.game.time < readyAt) {
          self.game.hooks.event('notice', { text: `${inter.buildingName} : provisions déjà prises, revenez plus tard.` });
          return true;
        }
        self.buildingCooldowns.set(inter.buildingId, self.game.time + 120);
        self.game.player.hp = Math.min(100, self.game.player.hp + 40);
        self.game.stamina = 100;
        refillReserve(self, 1);
        self.game.audio.tone(600, 0.2, 'triangle', 0.1);
        self.game.hooks.event('bw-reward', { bw: 20, xp: 40 });
        self.game.hooks.event('notice', { text: `${inter.buildingName} : +40 HP, endurance 100 %, 1 chargeur & +20 BW.` });
        return true;
      }
      if (inter.kind === 'town_hall') {
        self.game.player.hp = 100;
        refillReserve(self, 2);
        self.game.audio.tone(700, 0.22, 'triangle', 0.12);
        if (!self.claimedCivicVenues.has(inter.buildingId)) {
          self.claimedCivicVenues.add(inter.buildingId);
          self.game.hooks.event('bw-reward', { bw: 50, xp: 120 });
          self.game.hooks.event('notice', {
            text: `${inter.buildingName} : +50 BW · +120 XP · santé complète & 2 chargeurs (prime d'accueil civique).`,
          });
        } else {
          self.game.hooks.event('notice', { text: `${inter.buildingName} : santé complète & 2 chargeurs.` });
        }
        return true;
      }
      if (inter.kind === 'auto_service') {
        const readyAt = self.buildingCooldowns.get(inter.buildingId) ?? 0;
        if (self.game.time < readyAt) {
          self.game.hooks.event('notice', { text: `${inter.buildingName} : atelier occupé, revenez dans un instant.` });
          return true;
        }
        self.buildingCooldowns.set(inter.buildingId, self.game.time + 150);
        self.serviceGarageVehicles(self.game.profileRef);
        self.game.audio.armorPlate();
        self.game.hooks.event('notice', {
          text: `${inter.buildingName} : véhicules réparés à 100 % et carrosserie renforcée (+15 % · 15 min).`,
        });
        return true;
      }
      // shop, armory, fashion_shop, tech_store, quest_terminal, metro : overlay interactif
      self.game.hooks.event('bw-open-overlay', {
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
export function houseCooldown(
    self: BlackWorldController,key: string, seconds: number): boolean {
    if (self.game.time < (self.buildingCooldowns.get(key) ?? 0)) return false;
    self.buildingCooldowns.set(key, self.game.time + seconds);
    return true;
  }

export function interactHousePoint(
    self: BlackWorldController,pt: HouseInteractionPoint): boolean {
    const g = self.game;
    switch (pt.kind) {
      case 'mailbox': {
        const res = self.claimAllMailbox();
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
        const open = self.toggleGarageDoor();
        g.hooks.event('notice', { text: open ? 'Porte du garage ouverte.' : 'Porte du garage fermée.' });
        return true;
      }
      case 'garage_manage': {
        g.audio.ui();
        g.hooks.event('bw-open-phone', { app: 'house' });
        return true;
      }
      case 'garage_workbench': {
        self.serviceGarageVehicles(g.profileRef);
        g.hooks.event('notice', {
          text: 'Atelier Garage : véhicules réparés à 100 % et carrosserie renforcée (+15 % · 15 min).',
        });
        return true;
      }
      case 'security_panel': {
        const armed = self.toggleHouseSecurity();
        g.hooks.event('notice', {
          text: armed
            ? 'Sécurité Villa armée : porte de garage verrouillée et périmètre protégé.'
            : 'Sécurité Villa désarmée.',
        });
        return true;
      }
      case 'living_stereo': {
        const on = self.toggleHouseStereo();
        g.hooks.event('notice', {
          text: on ? 'Radio Hi-Fi du salon allumée (ambiance Blackowl FM).' : 'Radio Hi-Fi coupée.',
        });
        return true;
      }
      case 'home_safe': {
        const res = self.claimDailyHouseSafe(g.profileRef);
        if (res.ok) {
          emitSaveTick(self, 0);
        }
        g.hooks.event('notice', { text: res.message });
        return true;
      }
      case 'light_switch': {
        const on = self.toggleRoomLight(pt.room);
        const roomLabel = pt.label.replace(/^INTERRUPTEUR\s*·\s*/i, '');
        g.hooks.event('notice', { text: `${roomLabel} : lumière ${on ? 'allumée' : 'éteinte'}.` });
        return true;
      }
      case 'living_tv': {
        self.tvOn = !self.tvOn;
        const ow = g.world.openWorld;
        if (ow) ow.houseVisualState.tvOn = self.tvOn;
        g.audio.ui();
        g.hooks.event('notice', { text: self.tvOn ? 'Téléviseur du salon allumé.' : 'Téléviseur du salon en veille.' });
        return true;
      }
      case 'kitchen_fridge': {
        if (!houseCooldown(self, 'heal_fridge', 90)) {
          g.hooks.event('notice', { text: 'Cuisine : patientez avant de vous resservir.' });
          return true;
        }
        g.player.hp = Math.min(100, g.player.hp + 45);
        g.stamina = 100;
        self.houseStaminaBoostUntil = Math.max(self.houseStaminaBoostUntil, g.time + 600);
        g.audio.tone(620, 0.18, 'triangle', 0.1);
        g.hooks.event('notice', { text: 'Cuisine : repas équilibré · +45 PV · endurance 100 % (+20 % récup. 10 min).' });
        return true;
      }
      case 'kitchen_sink':
      case 'bathroom_sink': {
        if (!houseCooldown(self, 'heal_sink', 60)) {
          g.hooks.event('notice', { text: 'Eau : patientez un instant.' });
          return true;
        }
        g.player.hp = Math.min(100, g.player.hp + 25);
        g.audio.tone(540, 0.14, 'sine', 0.08);
        g.hooks.event('notice', { text: 'Eau fraîche · +25 PV restaurés.' });
        return true;
      }
      case 'bathroom_shower': {
        if (!houseCooldown(self, 'heal_shower', 120)) {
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
        if (!houseCooldown(self, 'heal_bed', 180)) {
          g.hooks.event('notice', { text: 'Lit : patientez avant de vous reposer.' });
          return true;
        }
        g.player.hp = 100;
        g.stamina = 100;
        g.player.armor = Math.max(g.player.armor ?? 0, 50);
        self.alertScore = 0;
        g.audio.tone(420, 0.35, 'triangle', 0.1);
        emitSaveTick(self, 0);
        g.hooks.event('notice', { text: 'Repos à la villa : santé pleine, armure +50 & partie sauvegardée.' });
        return true;
      }
      case 'gym_rack': {
        g.stamina = 100;
        g.player.hp = Math.min(100, g.player.hp + 15);
        self.houseStaminaBoostUntil = Math.max(self.houseStaminaBoostUntil, g.time + 600);
        g.audio.tone(320, 0.16, 'triangle', 0.09);
        g.hooks.event('notice', { text: 'Séance express : endurance 100 % et sprint renforcé (+20 % · 10 min).' });
        return true;
      }
      case 'armory_bench': {
        refillReserve(self, 3);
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

export function emitSaveTick(
    self: BlackWorldController,deltaSeconds = 10): void {
    const p = self.game.player;
    self.game.hooks.event('bw-save-tick', {
      position: { x: p.x, y: p.y, z: p.z },
      district: self.currentDistrict,
      discoveredDistricts: [...self.discoveredDistricts],
      visitedBuildings: [...self.visitedBuildings],
      reputation: { ...self.reputation },
      completedMissions: [...self.missions.completedCampaignIds],
      completedSideMissions: [...self.missions.completedSideIds],
      missionGrades: { ...self.missions.missionGrades },
      contractsCompleted: self.missions.contractsCompleted,
      aircraftDowned: self.aircraftDowned,
      night: isNight(self, ),
      deltaSeconds,
      houseLights: { ...self.houseLights },
      garageDoorOpen: self.garageDoorOpen,
      personalVehicle: self.personalVehicle,
      garageSlots: [...self.garageSlots],
      vehicleColors: { ...self.vehicleColors },
      mailboxClaimed: [...self.mailboxClaimed],
      bankHistory: [...self.bankHistory],
      deliveriesCompleted: self.logistics.totalDelivered,
      perfectDeliveries: self.logistics.perfectDeliveries,
      logisticsEarningsBw: self.logistics.totalEarnedBw,
    });
  }

export function emitActivity(
    self: BlackWorldController,activity: string, data: Record<string, unknown> = {}): void {
    self.game.hooks.event('bw-building-activity', { activity, ...data });
  }

  /** Vrai la première fois que ce lieu est récompensé pendant la session. */
export function claimVenue(
    self: BlackWorldController,buildingId: string): boolean {
    if (self.claimedCivicVenues.has(buildingId)) return false;
    self.claimedCivicVenues.add(buildingId);
    return true;
  }

export function cooldownNotice(
    self: BlackWorldController,inter: BuildingInteraction, seconds: number, text: string): boolean {
    const readyAt = self.buildingCooldowns.get(inter.buildingId) ?? 0;
    if (self.game.time >= readyAt) {
      self.buildingCooldowns.set(inter.buildingId, self.game.time + seconds);
      return false;
    }
    self.game.hooks.event('notice', {
      text: `${inter.buildingName} : ${text} (${Math.ceil(readyAt - self.game.time)} s).`,
    });
    return true;
  }

export function restAtHotel(
    self: BlackWorldController,inter: BuildingInteraction): boolean {
    if (cooldownNotice(self, inter, 120, 'chambre en cours de ménage')) return true;
    const g = self.game;
    g.player.hp = 100;
    g.stamina = 100;
    g.player.armor = Math.max(g.player.armor ?? 0, 75);
    g.medkitCount = Math.max(g.medkitCount, 1);
    self.alertScore = Math.max(0, self.alertScore - 3);
    g.audio.tone(560, 0.3, 'triangle', 0.1);
    const first = claimVenue(self, inter.buildingId);
    if (first) g.hooks.event('bw-reward', { bw: 20, xp: 60 });
    g.hooks.event('notice', {
      text: `${inter.buildingName} : repos complet · 100 HP, endurance pleine & 75 armure${first ? ' · +20 BW · +60 XP' : ''}.`,
    });
    return true;
  }

export function readCodex(
    self: BlackWorldController,inter: BuildingInteraction): boolean {
    const d = inter.district;
    const fresh = !self.codexDistricts.has(d);
    if (fresh) {
      self.codexDistricts.add(d);
      self.game.hooks.event('bw-reward', { bw: 20, xp: 120 });
      emitActivity(self, 'codex', { district: d });
    }
    self.game.audio.ui();
    self.game.hooks.event('notice', {
      text: `Codex ${DISTRICTS[d].name} : ${CODEX_LORE[d]}${fresh ? ' · +20 BW · +120 XP' : ''}`,
    });
    return true;
  }

export function cinemaBriefing(
    self: BlackWorldController,inter: BuildingInteraction): boolean {
    const p = self.game.player;
    const active = self.missions.active;
    const next = active?.def ?? self.missions.nextCampaignMission() ?? self.missions.availableContracts[0] ?? null;
    let text = 'Briefing : aucune cible prioritaire, la ville est calme.';
    if (next) {
      const target = active ? self.missions.activeTargetPos() : null;
      const where = target
        ? `objectif à ${Math.round(distance(p, target))} m, direction ${compassLabel(target.x - p.x, target.z - p.z)}`
        : `secteur ${DISTRICTS[next.district].name}`;
      text = `Briefing : ${next.title} · ${where}.`;
    }
    self.syncMissionBeacon();
    const first = claimVenue(self, inter.buildingId);
    if (first) self.game.hooks.event('bw-reward', { bw: 30, xp: 90 });
    self.game.audio.tone(680, 0.2, 'triangle', 0.12);
    self.game.hooks.event('notice', { text: `${text}${first ? ' · +30 BW · +90 XP' : ''}` });
    return true;
  }

export function startArcade(
    self: BlackWorldController,inter: BuildingInteraction): boolean {
    if (self.arcade) {
      self.game.hooks.event('notice', { text: 'Défi en cours : attendez le signal « TIREZ ! ».' });
      return true;
    }
    self.arcade = {
      buildingId: inter.buildingId,
      buildingName: inter.buildingName,
      position: { ...inter.position },
      round: 0,
      signalAt: self.game.time + 1.5 + self.rand() * 2,
      signaled: false,
      ignoreShotsUntil: 0,
      times: [],
    };
    self.game.audio.ui();
    self.game.hooks.event('notice', {
      text: `${inter.buildingName} : défi réflexes · tirez dès le signal « TIREZ ! », pas avant (manche 1/${ARCADE_ROUNDS}).`,
    });
    return true;
  }

export function stepArcade(
    self: BlackWorldController,): void {
    const a = self.arcade;
    if (!a) return;
    const p = self.game.player;
    if (!p.alive || distance(p, a.position) > 12) {
      self.arcade = null;
      self.game.hooks.event('notice', { text: 'Défi réflexes abandonné.' });
      return;
    }
    if (!a.signaled && self.game.time >= a.signalAt) {
      a.signaled = true;
      self.game.audio.tone(980, 0.12, 'square', 0.14);
      self.game.hooks.event('notice', { text: `TIREZ ! · manche ${a.round + 1}/${ARCADE_ROUNDS}` });
      return;
    }
    if (a.signaled && self.game.time - a.signalAt > ARCADE_TIMEOUT_SEC) finishArcadeRound(self, ARCADE_MISS_MS, 'Trop lent');
  }

export function registerArcadeShot(
    self: BlackWorldController,): void {
    const a = self.arcade;
    if (!a || self.game.time < a.ignoreShotsUntil) return;
    if (!a.signaled) {
      finishArcadeRound(self, ARCADE_MISS_MS, 'Faux départ');
      return;
    }
    finishArcadeRound(self, Math.max(1, Math.round((self.game.time - a.signalAt) * 1000)), null);
  }

export function finishArcadeRound(
    self: BlackWorldController,ms: number, fault: string | null): void {
    const a = self.arcade;
    if (!a) return;
    a.times.push(ms);
    a.round += 1;
    if (a.round < ARCADE_ROUNDS) {
      a.signaled = false;
      a.ignoreShotsUntil = self.game.time + 0.35;
      a.signalAt = self.game.time + 1.2 + self.rand() * 2.2;
      self.game.hooks.event('notice', {
        text: `${fault ?? `${ms} ms`} · manche ${a.round + 1}/${ARCADE_ROUNDS}, attendez le signal…`,
      });
      return;
    }
    self.arcade = null;
    const avg = Math.round(a.times.reduce((sum, t) => sum + t, 0) / a.times.length);
    const record = self.arcadeBestMs === 0 || avg < self.arcadeBestMs;
    if (record) {
      self.arcadeBestMs = avg;
      emitActivity(self, 'arcade', { ms: avg });
    }
    const readyAt = self.buildingCooldowns.get(a.buildingId) ?? 0;
    let bw = 0;
    if (self.game.time >= readyAt) {
      bw = arcadeReward(avg);
      self.buildingCooldowns.set(a.buildingId, self.game.time + 120);
      self.game.hooks.event('bw-reward', { bw, xp: 50 });
    }
    self.game.audio.tone(record ? 880 : 640, 0.24, 'triangle', 0.12);
    self.game.hooks.event('notice', {
      text: `${a.buildingName} : moyenne ${avg} ms${record ? ' · nouveau record !' : ''}${bw ? ` · +${bw} BW · +50 XP` : ''}`,
    });
  }

export function openSafehouse(
    self: BlackWorldController,inter: BuildingInteraction): boolean {
    const g = self.game;
    g.player.hp = 100;
    g.stamina = 100;
    const last = self.safehouseOpenedAt.get(inter.buildingId);
    const stash = safehouseStash(last === undefined ? null : g.time - last);
    if (stash < SAFEHOUSE_MIN_STASH) {
      g.hooks.event('notice', {
        text: `${inter.buildingName} : repos pris · le coffre se remplit encore (${stash} BW).`,
      });
      return true;
    }
    self.safehouseOpenedAt.set(inter.buildingId, g.time);
    self.safehouseVisits += 1;
    g.hooks.event('bw-reward', { bw: stash, xp: 25 });
    emitActivity(self, 'safehouse');
    g.audio.armorPlate();
    g.hooks.event('notice', {
      text: `${inter.buildingName} : coffre de planque · +${stash} BW · santé & endurance restaurées.`,
    });
    return true;
  }

export function lookFromViewpoint(
    self: BlackWorldController,inter: BuildingInteraction): boolean {
    const p = self.game.player;
    const fresh = !self.viewpoints.has(inter.buildingId);
    if (fresh) {
      self.viewpoints.add(inter.buildingId);
      self.game.hooks.event('bw-reward', { bw: 15, xp: 70 });
      emitActivity(self, 'viewpoint', { id: inter.buildingId });
    }
    let target: BuildingInteraction | null = null;
    let best = 420;
    for (const other of self.city.interactions) {
      if (other.kind === 'panorama' || self.visitedBuildings.has(other.buildingId)) continue;
      const d = distance(p, other.position);
      if (d < best) {
        best = d;
        target = other;
      }
    }
    if (target) self.setGpsTarget({ x: target.position.x, z: target.position.z });
    self.game.audio.ui();
    self.game.hooks.event('notice', {
      text: `${inter.buildingName}${fresh ? ' · +15 BW · +70 XP' : ''} · ${
        target
          ? `à repérer : ${target.buildingName}, ${Math.round(best)} m direction ${compassLabel(target.position.x - p.x, target.position.z - p.z)} (balise GPS).`
          : 'tous les lieux alentour sont déjà explorés.'
      }`,
    });
    return true;
  }

export function isNight(
    self: BlackWorldController,): boolean {
    return self.game.world.openWorld?.phaseLabel() === 'NUIT';
  }

  /** Avance d'un échange ; la décision (échange 4/5) applique les effets du script. */
export function chooseDialogue(
    self: BlackWorldController,index: 0 | 1): boolean {
    const dlg = self.activeDialogue;
    if (!dlg) return false;
    const npc = self.npcs.get(dlg.npcId);
    if (npc) npc.talkedAt = self.game.time;
    if (dlg.step >= DIALOGUE_STEPS - 1) {
      self.activeDialogue = null;
      return true;
    }
    if (dlg.line.decision) resolveDialogueDecision(self, dlg, index, npc);
    const path = [...dlg.path, index];
    const step = dlg.step + 1;
    self.activeDialogue = { ...dlg, step, path, line: dialogueLine(dlg.context, step, path) };
    return true;
  }


export function resolveDialogueDecision(
    self: BlackWorldController,dlg: ActiveDialogueState, index: 0 | 1, npc: OpenWorldNpc | undefined): void {
    const choice: DialogueChoice = dlg.script.choices[index];
    self.npcMemory[dlg.script.id] = (self.npcMemory[dlg.script.id] ?? 0) + 1;

    self.reputation[self.currentDistrict] = clamp(
      self.reputation[self.currentDistrict] + choice.reputationDelta,
      -100,
      100
    );

    if (choice.effect === 'recruit_defender' && npc && npc.actor.alive) {
      npc.recruited = true;
      npc.role = 'defender';
      npc.actor.team = 0;
      const v = self.game.visuals.get(npc.actor.id);
      if (v) {
        v.weapon.visible = true;
        equipNpcWeapon(v, npc.actor.weapon);
      }
    } else if (choice.effect === 'heal_ammo') {
      self.game.player.hp = Math.min(100, self.game.player.hp + 45);
      refillReserve(self, 2);
      self.game.stamina = 100;
    } else if (choice.effect === 'trigger_event' && self.game.time >= self.combatQuietUntil) {
      const offsetAngle = self.rand() * Math.PI * 2;
      const targetPos: Vec3 = {
        x: clamp(self.game.player.x + Math.cos(offsetAngle) * 42, -BLACKOWL_HALF + 20, BLACKOWL_HALF - 20),
        y: 0,
        z: clamp(self.game.player.z + Math.sin(offsetAngle) * 42, -BLACKOWL_HALF + 20, BLACKOWL_HALF - 20),
      };
      const ev = self.director.triggerEvent(targetPos, self.currentDistrict);
      onEventStarted(self, ev);
    }


    self.game.hooks.event('bw-dialogue-resolved', {
      bw: Math.round(choice.bwReward * dlg.rewardScale),
      xp: Math.round(choice.xpReward * dlg.rewardScale),
      scriptId: dlg.script.id,
      reputationDelta: choice.reputationDelta,
      district: self.currentDistrict,
      effect: choice.effect,
    });
    self.handleMissionOutcome(self.missions.recordEvent('dialogue', 1));
  }

export function closeDialogue(
    self: BlackWorldController,): void {
    self.activeDialogue = null;
  }

