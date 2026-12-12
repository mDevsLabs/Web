/**
 * ============================================================================
 * HITBOXES LOCALES, DESTRUCTION BALISTIQUE & FAISCEAUX PHARES VÉHICULES
 * ============================================================================
 *
 * Modélise avec précision chaque vitre et optique d'un véhicule :
 *  - Pare-brise (`windshield`), lunette arrière (`rearWindow`), vitres latérales
 *    gauche/droite (`sideGlassL`/`sideGlassR`) ;
 *  - Phares avant (`headlightL`/`headlightR`), feux arrière (`taillightL`/`taillightR`)
 *    et rampe gyrophare/gyro (`lightbar`) ;
 *  - Détection OBB exacte dans le repère local du véhicule (+Z avant) ;
 *  - Traversal des balles à travers les vitres de cabine déjà brisées ;
 *  - Pool de cônes lumineux nocturnes asymétriques : seul le faisceau du
 *    phare cassé s'éteint, le phare intact continue d'éclairer la chaussée !
 */

import * as T from 'three';
import { clamp, rayBox } from '../math.ts';
import type { Box, Vec3 } from '../types.ts';
import { vehicleFootprint, type CarVariant } from './vehicle-footprint.ts';

export type VehiclePartId =
  | 'windshield'
  | 'rearWindow'
  | 'sideGlassL'
  | 'sideGlassR'
  | 'headlightL'
  | 'headlightR'
  | 'taillightL'
  | 'taillightR'
  | 'lightbar';

export type VehiclePartKind = 'glass' | 'optic' | 'beacon';

export type VehicleDamageMask = Partial<Record<VehiclePartId, boolean>>;

export interface VehicleSubHitbox {
  part: VehiclePartId;
  kind: VehiclePartKind;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
}

export interface VehicleMeshParts {
  windshield: T.Mesh[];
  rearWindow: T.Mesh[];
  sideGlassL: T.Mesh[];
  sideGlassR: T.Mesh[];
  headlightL: T.Mesh[];
  headlightR: T.Mesh[];
  taillightL: T.Mesh[];
  taillightR: T.Mesh[];
  lightbar: T.Mesh[];
  headlightMat: T.Material;
  taillightMat: T.Material;
  deadOpticMat: T.Material;
}

export interface VehiclePoseLike {
  x: number;
  y?: number;
  z: number;
  yaw: number;
  variant: CarVariant;
}

/** Clé déterministe identifiant une voiture garée par ses coordonnées arrondies. */
export function parkedCarKey(c: { x: number; z: number }): string {
  return `${Math.round(c.x * 10)}:${Math.round(c.z * 10)}`;
}

/** Retourne les zones cassables exactes dans le repère local du véhicule (+Z avant). */
export function vehicleSubHitboxes(variant: CarVariant): VehicleSubHitbox[] {
  const fp = vehicleFootprint(variant);
  const w = fp.width - 0.06;
  const len = fp.length - 0.1;

  if (variant === 'motorcycle') {
    return [
      { part: 'headlightL', kind: 'optic', x: 0, y: 0.84, z: 0.68, w: 0.34, h: 0.24, d: 0.26 },
      { part: 'windshield', kind: 'glass', x: 0, y: 0.98, z: 0.54, w: 0.36, h: 0.24, d: 0.2 },
      { part: 'taillightL', kind: 'optic', x: 0, y: 0.68, z: -0.82, w: 0.3, h: 0.2, d: 0.22 },
    ];
  }

  if (variant === 'bus') {
    return [
      { part: 'headlightL', kind: 'optic', x: -w * 0.34, y: 0.78, z: len / 2 + 0.05, w: 0.44, h: 0.24, d: 0.24 },
      { part: 'headlightR', kind: 'optic', x: w * 0.34, y: 0.78, z: len / 2 + 0.05, w: 0.44, h: 0.24, d: 0.24 },
      { part: 'taillightL', kind: 'optic', x: -w * 0.34, y: 0.88, z: -len / 2 - 0.05, w: 0.46, h: 0.26, d: 0.24 },
      { part: 'taillightR', kind: 'optic', x: w * 0.34, y: 0.88, z: -len / 2 - 0.05, w: 0.46, h: 0.26, d: 0.24 },
      { part: 'windshield', kind: 'glass', x: 0, y: 1.72, z: len / 2 + 0.02, w: w - 0.14, h: 1.25, d: 0.26 },
      { part: 'sideGlassL', kind: 'glass', x: -w / 2 - 0.02, y: 1.88, z: -0.1, w: 0.24, h: 0.96, d: len - 0.65 },
      { part: 'sideGlassR', kind: 'glass', x: w / 2 + 0.02, y: 1.88, z: -0.1, w: 0.24, h: 0.96, d: len - 0.65 },
    ];
  }

  if (variant === 'truck') {
    const cabZ = len * 0.34;
    return [
      { part: 'headlightL', kind: 'optic', x: -w * 0.3, y: 0.86, z: cabZ + 1.02, w: 0.42, h: 0.24, d: 0.24 },
      { part: 'headlightR', kind: 'optic', x: w * 0.3, y: 0.86, z: cabZ + 1.02, w: 0.42, h: 0.24, d: 0.24 },
      { part: 'taillightL', kind: 'optic', x: -w * 0.32, y: 0.8, z: -len / 2 - 0.04, w: 0.42, h: 0.24, d: 0.22 },
      { part: 'taillightR', kind: 'optic', x: w * 0.32, y: 0.8, z: -len / 2 - 0.04, w: 0.42, h: 0.24, d: 0.22 },
      { part: 'windshield', kind: 'glass', x: 0, y: 2.02, z: cabZ + 1.0, w: w * 0.86, h: 0.86, d: 0.28 },
      { part: 'sideGlassL', kind: 'glass', x: -w * 0.46, y: 2.0, z: cabZ + 0.18, w: 0.26, h: 0.72, d: 1.1 },
      { part: 'sideGlassR', kind: 'glass', x: w * 0.46, y: 2.0, z: cabZ + 0.18, w: 0.26, h: 0.72, d: 1.1 },
    ];
  }

  const isSuv = variant === 'suv';
  const isPatrol = variant === 'patrol';
  const isVan = variant === 'van';
  const isUtility = variant === 'utility';
  const isAmbulance = variant === 'ambulance';
  const isHighRoof = isVan || isUtility || isAmbulance;
  const bodyH = isAmbulance ? 1.55 : isUtility ? 1.38 : isVan ? 1.32 : isSuv ? 0.68 : 0.56;
  const cabinL = isHighRoof ? len * 0.68 : isSuv ? 2.28 : 1.78;
  const cabinH = isHighRoof ? 0.44 : isSuv ? 0.62 : 0.52;
  const deckY = 0.34 + bodyH;
  const cabinOffZ = isHighRoof ? len * 0.08 : -0.18;

  const list: VehicleSubHitbox[] = [
    { part: 'headlightL', kind: 'optic', x: -w * 0.33, y: 0.68, z: len / 2 + 0.04, w: 0.4, h: 0.22, d: 0.24 },
    { part: 'headlightR', kind: 'optic', x: w * 0.33, y: 0.68, z: len / 2 + 0.04, w: 0.4, h: 0.22, d: 0.24 },
    { part: 'taillightL', kind: 'optic', x: -w * 0.32, y: 0.7, z: -len / 2 - 0.04, w: 0.42, h: 0.22, d: 0.24 },
    { part: 'taillightR', kind: 'optic', x: w * 0.32, y: 0.7, z: -len / 2 - 0.04, w: 0.42, h: 0.22, d: 0.24 },
  ];

  if (isHighRoof) {
    list.push(
      { part: 'windshield', kind: 'glass', x: 0, y: 1.38, z: len * 0.23, w: w - 0.14, h: 0.74, d: 0.36 },
      { part: 'sideGlassL', kind: 'glass', x: -w / 2 + 0.02, y: 1.36, z: cabinOffZ, w: 0.26, h: 0.56, d: 1.08 },
      { part: 'sideGlassR', kind: 'glass', x: w / 2 - 0.02, y: 1.36, z: cabinOffZ, w: 0.26, h: 0.56, d: 1.08 }
    );
  } else {
    list.push(
      { part: 'windshield', kind: 'glass', x: 0, y: deckY + cabinH * 0.46, z: cabinOffZ + cabinL / 2 + 0.21, w: w - 0.24, h: cabinH + 0.16, d: 0.46 },
      { part: 'rearWindow', kind: 'glass', x: 0, y: deckY + cabinH * 0.46, z: cabinOffZ - cabinL / 2 - 0.17, w: w - 0.24, h: cabinH + 0.14, d: 0.42 },
      { part: 'sideGlassL', kind: 'glass', x: -(w / 2 - 0.14), y: deckY + cabinH * 0.48, z: cabinOffZ, w: 0.28, h: cabinH - 0.06, d: cabinL - 0.16 },
      { part: 'sideGlassR', kind: 'glass', x: w / 2 - 0.14, y: deckY + cabinH * 0.48, z: cabinOffZ, w: 0.28, h: cabinH - 0.06, d: cabinL - 0.16 }
    );
  }

  if (isPatrol || isAmbulance || isUtility) {
    const barY = isAmbulance ? deckY + 0.08 : isUtility ? deckY + 0.08 : deckY + cabinH + 0.07;
    const barZ = isAmbulance || isUtility ? len * 0.14 : -0.18;
    list.push({ part: 'lightbar', kind: 'beacon', x: 0, y: barY, z: barZ, w: 0.94, h: 0.22, d: 0.3 });
  }
  return list;
}

/**
 * Teste si un rayon touche une sous-zone cassable intacte (vitre ou optique) dans le repère du véhicule.
 */
export function raycastVehicleParts(
  origin: Vec3,
  dir: Vec3,
  pose: VehiclePoseLike,
  mask: VehicleDamageMask,
  maxDist = 220
): { part: VehiclePartId; kind: VehiclePartKind; dist: number; point: Vec3; localY: number } | null {
  const cos = Math.cos(pose.yaw);
  const sin = Math.sin(pose.yaw);
  const rx = origin.x - pose.x;
  const rz = origin.z - pose.z;
  const localOrigin: Vec3 = {
    x: rx * cos - rz * sin,
    y: origin.y - (pose.y ?? 0),
    z: rx * sin + rz * cos,
  };
  const localDir: Vec3 = {
    x: dir.x * cos - dir.z * sin,
    y: dir.y,
    z: dir.x * sin + dir.z * cos,
  };

  let best: { part: VehiclePartId; kind: VehiclePartKind; dist: number } | null = null;
  for (const hb of vehicleSubHitboxes(pose.variant)) {
    if (mask[hb.part]) continue;
    const box: Box = {
      x: hb.x,
      y: hb.y - hb.h / 2,
      z: hb.z,
      w: hb.w,
      h: hb.h,
      d: hb.d,
      solid: true,
    };
    const hitDist = rayBox(localOrigin, localDir, box, best ? best.dist : maxDist);
    if (hitDist !== null && hitDist >= 0 && (!best || hitDist < best.dist)) {
      best = { part: hb.part, kind: hb.kind, dist: hitDist };
    }
  }
  if (!best) return null;
  return {
    part: best.part,
    kind: best.kind,
    dist: best.dist,
    point: {
      x: origin.x + dir.x * best.dist,
      y: origin.y + dir.y * best.dist,
      z: origin.z + dir.z * best.dist,
    },
    localY: localOrigin.y + localDir.y * best.dist,
  };
}

/**
 * Indique si un rayon traverse l'habitacle d'un véhicule au niveau d'une vitre déjà brisée
 * (au-dessus de la ligne de caisse métallique), permettant à la balle de ressortir de l'autre côté.
 */
export function rayPassesThroughBrokenCabin(
  hitPoint: Vec3,
  dir: Vec3,
  pose: VehiclePoseLike,
  mask: VehicleDamageMask
): Vec3 | null {
  if (pose.variant === 'motorcycle') return null;
  const fp = vehicleFootprint(pose.variant);
  const isSuv = pose.variant === 'suv';
  const isVan = pose.variant === 'van' || pose.variant === 'utility' || pose.variant === 'ambulance';
  const bodyH = pose.variant === 'ambulance' ? 1.55 : pose.variant === 'utility' ? 1.38 : isVan ? 1.32 : isSuv ? 0.68 : 0.56;
  const deckY = 0.34 + bodyH;
  const cos = Math.cos(pose.yaw);
  const sin = Math.sin(pose.yaw);
  const rx = hitPoint.x - pose.x;
  const rz = hitPoint.z - pose.z;
  const ly = hitPoint.y - (pose.y ?? 0);
  const lx = rx * cos - rz * sin;
  const lz = rx * sin + rz * cos;

  // Uniquement dans la zone vitrée de la cabine (jamais dans le bloc moteur, capot ou portes basses)
  if (ly < deckY - 0.08 || ly > fp.height + 0.15) return null;

  const anyBrokenGlass = !!(mask.windshield || mask.rearWindow || mask.sideGlassL || mask.sideGlassR);
  if (!anyBrokenGlass) return null;

  // Vérifie si l'impact se trouve devant une façade vitrée déjà brisée
  const brokenEntry =
    (lz >= 0.45 && mask.windshield) ||
    (lz <= -0.7 && mask.rearWindow) ||
    (lx <= -0.35 && mask.sideGlassL) ||
    (lx >= 0.35 && mask.sideGlassR);
  if (!brokenEntry) return null;

  // Avance juste au-delà de l'emprise du véhicule sur ce rayon
  const span = Math.max(fp.width, fp.length) + 0.35;
  return {
    x: hitPoint.x + dir.x * span,
    y: hitPoint.y + dir.y * span,
    z: hitPoint.z + dir.z * span,
  };
}

/** Applique visuellement l'état des vitres/optiques brisés sur les maillages d'un véhicule actif. */
export function applyMeshDamageVisuals(parts: VehicleMeshParts | undefined, mask: VehicleDamageMask): void {
  if (!parts) return;
  for (const m of parts.windshield) m.visible = !mask.windshield;
  for (const m of parts.rearWindow) m.visible = !mask.rearWindow;
  for (const m of parts.sideGlassL) m.visible = !mask.sideGlassL;
  for (const m of parts.sideGlassR) m.visible = !mask.sideGlassR;
  for (const m of parts.headlightL) m.material = mask.headlightL ? parts.deadOpticMat : parts.headlightMat;
  for (const m of parts.headlightR) m.material = mask.headlightR ? parts.deadOpticMat : parts.headlightMat;
  for (const m of parts.taillightL) m.material = mask.taillightL ? parts.deadOpticMat : parts.taillightMat;
  for (const m of parts.taillightR) m.material = mask.taillightR ? parts.deadOpticMat : parts.taillightMat;
  for (const m of parts.lightbar) {
    if (!m.userData.origBeaconMat) m.userData.origBeaconMat = m.material;
    m.material = mask.lightbar ? parts.deadOpticMat : (m.userData.origBeaconMat as T.Material);
  }
}

export interface HeadlightSourceSample {
  x: number;
  y: number;
  z: number;
  yaw: number;
  halfW: number;
  halfL: number;
  motorcycle: boolean;
  headlightLBroken: boolean;
  headlightRBroken: boolean;
  priority: number;
}

interface LightRigSlot {
  group: T.Group;
  leftCone: T.Mesh;
  rightCone: T.Mesh;
  leftSpotGround: T.Mesh;
  rightSpotGround: T.Mesh;
  spot: T.SpotLight;
  spotTarget: T.Object3D;
}

const MAX_LIGHT_SLOTS = 6;

/**
 * Pool léger de faisceaux de phares nocturnes et halos au sol pour les véhicules proches :
 * lorsque le phare gauche ou droit est brisé, seul ce cône lumineux disparaît (asymétrie réelle).
 */
export class VehicleNightLightPool {
  readonly root = new T.Group();
  private readonly slots: LightRigSlot[] = [];
  private readonly coneGeo: T.ConeGeometry;
  private readonly groundHaloGeo: T.PlaneGeometry;
  private readonly coneMat: T.MeshBasicMaterial;
  private readonly haloMat: T.MeshBasicMaterial;

  constructor() {
    this.root.name = 'vehicle-headlight-beams';

    // Cône dirigé selon +Z (apex à l'optique z=0, évasé vers z=+11 m)
    this.coneGeo = new T.ConeGeometry(1.45, 11.0, 12, 1, true);
    this.coneGeo.rotateX(-Math.PI / 2);
    this.coneGeo.translate(0, 0, 5.5);

    this.groundHaloGeo = new T.PlaneGeometry(2.6, 10.5);
    this.groundHaloGeo.rotateX(-Math.PI / 2);
    this.groundHaloGeo.translate(0, 0.04, 5.8);

    this.coneMat = new T.MeshBasicMaterial({
      color: 0xfff3d4,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
    });
    this.haloMat = new T.MeshBasicMaterial({
      color: 0xffefc2,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      blending: T.AdditiveBlending,
    });

    for (let i = 0; i < MAX_LIGHT_SLOTS; i++) {
      const group = new T.Group();
      group.visible = false;
      const leftCone = new T.Mesh(this.coneGeo, this.coneMat);
      const rightCone = new T.Mesh(this.coneGeo, this.coneMat);
      const leftSpotGround = new T.Mesh(this.groundHaloGeo, this.haloMat);
      const rightSpotGround = new T.Mesh(this.groundHaloGeo, this.haloMat);
      const spot = new T.SpotLight(0xfff1cc, 0, 26, Math.PI * 0.24, 0.62, 1.35);
      const spotTarget = new T.Object3D();
      spot.target = spotTarget;
      group.add(leftCone, rightCone, leftSpotGround, rightSpotGround, spot, spotTarget);
      this.root.add(group);
      this.slots.push({ group, leftCone, rightCone, leftSpotGround, rightSpotGround, spot, spotTarget });
    }
  }

  update(eveningFactor: number, sources: readonly HeadlightSourceSample[]): void {
    const beamStrength = clamp((eveningFactor - 0.18) / 0.65, 0, 1);
    if (beamStrength <= 0.02 || sources.length === 0) {
      for (const s of this.slots) {
        s.group.visible = false;
        s.spot.intensity = 0;
      }
      return;
    }

    this.coneMat.opacity = 0.05 + beamStrength * 0.13;
    this.haloMat.opacity = 0.04 + beamStrength * 0.14;

    const picked = [...sources]
      .filter((s) => !(s.headlightLBroken && (s.motorcycle || s.headlightRBroken)))
      .sort((a, b) => a.priority - b.priority)
      .slice(0, MAX_LIGHT_SLOTS);

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const src = picked[i];
      if (!src) {
        slot.group.visible = false;
        slot.spot.intensity = 0;
        continue;
      }
      slot.group.visible = true;
      slot.group.position.set(src.x, src.y, src.z);
      slot.group.rotation.set(0, src.yaw, 0);

      const frontZ = src.motorcycle ? 0.72 : src.halfL + 0.04;
      const optX = src.motorcycle ? 0 : src.halfW * 0.66;
      const optY = src.motorcycle ? 0.84 : 0.68;

      const leftOn = !src.headlightLBroken;
      const rightOn = !src.motorcycle && !src.headlightRBroken;

      slot.leftCone.visible = leftOn;
      slot.leftSpotGround.visible = leftOn;
      slot.leftCone.position.set(-optX, optY, frontZ);
      slot.leftCone.rotation.x = 0.09;
      slot.leftSpotGround.position.set(-optX * 1.15, 0, frontZ);

      slot.rightCone.visible = rightOn;
      slot.rightSpotGround.visible = rightOn;
      slot.rightCone.position.set(optX, optY, frontZ);
      slot.rightCone.rotation.x = 0.09;
      slot.rightSpotGround.position.set(optX * 1.15, 0, frontZ);

      const intactCount = (leftOn ? 1 : 0) + (rightOn ? 1 : 0);
      const spotX = intactCount === 1 ? (leftOn ? -optX : optX) : 0;
      slot.spot.position.set(spotX, optY + 0.08, frontZ);
      slot.spotTarget.position.set(spotX * 1.4, 0.05, frontZ + 12);
      slot.spot.intensity = beamStrength * (intactCount === 2 ? 4.2 : 2.3);
      slot.spot.angle = intactCount === 2 ? Math.PI * 0.26 : Math.PI * 0.16;
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    this.coneGeo.dispose();
    this.groundHaloGeo.dispose();
    this.coneMat.dispose();
    this.haloMat.dispose();
  }
}
