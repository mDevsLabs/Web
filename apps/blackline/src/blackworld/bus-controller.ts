/**
 * ============================================================================
 * CONTRÔLEUR DU RÉSEAU DE BUS URBAINS B1 & B2 — FLOTTE IA, CONDUITE & PASSAGERS
 * ============================================================================
 *
 * Gère toute l'exploitation bus de Blackowl :
 *  - 6 bus IA réguliers (3 Ligne B1 Bleu + 3 Ligne B2 Vert) circulant dans les
 *    deux sens avec retournement aux Gares Routières, clignotants, agenouillement
 *    PMR, ouverture des portes et flux vivant de passagers PNJ ;
 *  - 4 bus garés dans les 2 Gares Routières (Nord & Sud-Est) prêts à être pilotés
 *    par le joueur en conduite hybride (volant libre ZQSD + bouton optionnel
 *    « Suivi de ligne ») ;
 *  - Mode Passager sur n'importe quel bus IA (vue assise/debout, « Arrêt demandé ») ;
 *  - Respect des croisements tramway R24, bonus de desserte (+15 BW / +25 XP),
 *    colliders OBB temps réel et audio urbain spatialisé.
 */

import * as T from 'three';
import type { Game } from '../game.ts';
import { clamp, damp } from '../math.ts';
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

import {
  type BusCameraMode,
  type BusConsoleAction,
  type BusHudSnapshot,
  type BusMapMarker,
  type BusPromptOption,
  type BusUnit,
  type OnboardBusPassenger,
  buildMiniPassenger,
  disposeMiniPassenger,
  stepBusSystemUpdate,
} from './bus-controller-step.ts';
export type { BusCameraMode, BusConsoleAction, BusHudSnapshot, BusMapMarker, BusPromptOption };

export class BusSystem {
  readonly root = new T.Group();
  readonly infra: BusInfrastructure;
  readonly network: BusNetworkData;
  readonly units: BusUnit[] = [];
  drivingUnit: BusUnit | null = null;
  passengerUnit: BusUnit | null = null;
  passengerSlotIdx = 0;
  passengerStopRequested = false;
  cameraMode: BusCameraMode = 'cab';
  cabLookYawOffset = 0;
  cabLookPitch = -0.04;
  exteriorOrbitYaw = 0;
  blinkTimer = 0;
  lastBlinkOn = false;
  passengerSeed = 17;
  passengerAnimClock = 0;
  lastAnnouncedStop = '';
  readonly colliderCache: Box[] = [];
  readonly obstacleCache: { x: number; y: number; z: number; radius: number }[] = [];

  constructor(
    readonly game: Game,
    readonly city: BlackowlCityData
  ) {
    this.root.name = 'bus-system';
    this.network = city.busNetwork;
    this.infra = new BusInfrastructure(this.network);
    this.root.add(this.infra.root);
    this.spawnFleet();
    game.scene.add(this.root);
  }

  get isPlayerDriving(): boolean {
    return this.drivingUnit !== null;
  }

  get isPlayerPassenger(): boolean {
    return this.passengerUnit !== null;
  }

  get isPlayerInBus(): boolean {
    return this.drivingUnit !== null || this.passengerUnit !== null;
  }

  spawnFleet(): void {
    // 1. 9 bus IA réguliers : 3 sur B1 (Bleu) + 3 sur B2 (Vert) + 3 sur B3 (Violet — 4 Biomes)
    const aiPlan: { id: string; code: string; lineId: BusLineId; dir: BusDirection; frac: number }[] = [
      { id: 'ai-b1-1', code: 'B1-01', lineId: 'B1', dir: 'outbound', frac: 0.12 },
      { id: 'ai-b1-2', code: 'B1-02', lineId: 'B1', dir: 'outbound', frac: 0.56 },
      { id: 'ai-b1-3', code: 'B1-03', lineId: 'B1', dir: 'inbound', frac: 0.34 },
      { id: 'ai-b2-1', code: 'B2-01', lineId: 'B2', dir: 'outbound', frac: 0.16 },
      { id: 'ai-b2-2', code: 'B2-02', lineId: 'B2', dir: 'outbound', frac: 0.62 },
      { id: 'ai-b2-3', code: 'B2-03', lineId: 'B2', dir: 'inbound', frac: 0.38 },
      { id: 'ai-b3-1', code: 'B3-01', lineId: 'B3', dir: 'outbound', frac: 0.12 },
      { id: 'ai-b3-2', code: 'B3-02', lineId: 'B3', dir: 'outbound', frac: 0.55 },
      { id: 'ai-b3-3', code: 'B3-03', lineId: 'B3', dir: 'inbound', frac: 0.32 },
    ];
    for (const spec of aiPlan) {
      const route = this.network.routes[`${spec.lineId}_${spec.dir}`];
      const pt = sampleBusRoute(route, route.length * spec.frac);
      const unit = this.createUnit(spec.id, spec.code, spec.lineId, 'ai', spec.dir, route, pt.x, pt.z, pt.yaw, pt.y);
      unit.state.parkingBrake = false;
      this.syncUnitPassengers(unit, 3 + (this.passengerSeed++ % 6));
    }

    // 2. 6 bus garés dans les 3 Gares Routières (Nord, Sud-Est & Ouest Porte des Cimes) prêts à être pilotés
    for (const station of this.network.stations) {
      for (const bay of station.bays) {
        const route = this.network.routes[`${bay.lineId}_${bay.exitDirection}`];
        const code = bay.label.split('BUS')[1]?.trim() ?? `${bay.lineId}-100`;
        const unit = this.createUnit(bay.id, code, bay.lineId, 'station', bay.exitDirection, route, bay.x, bay.z, bay.yaw, bay.y);
        unit.state.parkingBrake = true;
      }
    }
  }

  createUnit(
    id: string,
    code: string,
    lineId: BusLineId,
    kind: 'ai' | 'station',
    direction: BusDirection,
    route: BusRoute,
    x: number,
    z: number,
    yaw: number,
    y = 0
  ): BusUnit {
    const visual = buildBusVisual(lineId, code);
    const meta = BUS_LINES[lineId];
    visual.setDestinationText(direction === 'outbound' ? meta.outboundLabel : meta.inboundLabel);
    const state = createBusPhysicsState(x, z, yaw, y);
    visual.updateVisual(state, 0, 0, true, false, false);
    this.root.add(visual.root);

    const box: Box = {
      x,
      y,
      z,
      w: BUS_WIDTH,
      d: BUS_LENGTH,
      h: BUS_HEIGHT,
      rotY: yaw,
      obb: true,
      solid: true,
      topWalkable: true,
    };

    const unit: BusUnit = {
      id,
      code,
      lineId,
      kind,
      direction,
      route,
      state,
      visual,
      box,
      aiDwellTimer: 0,
      aiLastStopId: null,
      passengers: [],
      servedStopIds: new Set(),
      hornCooldown: 0,
      lod: undefined,
    };
    this.units.push(unit);
    return unit;
  }

  syncUnitPassengers(unit: BusUnit, targetCount: number): void {
    const clamped = clamp(targetCount, 0, Math.min(12, unit.visual.passengerSlots.length));
    while (unit.passengers.length > clamped) {
      const removed = unit.passengers.pop()!;
      unit.visual.interiorDetail.remove(removed.group);
      disposeMiniPassenger(removed.group);
    }
    while (unit.passengers.length < clamped) {
      const used = new Set(unit.passengers.map((p) => p.slotIndex));
      let slotIndex = -1;
      for (let i = 0; i < unit.visual.passengerSlots.length; i++) {
        const idx = (i + this.passengerSeed * 3) % unit.visual.passengerSlots.length;
        if (!used.has(idx)) {
          slotIndex = idx;
          break;
        }
      }
      if (slotIndex < 0) break;
      const slot = unit.visual.passengerSlots[slotIndex];
      const seed = this.passengerSeed++;
      const fig = buildMiniPassenger(seed, slot.seated);
      fig.position.set(slot.localX, slot.localY, slot.localZ);
      fig.rotation.y = slot.facingYaw;
      unit.visual.interiorDetail.add(fig);
      unit.passengers.push({ group: fig, slotIndex, baseYaw: slot.facingYaw, phase: seed * 0.7 });
    }
  }

  /** Colliders OBB temps réel de tous les bus (exclut le bus dans lequel le joueur se trouve). */
  getColliders(): Box[] {
    const out = this.colliderCache;
    out.length = 0;
    const infraCols = this.infra.getColliders();
    for (let i = 0; i < infraCols.length; i++) out.push(infraCols[i]);
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u === this.drivingUnit || u === this.passengerUnit) continue;
      out.push(u.box);
    }
    return out;
  }

  /** Empreintes longitudinales complètes (12 m) pour que le trafic PNJ s'arrête avant tout contact avec la carrosserie. */
  trafficObstacles(): { x: number; y: number; z: number; radius: number }[] {
    const out = this.obstacleCache;
    const needed = this.units.length * 4;
    while (out.length < needed) out.push({ x: 0, y: 0, z: 0, radius: 1.65 });
    let k = 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      const fx = Math.sin(u.state.yaw);
      const fz = Math.cos(u.state.yaw);
      for (const off of [-5.2, -1.8, 1.8, 5.2]) {
        const slot = out[k++];
        slot.x = u.state.x + fx * off;
        slot.y = 0;
        slot.z = u.state.z + fz * off;
        slot.radius = 1.65;
      }
    }
    out.length = k;
    return out;
  }

  /** Temps d'attente estimé (en secondes) avant l'arrivée du prochain bus IA à un arrêt donné. */
  getStopEtaSeconds(stopId: string): number | null {
    const stop = this.network.stops.find((s) => s.id === stopId);
    if (!stop) return null;
    let bestEta = Infinity;
    for (const u of this.units) {
      if (u.kind !== 'ai' || u.lineId !== stop.lineId) continue;
      const bulb = stop.bulbs.find((b) => b.direction === u.direction);
      if (!bulb) continue;
      const pp = projectPointOnBusRoute(u.route, u.state.x, u.state.z);
      const stopProj = projectPointOnBusRoute(u.route, bulb.x, bulb.z);
      const delta = stopProj.s - pp.s;
      if (delta >= -6 && delta < 900) {
        const speed = Math.max(5.5, Math.abs(u.state.speed));
        const eta = delta <= 6 ? 0 : delta / speed + u.aiDwellTimer;
        if (eta < bestEta) bestEta = eta;
      }
    }
    return Number.isFinite(bestEta) ? Math.round(bestEta) : null;
  }

  /** Retourne le prompt [E] si le joueur est proche d'un bus à piloter ou à prendre en passager. */
  promptFor(playerPos: Vec3): BusPromptOption | null {
    if (this.drivingUnit) {
      return {
        kind: 'bus_exit',
        label: 'QUITTER LE VOLANT',
        sublabel: Math.abs(this.drivingUnit.state.speed) * 3.6 < 4.5 ? 'ARRÊTÉ · DESCENDRE DU BUS' : 'IMMOBILISEZ LE BUS (< 4 KM/H)',
        unitId: this.drivingUnit.id,
      };
    }
    if (this.passengerUnit) {
      const open = this.passengerUnit.state.frontDoorPos > 0.35 || this.passengerUnit.state.rearDoorPos > 0.35;
      return {
        kind: 'bus_exit',
        label: open ? 'DESCENDRE DU BUS' : 'ARRÊT DEMANDÉ',
        sublabel: open ? 'PORTES OUVERTES' : 'SIGNALER AU CHAUFFEUR',
        unitId: this.passengerUnit.id,
      };
    }

    let best: { opt: BusPromptOption; d: number } | null = null;
    for (const u of this.units) {
      const d = Math.hypot(playerPos.x - u.state.x, playerPos.z - u.state.z);
      if (d > 7.8) continue;
      const spdKmh = Math.abs(u.state.speed) * 3.6;
      if (spdKmh > 6) continue;
      // Proximité RÉELLE en 3D : le joueur doit être au niveau du bus (pas un bus perché
      // sur un viaduc à 6 m au-dessus/au-dessous) et aucune paroi ne doit le séparer de
      // la porte ou de la cabine. L'invite et la validation partagent la même règle.
      if (Math.abs(playerPos.y - u.state.y) > 2.5) continue;
      if (!segmentClear({ x: playerPos.x, z: playerPos.z }, { x: u.state.x, z: u.state.z }, this.city.map.props)) continue;

      if (u.kind === 'station') {
        const opt: BusPromptOption = {
          kind: 'bus_drive',
          label: `CONDUIRE LE BUS ${u.code}`,
          sublabel: `LIGNE ${u.lineId} · VOLANT LIBRE OU SUIVI DE LIGNE`,
          unitId: u.id,
        };
        if (!best || d < best.d) best = { opt, d };
      } else {
        const doorsOpen = u.state.frontDoorPos > 0.25 || u.state.rearDoorPos > 0.25 || spdKmh < 1.5;
        if (!doorsOpen) continue;
        const opt: BusPromptOption = {
          kind: 'bus_passenger',
          label: `MONTER EN PASSAGER · BUS ${u.code}`,
          sublabel: `${BUS_LINES[u.lineId].name}`,
          unitId: u.id,
        };
        if (!best || d < best.d) best = { opt, d };
      }
    }
    return best?.opt ?? null;
  }

  /** Déclenche l'interaction [E] (monter en conducteur, en passager, ou descendre / demander l'arrêt). */
  interact(playerPos: Vec3): boolean {
    if (this.drivingUnit) return this.exitDriver();
    if (this.passengerUnit) {
      const open = this.passengerUnit.state.frontDoorPos > 0.3 || this.passengerUnit.state.rearDoorPos > 0.3;
      if (open || Math.abs(this.passengerUnit.state.speed) < 0.8) {
        return this.exitPassenger();
      }
      this.passengerStopRequested = true;
      this.game.audio.busStopRequest?.();
      this.game.hooks.event('notice', { text: 'Arrêt demandé : vous pourrez descendre dès l’ouverture des portes au prochain arrêt.' });
      return true;
    }

    const opt = this.promptFor(playerPos);
    if (!opt) return false;
    const unit = this.units.find((u) => u.id === opt.unitId);
    if (!unit) return false;
    if (opt.kind === 'bus_drive') {
      this.boardDriver(unit);
      return true;
    }
    if (opt.kind === 'bus_passenger') {
      this.boardPassenger(unit);
      return true;
    }
    return false;
  }

  boardDriver(unit: BusUnit): void {
    const g = this.game;
    this.drivingUnit = unit;
    unit.state.parkingBrake = false;
    unit.state.gear = 'D';
    this.cameraMode = 'cab';
    this.cabLookYawOffset = 0;
    this.cabLookPitch = -0.04;
    this.exteriorOrbitYaw = 0;
    g.aimDown = false;
    g.mouseDown = false;
    g.gun.visible = false;
    g.audio.tramStationChime?.();
    g.hooks.event('notice', {
      text: `Bus ${unit.code} (${unit.lineId}) démarré · ZQSD volant · V suivi de ligne · O portes · I agenouillement · G/J clignotants · H klaxon · C caméra`,
    });
  }

  exitDriver(): boolean {
    const u = this.drivingUnit;
    if (!u) return false;
    if (Math.abs(u.state.speed) * 3.6 > 4.5) {
      this.game.hooks.event('notice', { text: 'Immobilisez le bus (< 4 km/h) avant de quitter le poste de conduite.' });
      return true;
    }
    u.state.speed = 0;
    u.state.parkingBrake = true;
    if (!this.placePlayerOutsideBus(u)) {
      this.game.hooks.event('notice', {
        text: 'Aucune sortie sûre ici : rapprochez le bus d’un quai ou d’un sol dégagé avant de descendre.',
      });
      return true;
    }
    this.drivingUnit = null;
    this.game.gun.visible = true;
    this.game.audio.updateBus?.({ active: false, speed: 0, throttle: 0, braking: false, distance: 0, interior: false });
    return true;
  }

  boardPassenger(unit: BusUnit): void {
    const g = this.game;
    this.passengerUnit = unit;
    this.passengerStopRequested = false;
    this.cameraMode = 'interior';
    this.passengerSlotIdx = 4;
    this.cabLookYawOffset = 0;
    this.cabLookPitch = -0.02;
    g.aimDown = false;
    g.mouseDown = false;
    g.gun.visible = false;
    g.audio.tramStationChime?.();
    g.hooks.event('notice', {
      text: `Bienvenue à bord du Bus ${unit.code} (${unit.lineId}) · [C] changer de vue · [E] demander l’arrêt / descendre`,
    });
  }

  exitPassenger(): boolean {
    const u = this.passengerUnit;
    if (!u) return false;
    if (!this.placePlayerOutsideBus(u)) {
      this.game.hooks.event('notice', {
        text: 'Aucune sortie sûre ici : attendez un quai ou un sol dégagé avant de descendre.',
      });
      return true;
    }
    this.passengerUnit = null;
    this.passengerStopRequested = false;
    this.game.gun.visible = true;
    this.game.audio.updateBus?.({ active: false, speed: 0, throttle: 0, braking: false, distance: 0, interior: false });
    return true;
  }

  /** Sortie immédiate forcée (téléportation maison, voyage rapide ou réinitialisation). */
  forceExit(): void {
    if (this.drivingUnit) {
      this.drivingUnit.state.speed = 0;
      this.drivingUnit.state.parkingBrake = true;
      this.drivingUnit = null;
    }
    this.passengerUnit = null;
    this.passengerStopRequested = false;
    this.game.gun.visible = true;
    this.game.audio.updateBus?.({ active: false, speed: 0, throttle: 0, braking: false, distance: 0, interior: false });
  }

  /**
   * Dépose le joueur à côté du bus, côté quai de préférence, APRÈS validation du sol,
   * du dégagement et du niveau. Refuse (renvoie false) s'il n'existe aucune sortie sûre :
   * on ne fait jamais apparaître le joueur sur la chaussée, dans le vide, ni à travers une
   * paroi. En tunnel, le sol retenu est le tablier routier (via `worldGroundHeightAt` et
   * son plafond logique), jamais le terrain sus-jacent.
   */
  placePlayerOutsideBus(u: BusUnit): boolean {
    const cosY = Math.cos(u.state.yaw);
    const sinY = Math.sin(u.state.yaw);
    const lim = BLACKOWL_HALF - 8;
    const sideOffset = BUS_WIDTH * 0.5 + 1.25;
    // Côté trottoir droit (sens de circulation) puis côté gauche en repli.
    for (const localX of [-sideOffset, sideOffset]) {
      const localZ = 3.2;
      const ex = clamp(u.state.x + localX * cosY + localZ * sinY, -lim, lim);
      const ez = clamp(u.state.z - localX * sinY + localZ * cosY, -lim, lim);
      // Sol réel au point de sortie, évalué à la hauteur des pieds du bus.
      const groundY = worldGroundHeightAt(ex, ez, u.state.y + 0.5);
      // Refuse tout saut de hauteur injustifié (bus sur viaduc, terrain au-dessus…).
      if (!Number.isFinite(groundY) || Math.abs(groundY - u.state.y) > 1.2) continue;
      // Aucune paroi / relief ne doit séparer le bus du point de sortie.
      if (!segmentClear({ x: u.state.x, z: u.state.z }, { x: ex, z: ez }, this.city.map.props)) continue;
      this.game.player.x = ex;
      this.game.player.z = ez;
      this.game.player.y = groundY + 0.05;
      this.game.player.vx = 0;
      this.game.player.vz = 0;
      this.game.velocityY = 0;
      this.game.grounded = true;
      return true;
    }
    return false;
  }

  /** Exécute une commande du pupitre bus (clavier ou bouton HUD cliquable). */
  handleAction(action: BusConsoleAction): boolean {
    if (this.passengerUnit) {
      if (action === 'camera') {
        this.cameraMode = this.cameraMode === 'interior' ? 'exterior' : 'interior';
        this.game.audio.ui();
        return true;
      }
      if (action === 'exit') return this.interact(this.game.player);
      return false;
    }
    const u = this.drivingUnit;
    if (!u) return false;
    const st = u.state;

    switch (action) {
      case 'doors_auto': {
        const wantOpen = !(st.frontDoorTarget || st.rearDoorTarget);
        if (!setBusDoor(st, 'both', wantOpen)) {
          this.game.hooks.event('notice', { text: 'Portes verrouillées en marche : arrêtez le bus (< 2 km/h).' });
          return true;
        }
        this.game.audio.busDoor?.(wantOpen, 0);
        if (wantOpen) this.handlePlayerStopBoarding(u);
        return true;
      }
      case 'door_front': {
        const wantOpen = !st.frontDoorTarget;
        if (!setBusDoor(st, 'front', wantOpen)) {
          this.game.hooks.event('notice', { text: 'Portes verrouillées en marche (< 2 km/h).' });
          return true;
        }
        this.game.audio.busDoor?.(wantOpen, 0);
        if (wantOpen) this.handlePlayerStopBoarding(u);
        return true;
      }
      case 'door_rear': {
        const wantOpen = !st.rearDoorTarget;
        if (!setBusDoor(st, 'rear', wantOpen)) {
          this.game.hooks.event('notice', { text: 'Portes verrouillées en marche (< 2 km/h).' });
          return true;
        }
        this.game.audio.busDoor?.(wantOpen, 0);
        if (wantOpen) this.handlePlayerStopBoarding(u);
        return true;
      }
      case 'kneel': {
        const wantKneel = !st.kneelTarget;
        if (!setBusKneel(st, wantKneel)) {
          this.game.hooks.event('notice', { text: 'Agenouillement PMR disponible uniquement à l’arrêt (< 2 km/h).' });
          return true;
        }
        this.game.audio.busKneel?.(wantKneel);
        this.game.hooks.event('notice', {
          text: wantKneel ? 'Agenouillement PMR + rampe centrale déployée' : 'Suspension relevée — prêt au départ',
        });
        return true;
      }
      case 'blinker_left':
        st.blinker = st.blinker === -1 ? 0 : -1;
        this.game.audio.ui();
        return true;
      case 'blinker_right':
        st.blinker = st.blinker === 1 ? 0 : 1;
        this.game.audio.ui();
        return true;
      case 'hazards':
        st.hazards = !st.hazards;
        this.game.audio.ui();
        return true;
      case 'horn':
        this.game.audio.busHorn?.(0);
        return true;
      case 'gear': {
        const next: BusGear = st.gear === 'D' ? 'N' : st.gear === 'N' ? 'R' : 'D';
        if (!setBusGear(st, next)) {
          this.game.hooks.event('notice', { text: 'Arrêtez le bus (< 2 km/h) pour changer de rapport D / N / R.' });
          return true;
        }
        this.game.audio.ui();
        this.game.hooks.event('notice', {
          text: `Boîte automatique : ${next === 'D' ? 'MARCHE AVANT (D)' : next === 'N' ? 'NEUTRE (N)' : 'MARCHE ARRIÈRE (R)'}`,
        });
        return true;
      }
      case 'parking_brake':
        st.parkingBrake = !st.parkingBrake;
        this.game.audio.burst(0.12, 820, 0.08);
        return true;
      case 'headlights':
        st.headlights = !st.headlights;
        this.game.audio.ui();
        return true;
      case 'wipers':
        st.wipers = !st.wipers;
        this.game.audio.ui();
        return true;
      case 'announce': {
        const info = this.findNearestOrNextStop(u);
        this.game.audio.tramStationChime?.();
        this.game.hooks.event('notice', {
          text: `Annonce bus ${u.lineId} : « Prochain arrêt : ${info.stop.name} — merci de valider votre titre. »`,
        });
        return true;
      }
      case 'line_assist':
        st.lineAssist = !st.lineAssist;
        this.game.audio.ui();
        this.game.hooks.event('notice', {
          text: st.lineAssist
            ? `Suivi de ligne ${u.lineId} ACTIVÉ (braquage assisté · tournez Q/D à tout moment pour reprendre la main)`
            : 'Suivi de ligne DÉSACTIVÉ — conduite 100 % manuelle au volant',
        });
        return true;
      case 'camera':
        this.cameraMode = this.cameraMode === 'cab' ? 'exterior' : this.cameraMode === 'exterior' ? 'interior' : 'cab';
        this.game.audio.ui();
        return true;
      case 'exit':
        return this.exitDriver();
    }
  }

  /** Raccourcis clavier dédiés lorsque le joueur est à bord d'un bus. */
  handleKeyDown(code: string): boolean {
    if (!this.isPlayerInBus) return false;
    if (code === 'KeyE') return this.interact(this.game.player);
    if (code === 'KeyC') return this.handleAction('camera');
    if (this.passengerUnit) return false;

    if (code === 'Space') return this.handleAction('parking_brake');
    if (code === 'KeyO') return this.handleAction('doors_auto');
    if (code === 'KeyK') return this.handleAction('door_front');
    if (code === 'KeyL') return this.handleAction('door_rear');
    if (code === 'KeyI') return this.handleAction('kneel');
    if (code === 'KeyG') return this.handleAction('blinker_left');
    if (code === 'KeyY') return this.handleAction('blinker_right');
    if (code === 'KeyU') return this.handleAction('hazards');
    if (code === 'KeyH') return this.handleAction('horn');
    if (code === 'KeyR') return this.handleAction('gear');
    if (code === 'KeyF') return this.handleAction('headlights');
    if (code === 'KeyB') return this.handleAction('wipers');
    if (code === 'KeyN') return this.handleAction('announce');
    if (code === 'KeyV') return this.handleAction('line_assist');
    return false;
  }

  handlePlayerStopBoarding(u: BusUnit): void {
    const info = this.findNearestOrNextStop(u);
    if (!info.aligned) return;
    const prevCount = u.passengers.length;
    const nextCount = clamp(prevCount + (prevCount < 3 ? 3 : ((this.passengerSeed % 5) - 1)), 2, 11);
    this.syncUnitPassengers(u, nextCount);

    if (!u.servedStopIds.has(info.stop.id)) {
      u.servedStopIds.add(info.stop.id);
      this.game.audio.tramStationChime?.();
      this.game.hooks.event('bw-reward', { bw: 15, xp: 25 });
      this.game.hooks.event('notice', {
        text: `Arrêt ${info.stop.name} desservi (${nextCount} passagers à bord) · +15 BW · +25 XP`,
      });
    }
  }

  applyLook(dx: number, dy: number): void {
    const sens = 0.002 * this.game.settings.sensitivity;
    const inv = this.game.settings.invertY ? -1 : 1;
    if (this.cameraMode === 'exterior' && this.drivingUnit) {
      this.exteriorOrbitYaw -= dx * sens;
      this.cabLookPitch = clamp(this.cabLookPitch - dy * sens * inv, -0.55, 0.25);
    } else if (this.passengerUnit) {
      this.cabLookYawOffset -= dx * sens;
      this.cabLookPitch = clamp(this.cabLookPitch - dy * sens * inv, -0.75, 0.75);
    } else {
      this.cabLookYawOffset = clamp(this.cabLookYawOffset - dx * sens, -1.9, 1.9);
      this.cabLookPitch = clamp(this.cabLookPitch - dy * sens * inv, -0.72, 0.65);
    }
  }

  /** Met à jour la caméra et la position du joueur dans le bus (Cabine 1P / Extérieur 3P / Salon). */
  updatePlayerInBus(dt: number): void {
    const g = this.game;
    const p = g.player;
    g.gun.visible = false;
    g.aimAmount = 0;

    if (this.drivingUnit) {
      const u = this.drivingUnit;
      const cosY = Math.cos(u.state.yaw);
      const sinY = Math.sin(u.state.yaw);
      const eyeLocal = u.visual.cabEyeLocal;
      const wx = u.state.x + eyeLocal.x * cosY + eyeLocal.z * sinY;
      const wz = u.state.z - eyeLocal.x * sinY + eyeLocal.z * cosY;
      const wy = u.state.y + eyeLocal.y - u.state.kneelPos * 0.08 + Math.sin(u.state.terrainPitch) * eyeLocal.z;

      p.x = wx;
      p.y = wy - 1.55;
      p.z = wz;
      p.vx = Math.sin(u.state.yaw) * u.state.speed;
      p.vz = Math.cos(u.state.yaw) * u.state.speed;
      p.yaw = u.state.yaw + Math.PI;

      if (this.cameraMode === 'cab') {
        g.camera.position.set(wx, wy, wz);
        const targetYaw = u.state.yaw + Math.PI + this.cabLookYawOffset;
        g.camera.rotation.set(this.cabLookPitch + u.state.terrainPitch, targetYaw, 0, 'YXZ');
      } else if (this.cameraMode === 'interior') {
        const ix = u.state.x + 0.0 * cosY + 0.5 * sinY;
        const iz = u.state.z - 0.0 * sinY + 0.5 * cosY;
        g.camera.position.set(ix, u.state.y + 2.02, iz);
        g.camera.rotation.set(this.cabLookPitch + u.state.terrainPitch, u.state.yaw + Math.PI + this.cabLookYawOffset, 0, 'YXZ');
      } else {
        this.exteriorOrbitYaw = damp(this.exteriorOrbitYaw, 0, 1.4, dt);
        const orbitYaw = u.state.yaw + this.exteriorOrbitYaw;
        const camDist = 13.5;
        const camH = u.state.y + 4.6 + Math.sin(clamp(-this.cabLookPitch, -0.3, 0.5)) * 4.0;
        g.camera.position.set(u.state.x - Math.sin(orbitYaw) * camDist, camH, u.state.z - Math.cos(orbitYaw) * camDist);
        g.camera.lookAt(u.state.x, u.state.y + 1.85, u.state.z);
      }
      return;
    }

    if (this.passengerUnit) {
      const u = this.passengerUnit;
      const slot = u.visual.passengerSlots[this.passengerSlotIdx] ?? u.visual.passengerSlots[0];
      const cosY = Math.cos(u.state.yaw);
      const sinY = Math.sin(u.state.yaw);
      const wx = u.state.x + slot.localX * cosY + slot.localZ * sinY;
      const wz = u.state.z - slot.localX * sinY + slot.localZ * cosY;
      const wy = u.state.y + slot.localY + (slot.seated ? 1.18 : 1.56);

      p.x = wx;
      p.y = u.state.y + slot.localY;
      p.z = wz;
      p.vx = Math.sin(u.state.yaw) * u.state.speed;
      p.vz = Math.cos(u.state.yaw) * u.state.speed;
      p.yaw = u.state.yaw + Math.PI + this.cabLookYawOffset;

      if (this.cameraMode === 'exterior') {
        const orbitYaw = u.state.yaw + this.cabLookYawOffset;
        g.camera.position.set(u.state.x - Math.sin(orbitYaw) * 12.5, u.state.y + 4.4, u.state.z - Math.cos(orbitYaw) * 12.5);
        g.camera.lookAt(u.state.x, u.state.y + 1.8, u.state.z);
      } else {
        g.camera.position.set(wx, wy, wz);
        g.camera.rotation.set(this.cabLookPitch + u.state.terrainPitch, u.state.yaw + Math.PI + this.cabLookYawOffset, 0, 'YXZ');
      }
    }
  }

  /** Trouve l'arrêt suivant sur la ligne du bus et vérifie s'il est aligné à l'arrêt. */
  findNearestOrNextStop(u: BusUnit): { stop: BusStopSpec; dist: number; aligned: boolean; routeS: number } {
    const proj = projectPointOnBusRoute(u.route, u.state.x, u.state.z);
    const lineStops = this.network.stops.filter((s) => s.isStation || s.lineId === u.lineId);

    // 1. D'abord vérifie si le bus est collé à un arrêt (< 12 m)
    for (const s of lineStops) {
      const dDirect = Math.hypot(u.state.x - s.x, u.state.z - s.z);
      if (dDirect < 13.5) {
        return { stop: s, dist: dDirect, aligned: true, routeS: proj.s };
      }
      for (const b of s.bulbs) {
        const db = Math.hypot(u.state.x - b.stopPoint.x, u.state.z - b.stopPoint.z);
        if (db < 8.5) {
          return { stop: s, dist: db, aligned: true, routeS: b.routeS };
        }
      }
    }

    // 2. Sinon prochain arrêt en aval sur la route
    let bestStop = lineStops[0];
    let bestDist = Infinity;
    let bestS = 0;
    for (const s of lineStops) {
      const bulb = s.bulbs.find((b) => b.direction === u.direction) ?? s.bulbs[0];
      const ahead = bulb.routeS - proj.s;
      if (ahead > -2 && ahead < bestDist) {
        bestDist = Math.max(0, ahead);
        bestS = bulb.routeS;
        bestStop = s;
      }
    }
    if (!Number.isFinite(bestDist)) {
      // Proche du terminus de fin de route
      bestStop = u.direction === 'outbound' ? this.network.stops[1] : this.network.stops[0];
      bestDist = Math.max(0, u.route.length - proj.s);
      bestS = u.route.length;
    }
    return { stop: bestStop, dist: bestDist, aligned: bestDist < 5.5, routeS: bestS };
  }

  flipAiDirection(u: BusUnit): void {
    const nextDir: BusDirection = u.direction === 'outbound' ? 'inbound' : 'outbound';
    const nextRoute = this.network.routes[`${u.lineId}_${nextDir}`];
    const startPt = sampleBusRoute(nextRoute, 6);
    // Garde d'occupation : deux bus de sens opposé visaient le même point de
    // départ et se chevauchaient.
    const occupied = this.units.some(
      (other) => other !== u && Math.hypot(other.state.x - startPt.x, other.state.z - startPt.z) < 14
    );
    if (occupied) return;
    u.direction = nextDir;
    u.route = nextRoute;
    u.state.x = startPt.x;
    u.state.y = startPt.y;
    u.state.z = startPt.z;
    u.state.yaw = startPt.yaw;
    u.state.speed = 0;
    u.aiLastStopId = null;
    const meta = BUS_LINES[u.lineId];
    u.visual.setDestinationText(nextDir === 'outbound' ? meta.outboundLabel : meta.inboundLabel);
  }

  /** Mise à jour principale (flotte IA, bus joueur, croisements R24, LOD et audio). */

  /** Mise à jour principale (flotte IA, bus joueur, croisements R24, LOD et audio). */
  update(
    dt: number,
    playerPos: Vec3,
    eveningFactor: number,
    tramCrossings: readonly ActiveCrossingBlock[],
    dynamicVehicleBoxes: readonly Box[] = []
  ): void {
    stepBusSystemUpdate(this, dt, playerPos, eveningFactor, tramCrossings, dynamicVehicleBoxes);
  }

  hudSnapshot(): BusHudSnapshot | null {
    const u = this.drivingUnit ?? this.passengerUnit;
    if (!u) return null;
    const st = u.state;
    const meta = BUS_LINES[u.lineId];
    const info = this.findNearestOrNextStop(u);
    return {
      mode: this.drivingUnit ? 'driver' : 'passenger',
      lineId: u.lineId,
      lineColor: meta.colorHex,
      unitCode: u.code,
      destination: u.direction === 'outbound' ? meta.outboundLabel : meta.inboundLabel,
      speedKmh: Math.round(Math.abs(st.speed) * 3.6),
      speedLimitKmh: st.speedLimitKmh,
      overspeed: st.overspeed,
      gear: st.gear,
      parkingBrake: st.parkingBrake,
      frontDoor: st.frontDoorTarget,
      rearDoor: st.rearDoorTarget,
      doorsMoving: Math.abs(st.frontDoorPos - (st.frontDoorTarget ? 1 : 0)) > 0.04 || Math.abs(st.rearDoorPos - (st.rearDoorTarget ? 1 : 0)) > 0.04,
      kneel: st.kneelTarget,
      blinker: st.blinker,
      hazards: st.hazards,
      headlights: st.headlights,
      wipers: st.wipers,
      lineAssist: st.lineAssist,
      nextStopName: info.stop.name,
      distToNextStop: Math.round(info.dist),
      alignedAtStop: info.aligned ? info.stop.name : null,
      passengersOnboard: u.passengers.length + (this.passengerUnit === u ? 1 : 0),
      cameraMode: this.cameraMode,
      stopRequested: this.passengerStopRequested,
    };
  }

  /** Marqueurs temps réel des 10 bus pour la mini-carte et la grande carte [M]. */
  mapBuses(): BusMapMarker[] {
    return this.units.map((u) => ({
      id: u.id,
      lineId: u.lineId,
      x: u.state.x,
      z: u.state.z,
      yaw: u.state.yaw,
      isPlayer: u === this.drivingUnit || u === this.passengerUnit,
      isStationParked: u.kind === 'station' && u !== this.drivingUnit,
    }));
  }

  /** Parcourt les groupes visuels des bus actifs pour l'interpolation 120→affichage Hz. */
  visitVisuals(cb: (obj: T.Object3D) => void): void {
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.visual.root.visible) cb(u.visual.root);
    }
  }

  dispose(): void {
    this.game.audio.updateBus?.({ active: false, speed: 0, throttle: 0, braking: false, distance: 100, interior: false });
    for (const u of this.units) {
      for (const p of u.passengers) disposeMiniPassenger(p.group);
      u.passengers.length = 0;
      u.visual.dispose();
    }
    this.units.length = 0;
    this.infra.dispose();
    this.game.scene.remove(this.root);
    this.drivingUnit = null;
    this.passengerUnit = null;
  }
}
