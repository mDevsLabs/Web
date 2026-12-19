/**
 * ============================================================================
 * DÉCORS URBAINS RÉACTIFS & DESTRUCTIBLES SUR IMPACT VÉHICULE (BLACKOWL)
 * ============================================================================
 *
 * Lorsqu'une voiture ou une moto percute un élément de mobilier urbain ou de
 * végétation :
 *  - Poubelles, panneaux, boîtes aux lettres, potelets, terrasses, stations
 *    vélos, bornes électriques, bancs : le décor bascule/vole sous le choc ;
 *  - Caisses, barrières, chantiers, abribus, colonnes Morris, lampadaires :
 *    éclatement en débris projetés avec gravité et rebonds ;
 *  - Arbres, buissons et jardinières : gerbe de feuilles volantes teintées
 *    selon le quartier (et écrasement des buissons/bacs à vive allure) ;
 *  - Bornes incendie : arrachage + geyser d'eau animé pendant 10 secondes !
 */

import * as T from 'three';
import { clamp } from '../math.ts';
import { nearBoxes } from '../spatial.ts';
import type { DistrictId, Prop, Vec2, Vec3 } from '../types.ts';
import { chunkCoords, type BlackowlCityData } from './city-generator.ts';

export type PropReactionKind = 'none' | 'knock' | 'break' | 'foliage' | 'hydrant';

/** Classe la réaction physique attendue pour un type de décor et une vitesse d'impact (m/s). */
export function classifyPropReaction(kind: string, impactSpeed: number): PropReactionKind {
  if (impactSpeed < 2.4) return 'none';
  if (kind === 'hydrant') return impactSpeed >= 3.0 ? 'hydrant' : 'none';
  if (kind === 'tree' || kind === 'bush' || kind === 'planter') return 'foliage';
  if (
    kind === 'bin' ||
    kind === 'sign' ||
    kind === 'bollard' ||
    kind === 'mailbox' ||
    kind === 'terrace' ||
    kind === 'bike_rack' ||
    kind === 'ev_charger'
  ) {
    return 'knock';
  }
  if (kind === 'bench') return impactSpeed >= 5.2 ? 'knock' : 'none';
  if (kind === 'crate' || kind === 'barrier' || kind === 'construction') return impactSpeed >= 4.0 ? 'break' : 'none';
  if (kind === 'bus_stop' || kind === 'billboard_column') return impactSpeed >= 8.0 ? 'break' : 'none';
  if (kind === 'lamp' || kind === 'traffic_light') return impactSpeed >= 10.5 ? 'break' : 'none';
  // Équipements de jeux et de sport : basculent sous un choc franc, se brisent à haute vitesse.
  if (kind === 'playground') return impactSpeed >= 7.5 ? 'break' : impactSpeed >= 4.5 ? 'knock' : 'none';
  if (kind === 'sports_prop') return impactSpeed >= 9.0 ? 'break' : impactSpeed >= 5.0 ? 'knock' : 'none';
  return 'none';
}

/**
 * Réaction d'un décor à un souffle d'explosion (`proximity` : 1 au centre, 0 au bord du rayon).
 * Plus indulgent qu'un choc de véhicule : un souffle brise les petits décors même à distance moyenne.
 */
export function classifyBlastReaction(kind: string, proximity: number): PropReactionKind {
  if (proximity <= 0) return 'none';
  if (kind === 'hydrant') return proximity >= 0.55 ? 'hydrant' : 'none';
  if (kind === 'tree' || kind === 'bush' || kind === 'planter') return proximity >= 0.25 ? 'foliage' : 'none';
  if (
    kind === 'bin' ||
    kind === 'sign' ||
    kind === 'bollard' ||
    kind === 'mailbox' ||
    kind === 'terrace' ||
    kind === 'bike_rack' ||
    kind === 'ev_charger' ||
    kind === 'bench'
  ) {
    return proximity >= 0.2 ? 'knock' : 'none';
  }
  if (kind === 'crate' || kind === 'barrier' || kind === 'construction') return proximity >= 0.25 ? 'break' : 'none';
  if (kind === 'bus_stop' || kind === 'billboard_column') return proximity >= 0.6 ? 'break' : 'none';
  if (kind === 'lamp' || kind === 'traffic_light') return proximity >= 0.75 ? 'break' : 'none';
  if (kind === 'playground') return proximity >= 0.5 ? 'break' : proximity >= 0.25 ? 'knock' : 'none';
  if (kind === 'sports_prop') return proximity >= 0.55 ? 'break' : proximity >= 0.3 ? 'knock' : 'none';
  return 'none';
}

/** Vitesse d'impact équivalente d'un souffle, pour réutiliser les réactions des chocs véhicule. */
export function blastEquivalentSpeed(proximity: number): number {
  return 4 + clamp(proximity, 0, 1) * 10;
}

export function districtLeafColor(district?: DistrictId): number {
  switch (district) {
    case 'sylva':
      return 0x46a84c;
    case 'foret_est':
      return 0x3b9948;
    case 'givremur':
    case 'montagnes_ouest':
      return 0xa4d6ea;
    case 'braise':
      return 0xc97b38;
    case 'port_aigue':
    case 'lac_nord':
      return 0x529b7a;
    case 'apex_chantier':
      return 0x629e64;
    case 'zoo_sud':
      return 0x69ab52;
    default:
      return 0x589648;
  }
}

/** Vitesse minimale qui déclenche la réaction voulue pour ce type de décor (voir `classifyPropReaction`). */
function minimumSpeedFor(kind: string): number {
  if (kind === 'hydrant') return 3.0;
  if (kind === 'bench') return 5.2;
  if (kind === 'crate' || kind === 'barrier' || kind === 'construction') return 4.0;
  if (kind === 'bus_stop' || kind === 'billboard_column') return 8.0;
  if (kind === 'lamp' || kind === 'traffic_light') return 10.5;
  return 2.4;
}

export interface DestructibleEffects {
  impact(
    pos: Vec3,
    blood: boolean,
    normal?: Vec3,
    spark?: boolean,
    surface?: 'metal' | 'stone' | 'wood' | 'water' | 'glass' | 'ceramic' | 'terracotta' | 'plastic' | 'foliage'
  ): void;
  puff(pos: Vec3, count?: number, spread?: number, life?: number, color?: number): void;
  leafBurst(pos: Vec3, color?: number): void;
  waterGeyser(pos: Vec3): void;
  shatterBurst?(pos: Vec3, dir: Vec3, kind?: 'glass' | 'ceramic' | 'terracotta' | 'wood' | 'plastic'): void;
}

export interface DestructibleAudio {
  vehicleImpact?(dist: number): void;
  burst?(duration?: number, freq?: number, volume?: number): void;
  shatterGlass?(dist?: number): void;
  shatterCeramic?(dist?: number): void;
  glassSpark?(dist?: number): void;
  woodSplinter?(dist?: number): void;
  waterBurst?(dist?: number): void;
}

interface FlyingDebris {
  mesh: T.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  halfH: number;
  age: number;
  life: number;
}

interface HydrantGeyser {
  pos: Vec3;
  remaining: number;
  fxTimer: number;
}

interface BrokenPropRecord {
  prop: Prop;
  chunkKey: string;
  removedFromStatic: boolean;
  brokenAt: number;
}

const MAX_DEBRIS = 48;
const PROP_RESPAWN_DELAY = 48;
const PROP_RESPAWN_DIST = 92;

export class DestructiblePropSystem {
  readonly root = new T.Group();
  private readonly debris: FlyingDebris[] = [];
  private readonly geysers: HydrantGeyser[] = [];
  private readonly broken = new Map<Prop, BrokenPropRecord>();
  private readonly propHp = new Map<Prop, number>();
  private readonly lampBroken = new Set<Prop>();
  private readonly busStopGlassBroken = new Set<Prop>();
  private readonly foliageCooldown = new Map<Prop, number>();
  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];
  private readonly boxGeo = new T.BoxGeometry(1, 1, 1);
  private readonly cylGeo = new T.CylinderGeometry(0.5, 0.5, 1, 8);
  private time = 0;
  private lastRespawnCheck = 0;

  constructor(private readonly city: BlackowlCityData) {
    this.root.name = 'destructible-props';
    this.ownedGeos.push(this.boxGeo, this.cylGeo);
  }

  private matCache = new Map<string, T.MeshStandardMaterial>();
  private getMat(color: number, metalness = 0.25, roughness = 0.7): T.MeshStandardMaterial {
    // Cache par (couleur, métal, rugosité) : un matériau neuf par débris faisait
    // croître `ownedMats` sans borne (fuite GPU en session).
    const key = `${color}:${metalness}:${roughness}`;
    let m = this.matCache.get(key);
    if (!m) {
      m = new T.MeshStandardMaterial({ color, metalness, roughness });
      this.matCache.set(key, m);
      this.ownedMats.push(m);
    }
    return m;
  }

  private spawnDebrisPiece(
    pos: Vec3,
    sx: number,
    sy: number,
    sz: number,
    color: number,
    vx: number,
    vy: number,
    vz: number,
    cylindrical = false,
    life = 7.5
  ): void {
    while (this.debris.length >= MAX_DEBRIS) {
      const oldest = this.debris.shift()!;
      this.root.remove(oldest.mesh);
    }
    const mat = this.getMat(color);
    const mesh = new T.Mesh(cylindrical ? this.cylGeo : this.boxGeo, mat);
    mesh.scale.set(sx, sy, sz);
    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.castShadow = false;
    this.root.add(mesh);
    this.debris.push({
      mesh,
      vx,
      vy,
      vz,
      rx: (Math.random() - 0.5) * 9,
      ry: (Math.random() - 0.5) * 9,
      rz: (Math.random() - 0.5) * 9,
      halfH: Math.max(0.08, Math.min(sx, sy, sz) * 0.5),
      age: 0,
      life,
    });
  }

  /**
   * Déclenche les réactions physiques sur les décors proches d'un impact véhicule.
   * Retourne le nombre d'éléments ayant réagi (pour alléger le choc sur les petits objets).
   */
  handleVehicleImpact(
    impactPos: Vec2,
    dirX: number,
    dirZ: number,
    speed: number,
    effects?: DestructibleEffects,
    audio?: DestructibleAudio,
    rebuildChunkAt?: (x: number, z: number) => void,
    only?: Prop
  ): { reacted: number; knockedSmall: boolean; reaction: PropReactionKind } {
    const len = Math.max(0.001, Math.hypot(dirX, dirZ));
    const nx = dirX / len;
    const nz = dirZ / len;
    const nearby = nearBoxes(this.city.map.props, impactPos, 3.0) as Prop[];
    let reacted = 0;
    let knockedSmall = false;
    let primaryReaction: PropReactionKind = 'none';

    for (const p of nearby) {
      if (p.solid === false || this.broken.has(p)) continue;
      if (only && p !== only) continue;
      const dist = Math.hypot(p.x - impactPos.x, p.z - impactPos.z);
      if (dist > Math.max(p.w, p.d) * 0.6 + 1.65) continue;
      const reaction = classifyPropReaction(p.kind, speed);
      if (reaction === 'none') continue;

      if (reaction === 'foliage') {
        const last = this.foliageCooldown.get(p) ?? -10;
        if (this.time - last < 0.7) continue;
        this.foliageCooldown.set(p, this.time);
        const leafCol = districtLeafColor(p.district);
        const burstY = p.kind === 'tree' ? 2.4 : 0.85;
        effects?.leafBurst({ x: p.x, y: burstY, z: p.z }, leafCol);
        effects?.puff({ x: p.x, y: 0.45, z: p.z }, 2, 0.5, 0.7, 0x6b604e);
        audio?.burst?.(0.11, 740, 0.08);
        // Un bac ou un buisson heurté à bonne vitesse se couche/casse en projetant feuilles et terre
        if ((p.kind === 'planter' || p.kind === 'bush') && speed >= 5.5) {
          this.breakProp(p, rebuildChunkAt);
          const debrisColor = p.kind === 'planter' ? 0xb56542 : leafCol;
          for (let i = 0; i < 4; i++) {
            this.spawnDebrisPiece(
              { x: p.x + (Math.random() - 0.5) * 0.4, y: 0.45, z: p.z + (Math.random() - 0.5) * 0.4 },
              0.38,
              0.28,
              0.38,
              debrisColor,
              nx * speed * (0.45 + Math.random() * 0.35) + (Math.random() - 0.5) * 3,
              2.6 + Math.random() * 2.8,
              nz * speed * (0.45 + Math.random() * 0.35) + (Math.random() - 0.5) * 3
            );
          }
          knockedSmall = true;
        }
        reacted++;
        if (primaryReaction === 'none') primaryReaction = 'foliage';
        continue;
      }

      if (reaction === 'hydrant') {
        this.breakProp(p, rebuildChunkAt);
        const pos = { x: p.x, y: 0.45, z: p.z };
        this.spawnDebrisPiece(
          pos,
          0.32,
          0.72,
          0.32,
          p.color ?? 0xc9352b,
          nx * clamp(speed * 0.8, 3, 14),
          4.5 + Math.random() * 2.5,
          nz * clamp(speed * 0.8, 3, 14),
          true
        );
        effects?.waterGeyser({ x: p.x, y: 0.15, z: p.z });
        effects?.impact(pos, false, { x: nx, y: 0.4, z: nz }, true, 'metal');
        this.geysers.push({ pos: { x: p.x, y: 0.15, z: p.z }, remaining: 10, fxTimer: 0.15 });
        audio?.burst?.(0.24, 1400, 0.16);
        reacted++;
        knockedSmall = true;
        primaryReaction = 'hydrant';
        continue;
      }

      if (reaction === 'knock') {
        this.breakProp(p, rebuildChunkAt);
        const launch = clamp(speed * 0.72, 3.2, 15);
        const color =
          p.color ??
          (p.kind === 'bench'
            ? 0x7d5d40
            : p.kind === 'mailbox'
              ? 0xe6b835
              : p.kind === 'sign'
                ? 0x2c6ca8
                : 0x454d52);
        const cylindrical = p.kind === 'bin' || p.kind === 'bollard';
        this.spawnDebrisPiece(
          { x: p.x, y: Math.max(0.45, p.h * 0.45), z: p.z },
          clamp(p.w, 0.28, 1.8),
          clamp(p.h * 0.72, 0.4, 1.6),
          clamp(p.d, 0.28, 1.2),
          color,
          nx * launch + (Math.random() - 0.5) * 2.2,
          2.8 + Math.min(4.2, speed * 0.25),
          nz * launch + (Math.random() - 0.5) * 2.2,
          cylindrical
        );
        effects?.impact({ x: p.x, y: 0.6, z: p.z }, false, { x: nx, y: 0.3, z: nz }, true, p.kind === 'bench' ? 'wood' : 'metal');
        effects?.puff({ x: p.x, y: 0.35, z: p.z }, 2, 0.45, 0.65, 0x8f8a80);
        reacted++;
        if (p.kind !== 'bench') knockedSmall = true;
        if (primaryReaction === 'none') primaryReaction = 'knock';
        continue;
      }

      if (reaction === 'break') {
        this.breakProp(p, rebuildChunkAt);
        const pieceCount = p.kind === 'crate' || p.kind === 'barrier' ? 5 : 4;
        const baseColor =
          p.color ??
          (p.kind === 'crate'
            ? 0x8b6a46
            : p.kind === 'barrier'
              ? 0xc8ccd0
              : p.kind === 'construction'
                ? 0xd98e29
                : 0x3b444a);
        for (let i = 0; i < pieceCount; i++) {
          const launch = clamp(speed * (0.45 + Math.random() * 0.45), 2.8, 14);
          this.spawnDebrisPiece(
            {
              x: p.x + (Math.random() - 0.5) * Math.min(1.4, p.w * 0.6),
              y: 0.35 + Math.random() * Math.min(1.2, p.h * 0.5),
              z: p.z + (Math.random() - 0.5) * Math.min(1.4, p.d * 0.6),
            },
            0.3 + Math.random() * 0.42,
            0.22 + Math.random() * 0.35,
            0.3 + Math.random() * 0.42,
            baseColor,
            nx * launch + (Math.random() - 0.5) * 4,
            2.4 + Math.random() * 3.8,
            nz * launch + (Math.random() - 0.5) * 4
          );
        }
        effects?.impact({ x: p.x, y: 0.75, z: p.z }, false, { x: nx, y: 0.35, z: nz }, true, p.kind === 'crate' ? 'wood' : 'stone');
        effects?.puff({ x: p.x, y: 0.5, z: p.z }, 3, 0.75, 0.9, 0x9c958a);
        reacted++;
        if (primaryReaction === 'none') primaryReaction = 'break';
      }
    }

    return { reacted, knockedSmall, reaction: primaryReaction };
  }

  /**
   * Souffle d'explosion : brise les décors dans `radius`, avec des débris projetés à l'opposé du centre.
   * Réutilise `handleVehicleImpact` avec une vitesse équivalente, puis filtre par la réaction propre aux souffles.
   * Retourne le nombre de décors ayant réagi.
   */
  handleBlast(
    origin: Vec3,
    radius: number,
    effects?: DestructibleEffects,
    audio?: DestructibleAudio,
    rebuildChunkAt?: (x: number, z: number) => void
  ): number {
    if (radius <= 0) return 0;
    const candidates = nearBoxes(this.city.map.props, origin, radius + 1.5) as Prop[];
    let reacted = 0;
    for (const p of candidates) {
      if (p.solid === false || this.broken.has(p)) continue;
      const dist = Math.hypot(p.x - origin.x, p.z - origin.z);
      const proximity = 1 - dist / radius;
      if (classifyBlastReaction(p.kind, proximity) === 'none') continue;
      const dx = p.x - origin.x,
        dz = p.z - origin.z,
        len = Math.max(0.001, Math.hypot(dx, dz));
      const speed = blastEquivalentSpeed(proximity);
      // Ne traite que ce décor (`only`) : les voisins ont leur propre proximité et leur propre seuil.
      const out = this.handleVehicleImpact(
        { x: p.x, z: p.z },
        dx / len,
        dz / len,
        Math.max(speed, minimumSpeedFor(p.kind)),
 effects,
        audio,
        rebuildChunkAt,
        p
      );
      reacted += out.reacted > 0 ? 1 : 0;
    }
    return reacted;
  }

  /**
   * Réaction réaliste d'un décor urbain à un impact de balle (feux, lampadaires, bornes, terrasses, caisses, abribus…).
   */
  handleBulletHit(
    prop: Prop,
    hitPoint: Vec3,
    dir: Vec3,
    damage: number,
    effects?: DestructibleEffects,
    audio?: DestructibleAudio,
    rebuildChunkAt?: (x: number, z: number) => void,
    onLampShattered?: (x: number, z: number) => void,
    playerPos?: Vec3
  ): boolean {
    if (prop.solid === false || this.broken.has(prop)) return false;
    const dist = playerPos ? Math.hypot(hitPoint.x - playerPos.x, hitPoint.z - playerPos.z) : 0;
    const kind = prop.kind;

    if (kind === 'tree') {
      effects?.leafBurst(hitPoint, districtLeafColor(prop.district));
      audio?.burst?.(0.08, 900, 0.05);
      return true;
    }

    if (kind === 'hydrant') {
      this.breakProp(prop, rebuildChunkAt);
      this.spawnDebrisPiece(
        { x: prop.x, y: 0.45, z: prop.z },
        0.32,
        0.72,
        0.32,
        prop.color ?? 0xc9352b,
        dir.x * 5 + (Math.random() - 0.5) * 2,
        5.2,
        dir.z * 5 + (Math.random() - 0.5) * 2,
        true
      );
      effects?.waterGeyser({ x: prop.x, y: 0.15, z: prop.z });
      effects?.impact(hitPoint, false, { x: -dir.x, y: -dir.y, z: -dir.z }, true, 'water');
      this.geysers.push({ pos: { x: prop.x, y: 0.15, z: prop.z }, remaining: 10, fxTimer: 0.15 });
      audio?.waterBurst?.(dist);
      return true;
    }

    if (kind === 'lamp') {
      if ((hitPoint.y >= 4.8 || damage >= 28) && !this.lampBroken.has(prop)) {
        const cur = (this.propHp.get(prop) ?? 32) - damage;
        if (hitPoint.y >= 4.8 || cur <= 0) {
          this.lampBroken.add(prop);
          this.propHp.delete(prop);
          if (effects?.shatterBurst) effects.shatterBurst(hitPoint, dir, 'glass');
          else effects?.impact(hitPoint, false, { x: -dir.x, y: -dir.y, z: -dir.z }, true, 'glass');
          audio?.glassSpark?.(dist);
          onLampShattered?.(prop.x, prop.z);
          return true;
        }
        this.propHp.set(prop, cur);
      }
      return true;
    }

    if (kind === 'bus_stop' && !this.busStopGlassBroken.has(prop)) {
      this.busStopGlassBroken.add(prop);
      if (effects?.shatterBurst) effects.shatterBurst(hitPoint, dir, 'glass');
      else effects?.impact(hitPoint, false, { x: -dir.x, y: -dir.y, z: -dir.z }, false, 'glass');
      audio?.shatterGlass?.(dist);
      this.propHp.set(prop, 85);
      return true;
    }

    const consumeHp = (maxHp: number): boolean => {
      const next = (this.propHp.get(prop) ?? maxHp) - damage;
      this.propHp.set(prop, next);
      return next <= 0;
    };

    if (kind === 'planter' || kind === 'bush') {
      effects?.leafBurst(hitPoint, districtLeafColor(prop.district));
      if (consumeHp(48)) {
        this.propHp.delete(prop);
        this.breakProp(prop, rebuildChunkAt);
        const col = kind === 'planter' ? 0xb56542 : districtLeafColor(prop.district);
        for (let i = 0; i < 4; i++) {
          this.spawnDebrisPiece(hitPoint, 0.34, 0.24, 0.34, col, dir.x * 4 + (Math.random() - 0.5) * 3, 2.5 + Math.random() * 2, dir.z * 4 + (Math.random() - 0.5) * 3);
        }
        if (kind === 'planter') audio?.shatterCeramic?.(dist);
      }
      return true;
    }

    if (kind === 'terrace') {
      if (effects?.shatterBurst) effects.shatterBurst({ x: prop.x, y: 0.85, z: prop.z }, dir, 'ceramic');
      audio?.shatterCeramic?.(dist);
      if (consumeHp(42)) {
        this.propHp.delete(prop);
        this.breakProp(prop, rebuildChunkAt);
        this.spawnDebrisPiece({ x: prop.x, y: 0.72, z: prop.z }, 0.9, 0.14, 0.9, 0x876242, dir.x * 5, 3.6, dir.z * 5, true);
        audio?.woodSplinter?.(dist);
      }
      return true;
    }

    if (kind === 'crate') {
      if (consumeHp(30)) {
        this.propHp.delete(prop);
        this.breakProp(prop, rebuildChunkAt);
        for (let i = 0; i < 5; i++) {
          this.spawnDebrisPiece(hitPoint, 0.36, 0.2, 0.32, prop.color ?? 0x8b6a46, dir.x * 4.5 + (Math.random() - 0.5) * 3.5, 2.8 + Math.random() * 2.4, dir.z * 4.5 + (Math.random() - 0.5) * 3.5);
        }
        if (effects?.shatterBurst) effects.shatterBurst(hitPoint, dir, 'wood');
        audio?.woodSplinter?.(dist);
      }
      return true;
    }

    if (kind === 'work_floodlight' || kind === 'street_clock') {
      if (effects?.shatterBurst) effects.shatterBurst(hitPoint, dir, 'glass');
      audio?.glassSpark?.(dist);
      if (consumeHp(36)) {
        this.propHp.delete(prop);
        this.breakProp(prop, rebuildChunkAt);
        this.spawnDebrisPiece(hitPoint, 0.38, 0.5, 0.38, prop.color ?? 0x3b444a, dir.x * 4.2, 3.2, dir.z * 4.2);
      }
      return true;
    }

    if (
      kind === 'bin' ||
      kind === 'sign' ||
      kind === 'mailbox' ||
      kind === 'bollard' ||
      kind === 'parking_meter' ||
      kind === 'ev_charger' ||
      kind === 'bike_rack' ||
      kind === 'barrier' ||
      kind === 'construction' ||
      kind === 'bus_stop' ||
      kind === 'traffic_light' ||
      kind === 'patio_brazier'
    ) {
      const hpPool = kind === 'traffic_light' || kind === 'bus_stop' || kind === 'construction' ? 88 : 42;
      if (kind === 'traffic_light' && hitPoint.y >= 4.2) {
        effects?.shatterBurst?.(hitPoint, dir, 'glass');
        audio?.glassSpark?.(dist);
      }
      if (consumeHp(hpPool)) {
        this.propHp.delete(prop);
        this.breakProp(prop, rebuildChunkAt);
        this.spawnDebrisPiece(
          { x: prop.x, y: Math.max(0.45, prop.h * 0.45), z: prop.z },
          clamp(prop.w, 0.25, 1.6),
          clamp(prop.h * 0.65, 0.35, 1.5),
          clamp(prop.d, 0.25, 1.1),
          prop.color ?? 0x454d52,
          dir.x * 5.2 + (Math.random() - 0.5) * 2.5,
          3.4,
          dir.z * 5.2 + (Math.random() - 0.5) * 2.5
        );
        if (kind === 'ev_charger' || kind === 'traffic_light') audio?.glassSpark?.(dist);
      }
      return true;
    }

    return false;
  }

  private breakProp(p: Prop, rebuildChunkAt?: (x: number, z: number) => void): void {
    p.solid = false;
    const key = chunkCoords(p.x, p.z).key;
    const content = this.city.chunks.get(key);
    let removedFromStatic = false;
    if (content) {
      const idx = content.staticProps.indexOf(p);
      if (idx >= 0) {
        content.staticProps.splice(idx, 1);
        removedFromStatic = true;
      }
    }
    this.broken.set(p, { prop: p, chunkKey: key, removedFromStatic, brokenAt: this.time });
    if (removedFromStatic) rebuildChunkAt?.(p.x, p.z);
  }

  get activeGeyserCount(): number {
    return this.geysers.length;
  }

  get brokenCount(): number {
    return this.broken.size;
  }

  update(
    dt: number,
    playerPos?: Vec3,
    effects?: DestructibleEffects,
    rebuildChunkAt?: (x: number, z: number) => void
  ): void {
    this.time += dt;

    // 1. Physique des débris projetés (gravité, rebond au sol, frottement, fondu final)
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.age += dt;
      if (d.age >= d.life) {
        this.root.remove(d.mesh);
        this.debris.splice(i, 1);
        continue;
      }
      d.vy -= 18 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      d.mesh.rotation.x += d.rx * dt;
      d.mesh.rotation.y += d.ry * dt;
      d.mesh.rotation.z += d.rz * dt;
      if (d.mesh.position.y < d.halfH) {
        d.mesh.position.y = d.halfH;
        d.vy = Math.abs(d.vy) > 1.2 ? -d.vy * 0.34 : 0;
        d.vx *= 0.72;
        d.vz *= 0.72;
        d.rx *= 0.65;
        d.ry *= 0.65;
        d.rz *= 0.65;
      }
      if (d.age > d.life - 1.2) {
        const s = clamp((d.life - d.age) / 1.2, 0.05, 1);
        d.mesh.scale.multiplyScalar(1 - (1 - s) * dt * 2.2);
      }
    }

    // 2. Geysers d'eau actifs des bornes incendie arrachées
    for (let i = this.geysers.length - 1; i >= 0; i--) {
      const g = this.geysers[i];
      g.remaining -= dt;
      g.fxTimer -= dt;
      if (g.remaining <= 0) {
        this.geysers.splice(i, 1);
        continue;
      }
      if (g.fxTimer <= 0) {
        g.fxTimer = 0.16;
        if (!playerPos || Math.hypot(g.pos.x - playerPos.x, g.pos.z - playerPos.z) < 85) {
          effects?.waterGeyser(g.pos);
        }
      }
    }

    // 3. BL-60 : réparation automatique vérifiée à 1 Hz sans spread `[...this.broken.entries()]`.
    if (playerPos && this.broken.size > 0 && this.time - this.lastRespawnCheck >= 1) {
      this.lastRespawnCheck = this.time;
      for (const [prop, rec] of this.broken) {
        if (this.time - rec.brokenAt < PROP_RESPAWN_DELAY) continue;
        if (Math.hypot(prop.x - playerPos.x, prop.z - playerPos.z) < PROP_RESPAWN_DIST) continue;
        prop.solid = true;
        // Réarme les réactions au respawn : un lampadaire/abribus brisé
        // réapparaissait solide mais ne pouvait plus jamais se briser.
        this.lampBroken.delete(prop);
        this.busStopGlassBroken.delete(prop);
        this.propHp.delete(prop);
        this.foliageCooldown.delete(prop);
        if (rec.removedFromStatic) {
          const content = this.city.chunks.get(rec.chunkKey);
          if (content && !content.staticProps.includes(prop)) {
            content.staticProps.push(prop);
            rebuildChunkAt?.(prop.x, prop.z);
          }
        }
        this.broken.delete(prop);
      }
    }
  }

  dispose(): void {
    for (const d of this.debris) this.root.remove(d.mesh);
    this.debris.length = 0;
    this.geysers.length = 0;
    for (const [prop, rec] of this.broken.entries()) {
      prop.solid = true;
      if (rec.removedFromStatic) {
        const content = this.city.chunks.get(rec.chunkKey);
        if (content && !content.staticProps.includes(prop)) content.staticProps.push(prop);
      }
    }
    this.broken.clear();
    this.propHp.clear();
    this.lampBroken.clear();
    this.busStopGlassBroken.clear();
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
  }
}
