import * as T from 'three';
import type { Game } from '../game.ts';
import { circleBlocked, clamp, damp } from '../math.ts';
import type { Box, Vec3 } from '../types.ts';
import type { BlackowlCityData } from './city-generator.ts';
import { BLACKOWL_HALF } from './districts.ts';
import {
  PLATFORM_HEIGHT,
  RAIL_TOP_Y,
  sampleTrack,
  TRAM_FLOOR_Y,
  TRAM_LENGTH,
  TRAM_LINES,
  TRAM_ROOF_Y,
  TRAM_WIDTH,
  type TramDirection,
  type TramLineId,
  type TramNetworkData,
  type TramStopSpec,
  type TramTrack,
} from './tram-layout.ts';
import {
  areDoorsOpenOrMoving,
  computeAiTramNotch,
  computeTramArticulation,
  createTramPhysicsState,
  setTramDoors,
  setTramReverser,
  stepTramNotch,
  stepTramPhysics,
  type TramArticulation,
  type TramNotch,
  type TramPhysicsState,
  type TramReverser,
  type TramSignalAspect,
} from './tram-physics.ts';
import { buildTramVisual, type TramVisual } from './tram-mesh.ts';
import { TramInfrastructure, type CrossingSignalState } from './tram-rails.ts';
import {
  TramDiamondInterlock,
  TramSwitchController,
  type SwitchUnitProbe,
  type UpcomingSwitchHud,
} from './tram-switches.ts';
import { TRAM_LOD, visualTier, type VisualTier } from './visual-lod.ts';
import { waterLevelAt, worldGroundHeightAt } from './terrain.ts';
import { predictForwardClearance3D } from './vehicle-collision-3d.ts';
import { animateOnboardPassengers, buildDetailedVehiclePassengerMesh, disposeOccupantGroup } from './vehicle-occupant-mesh.ts';

import type { TramSystem } from './tram-controller.ts';

export type TramCameraMode = 'cab' | 'exterior' | 'interior';
export type TramConsoleAction =
  | 'throttle_up'
  | 'throttle_down'
  | 'emergency'
  | 'bell'
  | 'horn'
  | 'doors_auto'
  | 'doors_left'
  | 'doors_right'
  | 'reverser'
  | 'headlights'
  | 'wipers'
  | 'announce'
  | 'toggle_switch'
  | 'camera'
  | 'exit';

export interface TramHudSnapshot {
  mode: 'driver' | 'passenger';
  lineId: TramLineId;
  lineColor: string;
  unitCode: string;
  destination: string;
  speedKmh: number;
  speedLimitKmh: number;
  nextSpeedLimitKmh: number;
  distToNextLimit: number;
  notch: TramNotch;
  reverser: TramReverser;
  movingDir: 'forward' | 'reverse' | 'stopped';
  doorsLeft: boolean;
  doorsRight: boolean;
  doorsMoving: boolean;
  emergencyBrake: boolean;
  overspeed: boolean;
  atpIntervening: boolean;
  headlights: boolean;
  wipers: boolean;
  signalAspect: TramSignalAspect;
  nextStopName: string;
  distToNextStop: number;
  alignedAtStop: string | null;
  passengersOnboard: number;
  cameraMode: TramCameraMode;
  onDepotSiding: boolean;
  stopRequested: boolean;
  upcomingSwitch: UpcomingSwitchHud | null;
}

export interface TramMapMarker {
  id: string;
  lineId: TramLineId;
  x: number;
  z: number;
  yaw: number;
  isPlayer: boolean;
  isDepotParked: boolean;
}

export interface TramPromptOption {
  kind: 'tram_drive' | 'tram_passenger' | 'tram_exit';
  label: string;
  sublabel: string;
  unitId: string;
}

export interface ActiveCrossingBlock {
  x: number;
  z: number;
  tramAxis: 'x' | 'z';
  halfSpan: number;
}

export interface OnboardPassengerVisual {
  group: T.Group;
  slotIndex: number;
  carIndex: 0 | 1 | 2;
  baseYaw: number;
  phase: number;
}

export interface TramUnit {
  id: string;
  code: string;
  lineId: TramLineId;
  kind: 'ai' | 'depot';
  direction: TramDirection;
  track: TramTrack;
  state: TramPhysicsState;
  visual: TramVisual;
  art: TramArticulation;
  /** Boîtes de collision dynamiques des 3 caisses. */
  boxes: [Box, Box, Box];
  /** Arrêt actuellement desservi par l'IA (dwell timer). */
  aiDwellTimer: number;
  aiLastStopId: string | null;
  /** Arrêts déjà récompensés par le joueur sur le trajet courant. */
  servedStopIds: Set<string>;
  /** Vrai si le joueur a pris cette rame en main (pilote ou récemment pilotée). */
  playerOwned: boolean;
  /** Passagers PNJ rendus à l'intérieur des caisses. */
  passengers: OnboardPassengerVisual[];
  lod?: VisualTier;
  /** Horloge anti-spam pour gong IA / étincelles pantographe. */
  bellCooldown: number;
  sparkCooldown: number;
}

/** Crée une figurine articulée détaillée de passager PNJ embarqué à l'intérieur du tramway. */
export function buildOnboardPassengerMesh(
  seed: number,
  seated: boolean,
  ownedGeos: T.BufferGeometry[],
  ownedMats: T.Material[]
): T.Group {
  return buildDetailedVehiclePassengerMesh(seed, seated, ownedGeos, ownedMats);
}

/**
 * Expulse latéralement un piéton/PNJ s'il pénètre l'empreinte OBB d'une caisse de tramway
 * (empêche les PNJ de traverser ou s'incruster dans une rame à l'arrêt ou en marche).
 */
export function pushPointOutOfTramBoxes(
  pos: { x: number; z: number },
  radius: number,
  boxes: readonly Box[]
): { x: number; z: number; pushed: boolean } {
  let x = pos.x;
  let z = pos.z;
  let pushed = false;

  for (let pass = 0; pass < 2; pass++) {
    let passMoved = false;
    for (const b of boxes) {
      const rot = b.rotY ?? 0;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const dx = x - b.x;
      const dz = z - b.z;
      // Convention pointInBoxXZ (math.ts)
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      const hw = b.w * 0.5 + radius + 0.14;
      const hd = b.d * 0.5 + radius + 0.14;
      if (Math.abs(lx) < hw && Math.abs(lz) < hd) {
        const penX = hw - Math.abs(lx);
        const penZ = hd - Math.abs(lz);
        let nlx = lx;
        let nlz = lz;
        // Privilégie la sortie latérale vers le quai/trottoir sauf si juste devant le nez/arrière
        if (penX <= penZ + 0.85) {
          nlx = (lx >= 0 ? 1 : -1) * (hw + 0.22);
        } else {
          nlz = (lz >= 0 ? 1 : -1) * (hd + 0.22);
        }
        x = b.x + nlx * cos + nlz * sin;
        z = b.z - nlx * sin + nlz * cos;
        pushed = true;
        passMoved = true;
      }
    }
    if (!passMoved) break;
  }

  return { x, z, pushed };
}


export function stepTramSystem(
    self: TramSystem,dt: number, eveningFactor: number, dynamicObstacles: readonly Box[] = []): void {
    const playerPos = self.game.player;
    self.passengerAnimClock += dt;

    // 1. Calcul de l'état des 16 croisements routiers (feux R24 clignotants & signaux R17)
    self.activeCrossingsCache.length = 0;
    let nearestActiveCrossingDist = Infinity;

    for (let i = 0; i < self.network.allCrossings.length; i++) {
      const cr = self.network.allCrossings[i];
      let approaching = false;
      for (const u of self.units) {
        if (u.track.mergeInto || u.lineId !== cr.lineId) continue;
        const cS = u.direction === 'outbound' ? cr.outboundS : cr.inboundS;
        const delta = cS - u.state.s;
        if (delta > -22 && delta < 48 && Math.abs(u.state.speed) > 0.4) {
          approaching = true;
          break;
        }
      }
      self.crossingStates[i].active = approaching;
      // R17 : feu rouge (stop) pour la circulation routière à l'approche d'une rame.
      self.crossingStates[i].outboundAspect = approaching ? 'stop' : 'proceed';
      self.crossingStates[i].inboundAspect = approaching ? 'stop' : 'proceed';
      if (approaching) {
        self.activeCrossingsCache.push({
          x: cr.x,
          z: cr.z,
          tramAxis: cr.tramAxis,
          halfSpan: cr.tramRoadHalfW + 3.8,
        });
        const dP = Math.hypot(cr.x - playerPos.x, cr.z - playerPos.z);
        if (dP < nearestActiveCrossingDist) nearestActiveCrossingDist = dP;
      }
    }
    self.infrastructure.updateSignals(dt, self.crossingStates, eveningFactor);

    self.crossingBellTimer -= dt;
    if (nearestActiveCrossingDist < 36 && self.crossingBellTimer <= 0) {
      self.crossingBellTimer = 0.55;
      self.game.audio.tramCrossingBell?.(nearestActiveCrossingDist);
    }

    // 2. Enclenchement intelligent des 4 aiguillages + tronc commun + 3 croisements T1×T2
    const switchProbes = self.units.map((u) => probeFor(self, u));
    self.switches.update(dt, switchProbes);
    self.diamondInterlock.update(switchProbes);
    self.infrastructure.updateSwitches(self.switches.states);

    // 3. Mise à jour physique, IA, cantonnement inter-lignes, aiguillages et rendu des rames
    let audioUnit: TramUnit | null = self.drivingUnit ?? self.passengerUnit;
    let audioUnitDist = audioUnit ? 0 : Infinity;
    let audioRailJoint = false;

    for (let uIdx = 0; uIdx < self.units.length; uIdx++) {
      const u = self.units[uIdx];
      const uProbe = switchProbes[uIdx];
      const isDriver = u === self.drivingUnit;
      u.bellCooldown = Math.max(0, u.bellCooldown - dt);
      u.sparkCooldown = Math.max(0, u.sparkCooldown - dt);

      // Cantonnement intra-ligne + inter-lignes (tronc commun z = 0, croisements T1×T2 et bouclier spatial OBB)
      let clearAhead = 250;
      const travelSign: 1 | -1 = u.state.speed < -0.05 ? -1 : u.state.reverser < 0 ? -1 : 1;
      for (const other of self.units) {
        if (other === u) continue;
        if (other.track === u.track) {
          const ahead = (other.state.s - u.state.s) * travelSign - TRAM_LENGTH;
          if (ahead > -4 && ahead < clearAhead) {
            clearAhead = Math.max(0, ahead);
          }
          continue;
        }
        // Bouclier spatial universel sur trajectoire future : protège croisements/convergences sans bloquer les voies parallèles inverses (3 m)
        const oMid = other.art.cars[1];
        const roughDist = Math.hypot(oMid.x - u.art.cars[1].x, oMid.z - u.art.cars[1].z);
        if (roughDist > 110) continue;

        for (let d = 12; d <= 76; d += 4) {
          if (d - 14 >= clearAhead) break;
          const probeS = u.state.s + travelSign * d;
          if (probeS <= 0 || probeS >= u.track.length) break;
          const pt = sampleTrack(u.track, probeS);
          const oTravelSign = other.state.speed < -0.05 ? -1 : other.state.reverser < 0 ? -1 : 1;
          let hit = false;
          for (const oc of other.art.cars) {
            if (Math.abs(oc.y - pt.y) >= 2.2) continue;
            const ocMotionYaw = oTravelSign < 0 ? oc.yaw + Math.PI : oc.yaw;
            const dirDot = Math.cos(ocMotionYaw - pt.yaw);
            const dist = Math.hypot(oc.x - pt.x, oc.z - pt.z);
            // Deux rames en sens inverse sur double voie parallèle (entraxe 3,0 m, toutes lignes T1/T2/T3) se croisent librement
            if (dirDot < -0.6 && dist >= 2.48) {
              continue;
            }
            // Voie parallèle de même sens ou rame garée en remisage : gabarit exact (2,55 m) pour éviter les faux arrêts
            const safeRad = dirDot > 0.6 ? 2.55 : 3.5;
            if (dist < safeRad) {
              hit = true;
              break;
            }
          }
          if (hit) {
            clearAhead = Math.min(clearAhead, Math.max(0, d - 16));
            break;
          }
        }
      }

      // Anti-transpercement OBB 3D universel : freine & fait tinter le gong devant tout bus / camion / voiture sur les rails
      if (dynamicObstacles.length > 0 && Math.abs(u.state.speed) > 0.05) {
        const frontCar = travelSign > 0 ? u.art.cars[0] : u.art.cars[2];
        const effYaw = travelSign > 0 ? frontCar.yaw : frontCar.yaw + Math.PI;
        const noseOrigin = {
          x: frontCar.x + Math.sin(effYaw) * 3.8,
          y: frontCar.y,
          z: frontCar.z + Math.cos(effYaw) * 3.8,
        };
        const clr = predictForwardClearance3D(noseOrigin, effYaw, 1.55, 38, dynamicObstacles, 2.5);
        if (clr.blockingBox) {
          clearAhead = Math.min(clearAhead, Math.max(0, clr.dist - 2.2));
          if (!isDriver && u.bellCooldown <= 0 && clr.dist < 24 && Math.abs(u.state.speed) > 1.2) {
            u.bellCooldown = 2.8;
            const dP = Math.hypot(frontCar.x - playerPos.x, frontCar.z - playerPos.z);
            if (dP < 52) self.game.audio.tramBell?.(dP);
          }
        }
      }

      // Sécurité piéton pour rames IA : freine et fait tinter le gong si le joueur traverse devant
      if (!isDriver && u.kind === 'ai' && !self.isPlayerInTram) {
        const nose = u.art.cars[0];
        const fx = Math.sin(nose.yaw);
        const fz = Math.cos(nose.yaw);
        const dx = playerPos.x - nose.x;
        const dz = playerPos.z - nose.z;
        const fwdDist = dx * fx + dz * fz;
        const latDist = Math.abs(-dx * fz + dz * fx);
        if (fwdDist > 2.5 && fwdDist < 22 && latDist < 1.9) {
          clearAhead = Math.min(clearAhead, Math.max(0, fwdDist - 4.5));
          if (u.bellCooldown <= 0 && Math.abs(u.state.speed) > 1.0) {
            u.bellCooldown = 2.6;
            self.game.audio.tramBell?.(Math.hypot(dx, dz));
          }
        }
      }

      // Conduite IA régulière des 6 rames commerciales
      if (!isDriver && u.kind === 'ai') {
        const stopInfo = self.findNextStop(u);
        const atNewStop = stopInfo.aligned && stopInfo.stop.id !== u.aiLastStopId;

        if (u.aiDwellTimer > 0) {
          u.aiDwellTimer -= dt;
          u.state.notch = 0;
          u.state.speed = 0;
          if (u.aiDwellTimer <= 1.5 && u.state.doorsRightTarget) {
            setTramDoors(u.state, 'right', false);
            const dP = Math.hypot(u.art.cars[1].x - playerPos.x, u.art.cars[1].z - playerPos.z);
            if (dP < 42) self.game.audio.tramDoor?.(false, dP);
          }
          if (u.aiDwellTimer <= 0) {
            u.aiLastStopId = stopInfo.stop.id;
            // Si le joueur était passager et avait demandé l'arrêt, notification de départ
            if (u === self.passengerUnit) self.passengerStopRequested = false;
            // Retournement automatique au terminus vers la voie inverse (T1 & T2) !
            const lineStops = self.network.lines[u.lineId].stops;
            const endOutId = lineStops[lineStops.length - 1].id;
            const endInId = lineStops[0].id;
            const isEndTerminus =
              (u.direction === 'outbound' && stopInfo.stop.id === endOutId) ||
              (u.direction === 'inbound' && stopInfo.stop.id === endInId);
            if (isEndTerminus) {
              flipUnitDirection(self, u);
            }
          }
        } else if (atNewStop && Math.abs(u.state.speed) < 0.7 && stopInfo.dist < 2.4 + Math.abs(u.state.speed) * 1.4) {
          // Tolérance d'alignement progressive : plus large à vitesse résiduelle élevée
          // (évite les arrêts manqués), resserrée à l'arrêt (précision quai de 24 m).
          let aheadTramGap = Infinity;
          for (const other of self.units) {
            if (other === u || other.kind !== 'ai' || other.lineId !== u.lineId || other.direction !== u.direction) continue;
            const diff = other.state.s - u.state.s;
            if (diff > 0 && diff < aheadTramGap) aheadTramGap = diff;
          }
          u.state.speed = 0;
          u.state.notch = 0;
          u.aiDwellTimer = aheadTramGap < 260 ? 10.5 : aheadTramGap > 620 ? 5.2 : 7.5;
          setTramDoors(u.state, 'right', true);
          const dP = Math.hypot(u.art.cars[1].x - playerPos.x, u.art.cars[1].z - playerPos.z);
          if (dP < 42) self.game.audio.tramDoor?.(true, dP);
          if (u === self.passengerUnit) {
            self.game.audio.tramStationChime?.();
            self.game.hooks.event('notice', { text: `Station ${stopInfo.stop.name} · Portes ouvertes ([E] pour descendre)` });
          }
          // Flux réaliste de montée / descente des passagers PNJ
          const nextCount = clamp(u.passengers.length + ((self.passengerSeed % 5) - 2), 2, 11);
          self.syncUnitPassengers(u, nextCount);
        } else {
          u.state.notch = computeAiTramNotch(u.state, stopInfo.dist, stopInfo.stop.id !== u.aiLastStopId);
          if (stopInfo.dist > 35 && u.aiLastStopId === stopInfo.stop.id) {
            u.aiLastStopId = null;
          }
        }
      }

      // Signal d'aiguillage ferroviaire + enclenchement des 3 croisements perpendiculaires T1×T2
      const swSig = self.switches.signalForUnit(uProbe);
      const diamondSig = self.diamondInterlock.signalForUnit(uProbe);
      let effectiveAspect: TramSignalAspect = swSig.aspect;
      let effectiveDistToSignal = swSig.distToSignal;
      if (diamondSig.aspect === 'stop') {
        effectiveAspect = 'stop';
        effectiveDistToSignal = Math.min(effectiveDistToSignal, diamondSig.distToStopLine);
        clearAhead = Math.min(clearAhead, Math.max(0, diamondSig.distToStopLine + 4));
      } else if (swSig.aspect === 'stop') {
        clearAhead = Math.min(clearAhead, Math.max(0, swSig.distToSignal + 4));
      }
      const prevS = u.state.s;

      // Entrées continues joueur (Z avancer / S freiner-reculer + maintien boutons HUD/tactile)
      let driverInput: { throttle: number; brake: number } | undefined;
      if (isDriver) {
        const binds = self.game.settings.bindings;
        const fwd =
          (binds?.forward ?? ['KeyZ', 'KeyW', 'ArrowUp']).some((c) => self.game.keys.has(c)) ||
          self.game.touch.gas ||
          self.game.touch.forward > 0.2 ||
          self.hudDriveHold === 'forward';
        const bwd =
          (binds?.back ?? ['KeyS', 'ArrowDown']).some((c) => self.game.keys.has(c)) ||
          self.game.touch.brake ||
          self.game.touch.forward < -0.2 ||
          self.hudDriveHold === 'reverse';
        driverInput = { throttle: fwd ? 1 : 0, brake: bwd ? 1 : 0 };
      }

      // Intégration physique pure
      const res = stepTramPhysics(u.state, {
        dt,
        track: u.track,
        clearAheadDist: clearAhead,
        signalAspect: effectiveAspect,
        distToSignal: effectiveDistToSignal,
        isPlayer: isDriver,
        driverInput,
        halfLength: TRAM_LENGTH * 0.5,
      });

      // Bascule dynamique de branche T1 ↔ T2 lorsqu'une rame pilotée franchit un aiguillage divergent manœuvré
      if (isDriver) {
        const transfer = self.switches.checkDynamicBranchTransfer(uProbe, prevS, u.state.s);
        if (transfer) {
          const targetLine = self.network.lines[transfer.targetLineId];
          u.lineId = targetLine.id;
          u.direction = transfer.targetDirection;
          u.track = transfer.targetDirection === 'outbound' ? targetLine.outbound : targetLine.inbound;
          u.state.s = clamp(transfer.targetS, 14, u.track.length - 14);
          u.visual.setDestinationText(
            u.direction === 'outbound' ? targetLine.meta.outboundLabel : targetLine.meta.inboundLabel
          );
          self.game.audio.burst(0.09, 640, 0.15);
          self.game.hooks.event('notice', {
            text: `Bifurcation franchie — Vous circulez désormais sur la Ligne ${targetLine.id} !`,
          });
        }
      }

      // Aiguillage automatique d'insertion sur la ligne principale (T1 ou T2) en sortant d'une voie de dépôt !
      if (u.track.mergeInto && u.state.s >= u.track.length - 13.0 && u.state.speed > 0.1) {
        const targetLine = self.network.lines[u.track.mergeInto.lineId];
        const targetDir = u.track.mergeInto.direction;
        const mergeMainS = u.track.mergeInto.mainS;
        const mainTrack = targetDir === 'outbound' ? targetLine.outbound : targetLine.inbound;
        const targetS = Math.max(18, Math.min(mainTrack.length - 18, mergeMainS));
        const mergeBlocked = self.units.some(
          (other) => other !== u && other.track === mainTrack && Math.abs(other.state.s - targetS) < TRAM_LENGTH + 12
        );
        if (!mergeBlocked) {
          u.lineId = targetLine.id;
          u.direction = targetDir;
          u.track = mainTrack;
          // Recale exactement à l'abscisse de raccordement
          u.state.s = targetS;
          if (isDriver) {
            self.game.audio.burst(0.08, 680, 0.14);
            self.game.hooks.event('notice', { text: `Aiguillage franchi — Vous circulez désormais sur la Ligne ${targetLine.id} !` });
          }
        } else {
          u.state.speed = 0;
        }
      }

      // Si le joueur arrive au terminus de la ligne principale, annonce automatique d'inversion possible
      if (isDriver && res.atTrackEnd && !u.track.mergeInto) {
        u.servedStopIds.clear();
        self.game.hooks.event('notice', { text: 'Terminus atteint · Appuyez sur [R] (Inverseur) pour repartir dans l’autre sens !' });
      }

      // Annonce automatique de prochaine station à 55 m en conduite joueur
      if (isDriver && Math.abs(u.state.speed) > 2.5) {
        const nextStop = self.findNextStop(u);
        if (nextStop.dist < 58 && nextStop.dist > 40 && self.lastAnnouncedStop !== nextStop.stop.id) {
          self.lastAnnouncedStop = nextStop.stop.id;
          self.game.audio.tramStationChime?.();
        }
      }

      // Cinématique exacte des 4 bogies (sur rails) et 3 caisses articulées
      u.art = computeTramArticulation(u.track, u.state.s);
      const mid = u.art.cars[1];
      const distToPlayer = Math.hypot(mid.x - playerPos.x, mid.z - playerPos.z);
      const tier = visualTier(distToPlayer, u.lod === 'cull' ? undefined : u.lod, TRAM_LOD);
      u.lod = tier;
      u.visual.root.visible = isDriver || u === self.passengerUnit || tier !== 'cull';

      if (u.visual.root.visible) {
        const activeEnd: 0 | 1 = u.state.reverser < 0 ? 1 : 0;
        u.visual.updateVisual(
          u.art,
          u.state,
          dt,
          eveningFactor,
          isDriver || u === self.passengerUnit || tier === 'full',
          isDriver,
          activeEnd
        );
        if (isDriver || u === self.passengerUnit || tier === 'full') {
          animateOnboardPassengers(u.passengers, self.passengerAnimClock, u.state.speed);
        }

        // Étincelles électriques réalistes au pantographe en courbe serrée ou au freinage d'urgence
        if (
          distToPlayer < 95 &&
          u.sparkCooldown <= 0 &&
          Math.abs(u.state.speed) > 3.0 &&
          (u.art.maxCurvature > 0.032 || u.state.emergencyBrake)
        ) {
          u.sparkCooldown = u.state.emergencyBrake ? 0.14 : 0.65;
          const sp = u.visual.pantographTopWorld;
          self.game.effects.emit({ x: sp.x, y: sp.y, z: sp.z }, 7, 0x8beeff, 3.2, 6, 0.025, 0.35);
          if (u.state.emergencyBrake) {
            const b0 = u.art.bogies[0];
            self.game.effects.emit({ x: b0.x, y: RAIL_TOP_Y + 0.06, z: b0.z }, 8, 0xffc864, 3.6, 8, 0.024, 0.3);
          }
        }
      }

      // Mise à jour des 3 boîtes de collision OBB 3D des caisses
      for (let c = 0; c < 3; c++) {
        u.boxes[c].x = u.art.cars[c].x;
        u.boxes[c].y = u.art.cars[c].y;
        u.boxes[c].z = u.art.cars[c].z;
        u.boxes[c].rotY = u.art.cars[c].yaw;
      }

      // Sélection de la rame la plus proche pour la spatialisation audio ferroviaire
      if (!self.isPlayerInTram && distToPlayer < audioUnitDist) {
        audioUnitDist = distToPlayer;
        audioUnit = u;
        audioRailJoint = res.railJointHit;
      } else if (u === audioUnit) {
        audioRailJoint = res.railJointHit;
      }
    }

    // 3. Mise à jour du synthétiseur audio ferroviaire
    if (audioUnit && audioUnitDist < 75) {
      self.game.audio.updateTram?.({
        active: true,
        speed: audioUnit.state.speed,
        throttle: audioUnit.state.notch / 5,
        braking: audioUnit.state.notch < 0 || audioUnit.state.atpIntervening,
        emergency: audioUnit.state.emergencyBrake,
        curveIntensity: audioUnit.art.maxCurvature,
        distance: audioUnitDist,
        interior: self.isPlayerInTram,
        railJointHit: audioRailJoint,
      });
    } else {
      self.game.audio.updateTram?.({
        active: false,
        speed: 0,
        throttle: 0,
        braking: false,
        emergency: false,
        curveIntensity: 0,
        distance: 99,
        interior: false,
        railJointHit: false,
      });
    }
  }

  /** Retourne une rame IA au terminus sur la voie de sens opposé (circulation bidirectionnelle continue T1 & T2). */
export function flipUnitDirection(
    self: TramSystem,u: TramUnit): void {
    const line = self.network.lines[u.lineId];
    const nextDir: TramDirection = u.direction === 'outbound' ? 'inbound' : 'outbound';
    const nextTrack = nextDir === 'outbound' ? line.outbound : line.inbound;
    const occupied = self.units.some(
      (other) => other !== u && other.track === nextTrack && Math.abs(other.state.s - 20) < TRAM_LENGTH + 14
    );
    if (occupied) {
      u.aiDwellTimer = 2.0;
      return;
    }
    u.direction = nextDir;
    u.track = nextTrack;
    u.state.s = 20;
    u.state.speed = 0;
    u.state.notch = 0;
    u.aiLastStopId = nextDir === 'outbound' ? line.stops[0].id : line.stops[line.stops.length - 1].id;
    u.visual.setDestinationText(nextDir === 'outbound' ? line.meta.outboundLabel : line.meta.inboundLabel);
  }

export function probeFor(
    self: TramSystem,u: TramUnit): SwitchUnitProbe {
    return {
      id: u.id,
      lineId: u.lineId,
      direction: u.direction,
      s: u.state.s,
      speed: u.state.speed,
      isDepotSiding: !!u.track.mergeInto,
      isPlayerDriver: u === self.drivingUnit,
      reverser: u.state.reverser,
    };
  }

