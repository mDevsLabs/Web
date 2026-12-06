/**
 * ============================================================================
 * CONTRÔLEUR 3D DES LUGES ALPINES & TÉLÉSIÈGE DU SOMMET (MONTAGNES OUEST)
 * ============================================================================
 */

import * as T from 'three';
import type { Game } from '../game.ts';
import { pressed } from '../keybindings.ts';
import { clamp, damp } from '../math.ts';
import type { Vec3 } from '../types.ts';
import { CHAIRLIFT_END, CHAIRLIFT_START } from './biome-layouts.ts';
import { createSledBody, stepSledBody, type SledBody, type SledInput } from './sled-physics.ts';
import { SLED_TRACKS, terrainHeightAt } from './terrain.ts';
import { dampAngle } from './vehicle-controller.ts';

interface ManagedSled {
  body: SledBody;
  root: T.Group;
  rider: T.Group;
  idleSince: number;
  sprayTimer: number;
}

interface ChairliftSeat {
  phase: number; // 0..1 le long de la boucle aller-retour
  root: T.Group;
  rider: T.Group;
}

const CHAIRLIFT_CHAIR_COUNT = 10;
const CHAIRLIFT_TRIP_SECONDS = 14.5; // Temps de montée base -> sommet

export interface SledPrompt {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  kind: 'sled' | 'chairlift';
}

export class SledController {
  readonly root = new T.Group();
  private readonly sleds: ManagedSled[] = [];
  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];

  private activeSled: ManagedSled | null = null;
  private bestTimes: Record<'lynx' | 'blizzard', number | null> = { lynx: null, blizzard: null };

  // Télésiège animé
  private readonly chairs: ChairliftSeat[] = [];
  private ridingChair: { seat: ChairliftSeat; direction: 1 | -1; progress: number } | null = null;
  private camYaw = 0;
  private camPitch = 0.22;

  constructor(private readonly game: Game) {
    this.root.name = 'alpine-sleds-chairlift';
    this.buildSleds();
    this.buildChairlift();
  }

  get isRiding(): boolean {
    return this.activeSled !== null || this.ridingChair !== null;
  }

  get activeSledBody(): SledBody | null {
    return this.activeSled?.body ?? null;
  }

  get currentBestTimes(): Readonly<Record<'lynx' | 'blizzard', number | null>> {
    return this.bestTimes;
  }

  private regGeo<G extends T.BufferGeometry>(g: G): G {
    this.ownedGeos.push(g);
    return g;
  }

  private regMat<M extends T.Material>(m: M): M {
    this.ownedMats.push(m);
    return m;
  }

  private buildSleds(): void {
    const startLynx = SLED_TRACKS[0].points[0];
    const nextLynx = SLED_TRACKS[0].points[1];
    const yawLynx = Math.atan2(nextLynx.x - startLynx.x, nextLynx.z - startLynx.z);

    const startBliz = SLED_TRACKS[1].points[0];
    const nextBliz = SLED_TRACKS[1].points[1];
    const yawBliz = Math.atan2(nextBliz.x - startBliz.x, nextBliz.z - startBliz.z);

    const placements: { id: string; x: number; z: number; yaw: number; color: number }[] = [
      // Au sommet (44 m) devant les 2 portiques de départ
      { id: 'sled-lynx-1', x: startLynx.x + 2, z: startLynx.z + 4, yaw: yawLynx, color: 0x2ec4f1 },
      { id: 'sled-lynx-2', x: startLynx.x - 2, z: startLynx.z + 5, yaw: yawLynx, color: 0xf2b735 },
      { id: 'sled-bliz-1', x: startBliz.x + 2, z: startBliz.z - 4, yaw: yawBliz, color: 0xff6229 },
      { id: 'sled-bliz-2', x: startBliz.x - 2, z: startBliz.z - 5, yaw: yawBliz, color: 0x62e38c },
      // En pied de piste au Chalet du Télésiège pour essai ou remontée
      { id: 'sled-base-1', x: -539, z: 6, yaw: -Math.PI * 0.45, color: 0x35c9ff },
      { id: 'sled-base-2', x: -543, z: -12, yaw: -Math.PI * 0.55, color: 0xff6e2b },
    ];

    const runnerMat = this.regMat(new T.MeshStandardMaterial({ color: 0xadb8c2, metalness: 0.85, roughness: 0.25 }));
    const woodMat = this.regMat(new T.MeshStandardMaterial({ color: 0x8f6239, roughness: 0.72 }));
    const seatMat = this.regMat(new T.MeshStandardMaterial({ color: 0x222830, roughness: 0.8 }));
    const headGlowMat = this.regMat(
      new T.MeshStandardMaterial({ color: 0xfff5d4, emissive: 0xffe49c, emissiveIntensity: 2.2 })
    );
    const riderCoatMat = this.regMat(new T.MeshStandardMaterial({ color: 0x273949, roughness: 0.78 }));
    const riderSkinMat = this.regMat(new T.MeshStandardMaterial({ color: 0xd9a886, roughness: 0.7 }));

    for (const spec of placements) {
      const body = createSledBody(spec.id, spec.x, spec.z, spec.yaw, spec.color);
      const root = new T.Group();
      const shellMat = this.regMat(new T.MeshStandardMaterial({ color: spec.color, metalness: 0.28, roughness: 0.35 }));

      // Patins acier courbés gauche/droite
      for (const sx of [-0.32, 0.32]) {
        const rail = new T.Mesh(this.regGeo(new T.BoxGeometry(0.06, 0.08, 1.85)), runnerMat);
        rail.position.set(sx, 0.05, 0);
        rail.castShadow = true;
        root.add(rail);

        const curl = new T.Mesh(this.regGeo(new T.BoxGeometry(0.06, 0.08, 0.36)), runnerMat);
        curl.position.set(sx, 0.16, 0.98);
        curl.rotation.x = -0.58;
        root.add(curl);

        for (const pz of [-0.55, 0, 0.55]) {
          const strut = new T.Mesh(this.regGeo(new T.BoxGeometry(0.05, 0.18, 0.06)), runnerMat);
          strut.position.set(sx, 0.16, pz);
          root.add(strut);
        }
      }

      // Châssis bois + coque avant aérodynamique + assise matelassée + phare LED
      const deck = new T.Mesh(this.regGeo(new T.BoxGeometry(0.68, 0.08, 1.55)), woodMat);
      deck.position.set(0, 0.24, -0.04);
      deck.castShadow = true;
      root.add(deck);

      const cushion = new T.Mesh(this.regGeo(new T.BoxGeometry(0.56, 0.09, 0.95)), seatMat);
      cushion.position.set(0, 0.31, -0.18);
      root.add(cushion);

      const cowl = new T.Mesh(this.regGeo(new T.BoxGeometry(0.64, 0.24, 0.58)), shellMat);
      cowl.position.set(0, 0.35, 0.62);
      cowl.rotation.x = 0.22;
      cowl.castShadow = true;
      root.add(cowl);

      const lamp = new T.Mesh(this.regGeo(new T.BoxGeometry(0.24, 0.08, 0.06)), headGlowMat);
      lamp.position.set(0, 0.36, 0.9);
      root.add(lamp);

      // Cavalier assis (visible uniquement quand le joueur pilote la luge)
      const rider = new T.Group();
      const torso = new T.Mesh(this.regGeo(new T.BoxGeometry(0.42, 0.52, 0.24)), riderCoatMat);
      torso.position.set(0, 0.64, -0.14);
      torso.rotation.x = 0.18;
      rider.add(torso);
      const head = new T.Mesh(this.regGeo(new T.SphereGeometry(0.14, 10, 8)), riderSkinMat);
      head.position.set(0, 1.0, -0.08);
      rider.add(head);
      const helmet = new T.Mesh(this.regGeo(new T.SphereGeometry(0.16, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6)), shellMat);
      helmet.position.set(0, 1.02, -0.08);
      rider.add(helmet);
      rider.visible = false;
      root.add(rider);

      root.position.set(body.x, body.y, body.z);
      root.rotation.order = 'YXZ';
      root.rotation.y = body.yaw;
      this.root.add(root);
      this.sleds.push({ body, root, rider, idleSince: -1, sprayTimer: 0 });
    }
  }

  private buildChairlift(): void {
    const startCable = new T.Vector3(CHAIRLIFT_START.x, CHAIRLIFT_START.y + 4.4, CHAIRLIFT_START.z);
    const endCable = new T.Vector3(CHAIRLIFT_END.x, CHAIRLIFT_END.y + 4.4, CHAIRLIFT_END.z);
    const dir = new T.Vector3().subVectors(endCable, startCable);
    const len = dir.length();
    const yaw = Math.atan2(dir.x, dir.z);
    const rx = -Math.cos(yaw);
    const rz = Math.sin(yaw);

    const cableMat = this.regMat(new T.MeshStandardMaterial({ color: 0x1b2126, metalness: 0.75, roughness: 0.35 }));
    const chairSteel = this.regMat(new T.MeshStandardMaterial({ color: 0x2f3b44, metalness: 0.7, roughness: 0.4 }));
    const chairWood = this.regMat(new T.MeshStandardMaterial({ color: 0xa66e3d, roughness: 0.72 }));
    const chairRiderMat = this.regMat(new T.MeshStandardMaterial({ color: 0x2f4354, roughness: 0.75 }));

    // Câbles porteurs aller & retour
    for (const lateral of [-2.4, 2.4]) {
      const geo = this.regGeo(new T.CylinderGeometry(0.045, 0.045, len, 6));
      geo.rotateX(Math.PI / 2);
      const cable = new T.Mesh(geo, cableMat);
      const mid = new T.Vector3().lerpVectors(startCable, endCable, 0.5);
      cable.position.set(mid.x + rx * lateral, mid.y, mid.z + rz * lateral);
      cable.lookAt(endCable.x + rx * lateral, endCable.y, endCable.z + rz * lateral);
      this.root.add(cable);
    }

    // 10 sièges biplaces animés
    for (let i = 0; i < CHAIRLIFT_CHAIR_COUNT; i++) {
      const cg = new T.Group();
      const hanger = new T.Mesh(this.regGeo(new T.CylinderGeometry(0.04, 0.04, 2.2, 6)), chairSteel);
      hanger.position.y = -1.1;
      cg.add(hanger);

      const bench = new T.Mesh(this.regGeo(new T.BoxGeometry(1.5, 0.1, 0.62)), chairWood);
      bench.position.set(0, -2.2, 0);
      cg.add(bench);

      const back = new T.Mesh(this.regGeo(new T.BoxGeometry(1.5, 0.55, 0.08)), chairWood);
      back.position.set(0, -1.9, -0.28);
      cg.add(back);

      const bar = new T.Mesh(this.regGeo(new T.BoxGeometry(1.52, 0.05, 0.05)), chairSteel);
      bar.position.set(0, -1.82, 0.25);
      cg.add(bar);

      const rider = new T.Group();
      const body = new T.Mesh(this.regGeo(new T.BoxGeometry(0.45, 0.62, 0.28)), chairRiderMat);
      body.position.set(0, -1.85, -0.05);
      rider.add(body);
      const head = new T.Mesh(this.regGeo(new T.SphereGeometry(0.15, 8, 8)), chairRiderMat);
      head.position.set(0, -1.42, -0.05);
      rider.add(head);
      rider.visible = false;
      cg.add(rider);

      this.root.add(cg);
      this.chairs.push({ phase: i / CHAIRLIFT_CHAIR_COUNT, root: cg, rider });
    }
  }

  nearestPrompt(pos: Vec3): SledPrompt | null {
    if (this.ridingChair) {
      return {
        id: 'chairlift-exit',
        label: 'SAUTER / QUITTER LE TÉLÉSIÈGE',
        x: pos.x,
        y: pos.y,
        z: pos.z,
        kind: 'chairlift',
      };
    }
    if (this.activeSled) {
      return {
        id: this.activeSled.body.id,
        label: 'DESCENDRE DE LUGE',
        x: pos.x,
        y: pos.y,
        z: pos.z,
        kind: 'sled',
      };
    }

    // Luges à proximité
    let best: ManagedSled | null = null;
    let bestD = 3.2;
    for (const s of this.sleds) {
      const d = Math.hypot(s.body.x - pos.x, s.body.z - pos.z) + Math.abs(s.body.y - pos.y) * 0.4;
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    if (best) {
      return {
        id: best.body.id,
        label: 'PILOTER LA LUGE ALPINE (Z/Q/S/D)',
        x: best.body.x,
        y: best.body.y,
        z: best.body.z,
        kind: 'sled',
      };
    }

    // Gares du téléphérique / télésiège (base ou sommet)
    if (Math.hypot(pos.x - CHAIRLIFT_START.x, pos.z - CHAIRLIFT_START.z) < 5.5 && Math.abs(pos.y - CHAIRLIFT_START.y) < 3.5) {
      return {
        id: 'chairlift-up',
        label: 'MONTER AU SOMMET EN TÉLÉSIÈGE (44 M)',
        x: CHAIRLIFT_START.x,
        y: CHAIRLIFT_START.y,
        z: CHAIRLIFT_START.z,
        kind: 'chairlift',
      };
    }
    if (Math.hypot(pos.x - CHAIRLIFT_END.x, pos.z - CHAIRLIFT_END.z) < 5.5 && Math.abs(pos.y - CHAIRLIFT_END.y) < 3.5) {
      return {
        id: 'chairlift-down',
        label: 'REDESCENDRE EN TÉLÉSIÈGE',
        x: CHAIRLIFT_END.x,
        y: CHAIRLIFT_END.y,
        z: CHAIRLIFT_END.z,
        kind: 'chairlift',
      };
    }
    return null;
  }

  toggleInteract(): boolean {
    const p = this.game.player;
    if (this.ridingChair) {
      this.dismountChair();
      return true;
    }
    if (this.activeSled) {
      this.exitSled();
      return true;
    }

    const prompt = this.nearestPrompt(p);
    if (!prompt) return false;

    if (prompt.kind === 'chairlift') {
      const goUp = prompt.id === 'chairlift-up';
      const seat = this.chairs[0];
      seat.rider.visible = true;
      this.ridingChair = {
        seat,
        direction: goUp ? 1 : -1,
        progress: goUp ? 0 : 1,
      };
      this.game.mouseDown = false;
      this.game.aimDown = false;
      this.game.hooks.event('notice', {
        text: goUp ? 'Montée en télésiège vers le Refuge des Glaciers (44 m)…' : 'Descente panoramique en télésiège…',
      });
      return true;
    }

    const chosen = this.sleds.find((s) => s.body.id === prompt.id);
    if (!chosen) return false;
    this.activeSled = chosen;
    chosen.rider.visible = true;
    chosen.idleSince = -1;
    this.camYaw = chosen.body.yaw;
    this.camPitch = 0.22;
    this.game.mouseDown = false;
    this.game.aimDown = false;
    this.game.hooks.event('notice', { text: 'Luge enfourchée ! Lancez-vous dans la pente (Z/Q/S/D, E pour descendre).' });
    return true;
  }

  private exitSled(): void {
    const m = this.activeSled;
    if (!m) return;
    m.rider.visible = false;
    m.idleSince = this.game.time;
    const p = this.game.player;
    const fx = Math.cos(m.body.yaw);
    const fz = -Math.sin(m.body.yaw);
    p.x = m.body.x + fx * 1.45;
    p.z = m.body.z + fz * 1.45;
    p.y = terrainHeightAt(p.x, p.z);
    p.vx = 0;
    p.vz = 0;
    p.yaw = m.body.yaw + Math.PI;
    p.pitch = 0;
    this.game.grounded = true;
    this.game.velocityY = 0;
    this.activeSled = null;
  }

  private dismountChair(atEndStation = false): void {
    const ride = this.ridingChair;
    if (!ride) return;
    ride.seat.rider.visible = false;
    const dest = atEndStation
      ? (ride.direction === 1 ? CHAIRLIFT_END : CHAIRLIFT_START)
      : { x: this.game.player.x, y: terrainHeightAt(this.game.player.x, this.game.player.z), z: this.game.player.z };
    const p = this.game.player;
    p.x = dest.x + (ride.direction === 1 ? 3.5 : -3.5);
    p.z = dest.z;
    p.y = terrainHeightAt(p.x, p.z);
    p.vx = 0;
    p.vz = 0;
    this.game.grounded = true;
    this.game.velocityY = 0;
    this.ridingChair = null;
  }

  private chairPosition(t: number, returnSide: boolean): { x: number; y: number; z: number; yaw: number } {
    const dx = CHAIRLIFT_END.x - CHAIRLIFT_START.x;
    const dz = CHAIRLIFT_END.z - CHAIRLIFT_START.z;
    const yaw = Math.atan2(dx, dz) + (returnSide ? Math.PI : 0);
    const rx = -Math.cos(Math.atan2(dx, dz));
    const rz = Math.sin(Math.atan2(dx, dz));
    const lat = returnSide ? 2.4 : -2.4;
    const sag = Math.sin(t * Math.PI) * 1.25;
    const x = CHAIRLIFT_START.x + dx * t + rx * lat;
    const z = CHAIRLIFT_START.z + dz * t + rz * lat;
    const y = CHAIRLIFT_START.y + 4.4 + (CHAIRLIFT_END.y - CHAIRLIFT_START.y) * t - sag;
    return { x, y, z, yaw };
  }

  update(dt: number): void {
    const g = this.game;

    // 1. Animation permanente des 10 sièges du télésiège
    for (const c of this.chairs) {
      if (this.ridingChair && this.ridingChair.seat === c) continue;
      c.phase = (c.phase + dt / (CHAIRLIFT_TRIP_SECONDS * 2)) % 1;
      const goingUp = c.phase < 0.5;
      const t = goingUp ? c.phase * 2 : 1 - (c.phase - 0.5) * 2;
      const pose = this.chairPosition(t, !goingUp);
      c.root.position.set(pose.x, pose.y, pose.z);
      c.root.rotation.y = pose.yaw;
    }

    // 2. Si le joueur est assis sur le télésiège
    if (this.ridingChair) {
      const r = this.ridingChair;
      r.progress += (r.direction * dt) / CHAIRLIFT_TRIP_SECONDS;
      const finished = (r.direction === 1 && r.progress >= 1) || (r.direction === -1 && r.progress <= 0);
      const t = clamp(r.progress, 0, 1);
      const pose = this.chairPosition(t, r.direction === -1);
      r.seat.root.position.set(pose.x, pose.y, pose.z);
      r.seat.root.rotation.y = pose.yaw;

      const p = g.player;
      p.x = pose.x;
      p.y = pose.y - 2.2;
      p.z = pose.z;
      p.vx = 0;
      p.vz = 0;

      // Caméra libre en regardant la vallée enneigée
      g.camera.position.set(pose.x, pose.y - 1.05, pose.z);
      g.camera.rotation.order = 'YXZ';
      g.camera.rotation.set(p.pitch, p.yaw, 0);
      g.camera.fov = damp(g.camera.fov, g.settings.fov + 4, 8, dt);
      g.camera.updateProjectionMatrix();

      if (finished) {
        g.hooks.event('notice', {
          text: r.direction === 1 ? 'Arrivée au Refuge des Glaciers (44 m) — luges prêtes au départ !' : 'Arrivée au Chalet de base.',
        });
        this.dismountChair(true);
      }
      return;
    }

    // 3. Mise à jour physique des luges
    for (const m of this.sleds) {
      const b = m.body;
      const isActive = m === this.activeSled;
      let input: SledInput = { throttle: 0, steer: 0, brake: false };
      if (isActive) {
        const binds = g.settings.bindings;
        const fwd = (pressed(g.keys, 'forward', binds) ? 1 : 0) - (pressed(g.keys, 'back', binds) ? 1 : 0) + g.touch.forward;
        const steer = (pressed(g.keys, 'right', binds) ? 1 : 0) - (pressed(g.keys, 'left', binds) ? 1 : 0) + g.touch.side;
        const brake = pressed(g.keys, 'jump', binds);
        input = { throttle: clamp(fwd, -1, 1), steer: clamp(steer, -1, 1), brake };
      }

      if (isActive || b.speed > 0.08 || !b.grounded) {
        const cols = g.collisionBoxes({ x: b.x, z: b.z }, 5);
        const step = stepSledBody(b, input, dt, cols);

        if (isActive) {
          if (step.startedTrack) {
            g.hooks.event('notice', { text: `CHRONO DÉPART : ${step.startedTrack.name}` });
          }
          if (step.finishedTrack) {
            const { track, timeSec } = step.finishedTrack;
            const prev = this.bestTimes[track.id];
            const isRecord = prev === null || timeSec < prev;
            if (isRecord) this.bestTimes[track.id] = timeSec;
            const bonus = isRecord ? 90 : 35;
            g.blackworld?.grantReward(bonus, isRecord ? `RECORD ${track.name} (${timeSec.toFixed(1)} s)` : `${track.name} terminée (${timeSec.toFixed(1)} s)`);
          }
          if (step.landedSpeed > 4) {
            g.effects.puff({ x: b.x, y: b.y + 0.1, z: b.z }, 5, 0.85, 1.3, 0xeef7ff);
            g.audio.footstep(true, 'snow');
          }
          m.sprayTimer -= dt;
          if (b.grounded && b.speed > 6 && (step.carving || m.sprayTimer <= 0)) {
            m.sprayTimer = 0.08;
            g.effects.puff({ x: b.x - Math.sin(b.yaw) * 0.9, y: b.y + 0.14, z: b.z - Math.cos(b.yaw) * 0.9 }, 1, 0.4, 0.9, 0xeef7ff);
          }
          g.audio.updateSled?.(b.grounded ? b.speed : 0, step.carving);
        }

        m.root.position.set(b.x, b.y, b.z);
        m.root.rotation.set(b.pitch, b.yaw, b.roll);
      } else {
        if (m.idleSince >= 0 && g.time - m.idleSince > 90 && Math.hypot(b.x - g.player.x, b.z - g.player.z) > 45) {
          b.x = b.homePos.x;
          b.y = b.homePos.y;
          b.z = b.homePos.z;
          b.yaw = b.homeYaw;
          b.vx = 0;
          b.vz = 0;
          b.pitch = 0;
          b.roll = 0;
          b.speed = 0;
          m.idleSince = -1;
          m.root.position.set(b.x, b.y, b.z);
          m.root.rotation.set(0, b.yaw, 0);
        }
      }

      const d = Math.hypot(b.x - g.player.x, b.z - g.player.z);
      m.root.visible = d < 320;
    }

    // 4. Caméra 3ᵉ personne dynamique derrière la luge active
    if (this.activeSled) {
      const b = this.activeSled.body;
      const p = g.player;
      p.x = b.x;
      p.y = b.y + 0.25;
      p.z = b.z;
      p.vx = b.vx;
      p.vz = b.vz;
      p.yaw = b.yaw + Math.PI;

      this.camYaw = dampAngle(this.camYaw, b.yaw, 6.5, dt);
      const dist = 4.2 + clamp(b.speed * 0.06, 0, 1.8);
      const lift = 1.65 + clamp(b.speed * 0.02, 0, 0.5);
      const cx = b.x - Math.sin(this.camYaw) * dist;
      const cz = b.z - Math.cos(this.camYaw) * dist;
      const groundCam = terrainHeightAt(cx, cz) + 0.75;
      const cy = Math.max(groundCam, b.y + lift);

      g.camera.position.set(cx, cy, cz);
      g.camera.lookAt(b.x + Math.sin(b.yaw) * 4, b.y + 0.65, b.z + Math.cos(b.yaw) * 4);
      g.camera.fov = damp(g.camera.fov, g.settings.fov + clamp(b.speed * 0.38, 0, 12), 8, dt);
      g.camera.updateProjectionMatrix();
    } else {
      g.audio.updateSled?.(0, false);
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
  }
}
