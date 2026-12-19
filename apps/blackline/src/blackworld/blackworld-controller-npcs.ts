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
import { callRadioBackup } from './blackworld-controller-spawn.ts';
import { bark } from './blackworld-controller-step.ts';

export function stepNpcs(
    self: BlackWorldController,dt: number): void {
    const p = self.game.player;
    const now = self.game.time;
    const shootoutActive = self.director.active !== null;
    const playerFiredRecently = now - self.lastPlayerShot < 4.5;
    const recentlyWonShootout = now - self.lastShootoutWonAt < 10;
    const diff = self.difficulty;
    const movingBodies = self.movingBodiesBuf;
    movingBodies.length = 0;
    const vBodies = self.vehicles.movingBodies();
    const tBodies = self.trams.movingBodies();
    for (let i = 0; i < vBodies.length; i++) movingBodies.push(vBodies[i]);
    for (let i = 0; i < tBodies.length; i++) movingBodies.push(tBodies[i]);

    const playerTramBoxes = self.trams.getPlayerUnitColliders();
    // Reconstruit les colliders dynamiques UNE fois par pas dans un tampon réutilisé.
    const baseDynProps = self.game.dynamicCollisionBoxes();
    let dynProps: Box[];
    if (playerTramBoxes.length > 0) {
      dynProps = self.dynPropsBuf;
      dynProps.length = 0;
      for (let i = 0; i < baseDynProps.length; i++) dynProps.push(baseDynProps[i]);
      for (let i = 0; i < playerTramBoxes.length; i++) dynProps.push(playerTramBoxes[i]);
    } else {
      dynProps = baseDynProps;
    }

    self.actorGrid.rebuild(self.game.actors);

    const lookX = -Math.sin(p.yaw);
    const lookZ = -Math.cos(p.yaw);

    // Vue synthétique des pairs (pool sans allocation) pour les discussions sociales inter-PNJ
    const peers = self.npcPeersBuf;
    peers.length = 0;
    let peerIdx = 0;
    for (const n of self.npcs.values()) {
      if (!n.actor.alive) continue;
      let peer = self.npcPeerPool[peerIdx];
      const busy = n.posture !== 'calm' || n.routine?.activity === 'social_chat';
      if (!peer) {
        peer = { id: n.actor.id, x: n.actor.x, z: n.actor.z, role: n.role, busy };
        self.npcPeerPool[peerIdx] = peer;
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
    const occupiedCombatGoals = self.npcGoalsBuf;
    occupiedCombatGoals.length = 0;
    let goalIdx = 0;
    for (const n of self.npcs.values()) {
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
          let fallback = self.npcGoalPool[goalIdx];
          if (!fallback) {
            fallback = { x: n.actor.x, z: n.actor.z };
            self.npcGoalPool[goalIdx] = fallback;
          } else {
            fallback.x = n.actor.x;
            fallback.z = n.actor.z;
          }
          goalIdx++;
          occupiedCombatGoals.push(fallback);
        }
      }
    }

    const cheerFocus = self.minigames.cheeringFocus(now);

    for (const npc of self.npcs.values()) {
      const a = npc.actor;
      if (!a.alive) {
        a.respawnTime -= dt;
        if (!npc.bodyFadeTriggered && a.respawnTime <= 1.65) {
          npc.bodyFadeTriggered = true;
          self.game.effects.bodyFade({ x: a.x, y: a.y, z: a.z });
        }
        continue;
      }

      if (self.activeDialogue?.npcId === a.id) {
        a.vx = 0;
        a.vz = 0;
        continue;
      }

      const dPlayer = distance(a, p);
      const visEntry = self.game.visuals.get(a.id);
      const lodTier = visEntry?.lod;
      const inActiveCombat =
        Boolean(npc.target?.alive) ||
        now < npc.provokedUntil ||
        npc.posture === 'hostile' ||
        npc.posture === 'flanking' ||
        npc.posture === 'taking_cover' ||
        npc.posture === 'defending' ||
        npc.posture === 'fleeing' ||
        Boolean(self.director.active?.targetIds.includes(a.id));

      // Cadence 120 Hz stricte sous 58 m et en combat actif ; au-delà de 58 m,
      // abaissement à 60 Hz (58-170 m) puis 30 Hz (LOD far/cull ou >= 170 m).
      let simDt = dt;
      if (dPlayer >= 58 && !inActiveCombat) {
        const targetStep = lodTier === 'far' || lodTier === 'cull' || dPlayer >= 170 ? 1 / 30 : 1 / 60;
        npc.simAccum = (npc.simAccum ?? 0) + dt;
        if (npc.simAccum + 1e-6 < targetStep) continue;
        simDt = Math.min(0.05, npc.simAccum);
        // BL-62 : conserve le reste de l'accumulateur pour éviter le ralenti des PNJ lointains.
        npc.simAccum = Math.max(0, npc.simAccum - targetStep);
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
        npc.nextThink = now + thinkInterval + self.rand() * 0.08;
        const distSpec = DISTRICTS[districtAt(a.x, a.z)];
        const eyeA = self.eyeABuf;
        eyeA.x = a.x;
        eyeA.y = a.y + 1.55;
        eyeA.z = a.z;
        const eyeP = self.eyePBuf;
        eyeP.x = p.x;
        eyeP.y = p.y + 1.55;
        eyeP.z = p.z;
        const sightRange = npc.role === 'enemy' ? 58 * diff.sightMult : 58;
        // Règle absolue transports : lorsque le joueur conduit un tramway ou un bus, AUCUN ennemi ne détecte,
        // ne provoque ni n'attaque le véhicule ou le conducteur.
        const tramDriverProtected = (self.trams.isPlayerDriving || self.metro.isPlayerDriving || self.buses.isPlayerDriving) && npc.role === 'enemy';
        const canSeeP = !tramDriverProtected && dPlayer < sightRange && visible(eyeA, eyeP, self.city.map.props);
        const toNpcX = (a.x - p.x) / Math.max(0.1, dPlayer);
        const toNpcZ = (a.z - p.z) / Math.max(0.1, dPlayer);
        // Viser réellement : le simple fait d'être à moins de 16 m ne suffit plus.
        const playerAimingAtNpc = !tramDriverProtected && self.game.aimDown && canSeeP && toNpcX * lookX + toNpcZ * lookZ > 0.94;
        const damagedByPlayer = !tramDriverProtected && now - (a.damageFrom.get(p.id) ?? -99) < 8;
        const eventTarget = !tramDriverProtected && (self.director.active?.targetIds.includes(a.id) ?? false);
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
          for (const other of self.npcs.values()) {
            if (!other.actor.alive || other.role === 'enemy' || other.role === 'citizen') continue;
            const d = distance(a, other.actor);
            if (d < 54) {
              self.eyeOtherBuf.x = other.actor.x;
              self.eyeOtherBuf.y = other.actor.y + 1.5;
              self.eyeOtherBuf.z = other.actor.z;
              if (visible(eyeA, self.eyeOtherBuf, self.city.map.props)) {
                nearbyOpponents++;
                if (d < nearestOpponentD) {
                  nearestOpponentD = d;
                  nearestOpponent = other.actor;
                }
              }
            }
          }
        } else {
          for (const other of self.npcs.values()) {
            if (!other.actor.alive || other.role !== 'enemy') continue;
            const otherCombat =
              other.posture === 'hostile' || other.posture === 'flanking' || other.posture === 'taking_cover';
            if (!otherCombat) continue;
            const d = distance(a, other.actor);
            if (d < 54) {
              nearbyHostiles++;
              self.eyeOtherBuf.x = other.actor.x;
              self.eyeOtherBuf.y = other.actor.y + 1.5;
              self.eyeOtherBuf.z = other.actor.z;
              if (
                d < nearestEnemyD &&
                visible(eyeA, self.eyeOtherBuf, self.city.map.props)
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
          districtReputation: self.reputation[distSpec.id] ?? 0,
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
          callRadioBackup(self, npc);
        }

        if (decision.shouldWarnPlayer && now - npc.warnedAt > 30 && now - self.lastNoticeAt > 4) {
          npc.warnedAt = now;
          self.lastNoticeAt = now;
          self.game.hooks.event('notice', {
            text: `${a.name} vous observe avec méfiance — reculez ou préparez-vous au combat !`,
          });
        }

        // Réaction sociale chaleureuse des citoyens à haute réputation / célébration
        if (
          npc.role === 'citizen' &&
          dPlayer < 7.5 &&
          now - npc.greetedAt > 35 &&
          (decision.socialMood === 'celebrating' || (decision.socialMood === 'friendly' && self.rand() < 0.08))
        ) {
          npc.greetedAt = now;
          self.game.hooks.event('notice', {
            text:
              decision.socialMood === 'celebrating'
                ? `${a.name} vous applaudit : « Bravo ! Le quartier est en sécurité ! »`
                : `${a.name} vous salue : « Merci de veiller sur ${DISTRICTS[self.currentDistrict].short} ! »`,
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
          const activeEv = self.director.active;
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
            const bossNpc = self.npcs.get(activeEv.bossTargetId);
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
                self.city.map.props,
                occupiedCombatGoals
              );
              npc.goal = picked.goal;
              npc.tacticalGoalUntil = now + 2.6 + (a.id % 3) * 0.35;
            }
          }
        } else if (decision.shouldAttackPlayer && p.alive) {
          // Défenseur provoqué par un tir direct du joueur
          npc.routine = null;
          const vis = self.game.visuals.get(a.id);
          if (vis) vis.weapon.visible = true;
          npc.target = canSeeP ? p : null;
          if (now >= npc.tacticalGoalUntil) {
            const picked = pickDistributedCombatGoal(combatUnit, p, self.city.map.props, occupiedCombatGoals);
            npc.goal = picked.goal;
            npc.tacticalGoalUntil = now + 2.4;
          }
        } else if (decision.shouldAttackEnemies) {
          npc.routine = null;
          const vis = self.game.visuals.get(a.id);
          if (vis && npc.role === 'defender') vis.weapon.visible = true;
          npc.target = nearestEnemy;
          const activeEv = self.director.active;
          const isMedic = npc.role === 'defender' && (npc.wardrobe === 'rescue_agent' || npc.wardrobe === 'medic');
          if (isMedic && activeEv?.kind === 'protect_citizens' && now >= npc.tacticalGoalUntil) {
            const vip = activeEv.protectedIds
              .map((pid) => self.npcs.get(pid))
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
              self.city.map.props,
              occupiedCombatGoals
            );
            npc.goal = picked.goal;
            npc.tacticalGoalUntil = now + 2.4 + (a.id % 3) * 0.3;
          } else if (!nearestEnemy && now >= npc.tacticalGoalUntil) {
            // Sans vue directe sur un ennemi, manœuvre autour du dernier hostile actif ou patrouille en éventail
            let closestThreat: Actor | null = null;
            let bestTd = 95;
            for (const other of self.npcs.values()) {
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
                self.city.map.props,
                occupiedCombatGoals
              );
              npc.goal = picked.goal;
              npc.tacticalGoalUntil = now + 2.8;
            }
          }
        } else if (decision.shouldShelter || decision.shouldFlee || panicking) {
          npc.routine = null;
          npc.target = null;
          if (npc.protectEventId && self.director.active?.id === npc.protectEventId) {
            let guard: OpenWorldNpc | undefined;
            for (const d of self.npcs.values()) {
              if (d.actor.alive && d.role === 'defender' && distance(d.actor, a) < 34) {
                guard = d;
                break;
              }
            }
            npc.goal = guard ? { x: guard.actor.x, z: guard.actor.z } : findNearestShelter(a, self.city.buildings, 95, a.id, (x, z) => circleBlocked({ x, z }, 0.4, self.city.map.props, a.y, 1.63));
          } else {
            const shelter = findNearestShelter(a, self.city.buildings, 95, a.id, (x, z) => circleBlocked({ x, z }, 0.4, self.city.map.props, a.y, 1.63));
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
            npc.routine = pickNextRoutine(npc.role, a.id, a, self.city, self.rand, peers, npc.wardrobe, realTimeHours());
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
            npc.routine = pickNextRoutine(npc.role, a.id, a, self.city, self.rand, peers, npc.wardrobe, realTimeHours());
            npc.goal = npc.routine.goal;
          }
          const vis = self.game.visuals.get(a.id);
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
        npc.nextPath = now + (inCombatMove ? 2.2 : 6.0) + self.rand() * 0.8;
        npc.path = self.nav.path(a, npc.goal, self.city.map.props);
        npc.waypoint = 0;
        npc.pathGoal = { x: npc.goal.x, z: npc.goal.z };
      }

      const nearCols = combineCollisionBoxes(self.city.map.props, dynProps, a, 12, self.nearColsBuf);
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
            self.probeBufB.x = (a.x + candX) * 0.5;
            self.probeBufB.z = (a.z + candZ) * 0.5;
            self.probeBufC.x = candX;
            self.probeBufC.z = candZ;
            if (
              !circleBlocked(self.probeBufB, 0.44, nearCols, a.y, 1.63) &&
              !circleBlocked(self.probeBufC, 0.44, nearCols, a.y, 1.63)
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
        self.probeBufB.x = ox;
        self.probeBufB.z = oz;
        return circleBlocked(self.probeBufB, r, nearCols, a.y, 1.63);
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
        const offsets = preferredSign > 0 ? self.fanEven : self.fanOdd;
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
            npc.strafe = self.rand() > 0.5 ? 1 : -1;
            npc.strafeUntil = now + 1.1 + self.rand();
          }
          const sx = (dz / Math.max(1, d)) * npc.strafe;
          const sz = (-dx / Math.max(1, d)) * npc.strafe;
          self.probeBufB.x = a.x + sx * 1.25;
          self.probeBufB.z = a.z + sz * 1.25;
          if (circleBlocked(self.probeBufB, 0.44, nearCols, a.y, 1.55)) {
            npc.strafe = (npc.strafe * -1) as 1 | -1;
            npc.strafeUntil = now + 0.9;
          }
          mx = (dz / Math.max(1, d)) * npc.strafe * 0.68;
          mz = (-dx / Math.max(1, d)) * npc.strafe * 0.68;
        }

        const eyeSelf = self.eyeABuf;
        eyeSelf.x = a.x;
        eyeSelf.y = a.y + 1.55;
        eyeSelf.z = a.z;
        const eyeTgt = self.eyeOtherBuf;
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
          visible(eyeSelf, eyeTgt, self.city.map.props, dynProps) &&
          !friendlyInLine(a, t, self.game.actors)
        ) {
          const acc = npc.role === 'enemy' ? 0.052 * diff.enemySpreadMult : 0.04;
          const tx = dx + (self.rand() - 0.5) * acc * d;
          const tz = dz + (self.rand() - 0.5) * acc * d;
          const ty = dy + (self.rand() - 0.5) * acc * d * 0.4;
          const len = Math.max(0.01, Math.hypot(tx, ty, tz));
          self.game.shoot(a, { x: tx / len, y: ty / len, z: tz / len });
          a.fireTime = a.weapon.fireInterval * 1.6;
          if (--npc.burstLeft <= 0) {
            npc.burstLeft = a.weapon.automatic ? 3 : 1;
            npc.burstPause = (0.42 + self.rand() * 0.35) * (npc.role === 'enemy' ? diff.reactionMult : 1);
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
        if (dodge.urgency > 0.6 && now - npc.barkedAt > 8) bark(self, npc, 'near_miss');
      }

      // Séparation ferme entre acteurs proches via la grille spatiale 8 m (O(1) au lieu de O(N))
      const nearbyActors = self.actorGrid.query(a.x, a.z, 2.6, self.nearbyActorsBuf);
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
        self.city.map.width,
        self.city.map.depth,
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
        self.city.map.width,
        self.city.map.depth,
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
        self.city.map.width,
        self.city.map.depth,
        actorH,
        (x, z) => isInHarborWater(x, z, 0.8) || waterLevelAt(x, z) !== null
      );
      // Garde-fou physique spécifique tramways (empêche tout PNJ de traverser ou s'incruster dans une rame)
      const tramPush = self.trams.pushActorOutOfTrams(unstuckRaw, 0.46);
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
            self.city.map.width,
            self.city.map.depth,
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

