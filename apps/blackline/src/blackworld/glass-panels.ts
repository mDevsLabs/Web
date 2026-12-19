/**
 * ============================================================================
 * VITRAGES & VITRINES CASSABLES EN TEMPS RÉEL (BLACKOWL & VILLA)
 * ============================================================================
 *
 * Gère l'ensemble des panneaux `window_glass` indexés sur la carte :
 *  - Rendu instancié léger (1 draw call pour toutes les vitres + fêlures + éclats) ;
 *  - Bris immédiat sur tir ou souffle d'explosion : gerbe de verre, son cristallin,
 *    pointes de verre résiduelles sur le pourtour du cadre ;
 *  - Passage immédiat du collider à `solid = false`, `passBullets = true`,
 *    `noVault = false` afin que les balles suivantes et le joueur franchissent la baie ;
 *  - Persistance intégrale des vitres cassées de la Villa du joueur jusqu'à
 *    l'appel explicite à « Ranger / Réparer la Villa » (`repairBuilding`).
 */

import * as T from 'three';
import type { Box, Prop, Vec3 } from '../types.ts';
import type { BlackowlCityData } from './city-generator.ts';
import { PLAYER_HOUSE_ID } from './player-house-layout.ts';

export type GlassState = 'intact' | 'cracked' | 'shattered';

export interface GlassPanelRecord {
  id: string;
  buildingId: string;
  isVilla: boolean;
  isArmored: boolean;
  isStorefront: boolean;
  prop: Prop;
  state: GlassState;
  hp: number;
  maxHp: number;
  index: number;
  brokenAt: number;
}

export interface GlassEffects {
  impact(pos: Vec3, body?: boolean, normal?: Vec3, metal?: boolean, materialKind?: 'stone' | 'snow' | 'metal' | 'wood' | 'water' | 'glass' | 'ceramic' | 'terracotta' | 'plastic' | 'foliage'): void;
  shatterBurst?(pos: Vec3, dir: Vec3, kind?: 'glass' | 'ceramic' | 'terracotta' | 'wood' | 'plastic'): void;
  addVillaFloorShards?(pos: Vec3, kind?: 'glass' | 'ceramic' | 'terracotta', count?: number): void;
}

export interface GlassAudio {
  shatterGlass?(distance?: number): void;
}

const ARMORED_BUILDING_ARCHETYPES = new Set(['bank_bw', 'hq_tower', 'police_hq', 'armory']);
const CITY_GLASS_RESPAWN_DELAY = 180;
const CITY_GLASS_RESPAWN_DIST = 95;
const SHARDS_PER_PANE = 4;

export class GlassPanelSystem {
  readonly root = new T.Group();
  readonly panels: GlassPanelRecord[] = [];
  private readonly byBox = new Map<Box, GlassPanelRecord>();
  private readonly glassInst: T.InstancedMesh;
  private readonly crackInst: T.InstancedMesh;
  private readonly shardInst: T.InstancedMesh;
  private readonly glassGeo: T.BoxGeometry;
  private readonly crackGeo: T.BoxGeometry;
  private readonly shardGeo: T.ConeGeometry;
  private readonly glassMat: T.MeshPhysicalMaterial;
  private readonly crackMat: T.MeshBasicMaterial;
  private readonly shardMat: T.MeshPhysicalMaterial;
  private readonly dummy = new T.Object3D();
  private readonly colorTmp = new T.Color();
  private time = 0;

  constructor(city: BlackowlCityData) {
    this.root.name = 'breakable-glass-panels';

    const armorByBuilding = new Map<string, boolean>();
    for (const b of city.buildings) {
      armorByBuilding.set(b.id, ARMORED_BUILDING_ARCHETYPES.has(b.archetype));
    }

    let idx = 0;
    for (const p of city.map.props) {
      if (p.kind !== 'window_glass') continue;
      const bId = p.buildingId ?? '';
      const isVilla = bId === PLAYER_HOUSE_ID;
      const isArmored = !isVilla && (armorByBuilding.get(bId) ?? false);
      const isStorefront = p.h >= 1.9 || (isVilla && p.z > 90 && (p.y ?? 0) < 3);
      const maxHp = isArmored ? 38 : 1;
      // Réinitialise l'état collisionnel au démarrage de la session
      p.solid = true;
      p.passBullets = false;
      p.noVault = true;
      const rec: GlassPanelRecord = {
        id: p.glassId ?? `glass-${idx}`,
        buildingId: bId,
        isVilla,
        isArmored,
        isStorefront,
        prop: p,
        state: 'intact',
        hp: maxHp,
        maxHp,
        index: idx++,
        brokenAt: -1,
      };
      this.panels.push(rec);
      this.byBox.set(p, rec);
    }

    const cap = Math.max(1, this.panels.length);
    this.glassGeo = new T.BoxGeometry(1, 1, 1);
    this.crackGeo = new T.BoxGeometry(1, 1, 1);
    this.shardGeo = new T.ConeGeometry(0.14, 0.34, 3);

    this.glassMat = new T.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.14,
      roughness: 0.06,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    this.crackMat = new T.MeshBasicMaterial({
      color: 0xf4fbff,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.shardMat = new T.MeshPhysicalMaterial({
      color: 0xbfe8fa,
      metalness: 0.18,
      roughness: 0.08,
      transparent: true,
      opacity: 0.68,
    });

    this.glassInst = new T.InstancedMesh(this.glassGeo, this.glassMat, cap);
    this.crackInst = new T.InstancedMesh(this.crackGeo, this.crackMat, cap);
    this.shardInst = new T.InstancedMesh(this.shardGeo, this.shardMat, cap * SHARDS_PER_PANE);
    this.glassInst.frustumCulled = false;
    this.crackInst.frustumCulled = false;
    this.shardInst.frustumCulled = false;

    for (const rec of this.panels) {
      this.applyPanelVisual(rec);
    }
    this.flushMatrices();
    this.root.add(this.glassInst, this.crackInst, this.shardInst);
  }

  private intactColorHex(rec: GlassPanelRecord): number {
    if (rec.state === 'cracked') return 0xeaf8ff;
    return rec.isStorefront ? 0xb5e3f2 : 0x76adc2;
  }

  private applyPanelVisual(rec: GlassPanelRecord): void {
    const p = rec.prop;
    const cy = (p.y ?? 0) + p.h / 2;

    if (rec.state === 'shattered') {
      this.dummy.position.set(p.x, cy, p.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.glassInst.setMatrixAt(rec.index, this.dummy.matrix);
      this.crackInst.setMatrixAt(rec.index, this.dummy.matrix);

      // 4 pointes de verre résiduelles accrochées sur les bords du châssis
      const alongX = p.w >= p.d;
      const span = Math.max(0.4, (alongX ? p.w : p.d) * 0.42);
      const yTop = (p.y ?? 0) + p.h - 0.12;
      const yBot = (p.y ?? 0) + 0.12;
      const placements: [number, number, number, number][] = [
        [alongX ? p.x - span : p.x, yTop, alongX ? p.z : p.z - span, Math.PI],
        [alongX ? p.x + span : p.x, yTop, alongX ? p.z : p.z + span, Math.PI * 0.92],
        [alongX ? p.x - span * 0.65 : p.x, yBot, alongX ? p.z : p.z - span * 0.65, 0.12],
        [alongX ? p.x + span * 0.65 : p.x, yBot, alongX ? p.z : p.z + span * 0.65, -0.14],
      ];
      for (let s = 0; s < SHARDS_PER_PANE; s++) {
        const [sx, sy, sz, rotZ] = placements[s];
        this.dummy.position.set(sx, sy, sz);
        this.dummy.rotation.set(alongX ? 0 : rotZ * 0.5, s * 0.7, alongX ? rotZ : 0);
        this.dummy.scale.set(0.7 + (s % 2) * 0.25, 0.72, 0.5);
        this.dummy.updateMatrix();
        this.shardInst.setMatrixAt(rec.index * SHARDS_PER_PANE + s, this.dummy.matrix);
      }
      return;
    }

    // Vitre intacte ou fêlée
    this.dummy.position.set(p.x, cy, p.z);
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.scale.set(Math.max(0.04, p.w), Math.max(0.1, p.h), Math.max(0.04, p.d));
    this.dummy.updateMatrix();
    this.glassInst.setMatrixAt(rec.index, this.dummy.matrix);
    this.glassInst.setColorAt(rec.index, this.colorTmp.setHex(this.intactColorHex(rec)));

    if (rec.state === 'cracked') {
      const alongX = p.w >= p.d;
      const diagLen = Math.min(Math.max(p.w, p.d), p.h) * 0.85;
      this.dummy.position.set(p.x, cy, p.z);
      this.dummy.rotation.set(alongX ? 0 : 0.65, 0, alongX ? 0.65 : 0);
      this.dummy.scale.set(alongX ? diagLen : 0.07, 0.032, alongX ? 0.07 : diagLen);
      this.dummy.updateMatrix();
      this.crackInst.setMatrixAt(rec.index, this.dummy.matrix);
    } else {
      this.dummy.position.set(0, -100, 0);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.crackInst.setMatrixAt(rec.index, this.dummy.matrix);
    }

    this.dummy.scale.set(0, 0, 0);
    this.dummy.updateMatrix();
    for (let s = 0; s < SHARDS_PER_PANE; s++) {
      this.shardInst.setMatrixAt(rec.index * SHARDS_PER_PANE + s, this.dummy.matrix);
    }
  }

  private flushMatrices(): void {
    this.glassInst.instanceMatrix.needsUpdate = true;
    this.crackInst.instanceMatrix.needsUpdate = true;
    this.shardInst.instanceMatrix.needsUpdate = true;
    if (this.glassInst.instanceColor) this.glassInst.instanceColor.needsUpdate = true;
  }

  getByBox(box: Box | null | undefined): GlassPanelRecord | undefined {
    return box ? this.byBox.get(box) : undefined;
  }

  get brokenCount(): number {
    let n = 0;
    for (const rec of this.panels) if (rec.state === 'shattered') n++;
    return n;
  }

  get villaBrokenCount(): number {
    let n = 0;
    for (const rec of this.panels) if (rec.isVilla && rec.state !== 'intact') n++;
    return n;
  }

  /** Applique un impact balistique (ou de souffle) sur une baie vitrée. Retourne `true` si la boîte est gérée. */
  hitBox(
    box: Box,
    hitPoint: Vec3,
    dir: Vec3,
    damage: number,
    effects?: GlassEffects,
    audio?: GlassAudio,
    playerPos?: Vec3
  ): boolean {
    const rec = this.byBox.get(box);
    if (!rec) return false;
    if (rec.state === 'shattered') return true;

    rec.hp = Math.max(0, rec.hp - Math.max(1, damage));
    const dist = playerPos ? Math.hypot(hitPoint.x - playerPos.x, hitPoint.z - playerPos.z) : 0;

    if (rec.hp > 0) {
      // Ne réapplique le visuel/matrices qu'à la transition intact→cracked
      // (une rafale ré-uploadait l'instanceMatrix complet à chaque balle).
      if (rec.state !== 'cracked') {
        rec.state = 'cracked';
        rec.brokenAt = this.time;
        this.applyPanelVisual(rec);
        this.flushMatrices();
      }
      effects?.impact(hitPoint, false, { x: -dir.x, y: -dir.y, z: -dir.z }, false, 'glass');
      audio?.shatterGlass?.(dist + 12);
      return true;
    }

    rec.state = 'shattered';
    rec.brokenAt = this.time;
    rec.prop.solid = false;
    rec.prop.passBullets = true;
    rec.prop.noVault = false;
    this.applyPanelVisual(rec);
    this.flushMatrices();

    if (effects?.shatterBurst) effects.shatterBurst(hitPoint, dir, 'glass');
    else effects?.impact(hitPoint, false, { x: -dir.x, y: -dir.y, z: -dir.z }, false, 'glass');
    if (rec.isVilla) effects?.addVillaFloorShards?.(hitPoint, 'glass', 6);
    audio?.shatterGlass?.(dist);
    return true;
  }

  /** Casse les vitres proches d'une explosion. Retourne le nombre de vitres brisées. */
  handleBlast(
    origin: Vec3,
    radius: number,
    effects?: GlassEffects,
    audio?: GlassAudio,
    playerPos?: Vec3
  ): number {
    if (radius <= 0) return 0;
    let count = 0;
    for (const rec of this.panels) {
      if (rec.state === 'shattered') continue;
      const p = rec.prop;
      const d = Math.hypot(p.x - origin.x, (p.y ?? 0) + p.h * 0.5 - origin.y, p.z - origin.z);
      if (d > radius) continue;
      const inv = 1 / Math.max(0.1, d);
      const dir = { x: (p.x - origin.x) * inv, y: 0.15, z: (p.z - origin.z) * inv };
      const pt = { x: p.x, y: (p.y ?? 0) + p.h * 0.5, z: p.z };
      this.hitBox(p, pt, dir, 120, effects, count === 0 ? audio : undefined, playerPos);
      count++;
    }
    return count;
  }

  /** Restaure intégralement toutes les vitres d'un bâtiment (ex. Villa via « Ranger / Réparer la Villa »). */
  repairBuilding(buildingId: string): number {
    let repaired = 0;
    for (const rec of this.panels) {
      if (rec.buildingId !== buildingId || rec.state === 'intact') continue;
      rec.state = 'intact';
      rec.hp = rec.maxHp;
      rec.brokenAt = -1;
      rec.prop.solid = true;
      rec.prop.passBullets = false;
      rec.prop.noVault = true;
      this.applyPanelVisual(rec);
      repaired++;
    }
    if (repaired > 0) this.flushMatrices();
    return repaired;
  }

  /** Répare lentement les vitres publiques cassées loin du joueur — JAMAIS celles de la Villa du joueur. */
  update(dt: number, playerPos?: Vec3): void {
    this.time += dt;
    if (!playerPos) return;
    let dirty = false;
    for (const rec of this.panels) {
      // Répare les vitres fissurées ET brisées loin du joueur (une vitre
      // passée à `cracked` restait fissurée indéfiniment).
      if (rec.isVilla || rec.state === 'intact' || rec.brokenAt < 0) continue;
      if (this.time - rec.brokenAt < CITY_GLASS_RESPAWN_DELAY) continue;
      if (Math.hypot(rec.prop.x - playerPos.x, rec.prop.z - playerPos.z) < CITY_GLASS_RESPAWN_DIST) continue;
      rec.state = 'intact';
      rec.hp = rec.maxHp;
      rec.brokenAt = -1;
      rec.prop.solid = true;
      rec.prop.passBullets = false;
      rec.prop.noVault = true;
      this.applyPanelVisual(rec);
      dirty = true;
    }
    if (dirty) this.flushMatrices();
  }

  dispose(): void {
    // BL-51 : restaure la collision des vitres cassées/fissurées pour ne pas corrompre la ville cachée.
    for (const rec of this.panels) {
      rec.prop.solid = true;
      rec.prop.passBullets = false;
      rec.prop.noVault = true;
    }
    this.root.removeFromParent();
    this.glassInst.dispose();
    this.crackInst.dispose();
    this.shardInst.dispose();
    this.glassGeo.dispose();
    this.crackGeo.dispose();
    this.shardGeo.dispose();
    this.glassMat.dispose();
    this.crackMat.dispose();
    this.shardMat.dispose();
    this.byBox.clear();
  }
}
