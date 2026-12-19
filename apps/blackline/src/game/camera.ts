import type { Game } from '../game.ts';
import type { Actor } from '../ai.ts';
import { obscuredBySmoke } from './smoke.ts';
import { reticleEnemy } from './targeting.ts';

interface CrosshairCache {
  atMs: number;
  frameId: number;
  padding: number;
  target: Actor | null;
}

const crosshairCaches = new WeakMap<Game, CrosshairCache>();
let currentFrameToken = 0;

/** BL-33 : appelé une fois par frame rendue pour autoriser une réévaluation propre. */
export function advanceCrosshairFrame(): void {
  currentFrameToken++;
}

/** BL-33 : évalue au plus une fois par frame rendue (ou ~20 Hz) et partage entre auto-fire, HUD et touch. */
export function crosshairEnemy(this: Game, padding = 0): Actor | null {
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  let cache = crosshairCaches.get(this);
  if (
    cache &&
    cache.padding === padding &&
    (cache.frameId === currentFrameToken || now - cache.atMs < 48)
  ) {
    return cache.target;
  }
  const a = this.player;
  const eye = this.eye(a);
  const target = reticleEnemy(
    a,
    this.actors ?? [],
    this.world.map.props,
    eye,
    padding,
    this.world.dynamicCollisionBoxes?.() ?? []
  );
  let resolved: Actor | null = null;
  if (target) {
    const blocked = obscuredBySmoke(eye, this.eye(target), this.smokeClouds, this.time);
    if (!blocked && (!this.blackworld || this.blackworld.isHostile(target))) {
      resolved = target;
    }
  }
  if (!cache) {
    cache = { atMs: now, frameId: currentFrameToken, padding, target: resolved };
    crosshairCaches.set(this, cache);
  } else {
    cache.atMs = now;
    cache.frameId = currentFrameToken;
    cache.padding = padding;
    cache.target = resolved;
  }
  return resolved;
}
