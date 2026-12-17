/**
 * ============================================================================
 * TRAFIC ROUTIER ANIMÉ PHYSIQUE — MOTOS, BUS, CAMIONS & VOITURES (BLACKOWL)
 * ============================================================================
 *
 * Flotte mixte de 26 véhicules multi-pièces (berlines, SUV, patrouilles,
 * motos avec pilote, bus urbains, camions porteurs/citernes, ambulances &
 * utilitaires) circulant sur les grands axes de Blackowl :
 *  - Colliders physiques temps réel (`getColliders()`) solidaires du châssis ;
 *  - Régulation de distance entre véhicules sur chaque voie (zéro chevauchement) ;
 *  - Anticipation, klaxon et freinage d'urgence devant joueur et PNJ ;
 *  - Résolution de choc physique (expulsion hors carrosserie + dégâts).
 */

import * as T from 'three';
import { circleBlocked, clamp } from '../math.ts';
import type { Box, Vec3 } from '../types.ts';
import { PRELAID_ROUNDABOUTS, vehicleFootprint, type CarVariant } from './city-layout.ts';
import type { ActiveCrossingBlock } from './tram-controller.ts';
import { obbGap } from './vehicle-physics.ts';
import type { StreetMaterials } from './street-props.ts';
import type { PersonalVehicleModelId } from './vehicle-catalog.ts';
import {
  applyMeshDamageVisuals,
  type HeadlightSourceSample,
  type VehicleDamageMask,
  type VehicleMeshParts,
} from './vehicle-destructibles.ts';
import { buildDetailedVehicleDriverMesh } from './vehicle-occupant-mesh.ts';

import { TRAFFIC_COLORS, buildTrafficVehicleMesh } from './road-traffic-meshes.ts';
export { buildTrafficVehicleMesh };
export interface TrafficActorRef {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  alive: boolean;
  player: boolean;
  crouch?: boolean;
}

export interface TrafficCallbacks {
  player?: TrafficActorRef;
  actors?: readonly TrafficActorRef[];
  staticProps?: Box[];
  onHorn?: (distance: number, heavy: boolean) => void;
  onImpact?: (actor: TrafficActorRef, damage: number, pushX: number, pushZ: number, distance: number) => void;
  /** Accident provoqué par un véhicule PNJ (accrochage PNJ-PNJ ou embardée dans un décor). */
  onAccident?: (kind: 'vehicle' | 'decor', pos: Vec3, dirX: number, dirZ: number, speed: number) => void;
  /** Fumée légère émise par le capot d'un véhicule PNJ accidenté à l'arrêt. */
  onAccidentSmoke?: (pos: Vec3) => void;
  /** Points (avec rayon optionnel) que le trafic évite sans les pousser (bus 12 m, tramways, véhicules du joueur). */
  obstacles?: readonly { x: number; y: number; z: number; radius?: number }[];
  /** Croisements tramway actuellement actifs (feux R24 clignotants : les voitures s'arrêtent avant les rails). */
  tramCrossings?: readonly ActiveCrossingBlock[];
}

/** Pièces animables d'un véhicule (partagées entre trafic et véhicules conduits). */
export interface DrivableMesh {
  group: T.Group;
  wheels: T.Object3D[];
  /** Roues avant directrices (pivotent visuellement avec le braquage). */
  frontWheels?: T.Object3D[];
  brakeMat: T.MeshStandardMaterial;
  blueBeacon?: T.MeshStandardMaterial;
  redBeacon?: T.MeshStandardMaterial;
  amberBeacon?: T.MeshStandardMaterial;
  /** Feux de détresse / clignotants ambre (accidents & pannes). */
  hazardMat?: T.MeshStandardMaterial;
  /** Pilote de la moto : masqué dès que la moto est vide / garée / abandonnée. */
  riderGroup?: T.Group;
  /** Conducteur PNJ assis dans l'habitacle : masqué si conduit par le joueur ou garé vide. */
  driverGroup?: T.Group;
  /** Béquille latérale de la moto : dépliée à l'arrêt, repliée en conduite. */
  kickstandGroup?: T.Group;
  /** Pièces vitrées & optiques cassables individuellement. */
  parts?: VehicleMeshParts;
}

/** Véhicule du trafic réquisitionné par le joueur. */
export interface RequisitionedCar {
  mesh: DrivableMesh;
  variant: CarVariant;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  box: Box;
  damageMask?: VehicleDamageMask;
}

interface TrafficCar {
  variant: CarVariant;
  halfW: number;
  halfL: number;
  height: number;
  group: T.Group;
  wheels: T.Object3D[];
  frontWheels?: T.Object3D[];
  brakeMesh: T.Mesh;
  brakeMat: T.MeshStandardMaterial;
  blueBeacon?: T.MeshStandardMaterial;
  redBeacon?: T.MeshStandardMaterial;
  amberBeacon?: T.MeshStandardMaterial;
  hazardMat?: T.MeshStandardMaterial;
  riderGroup?: T.Group;
  driverGroup?: T.Group;
  kickstandGroup?: T.Group;
  parts?: VehicleMeshParts;
  damageMask: VehicleDamageMask;
  axis: 'x' | 'z';
  laneOffset: number;
  roadCoord: number;
  dir: 1 | -1;
  pos: number;
  minBound: number;
  maxBound: number;
  cruiseSpeed: number;
  speed: number;
  phase: number;
  hornCooldown: number;
  impactCooldowns: Map<number, number>;
  /** Temps restant (s) à l'arrêt avec feux de détresse après un accident PNJ. */
  accidentTimer: number;
  accidentSmokeTimer: number;
  /** Déviation latérale temporaire lors d'une embardée PNJ contre un décor. */
  swerveOffset: number;
  swerveTarget: number;
  /** Vrai tant que le contrôleur de véhicules pilote cette voiture. */
  driven?: boolean;
}

/**
 * Calcule la position, l'orientation tangentielle et le braquage des roues d'un
 * véhicule du trafic lorsqu'il contourne un rond-point dans le sens anti-horaire.
 */
export function computeRoundaboutPose(
  axis: 'x' | 'z',
  roadCoord: number,
  laneOffset: number,
  pos: number,
  dir: 1 | -1,
  halfW: number
): { x: number; z: number; yaw: number; steerAngle: number; slowFactor: number } {
  const baseYaw = axis === 'x' ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : dir > 0 ? 0 : Math.PI;
  let lat = laneOffset;
  let dLatDpos = 0;
  let d2LatDpos2 = 0;
  let slowFactor = 1;
  const sign = laneOffset >= 0 ? 1 : -1;

  for (const rb of PRELAID_ROUNDABOUTS) {
    const crossCoord = axis === 'x' ? rb.z : rb.x;
    if (Math.abs(roadCoord - crossCoord) > 0.5) continue;
    const alongCenter = axis === 'x' ? rb.x : rb.z;
    const s = pos - alongCenter;
    const influence = rb.outerRadius + 4.2;
    if (Math.abs(s) >= influence) continue;
    const targetR = rb.islandRadius + halfW + 1.45;
    const amp = Math.max(0, targetR - Math.abs(laneOffset));
    const k = Math.PI / (2 * influence);
    const u = s * k;
    const c = Math.cos(u);
    const bell = c * c;
    const dBellDs = -2 * k * c * Math.sin(u);
    const d2BellDs2 = -2 * k * k * Math.cos(2 * u);
    lat += sign * amp * bell;
    dLatDpos += sign * amp * dBellDs;
    d2LatDpos2 += sign * amp * d2BellDs2;
    slowFactor = Math.min(slowFactor, 1 - 0.34 * bell);
  }

  const x = axis === 'x' ? pos : roadCoord + lat;
  const z = axis === 'z' ? pos : roadCoord + lat;
  if (Math.abs(dLatDpos) < 1e-4 && Math.abs(d2LatDpos2) < 1e-4) {
    return { x, z, yaw: baseYaw, steerAngle: 0, slowFactor };
  }
  const dx = axis === 'x' ? dir : dLatDpos * dir;
  const dz = axis === 'z' ? dir : dLatDpos * dir;
  const yaw = Math.atan2(dx, dz);
  // Courbure signée : positif = virage à gauche (+Y Three.js), négatif = virage à droite (-Y)
  const curvature = ((axis === 'z' ? 1 : -1) * dir * d2LatDpos2) / (1 + dLatDpos * dLatDpos);
  const steerAngle = clamp(curvature * 2.6, -0.45, 0.45);
  return { x, z, yaw, steerAngle, slowFactor };
}

export class RoadTrafficSystem {
  readonly root = new T.Group();
  private readonly cars: TrafficCar[] = [];
  private readonly colliderCache: Box[] = [];
  private readonly ownedGeos: T.BufferGeometry[] = [];
  private readonly ownedMats: T.Material[] = [];
  private time = 0;
  private nextAccidentAt = 32;
  private accidentSeed = 1;

  constructor(sm: StreetMaterials) {
    // 26 véhicules mixtes répartis sur les grands axes (X=0, Z=0, ±120, ±240)
    const lanes: {
      axis: 'x' | 'z';
      roadCoord: number;
      dir: 1 | -1;
      lane: number;
      min: number;
      max: number;
      start: number;
      variant: CarVariant;
    }[] = [
      // Grand Boulevard Z=0 (20 m) : voies spécialisées véhicules (±6,0 m) hors corridor tramway (±4,35 m) et parkings (±8,65 m)
      { axis: 'x', roadCoord: 0, dir: 1, lane: 6.0, min: -460, max: 460, start: -360, variant: 'bus' },
      { axis: 'x', roadCoord: 0, dir: 1, lane: 6.0, min: -460, max: 460, start: -150, variant: 'sedan' },
      { axis: 'x', roadCoord: 0, dir: 1, lane: 6.0, min: -460, max: 460, start: 70, variant: 'motorcycle' },
      { axis: 'x', roadCoord: 0, dir: 1, lane: 6.0, min: -460, max: 460, start: 290, variant: 'truck' },
      { axis: 'x', roadCoord: 0, dir: -1, lane: -6.0, min: -460, max: 460, start: 350, variant: 'ambulance' },
      { axis: 'x', roadCoord: 0, dir: -1, lane: -6.0, min: -460, max: 460, start: 120, variant: 'suv' },
      { axis: 'x', roadCoord: 0, dir: -1, lane: -6.0, min: -460, max: 460, start: -110, variant: 'bus' },
      { axis: 'x', roadCoord: 0, dir: -1, lane: -6.0, min: -460, max: 460, start: -330, variant: 'motorcycle' },
      // Grand Boulevard X=0 (20 m) : voies dédiées (±5,6 m) hors parking (±8,65 m)
      { axis: 'z', roadCoord: 0, dir: 1, lane: -5.6, min: -460, max: 460, start: -340, variant: 'patrol' },
      { axis: 'z', roadCoord: 0, dir: 1, lane: -5.6, min: -460, max: 460, start: -90, variant: 'truck' },
      { axis: 'z', roadCoord: 0, dir: 1, lane: -5.6, min: -460, max: 460, start: 160, variant: 'motorcycle' },
      { axis: 'z', roadCoord: 0, dir: -1, lane: 5.6, min: -460, max: 460, start: 320, variant: 'bus' },
      { axis: 'z', roadCoord: 0, dir: -1, lane: 5.6, min: -460, max: 460, start: 90, variant: 'utility' },
      { axis: 'z', roadCoord: 0, dir: -1, lane: 5.6, min: -460, max: 460, start: -180, variant: 'sedan' },
      // Avenues élargies (14 m) : voies de circulation (±3,1 m) hors bandes de parking (±5,7 m)
      { axis: 'x', roadCoord: -120, dir: 1, lane: 3.1, min: -460, max: 460, start: -240, variant: 'sedan' },
      { axis: 'x', roadCoord: -120, dir: 1, lane: 3.1, min: -460, max: 460, start: 120, variant: 'motorcycle' },
      { axis: 'x', roadCoord: -120, dir: -1, lane: -3.1, min: -460, max: 460, start: 230, variant: 'suv' },
      { axis: 'x', roadCoord: 120, dir: 1, lane: 3.1, min: -460, max: 460, start: -200, variant: 'utility' },
      { axis: 'x', roadCoord: 120, dir: -1, lane: -3.1, min: -460, max: 460, start: 250, variant: 'patrol' },
      { axis: 'z', roadCoord: -120, dir: 1, lane: -3.1, min: -460, max: 460, start: -210, variant: 'suv' },
      { axis: 'z', roadCoord: -120, dir: -1, lane: 3.1, min: -460, max: 460, start: 240, variant: 'motorcycle' },
      { axis: 'z', roadCoord: 120, dir: 1, lane: -3.1, min: -460, max: 460, start: -250, variant: 'truck' },
      { axis: 'z', roadCoord: 120, dir: -1, lane: 3.1, min: -460, max: 460, start: 80, variant: 'sedan' },
      { axis: 'x', roadCoord: -240, dir: 1, lane: 3.1, min: -460, max: 460, start: 40, variant: 'bus' },
      { axis: 'z', roadCoord: 240, dir: -1, lane: 5.6, min: -460, max: 460, start: -120, variant: 'ambulance' },
      // Extension du trafic dans le secteur Sud-Est (z = 360, axe tramway 18 m : voies latérales ±5,6 m)
      { axis: 'x', roadCoord: 360, dir: 1, lane: 5.6, min: -460, max: 460, start: 210, variant: 'sedan' },
      { axis: 'x', roadCoord: 360, dir: -1, lane: -5.6, min: -460, max: 460, start: 390, variant: 'suv' },
    ];

    lanes.forEach((lane, i) => {
      const color =
        lane.variant === 'patrol'
          ? 0x253848
          : lane.variant === 'ambulance'
            ? 0xf0f4f5
            : lane.variant === 'bus'
              ? 0x275f78
              : lane.variant === 'utility'
                ? 0xd68c2e
                : TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];
      const fp = vehicleFootprint(lane.variant);
      const built = buildTrafficVehicleMesh(lane.variant, color, sm, this.ownedGeos, this.ownedMats, undefined, i + 1);
      const baseCruise =
        lane.variant === 'motorcycle'
          ? 12.0
          : lane.variant === 'truck' || lane.variant === 'bus'
            ? 6.6
            : 8.2 + (i % 3) * 0.9;
      this.cars.push({
        ...built,
        variant: lane.variant,
        halfW: fp.width / 2,
        halfL: fp.length / 2,
        height: fp.height,
        damageMask: {},
        axis: lane.axis,
        laneOffset: lane.lane,
        roadCoord: lane.roadCoord,
        dir: lane.dir,
        pos: lane.start,
        minBound: lane.min,
        maxBound: lane.max,
        cruiseSpeed: baseCruise,
        speed: baseCruise,
        phase: i * 1.1,
        hornCooldown: 0,
        impactCooldowns: new Map(),
        accidentTimer: 0,
        accidentSmokeTimer: 0,
        swerveOffset: 0,
        swerveTarget: 0,
      });
      this.colliderCache.push({
        x: lane.axis === 'x' ? lane.start : lane.roadCoord + lane.lane,
        z: lane.axis === 'z' ? lane.start : lane.roadCoord + lane.lane,
        w: lane.axis === 'x' ? fp.length : fp.width,
        d: lane.axis === 'z' ? fp.length : fp.width,
        h: fp.height,
        solid: true,
        topWalkable: true,
      });
      this.root.add(built.group);
    });
  }

  /** Voiture du trafic la plus proche (écart de carrosserie ≤ `reach`), non déjà réquisitionnée. */
  nearestCar(x: number, z: number, reach: number): { index: number; gap: number; speed: number } | null {
    let best: { index: number; gap: number; speed: number } | null = null;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (c.driven || !c.group.visible) continue;
      const gap = obbGap(x, z, c.group.position.x, c.group.position.z, c.group.rotation.y, c.halfW, c.halfL);
      if (gap <= reach && (!best || gap < best.gap)) best = { index: i, gap, speed: c.speed };
    }
    return best;
  }

  /** Retire une voiture du trafic : le contrôleur de véhicules pilote désormais son mesh et sa boîte. */
  requisition(index: number): RequisitionedCar {
    const c = this.cars[index];
    c.driven = true;
    if (c.driverGroup) c.driverGroup.visible = false;
    const speed = c.speed;
    c.speed = 0;
    c.brakeMat.emissiveIntensity = 1.7;
    return {
      mesh: c,
      variant: c.variant,
      x: c.group.position.x,
      z: c.group.position.z,
      yaw: c.group.rotation.y,
      speed,
      box: this.colliderCache[index],
      damageMask: { ...c.damageMask },
    };
  }

  /** Remet une voiture réquisitionnée dans sa file de circulation (position de voie d'origine). */
  restore(index: number): void {
    const c = this.cars[index];
    if (!c?.driven) return;
    c.driven = false;
    c.damageMask = {};
    applyMeshDamageVisuals(c.parts, c.damageMask);
    c.speed = 0;
    c.hornCooldown = 0;
    c.accidentTimer = 0;
    c.accidentSmokeTimer = 0;
    c.swerveOffset = 0;
    c.swerveTarget = 0;
    if (c.hazardMat) c.hazardMat.emissiveIntensity = 0.15;
    c.group.rotation.set(0, 0, 0);
    for (const w of c.wheels) w.rotation.set(0, 0, 0);
    for (const fw of c.frontWheels ?? []) fw.rotation.set(0, 0, 0);
    c.group.visible = true;
    if (c.riderGroup) c.riderGroup.visible = true;
    if (c.driverGroup) c.driverGroup.visible = true;
    if (c.kickstandGroup) c.kickstandGroup.visible = false;
    const box = this.colliderCache[index];
    box.solid = true;
    delete box.rotY;
    delete box.obb;
    delete box.y;
  }

  /** Ajoute une boîte de collision dynamique (véhicule hors trafic piloté par le joueur). */
  addCollider(box: Box): Box {
    this.colliderCache.push(box);
    return box;
  }

  removeCollider(box: Box): void {
    const at = this.colliderCache.indexOf(box);
    if (at >= this.cars.length) this.colliderCache.splice(at, 1);
  }

  /** Boîtes de collision temps réel (AABB monde + toits accessibles) de tous les véhicules en circulation. */
  getColliders(): Box[] {
    return this.colliderCache;
  }

  /** Retrouve la voiture du trafic associée à un collider dynamique. */
  findCarByBox(box: Box | null | undefined): {
    variant: CarVariant;
    x: number;
    y: number;
    z: number;
    yaw: number;
    halfW: number;
    halfL: number;
    height: number;
    damageMask: VehicleDamageMask;
    applyPart: (part: keyof VehicleDamageMask) => void;
  } | null {
    if (!box) return null;
    const idx = this.colliderCache.indexOf(box);
    if (idx < 0 || idx >= this.cars.length) return null;
    const c = this.cars[idx];
    if (c.driven) return null;
    return {
      variant: c.variant,
      x: c.group.position.x,
      y: c.group.position.y,
      z: c.group.position.z,
      yaw: c.group.rotation.y,
      halfW: c.halfW,
      halfL: c.halfL,
      height: c.height,
      damageMask: c.damageMask,
      applyPart: (part) => {
        c.damageMask[part] = true;
        applyMeshDamageVisuals(c.parts, c.damageMask);
      },
    };
  }

  /** Sources de phares nocturnes pour les véhicules du trafic proches du joueur. */
  headlightSources(playerPos: Vec3): HeadlightSourceSample[] {
    const out: HeadlightSourceSample[] = [];
    for (const c of this.cars) {
      if (c.driven || !c.group.visible) continue;
      const dist = Math.hypot(c.group.position.x - playerPos.x, c.group.position.z - playerPos.z);
      if (dist > 68) continue;
      out.push({
        x: c.group.position.x,
        y: c.group.position.y,
        z: c.group.position.z,
        yaw: c.group.rotation.y,
        halfW: c.halfW,
        halfL: c.halfL,
        motorcycle: c.variant === 'motorcycle',
        headlightLBroken: !!c.damageMask.headlightL,
        headlightRBroken: !!c.damageMask.headlightR,
        priority: 10 + dist,
      });
    }
    return out;
  }

  /** Déclenche un accident PNJ réaliste à proximité du joueur (accrochage PNJ-PNJ ou embardée sur un décor). */
  triggerAmbientAccident(playerPos: Vec3, context?: TrafficCallbacks): 'vehicle' | 'decor' | null {
    // Max 1 accident actif à la fois pour ne jamais bloquer la circulation
    if (this.cars.some((c) => !c.driven && c.accidentTimer > 0)) return null;

    const candidates: TrafficCar[] = [];
    for (const c of this.cars) {
      if (c.driven || c.speed < 4.5) continue;
      const d = Math.hypot(c.group.position.x - playerPos.x, c.group.position.z - playerPos.z);
      if (d >= 24 && d <= 88) candidates.push(c);
    }
    if (!candidates.length) return null;

    const pick = candidates[this.accidentSeed++ % candidates.length];
    // Cherche un autre véhicule proche devant sur la même voie pour un accrochage PNJ-PNJ
    let other: TrafficCar | null = null;
    for (const o of this.cars) {
      if (o === pick || o.driven || o.accidentTimer > 0) continue;
      if (o.axis !== pick.axis || o.dir !== pick.dir) continue;
      if (Math.abs(o.roadCoord + o.laneOffset - (pick.roadCoord + pick.laneOffset)) > 1.2) continue;
      const ahead = (o.pos - pick.pos) * pick.dir;
      if (ahead > 4 && ahead < 42) {
        other = o;
        break;
      }
    }

    const dPlayer = Math.hypot(pick.group.position.x - playerPos.x, pick.group.position.z - playerPos.z);
    const impactSpeed = Math.max(8, pick.speed);
    const dirX = pick.axis === 'x' ? pick.dir : 0;
    const dirZ = pick.axis === 'z' ? pick.dir : 0;

    if (other && this.accidentSeed % 2 === 0) {
      // Scénario A : accrochage PNJ ↔ PNJ (choc arrière, klaxon, feux de détresse et fumée capot)
      const gap = pick.halfL + other.halfL + 0.35;
      pick.pos = other.pos - pick.dir * gap;
      pick.speed = 0;
      other.speed = 0;
      const dur = 10.5 + (this.accidentSeed % 4);
      pick.accidentTimer = dur;
      other.accidentTimer = dur;
      pick.accidentSmokeTimer = 0.2;
      other.accidentSmokeTimer = 0.4;
      context?.onHorn?.(dPlayer, pick.variant === 'truck' || pick.variant === 'bus');
      const midPos: Vec3 = {
        x: (pick.group.position.x + other.group.position.x) * 0.5,
        y: 0.7,
        z: (pick.group.position.z + other.group.position.z) * 0.5,
      };
      context?.onAccident?.('vehicle', midPos, dirX, dirZ, impactSpeed);
      return 'vehicle';
    }

    // Scénario B : embardée PNJ contre le bord de trottoir / mobilier urbain / végétation
    const sideSign = pick.laneOffset >= 0 ? 1 : -1;
    pick.swerveTarget = sideSign * 2.35;
    pick.swerveOffset = sideSign * 1.9;
    pick.speed = 0;
    pick.accidentTimer = 9.5 + (this.accidentSeed % 3);
    pick.accidentSmokeTimer = 0.25;
    context?.onHorn?.(dPlayer, pick.variant === 'truck' || pick.variant === 'bus');
    const hitX = pick.axis === 'x' ? pick.pos + pick.dir * pick.halfL : pick.roadCoord + pick.laneOffset + pick.swerveTarget;
    const hitZ = pick.axis === 'z' ? pick.pos + pick.dir * pick.halfL : pick.roadCoord + pick.laneOffset + pick.swerveTarget;
    const swerveDirX = pick.axis === 'x' ? pick.dir * 0.6 : sideSign * 0.8;
    const swerveDirZ = pick.axis === 'z' ? pick.dir * 0.6 : sideSign * 0.8;
    context?.onAccident?.('decor', { x: hitX, y: 0.65, z: hitZ }, swerveDirX, swerveDirZ, impactSpeed);
    return 'decor';
  }

  update(dt: number, playerPos?: Vec3, context?: TrafficCallbacks): void {
    this.time += dt;
    const actors = context?.actors?.length ? context.actors : context?.player ? [context.player] : undefined;

    // Accidents PNJ occasionnels et réalistes (~1 toutes les 35–55 s à proximité du joueur)
    if (playerPos && context?.onAccident && this.time >= this.nextAccidentAt) {
      const triggered = this.triggerAmbientAccident(playerPos, context);
      this.nextAccidentAt = this.time + (triggered ? 36 + (this.accidentSeed % 5) * 4.5 : 10);
    }

    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (c.driven) continue;
      c.hornCooldown = Math.max(0, c.hornCooldown - dt);

      if (c.accidentTimer > 0) {
        c.accidentTimer = Math.max(0, c.accidentTimer - dt);
        c.accidentSmokeTimer -= dt;
        if (c.accidentSmokeTimer <= 0) {
          c.accidentSmokeTimer = 0.45;
          context?.onAccidentSmoke?.({
            x: c.group.position.x,
            y: c.height * 0.72,
            z: c.group.position.z,
          });
        }
        if (c.accidentTimer <= 0) {
          c.swerveTarget = 0;
          if (c.hazardMat) c.hazardMat.emissiveIntensity = 0.15;
        }
      }
      c.swerveOffset += (c.swerveTarget - c.swerveOffset) * Math.min(1, dt * 3.5);

      const curPose = computeRoundaboutPose(c.axis, c.roadCoord, c.laneOffset + c.swerveOffset, c.pos, c.dir, c.halfW);
      const wx = curPose.x;
      const wz = curPose.z;

      let targetSpeed = c.accidentTimer > 0 ? 0 : c.cruiseSpeed * curPose.slowFactor;

      // 1. Espacement strict entre véhicules partageant la même voie
      for (let j = 0; j < this.cars.length; j++) {
        if (i === j) continue;
        const o = this.cars[j];
        if (o.driven) continue;
        if (o.axis !== c.axis || o.dir !== c.dir || Math.abs(o.roadCoord + o.laneOffset - (c.roadCoord + c.laneOffset)) > 1.2) {
          continue;
        }
        const ahead = (o.pos - c.pos) * c.dir;
        const safeGap = c.halfL + o.halfL + 4.5;
        if (ahead > 0 && ahead < safeGap + 12) {
          targetSpeed = ahead < safeGap ? 0 : Math.min(targetSpeed, o.speed);
        }
      }

      // 2. Freinage & klaxon devant le joueur, les PNJ, les bus (empreinte 12 m) et les tramways
      const stopTarget = (ax: number, az: number, ay: number, obRadius = 0) => {
        if (ay > c.height - 0.15) return;
        const dx = ax - wx;
        const dz = az - wz;
        const forward = (c.axis === 'x' ? dx : dz) * c.dir;
        const lateral = Math.abs(c.axis === 'x' ? dz : dx);
        const dynamicStopPad = Math.max(4.6, (c.speed * c.speed) / 14);
        if (forward > c.halfL - 0.5 && forward < c.halfL + obRadius + 13.5 && lateral < c.halfW + obRadius + 0.9) {
          targetSpeed = forward < c.halfL + obRadius + dynamicStopPad ? 0 : Math.min(targetSpeed, c.cruiseSpeed * 0.32);
          if (c.hornCooldown <= 0 && c.speed > 3.2 && context?.onHorn) {
            c.hornCooldown = 2.8;
            const dPlayer = playerPos ? Math.hypot(wx - playerPos.x, wz - playerPos.z) : 12;
            context.onHorn(dPlayer, c.variant === 'truck' || c.variant === 'bus');
          }
        }
      };

      if (actors) {
        for (const a of actors) {
          if (a.alive) stopTarget(a.x, a.z, a.y, 0.35);
        }
      } else if (playerPos) {
        stopTarget(playerPos.x, playerPos.z, playerPos.y, 0.35);
      }
      if (context?.obstacles) {
        for (const ob of context.obstacles) stopTarget(ob.x, ob.z, ob.y, ob.radius ?? 0.9);
      }

      // 2b. Arrêt obligatoire aux croisements tramway lorsque les feux R24 clignotent
      if (context?.tramCrossings) {
        for (const cr of context.tramCrossings) {
          if (cr.tramAxis === c.axis) continue; // Voie parallèle au tramway : pas de croisement perpendiculaire
          const dx = cr.x - wx;
          const dz = cr.z - wz;
          const lateral = Math.abs(c.axis === 'x' ? dz : dx);
          if (lateral > 9.5) continue;
          const forward = (c.axis === 'x' ? dx : dz) * c.dir;
          if (forward > cr.halfSpan - 1.5 && forward < cr.halfSpan + 16 + c.halfL) {
            targetSpeed = forward < cr.halfSpan + 4.5 + c.halfL ? 0 : Math.min(targetSpeed, c.cruiseSpeed * 0.35);
          }
        }
      }

      const accel = targetSpeed < c.speed ? 16 : 7.5;
      c.speed += (targetSpeed - c.speed) * Math.min(1, dt * accel);
      c.brakeMat.emissiveIntensity = targetSpeed < 0.5 ? 4.4 : 1.7;

      c.pos += c.dir * c.speed * dt;
      if (c.pos > c.maxBound) c.pos = c.minBound;
      else if (c.pos < c.minBound) c.pos = c.maxBound;

      const nextPose = computeRoundaboutPose(c.axis, c.roadCoord, c.laneOffset + c.swerveOffset, c.pos, c.dir, c.halfW);
      const nx = nextPose.x;
      const nz = nextPose.z;
      const swerveYaw = Math.abs(c.swerveOffset) > 0.08 ? clamp((c.swerveTarget - c.swerveOffset) * 0.25 + (c.accidentTimer > 0 ? (c.swerveOffset > 0 ? 0.28 : -0.28) : 0), -0.42, 0.42) : 0;
      const finalYaw = nextPose.yaw + swerveYaw;
      const isCurving = Math.abs(nextPose.steerAngle) > 0.015 || Math.abs(swerveYaw) > 0.03;
      const colW = isCurving ? c.halfW * 2 : c.axis === 'x' ? c.halfL * 2 : c.halfW * 2;
      const colD = isCurving ? c.halfL * 2 : c.axis === 'z' ? c.halfL * 2 : c.halfW * 2;

      // Mise à jour directe du collider monde (OBB en courbe de rond-point / embardée, AABB en ligne droite)
      const box = this.colliderCache[i];
      box.x = nx;
      box.z = nz;
      box.w = colW;
      box.d = colD;
      box.h = c.height;
      if (isCurving) {
        box.rotY = finalYaw;
        box.obb = true;
      } else {
        delete box.rotY;
        delete box.obb;
      }

      // 3. Résolution physique anti-traversée et impacts si le véhicule heurte joueur ou PNJ
      if (actors) {
        for (const a of actors) {
          if (!a.alive || a.y >= c.height - 0.22) continue;
          const dx = a.x - nx;
          const dz = a.z - nz;
          const margin = 0.38;
          const rx = colW / 2 + margin;
          const rz = colD / 2 + margin;
          if (Math.abs(dx) < rx && Math.abs(dz) < rz) {
            const ox = rx - Math.abs(dx);
            const oz = rz - Math.abs(dz);
            let pushX = 0;
            let pushZ = 0;
            if (ox < oz) {
              pushX = (dx >= 0 ? 1 : -1) * (ox + 0.05);
            } else {
              pushZ = (dz >= 0 ? 1 : -1) * (oz + 0.05);
            }
            const destX = clamp(a.x + pushX, -496, 496);
            const destZ = clamp(a.z + pushZ, -496, 496);
            if (!context?.staticProps || !circleBlocked({ x: destX, z: destZ }, 0.35, context.staticProps, a.y, a.crouch ? 1.02 : 1.63)) {
              a.x = destX;
              a.z = destZ;
            }
            const lastHit = c.impactCooldowns.get(a.id) ?? -10;
            if (c.speed > 2.2 && this.time - lastHit > 0.65) {
              c.impactCooldowns.set(a.id, this.time);
              const dmg = Math.round(clamp(c.speed * (c.variant === 'truck' || c.variant === 'bus' ? 2.6 : 1.8), 6, 36));
              const fwdX = c.axis === 'x' ? c.dir * c.speed * 0.55 : pushX * 8;
              const fwdZ = c.axis === 'z' ? c.dir * c.speed * 0.55 : pushZ * 8;
              const distP = playerPos ? Math.hypot(nx - playerPos.x, nz - playerPos.z) : 0;
              context?.onImpact?.(a, dmg, fwdX, fwdZ, distP);
              c.speed = 0;
            }
          }
        }
      }

      c.group.position.set(nx, 0.01, nz);
      c.group.rotation.y = finalYaw;
      if (c.frontWheels) {
        const steer = c.speed > 0.05 ? nextPose.steerAngle : 0;
        for (const fw of c.frontWheels) fw.rotation.y = steer;
      }
      if (c.hazardMat && c.accidentTimer > 0) {
        c.hazardMat.emissiveIntensity = Math.sin(this.time * 14 + c.phase) > 0 ? 4.2 : 0.25;
      }
      if (c.variant === 'motorcycle') {
        c.group.rotation.z = c.speed > 4 ? -nextPose.steerAngle * 0.45 + Math.sin(this.time * 1.4 + c.phase) * 0.03 : 0;
      }

      if (playerPos) {
        c.group.visible = Math.hypot(nx - playerPos.x, nz - playerPos.z) < 260;
      }

      if (c.group.visible) {
        const spin = (c.speed * dt) / 0.34;
        for (const w of c.wheels) w.rotation.x += spin;
        if (c.blueBeacon && c.redBeacon) {
          const flash = Math.sin(this.time * 12 + c.phase) > 0;
          c.blueBeacon.emissiveIntensity = flash ? 4.2 : 0.4;
          c.redBeacon.emissiveIntensity = flash ? 0.4 : 4.2;
        }
        if (c.amberBeacon) {
          c.amberBeacon.emissiveIntensity = Math.sin(this.time * 9 + c.phase) > 0 ? 3.8 : 0.45;
        }
      }
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
  }
}
