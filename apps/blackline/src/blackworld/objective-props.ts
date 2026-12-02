/**
 * Props 3D des objectifs de mission (100 % procédural, un seul InstancedMesh par pièce).
 *
 *  - `destroy_cache` : pile de caisses d'explosifs, marquée d'un losange rouge ;
 *  - `disarm_charges` : charge piégée à voyant clignotant.
 *
 * Le système ne connaît pas les missions : on lui donne la liste des points restants (`sync`) et il
 * affiche ou masque ses instances. Aucune allocation par image, aucun coût quand la liste est vide.
 */

import * as T from 'three';
import type { Vec2 } from '../types.ts';

export type ObjectivePropKind = 'cache' | 'charge';

/** Nombre maximal de props simultanés par type (les étapes en comptent 3). */
export const MAX_OBJECTIVE_PROPS = 6;

export interface ObjectivePropPoint extends Vec2 {
  /** Altitude du sol sous le prop (0 par défaut). */
  y?: number;
}

/** Faits purs et testables : quels points afficher, et à quelle intensité clignote le voyant. */
export function visiblePropPoints(
  points: readonly Vec2[] | undefined,
  collected: readonly number[] | undefined,
  max = MAX_OBJECTIVE_PROPS
): Vec2[] {
  if (!points?.length) return [];
  const done = new Set(collected ?? []);
  const out: Vec2[] = [];
  for (let i = 0; i < points.length && out.length < max; i++) if (!done.has(i)) out.push(points[i]);
  return out;
}

/** Clignotement du voyant d'une charge : alterne vite, jamais éteint (lisible à distance). */
export function blinkIntensity(time: number): number {
  return 0.55 + 0.45 * (Math.sin(time * 9) > 0 ? 1 : 0.15);
}

export class ObjectivePropSystem {
  readonly root = new T.Group();
  private readonly crates: T.InstancedMesh;
  private readonly markers: T.InstancedMesh;
  private readonly chargeBodies: T.InstancedMesh;
  private readonly lights: T.InstancedMesh;
  private readonly lightMat: T.MeshStandardMaterial;
  private readonly owned: Array<{ dispose(): void }> = [];
  private readonly dummy = new T.Object3D();
  private cacheCount = 0;
  private chargeCount = 0;
  private time = 0;

  constructor() {
    const crateGeo = new T.BoxGeometry(0.9, 0.7, 0.9);
    crateGeo.translate(0, 0.35, 0);
    const crateMat = new T.MeshStandardMaterial({ color: 0x6b5a3a, roughness: 0.82, metalness: 0.12 });
    const markerGeo = new T.OctahedronGeometry(0.22, 0);
    markerGeo.scale(0.8, 1.3, 0.8);
    const markerMat = new T.MeshStandardMaterial({
      color: 0xd8372b,
      emissive: 0xff3a2a,
      emissiveIntensity: 1.2,
      roughness: 0.4,
    });
    const bodyGeo = new T.CylinderGeometry(0.34, 0.38, 0.5, 10);
    bodyGeo.translate(0, 0.25, 0);
    const bodyMat = new T.MeshStandardMaterial({ color: 0x2b3238, roughness: 0.5, metalness: 0.6 });
    const lightGeo = new T.SphereGeometry(0.09, 8, 6);
    this.lightMat = new T.MeshStandardMaterial({
      color: 0xff4b3a,
      emissive: 0xff2a1a,
      emissiveIntensity: 1.5,
      roughness: 0.3,
    });
    this.owned.push(crateGeo, crateMat, markerGeo, markerMat, bodyGeo, bodyMat, lightGeo, this.lightMat);

    // 3 caisses par cache : base de deux caisses et une troisième posée dessus, légèrement décalée.
    this.crates = new T.InstancedMesh(crateGeo, crateMat, MAX_OBJECTIVE_PROPS * 3);
    this.markers = new T.InstancedMesh(markerGeo, markerMat, MAX_OBJECTIVE_PROPS);
    this.chargeBodies = new T.InstancedMesh(bodyGeo, bodyMat, MAX_OBJECTIVE_PROPS);
    this.lights = new T.InstancedMesh(lightGeo, this.lightMat, MAX_OBJECTIVE_PROPS);
    for (const mesh of [this.crates, this.markers, this.chargeBodies, this.lights]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      this.root.add(mesh);
    }
    this.root.visible = false;
  }

  private place(mesh: T.InstancedMesh, index: number, x: number, y: number, z: number, ry = 0): void {
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(0, ry, 0);
    this.dummy.scale.setScalar(1);
    this.dummy.updateMatrix();
    mesh.setMatrixAt(index, this.dummy.matrix);
  }

  /** Remplace les props affichés. Appeler uniquement quand l'étape ou ses points restants changent. */
  sync(kind: ObjectivePropKind | null, points: readonly ObjectivePropPoint[]): void {
    this.cacheCount = 0;
    this.chargeCount = 0;
    const list = kind ? points.slice(0, MAX_OBJECTIVE_PROPS) : [];
    for (const p of list) {
      const y = p.y ?? 0;
      if (kind === 'cache') {
        const i = this.cacheCount++;
        const spin = (p.x * 0.37 + p.z * 0.71) % 1;
        this.place(this.crates, i * 3, p.x - 0.48, y, p.z, 0.1 + spin * 0.4);
        this.place(this.crates, i * 3 + 1, p.x + 0.5, y, p.z + 0.08, -0.15 + spin * 0.3);
        this.place(this.crates, i * 3 + 2, p.x + 0.02, y + 0.7, p.z + 0.02, spin);
        this.place(this.markers, i, p.x, y + 2.1, p.z);
      } else if (kind === 'charge') {
        const i = this.chargeCount++;
 this.place(this.chargeBodies, i, p.x, y, p.z);
 this.place(this.lights, i, p.x, y + 0.56, p.z);
      }
    }
    this.crates.count = this.cacheCount * 3;
    this.markers.count = this.cacheCount;
    this.chargeBodies.count = this.chargeCount;
    this.lights.count = this.chargeCount;
    for (const mesh of [this.crates, this.markers, this.chargeBodies, this.lights]) mesh.instanceMatrix.needsUpdate = true;
    this.root.visible = this.cacheCount + this.chargeCount > 0;
  }

  /** Animation : voyant des charges et rotation lente des repères. Rien à faire si le système est masqué. */
  update(dt: number): void {
    if (!this.root.visible) return;
    this.time += dt;
    if (this.chargeCount > 0) this.lightMat.emissiveIntensity = 1.5 * blinkIntensity(this.time);
    this.root.rotation.y = 0;
  }

  get visibleCount(): number {
    return this.cacheCount + this.chargeCount;
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const mesh of [this.crates, this.markers, this.chargeBodies, this.lights]) mesh.dispose();
    for (const item of this.owned) item.dispose();
  }
}
