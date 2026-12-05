/**
 * ============================================================================
 * PORTES INTERACTIVES [E] & SYSTÈMES DE SÉCURITÉ DES BÂTIMENTS (BLACKOWL)
 * ============================================================================
 *
 * - Portes fermées par défaut à l'extérieur : le joueur les ouvre et ferme
 *   manuellement avec [E] ; les PNJ les ouvrent automatiquement au passage
 *   puis elles se referment derrière eux ;
 * - Colliders dynamiques (exposés via `dynamicColliders()`) qui bloquent
 *   lorsque la porte est fermée et libèrent le passage dès qu'elle s'ouvre,
 *   sans jamais casser les tests de géométrie statique de la ville ;
 * - Systèmes de sécurité sur les bâtiments sensibles (banques, QG, police,
 *   armureries, musées, tech-stores, labos cryo, hôtels, cinémas) : portique
 *   détecteur lumineux, caméra CCTV motorisée, digicode mural et alarme si
 *   le joueur entre sous alerte élevée.
 */

import * as T from 'three';
import { clamp, damp } from '../math.ts';
import type { Box, BuildingArchetype, Vec2, Vec3 } from '../types.ts';
import type { BuildingSpec } from './buildings-data.ts';

export type DoorStyle = 'sliding_glass' | 'double_wood' | 'heavy_security' | 'swing_shop' | 'villa_glass';

export interface BuildingDoorSpec {
  id: string;
  buildingId: string;
  buildingName: string;
  archetype: BuildingArchetype;
  x: number;
  /** Hauteur de plancher de la porte (0 au RDC, 3.6 pour le balcon de la villa). */
  y?: number;
  z: number;
  width: number;
  height: number;
  style: DoorStyle;
  hasSecurityArch: boolean;
  hasCamera: boolean;
  hasKeypad: boolean;
}

export const SECURE_ARCHETYPES: ReadonlySet<BuildingArchetype> = new Set([
  'bank_bw',
  'hq_tower',
  'police_hq',
  'armory',
  'museum_library',
  'tech_store',
  'cryo_lab',
  'hotel',
  'cinema',
  'town_hall',
  'library',
]);

const DOORLESS_ARCHETYPES: ReadonlySet<BuildingArchetype> = new Set([
  'gas_station',
  'construction',
  'skyscraper',
  'player_house',
]);

const SLIDING_GLASS_ARCHETYPES: ReadonlySet<BuildingArchetype> = new Set([
  'shop',
  'tech_store',
  'clinic',
  'pharmacy',
  'metro_station',
  'office',
  'cinema',
  'arcade_club',
  'greenhouse',
  'cryo_lab',
  'zoo_pavilion',
  'lake_boathouse',
  'supermarket',
  'auto_garage',
  'library',
]);

const HEAVY_SECURITY_ARCHETYPES: ReadonlySet<BuildingArchetype> = new Set([
  'bank_bw',
  'hq_tower',
  'police_hq',
  'armory',
]);

function doorStyleFor(archetype: BuildingArchetype): DoorStyle {
  if (HEAVY_SECURITY_ARCHETYPES.has(archetype)) return 'heavy_security';
  if (SLIDING_GLASS_ARCHETYPES.has(archetype)) return 'sliding_glass';
  if (
    archetype === 'hotel' ||
    archetype === 'residential' ||
    archetype === 'museum_library' ||
    archetype === 'ranger_station' ||
    archetype === 'mountain_chalet' ||
    archetype === 'observation_tower' ||
    archetype === 'town_hall' ||
    archetype === 'library'
  ) {
    return 'double_wood';
  }
  return 'swing_shop';
}

/** Construit la liste déterministe des portes et dispositifs de sécurité de tous les bâtiments visitables. */
export function buildBuildingDoorSpecs(buildings: readonly BuildingSpec[]): BuildingDoorSpec[] {
  const specs: BuildingDoorSpec[] = [];
  for (const b of buildings) {
    if (!b.enterable) continue;
    if (b.archetype === 'player_house') {
      // Porte d'entrée principale de la villa (vitrage transparent + montants bois)
      specs.push({
        id: `door-${b.id}`,
        buildingId: b.id,
        buildingName: b.name,
        archetype: b.archetype,
        x: 87.5,
        y: 0.08,
        z: 91.86,
        width: 2.26,
        height: 2.74,
        style: 'villa_glass',
        hasSecurityArch: false,
        hasCamera: false,
        hasKeypad: false,
      });
      // Porte-fenêtre vitrée donnant sur le balcon du 1er étage
      specs.push({
        id: `door-${b.id}-balcon`,
        buildingId: b.id,
        buildingName: 'Balcon Villa',
        archetype: b.archetype,
        x: 87.5,
        y: 3.6,
        z: 91.86,
        width: 2.12,
        height: 2.48,
        style: 'villa_glass',
        hasSecurityArch: false,
        hasCamera: false,
        hasKeypad: false,
      });
      continue;
    }
    if (DOORLESS_ARCHETYPES.has(b.archetype)) continue;
    const width = Math.min(3.15, Math.max(2.35, b.w * 0.24));
    const secure = SECURE_ARCHETYPES.has(b.archetype);
    specs.push({
      id: `door-${b.id}`,
      buildingId: b.id,
      buildingName: b.name,
      archetype: b.archetype,
      x: b.x,
      y: b.baseY ? b.baseY + 0.04 : undefined,
      z: b.z + b.d / 2,
      width,
      height: 2.75,
      style: doorStyleFor(b.archetype),
      hasSecurityArch: secure,
      hasCamera: secure || b.archetype === 'shop' || b.archetype === 'arcade_club' || b.archetype === 'warehouse',
      hasKeypad: secure,
    });
  }
  return specs;
}

export interface DoorPromptInfo {
  id: string;
  buildingId: string;
  buildingName: string;
  x: number;
  y: number;
  z: number;
  open: boolean;
  hasSecurity: boolean;
}

interface DoorVisualRig {
  group: T.Group;
  leftLeaf: T.Object3D;
  rightLeaf: T.Object3D;
  glassMeshes: T.Mesh[];
  ledMat?: T.MeshStandardMaterial;
  camHead?: T.Object3D;
}

interface ManagedDoor {
  spec: BuildingDoorSpec;
  box: Box;
  openAmount: number;
  manualOpen: boolean;
  npcHoldUntil: number;
  alarmUntil: number;
  alarmCooldownUntil: number;
  glassBroken: boolean;
  hasBreakableGlass: boolean;
  phase: number;
  rig: DoorVisualRig | null;
}

export interface DoorSecurityEvent {
  buildingId: string;
  buildingName: string;
  pos: Vec3;
}

/**
 * Gère les portes interactives 3D, leurs colliders dynamiques et les systèmes
 * de sécurité (portiques détecteurs, caméras CCTV motorisées, digicodes).
 */
export class BuildingDoorSystem {
  readonly root = new T.Group();
  readonly specs: readonly BuildingDoorSpec[];
  private readonly doors: ManagedDoor[] = [];
  private readonly colliders: Box[] = [];
  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];

  private readonly frameMat: T.MeshStandardMaterial;
  private readonly glassMat: T.MeshPhysicalMaterial;
  private readonly woodMat: T.MeshStandardMaterial;
  private readonly securitySteelMat: T.MeshStandardMaterial;
  private readonly brassMat: T.MeshStandardMaterial;
  private readonly keypadMat: T.MeshStandardMaterial;
  private readonly camRedMat: T.MeshStandardMaterial;
  private time = 0;

  constructor(buildings: readonly BuildingSpec[]) {
    this.root.name = 'building-doors';
    this.specs = buildBuildingDoorSpecs(buildings);

    this.frameMat = new T.MeshStandardMaterial({ color: 0x252c31, roughness: 0.42, metalness: 0.65 });
    this.glassMat = new T.MeshPhysicalMaterial({
      color: 0xbfe6f8,
      roughness: 0.1,
      metalness: 0.1,
      transparent: true,
      opacity: 0.42,
    });
    this.woodMat = new T.MeshStandardMaterial({ color: 0x6f4a2e, roughness: 0.64, metalness: 0.08 });
    this.securitySteelMat = new T.MeshStandardMaterial({ color: 0x2e3942, roughness: 0.36, metalness: 0.78 });
    this.brassMat = new T.MeshStandardMaterial({ color: 0xd9b35c, roughness: 0.3, metalness: 0.8 });
    this.keypadMat = new T.MeshStandardMaterial({
      color: 0x45e8a8,
      emissive: 0x2fd694,
      emissiveIntensity: 1.8,
      roughness: 0.3,
    });
    this.camRedMat = new T.MeshStandardMaterial({
      color: 0xff3b30,
      emissive: 0xff2a20,
      emissiveIntensity: 2.8,
      roughness: 0.2,
    });
    this.ownedMats.push(
      this.frameMat,
      this.glassMat,
      this.woodMat,
      this.securitySteelMat,
      this.brassMat,
      this.keypadMat,
      this.camRedMat
    );

    this.specs.forEach((spec, idx) => {
      const hasBreakableGlass = spec.style === 'sliding_glass' || spec.style === 'villa_glass';
      const box: Box = {
        kind: 'door',
        x: spec.x,
        z: spec.z,
        w: spec.width - 0.12,
        d: 0.28,
        h: spec.height,
        y: spec.y ?? 0,
        solid: true,
        noVault: true,
        passBullets: false,
      };
      this.colliders.push(box);
      this.doors.push({
        spec,
        box,
        openAmount: 0,
        manualOpen: false,
        npcHoldUntil: -1,
        alarmUntil: -1,
        alarmCooldownUntil: -1,
        glassBroken: false,
        hasBreakableGlass,
        phase: idx * 0.9,
        rig: null,
      });
    });
  }

  /** Boîtes de collision dynamiques des portes (seules les portes fermées bloquent). */
  getColliders(): Box[] {
    return this.colliders;
  }

  /** Porte la plus proche dans le rayon d'interaction [E] (y compris à l'étage de la villa). */
  nearestDoor(pos: Vec3, maxDist = 2.55): DoorPromptInfo | null {
    let best: ManagedDoor | null = null;
    let bestD = maxDist;
    for (const d of this.doors) {
      const doorY = d.spec.y ?? 0;
      if (Math.abs(pos.y - doorY) > 2.05) continue;
      const dist = Math.hypot(pos.x - d.spec.x, pos.z - d.spec.z);
      if (dist < bestD) {
        bestD = dist;
        best = d;
      }
    }
    if (!best) return null;
    return {
      id: best.spec.id,
      buildingId: best.spec.buildingId,
      buildingName: best.spec.buildingName,
      x: best.spec.x,
      y: best.spec.y ?? 0,
      z: best.spec.z,
      open: best.manualOpen || best.openAmount > 0.55,
      hasSecurity: best.spec.hasSecurityArch,
    };
  }

  /** Ouvre ou ferme manuellement une porte avec la touche [E]. */
  toggleDoor(doorId: string): { open: boolean; buildingName: string } | null {
    const d = this.doors.find((item) => item.spec.id === doorId);
    if (!d) return null;
    const currentlyOpen = d.manualOpen || d.openAmount > 0.55;
    d.manualOpen = !currentlyOpen;
    if (!d.manualOpen) d.npcHoldUntil = -1;
    return { open: d.manualOpen, buildingName: d.spec.buildingName };
  }

  /** État d'ouverture courant (0..1) pour tests ou inspection. */
  getDoorOpenAmount(doorId: string): number {
    return this.doors.find((d) => d.spec.id === doorId)?.openAmount ?? 0;
  }

  private createRig(d: ManagedDoor): DoorVisualRig {
    const { spec } = d;
    const group = new T.Group();
    group.position.set(spec.x, spec.y ?? 0, spec.z);

    const makeBox = (w: number, h: number, dp: number, mat: T.Material) => {
      const geo = new T.BoxGeometry(w, h, dp);
      this.ownedGeos.push(geo);
      return new T.Mesh(geo, mat);
    };

    const leafW = spec.width / 2 - 0.04;
    const leafH = spec.height - 0.08;
    const isSliding = spec.style === 'sliding_glass' || spec.style === 'heavy_security';
    const glassMeshes: T.Mesh[] = [];

    const buildLeaf = (side: -1 | 1): T.Group => {
      const pivot = new T.Group();
      const body = new T.Group();
      const offsetX = isSliding ? 0 : -side * (leafW / 2);

      if (spec.style === 'sliding_glass') {
        const glass = makeBox(leafW - 0.14, leafH - 0.18, 0.05, this.glassMat);
        glass.position.set(offsetX, leafH / 2 + 0.04, 0);
        glass.visible = !d.glassBroken;
        glassMeshes.push(glass);
        const topBar = makeBox(leafW, 0.1, 0.09, this.frameMat);
        topBar.position.set(offsetX, leafH, 0);
        const botBar = makeBox(leafW, 0.14, 0.09, this.frameMat);
        botBar.position.set(offsetX, 0.08, 0);
        const innerStile = makeBox(0.08, leafH, 0.09, this.frameMat);
        innerStile.position.set(offsetX - side * (leafW / 2 - 0.04), leafH / 2 + 0.04, 0);
        const handle = makeBox(0.04, 0.56, 0.14, this.brassMat);
        handle.position.set(offsetX - side * (leafW / 2 - 0.16), 1.15, 0);
        body.add(glass, topBar, botBar, innerStile, handle);
      } else if (spec.style === 'heavy_security') {
        const panel = makeBox(leafW, leafH, 0.12, this.securitySteelMat);
        panel.position.set(offsetX, leafH / 2 + 0.04, 0);
        const viewport = makeBox(leafW * 0.55, 0.58, 0.14, this.glassMat);
        viewport.position.set(offsetX, 1.72, 0);
        const bar = makeBox(leafW * 0.78, 0.08, 0.16, this.brassMat);
        bar.position.set(offsetX, 1.12, 0);
        body.add(panel, viewport, bar);
      } else if (spec.style === 'villa_glass') {
        // Double battant architectural vitré très lisible avec soubassement fin et traverse centrale
        const kickH = 0.26;
        const kick = makeBox(leafW, kickH, 0.08, this.frameMat);
        kick.position.set(offsetX, kickH / 2 + 0.02, 0);
        const topRail = makeBox(leafW, 0.09, 0.08, this.frameMat);
        topRail.position.set(offsetX, leafH - 0.025, 0);
        const outerStile = makeBox(0.065, leafH, 0.08, this.frameMat);
        outerStile.position.set(offsetX + side * (leafW / 2 - 0.032), leafH / 2 + 0.02, 0);
        const innerStile = makeBox(0.065, leafH, 0.08, this.frameMat);
        innerStile.position.set(offsetX - side * (leafW / 2 - 0.032), leafH / 2 + 0.02, 0);
        const glassH = Math.max(0.5, leafH - kickH - 0.12);
        const glass = makeBox(Math.max(0.25, leafW - 0.13), glassH, 0.03, this.glassMat);
        glass.position.set(offsetX, kickH + 0.02 + glassH / 2, 0);
        glass.visible = !d.glassBroken;
        glassMeshes.push(glass);
        const muntin = makeBox(Math.max(0.25, leafW - 0.13), 0.035, 0.045, this.frameMat);
        muntin.position.set(offsetX, 1.52, 0);
        const handle = makeBox(0.04, 0.68, 0.14, this.brassMat);
        handle.position.set(offsetX - side * (leafW / 2 - 0.15), 1.12, 0);
        body.add(kick, topRail, outerStile, innerStile, glass, muntin, handle);
      } else {
        const panelMat = spec.style === 'double_wood' ? this.woodMat : this.frameMat;
        const panel = makeBox(leafW, leafH, 0.09, panelMat);
        panel.position.set(offsetX, leafH / 2 + 0.04, 0);
        const win = makeBox(leafW * 0.64, leafH * 0.48, 0.11, this.glassMat);
        win.position.set(offsetX, 1.68, 0);
        const handle = makeBox(0.04, 0.34, 0.14, this.brassMat);
        handle.position.set(offsetX - side * (leafW / 2 - 0.14), 1.1, 0);
        body.add(panel, win, handle);
      }

      pivot.add(body);
      if (isSliding) {
        pivot.position.set(side * (leafW / 2 + 0.02), 0, 0);
      } else {
        pivot.position.set(side * (spec.width / 2 - 0.02), 0, 0);
      }
      return pivot;
    };

    const leftLeaf = buildLeaf(-1);
    const rightLeaf = buildLeaf(1);
    group.add(leftLeaf, rightLeaf);

    // Rail supérieur de porte / détecteur
    const rail = makeBox(spec.width + 0.24, 0.16, 0.22, this.frameMat);
    rail.position.set(0, spec.height + 0.08, 0.04);
    group.add(rail);

    let ledMat: T.MeshStandardMaterial | undefined;
    if (spec.hasSecurityArch) {
      ledMat = new T.MeshStandardMaterial({
        color: 0x38e896,
        emissive: 0x26d680,
        emissiveIntensity: 2.2,
        roughness: 0.25,
      });
      this.ownedMats.push(ledMat);
      // Portique de sécurité biométrique / détecteur juste à l'intérieur (z = -1.55)
      const archZ = -1.55;
      const halfSpan = Math.max(1.15, spec.width * 0.44);
      for (const side of [-1, 1]) {
        const post = makeBox(0.22, 2.38, 0.42, this.securitySteelMat);
        post.position.set(side * halfSpan, 1.19, archZ);
        const strip = makeBox(0.05, 1.9, 0.06, ledMat);
        strip.position.set(side * (halfSpan - 0.11), 1.22, archZ + 0.2);
        group.add(post, strip);
      }
      const header = makeBox(halfSpan * 2 + 0.24, 0.24, 0.46, this.securitySteelMat);
      header.position.set(0, 2.46, archZ);
      const topLed = makeBox(halfSpan * 1.6, 0.07, 0.06, ledMat);
      topLed.position.set(0, 2.46, archZ + 0.24);
      group.add(header, topLed);
    }

    if (spec.hasKeypad) {
      const padBase = makeBox(0.2, 0.3, 0.07, this.frameMat);
      padBase.position.set(spec.width / 2 + 0.28, 1.36, 0.16);
      const padLed = makeBox(0.12, 0.14, 0.03, this.keypadMat);
      padLed.position.set(spec.width / 2 + 0.28, 1.4, 0.2);
      group.add(padBase, padLed);
    }

    let camHead: T.Object3D | undefined;
    if (spec.hasCamera) {
      const mount = makeBox(0.08, 0.08, 0.28, this.frameMat);
      mount.position.set(spec.width / 2 + 0.26, spec.height + 0.34, 0.22);
      const head = new T.Group();
      head.position.set(spec.width / 2 + 0.26, spec.height + 0.26, 0.34);
      const camBody = makeBox(0.16, 0.14, 0.32, this.securitySteelMat);
      camBody.rotation.x = 0.28;
      const lens = makeBox(0.08, 0.08, 0.06, this.glassMat);
      lens.position.set(0, -0.04, 0.16);
      const recLed = makeBox(0.035, 0.035, 0.035, this.camRedMat);
      recLed.position.set(0.05, 0.04, 0.15);
      head.add(camBody, lens, recLed);
      group.add(mount, head);
      camHead = head;
    }

    this.root.add(group);
    return { group, leftLeaf, rightLeaf, glassMeshes, ledMat, camHead };
  }

  /** Casse les panneaux vitrés d'une porte vitrée touchée par une balle ou un souffle. */
  shatterDoorByBox(
    box: Box | null | undefined,
    hitPoint: Vec3,
    dir: Vec3,
    effects?: { shatterBurst?(pos: Vec3, dir: Vec3, kind?: 'glass'): void; addVillaFloorShards?(pos: Vec3, kind?: 'glass', count?: number): void },
    audio?: { shatterGlass?(d?: number): void },
    playerPos?: Vec3
  ): boolean {
    if (!box) return false;
    const d = this.doors.find((item) => item.box === box);
    if (!d || !d.hasBreakableGlass) return false;
    if (d.glassBroken) return true;
    d.glassBroken = true;
    d.box.passBullets = true;
    if (d.rig) {
      for (const gm of d.rig.glassMeshes) gm.visible = false;
    }
    const dist = playerPos ? Math.hypot(hitPoint.x - playerPos.x, hitPoint.z - playerPos.z) : 0;
    effects?.shatterBurst?.(hitPoint, dir, 'glass');
    if (d.spec.style === 'villa_glass') effects?.addVillaFloorShards?.(hitPoint, 'glass', 5);
    audio?.shatterGlass?.(dist);
    return true;
  }

  /** Répare le vitrage des portes d'un bâtiment (ex. Villa du joueur). */
  repairBuildingDoors(buildingId: string): number {
    let fixed = 0;
    for (const d of this.doors) {
      if (d.spec.buildingId !== buildingId || !d.glassBroken) continue;
      d.glassBroken = false;
      d.box.passBullets = false;
      if (d.rig) {
        for (const gm of d.rig.glassMeshes) gm.visible = true;
      }
      fixed++;
    }
    return fixed;
  }

  update(
    dt: number,
    playerPos?: Vec3,
    npcPositions?: readonly Vec2[],
    alertScore = 0,
    onAlarm?: (ev: DoorSecurityEvent) => void
  ): void {
    this.time += dt;
    const focusX = playerPos?.x ?? 0;
    const focusZ = playerPos?.z ?? 0;

    for (const d of this.doors) {
      const distPlayer = Math.hypot(focusX - d.spec.x, focusZ - d.spec.z);

      // Détection de passage PNJ : les portes s'ouvrent automatiquement à leur approche et se referment après
      if (npcPositions && distPlayer < 95 && (d.spec.y ?? 0) < 2.0) {
        for (const np of npcPositions) {
          if (Math.abs(np.x - d.spec.x) < 2.2 && Math.abs(np.z - d.spec.z) < 2.2) {
            d.npcHoldUntil = Math.max(d.npcHoldUntil, this.time + 2.1);
            break;
          }
        }
      }

      const wantOpen = d.manualOpen || this.time < d.npcHoldUntil;
      const target = wantOpen ? 1 : 0;
      d.openAmount = damp(d.openAmount, target, 6.5, dt);
      if (Math.abs(d.openAmount - target) < 0.005) d.openAmount = target;

      // Collider actif uniquement quand la porte est fermée (< 55 % d'ouverture)
      d.box.solid = d.openAmount < 0.55;

      // Portique de sécurité : alarme si le joueur franchit l'arche sous alerte élevée
      if (
        d.spec.hasSecurityArch &&
        playerPos &&
        d.openAmount >= 0.45 &&
        Math.abs(playerPos.x - d.spec.x) < d.spec.width * 0.48 &&
        Math.abs(playerPos.z - (d.spec.z - 1.55)) < 1.15 &&
        playerPos.y < 2.2 &&
        alertScore >= 3.0 &&
        this.time >= d.alarmCooldownUntil
      ) {
        d.alarmUntil = this.time + 6.5;
        d.alarmCooldownUntil = this.time + 16;
        onAlarm?.({
          buildingId: d.spec.buildingId,
          buildingName: d.spec.buildingName,
          pos: { x: d.spec.x, y: 1.5, z: d.spec.z - 1.5 },
        });
      }

      // Instanciation paresseuse des meshes 3D uniquement à proximité (< 78 m)
      if (distPlayer < 78) {
        if (!d.rig) d.rig = this.createRig(d);
        d.rig.group.visible = true;
        const leafW = d.spec.width / 2 - 0.04;
        const isSliding = d.spec.style === 'sliding_glass' || d.spec.style === 'heavy_security';
        if (isSliding) {
          const slide = d.openAmount * (leafW * 0.88);
          d.rig.leftLeaf.position.x = -(leafW / 2 + 0.02) - slide;
          d.rig.rightLeaf.position.x = leafW / 2 + 0.02 + slide;
        } else {
          const swing = clamp(d.openAmount, 0, 1) * 1.42;
          d.rig.leftLeaf.rotation.y = swing;
          d.rig.rightLeaf.rotation.y = -swing;
        }
        if (d.rig.camHead) {
          d.rig.camHead.rotation.y = Math.sin(this.time * 0.72 + d.phase) * 0.56;
        }
        if (d.rig.ledMat) {
          const alarming = this.time < d.alarmUntil;
          if (alarming) {
            const flash = Math.sin(this.time * 18) > 0;
            d.rig.ledMat.color.setHex(0xff3b30);
            d.rig.ledMat.emissive.setHex(0xff251a);
            d.rig.ledMat.emissiveIntensity = flash ? 4.4 : 0.6;
          } else {
            d.rig.ledMat.color.setHex(0x38e896);
            d.rig.ledMat.emissive.setHex(0x26d680);
            d.rig.ledMat.emissiveIntensity = d.openAmount > 0.5 ? 2.6 : 1.5;
          }
        }
      } else if (d.rig) {
        d.rig.group.visible = false;
      }
    }
  }

  dispose(): void {
    for (const d of this.doors) {
      if (d.rig) this.root.remove(d.rig.group);
      d.rig = null;
    }
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
  }
}
