/**
 * ============================================================================
 * ÉCLAIRAGE PUBLIC NOCTURNE DE BLACKOWL
 * ============================================================================
 *
 * - Pool fixe de `PointLight` réaffectées en douceur aux lampadaires intacts les
 *   plus proches du joueur (fondu entrant/sortant, aucune création à la volée) ;
 * - Halos lumineux au sol instanciés sous chaque lampadaire, très bon marché,
 *   visibles dans toutes les qualités (y compris mobile).
 *
 * Le nombre de lumières reste constant pour une qualité donnée : Three.js ne
 * recompile ainsi ses shaders qu'au changement de qualité, jamais en jeu.
 */

import * as T from 'three';
import type { Quality, Vec3 } from '../types.ts';
import type { LampPlacement } from './city-layout.ts';

/** Hauteur de l'optique (cf. géométrie de tête de lampadaire : y = 6,75 m, déport 0,45 m). */
export const LAMP_HEAD_HEIGHT = 6.6;
const LAMP_HEAD_REACH = 0.45;
/** Rayon de recherche des lampadaires éclairants autour du joueur. */
const LAMP_LIGHT_RADIUS = 60;
const REASSIGN_INTERVAL = 0.35;

/** Nombre de vraies lumières de lampadaire selon la qualité (0 sur mobile). */
export function streetLightBudget(quality: Quality, mobile: boolean): number {
  if (mobile || quality === 'performance') return 0;
  return quality === 'balanced' ? 4 : 8;
}

/** Position monde de l'optique d'un lampadaire (même rotation que l'instance de tête). */
export function lampHeadPosition(l: LampPlacement): Vec3 {
  return {
    x: l.x + Math.cos(l.rotY) * LAMP_HEAD_REACH,
    y: LAMP_HEAD_HEIGHT,
    z: l.z - Math.sin(l.rotY) * LAMP_HEAD_REACH,
  };
}

export function lampKey(x: number, z: number): string {
  return `${Math.round(x * 10)}:${Math.round(z * 10)}`;
}

/**
 * Sélectionne au plus `count` lampadaires intacts les plus proches (pur, testable).
 * Retourne les clés triées par distance croissante.
 */
export function pickNearestLamps(
  lamps: Iterable<LampPlacement>,
  focus: { x: number; z: number },
  count: number,
  isBroken: (key: string) => boolean,
  radius = LAMP_LIGHT_RADIUS
): { key: string; lamp: LampPlacement; d2: number }[] {
  if (count <= 0) return [];
  const r2 = radius * radius;
  const best: { key: string; lamp: LampPlacement; d2: number }[] = [];
  for (const lamp of lamps) {
    const dx = lamp.x - focus.x;
    const dz = lamp.z - focus.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > r2) continue;
    if (best.length === count && d2 >= best[best.length - 1].d2) continue;
    const key = lampKey(lamp.x, lamp.z);
    if (isBroken(key)) continue;
    let i = best.length;
    while (i > 0 && best[i - 1].d2 > d2) i--;
    best.splice(i, 0, { key, lamp, d2 });
    if (best.length > count) best.pop();
  }
  return best;
}

interface LightSlot {
  light: T.PointLight;
  key: string | null;
  level: number;
  target: number;
}

/**
 * Facteur de vacillement (0.82..1) d'un lampadaire, déterministe selon sa clé et
 * le temps. La plupart des mâts restent stables ; une minorité « usée » vacille
 * doucement. Aucune extinction complète (garde l'éclairage lisible).
 */
export function lampFlicker(key: string, clock: number): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  const worn = (Math.abs(h) % 100) < 22; // ~22 % de mâts légèrement usés
  if (!worn) return 1;
  const phase = (Math.abs(h) % 628) / 100;
  const wobble = Math.sin(clock * 7.3 + phase) * 0.5 + Math.sin(clock * 17.1 + phase * 1.7) * 0.5;
  return 0.9 + 0.08 * wobble;
}

export class StreetLightPool {
  readonly root = new T.Group();
  private readonly slots: LightSlot[] = [];
  private active = 0;
  private reassignTimer = 0;
  private clock = 0;

  constructor(maxLights = 8) {
    this.root.name = 'street-lights';
    for (let i = 0; i < maxLights; i++) {
      // Sodium chaud, portée réaliste pour un mât de ~7 m.
      const light = new T.PointLight(0xffc98a, 0, 24, 2);
      light.visible = false;
      this.root.add(light);
      this.slots.push({ light, key: null, level: 0, target: 0 });
    }
  }

  /** Active `count` lumières (déclenche au plus une recompilation des shaders). */
  setBudget(count: number): void {
    const n = Math.max(0, Math.min(this.slots.length, count));
    if (n === this.active) return;
    this.active = n;
    this.slots.forEach((s, i) => {
      s.light.visible = i < n;
      if (i >= n) {
        s.key = null;
        s.level = 0;
        s.light.intensity = 0;
      }
    });
    this.reassignTimer = 0;
  }

  update(
    dt: number,
    focus: { x: number; z: number },
    nightFactor: number,
    lamps: () => Iterable<LampPlacement>,
    isBroken: (key: string) => boolean
  ): void {
    if (this.active === 0) return;
    this.clock += dt;
    const on = nightFactor > 0.04;
    this.reassignTimer -= dt;
    if (this.reassignTimer <= 0) {
      this.reassignTimer = REASSIGN_INTERVAL;
      const wanted = on ? pickNearestLamps(lamps(), focus, this.active, isBroken) : [];
      const wantedKeys = new Set(wanted.map((w) => w.key));
      const used = new Set<string>();
      for (let i = 0; i < this.active; i++) {
        const s = this.slots[i];
        if (s.key && wantedKeys.has(s.key)) {
          s.target = 1;
          used.add(s.key);
        } else {
          s.target = 0;
        }
      }
      // Les créneaux éteints prennent les nouveaux lampadaires (fondu entrant).
      for (const w of wanted) {
        if (used.has(w.key)) continue;
        const free = this.slots.slice(0, this.active).find((s) => s.target === 0 && s.level < 0.05);
        if (!free) break;
        const p = lampHeadPosition(w.lamp);
        free.light.position.set(p.x, p.y - 0.2, p.z);
        free.key = w.key;
        free.target = 1;
        used.add(w.key);
      }
    }
    const peak = 26 * nightFactor;
    const k = 1 - Math.exp(-dt * 4);
    for (let i = 0; i < this.active; i++) {
      const s = this.slots[i];
      // Un lampadaire brisé s'éteint immédiatement.
      if (s.key && isBroken(s.key)) {
        s.target = 0;
        s.level = 0;
      }
      s.level += (s.target - s.level) * k;
      if (s.target === 0 && s.level < 0.01) {
        s.level = 0;
        s.key = null;
      }
      // Flicker déterministe : chaque mât a sa propre phase (mâts usés qui vacillent
      // légèrement), sans jamais s'éteindre complètement.
      const flicker = s.key ? lampFlicker(s.key, this.clock) : 1;
      s.light.intensity = s.level * peak * flicker;
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const s of this.slots) s.light.dispose();
  }
}

/** Géométrie (disque au sol) et matériau partagé des halos de lampadaires. */
export function createLampHaloAssets(): {
  geometry: T.PlaneGeometry;
  material: T.MeshBasicMaterial;
  texture: T.CanvasTexture;
} {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,214,160,1)');
    g.addColorStop(0.45, 'rgba(255,196,130,0.45)');
    g.addColorStop(1, 'rgba(255,180,110,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const geometry = new T.PlaneGeometry(9, 9);
  geometry.rotateX(-Math.PI / 2);
  // Décalé sous l'optique (déport de la tête), juste au-dessus du trottoir.
  geometry.translate(LAMP_HEAD_REACH + 0.6, 0.05, 0);
  const material = new T.MeshBasicMaterial({
    map: texture,
    color: 0xffd7a0,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: T.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    fog: true,
  });
  return { geometry, material, texture };
}
