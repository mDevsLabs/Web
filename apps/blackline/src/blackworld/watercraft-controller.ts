/**
 * ============================================================================
 * BARQUES & KAYAKS PILOTABLES DU LAC BORÉAL (LAC NORD)
 * ============================================================================
 */

import * as T from 'three';
import type { Game } from '../game.ts';
import { pressed } from '../keybindings.ts';
import { clamp, damp } from '../math.ts';
import { supportHeight } from '../traversal.ts';
import type { Vec3 } from '../types.ts';
import { getBiomeLayouts } from './biome-layouts.ts';
import { BLACKOWL_HALF } from './districts.ts';
import { LAKE_WATER_Y, terrainHeightAt, waterLevelAt } from './terrain.ts';
import { dampAngle } from './vehicle-controller.ts';

export type CraftKind = 'rowboat' | 'kayak';

interface ManagedCraft {
  id: string;
  kind: CraftKind;
  name: string;
  homePos: Vec3;
  homeYaw: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  roll: number;
  pitch: number;
  paddlePhase: number;
  idleSince: number;
  wakeTimer: number;
  root: T.Group;
  rider: T.Group;
  oars: T.Object3D[];
}

export interface CraftPrompt {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
}

export class WatercraftController {
  readonly root = new T.Group();
  private readonly crafts: ManagedCraft[] = [];
  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];
  private activeCraft: ManagedCraft | null = null;
  private camYaw = Math.PI;

  constructor(private readonly game: Game) {
    this.root.name = 'lake-watercrafts';
    this.buildCrafts();
  }

  get isRiding(): boolean {
    return this.activeCraft !== null;
  }

  get activeCraftName(): string | null {
    return this.activeCraft?.name ?? null;
  }

  get activeCraftSpeed(): number {
    if (!this.activeCraft) return 0;
    return Math.hypot(this.activeCraft.vx, this.activeCraft.vz);
  }

  private regGeo<G extends T.BufferGeometry>(g: G): G {
    this.ownedGeos.push(g);
    return g;
  }

  private regMat<M extends T.Material>(m: M): M {
    this.ownedMats.push(m);
    return m;
  }

  private buildCrafts(): void {
    const piers = getBiomeLayouts().piers;
    const mahogany = this.regMat(new T.MeshStandardMaterial({ color: 0x6b3e24, roughness: 0.65, metalness: 0.08 }));
    const deckWood = this.regMat(new T.MeshStandardMaterial({ color: 0xa67848, roughness: 0.72 }));
    const brass = this.regMat(new T.MeshStandardMaterial({ color: 0xd4ad52, metalness: 0.85, roughness: 0.25 }));
    const lanternMat = this.regMat(new T.MeshStandardMaterial({ color: 0xffe49c, emissive: 0xffb84a, emissiveIntensity: 1.9 }));
    const kayakMat = this.regMat(new T.MeshStandardMaterial({ color: 0x2ca9c9, roughness: 0.35, metalness: 0.15 }));
    const kayakAccent = this.regMat(new T.MeshStandardMaterial({ color: 0xf4a236, roughness: 0.4 }));
    const jacketMat = this.regMat(new T.MeshStandardMaterial({ color: 0x264152, roughness: 0.75 }));
    const vestMat = this.regMat(new T.MeshStandardMaterial({ color: 0xe6722c, roughness: 0.68 }));
    const skinMat = this.regMat(new T.MeshStandardMaterial({ color: 0xd9a886, roughness: 0.7 }));

    for (let idx = 0; idx < piers.length; idx++) {
      const pier = piers[idx];
      const configs: { kind: CraftKind; pos: Vec3; yaw: number; name: string }[] = [
        { kind: 'rowboat', pos: pier.boatSpawn, yaw: Math.PI, name: `BARQUE · ${pier.name}` },
        { kind: 'kayak', pos: pier.kayakSpawn, yaw: Math.PI, name: `KAYAK · ${pier.name}` },
      ];

      for (const cfg of configs) {
        const root = new T.Group();
        const oars: T.Object3D[] = [];

        if (cfg.kind === 'rowboat') {
          // Coque en bois acajou + étrave + bancs + lanternes + 2 rames animées
          const hull = new T.Mesh(this.regGeo(new T.BoxGeometry(1.55, 0.56, 3.85)), mahogany);
          hull.position.set(0, 0.18, 0);
          hull.castShadow = true;
          root.add(hull);

          const bow = new T.Mesh(this.regGeo(new T.ConeGeometry(0.76, 1.05, 4)), mahogany);
          bow.rotation.x = Math.PI / 2;
          bow.rotation.y = Math.PI / 4;
          bow.scale.set(1, 1, 0.44);
          bow.position.set(0, 0.22, 2.32);
          root.add(bow);

          const bilge = new T.Mesh(this.regGeo(new T.BoxGeometry(1.3, 0.12, 3.4)), deckWood);
          bilge.position.set(0, 0.12, 0);
          root.add(bilge);

          for (const bz of [-0.75, 0.45]) {
            const bench = new T.Mesh(this.regGeo(new T.BoxGeometry(1.38, 0.08, 0.34)), deckWood);
            bench.position.set(0, 0.36, bz);
            root.add(bench);
          }

          for (const side of [-1, 1] as const) {
            const pivot = new T.Group();
            pivot.position.set(side * 0.8, 0.48, 0.12);
            const shaft = new T.Mesh(this.regGeo(new T.CylinderGeometry(0.032, 0.032, 2.2, 6)), deckWood);
            shaft.rotation.z = side * 1.15;
            shaft.position.set(side * 0.85, -0.25, 0);
            pivot.add(shaft);
            const blade = new T.Mesh(this.regGeo(new T.BoxGeometry(0.55, 0.04, 0.18)), brass);
            blade.rotation.z = side * 1.15;
            blade.position.set(side * 1.75, -0.58, 0);
            pivot.add(blade);
            root.add(pivot);
            oars.push(pivot);
          }

          const lantern = new T.Mesh(this.regGeo(new T.BoxGeometry(0.18, 0.24, 0.18)), lanternMat);
          lantern.position.set(0, 0.62, -1.78);
          root.add(lantern);
        } else {
          // Kayak élancé + coque bicolore + pagaie double
          const hull = new T.Mesh(this.regGeo(new T.CylinderGeometry(0.38, 0.34, 3.6, 10)), kayakMat);
          hull.rotation.x = Math.PI / 2;
          hull.scale.set(1.25, 1, 0.56);
          hull.position.set(0, 0.14, 0);
          hull.castShadow = true;
          root.add(hull);

          const coaming = new T.Mesh(this.regGeo(new T.TorusGeometry(0.38, 0.06, 8, 14)), kayakAccent);
          coaming.rotation.x = Math.PI / 2;
          coaming.position.set(0, 0.34, -0.05);
          root.add(coaming);

          const paddleGroup = new T.Group();
          paddleGroup.position.set(0, 0.65, 0.22);
          const shaft = new T.Mesh(this.regGeo(new T.CylinderGeometry(0.025, 0.025, 2.4, 6)), brass);
          shaft.rotation.z = Math.PI / 2;
          paddleGroup.add(shaft);
          for (const sx of [-1.2, 1.2]) {
            const blade = new T.Mesh(this.regGeo(new T.BoxGeometry(0.38, 0.03, 0.16)), kayakAccent);
            blade.position.set(sx, 0, 0);
            blade.rotation.x = 0.25;
            paddleGroup.add(blade);
          }
          root.add(paddleGroup);
          oars.push(paddleGroup);
        }

        const rider = new T.Group();
        const torso = new T.Mesh(this.regGeo(new T.BoxGeometry(0.42, 0.52, 0.24)), vestMat);
        torso.position.set(0, 0.65, cfg.kind === 'rowboat' ? -0.75 : -0.1);
        rider.add(torso);
        const shoulders = new T.Mesh(this.regGeo(new T.BoxGeometry(0.46, 0.18, 0.22)), jacketMat);
        shoulders.position.set(0, 0.88, cfg.kind === 'rowboat' ? -0.75 : -0.1);
        rider.add(shoulders);
        const head = new T.Mesh(this.regGeo(new T.SphereGeometry(0.14, 10, 8)), skinMat);
        head.position.set(0, 1.08, cfg.kind === 'rowboat' ? -0.75 : -0.1);
        rider.add(head);
        rider.visible = false;
        root.add(rider);

        root.position.set(cfg.pos.x, LAKE_WATER_Y + 0.06, cfg.pos.z);
        root.rotation.order = 'YXZ';
        root.rotation.y = cfg.yaw;
        this.root.add(root);

        this.crafts.push({
          id: `${cfg.kind}-${pier.id}`,
          kind: cfg.kind,
          name: cfg.name,
          homePos: { ...cfg.pos },
          homeYaw: cfg.yaw,
          x: cfg.pos.x,
          y: LAKE_WATER_Y + 0.06,
          z: cfg.pos.z,
          vx: 0,
          vz: 0,
          yaw: cfg.yaw,
          roll: 0,
          pitch: 0,
          paddlePhase: idx * 0.7,
          idleSince: -1,
          wakeTimer: 0,
          root,
          rider,
          oars,
        });
      }
    }
  }

  nearestPrompt(pos: Vec3): CraftPrompt | null {
    if (this.activeCraft) {
      return {
        id: this.activeCraft.id,
        label: `DÉBARQUER (${this.activeCraft.kind === 'kayak' ? 'KAYAK' : 'BARQUE'})`,
        x: pos.x,
        y: pos.y,
        z: pos.z,
      };
    }

    let best: ManagedCraft | null = null;
    let bestD = 5.4;
    for (const c of this.crafts) {
      const d = Math.hypot(c.x - pos.x, c.z - pos.z);
      if (d < bestD && Math.abs(pos.y - c.y) < 3.0) {
        bestD = d;
        best = c;
      }
    }
    if (!best) return null;
    return {
      id: best.id,
      label: `EMBARQUER · ${best.name}`,
      x: best.x,
      y: best.y,
      z: best.z,
    };
  }

  toggleInteract(): boolean {
    if (this.activeCraft) {
      this.exitCraft();
      return true;
    }
    const prompt = this.nearestPrompt(this.game.player);
    if (!prompt) return false;
    const c = this.crafts.find((item) => item.id === prompt.id);
    if (!c) return false;
    this.activeCraft = c;
    c.rider.visible = true;
    c.idleSince = -1;
    this.camYaw = c.yaw;
    this.game.isSwimming = false;
    this.game.mouseDown = false;
    this.game.aimDown = false;
    this.game.hooks.event('notice', { text: `${c.name} à la barre ! Naviguez sur le Lac Boréal (E pour débarquer).` });
    return true;
  }

  private exitCraft(): void {
    const c = this.activeCraft;
    if (!c) return;
    c.rider.visible = false;
    c.idleSince = this.game.time;

    const p = this.game.player;
    const cols = this.game.collisionBoxes({ x: c.x, z: c.z }, 8);
    // Cherche d'abord un ponton ou une rive praticable toute proche (sinon nage sur place)
    let landed: Vec3 | null = null;
    for (const dist of [1.8, 2.8, 4.0]) {
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        const tx = c.x + Math.cos(ang) * dist;
        const tz = c.z + Math.sin(ang) * dist;
        const deck = supportHeight({ x: tx, z: tz }, c.y + 1.4, cols, terrainHeightAt);
        const wl = waterLevelAt(tx, tz);
        if (deck > (wl ?? -99) + 0.05) {
          landed = { x: tx, y: deck, z: tz };
          break;
        }
      }
      if (landed) break;
    }

    if (landed) {
      p.x = landed.x;
      p.y = landed.y;
      p.z = landed.z;
      this.game.grounded = true;
      this.game.isSwimming = false;
    } else {
      p.x = c.x + Math.cos(c.yaw) * 1.4;
      p.z = c.z - Math.sin(c.yaw) * 1.4;
      p.y = LAKE_WATER_Y - 1.1;
      this.game.grounded = false;
      this.game.isSwimming = true;
    }
    p.vx = 0;
    p.vz = 0;
    p.yaw = c.yaw + Math.PI;
    this.activeCraft = null;
  }

  update(dt: number): void {
    const g = this.game;

    for (const c of this.crafts) {
      const isActive = c === this.activeCraft;
      let fwd = 0;
      let steer = 0;
      let sprint = false;
      if (isActive) {
        const binds = g.settings.bindings;
        fwd = (pressed(g.keys, 'forward', binds) ? 1 : 0) - (pressed(g.keys, 'back', binds) ? 1 : 0) + g.touch.forward;
        steer = (pressed(g.keys, 'right', binds) ? 1 : 0) - (pressed(g.keys, 'left', binds) ? 1 : 0) + g.touch.side;
        sprint = pressed(g.keys, 'sprint', binds);
      }

      const speed = Math.hypot(c.vx, c.vz);
      if (isActive || speed > 0.04) {
        const thrust = (c.kind === 'kayak' ? 11.5 : 8.5) * (sprint && fwd > 0 ? 1.45 : 1);
        const fx = Math.sin(c.yaw);
        const fz = Math.cos(c.yaw);

        const turnRate = (c.kind === 'kayak' ? 2.1 : 1.55) * -clamp(steer, -1, 1);
        c.yaw += turnRate * dt;

        let vF = c.vx * fx + c.vz * fz;
        let vR = c.vx * -fz + c.vz * fx;
        vF += clamp(fwd, -1, 1) * thrust * dt;
        vF *= Math.exp(-1.15 * dt);
        vR *= Math.exp(-4.6 * dt);

        const nfx = Math.sin(c.yaw);
        const nfz = Math.cos(c.yaw);
        c.vx = nfx * vF - nfz * vR;
        c.vz = nfz * vF + nfx * vR;

        const nextX = clamp(c.x + c.vx * dt, -BLACKOWL_HALF + 8, BLACKOWL_HALF - 8);
        const nextZ = clamp(c.z + c.vz * dt, -BLACKOWL_HALF + 8, -516);
        const wl = waterLevelAt(nextX, nextZ);
        const groundY = terrainHeightAt(nextX, nextZ);
        const depth = wl !== null ? wl - groundY : 0;

        // Garde-fou doux : l'embarcation échoue doucement si elle touche les hauts-fonds ou piliers
        if (wl !== null && depth >= 0.42) {
          c.x = nextX;
          c.z = nextZ;
        } else {
          c.vx *= -0.35;
          c.vz *= -0.35;
        }

        // Animation réaliste des rames / pagaie + sillage blanc d'eau
        if (Math.abs(fwd) > 0.1 || speed > 1.2) {
          c.paddlePhase += dt * (4.2 + speed * 0.45);
          if (c.kind === 'rowboat' && c.oars.length === 2) {
            const swing = Math.sin(c.paddlePhase) * 0.48;
            const dip = Math.cos(c.paddlePhase) * 0.18;
            c.oars[0].rotation.y = swing;
            c.oars[0].rotation.z = dip;
            c.oars[1].rotation.y = -swing;
            c.oars[1].rotation.z = -dip;
          } else if (c.kind === 'kayak' && c.oars.length === 1) {
            c.oars[0].rotation.z = Math.sin(c.paddlePhase) * 0.55;
            c.oars[0].rotation.y = Math.cos(c.paddlePhase) * 0.35;
          }
          if (isActive) {
            c.wakeTimer -= dt;
            if (c.wakeTimer <= 0 && speed > 1.8) {
              c.wakeTimer = 0.12;
              g.effects.puff({ x: c.x - nfx * 1.8, y: LAKE_WATER_Y + 0.08, z: c.z - nfz * 1.8 }, 2, 0.45, 0.9, 0xdff5ff);
              g.audio.footstep(false, 'water');
            }
          }
        }
      } else if (c.idleSince >= 0 && g.time - c.idleSince > 120 && Math.hypot(c.x - g.player.x, c.z - g.player.z) > 65) {
        c.x = c.homePos.x;
        c.z = c.homePos.z;
        c.yaw = c.homeYaw;
        c.vx = 0;
        c.vz = 0;
        c.idleSince = -1;
      }

      // Flottaison douce sur les vaguelettes du Lac Boréal
      const bob = Math.sin(g.time * 1.9 + c.x * 0.22 + c.z * 0.18) * 0.045;
      c.y = LAKE_WATER_Y + 0.06 + bob;
      c.pitch = damp(c.pitch, -clamp(speed * 0.015, 0, 0.14) + Math.cos(g.time * 1.6 + c.z * 0.2) * 0.025, 6, dt);
      c.roll = damp(c.roll, clamp(-steer * 0.09, -0.16, 0.16) + Math.sin(g.time * 2.1 + c.x * 0.2) * 0.03, 6, dt);

      c.root.position.set(c.x, c.y, c.z);
      c.root.rotation.set(c.pitch, c.yaw, c.roll);
      c.root.visible = Math.hypot(c.x - g.player.x, c.z - g.player.z) < 380;
    }

    if (this.activeCraft) {
      const c = this.activeCraft;
      const p = g.player;
      p.x = c.x;
      p.y = c.y + 0.35;
      p.z = c.z;
      p.vx = c.vx;
      p.vz = c.vz;
      p.yaw = c.yaw + Math.PI;

      this.camYaw = dampAngle(this.camYaw, c.yaw, 5.2, dt);
      const dist = 5.4 + clamp(Math.hypot(c.vx, c.vz) * 0.08, 0, 1.5);
      const cx = c.x - Math.sin(this.camYaw) * dist;
      const cz = c.z - Math.cos(this.camYaw) * dist;
      const cy = Math.max(terrainHeightAt(cx, cz) + 0.6, LAKE_WATER_Y + 2.25);

      g.camera.position.set(cx, cy, cz);
      g.camera.lookAt(c.x + Math.sin(c.yaw) * 4.5, LAKE_WATER_Y + 0.65, c.z + Math.cos(c.yaw) * 4.5);
      g.camera.fov = damp(g.camera.fov, g.settings.fov + clamp(Math.hypot(c.vx, c.vz) * 0.35, 0, 7), 8, dt);
      g.camera.updateProjectionMatrix();
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
  }
}
