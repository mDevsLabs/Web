import type { Game } from '../game.ts';
import type { Actor } from '../ai.ts';
import { obscuredBySmoke } from './smoke.ts';
import { reticleEnemy } from './targeting.ts';

interface CrosshairCache {
  actorsLen: number;
  crouch: boolean;
  eyeHeight: number;
  frameId: number;
  padding: number;
  pitch: number;
  propsLen: number;
  target: Actor | null;
  time: number;
  x: number;
  y: number;
  yaw: number;
  z: number;
}

const crosshairCaches = new WeakMap<Game, CrosshairCache>();
let currentFrameToken = 0;

/** BL-33 : appelé une fois par frame rendue pour autoriser une réévaluation propre. */
export function advanceCrosshairFrame(): void {
  currentFrameToken++;
}

/** BL-33 : évalue au plus une fois par frame/état identique et partage entre auto-fire, HUD et touch. */
export function crosshairEnemy(this: Game, padding = 0): Actor | null {
  const a = this.player;
  const actors = this.actors ?? [];
  const props = this.world.map.props;
  const eyeHeight = this.eyeHeight;
  const time = this.time;
  let cache = crosshairCaches.get(this);
  if (
    cache &&
    cache.frameId === currentFrameToken &&
    cache.padding === padding &&
    cache.x === a.x &&
    cache.y === a.y &&
    cache.z === a.z &&
    cache.yaw === a.yaw &&
    cache.pitch === a.pitch &&
    cache.crouch === a.crouch &&
    cache.eyeHeight === eyeHeight &&
    cache.actorsLen === actors.length &&
    cache.propsLen === props.length &&
    cache.time === time
  ) {
    return cache.target;
  }
  const eye = this.eye(a);
  const target = reticleEnemy(
    a,
    actors,
    props,
    eye,
    padding,
    this.world.dynamicCollisionBoxes?.() ?? []
  );
  let resolved: Actor | null = null;
  if (target) {
    const blocked = obscuredBySmoke(eye, this.eye(target), this.smokeClouds, time);
    if (!blocked && (!this.blackworld || this.blackworld.isHostile(target))) {
      resolved = target;
    }
  }
  if (!cache) {
    cache = {
      actorsLen: actors.length,
      crouch: a.crouch,
      eyeHeight,
      frameId: currentFrameToken,
      padding,
      pitch: a.pitch,
      propsLen: props.length,
      target: resolved,
      time,
      x: a.x,
      y: a.y,
      yaw: a.yaw,
      z: a.z,
    };
    crosshairCaches.set(this, cache);
  } else {
    cache.actorsLen = actors.length;
    cache.crouch = a.crouch;
    cache.eyeHeight = eyeHeight;
    cache.frameId = currentFrameToken;
    cache.padding = padding;
    cache.pitch = a.pitch;
    cache.propsLen = props.length;
    cache.target = resolved;
    cache.time = time;
    cache.x = a.x;
    cache.y = a.y;
    cache.yaw = a.yaw;
    cache.z = a.z;
  }
  return resolved;
}
