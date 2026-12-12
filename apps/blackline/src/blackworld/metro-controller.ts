/**
 * ============================================================================
 * CONTRÔLEUR DU RÉSEAU MÉTRO M1, M2 & M3 — FLOTTE IA, CONDUITE & PASSAGERS
 * ============================================================================
 *
 * Réutilise la physique ferroviaire (`tram-physics.ts`) et le moteur déterministe
 * d'aiguillages (`rail-interlocking.ts`) pour offrir une expérience homogène
 * entre Tramways et Métros :
 *  - 9 rames IA régulières (3 M1 Magenta, 3 M2 Or, 3 M3 Émeraude) bidirectionnelles ;
 *  - 6 rames garées aux 3 dépôts (M1 Cimes, M2 Lac Boréal, M3 Ateliers Braise)
 *    prêtes à être pilotées par le joueur avec insertion automatique sur la ligne ;
 *  - Mode Conducteur identique au tramway (`Z/S`, `O/K/L`, `H`, `R`, `F`, `N`,
 *    `X` bascule d'aiguillage M1↔M3/M2, `Espace` FU, `C` caméra, `E` quitter) ;
 *  - Mode Passager sur toutes les rames IA (`[E]` monter/descendre, `[C]` vue) ;
 *  - Cantonnement anti-collision intra-ligne + inter-lignes & priorités d'aiguillage.
 */

import * as T from 'three';
import type { Game } from '../game.ts';
import { circleBlocked, clamp, damp } from '../math.ts';
import type { Box, Vec3 } from '../types.ts';
import type { BlackowlCityData } from './city-generator.ts';
import { BLACKOWL_HALF } from './districts.ts';
import {
  METRO_FLOOR_Y,
  METRO_LENGTH,
  METRO_LINES,
  METRO_ROOF_Y,
  METRO_WIDTH,
  metroDepotExitThreshold,
  metroDepotMergeMainS,
  setMetroTunnelFloorProvider,
  type MetroLineId,
  type MetroNetworkData,
  type MetroStationSpec,
} from './metro-layout.ts';
import { buildMetroVisual, type MetroVisual } from './metro-mesh.ts';
import { MetroInfrastructure } from './metro-stations.ts';
import {
  RailInterlockingController,
  type RailUnitProbe,
} from './rail-interlocking.ts';
import type {
  TramCameraMode,
  TramConsoleAction,
  TramHudSnapshot,
  TramPromptOption,
} from './tram-controller.ts';
import type { TramDirection, TramLineId, TramTrack } from './tram-layout.ts';
import {
  areDoorsOpenOrMoving,
  computeAiTramNotch,
  computeMetroArticulation,
  createTramPhysicsState,
  setTramDoors,
  setTramReverser,
  stepTramNotch,
  stepTramPhysics,
  type MetroArticulation,
  type TramPhysicsState,
  type TramReverser,
} from './tram-physics.ts';
import { TRAM_LOD, visualTier, type VisualTier } from './visual-lod.ts';

export interface MetroMapMarker {
  id: string;
  lineId: MetroLineId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  isPlayer: boolean;
  isDepotParked: boolean;
}

interface MetroUnit {
  id: string;
  code: string;
  lineId: MetroLineId;
  kind: 'ai' | 'depot';
  direction: TramDirection;
  track: TramTrack;
  state: TramPhysicsState;
  visual: MetroVisual;
  art: MetroArticulation;
  boxes: [Box, Box, Box, Box];
  aiDwellTimer: number;
  aiLastStationId: string | null;
  servedStationIds: Set<string>;
  playerOwned: boolean;
  passengerCount: number;
  lod?: VisualTier;
}

/** Arrêt commercial standard (s). */
const METRO_STATION_DWELL = 7.0;
/** Battement au terminus avant retournement (s). */
const METRO_TERMINUS_DWELL = 18.0;
/** Rayon autour d'une cabine dans lequel une rame à quai attend le joueur (m). */
const METRO_CAB_HOLD_RADIUS = 9.0;
/** Temps de quai maintenu tant que le joueur est près d'une cabine (> 1,5 s : portes encore ouvertes). */
const METRO_CAB_HOLD_DWELL = 2.0;

export class MetroSystem {
  readonly root = new T.Group();
  readonly network: MetroNetworkData;
  readonly infrastructure: MetroInfrastructure;
  readonly switches: RailInterlockingController;
  private readonly units: MetroUnit[] = [];
  private readonly colliderCache: Box[] = [];
  private readonly psdOpenMap = new Map<string, number>();

  private drivingUnit: MetroUnit | null = null;
  private passengerUnit: MetroUnit | null = null;
  private passengerSlotIndex = 0;
  private passengerSeated = true;
  private passengerStopRequested = false;

  private cameraMode: TramCameraMode = 'cab';
  private cabLookYawOffset = 0;
  private cabLookPitch = -0.03;
  private exteriorOrbitYaw = 0;
  private throttleHoldTimer = 0;
  private hudDriveInput: 'none' | 'forward' | 'reverse' = 'none';
  private passengerSeed = 31;

  constructor(
    private readonly game: Game,
    private readonly city: BlackowlCityData
  ) {
    this.root.name = 'metro-system';
    this.network = city.metroNetwork;
    this.infrastructure = new MetroInfrastructure(this.network);
    // Branche le radier exact des tunnels sur le fournisseur global de sol souterrain.
    setMetroTunnelFloorProvider((x, z, feetY) => this.infrastructure.floorAt(x, z, feetY));
    this.switches = new RailInterlockingController(this.network.switches, {
      approachDist: 78,
      lockBefore: 20,
      lockAfter: 32,
      bladeSpeed: 2.5,
    });
    this.root.add(this.infrastructure.root);
    this.spawnFleet();
    game.scene.add(this.root);
  }

  get isPlayerDriving(): boolean {
    return this.drivingUnit !== null;
  }

  get isPlayerPassenger(): boolean {
    return this.passengerUnit !== null;
  }

  get isPlayerInMetro(): boolean {
    return this.drivingUnit !== null || this.passengerUnit !== null;
  }

  /** Boutons tactiles/souris de maintien AVANT / ARRIÈRE depuis le pupitre ferroviaire unifié. */
  setHudDriveInput(dir: 'none' | 'forward' | 'reverse'): void {
    this.hudDriveInput = dir;
  }

  /** Retourne le vecteur d'entraînement horizontal si le joueur se tient sur un escalator animé. */
  escalatorVelocityAt(pos: Vec3): { x: number; z: number } | null {
    for (const esc of this.network.escalators) {
      if (
        pos.x >= esc.minX &&
        pos.x <= esc.maxX &&
        pos.z >= esc.minZ &&
        pos.z <= esc.maxZ &&
        pos.y >= esc.minY &&
        pos.y <= esc.maxY
      ) {
        return { x: esc.vx, z: esc.vz };
      }
    }
    return null;
  }

  /** Vrai si la position est proche du réseau métro (stations, dépôts ou tunnels). */
  isNearMetro(pos: Vec3): boolean {
    if (this.infrastructure.floorAt(pos.x, pos.z, pos.y) !== null) return true;
    for (const st of this.network.allStations) {
      if (Math.hypot(st.x - pos.x, st.z - pos.z) < 90) return true;
    }
    for (const dp of this.network.allDepots) {
      if (Math.hypot(dp.x - pos.x, dp.z - pos.z) < Math.max(dp.w, dp.d) * 0.75 + 40) return true;
    }
    return false;
  }

  /** Point de quai souterrain sûr le plus proche (filet anti-chute dans le vide). */
  nearestSafePlatformPoint(pos: Vec3): Vec3 {
    let best: Vec3 = { x: -44, y: -8.56, z: 59.3 };
    let bestD = Infinity;
    for (const st of this.network.allStations) {
      for (const pl of st.platforms) {
        const d = Math.hypot(pl.waitPoint.x - pos.x, pl.waitPoint.z - pos.z);
        if (d < bestD) {
          bestD = d;
          best = { x: pl.waitPoint.x, y: pl.waitPoint.y, z: pl.waitPoint.z };
        }
      }
    }
    return best;
  }

  /** Temps d'attente estimé (en secondes) avant la prochaine rame en approche d'un quai (alimente les panneaux SIEL). */
  getStationEtaSeconds(stationId: string, direction: TramDirection): number | null {
    const st = this.network.allStations.find((s) => s.id === stationId);
    if (!st) return null;
    const targetS = direction === 'outbound' ? st.outboundS : st.inboundS;
    let bestSec = Infinity;
    for (const u of this.units) {
      if (u.lineId !== st.lineId || u.direction !== direction || u.track.mergeInto) continue;
      const diff = targetS - u.state.s;
      if (Math.abs(diff) <= 7.5 && Math.abs(u.state.speed) < 0.8) return 0;
      if (diff > 0) {
        const avgSpeed = Math.max(8.5, Math.abs(u.state.speed));
        const sec = Math.round(diff / avgSpeed);
        if (sec < bestSec) bestSec = sec;
      }
    }
    return Number.isFinite(bestSec) ? bestSec : null;
  }

  private spawnFleet(): void {
    // 1. 9 rames IA commerciales (3 par ligne M1 / M2 / M3, bidirectionnelles)
    for (const lineId of ['M1', 'M2', 'M3'] as const) {
      const line = this.network.lines[lineId];
      const outLen = line.outbound.length;
      const inLen = line.inbound.length;
      this.createUnit(`metro-ai-${lineId}-1`, `${lineId}-01`, lineId, 'ai', 'outbound', line.outbound, clamp(outLen * 0.16, 40, outLen - 50));
      this.createUnit(`metro-ai-${lineId}-2`, `${lineId}-02`, lineId, 'ai', 'outbound', line.outbound, clamp(outLen * 0.62, 40, outLen - 50));
      this.createUnit(`metro-ai-${lineId}-3`, `${lineId}-03`, lineId, 'ai', 'inbound', line.inbound, clamp(inLen * 0.38, 40, inLen - 50));
    }

    // 2. 6 rames garées aux 3 dépôts (M1 Cimes, M2 Lac Boréal, M3 Ateliers Braise) pilotables par le joueur
    for (const dp of this.network.allDepots) {
      for (const sd of dp.sidings) {
        const code = sd.label.split('·')[1]?.trim() ?? `${dp.lineId}-101`;
        this.createUnit(sd.id, code, dp.lineId, 'depot', dp.exitDirection, sd.track, sd.parkS);
      }
    }
  }

  private createUnit(
    id: string,
    code: string,
    lineId: MetroLineId,
    kind: 'ai' | 'depot',
    direction: TramDirection,
    track: TramTrack,
    startS: number
  ): MetroUnit {
    const visual = buildMetroVisual(lineId, code);
    const meta = METRO_LINES[lineId];
    visual.setDestinationText(direction === 'outbound' ? meta.outboundLabel : meta.inboundLabel);
    const state = createTramPhysicsState(startS, 1);
    state.notch = 0;
    const art = computeMetroArticulation(track, startS);
    visual.updateVisual(art, state, 0, true, false, 0);
    this.root.add(visual.root);

    const mkBox = (c: { x: number; y: number; z: number; yaw: number }): Box => ({
      x: c.x,
      y: c.y,
      z: c.z,
      w: METRO_WIDTH,
      d: 7.5,
      h: METRO_ROOF_Y,
      rotY: c.yaw,
      obb: true,
      solid: true,
      topWalkable: true,
    });
    const boxes: [Box, Box, Box, Box] = [
      mkBox(art.cars[0]),
      mkBox(art.cars[1]),
      mkBox(art.cars[2]),
      mkBox(art.cars[3]),
    ];

    const unit: MetroUnit = {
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
      aiLastStationId: null,
      servedStationIds: new Set(),
      playerOwned: false,
      passengerCount: kind === 'ai' ? 8 + (this.units.length % 7) : 0,
    };
    this.units.push(unit);
    return unit;
  }

  getColliders(): Box[] {
    this.colliderCache.length = 0;
    // Parois de tunnel : sans elles, un joueur à pied traversait le décor et sortait
    // du tube sous le lac. Les rames restent ajoutées dynamiquement ci-dessous.
    this.colliderCache.push(...this.infrastructure.colliders);
    for (const u of this.units) {
      if (u === this.drivingUnit || u === this.passengerUnit) continue;
      this.colliderCache.push(u.boxes[0], u.boxes[1], u.boxes[2], u.boxes[3]);
    }
    return this.colliderCache;
  }

  mapMetros(): MetroMapMarker[] {
    return this.units.map((u) => {
      const c = u.art.cars[1];
      return {
        id: u.id,
        lineId: u.lineId,
        x: c.x,
        y: c.y,
        z: c.z,
        yaw: c.yaw,
        isPlayer: u === this.drivingUnit || u === this.passengerUnit,
        isDepotParked: u.kind === 'depot' && !u.playerOwned && Math.abs(u.state.speed) < 0.1,
      };
    });
  }

  /** Joueur au même niveau qu'une cabine (avant ou arrière) et à moins de `radius` mètres. */
  private isPlayerNearCab(u: MetroUnit, playerPos: Vec3, radius: number): boolean {
    for (const cabCar of [u.art.cars[0], u.art.cars[3]]) {
      if (Math.abs(playerPos.y - (cabCar.y + METRO_FLOOR_Y)) > 1.6) continue;
      if (Math.hypot(playerPos.x - cabCar.x, playerPos.z - cabCar.z) < radius) return true;
    }
    return false;
  }

  private findNextStation(unit: MetroUnit): { station: MetroStationSpec; dist: number; aligned: boolean } {
    const stations = this.network.lines[unit.lineId].stations;
    const isDepot = !!unit.track.mergeInto;
    if (isDepot) {
      const st = unit.direction === 'outbound' ? stations[0] : stations[stations.length - 1];
      return { station: st, dist: Math.max(0, unit.track.length - unit.state.s), aligned: false };
    }
    const travelBack = unit.state.reverser < 0;
    let best = stations[unit.direction === 'outbound' ? stations.length - 1 : 0];
    let bestDist = Infinity;
    let aligned: MetroStationSpec | null = null;
    for (const st of stations) {
      const stS = unit.direction === 'outbound' ? st.outboundS : st.inboundS;
      const diff = travelBack ? unit.state.s - stS : stS - unit.state.s;
      if (Math.abs(diff) <= 7.5) aligned = st;
      if (diff >= -4.5 && diff < bestDist) {
        bestDist = diff;
        best = st;
      }
    }
    if (aligned) {
      const stS = unit.direction === 'outbound' ? aligned.outboundS : aligned.inboundS;
      return { station: aligned, dist: Math.abs(stS - unit.state.s), aligned: true };
    }
    return { station: best, dist: Number.isFinite(bestDist) ? Math.max(0, bestDist) : 0, aligned: false };
  }

  promptFor(playerPos: Vec3): TramPromptOption | null {
    if (this.drivingUnit) {
      const kmh = Math.round(Math.abs(this.drivingUnit.state.speed) * 3.6);
      return {
        kind: 'tram_exit',
        label: kmh > 4 ? 'FREINEZ POUR QUITTER LA CABINE MÉTRO' : 'QUITTER LA CABINE MÉTRO',
        sublabel: `MÉTRO ${this.drivingUnit.code}`,
        unitId: this.drivingUnit.id,
      };
    }
    if (this.passengerUnit) {
      const open = this.passengerUnit.state.doorsLeft > 0.35 || this.passengerUnit.state.doorsRight > 0.35;
      return {
        kind: 'tram_exit',
        label: open
          ? 'DESCENDRE SUR LE QUAI MÉTRO'
          : this.passengerStopRequested
            ? 'ARRÊT DEMANDÉ · PATIENTEZ'
            : 'DESCENDRE À LA PROCHAINE STATION',
        sublabel: `PASSAGER · MÉTRO ${this.passengerUnit.code}`,
        unitId: this.passengerUnit.id,
      };
    }

    let best: { opt: TramPromptOption; dist: number } | null = null;
    for (const u of this.units) {
      const speedKmh = Math.abs(u.state.speed) * 3.6;
      if (speedKmh > 10) continue;

      // 1. Prise en main conducteur (sur toute rame de dépôt OU rame déjà prise en main OU rame arrêtée en gare/quai aux extrémités !)
      for (const cabCar of [u.art.cars[0], u.art.cars[3]]) {
        if (Math.abs(playerPos.y - (cabCar.y + METRO_FLOOR_Y)) > 1.55) continue;
        const dCab = Math.hypot(playerPos.x - cabCar.x, playerPos.z - cabCar.z);
        if (dCab < 5.0 && (u.kind === 'depot' || u.playerOwned || speedKmh < 1.5) && (!best || dCab < best.dist)) {
          best = {
            dist: dCab,
            opt: {
              kind: 'tram_drive',
              label: `PILOTER LE MÉTRO · ${u.code}`,
              sublabel: u.track.mergeInto
                ? `ATELIERS ${u.lineId} · MONTER EN CABINE`
                : `CABINE CONDUCTEUR · LIGNE ${u.lineId}`,
              unitId: u.id,
            },
          };
        }
      }

      // 2. Embarquement passager sur les caisses centrales des rames IA à quai (même niveau strict, jamais à travers le sol/plafond)
      if (u.kind === 'ai') {
        const doorsOpen = u.state.doorsLeft > 0.25 || u.state.doorsRight > 0.25;
        if (!doorsOpen && speedKmh > 2.5) continue;
        for (const car of [u.art.cars[1], u.art.cars[2]]) {
          if (Math.abs(playerPos.y - (car.y + METRO_FLOOR_Y)) > 1.55) continue;
          const dCar = Math.hypot(playerPos.x - car.x, playerPos.z - car.z);
          if (dCar < 4.2 && (!best || dCar < best.dist)) {
            const meta = METRO_LINES[u.lineId];
            best = {
              dist: dCar,
              opt: {
                kind: 'tram_passenger',
                label: `MONTER EN PASSAGER · MÉTRO ${u.code}`,
                sublabel: u.direction === 'outbound' ? `DIRECTION ${meta.outboundLabel}` : `DIRECTION ${meta.inboundLabel}`,
                unitId: u.id,
              },
            };
          }
        }
      }
    }
    return best?.opt ?? null;
  }

  interact(playerPos: Vec3): boolean {
    if (this.drivingUnit) return this.exitDriver();
    if (this.passengerUnit) {
      const open = this.passengerUnit.state.doorsLeft > 0.35 || this.passengerUnit.state.doorsRight > 0.35;
      if (open || Math.abs(this.passengerUnit.state.speed) < 0.8) return this.exitPassenger();
      this.passengerStopRequested = true;
      this.game.audio.tone(880, 0.14, 'sine', 0.08);
      this.game.hooks.event('notice', { text: 'Arrêt demandé : vous pourrez descendre dès l’ouverture des portes.' });
      return true;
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

  private boardDriver(unit: MetroUnit): void {
    const g = this.game;
    this.drivingUnit = unit;
    unit.playerOwned = true;
    unit.state.emergencyBrake = false;
    unit.state.notch = 0;
    // Ferme automatiquement les portes si on reprend une rame à quai pour libérer la traction sans blocage
    setTramDoors(unit.state, 'left', false);
    setTramDoors(unit.state, 'right', false);
    this.cameraMode = 'cab';
    this.cabLookYawOffset = 0;
    this.cabLookPitch = -0.03;
    this.exteriorOrbitYaw = 0;
    g.aimDown = false;
    g.mouseDown = false;
    g.gun.visible = false;
    g.audio.tramStationChime?.();
    g.hooks.event('notice', {
      text: `Cabine Métro ${unit.code} (${unit.lineId}) · Z avancer · S freiner/reculer · O portes · X aiguillage · R cabine · Espace FU`,
    });
  }

  private exitDriver(): boolean {
    const unit = this.drivingUnit;
    if (!unit) return false;
    if (Math.abs(unit.state.speed) * 3.6 > 4.5) {
      this.game.hooks.event('notice', { text: 'Immobilisez la rame de métro (< 4 km/h) avant de quitter la cabine.' });
      return true;
    }
    unit.state.speed = 0;
    unit.state.notch = 0;
    const cabCar = unit.state.reverser < 0 ? unit.art.cars[3] : unit.art.cars[0];
    const safe = this.safeExitPoint(unit, cabCar);
    if (!safe) {
      this.game.hooks.event('notice', {
        text: 'Descente impossible ici : arrêtez la rame à quai ou dans un dépôt.',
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

  private boardPassenger(unit: MetroUnit): void {
    const g = this.game;
    this.passengerUnit = unit;
    this.passengerSeated = true;
    this.passengerStopRequested = false;
    this.passengerSlotIndex = 0;
    this.cabLookYawOffset = 0;
    this.cabLookPitch = 0;
    g.aimDown = false;
    g.mouseDown = false;
    g.gun.visible = false;
    g.audio.tone(680, 0.12, 'sine', 0.08);
    g.hooks.event('notice', {
      text: `À bord du Métro ${unit.code} (${unit.lineId}) · [C] changer vue · [E] descendre en station`,
    });
  }

  private exitPassenger(): boolean {
    const unit = this.passengerUnit;
    if (!unit) return false;
    const safe = this.safeExitPoint(unit, unit.art.cars[1]);
    if (!safe) {
      this.passengerStopRequested = true;
      this.game.hooks.event('notice', { text: 'Descente uniquement à quai : arrêt demandé.' });
      return true;
    }
    this.placePlayerOutsideCar(safe);
    this.passengerUnit = null;
    this.passengerStopRequested = false;
    this.game.gun.visible = true;
    this.game.audio.tone(440, 0.1, 'triangle', 0.06);
    return true;
  }

  /**
   * Point de descente sûr : quai de la station alignée, ou sol du dépôt.
   * Jamais à 2,55 m de l'axe, qui est la voie elle-même et non le quai.
   */
  private safeExitPoint(
    unit: MetroUnit,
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
    const info = this.findNextStation(unit);
    if (!info.aligned) return null;
    const platform = info.station.platforms.find((pl) => pl.direction === unit.direction);
    return platform ? { x: platform.waitPoint.x, y: platform.waitPoint.y, z: platform.waitPoint.z } : null;
  }

  private placePlayerOutsideCar(safe: Vec3): void {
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

  forceExit(): void {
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
          this.game.hooks.event('notice', { text: 'Sécurité portes métro : fermez les portes [O] avant de démarrer.' });
          return true;
        }
        st.emergencyBrake = false;
        stepTramNotch(st, 1);
        this.game.audio.tone(560 + st.notch * 38, 0.04, 'triangle', 0.045);
        return true;
      case 'throttle_down':
        stepTramNotch(st, -1);
        this.game.audio.tone(430 + st.notch * 28, 0.04, 'triangle', 0.045);
        return true;
      case 'emergency':
        st.emergencyBrake = !st.emergencyBrake;
        st.notch = st.emergencyBrake ? -5 : 0;
        if (st.emergencyBrake) {
          this.game.audio.burst(0.28, 1200, 0.22);
          this.game.hooks.event('notice', { text: 'FREIN D’URGENCE MÉTRO ENGAGÉ !' });
        } else {
          this.game.audio.ui();
        }
        return true;
      case 'bell':
        this.game.audio.tone(740, 0.18, 'sine', 0.09);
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
        const meta = METRO_LINES[u.lineId];
        u.visual.setDestinationText((u.direction === 'outbound') !== (next < 0) ? meta.outboundLabel : meta.inboundLabel);
        this.game.audio.tone(next > 0 ? 640 : 480, 0.1, 'triangle', 0.07);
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
        const nextSt = this.findNextStation(u);
        this.game.audio.tramStationChime?.();
        this.game.hooks.event('notice', {
          text: `Annonce Métro : « Prochaine station : ${nextSt.station.name}. »`,
        });
        return true;
      }
      case 'toggle_switch': {
        const res = this.switches.toggleUpcomingForPlayer(this.probeFor(u));
        if (!res.ok || !res.state) {
          this.game.audio.tone(240, 0.08, 'sawtooth', 0.05);
          this.game.hooks.event('notice', { text: res.reason ?? 'Aucun aiguillage métro manœuvrable ici.' });
          return true;
        }
        this.game.audio.burst(0.06, 540, 0.12);
        this.game.hooks.event('notice', {
          text: `Aiguillage ${res.state.spec.label} orienté vers ${res.state.positionLineId}`,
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

  private toggleDoorSide(u: MetroUnit, side: 'left' | 'right'): boolean {
    const curTarget = side === 'left' ? u.state.doorsLeftTarget : u.state.doorsRightTarget;
    const wantOpen = !curTarget;
    if (!setTramDoors(u.state, side, wantOpen)) {
      this.game.hooks.event('notice', { text: 'Portes verrouillées en marche : arrêtez le métro (< 2 km/h).' });
      return true;
    }
    this.game.audio.tramDoor?.(wantOpen, 0);
    if (wantOpen) {
      const info = this.findNextStation(u);
      if (info.aligned) {
        u.passengerCount = clamp(u.passengerCount + ((this.passengerSeed++ % 7) - 2), 4, 24);
        if (!u.servedStationIds.has(info.station.id)) {
          u.servedStationIds.add(info.station.id);
          this.game.audio.tramStationChime?.();
          this.game.hooks.event('bw-reward', { bw: 15, xp: 25 });
          this.game.hooks.event('notice', {
            text: `Station ${info.station.name} desservie (${u.passengerCount} voyageurs) · +15 BW · +25 XP`,
          });
        }
      }
    }
    return true;
  }

  applyLook(dx: number, dy: number): void {
    const sens = 0.002 * this.game.settings.sensitivity;
    const inv = this.game.settings.invertY ? -1 : 1;
    if (this.cameraMode === 'exterior' && this.drivingUnit) {
      this.exteriorOrbitYaw -= dx * sens;
      this.cabLookPitch = clamp(this.cabLookPitch - dy * sens * inv, -0.5, 0.25);
    } else {
      this.cabLookYawOffset = clamp(this.cabLookYawOffset - dx * sens, -1.95, 1.95);
      this.cabLookPitch = clamp(this.cabLookPitch - dy * sens * inv, -0.7, 0.65);
    }
  }

  updatePlayerInMetro(dt: number): void {
    const g = this.game;
    const p = g.player;
    g.gun.visible = false;
    g.aimAmount = 0;

    if (this.drivingUnit) {
      const u = this.drivingUnit;
      this.throttleHoldTimer = Math.max(0, this.throttleHoldTimer - dt);

      const activeEnd: 0 | 1 = u.state.reverser < 0 ? 1 : 0;
      const cabCar = activeEnd === 0 ? u.art.cars[0] : u.art.cars[3];
      const eyeLocal = u.visual.cabEyeLocal[activeEnd];
      const cosY = Math.cos(cabCar.yaw);
      const sinY = Math.sin(cabCar.yaw);
      const wx = cabCar.x + eyeLocal.x * cosY + eyeLocal.z * sinY;
      const wz = cabCar.z - eyeLocal.x * sinY + eyeLocal.z * cosY;
      const forwardCamYaw = cabCar.yaw + (activeEnd === 0 ? Math.PI : 0);
      const cabPitchOff = activeEnd === 0 ? cabCar.pitch : -cabCar.pitch;

      p.x = wx;
      p.y = cabCar.y + METRO_FLOOR_Y;
      p.z = wz;
      p.vx = Math.sin(cabCar.yaw) * u.state.speed;
      p.vz = Math.cos(cabCar.yaw) * u.state.speed;
      p.yaw = forwardCamYaw + this.cabLookYawOffset;
      p.pitch = this.cabLookPitch + cabPitchOff;

      g.camera.fov = damp(g.camera.fov, this.cameraMode === 'exterior' ? 76 : g.settings.fov, 10, dt);
      g.camera.updateProjectionMatrix();
      g.camera.rotation.order = 'YXZ';

      if (this.cameraMode === 'cab') {
        g.camera.position.set(wx, cabCar.y + eyeLocal.y, wz);
        g.camera.rotation.set(this.cabLookPitch + cabPitchOff, forwardCamYaw + this.cabLookYawOffset, 0);
      } else if (this.cameraMode === 'interior') {
        const mid = u.art.cars[1];
        g.camera.position.set(mid.x, mid.y + METRO_FLOOR_Y + 1.56, mid.z);
        g.camera.rotation.set(this.cabLookPitch + mid.pitch, mid.yaw + Math.PI + this.cabLookYawOffset, 0);
      } else {
        const mid = u.art.cars[1];
        const orbitYaw = forwardCamYaw + this.exteriorOrbitYaw;
        const dist = 14.5;
        g.camera.position.set(mid.x + Math.sin(orbitYaw) * dist, mid.y + 4.4, mid.z + Math.cos(orbitYaw) * dist);
        g.camera.lookAt(mid.x, mid.y + 2.0, mid.z);
      }
      return;
    }

    if (this.passengerUnit) {
      const u = this.passengerUnit;
      const slot = u.visual.passengerSlots[this.passengerSlotIndex] ?? u.visual.passengerSlots[0];
      const car = u.art.cars[slot.carIndex];
      const cosY = Math.cos(car.yaw);
      const sinY = Math.sin(car.yaw);
      const lx = this.passengerSeated ? slot.localX : 0;
      const lz = this.passengerSeated ? slot.localZ : 0;
      const wx = car.x + lx * cosY + lz * sinY;
      const wz = car.z - lx * sinY + lz * cosY;
      p.x = wx;
      p.y = car.y + METRO_FLOOR_Y;
      p.z = wz;
      p.yaw = car.yaw + Math.PI + this.cabLookYawOffset;
      p.pitch = this.cabLookPitch + car.pitch;
      g.camera.position.set(wx, car.y + METRO_FLOOR_Y + (this.passengerSeated ? 1.18 : 1.62), wz);
      g.camera.rotation.order = 'YXZ';
      g.camera.rotation.set(this.cabLookPitch + car.pitch, p.yaw, 0);
    }
  }

  private probeFor(u: MetroUnit): RailUnitProbe {
    return {
      id: u.id,
      lineId: u.lineId,
      direction: u.direction,
      s: u.state.s,
      speed: u.state.speed,
      isDepotSiding: !!u.track.mergeInto,
      isPlayerDriver: u === this.drivingUnit,
      reverser: u.state.reverser,
    };
  }

  step(dt: number): void {
    const playerPos = this.game.player;
    const probes = this.units.map((u) => this.probeFor(u));
    this.switches.update(dt, probes);

    // Synchronisation des portes palières vitrées automatiques (PSD) & de leurs colliders dynamiques
    this.psdOpenMap.clear();
    for (const u of this.units) {
      if (u.track.mergeInto) continue;
      const openAmt = Math.max(u.state.doorsLeft, u.state.doorsRight);
      if (openAmt <= 0.02) continue;
      const info = this.findNextStation(u);
      if (info.aligned) {
        const key = `${info.station.id}:${u.direction}`;
        this.psdOpenMap.set(key, Math.max(this.psdOpenMap.get(key) ?? 0, openAmt));
      }
    }
    for (const psd of this.network.psdWalls) {
      const openAmt = this.psdOpenMap.get(`${psd.stationId}:${psd.direction}`) ?? 0;
      const isSolid = openAmt < 0.35;
      for (const idx of psd.doorColliderIndices) {
        const col = this.network.colliders[idx];
        if (col) col.solid = isSolid;
      }
    }

    this.infrastructure.update(
      this.switches.states,
      playerPos,
      dt,
      this.psdOpenMap,
      (stId, dir) => this.getStationEtaSeconds(stId, dir)
    );

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      const uProbe = probes[i];
      const isDriver = u === this.drivingUnit;

      // Cantonnement intra-ligne + inter-lignes (3D : même altitude ±2,5 m)
      let clearAhead = 250;
      const travelSign: 1 | -1 = u.state.speed < -0.05 ? -1 : u.state.reverser < 0 ? -1 : 1;
      for (const other of this.units) {
        if (other === u) continue;
        if (other.track === u.track) {
          const ahead = (other.state.s - u.state.s) * travelSign - METRO_LENGTH;
          if (ahead > -5 && ahead < clearAhead) clearAhead = Math.max(0, ahead);
        }
      }

      // Sécurité piéton : une rame IA freine si le joueur se tient sur la voie devant elle.
      if (!isDriver && u.kind === 'ai' && !this.isPlayerInMetro) {
        const nose = travelSign > 0 ? u.art.cars[0] : u.art.cars[3];
        const fx = Math.sin(nose.yaw) * travelSign;
        const fz = Math.cos(nose.yaw) * travelSign;
        const dx = playerPos.x - nose.x;
        const dz = playerPos.z - nose.z;
        const fwdDist = dx * fx + dz * fz;
        const latDist = Math.abs(-dx * fz + dz * fx);
        if (fwdDist > 2.5 && fwdDist < 26 && latDist < 2.0) {
          clearAhead = Math.min(clearAhead, Math.max(0, fwdDist - 5));
        }
      }

      // Pilote IA régulier (desserte de toutes les stations M1 / M2 / M3 + retournement aux terminus)
      if (!isDriver && u.kind === 'ai') {
        const stopInfo = this.findNextStation(u);
        const atNewStop = stopInfo.aligned && stopInfo.station.id !== u.aiLastStationId;
        if (u.aiDwellTimer > 0) {
          u.aiDwellTimer -= dt;
          // Prise en main possible dans TOUTES les gares : la rame patiente portes ouvertes
          // tant que le joueur se tient sur le quai à proximité d'une de ses cabines.
          if (!this.isPlayerInMetro && this.isPlayerNearCab(u, playerPos, METRO_CAB_HOLD_RADIUS)) {
            u.aiDwellTimer = Math.max(u.aiDwellTimer, METRO_CAB_HOLD_DWELL);
          }
          u.state.notch = 0;
          u.state.speed = 0;
          if (u.aiDwellTimer <= 1.5 && u.state.doorsRightTarget) {
            setTramDoors(u.state, 'right', false);
          }
          if (u.aiDwellTimer <= 0) {
            u.aiLastStationId = stopInfo.station.id;
            if (u === this.passengerUnit) this.passengerStopRequested = false;
            const stations = this.network.lines[u.lineId].stations;
            const isEnd =
              (u.direction === 'outbound' && stopInfo.station.id === stations[stations.length - 1].id) ||
              (u.direction === 'inbound' && stopInfo.station.id === stations[0].id);
            if (isEnd) this.flipUnitDirection(u);
          }
        } else if (atNewStop && Math.abs(u.state.speed) < 0.75 && stopInfo.dist < 3.0) {
          u.state.speed = 0;
          u.state.notch = 0;
          const lineStations = this.network.lines[u.lineId].stations;
          const isTerminusStop =
            stopInfo.station.id === (u.direction === 'outbound' ? lineStations[lineStations.length - 1].id : lineStations[0].id);
          // Battement prolongé au terminus : laisse le temps de rejoindre la cabine et de la prendre en main.
          u.aiDwellTimer = isTerminusStop ? METRO_TERMINUS_DWELL : METRO_STATION_DWELL;
          setTramDoors(u.state, 'right', true);
          u.passengerCount = clamp(u.passengerCount + ((this.passengerSeed++ % 7) - 3), 4, 24);
          if (u === this.passengerUnit) {
            this.game.audio.tramStationChime?.();
            this.game.hooks.event('notice', { text: `Station ${stopInfo.station.name} · Portes ouvertes ([E] descendre)` });
          }
        } else {
          u.state.notch = computeAiTramNotch(u.state, stopInfo.dist, stopInfo.station.id !== u.aiLastStationId);
          if (stopInfo.dist > 40 && u.aiLastStationId === stopInfo.station.id) {
            u.aiLastStationId = null;
          }
        }
      }

      const swSig = this.switches.signalForUnit(uProbe);
      const prevS = u.state.s;

      // Commandes continues conducteur (Z avancer / S freiner puis reculer librement, aligné sur TramSystem)
      let driverInput: { throttle: number; brake: number } | undefined;
      if (isDriver) {
        const binds = this.game.settings.bindings;
        const fwd =
          (binds?.forward ?? ['KeyZ', 'KeyW', 'ArrowUp']).some((c) => this.game.keys.has(c)) ||
          this.game.touch.gas ||
          this.game.touch.forward > 0.2 ||
          this.hudDriveInput === 'forward';
        const bwd =
          (binds?.back ?? ['KeyS', 'ArrowDown']).some((c) => this.game.keys.has(c)) ||
          this.game.touch.brake ||
          this.game.touch.forward < -0.2 ||
          this.hudDriveInput === 'reverse';
        if ((fwd || bwd) && areDoorsOpenOrMoving(u.state) && u.state.doorsLeftTarget === false && u.state.doorsRightTarget === false) {
          // Portes en cours de fermeture automatique : informe si besoin sans bloquer longtemps
        } else if ((fwd || bwd) && (u.state.doorsLeftTarget || u.state.doorsRightTarget) && this.throttleHoldTimer <= 0) {
          this.throttleHoldTimer = 1.4;
          this.game.hooks.event('notice', { text: 'Sécurité portes métro : fermeture des portes [O] requise.' });
        }
        driverInput = { throttle: fwd ? 1 : 0, brake: bwd ? 1 : 0 };
      }

      const res = stepTramPhysics(u.state, {
        dt,
        track: u.track,
        clearAheadDist: clearAhead,
        signalAspect: swSig.aspect,
        distToSignal: swSig.distToSignal,
        isPlayer: isDriver,
        driverInput,
        halfLength: METRO_LENGTH * 0.5,
      });

      // Insertion automatique en sortie de dépôt sur la ligne principale.
      // Le seuil DOIT précéder la butée physique (`length - halfLength`) : l'ancien seuil
      // `length - 15` tombait 0,6 m après elle, la rame restait donc bloquée à 0 km/h.
      if (u.track.mergeInto && u.state.s >= metroDepotExitThreshold(u.track.length) && u.state.speed > 0.05) {
        const mergeInfo = u.track.mergeInto;
        const targetId = mergeInfo.lineId as unknown as MetroLineId;
        const targetLine = this.network.lines[targetId];
        const targetDir = mergeInfo.direction;
        const mainTrack = targetDir === 'outbound' ? targetLine.outbound : targetLine.inbound;
        // Conserve la position réelle (centre de rame derrière l'aiguille) au lieu de sauter sur l'aiguille.
        const mainS = metroDepotMergeMainS(mergeInfo.mainS, u.track.length - u.state.s, mainTrack.length);
        const occupied = this.units.some(
          (other) => other !== u && other.track === mainTrack && Math.abs(other.state.s - mainS) < METRO_LENGTH + 6
        );
        if (occupied) {
          // Canton de sortie occupé : la rame attend au carré au lieu de se superposer à une autre rame.
          u.state.speed = 0;
          if (isDriver && this.throttleHoldTimer <= 0) {
            this.throttleHoldTimer = 2.5;
            this.game.hooks.event('notice', {
              text: `Voie principale ${targetLine.id} occupée : patientez, une rame dégage la sortie du dépôt.`,
            });
          }
        } else {
          u.lineId = targetLine.id;
          u.direction = targetDir;
          u.track = mainTrack;
          u.state.s = mainS;
          u.visual.setDestinationText(
            targetDir === 'outbound' ? targetLine.meta.outboundLabel : targetLine.meta.inboundLabel
          );
          if (isDriver) {
            this.game.audio.burst(0.08, 660, 0.14);
            this.game.hooks.event('notice', { text: `Aiguillage franchi — Vous circulez sur la Ligne Métro ${targetLine.id} !` });
          }
        }
      }

      // Bascule dynamique inter-lignes (M1 ↔ M3 / M2 ↔ M3) lorsque le conducteur manœuvre `[X]`
      if (isDriver) {
        // Après la sortie du dépôt, prevS appartient encore à la voie de garage.
        // Ne pas interpréter le changement de repère comme un aiguillage franchi.
        const transfer = uProbe.isDepotSiding ? null : this.switches.checkDynamicBranchTransfer(uProbe, prevS, u.state.s);
        if (transfer) {
          const targetLine = this.network.lines[transfer.targetLineId as MetroLineId];
          if (targetLine) {
            u.lineId = targetLine.id;
            u.direction = transfer.targetDirection;
            u.track = transfer.targetDirection === 'outbound' ? targetLine.outbound : targetLine.inbound;
            u.state.s = clamp(transfer.targetS, 20, u.track.length - 20);
            u.visual.setDestinationText(
              u.direction === 'outbound' ? targetLine.meta.outboundLabel : targetLine.meta.inboundLabel
            );
            this.game.audio.burst(0.09, 640, 0.15);
            this.game.hooks.event('notice', { text: `Bifurcation métro franchie — Ligne ${targetLine.id} !` });
          }
        }
        if (res.atTrackEnd && !u.track.mergeInto) {
          u.servedStationIds.clear();
          this.game.hooks.event('notice', { text: 'Bout de tiroir métro atteint · Maintenez [S] pour reculer ou [R] pour changer de cabine.' });
        }
      }

      u.art = computeMetroArticulation(u.track, u.state.s);
      const mid = u.art.cars[1];
      const distPlayer = Math.hypot(mid.x - playerPos.x, mid.z - playerPos.z);
      const tier = visualTier(distPlayer, u.lod === 'cull' ? undefined : u.lod, TRAM_LOD);
      u.lod = tier;
      u.visual.root.visible = isDriver || u === this.passengerUnit || tier !== 'cull';

      if (u.visual.root.visible) {
        const activeEnd: 0 | 1 = u.state.reverser < 0 ? 1 : 0;
        u.visual.updateVisual(u.art, u.state, dt, isDriver || u === this.passengerUnit || tier === 'full', isDriver, activeEnd);
      }

      for (let c = 0; c < 4; c++) {
        u.boxes[c].x = u.art.cars[c].x;
        u.boxes[c].y = u.art.cars[c].y;
        u.boxes[c].z = u.art.cars[c].z;
        u.boxes[c].rotY = u.art.cars[c].yaw;
      }
    }

    // Audio métro si le joueur conduit ou voyage à bord
    const activeUnit = this.drivingUnit ?? this.passengerUnit;
    if (activeUnit) {
      this.game.audio.updateTram?.({
        active: true,
        speed: activeUnit.state.speed,
        throttle: activeUnit.state.notch / 5,
        braking: activeUnit.state.notch < 0 || activeUnit.state.atpIntervening,
        emergency: activeUnit.state.emergencyBrake,
        curveIntensity: activeUnit.art.maxCurvature,
        distance: 0,
        interior: this.cameraMode !== 'exterior',
        railJointHit: false,
      });
    }
  }

  private flipUnitDirection(u: MetroUnit): void {
    const line = this.network.lines[u.lineId];
    const nextDir: TramDirection = u.direction === 'outbound' ? 'inbound' : 'outbound';
    const nextTrack = nextDir === 'outbound' ? line.outbound : line.inbound;
    // Garde d'occupation : sans elle, deux rames pouvaient se retrouver au même
    // `s` sur la voie opposée (chevauchement/collision).
    const occupied = this.units.some(
      (other) => other !== u && other.track === nextTrack && Math.abs(other.state.s - 20) < 34
    );
    if (occupied) return;
    u.direction = nextDir;
    u.track = nextTrack;
    // Fige `s` à une valeur de quai fixe plutôt que `length - s` : les voies
    // aller/retour peuvent avoir des longueurs différentes (saut de position).
    u.state.s = Math.min(20, u.track.length - 18);
    u.state.speed = 0;
    u.state.notch = 0;
    u.aiLastStationId = nextDir === 'outbound' ? line.stations[0].id : line.stations[line.stations.length - 1].id;
    u.visual.setDestinationText(nextDir === 'outbound' ? line.meta.outboundLabel : line.meta.inboundLabel);
  }

  /** Retourne un instantané compatible avec le pupitre ferroviaire unifié `#bw-tram-console`. */
  hudSnapshot(): TramHudSnapshot | null {
    const u = this.drivingUnit ?? this.passengerUnit;
    if (!u) return null;
    const line = this.network.lines[u.lineId];
    const stInfo = this.findNextStation(u);
    const st = u.state;
    const effectiveDest =
      (u.direction === 'outbound') !== (st.reverser < 0) ? line.meta.outboundLabel : line.meta.inboundLabel;
    const up = this.drivingUnit ? this.switches.upcomingSwitchForUnit(this.probeFor(this.drivingUnit)) : null;

    return {
      mode: this.drivingUnit ? 'driver' : 'passenger',
      lineId: u.lineId as unknown as TramLineId,
      lineColor: line.meta.colorHex,
      unitCode: u.code,
      destination: effectiveDest,
      speedKmh: Math.round(Math.abs(st.speed) * 3.6),
      speedLimitKmh: st.speedLimitKmh,
      nextSpeedLimitKmh: st.nextSpeedLimitKmh,
      distToNextLimit: Math.round(st.distToNextLimit),
      notch: st.notch,
      reverser: st.reverser,
      movingDir: Math.abs(st.speed) < 0.08 ? 'stopped' : st.speed * st.reverser >= 0 ? 'forward' : 'reverse',
      doorsLeft: st.doorsLeftTarget,
      doorsRight: st.doorsRightTarget,
      doorsMoving: areDoorsOpenOrMoving(st),
      emergencyBrake: st.emergencyBrake,
      overspeed: st.overspeed,
      atpIntervening: st.atpIntervening,
      headlights: st.headlights,
      wipers: st.wipers,
      signalAspect: st.signalAspect,
      nextStopName: stInfo.station.name,
      distToNextStop: Math.round(stInfo.dist),
      alignedAtStop: stInfo.aligned ? stInfo.station.name : null,
      passengersOnboard: u.passengerCount + (this.passengerUnit ? 1 : 0),
      cameraMode: this.cameraMode,
      onDepotSiding: !!u.track.mergeInto,
      stopRequested: this.passengerStopRequested,
      upcomingSwitch: up
        ? {
            id: up.id,
            label: up.label,
            dist: up.dist,
            position: up.positionLineId as unknown as TramLineId,
            locked: up.locked,
            canToggle: up.canToggle,
            kind: up.kind,
            sharedSectionBusy: up.sharedSectionBusy,
            yieldingToMain: up.yieldingToMain,
          }
        : null,
    };
  }

  /** Parcourt les caisses et bogies visibles des métros pour l'interpolation 120→affichage Hz. */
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
    this.game.scene.remove(this.root);
  }
}
