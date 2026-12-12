/**
 * Rendu unique de tous les nuages fumigènes.
 *
 * Un seul `Points` porte tous les nuages : le coût ne dépend pas du nombre de
 * grenades posées, seulement d'un budget de sprites. Les positions sont
 * recalculées depuis `smoke.ts` (durée, rayon, densité) ; le shader ne fait
 * qu'adoucir les bords et animer les volutes. Aucune texture n'est chargée.
 */

import * as T from 'three';
import type { Vec3 } from '../types.ts';
import {
  SMOKE_DEPLOY,
  type SmokeCloud,
  smokeAge,
  smokeDensity,
  smokeRadius,
  smokeStrength,
} from '../game/smoke.ts';

interface SpriteSeed {
  angle: number;
  radial: number;
  height: number;
  size: number;
  phase: number;
  drift: number;
}

interface CloudLayout {
  seeds: SpriteSeed[];
}

export class SmokeVolumeSystem {
  readonly root = new T.Group();
  private readonly points: T.Points<T.BufferGeometry, T.ShaderMaterial>;
  private readonly capacity: number;
  private readonly perCloud: number;
  private readonly layouts = new Map<SmokeCloud, CloudLayout>();
  private hasUploadedActive = false;
  private readonly positions: Float32Array;
  private readonly sizes: Float32Array;
  private readonly alphas: Float32Array;
  private readonly tints: Float32Array;

  constructor(scene: T.Scene, mobile: boolean) {
    this.capacity = mobile ? 72 : 144;
    this.perCloud = mobile ? 14 : 22;
    const geometry = new T.BufferGeometry();
    this.positions = new Float32Array(this.capacity * 3);
    this.sizes = new Float32Array(this.capacity);
    this.alphas = new Float32Array(this.capacity);
    this.tints = new Float32Array(this.capacity * 3);
    for (const [name, itemSize, array] of [
      ['position', 3, this.positions],
      ['aSize', 1, this.sizes],
      ['aAlpha', 1, this.alphas],
      ['aTint', 3, this.tints],
    ] as const) {
      geometry.setAttribute(name, new T.BufferAttribute(array, itemSize).setUsage(T.DynamicDrawUsage));
    }
    const material = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: true,
      uniforms: {
        pointScale: { value: 520 },
        time: { value: 0 },
      },
      vertexShader: `
        attribute float aSize;
        attribute float aAlpha;
        attribute vec3 aTint;
        uniform float pointScale;
        varying vec3 tint;
        varying float alpha;
        void main(){
          tint=aTint;
          alpha=aAlpha;
          vec4 view=modelViewMatrix*vec4(position,1.);
          gl_PointSize=clamp(aSize*pointScale/max(.12,-view.z),2.,210.);
          gl_Position=projectionMatrix*view;
        }
      `,
      fragmentShader: `
        uniform float time;
        varying vec3 tint;
        varying float alpha;
        void main(){
          vec2 p=gl_PointCoord*2.-1.;
          float r=length(p);
          if(r>1.) discard;
          float wisps=.78+.22*sin(p.x*9.+time*.7)*sin(p.y*11.-time*.45)+.08*sin(p.x*23.-p.y*17.+time*.3);
          float edge=1.-smoothstep(.2,1.,r);
          float a=edge*alpha*wisps;
          if(a<.004) discard;
          gl_FragColor=vec4(tint,a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.points = new T.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.points.visible = false;
    this.root.add(this.points);
    scene.add(this.root);
  }

  setResolution(height: number): void {
    this.points.material.uniforms.pointScale.value = Math.max(220, height * 0.9);
  }

  /** Reconstruit les sprites depuis l'état pur des nuages (upload GPU uniquement si actif). */
  update(clouds: SmokeCloud[], time: number): void {
    this.points.material.uniforms.time.value = time;
    if (clouds.length === 0 && this.layouts.size === 0 && !this.hasUploadedActive) {
      this.points.visible = false;
      return;
    }
    for (const cloud of clouds) if (!this.layouts.has(cloud)) this.layouts.set(cloud, this.layout(cloud));
    let cursor = 0;
    for (const [cloud, layout] of this.layouts) {
      if (!clouds.includes(cloud) || smokeStrength(cloud, time) <= 0) {
        this.layouts.delete(cloud);
        continue;
      }
      const radius = smokeRadius(cloud, time);
      smokeStrength(cloud, time);
      const age = Math.max(0, smokeAge(cloud, time));
      const deploy = Math.min(1, age / SMOKE_DEPLOY);
      for (const seed of layout.seeds) {
        if (cursor >= this.capacity) break;
        const index = cursor++;
        const angle = seed.angle + age * 0.08 * seed.drift;
        const spread = radius * (0.28 + seed.radial * 0.72) * (0.55 + 0.45 * deploy);
        const x = cloud.x + Math.cos(angle) * spread + (cloud.windX ?? 0) * age * 0.12;
        const z = cloud.z + Math.sin(angle) * spread + (cloud.windZ ?? 0) * age * 0.12;
        const y = cloud.y - 0.55 + seed.height * radius * 0.62 + age * 0.06;
        const density = smokeDensity(cloud, { x, y, z }, time);
        this.positions[index * 3] = x;
        this.positions[index * 3 + 1] = y;
        this.positions[index * 3 + 2] = z;
        this.sizes[index] = seed.size * radius * (0.45 + 0.55 * deploy);
        this.alphas[index] = Math.min(0.62, 0.1 + density * 0.95) * (0.72 + 0.28 * seed.phase);
        const tint = 0.74 + seed.phase * 0.08;
        this.tints[index * 3] = tint;
        this.tints[index * 3 + 1] = tint * 1.02;
        this.tints[index * 3 + 2] = tint * 0.97;
      }
    }
    if (cursor > 0 || this.hasUploadedActive) {
      for (let index = cursor; index < this.capacity; index++) this.alphas[index] = 0;
      const geometry = this.points.geometry;
      (geometry.getAttribute('position') as T.BufferAttribute).needsUpdate = true;
      (geometry.getAttribute('aSize') as T.BufferAttribute).needsUpdate = true;
      (geometry.getAttribute('aAlpha') as T.BufferAttribute).needsUpdate = true;
      (geometry.getAttribute('aTint') as T.BufferAttribute).needsUpdate = true;
      this.hasUploadedActive = cursor > 0;
    }
    this.points.visible = cursor > 0 && strengthVisible(this.layouts, clouds, time);
  }

  clear(): void {
    this.layouts.clear();
    this.alphas.fill(0);
    (this.points.geometry.getAttribute('aAlpha') as T.BufferAttribute).needsUpdate = true;
    this.hasUploadedActive = false;
    this.points.visible = false;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.points.geometry.dispose();
    this.points.material.dispose();
    this.layouts.clear();
  }

  private layout(cloud: SmokeCloud): CloudLayout {
    const seeds: SpriteSeed[] = [];
    // Graine déterministe par nuage : deux fumigènes ne se superposent pas
    // exactement, mais un rejeu ou une pause ne fait pas scintiller le volume.
    let state = (Math.floor(cloud.x * 97 + cloud.z * 131 + cloud.bornAt * 17) >>> 0) || 1;
    const random = () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return ((state >>> 0) % 10000) / 10000;
    };
    for (let i = 0; i < this.perCloud; i++) {
      seeds.push({
        angle: random() * Math.PI * 2,
        radial: Math.sqrt(random()),
        height: 0.1 + random() * 0.9,
        size: 1.35 + random() * 2.1,
        phase: random() * Math.PI * 2,
        drift: 0.45 + random() * 1.2,
      });
    }
    return { seeds };
  }
}

function strengthVisible(
  layouts: Map<SmokeCloud, CloudLayout>,
  clouds: SmokeCloud[],
  time: number
): boolean {
  for (const cloud of clouds) if (layouts.has(cloud) && smokeStrength(cloud, time) > 0) return true;
  return false;
}
