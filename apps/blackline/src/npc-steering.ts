import type { Actor } from './ai.ts';
const steerOut = { x: 0, z: 0 };
export function steerCrowd(actor: Actor, x: number, z: number, actors: readonly Actor[], out = steerOut) {
  const speed = Math.hypot(x, z);
  if (speed < .1) {
    out.x = x;
    out.z = z;
    return out;
  }
  const fx = x / speed;
  const fz = z / speed;
  for (let i = 0; i < actors.length; i++) {
    const other = actors[i];
    if (other === actor || !other.alive || Math.abs(other.y - actor.y) > 1.4) continue;
    const dx = other.x - actor.x;
    const dz = other.z - actor.z;
    const ahead = dx * fx + dz * fz;
    const lateral = dx * fz - dz * fx;
    if (ahead > .1 && ahead < 1.9 && Math.abs(lateral) < .8) {
      const side = Math.abs(lateral) > .15 ? (lateral > 0 ? -1 : 1) : (actor.id < other.id ? -1 : 1);
      const force = (1.9 - ahead) * .48;
      x += fz * side * force;
      z -= fx * side * force;
    }
  }
  out.x = x;
  out.z = z;
  return out;
}
