/**
 * ============================================================================
 * CONTRÔLEUR DU RÉSEAU TRAMWAY LIGNE T1 — FLOTTE IA, CONDUITE & PASSAGERS
 * ============================================================================
 *
 * Orchestre tout le trafic ferroviaire de Blackowl :
 *  - 6 rames IA régulières (3 Aller + 3 Retour) cadencées dans les deux sens ;
 *  - 4 rames garées aux 2 Gares Terminus (Sylva-Nord & Port-Aigue Sud) prêtes
 *    à être pilotées par le joueur avec aiguillage automatique sur la Ligne T1 ;
 *  - Flux vivant de passagers PNJ montant et descendant aux 12 arrêts ;
 *  - Mode Conducteur joueur (cabine 1P avec pupitre 3D, vue 3P commutable,
 *    boutons portes/gong/klaxon/inverseur/phares/annonce/essuie-glaces/FU,
 *    limites de vitesse, cantonnement anti-collision et bonus de desserte) ;
 *  - Mode Passager joueur (montée à bord des rames IA, vue assise/debout,
 *    descente à n'importe quelle station) ;
 *  - Synchronisation temps réel des 16 croisements routiers (feux R24 & R17)
 *    avec le trafic automobile et l'audio ferroviaire.
 */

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

import {
  type ActiveCrossingBlock,
  type OnboardPassengerVisual,
  type TramCameraMode,
  type TramConsoleAction,
  type TramHudSnapshot,
  type TramMapMarker,
  type TramPromptOption,
  type TramUnit,
  buildOnboardPassengerMesh,
  probeFor,
  pushPointOutOfTramBoxes,
  stepTramSystem,
} from './tram-controller-step.ts';
export {
  pushPointOutOfTramBoxes,
  type ActiveCrossingBlock,
  type TramCameraMode,
  type TramConsoleAction,
  type TramHudSnapshot,
  type TramMapMarker,
  type TramPromptOption,
};

export class TramSystem {
  readonly root = new T.Group();
  readonly network: TramNetworkData;
  readonly infrastructure: TramInfrastructure;
  readonly switches: TramSwitchController;
  readonly diamondInterlock: TramDiamondInterlock;
  readonly units: TramUnit[] = [];
  readonly ownedGeos: T.BufferGeometry[] = [];
  readonly ownedMats: T.Material[] = [];
  readonly colliderCache: Box[] = [];
  readonly allColliderCache: Box[] = [];
  readonly playerUnitColliderCache: Box[] = [];
  readonly crossingStates: CrossingSignalState[];
  readonly activeCrossingsCache: ActiveCrossingBlock[] = [];

  /** Rame actuellement pilotée par le joueur (null sinon). */
  drivingUnit: TramUnit | null = null;
  /** Rame dans laquelle le joueur voyage en tant que passager (null sinon). */
  passengerUnit: TramUnit | null = null;
  passengerSlotIndex = 0;
  passengerSeated = true;
  passengerStopRequested = false;

  cameraMode: TramCameraMode = 'cab';
  cabLookYawOffset = 0;
  cabLookPitch = -0.04;
  exteriorOrbitYaw = 0;
  hudDriveHold: 'none' | 'forward' | 'reverse' = 'none';
  crossingBellTimer = 0;
  passengerSeed = 1;
  passengerAnimClock = 0;
  lastAnnouncedStop = '';

  /** Active ou relâche le maintien continu des boutons Avancer / Reculer du pupitre HUD ou mobile. */
  setHudDriveInput(dir: 'none' | 'forward' | 'reverse'): void {
    this.hudDriveHold = dir;
  }

  constructor(
    readonly game: Game,
    readonly city: BlackowlCityData
  ) {
    this.root.name = 'tramway-system';
    this.network = city.tramNetwork;
    this.infrastructure = new TramInfrastructure(this.network);
    this.switches = new TramSwitchController(this.network.switches);
    this.diamondInterlock = new TramDiamondInterlock(this.network);
    this.root.add(this.infrastructure.root);
    this.crossingStates = this.network.allCrossings.map(() => ({
      active: false,
      outboundAspect: 'proceed' as TramSignalAspect,
      inboundAspect: 'proceed' as TramSignalAspect,
    }));

    this.spawnFleet();
    game.scene.add(this.root);
  }

  get isPlayerDriving(): boolean {
    return this.drivingUnit !== null;
  }

  get isPlayerPassenger(): boolean {
    return this.passengerUnit !== null;
  }

  get isPlayerInTram(): boolean {
    return this.drivingUnit !== null || this.passengerUnit !== null;
  }

  spawnFleet(): void {
    // 1. 6 rames IA régulières Ligne T1 (3 Aller + 3 Retour) cadencées
    const outLen = this.network.outbound.length;
    const inLen = this.network.inbound.length;

    for (let i = 0; i < 3; i++) {
      const startS = clamp(65 + (i * (outLen - 160)) / 3, 40, outLen - 50);
      this.createUnit(`ai-out-${i + 1}`, `T1-0${i + 1}`, 'T1', 'ai', 'outbound', this.network.outbound, startS, TRAM_LINES.T1.colorNum);
    }
    for (let i = 0; i < 3; i++) {
      const startS = clamp(95 + (i * (inLen - 160)) / 3, 40, inLen - 50);
      this.createUnit(`ai-in-${i + 1}`, `T1-0${i + 4}`, 'T1', 'ai', 'inbound', this.network.inbound, startS, TRAM_LINES.T1.colorNum);
    }

    // 2. 4 rames IA Express Ligne T2 (2 Aller + 2 Retour) en livrée Ambre Express
    const t2 = this.network.lines.T2;
    for (let i = 0; i < 2; i++) {
      const startS = clamp(90 + (i * (t2.outbound.length - 200)) / 2, 45, t2.outbound.length - 55);
      this.createUnit(`ai-t2-out-${i + 1}`, `T2-0${i + 1}`, 'T2', 'ai', 'outbound', t2.outbound, startS, TRAM_LINES.T2.colorNum);
    }
    for (let i = 0; i < 2; i++) {
      const startS = clamp(120 + (i * (t2.inbound.length - 200)) / 2, 45, t2.inbound.length - 55);
      this.createUnit(`ai-t2-in-${i + 1}`, `T2-0${i + 3}`, 'T2', 'ai', 'inbound', t2.inbound, startS, TRAM_LINES.T2.colorNum);
    }

    // 2b. 4 rames IA Panoramiques Ligne T3 (2 Aller + 2 Retour — 4 Biomes en 3D) en livrée Cyan Alpin
    const t3 = this.network.lines.T3;
    for (let i = 0; i < 2; i++) {
      const startS = clamp(110 + (i * (t3.outbound.length - 220)) / 2, 50, t3.outbound.length - 60);
      this.createUnit(`ai-t3-out-${i + 1}`, `T3-0${i + 1}`, 'T3', 'ai', 'outbound', t3.outbound, startS, TRAM_LINES.T3.colorNum);
    }
    for (let i = 0; i < 2; i++) {
      const startS = clamp(160 + (i * (t3.inbound.length - 220)) / 2, 50, t3.inbound.length - 60);
      this.createUnit(`ai-t3-in-${i + 1}`, `T3-0${i + 3}`, 'T3', 'ai', 'inbound', t3.inbound, startS, TRAM_LINES.T3.colorNum);
    }

    // 3. 10 rames garées dans les 5 Gares Terminus T1, T2 & T3 prêtes à être pilotées par le joueur
    const t1DepotColors = [0xd6363c, 0x2e86ab, 0xd6363c, 0x2f8f7b];
    const t2DepotColors = [0xf59e0b, 0xd97706, 0xf59e0b, 0xea580c];
    const t3DepotColors = [0x06b6d4, 0x0891b2];
    let cIdx1 = 0;
    let cIdx2 = 0;
    let cIdx3 = 0;
    for (const dp of this.network.allDepots) {
      for (const sd of dp.sidings) {
        const code =
          sd.label.split('·')[1]?.trim() ??
          `${dp.lineId}-10${dp.lineId === 'T1' ? cIdx1 + 1 : dp.lineId === 'T2' ? cIdx2 + 1 : cIdx3 + 1}`;
        const color =
          dp.lineId === 'T2'
            ? t2DepotColors[cIdx2++ % t2DepotColors.length]
            : dp.lineId === 'T3'
              ? t3DepotColors[cIdx3++ % t3DepotColors.length]
              : t1DepotColors[cIdx1++ % t1DepotColors.length];
        this.createUnit(
          sd.id,
          code,
          dp.lineId,
          'depot',
          dp.exitDirection,
          sd.track,
          sd.parkS,
          color
        );
      }
    }
  }

  createUnit(
    id: string,
    code: string,
    lineId: TramLineId,
    kind: 'ai' | 'depot',
    direction: TramDirection,
    track: TramTrack,
    startS: number,
    accentColor: number
  ): TramUnit {
    const visual = buildTramVisual(accentColor, code, lineId);
    const meta = TRAM_LINES[lineId];
    visual.setDestinationText(direction === 'outbound' ? meta.outboundLabel : meta.inboundLabel);
    const state = createTramPhysicsState(startS, 1);
    if (kind === 'depot') {
      state.notch = 0;
      state.reverser = 1;
    }
    const art = computeTramArticulation(track, startS);
    visual.updateVisual(art, state, 0, 0, true, false, 0);
    this.root.add(visual.root);

    const makeBox = (car: { x: number; z: number; yaw: number }, len: number): Box => ({
      x: car.x,
      z: car.z,
      w: TRAM_WIDTH,
      d: len,
      h: TRAM_ROOF_Y,
      rotY: car.yaw,
      obb: true,
      solid: true,
      topWalkable: true,
    });
    const boxes: [Box, Box, Box] = [
      makeBox(art.cars[0], 7.6),
      makeBox(art.cars[1], 6.0),
      makeBox(art.cars[2], 7.6),
    ];

    const unit: TramUnit = {
      id,
      code,
      lineId,
      kind,
      direction,
      track,
      state,
      visual,
      art,
      boxes,
      aiDwellTimer: 0,
      aiLastStopId: null,
      servedStopIds: new Set(),
      playerOwned: false,
      passengers: [],
      bellCooldown: 0,
      sparkCooldown: 0,
    };

    // Peuple les rames IA dès le départ avec 5 à 8 passagers PNJ réalistes à bord
    if (kind === 'ai') {
      const initialCount = 5 + (this.units.length % 4);
      this.syncUnitPassengers(unit, initialCount);
    }

    this.units.push(unit);
    return unit;
  }

  /** Ajoute ou retire proprement des passagers PNJ visibles à l'intérieur des 3 caisses. */
  syncUnitPassengers(unit: TramUnit, targetCount: number): void {
    const slots = unit.visual.passengerSlots;
    const clamped = clamp(targetCount, 0, Math.min(14, slots.length));
    while (unit.passengers.length > clamped) {
      const removed = unit.passengers.pop()!;
      unit.visual.cars[removed.carIndex].remove(removed.group);
      // Libère immédiatement les géométries/matériaux du passager retiré (sinon
      // ils restaient dans ownedGeos/ownedMats jusqu'au démontage : fuite en session).
      disposeOccupantGroup(removed.group);
    }
    const usedSlots = new Set(unit.passengers.map((p) => p.slotIndex));
    while (unit.passengers.length < clamped) {
      let chosen = -1;
      for (let k = 0; k < slots.length; k++) {
        const idx = (this.passengerSeed + k * 5) % slots.length;
        if (!usedSlots.has(idx)) {
          chosen = idx;
          break;
        }
      }
      if (chosen < 0) break;
      usedSlots.add(chosen);
      const sl = slots[chosen];
      const seed = this.passengerSeed++;
      const mesh = buildOnboardPassengerMesh(seed, sl.seated, this.ownedGeos, this.ownedMats);
      mesh.position.set(sl.localX, sl.localY, sl.localZ);
      mesh.rotation.y = sl.facingYaw;
      unit.visual.cars[sl.carIndex].add(mesh);
      unit.passengers.push({
        group: mesh,
        slotIndex: chosen,
        carIndex: sl.carIndex,
        baseYaw: sl.facingYaw,
        phase: seed * 0.7,
      });
    }
  }

  /** Boîtes de collision dynamiques de toutes les rames (désactivées sur la rame du joueur en cabine/passager). */
  getColliders(): Box[] {
    this.colliderCache.length = 0;
    // Garde-corps de viaduc et parois de tunnel T3, auparavant purement visuels.
    this.colliderCache.push(...this.infrastructure.getColliders());
    for (const u of this.units) {
      if (u === this.drivingUnit || u === this.passengerUnit) continue;
      this.colliderCache.push(u.boxes[0], u.boxes[1], u.boxes[2]);
    }
    return this.colliderCache;
  }

  /** Boîtes OBB de la rame actuellement occupée par le joueur (pour que les PNJ ne la traversent jamais). */
  getPlayerUnitColliders(): Box[] {
    this.playerUnitColliderCache.length = 0;
    const active = this.drivingUnit ?? this.passengerUnit;
    if (active) {
      this.playerUnitColliderCache.push(active.boxes[0], active.boxes[1], active.boxes[2]);
    }
    return this.playerUnitColliderCache;
  }

  /** Boîtes OBB de l'ensemble des rames (y compris la rame pilotée par le joueur). */
  getAllColliders(): Box[] {
    this.allColliderCache.length = 0;
    for (const u of this.units) {
      this.allColliderCache.push(u.boxes[0], u.boxes[1], u.boxes[2]);
    }
    return this.allColliderCache;
  }

  /** Empreintes cinématiques des rames en mouvement pour l'esquive préventive des PNJ. */
  movingBodies(): { x: number; z: number; vx: number; vz: number; halfW: number }[] {
    const out: { x: number; z: number; vx: number; vz: number; halfW: number }[] = [];
    for (const u of this.units) {
      const sp = u.state.speed;
      if (Math.abs(sp) < 0.8) continue;
      for (const car of u.art.cars) {
        const vx = Math.sin(car.yaw) * sp;
        const vz = Math.cos(car.yaw) * sp;
        out.push({ x: car.x, z: car.z, vx, vz, halfW: TRAM_WIDTH * 0.5 + 0.35 });
      }
    }
    return out;
  }

  /** Expulse proprement un PNJ hors des caisses OBB de tous les tramways (y compris celui conduit par le joueur). */
  pushActorOutOfTrams(pos: { x: number; z: number }, radius = 0.44): { x: number; z: number; pushed: boolean } {
    return pushPointOutOfTramBoxes(pos, radius, this.getAllColliders());
  }

  /** Croisements actuellement bloqués par le passage d'un tramway (pour arrêter les voitures). */
  activeCrossings(): readonly ActiveCrossingBlock[] {
    return this.activeCrossingsCache;
  }

  /** Marqueurs temps réel pour la mini-carte et la carte complète [M]. */
  mapTrams(): TramMapMarker[] {
    return this.units.map((u) => {
      const c = u.art.cars[1];
      return {
        id: u.id,
        lineId: u.lineId,
        x: c.x,
        z: c.z,
        yaw: c.yaw,
        isPlayer: u === this.drivingUnit || u === this.passengerUnit,
        isDepotParked: u.kind === 'depot' && !u.playerOwned && Math.abs(u.state.speed) < 0.1,
      };
    });
  }

  /** Trouve l'arrêt de tramway le plus proche d'une rame dans son sens de marche (sur sa propre ligne T1/T2). */
  findNextStop(unit: TramUnit): { stop: TramStopSpec; dist: number; aligned: boolean } {
    const dir = unit.direction;
    const lineStops = this.network.lines[unit.lineId].stops;
    const isDepot = !!unit.track.mergeInto;
    if (isDepot) {
      const depotStop = dir === 'outbound' ? lineStops[0] : lineStops[lineStops.length - 1];
      return { stop: depotStop, dist: Math.max(0, unit.track.length - unit.state.s), aligned: false };
    }
    const stops = lineStops;
    const travelBack = unit.state.reverser < 0;
    let bestStop = stops[dir === 'outbound' ? stops.length - 1 : 0];
    let bestDist = Infinity;
    let alignedStop: TramStopSpec | null = null;

    for (const st of stops) {
      const stS = dir === 'outbound' ? st.outboundS : st.inboundS;
      const diff = travelBack ? unit.state.s - stS : stS - unit.state.s;
      if (Math.abs(diff) <= 6.2) {
        alignedStop = st;
      }
      if (diff >= -4.0 && diff < bestDist) {
        bestDist = diff;
        bestStop = st;
      }
    }
    if (alignedStop) {
      const stS = dir === 'outbound' ? alignedStop.outboundS : alignedStop.inboundS;
      return { stop: alignedStop, dist: Math.abs(stS - unit.state.s), aligned: true };
    }
    return { stop: bestStop, dist: Number.isFinite(bestDist) ? Math.max(0, bestDist) : 0, aligned: false };
  }

  /** Empreintes physiques des 3 caisses de chaque rame pour empêcher les véhicules PNJ de traverser le tramway. */
  trafficObstacles(): { x: number; y: number; z: number; radius: number }[] {
    const out: { x: number; y: number; z: number; radius: number }[] = [];
    for (const u of this.units) {
      const cars = u.art.cars;
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i];
        out.push({ x: car.x, y: 0, z: car.z, radius: 1.6 });
        // Points intermédiaires entre caisses : 3 cercles espacés de ~7,9 m
        // laissaient des trous où les voitures s'engouffraient dans le flanc.
        const next = cars[i + 1];
        if (next) {
          out.push({ x: car.x + (next.x - car.x) / 3, y: 0, z: car.z + (next.z - car.z) / 3, radius: 1.6 });
          out.push({ x: car.x + ((next.x - car.x) * 2) / 3, y: 0, z: car.z + ((next.z - car.z) * 2) / 3, radius: 1.6 });
        }
      }
    }
    return out;
  }

  /** Temps d'attente estimé (en secondes) avant l'arrivée de la prochaine rame IA à une station. */
  getStopEtaSeconds(stopId: string): number | null {
    const stop = this.network.stops.find((s) => s.id === stopId);
    if (!stop) return null;
    let bestEta = Infinity;
    for (const u of this.units) {
      if (u.kind !== 'ai') continue;
      if (stop.lineId && stop.lineId !== u.lineId) continue;
      const targetS = u.direction === 'outbound' ? stop.outboundS : stop.inboundS;
      const delta = targetS - u.state.s;
      if (delta >= -8 && delta < 1200) {
        const speed = Math.max(6.0, Math.abs(u.state.speed));
        const eta = delta <= 8 ? 0 : delta / speed + u.aiDwellTimer;
        if (eta < bestEta) bestEta = eta;
      }
    }
    return Number.isFinite(bestEta) ? Math.round(bestEta) : null;
  }

  /** Invite contextuelle [E] pour monter en cabine, en passager ou descendre. */
  promptFor(playerPos: Vec3): TramPromptOption | null {
    if (this.drivingUnit) {
      return {
        kind: 'tram_exit',
        label: 'QUITTER LE TRAMWAY',
        sublabel: `TRAM ${this.drivingUnit.code}`,
        unitId: this.drivingUnit.id,
      };
    }
    if (this.passengerUnit) {
      return {
        kind: 'tram_exit',
        label: 'QUITTER LE TRAMWAY',
        sublabel: `PASSAGER · TRAM ${this.passengerUnit.code}`,
        unitId: this.passengerUnit.id,
      };
    }

    let best: { opt: TramPromptOption; dist: number } | null = null;
    for (const u of this.units) {
      const speedKmh = Math.abs(u.state.speed) * 3.6;
      if (speedKmh > 9) continue;

      // 1. Accès cabine conducteur sur les rames de dépôt / pilotables (aux extrémités avant ou arrière)
      if (u.kind === 'depot' || u.playerOwned) {
        for (const cabCar of [u.art.cars[0], u.art.cars[2]]) {
          const dCab = Math.hypot(playerPos.x - cabCar.x, playerPos.z - cabCar.z);
          if (dCab < 4.8 && (!best || dCab < best.dist)) {
            best = {
              dist: dCab,
              opt: {
                kind: 'tram_drive',
                label: `PILOTER LE TRAMWAY · ${u.code}`,
                sublabel: u.track.mergeInto ? 'GARE DÉPÔT · MONTER EN CABINE' : 'CABINE CONDUCTEUR · LIGNE T1',
                unitId: u.id,
              },
            };
          }
        }
      }

      // 2. Accès passager sur n'importe quelle rame IA (portes ouvertes ou à l'arrêt en station)
      if (u.kind === 'ai') {
        const doorsOpen = u.state.doorsLeft > 0.25 || u.state.doorsRight > 0.25;
        if (!doorsOpen && speedKmh > 2.5) continue;
        for (const car of u.art.cars) {
          const dCar = Math.hypot(playerPos.x - car.x, playerPos.z - car.z);
          if (dCar < 3.6 && (!best || dCar < best.dist)) {
            best = {
              dist: dCar,
              opt: {
                kind: 'tram_passenger',
                label: `MONTER EN PASSAGER · TRAM ${u.code}`,
                sublabel: u.direction === 'outbound' ? 'DIRECTION PORT-AIGUE SUD' : 'DIRECTION SYLVA-NORD',
                unitId: u.id,
              },
            };
          }
        }
      }
    }
    return best?.opt ?? null;
  }

  /** Déclenche l'interaction [E] (monter en cabine, monter en passager ou descendre). */
  interact(playerPos: Vec3): boolean {
    if (this.drivingUnit) {
      return this.exitDriver();
    }
    if (this.passengerUnit) {
      return this.exitPassenger();
    }

    const opt = this.promptFor(playerPos);
    if (!opt) return false;
    const unit = this.units.find((u) => u.id === opt.unitId);
    if (!unit) return false;
    if (opt.kind === 'tram_drive') {
      this.boardDriver(unit);
      return true;
    }
    if (opt.kind === 'tram_passenger') {
      this.boardPassenger(unit);
      return true;
    }
    return false;
  }

  boardDriver(unit: TramUnit): void {
    const g = this.game;
    this.drivingUnit = unit;
    unit.playerOwned = true;
    unit.state.emergencyBrake = false;
    unit.state.notch = 0;
    this.cameraMode = 'cab';
    this.cabLookYawOffset = 0;
    this.cabLookPitch = -0.04;
    this.exteriorOrbitYaw = 0;
    g.aimDown = false;
    g.mouseDown = false;
    g.gun.visible = false;
    g.audio.tramStationChime?.();
    g.hooks.event('notice', {
      text: `Cabine ${unit.code} activée · Z Avancer · S Reculer · Espace FU · O Portes · F Phares · E Quitter`,
    });
  }

  exitDriver(): boolean {
    const unit = this.drivingUnit;
    if (!unit) return false;
    // Arrêt net et descente immédiate sur place (sans blocage de frein ni retour au départ)
    this.hudDriveHold = 'none';
    unit.state.speed = 0;
    unit.state.notch = 0;
    unit.state.emergencyBrake = false;
    const cabCar = unit.state.reverser < 0 ? unit.art.cars[2] : unit.art.cars[0];
    const safe = this.safeExitPoint(unit, cabCar);
    if (!safe) {
      this.game.hooks.event('notice', {
        text: 'Descente impossible ici : arrêtez le tramway à un arrêt (pas en tunnel ni sur un viaduc).',
      });
      return true;
    }
    this.placePlayerOutsideCar(safe);
    this.drivingUnit = null;
    this.game.gun.visible = true;
    this.game.audio.updateTram?.({
      active: false, speed: 0, throttle: 0, braking: false, emergency: false, curveIntensity: 0, distance: 0, interior: false, railJointHit: false,
    });
    return true;
  }

  boardPassenger(unit: TramUnit): void {
    const g = this.game;
    this.passengerUnit = unit;
    this.passengerSeated = true;
    this.passengerStopRequested = false;
    const seatSlots = unit.visual.passengerSlots
      .map((s, idx) => ({ s, idx }))
      .filter((item) => item.s.seated && item.s.carIndex === 1);
    this.passengerSlotIndex = seatSlots.length ? seatSlots[0].idx : 0;
    this.cabLookYawOffset = 0;
    this.cabLookPitch = 0;
    g.aimDown = false;
    g.mouseDown = false;
    g.gun.visible = false;
    g.audio.tone(660, 0.12, 'sine', 0.08);
    g.hooks.event('notice', {
      text: `À bord du Tramway ${unit.code} · [C] changer siège/debout · [E] descendre au quai`,
    });
  }

  exitPassenger(): boolean {
    const unit = this.passengerUnit;
    if (!unit) return false;
    const safe = this.safeExitPoint(unit, unit.art.cars[1]);
    if (!safe) {
      this.passengerStopRequested = true;
      this.game.hooks.event('notice', { text: 'Descente uniquement à un arrêt : arrêt demandé.' });
      return true;
    }
    this.placePlayerOutsideCar(safe);
    this.passengerUnit = null;
    this.passengerStopRequested = false;
    this.game.gun.visible = true;
    this.game.audio.tone(440, 0.1, 'triangle', 0.06);
    return true;
  }

  /** Point de descente sûr : quai à l'arrêt, sinon sol ferme à côté de la voie. */
  safeExitPoint(
    unit: TramUnit,
    car: { x: number; y: number; z: number; yaw: number }
  ): Vec3 | null {
    if (unit.track.mergeInto) {
      const depot = this.network.allDepots.find((dp) => dp.sidings.some((sd) => sd.track === unit.track));
      const y = (depot?.y ?? car.y) + 0.05;
      const rx = -Math.cos(car.yaw);
      const rz = Math.sin(car.yaw);
      for (const side of [1, -1] as const) {
        const x = clamp(car.x + rx * side * 2.8, -BLACKOWL_HALF + 8, BLACKOWL_HALF - 8);
        const z = clamp(car.z + rz * side * 2.8, -BLACKOWL_HALF + 8, BLACKOWL_HALF - 8);
        if (!circleBlocked({ x, z }, 0.45, this.city.map.props, y, 1.63)) return { x, y, z };
      }
      return null;
    }

    const stopInfo = this.findNextStop(unit);
    if (stopInfo.aligned) {
      const platform = stopInfo.stop.platforms.find((pl) => pl.direction === unit.direction);
      if (platform) {
        return {
          x: platform.waitPoint.x,
          y: platform.y + PLATFORM_HEIGHT + 0.02,
          z: platform.waitPoint.z,
        };
      }
    }

    const smp = sampleTrack(unit.track, unit.state.s);
    if (smp.gradeKind === 'tunnel' || smp.gradeKind === 'viaduct' || smp.gradeKind === 'bridge') return null;
    const rx = -Math.cos(car.yaw);
    const rz = Math.sin(car.yaw);
    for (const side of [1, -1] as const) {
      const x = clamp(car.x + rx * side * 2.18, -BLACKOWL_HALF + 8, BLACKOWL_HALF - 8);
      const z = clamp(car.z + rz * side * 2.18, -BLACKOWL_HALF + 8, BLACKOWL_HALF - 8);
      const y = worldGroundHeightAt(x, z, car.y + 1.2) + 0.03;
      const water = waterLevelAt(x, z);
      if (water !== null && y < water + 0.35) continue;
      if (!circleBlocked({ x, z }, 0.45, this.city.map.props, y, 1.63)) return { x, y, z };
    }
    return null;
  }

  placePlayerOutsideCar(safe: Vec3): void {
    const p = this.game.player;
    p.x = safe.x;
    p.y = safe.y;
    p.z = safe.z;
    p.vx = 0;
    p.vz = 0;
    this.game.grounded = true;
    this.game.velocityY = 0;
    this.game.isSwimming = false;
  }

  /** Force la sortie immédiate (ex. téléportation maison, voyage rapide ou mort). */
  forceExit(): void {
    this.hudDriveHold = 'none';
    if (this.drivingUnit) {
      this.drivingUnit.state.speed = 0;
      this.drivingUnit.state.notch = 0;
      this.drivingUnit = null;
      this.game.gun.visible = true;
    }
    if (this.passengerUnit) {
      this.passengerUnit = null;
      this.passengerStopRequested = false;
      this.game.gun.visible = true;
    }
  }

  /** Exécute une commande du pupitre conducteur (clavier ou bouton HUD/tactile). */
  handleAction(action: TramConsoleAction): boolean {
    if (this.passengerUnit) {
      if (action === 'camera') {
        this.passengerSeated = !this.passengerSeated;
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
      case 'throttle_up':
        if (areDoorsOpenOrMoving(st)) {
          this.game.hooks.event('notice', { text: 'Sécurité portes : fermez les portes [O] avant de démarrer.' });
          return true;
        }
        st.emergencyBrake = false;
        stepTramNotch(st, 1);
        this.game.audio.tone(540 + st.notch * 35, 0.04, 'triangle', 0.045);
        return true;
      case 'throttle_down':
        stepTramNotch(st, -1);
        this.game.audio.tone(420 + st.notch * 28, 0.04, 'triangle', 0.045);
        return true;
      case 'emergency':
        st.emergencyBrake = !st.emergencyBrake;
        st.notch = st.emergencyBrake ? -5 : 0;
        if (st.emergencyBrake) {
          this.game.audio.burst(0.28, 1200, 0.22);
          this.game.audio.tone(240, 0.25, 'sawtooth', 0.11);
          this.game.hooks.event('notice', { text: 'FREIN D’URGENCE MAGNÉTIQUE ENGAGÉ !' });
        } else {
          this.game.audio.ui();
        }
        return true;
      case 'bell':
        this.game.audio.tramBell?.(0);
        return true;
      case 'horn':
        this.game.audio.tramHorn?.(0);
        return true;
      case 'doors_auto': {
        const side: 'left' | 'right' = st.reverser < 0 ? 'left' : 'right';
        return this.toggleDoorSide(u, side);
      }
      case 'doors_left':
        return this.toggleDoorSide(u, 'left');
      case 'doors_right':
        return this.toggleDoorSide(u, 'right');
      case 'reverser': {
        if (Math.abs(st.speed) > 0.35) {
          this.game.hooks.event('notice', { text: 'Inverseur verrouillé : immobilisez la rame (0 km/h) d’abord.' });
          return true;
        }
        const next: TramReverser = st.reverser === 1 ? -1 : 1;
        setTramReverser(st, next);
        this.cabLookYawOffset = 0;
        const meta = TRAM_LINES[u.lineId];
        const dest = (u.direction === 'outbound') !== (next < 0) ? meta.outboundLabel : meta.inboundLabel;
        u.visual.setDestinationText(dest);
        this.game.audio.tone(next > 0 ? 640 : 480, 0.1, 'triangle', 0.07);
        this.game.hooks.event('notice', { text: next > 0 ? 'Inverseur : MARCHE AVANT (Cabine avant)' : 'Inverseur : MARCHE ARRIÈRE (Cabine opposée)' });
        return true;
      }
      case 'headlights':
        st.headlights = !st.headlights;
        this.game.audio.ui();
        return true;
      case 'wipers':
        st.wipers = !st.wipers;
        this.game.audio.ui();
        return true;
      case 'announce': {
        const nextStop = this.findNextStop(u);
        this.game.audio.tramStationChime?.();
        this.game.hooks.event('notice', {
          text: `Annonce voyageurs : « Prochain arrêt : ${nextStop.stop.name} — descente côté quai. »`,
        });
        return true;
      }
      case 'toggle_switch': {
        const res = this.switches.toggleUpcomingForPlayer(probeFor(this, u));
        if (!res.ok || !res.state) {
          this.game.audio.tone(240, 0.08, 'sawtooth', 0.05);
          this.game.hooks.event('notice', { text: res.reason ?? 'Aiguillage non manœuvrable ici.' });
          return true;
        }
        this.game.audio.burst(0.06, 520, 0.11);
        this.game.audio.tone(res.state.position === 'T2' ? 760 : 620, 0.08, 'triangle', 0.065);
        this.game.hooks.event('notice', {
          text: `Aiguillage ${res.state.spec.label} orienté vers LIGNE ${res.state.position} (${res.state.position === 'T1' ? 'voie directe' : 'branche Express'})`,
        });
        return true;
      }
      case 'camera':
        this.cameraMode = this.cameraMode === 'cab' ? 'exterior' : this.cameraMode === 'exterior' ? 'interior' : 'cab';
        this.game.audio.ui();
        return true;
      case 'exit':
        return this.exitDriver();
    }
  }

  toggleDoorSide(u: TramUnit, side: 'left' | 'right'): boolean {
    const curTarget = side === 'left' ? u.state.doorsLeftTarget : u.state.doorsRightTarget;
    const wantOpen = !curTarget;
    if (!setTramDoors(u.state, side, wantOpen)) {
      this.game.hooks.event('notice', { text: 'Portes verrouillées en marche : arrêtez le tramway (< 2 km/h).' });
      return true;
    }
    this.game.audio.tramDoor?.(wantOpen, 0);
    if (wantOpen) {
      this.handlePlayerStationBoarding(u);
    }
    return true;
  }

  /** Échange de passagers & bonus de conduite réaliste quand le joueur dessert proprement un arrêt. */
  handlePlayerStationBoarding(u: TramUnit): void {
    const info = this.findNextStop(u);
    if (!info.aligned) return;
    const prevCount = u.passengers.length;
    const delta = ((this.passengerSeed % 5) - 1);
    const nextCount = clamp(prevCount + (prevCount < 3 ? 3 : delta), 2, 12);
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

  /** Applique les mouvements souris libres en cabine / mode passager / caméra extérieure. */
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
      this.cabLookYawOffset = clamp(this.cabLookYawOffset - dx * sens, -1.95, 1.95);
      this.cabLookPitch = clamp(this.cabLookPitch - dy * sens * inv, -0.75, 0.65);
    }
  }

  /** Met à jour la caméra et la position du joueur lorsqu'il conduit ou voyage en tramway. */
  updatePlayerInTram(dt: number): void {
    const g = this.game;
    const p = g.player;
    g.gun.visible = false;
    g.aimAmount = 0;

    // 1. Mode Conducteur : caméra Cabine 1P / Extérieur 3P / Intérieur (traction Z/S traitée dans step())
    if (this.drivingUnit) {
      const u = this.drivingUnit;

      const activeEnd: 0 | 1 = u.state.reverser < 0 ? 1 : 0;
      const cabCar = activeEnd === 0 ? u.art.cars[0] : u.art.cars[2];
      const eyeLocal = u.visual.cabEyeLocal[activeEnd];
      const cosY = Math.cos(cabCar.yaw);
      const sinY = Math.sin(cabCar.yaw);
      const wx = cabCar.x + eyeLocal.x * cosY + eyeLocal.z * sinY;
      const wz = cabCar.z - eyeLocal.x * sinY + eyeLocal.z * cosY;

      p.x = wx;
      p.y = cabCar.y + TRAM_FLOOR_Y;
      p.z = wz;
      p.vx = Math.sin(cabCar.yaw) * u.state.speed;
      p.vz = Math.cos(cabCar.yaw) * u.state.speed;
      // Three.js caméra regarde vers -Z : un objet regardant +Z (yaw = car.yaw) a une caméra orientée à car.yaw + PI
      const forwardCamYaw = cabCar.yaw + (activeEnd === 0 ? Math.PI : 0);
      const cabPitchOff = activeEnd === 0 ? cabCar.pitch : -cabCar.pitch;
      p.yaw = forwardCamYaw + this.cabLookYawOffset;
      p.pitch = this.cabLookPitch + cabPitchOff;

      g.camera.fov = damp(g.camera.fov, this.cameraMode === 'exterior' ? 76 : g.settings.fov, 10, dt);
      g.camera.updateProjectionMatrix();
      g.camera.rotation.order = 'YXZ';

      if (this.cameraMode === 'cab') {
        // Vue 1re personne réaliste DANS la cabine conducteur face au pupitre 3D et aux rails !
        const sway = Math.sin(u.state.odometer * 0.45) * Math.min(0.012, Math.abs(u.state.speed) * 0.0012);
        g.camera.position.set(wx, cabCar.y + eyeLocal.y + sway, wz);
        g.camera.rotation.set(this.cabLookPitch + cabPitchOff, forwardCamYaw + this.cabLookYawOffset, -u.art.maxCurvature * Math.min(0.4, Math.abs(u.state.speed) * 0.04));
      } else if (this.cameraMode === 'interior') {
        const mid = u.art.cars[1];
        g.camera.position.set(mid.x, mid.y + TRAM_FLOOR_Y + 1.52, mid.z);
        g.camera.rotation.set(this.cabLookPitch + mid.pitch, mid.yaw + Math.PI + this.cabLookYawOffset, 0);
      } else {
        // Vue 3e personne panoramique au-dessus de la rame articulée
        const mid = u.art.cars[1];
        const orbitYaw = forwardCamYaw + this.exteriorOrbitYaw;
        const dist = 16.5;
        const camX = mid.x + Math.sin(orbitYaw) * dist;
        const camZ = mid.z + Math.cos(orbitYaw) * dist;
        g.camera.position.set(camX, mid.y + 6.2 - this.cabLookPitch * 5.0, camZ);
        g.camera.lookAt(mid.x, mid.y + 2.0, mid.z);
      }
      return;
    }

    // 2. Mode Passager : assis ou debout dans la salle voyageurs de la rame IA
    if (this.passengerUnit) {
      const u = this.passengerUnit;
      const slot = u.visual.passengerSlots[this.passengerSlotIndex] ?? {
        carIndex: 1 as const,
        localX: 0,
        localY: TRAM_FLOOR_Y,
        localZ: 0,
        facingYaw: 0,
        seated: true,
      };
      const car = u.art.cars[slot.carIndex];
      const cosY = Math.cos(car.yaw);
      const sinY = Math.sin(car.yaw);
      const lx = this.passengerSeated ? slot.localX : 0;
      const lz = this.passengerSeated ? slot.localZ : 0;
      const wx = car.x + lx * cosY + lz * sinY;
      const wz = car.z - lx * sinY + lz * cosY;
      const eyeY = car.y + TRAM_FLOOR_Y + (this.passengerSeated ? 1.18 : 1.62);

      p.x = wx;
      p.y = car.y + TRAM_FLOOR_Y;
      p.z = wz;
      p.vx = Math.sin(car.yaw) * u.state.speed;
      p.vz = Math.cos(car.yaw) * u.state.speed;
      p.yaw = car.yaw + Math.PI + this.cabLookYawOffset;
      p.pitch = this.cabLookPitch + car.pitch;

      g.camera.fov = damp(g.camera.fov, g.settings.fov, 10, dt);
      g.camera.updateProjectionMatrix();
      g.camera.position.set(wx, eyeY, wz);
      g.camera.rotation.order = 'YXZ';
      g.camera.rotation.set(this.cabLookPitch + car.pitch, p.yaw, 0);
    }
  }

  /** Met à jour toute la flotte de tramways, les signaux R24/R17, les passagers, les étincelles et l'audio. */
  step(dt: number, eveningFactor: number, dynamicObstacles: readonly Box[] = []): void {
    stepTramSystem(this, dt, eveningFactor, dynamicObstacles);
  }
  /** Instantané pour le HUD Pupitre Conducteur ou Bandeau Passager. */
  hudSnapshot(): TramHudSnapshot | null {
    const u = this.drivingUnit ?? this.passengerUnit;
    if (!u) return null;
    const line = this.network.lines[u.lineId];
    const stopInfo = this.findNextStop(u);
    const st = u.state;
    const effectiveDest =
      (u.direction === 'outbound') !== (st.reverser < 0)
        ? line.meta.outboundLabel
        : line.meta.inboundLabel;
    return {
      mode: this.drivingUnit ? 'driver' : 'passenger',
      lineId: u.lineId,
      lineColor: line.meta.colorHex,
      unitCode: u.code,
      destination: effectiveDest,
      speedKmh: Math.round(Math.abs(st.speed) * 3.6),
      speedLimitKmh: st.speedLimitKmh,
      nextSpeedLimitKmh: st.nextSpeedLimitKmh,
      distToNextLimit: Math.round(st.distToNextLimit),
      notch: st.notch,
      reverser: st.reverser,
      movingDir: Math.abs(st.speed) < 0.12 ? 'stopped' : st.speed * (st.reverser < 0 ? -1 : 1) >= 0 ? 'forward' : 'reverse',
      doorsLeft: st.doorsLeftTarget,
      doorsRight: st.doorsRightTarget,
      doorsMoving: areDoorsOpenOrMoving(st),
      emergencyBrake: st.emergencyBrake,
      overspeed: st.overspeed,
      atpIntervening: st.atpIntervening,
      headlights: st.headlights,
      wipers: st.wipers,
      signalAspect: st.signalAspect,
      nextStopName: stopInfo.stop.name,
      distToNextStop: Math.round(stopInfo.dist),
      alignedAtStop: stopInfo.aligned ? stopInfo.stop.name : null,
      passengersOnboard: u.passengers.length + (this.passengerUnit ? 1 : 0),
      cameraMode: this.cameraMode,
      onDepotSiding: !!u.track.mergeInto,
      stopRequested: this.passengerStopRequested,
      upcomingSwitch: this.drivingUnit ? this.switches.upcomingSwitchForUnit(probeFor(this, this.drivingUnit)) : null,
    };
  }

  /** Parcourt les caisses et bogies visibles des rames pour l'interpolation 120→affichage Hz. */
  visitVisuals(cb: (obj: T.Object3D) => void): void {
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.visual.root.visible) continue;
      const children = u.visual.root.children;
      for (let j = 0; j < children.length; j++) cb(children[j]);
    }
  }

  dispose(): void {
    this.forceExit();
    this.infrastructure.dispose();
    for (const u of this.units) u.visual.dispose();
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
    this.game.scene.remove(this.root);
  }
}
