/**
 * ============================================================================
 * SYSTÈME DE FAUNE VIVANTE (BIO-ZOO SUD + FAUNE SAUVAGE DES BIOMES) & TRAIN DU ZOO
 * ============================================================================
 */

import * as T from 'three';
import type { Game } from '../game.ts';
import { clamp, damp, seeded } from '../math.ts';
import type { Box, Vec3 } from '../types.ts';
import { AnimalModelFactory, type AnimalSpeciesId, type AnimalVisual } from './animal-models.ts';
import { getBiomeLayouts, type ZooPlaqueSpec } from './biome-layouts.ts';
import { BLACKOWL_HALF } from './districts.ts';
import { FOREST_STREAM_WATER_Y, forestStreamCenterX, LAKE_WATER_Y, terrainHeightAt, ZOO_POOL_WATER_Y, ZOO_WATER_POOLS } from './terrain.ts';

interface AnimalAgent {
  species: AnimalSpeciesId;
  name: string;
  visual: AnimalVisual;
  x: number;
  y: number;
  z: number;
  yaw: number;
  phase: number;
  speed: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  goalX: number;
  goalZ: number;
  waitTime: number;
  flyAltitude?: number;
  swimY?: number;
}

export interface ZooPrompt {
  id: string;
  kind: 'train' | 'aviary_gate' | 'plaque';
  label: string;
  x: number;
  y: number;
  z: number;
  plaque?: ZooPlaqueSpec;
}

export class ZooAndWildlifeSystem {
  readonly root = new T.Group();
  private readonly factory = new AnimalModelFactory();
  private readonly animals: AnimalAgent[] = [];

  // Sas d'entrée de la Grande Volière (ouvrable avec [E])
  private aviaryGateOpen = false;
  private aviaryOpenAmount = 0;
  private readonly aviaryLeftLeaf: T.Mesh;
  private readonly aviaryRightLeaf: T.Mesh;
  private readonly aviaryCollider: Box;

  // Petit Train Électrique du Zoo
  private readonly trainGroup = new T.Group();
  private readonly trainWaypoints: Vec3[];
  private readonly trainSegLengths: number[] = [];
  private readonly trainStationsByDist: { dist: number; name: string }[] = [];
  private trainTotalLen = 0;
  private trainDist = 0;
  private trainPause = 0;
  private ridingTrain = false;
  private nextCommentaryDist = 90;

  private readonly plaquesRead = new Set<string>();
  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];

  constructor(private readonly game: Game) {
    this.root.name = 'zoo-animals-and-wildlife';
    const layout = getBiomeLayouts();
    const rand = seeded(202612);

    // 1. Sas vitré mobile d'entrée de la Grande Volière
    const gate = layout.aviaryGate;
    const frameMat = new T.MeshStandardMaterial({ color: 0x38434a, metalness: 0.65, roughness: 0.4 });
    const glassMat = new T.MeshPhysicalMaterial({ color: 0xb9e8eb, transparent: true, opacity: 0.45, roughness: 0.1 });
    this.ownedMats.push(frameMat, glassMat);

    const archMesh = new T.Mesh(new T.BoxGeometry(5.6, 0.35, 0.45), frameMat);
    archMesh.position.set(gate.x, 2.95, gate.z);
    this.ownedGeos.push(archMesh.geometry);
    this.root.add(archMesh);

    const leafGeo = new T.BoxGeometry(2.6, 2.75, 0.14);
    this.ownedGeos.push(leafGeo);
    this.aviaryLeftLeaf = new T.Mesh(leafGeo, glassMat);
    this.aviaryRightLeaf = new T.Mesh(leafGeo, glassMat);
    this.aviaryLeftLeaf.position.set(gate.x - 1.3, 1.38, gate.z);
    this.aviaryRightLeaf.position.set(gate.x + 1.3, 1.38, gate.z);
    this.root.add(this.aviaryLeftLeaf, this.aviaryRightLeaf);

    this.aviaryCollider = {
      kind: 'door',
      x: gate.x,
      z: gate.z,
      w: 5.2,
      d: 0.45,
      h: 2.9,
      y: 0,
      solid: true,
      noVault: true,
      passBullets: true,
    };

    // 2. Construction du Petit Train Électrique du Bio-Zoo
    this.trainWaypoints = layout.trainWaypoints;
    let accum = 0;
    for (let i = 0; i < this.trainWaypoints.length; i++) {
      const a = this.trainWaypoints[i];
      const b = this.trainWaypoints[(i + 1) % this.trainWaypoints.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      this.trainSegLengths.push(len);
      for (const st of layout.trainStations) {
        if (st.stopIndex === i) {
          this.trainStationsByDist.push({ dist: accum, name: st.name });
        }
      }
      accum += len;
    }
    this.trainTotalLen = accum;
    this.buildTrainMesh();

    // 3. Peuplement des 6 Enclos du Bio-Zoo + Faune Sauvage Est / Ouest / Nord
    const spawnBatch = (
      species: AnimalSpeciesId,
      name: string,
      count: number,
      minX: number,
      maxX: number,
      minZ: number,
      maxZ: number,
      scaleRange: [number, number],
      speed: number,
      opts?: { flyAlt?: number; swimY?: number }
    ) => {
      for (let i = 0; i < count; i++) {
        const sc = scaleRange[0] + rand() * (scaleRange[1] - scaleRange[0]);
        const x = minX + rand() * (maxX - minX);
        const z = minZ + rand() * (maxZ - minZ);
        const visual = this.factory.build(species, sc);
        const y = opts?.swimY ?? (terrainHeightAt(x, z) + (opts?.flyAlt ?? 0));
        visual.root.position.set(x, y, z);
        visual.root.rotation.order = 'YXZ';
        const yaw = rand() * Math.PI * 2;
        visual.root.rotation.y = yaw;
        this.root.add(visual.root);

        this.animals.push({
          species,
          name,
          visual,
          x,
          y,
          z,
          yaw,
          phase: rand() * Math.PI * 2,
          speed: speed * (0.8 + rand() * 0.4),
          minX,
          maxX,
          minZ,
          maxZ,
          goalX: minX + rand() * (maxX - minX),
          goalZ: minZ + rand() * (maxZ - minZ),
          waitTime: rand() * 3,
          flyAltitude: opts?.flyAlt,
          swimY: opts?.swimY,
        });
      }
    };

    // Enclos 1 : Grande Savane (-468..-252, 558..696)
    spawnBatch('lion', 'Lion', 4, -460, -262, 566, 686, [0.95, 1.1], 1.7);
    spawnBatch('giraffe', 'Girafe', 4, -455, -262, 568, 685, [0.95, 1.15], 1.6);
    spawnBatch('zebra', 'Zèbre', 6, -460, -262, 566, 686, [0.9, 1.05], 2.2);
    spawnBatch('elephant', 'Éléphant', 3, -452, -268, 572, 682, [0.95, 1.15], 1.3);
    spawnBatch('rhino', 'Rhinocéros Blanc', 3, -456, -266, 568, 684, [0.95, 1.12], 1.5);
    spawnBatch('hippo', 'Hippopotame', 3, -448, -274, 572, 682, [0.92, 1.1], 1.2);

    // Enclos 2 : Banquise Polaire (-222..-18, 558..696)
    spawnBatch('polar_bear', 'Ours Polaire', 4, -214, -26, 566, 686, [0.92, 1.08], 1.7);
    spawnBatch('penguin', 'Manchot', 9, -212, -28, 566, 688, [0.85, 1.12], 1.1);
    spawnBatch('seal', 'Phoque', 5, -210, -30, 568, 686, [0.85, 1.05], 1.2);
    spawnBatch('arctic_fox', 'Renard Arctique', 4, -214, -26, 566, 686, [0.9, 1.1], 2.4);

    // Enclos 3 : Canyon & Monts (18..222, 558..696)
    spawnBatch('brown_bear', 'Ours Brun', 3, 28, 212, 566, 686, [0.95, 1.12], 1.6);
    spawnBatch('wolf', 'Loup Gris', 5, 28, 212, 566, 686, [0.92, 1.08], 2.5);
    spawnBatch('deer', 'Cerf', 5, 28, 212, 566, 686, [0.92, 1.1], 2.3);
    spawnBatch('ibex', 'Bouquetin', 4, 28, 212, 566, 686, [0.9, 1.05], 2.1);
    spawnBatch('giant_panda', 'Panda Géant', 3, 30, 210, 568, 684, [0.94, 1.1], 1.35);
    spawnBatch('kangaroo', 'Kangourou Roux', 4, 30, 210, 568, 684, [0.92, 1.08], 2.6);

    // Enclos 4 : Marais Tropical (252..468, 558..696)
    spawnBatch('tiger', 'Tigre du Bengale', 3, 260, 458, 566, 686, [0.95, 1.1], 1.9);
    spawnBatch('crocodile', 'Crocodile', 5, 262, 456, 568, 684, [0.92, 1.15], 1.0);
    spawnBatch('tortoise', 'Tortue Géante', 5, 264, 456, 568, 684, [0.9, 1.18], 0.55);
    spawnBatch('gorilla', 'Gorille Dos Argenté', 3, 262, 456, 568, 684, [0.95, 1.12], 1.65);

    // Enclos 5 : Grande Volière Dôme (-456..-22, 728..814)
    spawnBatch('parrot', 'Ara Rouge', 8, -445, -34, 736, 804, [0.95, 1.15], 4.8, { flyAlt: 8.5 });
    spawnBatch('toucan', 'Toucan Toco', 6, -445, -34, 736, 804, [0.95, 1.1], 4.2, { flyAlt: 6.5 });
    spawnBatch('flamingo', 'Flamant Rose', 8, -445, -34, 736, 804, [0.92, 1.08], 1.2);
    spawnBatch('eagle', 'Aigle Royal', 3, -430, -50, 740, 800, [0.95, 1.08], 5.6, { flyAlt: 12.5 });

    // Enclos 6 : Grand Lagon Aquatique (22..456, 728..814 — bassin centré en (240, 770))
    const lagon = ZOO_WATER_POOLS[3];
    spawnBatch('dolphin', 'Grand Dauphin', 5, lagon.x - 110, lagon.x + 110, lagon.z - 24, lagon.z + 24, [0.95, 1.12], 4.6, { swimY: ZOO_POOL_WATER_Y - 0.85 });
    spawnBatch('manta_ray', 'Raie Manta', 5, lagon.x - 120, lagon.x + 120, lagon.z - 24, lagon.z + 24, [0.95, 1.15], 3.2, { swimY: ZOO_POOL_WATER_Y - 1.55 });
    spawnBatch('hammerhead_shark', 'Requin-Marteau', 3, lagon.x - 115, lagon.x + 115, lagon.z - 22, lagon.z + 22, [0.95, 1.12], 4.1, { swimY: ZOO_POOL_WATER_Y - 1.25 });
    spawnBatch('sea_turtle', 'Tortue Marine', 4, lagon.x - 110, lagon.x + 110, lagon.z - 24, lagon.z + 24, [0.9, 1.15], 2.2, { swimY: ZOO_POOL_WATER_Y - 0.95 });

    // ── Faune Sauvage Pacifique hors Bio-Zoo ──
    // Forêt Est (Cerfs, Loups pacifiques, Écureuils, Canards sur le ruisseau)
    spawnBatch('deer', 'Cerf des Bois', 9, 535, 810, -420, 420, [0.92, 1.08], 2.2);
    spawnBatch('squirrel', 'Écureuil Roux', 10, 528, 790, -400, 400, [1.0, 1.25], 2.1);
    const streamMidX = forestStreamCenterX(0);
    spawnBatch('duck', 'Canard Colvert', 6, streamMidX - 18, streamMidX + 18, -220, 220, [0.95, 1.1], 1.5, { swimY: FOREST_STREAM_WATER_Y + 0.02 });

    // Montagnes Ouest (Bouquetins & Aigles planant)
    spawnBatch('ibex', 'Bouquetin Alpin', 6, -820, -580, -340, 340, [0.92, 1.1], 1.9);
    spawnBatch('eagle', 'Aigle Alpin', 4, -830, -540, -360, 360, [1.05, 1.25], 6.4, { flyAlt: 22.0 });

    // Lac Nord (Canards autour des roseaux & Aigles côtiers)
    spawnBatch('duck', 'Canard Boréal', 8, -380, 380, -585, -530, [0.95, 1.1], 1.6, { swimY: LAKE_WATER_Y + 0.02 });
  }

  private buildTrainMesh(): void {
    const emerald = new T.MeshStandardMaterial({ color: 0x266b45, roughness: 0.42, metalness: 0.25 });
    const brass = new T.MeshStandardMaterial({ color: 0xd6ad4d, roughness: 0.3, metalness: 0.85 });
    const wood = new T.MeshStandardMaterial({ color: 0x8f6239, roughness: 0.72 });
    const wheelMat = new T.MeshStandardMaterial({ color: 0x22272b, roughness: 0.6, metalness: 0.65 });
    const headMat = new T.MeshStandardMaterial({ color: 0xfff0b8, emissive: 0xffd56e, emissiveIntensity: 2.2 });
    this.ownedMats.push(emerald, brass, wood, wheelMat, headMat);

    const makeWheelPair = (target: T.Group, zPos: number) => {
      const geo = new T.CylinderGeometry(0.32, 0.32, 0.14, 10);
      geo.rotateZ(Math.PI / 2);
      this.ownedGeos.push(geo);
      for (const sx of [-0.62, 0.62]) {
        const w = new T.Mesh(geo, wheelMat);
        w.position.set(sx, 0.32, zPos);
        target.add(w);
      }
    };

    // Locomotive + 2 wagons ouverts couverts
    const cars: { offsetZ: number; isLoco: boolean }[] = [
      { offsetZ: 3.4, isLoco: true },
      { offsetZ: 0, isLoco: false },
      { offsetZ: -3.4, isLoco: false },
    ];
    for (const c of cars) {
      const cg = new T.Group();
      cg.position.z = c.offsetZ;
      const chassis = new T.Mesh(new T.BoxGeometry(1.52, 0.26, 2.95), wheelMat);
      chassis.position.y = 0.44;
      this.ownedGeos.push(chassis.geometry);
      cg.add(chassis);
      makeWheelPair(cg, -0.85);
      makeWheelPair(cg, 0.85);

      if (c.isLoco) {
        const boiler = new T.Mesh(new T.CylinderGeometry(0.54, 0.54, 1.85, 12), emerald);
        boiler.rotation.x = Math.PI / 2;
        boiler.position.set(0, 1.1, 0.35);
        this.ownedGeos.push(boiler.geometry);
        cg.add(boiler);
        const chimney = new T.Mesh(new T.CylinderGeometry(0.18, 0.12, 0.72, 10), brass);
        chimney.position.set(0, 1.82, 0.95);
        this.ownedGeos.push(chimney.geometry);
        cg.add(chimney);
        const cab = new T.Mesh(new T.BoxGeometry(1.56, 1.48, 1.05), wood);
        cab.position.set(0, 1.28, -0.85);
        this.ownedGeos.push(cab.geometry);
        cg.add(cab);
        const lamp = new T.Mesh(new T.SphereGeometry(0.16, 8, 8), headMat);
        lamp.position.set(0, 1.18, 1.32);
        this.ownedGeos.push(lamp.geometry);
        cg.add(lamp);
      } else {
        const bench1 = new T.Mesh(new T.BoxGeometry(1.42, 0.42, 0.46), wood);
        bench1.position.set(0, 0.75, 0.65);
        const bench2 = new T.Mesh(new T.BoxGeometry(1.42, 0.42, 0.46), wood);
        bench2.position.set(0, 0.75, -0.65);
        const roof = new T.Mesh(new T.BoxGeometry(1.64, 0.14, 3.05), emerald);
        roof.position.set(0, 2.15, 0);
        this.ownedGeos.push(bench1.geometry, bench2.geometry, roof.geometry);
        cg.add(bench1, bench2, roof);
        for (const px of [-0.72, 0.72]) {
          for (const pz of [-1.25, 1.25]) {
            const post = new T.Mesh(new T.CylinderGeometry(0.04, 0.04, 1.55, 6), brass);
            post.position.set(px, 1.35, pz);
            this.ownedGeos.push(post.geometry);
            cg.add(post);
          }
        }
      }
      this.trainGroup.add(cg);
    }
    this.root.add(this.trainGroup);
  }

  get isRidingTrain(): boolean {
    return this.ridingTrain;
  }

  getDynamicColliders(): Box[] {
    return this.aviaryOpenAmount < 0.72 ? [this.aviaryCollider] : [];
  }

  private sampleTrainPose(dist: number): { x: number; z: number; yaw: number } {
    let d = ((dist % this.trainTotalLen) + this.trainTotalLen) % this.trainTotalLen;
    for (let i = 0; i < this.trainWaypoints.length; i++) {
      const segLen = this.trainSegLengths[i];
      if (d <= segLen || i === this.trainWaypoints.length - 1) {
        const a = this.trainWaypoints[i];
        const b = this.trainWaypoints[(i + 1) % this.trainWaypoints.length];
        const t = segLen > 0 ? d / segLen : 0;
        return {
          x: a.x + (b.x - a.x) * t,
          z: a.z + (b.z - a.z) * t,
          yaw: Math.atan2(b.x - a.x, b.z - a.z),
        };
      }
      d -= segLen;
    }
    return { x: 0, z: 525, yaw: Math.PI / 2 };
  }

  nearestPrompt(pos: Vec3): ZooPrompt | null {
    if (this.ridingTrain) {
      return { id: 'train-exit', kind: 'train', label: 'DESCENDRE DU TRAIN DU BIO-ZOO', x: pos.x, y: pos.y, z: pos.z };
    }

    // Train à proximité
    if (Math.hypot(this.trainGroup.position.x - pos.x, this.trainGroup.position.z - pos.z) < 6.5 && Math.abs(pos.y) < 3) {
      return {
        id: 'train-board',
        kind: 'train',
        label: 'MONTER À BORD DU PETIT TRAIN DU ZOO',
        x: this.trainGroup.position.x,
        y: 0.8,
        z: this.trainGroup.position.z,
      };
    }

    // Sas de la Grande Volière
    const gate = getBiomeLayouts().aviaryGate;
    if (Math.hypot(pos.x - gate.x, pos.z - gate.z) < 4.0 && Math.abs(pos.y) < 3) {
      return {
        id: 'aviary-gate',
        kind: 'aviary_gate',
        label: this.aviaryGateOpen ? 'REFERMER LE SAS DE LA VOLIÈRE' : 'ENTRER DANS LA GRANDE VOLIÈRE (OUVRIR)',
        x: gate.x,
        y: 0,
        z: gate.z,
      };
    }

    // Plaques pédagogiques des enclos
    for (const plaque of getBiomeLayouts().plaques) {
      if (Math.hypot(pos.x - plaque.x, pos.z - plaque.z) < 3.2 && Math.abs(pos.y - plaque.y) < 2.5) {
        return {
          id: plaque.id,
          kind: 'plaque',
          label: `LIRE LA FICHE · ${plaque.title}`,
          x: plaque.x,
          y: plaque.y,
          z: plaque.z,
          plaque,
        };
      }
    }

    return null;
  }

  toggleInteract(): boolean {
    const p = this.game.player;
    const prompt = this.nearestPrompt(p);
    if (!prompt) return false;

    if (prompt.kind === 'train') {
      this.ridingTrain = !this.ridingTrain;
      if (this.ridingTrain) {
        this.game.mouseDown = false;
        this.game.aimDown = false;
        this.game.hooks.event('notice', { text: 'Bienvenue à bord du Petit Train du Bio-Zoo ! (E pour descendre)' });
      } else {
        p.x = clamp(this.trainGroup.position.x, -BLACKOWL_HALF + 4, BLACKOWL_HALF - 4);
        p.z = clamp(this.trainGroup.position.z - 2.6, 512, BLACKOWL_HALF - 4);
        p.y = terrainHeightAt(p.x, p.z);
        this.game.grounded = true;
      }
      return true;
    }

    if (prompt.kind === 'aviary_gate') {
      this.aviaryGateOpen = !this.aviaryGateOpen;
      this.game.audio.tone(420, 0.14, 'triangle', 0.1);
      this.game.hooks.event('notice', {
        text: this.aviaryGateOpen ? 'Sas de la Grande Volière ouvert — explorez parmi les oiseaux !' : 'Sas de la Grande Volière fermé.',
      });
      return true;
    }

    if (prompt.kind === 'plaque' && prompt.plaque) {
      const pq = prompt.plaque;
      const first = !this.plaquesRead.has(pq.id);
      this.plaquesRead.add(pq.id);
      this.game.audio.tone(660, 0.1, 'sine', 0.08);
      const text = `${pq.title} (${pq.species}) · ${pq.habitat} — ${pq.description}`;
      if (first) {
        this.game.blackworld?.grantReward(25, `FICHE BIO-ZOO : ${pq.title} · ${pq.description}`);
      } else {
        this.game.hooks.event('notice', { text });
      }
      return true;
    }
    return false;
  }

  update(dt: number): void {
    const g = this.game;
    const p = g.player;
    const t = g.time;

    // 1. Animation douce du sas de la Grande Volière
    this.aviaryOpenAmount = damp(this.aviaryOpenAmount, this.aviaryGateOpen ? 1 : 0, 8, dt);
    const gate = getBiomeLayouts().aviaryGate;
    this.aviaryLeftLeaf.position.x = gate.x - 1.3 - this.aviaryOpenAmount * 2.3;
    this.aviaryRightLeaf.position.x = gate.x + 1.3 + this.aviaryOpenAmount * 2.3;
    this.aviaryCollider.solid = this.aviaryOpenAmount < 0.72;

    // 2. Petit Train du Bio-Zoo
    if (this.trainPause > 0) {
      this.trainPause -= dt;
    } else {
      const prevD = this.trainDist;
      this.trainDist = (this.trainDist + 6.4 * dt) % this.trainTotalLen;
      for (const st of this.trainStationsByDist) {
        if ((prevD < st.dist && this.trainDist >= st.dist) || (prevD > this.trainDist && st.dist === 0)) {
          this.trainPause = 4.5;
          if (this.ridingTrain) {
            g.hooks.event('notice', { text: `Arrêt en gare : ${st.name}` });
          }
          break;
        }
      }
    }
    const tp = this.sampleTrainPose(this.trainDist);
    this.trainGroup.position.set(tp.x, 0, tp.z);
    this.trainGroup.rotation.y = tp.yaw;
    this.trainGroup.visible = Math.hypot(tp.x - p.x, tp.z - p.z) < 380;

    if (this.ridingTrain) {
      p.x = tp.x;
      p.y = 0.85;
      p.z = tp.z;
      p.vx = 0;
      p.vz = 0;
      g.camera.position.set(tp.x, 2.05, tp.z);
      g.camera.rotation.order = 'YXZ';
      g.camera.rotation.set(p.pitch, p.yaw, 0);
      this.nextCommentaryDist -= 6.4 * dt;
      if (this.nextCommentaryDist <= 0) {
        this.nextCommentaryDist = 220;
        g.hooks.event('notice', { text: 'Visite guidée du Bio-Zoo : admirez Savane, Banquise, Canyon, Marais, Volière & Lagon.' });
      }
    }

    // 3. Mise à jour & LOD des animaux (cull > 220 m, mid > 72 m, full <= 72 m)
    for (const a of this.animals) {
      const distPlayer = Math.hypot(a.x - p.x, a.z - p.z);
      if (distPlayer > 225) {
        a.visual.root.visible = false;
        continue;
      }
      a.visual.root.visible = true;
      const isFull = distPlayer <= 72;
      a.visual.full.visible = isFull;
      a.visual.mid.visible = !isFull;

      // Déplacement vers objectif à l'intérieur des bornes strictes de l'enclos/habitat
      if (a.waitTime > 0 && a.visual.locomotion !== 'bird_fly' && a.visual.locomotion !== 'swim') {
        a.waitTime -= dt;
      } else {
        const dx = a.goalX - a.x;
        const dz = a.goalZ - a.z;
        const dGoal = Math.hypot(dx, dz);
        if (dGoal < 1.8) {
          a.goalX = a.minX + Math.random() * (a.maxX - a.minX);
          a.goalZ = a.minZ + Math.random() * (a.maxZ - a.minZ);
          a.waitTime = a.visual.locomotion === 'bird_fly' || a.visual.locomotion === 'swim' ? 0 : 1.5 + Math.random() * 4.5;
        } else {
          const ux = dx / dGoal;
          const uz = dz / dGoal;
          const targetYaw = Math.atan2(ux, uz);
          const diff = Math.atan2(Math.sin(targetYaw - a.yaw), Math.cos(targetYaw - a.yaw));
          a.yaw += diff * clamp(dt * 3.2, 0, 1);
          a.x = clamp(a.x + Math.sin(a.yaw) * a.speed * dt, a.minX, a.maxX);
          a.z = clamp(a.z + Math.cos(a.yaw) * a.speed * dt, a.minZ, a.maxZ);
        }
      }

      if (a.swimY !== undefined) {
        const leap = a.species === 'dolphin' ? Math.max(0, Math.sin(t * 0.9 + a.phase)) * 0.65 : 0;
        a.y = a.swimY + leap + Math.sin(t * 2.1 + a.phase) * 0.08;
      } else if (a.flyAltitude !== undefined) {
        const base = terrainHeightAt(a.x, a.z);
        a.y = base + a.flyAltitude + Math.sin(t * 1.4 + a.phase) * 1.25;
      } else {
        a.y = terrainHeightAt(a.x, a.z);
      }

      a.visual.root.position.set(a.x, a.y, a.z);
      a.visual.root.rotation.y = a.yaw;

      if (!isFull) continue;

      // Animations anatomiques articulées en LOD0
      const walking = a.waitTime <= 0 || a.visual.locomotion === 'bird_fly' || a.visual.locomotion === 'swim';
      if (walking) a.phase += dt * a.speed * 2.8;

      if (a.visual.legs.length >= 4 && a.visual.locomotion !== 'waddle') {
        const amp = walking ? (a.visual.locomotion === 'crawl' ? 0.28 : 0.42) : 0;
        a.visual.legs[0].rotation.x = Math.sin(a.phase) * amp;
        a.visual.legs[1].rotation.x = -Math.sin(a.phase) * amp;
        a.visual.legs[2].rotation.x = -Math.sin(a.phase) * amp;
        a.visual.legs[3].rotation.x = Math.sin(a.phase) * amp;
      } else if (a.visual.locomotion === 'waddle') {
        a.visual.root.rotation.z = walking ? Math.sin(a.phase * 1.6) * 0.1 : 0;
      } else if (a.visual.legs.length === 2) {
        const amp = walking ? 0.38 : 0;
        a.visual.legs[0].rotation.x = Math.sin(a.phase) * amp;
        a.visual.legs[1].rotation.x = -Math.sin(a.phase) * amp;
      }

      if (a.visual.wings.length >= 2) {
        const flapFreq = a.visual.locomotion === 'bird_fly' ? 4.8 : a.visual.locomotion === 'swim' ? 1.8 : 2.2;
        const flapAmp = a.visual.locomotion === 'bird_fly' ? 0.58 : 0.25;
        const fl = Math.sin(t * flapFreq + a.phase) * flapAmp;
        a.visual.wings[0].rotation.z = fl;
        a.visual.wings[1].rotation.z = -fl;
      }

      if (a.visual.headGroup) {
        a.visual.headGroup.rotation.x = walking ? Math.sin(a.phase * 0.5) * 0.08 : Math.sin(t * 1.2 + a.phase) * 0.14;
      }
      if (a.visual.tail) {
        a.visual.tail.rotation.y = Math.sin(t * 3.4 + a.phase) * 0.28;
      }
    }
  }

  dispose(): void {
    this.factory.dispose();
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
  }
}
