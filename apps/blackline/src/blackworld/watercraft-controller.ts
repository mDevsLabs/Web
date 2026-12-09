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

interface OffshoreBoat {
  id: string;
  kind: 'sailboat' | 'cruiser' | 'fishing';
  anchored: boolean;
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  angle: number;
  angularSpeed: number;
  baseYaw: number;
  x: number;
  z: number;
  yaw: number;
  collisionRadius: number;
  phase: number;
  root: T.Group;
  wakeTimer: number;
}

export class WatercraftController {
  readonly root = new T.Group();
  private readonly crafts: ManagedCraft[] = [];
  private readonly offshoreBoats: OffshoreBoat[] = [];
  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];
  private activeCraft: ManagedCraft | null = null;
  private camYaw = Math.PI;

  constructor(private readonly game: Game) {
    this.root.name = 'lake-watercrafts';
    this.buildCrafts();
    this.buildOffshoreBoats();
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

  /** Construit les voiliers, vedettes et barques de pêche au large (navigation douce + mouillages près des îles). */
  private buildOffshoreBoats(): void {
    const hullWhite = this.regMat(new T.MeshStandardMaterial({ color: 0xf0f4f7, roughness: 0.34, metalness: 0.1 }));
    const hullNavy = this.regMat(new T.MeshStandardMaterial({ color: 0x1e3c5e, roughness: 0.38, metalness: 0.14 }));
    const hullRed = this.regMat(new T.MeshStandardMaterial({ color: 0xb8372c, roughness: 0.42, metalness: 0.1 }));
    const deckTeak = this.regMat(new T.MeshStandardMaterial({ color: 0xa87a46, roughness: 0.72 }));
    const sailWhite = this.regMat(
      new T.MeshStandardMaterial({ color: 0xfaf7ef, roughness: 0.85, side: T.DoubleSide })
    );
    const mastAlu = this.regMat(new T.MeshStandardMaterial({ color: 0xcbd5e0, metalness: 0.8, roughness: 0.25 }));
    const cabinGlass = this.regMat(
      new T.MeshPhysicalMaterial({ color: 0x8cc9e0, roughness: 0.1, metalness: 0.15, transparent: true, opacity: 0.55 })
    );
    const portLight = this.regMat(new T.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xff2b20, emissiveIntensity: 1.8 }));
    const stbdLight = this.regMat(new T.MeshStandardMaterial({ color: 0x34d399, emissive: 0x10b981, emissiveIntensity: 1.8 }));

    const buildBoatGroup = (kind: OffshoreBoat['kind'], accentIdx: number): T.Group => {
      const g = new T.Group();
      const hullMat = kind === 'fishing' ? hullRed : accentIdx % 2 === 0 ? hullWhite : hullNavy;

      if (kind === 'sailboat') {
        // Coque voilier 7.2 m + étrave + cockpit teck + mât + grand-voile & foc
        const hull = new T.Mesh(this.regGeo(new T.BoxGeometry(2.35, 0.92, 6.2)), hullMat);
        hull.position.set(0, 0.36, 0);
        hull.castShadow = true;
        g.add(hull);
        const bow = new T.Mesh(this.regGeo(new T.ConeGeometry(1.22, 1.85, 4)), hullMat);
        bow.rotation.x = Math.PI / 2;
        bow.rotation.y = Math.PI / 4;
        bow.scale.set(1, 1, 0.48);
        bow.position.set(0, 0.42, 3.92);
        g.add(bow);
        const deck = new T.Mesh(this.regGeo(new T.BoxGeometry(2.12, 0.12, 5.6)), deckTeak);
        deck.position.set(0, 0.84, -0.1);
        g.add(deck);
        const cabin = new T.Mesh(this.regGeo(new T.BoxGeometry(1.55, 0.56, 2.35)), hullWhite);
        cabin.position.set(0, 1.15, 0.35);
        g.add(cabin);
        // Mât + bôme + grand-voile + foc triangulaire
        const mast = new T.Mesh(this.regGeo(new T.CylinderGeometry(0.06, 0.085, 7.6, 8)), mastAlu);
        mast.position.set(0, 4.6, 0.55);
        g.add(mast);
        const boom = new T.Mesh(this.regGeo(new T.CylinderGeometry(0.04, 0.04, 3.2, 6)), mastAlu);
        boom.rotation.x = Math.PI / 2;
        boom.position.set(0, 1.9, -1.05);
        g.add(boom);
        const mainSail = new T.Mesh(this.regGeo(new T.ConeGeometry(1.7, 6.2, 3)), sailWhite);
        mainSail.scale.set(0.06, 1, 1);
        mainSail.position.set(0.05, 5.05, -0.78);
        g.add(mainSail);
        const jib = new T.Mesh(this.regGeo(new T.ConeGeometry(1.1, 4.9, 3)), sailWhite);
        jib.scale.set(0.05, 1, 1);
        jib.position.set(-0.04, 4.35, 1.9);
        g.add(jib);
      } else if (kind === 'cruiser') {
        // Vedette de plaisance 6.8 m avec timonerie vitrée et feux de navigation
        const hull = new T.Mesh(this.regGeo(new T.BoxGeometry(2.5, 0.98, 5.8)), hullWhite);
        hull.position.set(0, 0.4, 0);
        hull.castShadow = true;
        g.add(hull);
        const stripe = new T.Mesh(this.regGeo(new T.BoxGeometry(2.54, 0.2, 5.6)), hullNavy);
        stripe.position.set(0, 0.62, 0);
        g.add(stripe);
        const bow = new T.Mesh(this.regGeo(new T.ConeGeometry(1.28, 1.7, 4)), hullWhite);
        bow.rotation.x = Math.PI / 2;
        bow.rotation.y = Math.PI / 4;
        bow.scale.set(1, 1, 0.5);
        bow.position.set(0, 0.44, 3.65);
        g.add(bow);
        const cabin = new T.Mesh(this.regGeo(new T.BoxGeometry(1.95, 1.05, 2.55)), hullWhite);
        cabin.position.set(0, 1.38, 0.25);
        g.add(cabin);
        const wind = new T.Mesh(this.regGeo(new T.BoxGeometry(1.82, 0.62, 0.1)), cabinGlass);
        wind.rotation.x = -0.32;
        wind.position.set(0, 1.48, 1.56);
        g.add(wind);
        const portL = new T.Mesh(this.regGeo(new T.SphereGeometry(0.09, 6, 6)), portLight);
        portL.position.set(-0.98, 1.88, 1.2);
        const stbdL = new T.Mesh(this.regGeo(new T.SphereGeometry(0.09, 6, 6)), stbdLight);
        stbdL.position.set(0.98, 1.88, 1.2);
        g.add(portL, stbdL);
      } else {
        // Petit chalutier / barque de pêche à cabine
        const hull = new T.Mesh(this.regGeo(new T.BoxGeometry(2.25, 0.88, 5.2)), hullMat);
        hull.position.set(0, 0.36, 0);
        hull.castShadow = true;
        g.add(hull);
        const deck = new T.Mesh(this.regGeo(new T.BoxGeometry(2.05, 0.1, 4.8)), deckTeak);
        deck.position.set(0, 0.82, 0);
        g.add(deck);
        const wheelhouse = new T.Mesh(this.regGeo(new T.BoxGeometry(1.45, 1.35, 1.65)), hullWhite);
        wheelhouse.position.set(0, 1.48, 0.6);
        g.add(wheelhouse);
        const glass = new T.Mesh(this.regGeo(new T.BoxGeometry(1.36, 0.58, 1.7)), cabinGlass);
        glass.position.set(0, 1.72, 0.6);
        g.add(glass);
      }
      return g;
    };

    const specs: readonly {
      id: string;
      kind: OffshoreBoat['kind'];
      anchored: boolean;
      cx: number;
      cz: number;
      rx: number;
      rz: number;
      speed: number;
      yaw: number;
    }[] = [
      // Bateaux en croisière lente au large (hors îles & pontons)
      { id: 'offshore-sail-west', kind: 'sailboat', anchored: false, cx: -345, cz: -735, rx: 68, rz: 48, speed: 0.055, yaw: 0 },
      { id: 'offshore-sail-north', kind: 'sailboat', anchored: false, cx: 10, cz: -790, rx: 135, rz: 28, speed: -0.042, yaw: 0 },
      { id: 'offshore-cruiser-east', kind: 'cruiser', anchored: false, cx: 340, cz: -735, rx: 66, rz: 52, speed: 0.072, yaw: 0 },
      { id: 'offshore-cruiser-mid', kind: 'cruiser', anchored: false, cx: -102, cz: -625, rx: 46, rz: 24, speed: 0.068, yaw: 0 },
      { id: 'offshore-sail-mid-e', kind: 'sailboat', anchored: false, cx: 112, cz: -622, rx: 48, rz: 22, speed: -0.05, yaw: 0 },
      // Bateaux ancrés au mouillage près des 3 îles
      { id: 'anchored-sail-phare', kind: 'sailboat', anchored: true, cx: -168, cz: -702, rx: 0, rz: 0, speed: 0, yaw: 0.7 },
      { id: 'anchored-fish-mini', kind: 'fishing', anchored: true, cx: 42, cz: -678, rx: 0, rz: 0, speed: 0, yaw: -1.1 },
      { id: 'anchored-sail-kiosque', kind: 'sailboat', anchored: true, cx: 170, cz: -684, rx: 0, rz: 0, speed: 0, yaw: 2.2 },
      { id: 'anchored-fish-west', kind: 'fishing', anchored: true, cx: -268, cz: -672, rx: 0, rz: 0, speed: 0, yaw: 0.4 },
    ];

    specs.forEach((sp, i) => {
      const group = buildBoatGroup(sp.kind, i);
      const initAngle = i * 1.15;
      const x = sp.anchored ? sp.cx : sp.cx + Math.cos(initAngle) * sp.rx;
      const z = sp.anchored ? sp.cz : sp.cz + Math.sin(initAngle) * sp.rz;
      group.position.set(x, LAKE_WATER_Y + 0.05, z);
      group.rotation.order = 'YXZ';
      group.rotation.y = sp.yaw;
      this.root.add(group);
      this.offshoreBoats.push({
        id: sp.id,
        kind: sp.kind,
        anchored: sp.anchored,
        centerX: sp.cx,
        centerZ: sp.cz,
        radiusX: sp.rx,
        radiusZ: sp.rz,
        angle: initAngle,
        angularSpeed: sp.speed,
        baseYaw: sp.yaw,
        x,
        z,
        yaw: sp.yaw,
        collisionRadius: sp.kind === 'fishing' ? 3.2 : 3.8,
        phase: i * 1.37,
        root: group,
        wakeTimer: 0,
      });
    });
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

        // Garde-fou doux : l'embarcation échoue doucement si elle touche les hauts-fonds, piliers ou bateaux au large
        const hitOffshore = this.offshoreBoats.find(
          (b) => Math.hypot(nextX - b.x, nextZ - b.z) < b.collisionRadius + 1.45
        );
        if (wl !== null && depth >= 0.42 && !hitOffshore) {
          c.x = nextX;
          c.z = nextZ;
        } else if (hitOffshore) {
          const dx = c.x - hitOffshore.x;
          const dz = c.z - hitOffshore.z;
          const d = Math.max(0.1, Math.hypot(dx, dz));
          c.vx = (dx / d) * 1.8;
          c.vz = (dz / d) * 1.8;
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

    // Mise à jour des bateaux au large (croisière douce sur boucles + tangage/roulis réaliste + sillage)
    for (const b of this.offshoreBoats) {
      if (!b.anchored) {
        b.angle += b.angularSpeed * dt;
        const nx = b.centerX + Math.cos(b.angle) * b.radiusX;
        const nz = b.centerZ + Math.sin(b.angle) * b.radiusZ;
        const vx = -Math.sin(b.angle) * b.radiusX * b.angularSpeed;
        const vz = Math.cos(b.angle) * b.radiusZ * b.angularSpeed;
        b.x = nx;
        b.z = nz;
        b.yaw = Math.atan2(vx, vz);
      } else {
        b.yaw = b.baseYaw + Math.sin(g.time * 0.45 + b.phase) * 0.08;
      }
      const distPlayer = Math.hypot(b.x - g.player.x, b.z - g.player.z);
      b.root.visible = distPlayer < 520;
      if (!b.root.visible) continue;
      const bob = Math.sin(g.time * 1.55 + b.phase) * 0.08;
      const pitch = Math.cos(g.time * 1.25 + b.phase) * 0.032;
      const roll = Math.sin(g.time * 1.8 + b.phase) * (b.kind === 'sailboat' ? 0.065 : 0.038);
      b.root.position.set(b.x, LAKE_WATER_Y + 0.05 + bob, b.z);
      b.root.rotation.set(pitch, b.yaw, roll);
      if (!b.anchored && distPlayer < 260) {
        b.wakeTimer -= dt;
        if (b.wakeTimer <= 0) {
          b.wakeTimer = 0.28;
          g.effects.puff(
            { x: b.x - Math.sin(b.yaw) * 3.4, y: LAKE_WATER_Y + 0.08, z: b.z - Math.cos(b.yaw) * 3.4 },
            1,
            0.55,
            1.1,
            0xdff5ff
          );
        }
      }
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
