/**
 * ============================================================================
 * PASSE-TEMPS & MINI-JEUX SPORTIFS INTERACTIFS DE BLACKOWL
 * ============================================================================
 *
 * Rend vivants et jouables les équipements créés par `recreation-props.ts` :
 *  - Basketball (terrains de basket & multisports) : concours de paniers 35 s ;
 *  - Football & Handball (stade & terrains) : séance de 5 tirs au but vs gardien animé ;
 *  - Tennis & Ping-Pong (courts & parcs fitness) : rallye rythmique chronométré ;
 *  - Skatepark : circuit d'adresse en 5 anneaux sur rampes, funbox & barre chromée.
 */

import * as T from 'three';
import type { Game } from '../game.ts';
import { clamp } from '../math.ts';
import type { DistrictId, Vec3 } from '../types.ts';
import type { RecreationZone } from './city-layout.ts';

export type CityMinigameKind =
  | 'basketball'
  | 'football'
  | 'handball'
  | 'tennis'
  | 'ping_pong'
  | 'skatepark';

export interface CityMinigameSpot {
  id: string;
  kind: CityMinigameKind;
  zoneId: string;
  label: string;
  sublabel: string;
  district: DistrictId;
  promptPos: Vec3;
  center: Vec3;
  goalPos: Vec3;
  goalHalfW: number;
  goalHeight: number;
  waypoints: Vec3[];
}

export interface CityMinigameHudSnapshot {
  kind: CityMinigameKind;
  title: string;
  subtitle: string;
  score: number;
  attemptsDone: number;
  attemptsMax: number;
  remainingSec: number;
  windowActive: boolean;
  actionHint: string;
}

interface ActiveMinigameState {
  spot: CityMinigameSpot;
  score: number;
  hits: number;
  attemptsDone: number;
  attemptsMax: number;
  remainingSec: number;
  /** Tir / projectile de ballon en vol. */
  flying: boolean;
  ballPos: Vec3;
  ballVel: Vec3;
  scoredCurrentFlight: boolean;
  /** Phase rallye (tennis / ping-pong). */
  rallySide: -1 | 1;
  rallySpeed: number;
  windowActive: boolean;
  rallyStreak: number;
  /** Gardien de but animé (foot / hand). */
  keeperZ: number;
  keeperDir: 1 | -1;
  /** Prochain anneau skatepark. */
  ringIdx: number;
  cooldownSec: number;
}

const LABELS: Record<CityMinigameKind, { action: string; title: string; hint: string }> = {
  basketball: {
    action: 'JOUER AU BASKETBALL · CONCOURS 35 S',
    title: 'CONCOURS DE PANIERS',
    hint: 'Visez l’arceau · [CLIC] ou [E] Tirer',
  },
  football: {
    action: 'TIRS AU BUT AU STADE · 5 FRAPPES',
    title: 'SÉANCE TIRS AU BUT',
    hint: 'Visez le cadre · [CLIC] ou [E] Frapper',
  },
  handball: {
    action: 'DÉFI HANDBALL · 5 JETS À 7 M',
    title: 'JET DE 7 MÈTRES',
    hint: 'Visez les lucarnes · [CLIC] ou [E] Tirer',
  },
  tennis: {
    action: 'ÉCHANGE DE TENNIS · RALLYE RYTHMIQUE',
    title: 'RALLYE DE TENNIS',
    hint: '[CLIC] ou [E] quand la balle brille !',
  },
  ping_pong: {
    action: 'PARTIE DE PING-PONG · RALLYE RAPIDE',
    title: 'DÉFI PING-PONG',
    hint: '[CLIC] ou [E] au rebond de la balle !',
  },
  skatepark: {
    action: 'CHRONO SKATEPARK · 5 BALISES',
    title: 'PARCOURS SKATEPARK',
    hint: 'Traversez les anneaux lumineux · [E] Quitter',
  },
};

export function buildMinigameSpotsFromZones(zones: readonly RecreationZone[]): CityMinigameSpot[] {
  const spots: CityMinigameSpot[] = [];
  for (const z of zones) {
    if (z.kind === 'basketball_court' || z.kind === 'multisport_court') {
      const isMulti = z.kind === 'multisport_court';
      const rimX = isMulti ? z.x + (z.w / 2 - 1.1) - 0.24 : z.x + (z.w / 2 - 1.5) - 0.35 - 0.42;
      const rimY = isMulti ? 2.6 : 3.05;
      spots.push({
        id: `mg-${z.id}`,
        kind: 'basketball',
        zoneId: z.id,
        label: LABELS.basketball.action,
        sublabel: z.name,
        district: z.district,
        promptPos: { x: z.x + 1.5, y: 0.05, z: z.z },
        center: { x: z.x, y: 0.05, z: z.z },
        goalPos: { x: rimX, y: rimY, z: z.z },
        goalHalfW: 0.42,
        goalHeight: rimY,
        waypoints: [],
      });
    } else if (z.kind === 'football_stadium') {
      const pitchW = z.w - 14;
      const endX = z.x + pitchW / 2 - 0.6;
      const spotX = endX - 9.5;
      spots.push({
        id: `mg-${z.id}`,
        kind: 'football',
        zoneId: z.id,
        label: LABELS.football.action,
        sublabel: z.name,
        district: z.district,
        promptPos: { x: spotX, y: 0.05, z: z.z },
        center: { x: z.x, y: 0.05, z: z.z },
        goalPos: { x: endX, y: 0.05, z: z.z },
        goalHalfW: 3.45,
        goalHeight: 2.35,
        waypoints: [],
      });
    } else if (z.kind === 'handball_court') {
      const endX = z.x + (z.w / 2 - 1.3);
      const spotX = endX - 5.8;
      spots.push({
        id: `mg-${z.id}`,
        kind: 'handball',
        zoneId: z.id,
        label: LABELS.handball.action,
        sublabel: z.name,
        district: z.district,
        promptPos: { x: spotX, y: 0.05, z: z.z },
        center: { x: z.x, y: 0.05, z: z.z },
        goalPos: { x: endX, y: 0.05, z: z.z },
        goalHalfW: 1.5,
        goalHeight: 1.98,
        waypoints: [],
      });
    } else if (z.kind === 'tennis_court') {
      spots.push({
        id: `mg-${z.id}`,
        kind: 'tennis',
        zoneId: z.id,
        label: LABELS.tennis.action,
        sublabel: z.name,
        district: z.district,
        promptPos: { x: z.x - 5.6, y: 0.05, z: z.z },
        center: { x: z.x, y: 0.05, z: z.z },
        goalPos: { x: z.x + 5.6, y: 0.85, z: z.z },
        goalHalfW: 3.4,
        goalHeight: 0.98,
        waypoints: [],
      });
    } else if (z.kind === 'fitness_park') {
      spots.push({
        id: `mg-${z.id}`,
        kind: 'ping_pong',
        zoneId: z.id,
        label: LABELS.ping_pong.action,
        sublabel: z.name,
        district: z.district,
        promptPos: { x: z.x - 5.1, y: 0.05, z: z.z - 2.0 },
        center: { x: z.x - 3.4, y: 0.86, z: z.z - 2.0 },
        goalPos: { x: z.x - 2.1, y: 0.86, z: z.z - 2.0 },
        goalHalfW: 0.72,
        goalHeight: 0.94,
        waypoints: [],
      });
    } else if (z.kind === 'skatepark') {
      const rxOff = z.w * 0.34;
      spots.push({
        id: `mg-${z.id}`,
        kind: 'skatepark',
        zoneId: z.id,
        label: LABELS.skatepark.action,
        sublabel: z.name,
        district: z.district,
        promptPos: { x: z.x, y: 0.05, z: z.z + 4.4 },
        center: { x: z.x, y: 0.05, z: z.z },
        goalPos: { x: z.x, y: 0.78, z: z.z },
        goalHalfW: 1.8,
        goalHeight: 1.6,
        waypoints: [
          { x: z.x - rxOff + 0.9, y: 1.05, z: z.z },
          { x: z.x, y: 1.25, z: z.z },
          { x: z.x + rxOff - 0.9, y: 1.05, z: z.z },
          { x: z.x + 1.8, y: 1.05, z: z.z + 2.6 },
          { x: z.x - 1.8, y: 1.05, z: z.z + 2.6 },
        ],
      });
    }
  }
  return spots;
}

export class CityMinigamesSystem {
  readonly root = new T.Group();
  readonly spots: CityMinigameSpot[];
  readonly bestScores = new Map<CityMinigameKind, number>();
  private active: ActiveMinigameState | null = null;
  private celebrateUntil = 0;
  private lastZonePos: Vec3 | null = null;

  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];
  private readonly ballMesh: T.Mesh;
  private readonly keeperGroup: T.Group;
  private readonly ringMesh: T.Mesh;
  private readonly dropGroup: T.Group;
  private readonly dropRingMat: T.MeshStandardMaterial;
  private readonly spotMarkerGroup = new T.Group();
  private readonly ballMat: T.MeshStandardMaterial;
  private readonly ringMat: T.MeshStandardMaterial;

  constructor(
    private readonly game: Game,
    zones: readonly RecreationZone[]
  ) {
    this.root.name = 'city-minigames';
    this.spots = buildMinigameSpotsFromZones(zones);

    const ballGeo = new T.SphereGeometry(0.16, 14, 10);
    this.ballMat = new T.MeshStandardMaterial({ color: 0xf06d24, roughness: 0.55, emissive: 0x000000 });
    this.ballMesh = new T.Mesh(ballGeo, this.ballMat);
    this.ballMesh.visible = false;

    this.keeperGroup = new T.Group();
    const gkMat = new T.MeshStandardMaterial({ color: 0x22d3ee, roughness: 0.45 });
    const gkDark = new T.MeshStandardMaterial({ color: 0x16222c, roughness: 0.6 });
    const gkBody = new T.Mesh(new T.BoxGeometry(0.46, 0.92, 0.34), gkMat);
    gkBody.position.y = 1.06;
    const gkLegs = new T.Mesh(new T.BoxGeometry(0.36, 0.62, 0.28), gkDark);
    gkLegs.position.y = 0.32;
    const gkHeadMat = new T.MeshStandardMaterial({ color: 0xd8b194 });
    const gkHead = new T.Mesh(new T.SphereGeometry(0.16, 10, 8), gkHeadMat);
    gkHead.position.y = 1.66;
    const gkGlovesMat = new T.MeshStandardMaterial({ color: 0xfacc15 });
    const gkGloves = new T.Mesh(new T.BoxGeometry(1.12, 0.22, 0.2), gkGlovesMat);
    gkGloves.position.y = 1.24;
    this.keeperGroup.add(gkBody, gkLegs, gkHead, gkGloves);
    this.keeperGroup.visible = false;

    const ringGeo = new T.TorusGeometry(0.95, 0.085, 10, 24);
    this.ringMat = new T.MeshStandardMaterial({
      color: 0x45e8c6,
      emissive: 0x22c9a6,
      emissiveIntensity: 1.4,
      roughness: 0.25,
    });
    this.ringMesh = new T.Mesh(ringGeo, this.ringMat);
    this.ringMesh.visible = false;

    // Balises flottantes discrètes au-dessus des bornes sportives proches
    const beaconGeo = new T.OctahedronGeometry(0.28, 0);
    const beaconMat = new T.MeshStandardMaterial({
      color: 0xf5d056,
      emissive: 0xe6a825,
      emissiveIntensity: 1.1,
      transparent: true,
      opacity: 0.88,
    });
    for (const sp of this.spots) {
      const m = new T.Mesh(beaconGeo, beaconMat);
      m.position.set(sp.promptPos.x, sp.promptPos.y + 1.15, sp.promptPos.z);
      this.spotMarkerGroup.add(m);
    }

    this.ownedGeos.push(ballGeo, gkBody.geometry, gkLegs.geometry, gkHead.geometry, gkGloves.geometry, ringGeo, beaconGeo);
    this.ownedMats.push(this.ballMat, gkMat, gkDark, gkHeadMat, gkGlovesMat, this.ringMat, beaconMat);

    // Balise 3D & caisse tactique de largage pour l'évènement temporaire `supply_drop`
    this.dropGroup = new T.Group();
    const crateGeo = new T.BoxGeometry(1.15, 0.85, 0.85);
    const bandGeo = new T.BoxGeometry(1.19, 0.16, 0.89);
    const dropRingGeo = new T.RingGeometry(7.1, 7.5, 36);
    dropRingGeo.rotateX(-Math.PI / 2);
    const crateMat = new T.MeshStandardMaterial({ color: 0x2d3748, roughness: 0.55 });
    const bandMat = new T.MeshStandardMaterial({ color: 0xc29eff, emissive: 0x8b5cf6, emissiveIntensity: 1.3 });
    this.dropRingMat = new T.MeshStandardMaterial({
      color: 0x6ce8a8,
      emissive: 0x22c55e,
      emissiveIntensity: 1.2,
      side: T.DoubleSide,
      transparent: true,
      opacity: 0.72,
    });
    const crateMesh = new T.Mesh(crateGeo, crateMat);
    crateMesh.position.y = 0.43;
    const bandMesh = new T.Mesh(bandGeo, bandMat);
    bandMesh.position.y = 0.45;
    const dropRingMesh = new T.Mesh(dropRingGeo, this.dropRingMat);
    dropRingMesh.position.y = 0.06;
    this.dropGroup.add(crateMesh, bandMesh, dropRingMesh);
    this.dropGroup.visible = false;
    this.ownedGeos.push(crateGeo, bandGeo, dropRingGeo);
    this.ownedMats.push(crateMat, bandMat, this.dropRingMat);

    this.root.add(this.ballMesh, this.keeperGroup, this.ringMesh, this.spotMarkerGroup, this.dropGroup);
  }

  /** Affiche la caisse larguée et l'anneau de sécurisation durant l'évènement `supply_drop`. */
  syncEventDropZone(ev: { kind: string; position: Vec3; zoneContested?: boolean } | null, timeSec: number): void {
    if (!ev || ev.kind !== 'supply_drop') {
      this.dropGroup.visible = false;
      return;
    }
    this.dropGroup.visible = true;
    this.dropGroup.position.set(ev.position.x, 0, ev.position.z);
    if (ev.zoneContested) {
      this.dropRingMat.color.setHex(0xff5242);
      this.dropRingMat.emissive.setHex(0xd9382e);
    } else {
      this.dropRingMat.color.setHex(0x6ce8a8);
      this.dropRingMat.emissive.setHex(0x22c55e);
    }
    this.dropRingMat.opacity = 0.55 + Math.sin(timeSec * 4) * 0.18;
  }

  get isPlaying(): boolean {
    return this.active !== null;
  }

  /** Cache l'arme pendant un sport à mains libres (basket, foot, handball, tennis, ping-pong). */
  get shouldHideWeapon(): boolean {
    return this.active !== null && this.active.spot.kind !== 'skatepark';
  }

  /** Position d'un match récemment animé pour que les PNJ proches applaudissent/regardent. */
  cheeringFocus(now: number): Vec3 | null {
    if (this.active) return this.active.spot.center;
    if (now < this.celebrateUntil && this.lastZonePos) return this.lastZonePos;
    return null;
  }

  nearestSpot(pos: Vec3): CityMinigameSpot | null {
    let best: CityMinigameSpot | null = null;
    let bestD = Infinity;
    for (const s of this.spots) {
      const d = Math.hypot(pos.x - s.promptPos.x, pos.z - s.promptPos.z);
      if (d < 3.6 && Math.abs(pos.y - s.promptPos.y) < 2.2 && d < bestD) {
        best = s;
        bestD = d;
      }
    }
    return best;
  }

  toggleInteract(): boolean {
    const p = this.game.player;
    if (this.active) {
      if (this.active.spot.kind === 'skatepark') {
        this.endActive('Parcours skatepark interrompu.');
        return true;
      }
      if (this.tryPerformAction()) return true;
      return true;
    }
    const spot = this.nearestSpot(p);
    if (!spot) return false;
    this.startSpot(spot);
    return true;
  }

  startSpot(spot: CityMinigameSpot): void {
    const isShotSeries = spot.kind === 'football' || spot.kind === 'handball';
    const isRally = spot.kind === 'tennis' || spot.kind === 'ping_pong';
    const isSkate = spot.kind === 'skatepark';
    const startBall: Vec3 =
      spot.kind === 'basketball'
        ? { x: spot.promptPos.x, y: 1.25, z: spot.promptPos.z }
        : isShotSeries
          ? { x: spot.promptPos.x, y: 0.16, z: spot.promptPos.z }
          : isRally
            ? { x: spot.goalPos.x, y: spot.goalPos.y + 0.12, z: spot.goalPos.z }
            : { x: spot.center.x, y: 0.2, z: spot.center.z };

    this.active = {
      spot,
      score: 0,
      hits: 0,
      attemptsDone: 0,
      attemptsMax: isShotSeries ? 5 : isRally ? 6 : isSkate ? spot.waypoints.length : 0,
      remainingSec: spot.kind === 'basketball' ? 35 : isSkate ? 45 : isRally ? 40 : 45,
      flying: isRally,
      ballPos: { ...startBall },
      ballVel: isRally ? { x: -(spot.goalPos.x - spot.promptPos.x) * 0.85, y: 2.2, z: 0 } : { x: 0, y: 0, z: 0 },
      scoredCurrentFlight: false,
      rallySide: 1,
      rallySpeed: spot.kind === 'ping_pong' ? 1.55 : 0.95,
      windowActive: false,
      rallyStreak: 0,
      keeperZ: spot.goalPos.z,
      keeperDir: 1,
      ringIdx: 0,
      cooldownSec: 0.25,
    };

    if (spot.kind === 'basketball') {
      this.ballMat.color.setHex(0xf06d24);
      this.ballMesh.scale.setScalar(1.0);
    } else if (spot.kind === 'football') {
      this.ballMat.color.setHex(0xf2f5f7);
      this.ballMesh.scale.setScalar(1.0);
    } else if (spot.kind === 'handball') {
      this.ballMat.color.setHex(0xe89b32);
      this.ballMesh.scale.setScalar(0.8);
    } else if (spot.kind === 'tennis') {
      this.ballMat.color.setHex(0xd6f038);
      this.ballMesh.scale.setScalar(0.5);
    } else {
      this.ballMat.color.setHex(0xffffff);
      this.ballMesh.scale.setScalar(0.38);
    }

    this.ballMesh.visible = !isSkate;
    this.keeperGroup.visible = isShotSeries;
    this.ringMesh.visible = isSkate;
    this.lastZonePos = { ...spot.center };
    if (this.game.gun) this.game.gun.visible = !this.shouldHideWeapon;
    this.game.audio.ui();
    this.game.hooks.event('notice', { text: `${spot.sublabel} : ${LABELS[spot.kind].title} lancé !` });
  }

  /** Déclenche un lancer, tir ou renvoi pendant un mini-jeu actif (clic ou [E]). */
  tryPerformAction(): boolean {
    const st = this.active;
    if (!st || st.spot.kind === 'skatepark') return false;
    if (st.cooldownSec > 0) return true;
    const p = this.game.player;
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);

    if (st.spot.kind === 'basketball') {
      if (st.flying) return true;
      const toRimX = st.spot.goalPos.x - p.x;
      const toRimZ = st.spot.goalPos.z - p.z;
      const horiz = Math.max(0.5, Math.hypot(toRimX, toRimZ));
      const aimAlign = clamp((fx * toRimX + fz * toRimZ) / horiz, -1, 1);
      // Trajectoire guidée selon la précision de visée du joueur
      const missSpread = (1 - Math.max(0, aimAlign)) * 2.4 + Math.abs(p.pitch - 0.16) * 1.1;
      const sideSign = p.yaw >= 0 ? 1 : -1;
      const errZ = missSpread * 0.55 * sideSign * (aimAlign > 0.94 ? 0.18 : 1);
      const flightTime = clamp(0.65 + horiz * 0.045, 0.7, 1.35);
      const tx = st.spot.goalPos.x + (aimAlign < 0.72 ? (fx - toRimX / horiz) * 1.4 : 0);
      const tz = st.spot.goalPos.z + errZ;
      const start: Vec3 = { x: p.x + fx * 0.65, y: p.y + 1.48, z: p.z + fz * 0.65 };
      st.ballPos = { ...start };
      st.ballVel = {
        x: (tx - start.x) / flightTime,
        y: (st.spot.goalPos.y - start.y + 0.5 * 11.5 * flightTime * flightTime) / flightTime,
        z: (tz - start.z) / flightTime,
      };
      st.flying = true;
      st.scoredCurrentFlight = false;
      st.attemptsDone += 1;
      st.cooldownSec = 0.25;
      this.game.audio.tone(360, 0.09, 'sine', 0.1);
      return true;
    }

    if (st.spot.kind === 'football' || st.spot.kind === 'handball') {
      if (st.flying) return true;
      const speed = st.spot.kind === 'football' ? 21.5 : 19.5;
      const pitchLift = clamp(p.pitch + 0.24, 0.05, 0.45);
      st.ballPos = { x: st.spot.promptPos.x, y: st.spot.kind === 'handball' ? 1.35 : 0.18, z: st.spot.promptPos.z };
      st.ballVel = {
        x: fx * speed,
        y: Math.sin(pitchLift) * speed * 0.72 + (st.spot.kind === 'football' ? 2.4 : 1.0),
        z: fz * speed,
      };
      st.flying = true;
      st.scoredCurrentFlight = false;
      st.attemptsDone += 1;
      st.cooldownSec = 0.25;
      this.game.audio.tone(240, 0.11, 'triangle', 0.12);
      return true;
    }

    if (st.spot.kind === 'tennis' || st.spot.kind === 'ping_pong') {
      if (!st.windowActive) {
        st.rallyStreak = 0;
        st.cooldownSec = 0.35;
        this.game.audio.tone(180, 0.09, 'sawtooth', 0.08);
        this.game.hooks.event('notice', { text: 'Trop tôt ! Attendez le signal de rebond de votre côté.' });
        return true;
      }
      st.windowActive = false;
      st.rallySide = 1;
      st.rallyStreak += 1;
      st.attemptsDone += 1;
      const pts = 15 + Math.min(25, st.rallyStreak * 5);
      st.score += pts;
      st.hits += 1;
      st.rallySpeed = Math.min(2.6, st.rallySpeed + 0.14);
      const flightDur = clamp(1.15 / st.rallySpeed, 0.42, 1.15);
      st.ballVel = {
        x: (st.spot.goalPos.x - st.ballPos.x) / flightDur,
        y: 0.5 * 9.8 * flightDur,
        z: (st.spot.goalPos.z - st.ballPos.z + (Math.random() - 0.5) * st.spot.goalHalfW * 0.7) / flightDur,
      };
      st.cooldownSec = 0.25;
      this.game.audio.tone(720 + st.rallyStreak * 45, 0.1, 'triangle', 0.12);
      this.game.effects.puff(st.ballPos, 3, 0.35, 0.5, 0xd6f038);
      if (st.attemptsDone >= st.attemptsMax) {
        this.finishActive();
      }
      return true;
    }
    return false;
  }

  update(dt: number): void {
    const g = this.game;
    const p = g.player;
    this.spotMarkerGroup.visible = !this.active;
    if (!this.active) {
      const t = g.time;
      for (const child of this.spotMarkerGroup.children) {
        child.rotation.y = t * 1.4;
      }
      return;
    }

    const st = this.active;
    const zoneRadius = st.spot.kind === 'football' ? 46 : 24;
    if (!p.alive || Math.hypot(p.x - st.spot.center.x, p.z - st.spot.center.z) > zoneRadius) {
      this.endActive('Activité sportive terminée (sortie du terrain).');
      return;
    }

    st.cooldownSec = Math.max(0, st.cooldownSec - dt);
    st.remainingSec = Math.max(0, st.remainingSec - dt);

    if (st.spot.kind === 'skatepark') {
      const target = st.spot.waypoints[st.ringIdx];
      this.ringMesh.position.set(target.x, target.y, target.z);
      this.ringMesh.rotation.y = g.time * 2.2;
      if (Math.hypot(p.x - target.x, p.z - target.z) < 2.2) {
        st.hits += 1;
        st.attemptsDone += 1;
        st.score += 30;
        st.ringIdx += 1;
        g.audio.tone(780 + st.ringIdx * 60, 0.12, 'triangle', 0.12);
        g.effects.puff(target, 5, 0.65, 0.85, 0x45e8c6);
        if (st.ringIdx >= st.spot.waypoints.length) {
          st.score += Math.round(st.remainingSec * 2);
          this.finishActive();
          return;
        }
      }
      if (st.remainingSec <= 0) {
        this.finishActive();
      }
      return;
    }

    if (st.spot.kind === 'football' || st.spot.kind === 'handball') {
      const maxOff = st.spot.goalHalfW * 0.72;
      const gkSpeed = st.spot.kind === 'football' ? 3.9 : 2.9;
      st.keeperZ += st.keeperDir * gkSpeed * dt;
      if (st.keeperZ > st.spot.goalPos.z + maxOff) {
        st.keeperZ = st.spot.goalPos.z + maxOff;
        st.keeperDir = -1;
      } else if (st.keeperZ < st.spot.goalPos.z - maxOff) {
        st.keeperZ = st.spot.goalPos.z - maxOff;
        st.keeperDir = 1;
      }
      this.keeperGroup.position.set(st.spot.goalPos.x - 0.55, st.spot.goalPos.y, st.keeperZ);
      this.keeperGroup.rotation.y = -Math.PI / 2;

      if (st.flying) {
        st.ballPos.x += st.ballVel.x * dt;
        st.ballPos.y += st.ballVel.y * dt;
        st.ballPos.z += st.ballVel.z * dt;
        st.ballVel.y -= 10.5 * dt;

        // Arrêt éventuel du gardien devant la cage
        if (
          !st.scoredCurrentFlight &&
          Math.abs(st.ballPos.x - (st.spot.goalPos.x - 0.55)) < 0.65 &&
          Math.abs(st.ballPos.z - st.keeperZ) < 0.88 &&
          st.ballPos.y < 1.9
        ) {
          st.flying = false;
          g.audio.tone(210, 0.14, 'sawtooth', 0.1);
          g.effects.puff(st.ballPos, 4, 0.4, 0.5, 0x22d3ee);
          g.hooks.event('notice', { text: 'Arrêt du gardien ! Tapez sur un côté opposé.' });
          if (st.attemptsDone >= st.attemptsMax) {
            this.finishActive();
            return;
          }
          st.ballPos = { x: st.spot.promptPos.x, y: 1.25, z: st.spot.promptPos.z };
        } else if (!st.scoredCurrentFlight && st.ballPos.x >= st.spot.goalPos.x - 0.15) {
          const inWidth = Math.abs(st.ballPos.z - st.spot.goalPos.z) <= st.spot.goalHalfW;
          const inHeight = st.ballPos.y >= 0.05 && st.ballPos.y <= st.spot.goalHeight;
          st.flying = false;
          if (inWidth && inHeight) {
            st.scoredCurrentFlight = true;
            st.hits += 1;
            st.score += 35;
            this.celebrateUntil = g.time + 3.5;
            g.audio.tone(920, 0.22, 'triangle', 0.14);
            g.effects.puff(st.ballPos, 7, 0.7, 0.9, 0xfacc15);
            g.hooks.event('notice', { text: `BUT ! (${st.hits}/${st.attemptsDone})` });
          } else {
            g.audio.tone(240, 0.12, 'sine', 0.08);
            g.hooks.event('notice', { text: 'Hors cadre ! Ajustez votre tir.' });
          }
          if (st.attemptsDone >= st.attemptsMax) {
            this.finishActive();
            return;
          }
          st.ballPos = { x: st.spot.promptPos.x, y: 1.25, z: st.spot.promptPos.z };
        } else if (st.ballPos.y < 0.08 && st.ballVel.y < 0) {
          st.flying = false;
          if (st.attemptsDone >= st.attemptsMax) {
            this.finishActive();
            return;
          }
          st.ballPos = { x: st.spot.promptPos.x, y: 1.25, z: st.spot.promptPos.z };
        }
      } else {
        st.ballPos = { x: st.spot.promptPos.x, y: st.spot.kind === 'handball' ? 1.25 : 0.18, z: st.spot.promptPos.z };
      }
      this.ballMesh.position.set(st.ballPos.x, Math.max(0.16, st.ballPos.y), st.ballPos.z);
      if (st.remainingSec <= 0) this.finishActive();
      return;
    }

    if (st.spot.kind === 'basketball') {
      if (st.flying) {
        st.ballPos.x += st.ballVel.x * dt;
        st.ballPos.y += st.ballVel.y * dt;
        st.ballPos.z += st.ballVel.z * dt;
        st.ballVel.y -= 11.5 * dt;

        const dRim = Math.hypot(st.ballPos.x - st.spot.goalPos.x, st.ballPos.z - st.spot.goalPos.z);
        if (!st.scoredCurrentFlight && dRim < 0.45 && Math.abs(st.ballPos.y - st.spot.goalPos.y) < 0.36 && st.ballVel.y < 0) {
          st.scoredCurrentFlight = true;
          const longShot = Math.hypot(p.x - st.spot.goalPos.x, p.z - st.spot.goalPos.z) > 6.2;
          const pts = longShot ? 3 : 2;
          st.hits += 1;
          st.score += pts * 10;
          this.celebrateUntil = g.time + 3.0;
          g.audio.tone(longShot ? 1040 : 880, 0.18, 'triangle', 0.14);
          g.effects.puff(st.spot.goalPos, 6, 0.55, 0.8, 0xfacc15);
          g.hooks.event('notice', { text: `${longShot ? 'PANIER À 3 POINTS !' : 'PANIER !'} · Score ${st.score}` });
        }
        if (st.ballPos.y <= 0.18 && st.ballVel.y < 0) {
          st.flying = false;
        }
      } else {
        const fx = -Math.sin(p.yaw);
        const fz = -Math.cos(p.yaw);
        st.ballPos = {
          x: p.x + fx * 0.65,
          y: p.y + 1.15 + Math.abs(Math.sin(g.time * 5.2)) * 0.18,
          z: p.z + fz * 0.65,
        };
      }
      this.ballMesh.position.set(st.ballPos.x, st.ballPos.y, st.ballPos.z);
      if (st.remainingSec <= 0) this.finishActive();
      return;
    }

    if (st.spot.kind === 'tennis' || st.spot.kind === 'ping_pong') {
      st.ballPos.x += st.ballVel.x * dt;
      st.ballPos.y += st.ballVel.y * dt;
      st.ballPos.z += st.ballVel.z * dt;
      st.ballVel.y -= 9.8 * dt;
      if (st.ballPos.y < st.spot.center.y + 0.08 && st.ballVel.y < 0) {
        st.ballPos.y = st.spot.center.y + 0.08;
        st.ballVel.y = Math.abs(st.ballVel.y) * 0.72 + 1.6;
      }
      // Le partenaire PNJ renvoie automatiquement depuis goalPos
      if (st.rallySide === 1 && st.ballPos.x >= st.spot.goalPos.x - 0.15) {
        st.rallySide = -1;
        const dur = clamp(1.15 / st.rallySpeed, 0.45, 1.15);
        st.ballVel = {
          x: (st.spot.promptPos.x - st.ballPos.x) / dur,
          y: 0.5 * 9.8 * dur,
          z: (st.spot.promptPos.z - st.ballPos.z) / dur,
        };
        g.audio.tone(540, 0.07, 'sine', 0.09);
      } else if (st.rallySide === -1) {
        const nearReturn = Math.abs(st.ballPos.x - st.spot.promptPos.x) < 1.35;
        st.windowActive = nearReturn;
        this.ballMat.emissive.setHex(nearReturn ? 0x6ce8a8 : 0x000000);
        if (st.ballPos.x < st.spot.promptPos.x - 1.55) {
          st.windowActive = false;
          st.rallySide = 1;
          st.rallyStreak = 0;
          st.attemptsDone += 1;
          st.ballPos = { ...st.spot.goalPos, y: st.spot.goalPos.y + 0.12 };
          st.ballVel = { x: -(st.spot.goalPos.x - st.spot.promptPos.x) * 0.85, y: 2.2, z: 0 };
          g.audio.tone(190, 0.12, 'sawtooth', 0.08);
          if (st.attemptsDone >= st.attemptsMax) {
            this.finishActive();
            return;
          }
        }
      }
      this.ballMesh.position.set(st.ballPos.x, st.ballPos.y, st.ballPos.z);
      if (st.remainingSec <= 0) this.finishActive();
    }
  }

  private finishActive(): void {
    const st = this.active;
    if (!st) return;
    const prevBest = this.bestScores.get(st.spot.kind) ?? 0;
    const isRecord = st.score > prevBest;
    if (isRecord) this.bestScores.set(st.spot.kind, st.score);
    const bw = Math.max(15, Math.min(180, Math.round(st.score * 0.8 + st.hits * 10)));
    const xp = Math.max(25, Math.round(bw * 1.6));
    this.celebrateUntil = this.game.time + 4.5;
    this.endActive(
      `${LABELS[st.spot.kind].title} terminé : ${st.score} pts${isRecord ? ' · NOUVEAU RECORD !' : ''} (+${bw} BW · +${xp} XP)`
    );
    this.game.hooks.event('bw-reward', { bw, xp });
    this.game.audio.tone(940, 0.24, 'triangle', 0.14);
  }

  private endActive(message: string): void {
    this.active = null;
    this.ballMesh.visible = false;
    this.ballMat.emissive.setHex(0x000000);
    this.keeperGroup.visible = false;
    this.ringMesh.visible = false;
    if (this.game.gun) this.game.gun.visible = !(this.game.blackworld?.shouldHideWeapon?.() ?? false);
    this.game.hooks.event('notice', { text: message });
  }

  hudSnapshot(): CityMinigameHudSnapshot | null {
    if (!this.active) return null;
    const st = this.active;
    return {
      kind: st.spot.kind,
      title: LABELS[st.spot.kind].title,
      subtitle: st.spot.sublabel,
      score: st.score,
      attemptsDone: st.attemptsDone,
      attemptsMax: st.attemptsMax,
      remainingSec: Math.ceil(st.remainingSec),
      windowActive: st.windowActive,
      actionHint: LABELS[st.spot.kind].hint,
    };
  }

  reset(): void {
    this.active = null;
    this.ballMesh.visible = false;
    this.keeperGroup.visible = false;
    this.ringMesh.visible = false;
  }

  dispose(): void {
    this.reset();
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
  }
}
