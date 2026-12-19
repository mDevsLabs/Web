import * as T from 'three';
import type { Game } from '../game.ts';
import { clamp, damp } from '../math.ts';
import { combineCollisionBoxes } from '../spatial.ts';
import type { Box, Vec3 } from '../types.ts';
import type { BlackowlCityData } from './city-generator.ts';
import { BLACKOWL_HALF } from './districts.ts';
import {
  BUS_HEIGHT,
  BUS_LENGTH,
  BUS_LINES,
  BUS_WIDTH,
  projectPointOnBusRoute,
  sampleBusRoute,
  type BusDirection,
  type BusLineId,
  type BusNetworkData,
  type BusRoute,
  type BusStopSpec,
} from './bus-layout.ts';
import { buildBusVisual, type BusVisual } from './bus-mesh.ts';
import {
  areBusDoorsOpenOrMoving,
  computePurePursuitSteer,
  createBusPhysicsState,
  isBusKneeling,
  setBusDoor,
  setBusGear,
  setBusKneel,
  stepBusPhysics,
  type BusBlinker,
  type BusGear,
  type BusPhysicsState,
} from './bus-physics.ts';
import { BusInfrastructure } from './bus-stops.ts';
import { worldGroundHeightAt } from './terrain.ts';
import { segmentClear } from './world-navigation.ts';
import type { ActiveCrossingBlock } from './tram-controller.ts';
import { BUS_LOD, visualTier, type VisualTier } from './visual-lod.ts';
import { predictForwardClearance3D } from './vehicle-collision-3d.ts';
import {
  animateOnboardPassengers,
  buildDetailedVehiclePassengerMesh,
  disposeOccupantGroup,
} from './vehicle-occupant-mesh.ts';

import type { BusSystem } from './bus-controller.ts';

export type BusCameraMode = 'cab' | 'exterior' | 'interior';
export type BusConsoleAction =
  | 'doors_auto'
  | 'door_front'
  | 'door_rear'
  | 'kneel'
  | 'blinker_left'
  | 'blinker_right'
  | 'hazards'
  | 'horn'
  | 'gear'
  | 'parking_brake'
  | 'headlights'
  | 'wipers'
  | 'announce'
  | 'line_assist'
  | 'camera'
  | 'exit';

export interface BusHudSnapshot {
  mode: 'driver' | 'passenger';
  lineId: BusLineId;
  lineColor: string;
  unitCode: string;
  destination: string;
  speedKmh: number;
  speedLimitKmh: number;
  overspeed: boolean;
  gear: BusGear;
  parkingBrake: boolean;
  frontDoor: boolean;
  rearDoor: boolean;
  doorsMoving: boolean;
  kneel: boolean;
  blinker: BusBlinker;
  hazards: boolean;
  headlights: boolean;
  wipers: boolean;
  lineAssist: boolean;
  nextStopName: string;
  distToNextStop: number;
  alignedAtStop: string | null;
  passengersOnboard: number;
  cameraMode: BusCameraMode;
  stopRequested: boolean;
}

export interface BusMapMarker {
  id: string;
  lineId: BusLineId;
  x: number;
  z: number;
  yaw: number;
  isPlayer: boolean;
  isStationParked: boolean;
}

export interface BusPromptOption {
  kind: 'bus_drive' | 'bus_passenger' | 'bus_exit';
  label: string;
  sublabel: string;
  unitId: string;
}

export interface OnboardBusPassenger {
  group: T.Group;
  slotIndex: number;
  baseYaw: number;
  phase: number;
}

export interface BusUnit {
  id: string;
  code: string;
  lineId: BusLineId;
  kind: 'ai' | 'station';
  direction: BusDirection;
  route: BusRoute;
  state: BusPhysicsState;
  visual: BusVisual;
  box: Box;
  aiDwellTimer: number;
  aiLastStopId: string | null;
  passengers: OnboardBusPassenger[];
  servedStopIds: Set<string>;
  hornCooldown: number;
  lod: VisualTier | undefined;
}

export function buildMiniPassenger(seed: number, seated: boolean): T.Group {
  return buildDetailedVehiclePassengerMesh(seed, seated);
}

export function disposeMiniPassenger(g: T.Group): void {
  disposeOccupantGroup(g);
}


export function stepBusSystemUpdate(
    self: BusSystem,
    dt: number,
    playerPos: Vec3,
    eveningFactor: number,
    tramCrossings: readonly ActiveCrossingBlock[],
    dynamicVehicleBoxes: readonly Box[] = []
  ): void {
    self.infra.update(eveningFactor);

    // Cadence réaliste des clignotants (1,3 Hz) + tic-tac cabine si joueur au volant
    self.blinkTimer += dt;
    self.passengerAnimClock += dt;
    const blinkOn = Math.floor(self.blinkTimer * 2.4) % 2 === 0;
    if (blinkOn !== self.lastBlinkOn) {
      self.lastBlinkOn = blinkOn;
      if (self.drivingUnit && (self.drivingUnit.state.blinker !== 0 || self.drivingUnit.state.hazards)) {
        self.game.audio.busIndicatorTick?.(blinkOn);
      }
    }

    let closestAudible: { u: BusUnit; d: number } | null = null;
    const staticColliders = self.city.map.props;
    const busColliderBuf: Box[] = [];

    for (const u of self.units) {
      const isDriver = u === self.drivingUnit;
      u.hornCooldown = Math.max(0, u.hornCooldown - dt);

      if (isDriver) {
        // Entrées conducteur joueur : Z/S gaz/frein, Q/D volant (reprise manuelle instantanée sur Suivi de ligne)
        const binds = self.game.settings.bindings;
        const fwd = (binds?.forward ?? ['KeyZ', 'KeyW', 'ArrowUp']).some((c) => self.game.keys.has(c)) || self.game.touch.gas || self.game.touch.forward > 0.2;
        const bwd = (binds?.back ?? ['KeyS', 'ArrowDown']).some((c) => self.game.keys.has(c)) || self.game.touch.brake || self.game.touch.forward < -0.2;
        const left = (binds?.left ?? ['KeyQ', 'KeyA', 'ArrowLeft']).some((c) => self.game.keys.has(c)) || self.game.touch.side < -0.2;
        const right = (binds?.right ?? ['KeyD', 'ArrowRight']).some((c) => self.game.keys.has(c)) || self.game.touch.side > 0.2;

        let throttle = fwd ? 1 : 0;
        let brake = bwd ? 1 : 0;
        let steer = (left ? 1 : 0) - (right ? 1 : 0);

        // Si le joueur appuie sur Z alors que le frein de parc était enclenché (et portes fermées), on le desserre automatiquement pour un confort fluide
        if (fwd && u.state.parkingBrake && !areBusDoorsOpenOrMoving(u.state) && !isBusKneeling(u.state)) {
          u.state.parkingBrake = false;
        }

        // BL-48 : requête spatiale bornée (~32 m) au lieu de copier toute la ville à chaque pas.
        const driverColliders = combineCollisionBoxes(
          staticColliders,
          dynamicVehicleBoxes,
          { x: u.state.x, z: u.state.z },
          32,
          busColliderBuf
        );
        for (const other of self.units) {
          if (other !== u) driverColliders.push(other.box);
        }

        // Sécurité anti-collision active du volant automatique (« Suivi de ligne »)
        if (u.state.lineAssist && Math.abs(steer) < 0.08 && u.state.gear !== 'R') {
          const fx = Math.sin(u.state.yaw);
          const fz = Math.cos(u.state.yaw);
          let nearestAhead = Infinity;
          let avoidLatSign = 0;
          let nearestBehind = Infinity;
          const inspectObstacle = (ox: number, oz: number, extraLat: number, baseLat = 3.1) => {
            const dx = ox - u.state.x;
            const dz = oz - u.state.z;
            const fwdD = dx * fx + dz * fz;
            const signedLat = -dx * fz + dz * fx;
            const latD = Math.abs(signedLat);
            if (fwdD > 2.5 && fwdD < 24 && latD < baseLat + extraLat) {
              if (fwdD < nearestAhead) {
                nearestAhead = fwdD;
                avoidLatSign = signedLat >= 0 ? -1 : 1;
              }
            }
          };
          // Véhicule PNJ qui nous suit de près : freinage arrière doux pour éviter l'accrochage.
          const inspectFollower = (ox: number, oz: number, extraLat: number) => {
            const dx = ox - u.state.x;
            const dz = oz - u.state.z;
            const fwdD = dx * fx + dz * fz;
            const latD = Math.abs(-dx * fz + dz * fx);
            if (fwdD < -2.5 && fwdD > -22 && latD < 3.0 + extraLat && -fwdD < nearestBehind) {
              nearestBehind = -fwdD;
            }
          };
          for (const other of self.units) {
            if (other !== u) {
              inspectObstacle(other.state.x, other.state.z, 0.8);
              inspectFollower(other.state.x, other.state.z, 0.8);
            }
          }
          for (const b of dynamicVehicleBoxes) {
            const extra = Math.min(1.2, Math.max(b.w, b.d) * 0.25);
            inspectObstacle(b.x, b.z, extra);
            inspectFollower(b.x, b.z, extra);
          }
          // Décors statiques : poteaux, feux, mobilier urbain et voitures garées.
          // (Les dalles basses ≤ 0,38 m sont déjà ignorées par la physique : on les saute aussi.)
          // Seuil latéral serré (1,3 m + demi-largeur de l'obstacle) pour ne pas sur-réagir
          // aux voitures garées qui bordent la voie, tout en évitant tout contact réel.
          for (const c of staticColliders) {
            if (c.solid === false) continue;
            if ((c.y ?? 0) + c.h <= 0.38) continue;
            if (Math.abs(c.x - u.state.x) > 30 || Math.abs(c.z - u.state.z) > 30) continue;
            inspectObstacle(c.x, c.z, Math.min(c.w, c.d) * 0.5, 1.3);
          }
          if (nearestAhead < 17.5) {
            // Freinage automatique doux + léger décalage d'évitement pour empêcher tout accrochage.
            throttle = 0;
            // Si un véhicule nous colle à l'arrière, on évite le freinage d'urgence (sauf obstacle
            // imminent) : c'est le suiveur qui doit garder la distance, pas le bus qui pile.
            const tailgated = nearestBehind < 7;
            const brakeLevel = nearestAhead < 9 ? 1 : nearestAhead < 12.5 ? (tailgated ? 0.5 : 0.85) : 0.7;
            brake = Math.max(brake, brakeLevel);
            if (nearestAhead < 15 && avoidLatSign !== 0 && Math.abs(u.state.speed) > 0.8) {
              steer = avoidLatSign * 0.28;
            }
          } else if (nearestAhead < 24) {
            throttle = Math.min(throttle, 0.35);
          }
        }

        const res = stepBusPhysics(
          u.state,
          { throttle, brake, steer },
          dt,
          {
            route: u.route,
            colliders: driverColliders,
            isPlayer: true,
          }
        );
        if (res.collided) {
          self.game.audio.vehicleImpact?.(0);
        }

        // Annonce vocale/HUD à l'approche d'un arrêt
        if (Math.abs(u.state.speed) > 2.0) {
          const info = self.findNearestOrNextStop(u);
          if (info.dist < 42 && info.dist > 26 && self.lastAnnouncedStop !== info.stop.id) {
            self.lastAnnouncedStop = info.stop.id;
            self.game.audio.tramStationChime?.();
            self.game.hooks.event('notice', { text: `Prochain arrêt ${u.lineId} : ${info.stop.name}` });
          }
        }
      } else if (u.kind === 'ai') {
        // Pilote IA régulier des 6 bus commerciaux
        const stopInfo = self.findNearestOrNextStop(u);
        const pp = computePurePursuitSteer(u.state, u.route);

        // Détection d'obstacle devant (autre bus, croisement tramway R24 actif, ou joueur à pied)
        let stopForObstacle = false;
        const fx = Math.sin(u.state.yaw);
        const fz = Math.cos(u.state.yaw);

        for (const other of self.units) {
          if (other === u) continue;
          const dx = other.state.x - u.state.x;
          const dz = other.state.z - u.state.z;
          const fwdD = dx * fx + dz * fz;
          const latD = Math.abs(-dx * fz + dz * fx);
          if (fwdD > 2 && fwdD < 22 && latD < 3.4) {
            stopForObstacle = true;
            break;
          }
        }
        // Anti-collision OBB 3D universel : bus IA ↔ tramways (T1/T2/T3), véhicules PNJ, camions & autres bus (même niveau strict)
        if (!stopForObstacle && dynamicVehicleBoxes.length > 0) {
          const nosePos = {
            x: u.state.x + fx * (BUS_LENGTH * 0.5),
            y: u.state.y,
            z: u.state.z + fz * (BUS_LENGTH * 0.5),
          };
          const clr = predictForwardClearance3D(nosePos, u.state.yaw, BUS_WIDTH * 0.5 + 0.65, 22, dynamicVehicleBoxes, 2.5);
          if (clr.blockingBox) {
            stopForObstacle = true;
            if (u.hornCooldown <= 0 && Math.abs(u.state.speed) > 2.2) {
              u.hornCooldown = 4.0;
              const dP = Math.hypot(u.state.x - playerPos.x, u.state.z - playerPos.z);
              if (dP < 48) self.game.audio.busHorn?.(dP);
            }
          }
        }
        // Arrêt devant les feux clignotants R24 du Tramway T1 !
        if (!stopForObstacle) {
          for (const cr of tramCrossings) {
            const dx = cr.x - u.state.x;
            const dz = cr.z - u.state.z;
            const fwdD = dx * fx + dz * fz;
            const latD = Math.abs(-dx * fz + dz * fx);
            if (fwdD > 4.5 && fwdD < 19.5 && latD < 4.5) {
              stopForObstacle = true;
              break;
            }
          }
        }
        // Sécurité piéton joueur
        if (!stopForObstacle && !self.isPlayerInBus) {
          const dx = playerPos.x - u.state.x;
          const dz = playerPos.z - u.state.z;
          const fwdD = dx * fx + dz * fz;
          const latD = Math.abs(-dx * fz + dz * fx);
          if (fwdD > 4.5 && fwdD < 17 && latD < 2.2) {
            stopForObstacle = true;
            if (u.hornCooldown <= 0 && Math.abs(u.state.speed) > 1.2) {
              u.hornCooldown = 3.2;
              self.game.audio.busHorn?.(Math.hypot(dx, dz));
            }
          }
        }

        // Régulation d'espacement (anti-agglutinement / « trains de bus ») sur la même ligne et le même sens
        let aheadBusGap = Infinity;
        for (const other of self.units) {
          if (other === u || other.kind !== 'ai' || other.lineId !== u.lineId || other.direction !== u.direction) continue;
          const opp = projectPointOnBusRoute(u.route, other.state.x, other.state.z);
          const diff = opp.s - pp.routeS;
          if (diff > 0 && diff < aheadBusGap) aheadBusGap = diff;
        }
        const headwaySpeedScale = aheadBusGap < 180 ? 0.78 : aheadBusGap > 420 ? 1.06 : 1.0;

        const isNewStop = stopInfo.stop.id !== u.aiLastStopId;
        let throttle = 0;
        let brake = 0;

        if (u.aiDwellTimer > 0) {
          u.aiDwellTimer -= dt;
          brake = 1;
          u.state.parkingBrake = true;
          u.state.blinker = 1;
          if (u.aiDwellTimer <= 1.6 && (u.state.frontDoorTarget || u.state.kneelTarget)) {
            setBusDoor(u.state, 'both', false);
            setBusKneel(u.state, false);
            const dP = Math.hypot(u.state.x - playerPos.x, u.state.z - playerPos.z);
            if (dP < 36) self.game.audio.busDoor?.(false, dP);
          }
          if (u.aiDwellTimer <= 0) {
            u.aiLastStopId = stopInfo.stop.id;
            u.state.parkingBrake = false;
            u.state.blinker = -1; // Clignotant gauche de réinsertion
            if (u === self.passengerUnit) self.passengerStopRequested = false;
            // Retournement automatique au bout de la ligne
            if (pp.routeS >= u.route.length - 28) {
              self.flipAiDirection(u);
            }
          }
        } else if (isNewStop && stopInfo.dist < 5.0 && Math.abs(u.state.speed) < 1.6) {
          // Arrêt en station : portes + agenouillement PMR + régulation d'intervalle + flux passagers
          u.state.speed = 0;
          u.state.parkingBrake = true;
          u.aiDwellTimer = aheadBusGap < 180 ? 10.2 : aheadBusGap > 420 ? 4.8 : 6.8;
          setBusDoor(u.state, 'both', true);
          setBusKneel(u.state, true);
          const dP = Math.hypot(u.state.x - playerPos.x, u.state.z - playerPos.z);
          if (dP < 36) self.game.audio.busDoor?.(true, dP);
          if (u === self.passengerUnit) {
            self.game.audio.tramStationChime?.();
            self.game.hooks.event('notice', { text: `Arrêt ${stopInfo.stop.name} · Portes ouvertes ([E] pour descendre)` });
          }
          const nextCount = clamp(u.passengers.length + ((self.passengerSeed % 5) - 2), 2, 10);
          self.syncUnitPassengers(u, nextCount);
        } else {
          u.state.parkingBrake = false;
          // Clignotant droit 35 m avant un arrêt
          if (isNewStop && stopInfo.dist < 36) u.state.blinker = 1;
          else if (stopInfo.dist > 45 && u.state.blinker !== 0) u.state.blinker = 0;

          const limitMps = (u.state.speedLimitKmh / 3.6) * 0.88 * headwaySpeedScale;
          let targetSpd = limitMps;
          if (isNewStop && stopInfo.dist < 34) {
            // Profil de freinage physique (comme le tram) : décélération confortable
            // ~0,9 m/s² jusqu'au point d'arrêt, au lieu d'une rampe linéaire.
            const brakeDist = Math.max(0, stopInfo.dist - 0.4);
            const physSpd = Math.sqrt(2 * 0.9 * brakeDist);
            targetSpd = Math.min(targetSpd, Math.max(1.2, physSpd));
          }
          if (pp.routeS >= u.route.length - 12) {
            self.flipAiDirection(u);
          }
          if (stopForObstacle) {
            throttle = 0;
            brake = 1;
          } else if (u.state.speed < targetSpd - 0.4) {
            throttle = 0.72;
          } else if (u.state.speed > targetSpd + 0.6) {
            brake = 0.65;
          }
        }

        stepBusPhysics(u.state, { throttle, brake, steer: pp.steer }, dt, {
          route: u.route,
          isPlayer: false,
        });
      } else {
        // Bus garé en gare routière : conserve sa pose de baie tant qu'il est stationné.
        // Appeler stepBusPhysics (sans route) laissait le suivi de terrain `transitRoadHeightAt`
        // aspirer la rame vers le tablier du viaduc B3 dès le premier pas (snap vertical de ~6 m
        // pour bay-ouest-b3-2, à 4 m de la ligne B3). On ne recalcule donc pas la physique d'un
        // bus à l'arrêt : il garde x/y/z/yaw de sa baie jusqu'au départ.
        u.state.speed = 0;
        u.state.accel = 0;
      }

      // Mise à jour du collider OBB 3D
      u.box.x = u.state.x;
      u.box.y = u.state.y;
      u.box.z = u.state.z;
      u.box.rotY = u.state.yaw;

      // LOD visuel (toujours complet si le joueur est à bord)
      const distPlayer = Math.hypot(u.state.x - playerPos.x, u.state.z - playerPos.z);
      const tier: VisualTier =
        isDriver || u === self.passengerUnit ? 'full' : visualTier(distPlayer, u.lod, BUS_LOD);
      u.lod = tier;
      u.visual.root.visible = tier !== 'cull';
      if (u.visual.root.visible) {
        u.visual.updateVisual(u.state, dt, eveningFactor, tier === 'full', isDriver, blinkOn);
        if (tier === 'full') {
          animateOnboardPassengers(u.passengers, self.passengerAnimClock, u.state.speed);
        }
      }

      if (distPlayer < 45 && (Math.abs(u.state.speed) > 0.25 || isDriver || u === self.passengerUnit)) {
        if (!closestAudible || distPlayer < closestAudible.d) {
          closestAudible = { u, d: distPlayer };
        }
      }
    }

    // Audio urbain du bus le plus proche (ou celui conduit par le joueur)
    if (closestAudible) {
      const cu = closestAudible.u;
      const inThisBus = cu === self.drivingUnit || cu === self.passengerUnit;
      self.game.audio.updateBus?.({
        active: true,
        speed: cu.state.speed,
        throttle: cu.state.accel > 0.2 ? 0.8 : 0.2,
        braking: cu.state.braking,
        distance: inThisBus ? 0 : closestAudible.d,
        interior: inThisBus && self.cameraMode !== 'exterior',
      });
    } else {
      self.game.audio.updateBus?.({ active: false, speed: 0, throttle: 0, braking: false, distance: 100, interior: false });
    }
  }

  /** Instantané complet pour le pupitre HUD bus (#bw-bus-console). */
