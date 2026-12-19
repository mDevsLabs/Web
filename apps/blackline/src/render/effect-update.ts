import * as T from 'three';
import { tracerSegment } from '../combat-motion.ts';
import type { Effects } from '../effects.ts';
import type { Vec3 } from '../types.ts';

type Particle = { life: number; max: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; gravity: number };
type Tracer = { width?: number; mesh: T.Mesh; age: number; fresh: boolean; from: Vec3; to: Vec3 };
const up = new T.Vector3(0, 1, 0);
const dirtyFlags = new WeakMap<Effects, { particles: boolean; smoke: boolean; shells: boolean }>();

function flagsFor(fx: Effects) {
  let entry = dirtyFlags.get(fx);
  if (!entry) {
    entry = { particles: true, smoke: true, shells: true };
    dirtyFlags.set(fx, entry);
  }
  return entry;
}

export function update(this: Effects, dt: number) {
  const prev = flagsFor(this);
  let anyParticles = false;
  for (let i = 0; i < this.particles.length; i++) {
    const p = this.particles[i];
    if (p.life <= 0) continue;
    anyParticles = true;
    this.integrate(p, dt);
    this.dummy.position.set(p.x, p.y, p.z);
    this.dummy.rotation.set(p.life * 13, p.life * 9, 0);
    this.dummy.scale.setScalar(p.life > 0 ? p.size * Math.min(1, p.life / 0.15) : 0);
    this.dummy.updateMatrix();
    this.pool.setMatrixAt(i, this.dummy.matrix);
  }
  this.pool.visible = anyParticles;
  if (anyParticles || prev.particles) {
    if (!anyParticles && prev.particles) {
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      for (let i = 0; i < this.particles.length; i++) this.pool.setMatrixAt(i, this.dummy.matrix);
    }
    this.pool.instanceMatrix.needsUpdate = true;
    prev.particles = anyParticles;
  }

  let anySmoke = false;
  const g = this.smokeCloud.geometry;
  const pos = g.attributes.position as T.BufferAttribute;
  const size = g.attributes.aSize as T.BufferAttribute;
  const alpha = g.attributes.aAlpha as T.BufferAttribute;
  const tint = g.attributes.aTint as T.BufferAttribute;
  for (let i = 0; i < this.smoke.length; i++) {
    const p = this.smoke[i];
    if (p.life <= 0) continue;
    anySmoke = true;
    this.integrate(p, dt);
    const age = 1 - p.life / p.max;
    pos.setXYZ(i, p.x, p.y, p.z);
    size.setX(i, p.size * (1 + age * 2));
    alpha.setX(i, p.life > 0 ? Math.min(1, age * 8) * Math.min(1, p.life / 0.3) * 0.28 : 0);
    tint.setXYZ(i, p.color.r, p.color.g, p.color.b);
  }
  this.smokeCloud.visible = anySmoke;
  if (anySmoke || prev.smoke) {
    if (!anySmoke && prev.smoke) {
      for (let i = 0; i < this.smoke.length; i++) alpha.setX(i, 0);
    }
    pos.needsUpdate = true;
    size.needsUpdate = true;
    alpha.needsUpdate = true;
    tint.needsUpdate = true;
    prev.smoke = anySmoke;
  }
  this.smokeCloud.material.uniforms.time.value += dt;

  let anyShells = false;
  for (let i = 0; i < this.shells.length; i++) {
    const s = this.shells[i];
    if (s.life <= 0) continue;
    anyShells = true;
    this.integrate(s, dt);
    s.rotation += s.spin * dt;
    this.dummy.position.set(s.x, s.y, s.z);
    this.dummy.rotation.set(s.rotation, s.rotation * 0.6, s.rotation * 0.3);
    this.dummy.scale.setScalar(s.life > 0 ? 1 : 0);
    this.dummy.updateMatrix();
    this.shellPool.setMatrixAt(i, this.dummy.matrix);
  }
  this.shellPool.visible = anyShells;
  if (anyShells || prev.shells) {
    if (!anyShells && prev.shells) {
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      for (let i = 0; i < this.shells.length; i++) this.shellPool.setMatrixAt(i, this.dummy.matrix);
    }
    this.shellPool.instanceMatrix.needsUpdate = true;
    prev.shells = anyShells;
  }

  for (let i = 0; i < this.tracers.length; i++) {
    const t = this.tracers[i];
    if (t.age >= 0.05) continue;
    if (t.fresh) {
      t.fresh = false;
      continue;
    }
    t.age += dt;
    if (t.age >= 0.05) {
      t.mesh.visible = false;
      continue;
    }
    const segment = tracerSegment(t.from, t.to, Math.min(0.035, t.age + 0.02), 0.035);
    this.placeTracer(t, segment.start, segment.end);
  }
  for (let i = 0; i < this.marks.length; i++) {
    const m = this.marks[i];
    if (m.life > 0) {
      m.life -= dt;
      if (m.life <= 0) m.mesh.visible = false;
    }
  }
  for (let i = 0; i < this.muzzles.length; i++) {
    const m = this.muzzles[i];
    if (m.life > 0) {
      m.life -= dt;
      if (m.life <= 0) m.root.visible = false;
    }
  }
  for (let i = 0; i < this.waves.length; i++) {
    const w = this.waves[i];
    if (w.age >= 0.65) continue;
    w.age += dt;
    w.mesh.scale.setScalar(0.2 + w.age * (w.speed ?? 12));
    w.mesh.material.opacity = Math.max(0, (w.peak ?? 0.34) * (1 - w.age / 0.65));
    w.mesh.visible = w.age < 0.65;
  }
  for (let i = 0; i < this.scorches.length; i++) {
    const s = this.scorches[i];
    if (s.life > 0) {
      s.life -= dt;
      s.mesh.material.uniforms.opacity.value = 0.55 * Math.min(1, s.life / 4);
      if (s.life <= 0) s.mesh.visible = false;
    }
  }
  // BL-43 : désactive la visibilité de la lumière flash dès que son intensité devient négligeable.
  this.flash.intensity *= Math.exp(-dt * 22);
  if (this.flash.intensity < 0.05) {
    this.flash.intensity = 0;
    this.flash.visible = false;
  } else if (!this.flash.visible) {
    this.flash.visible = true;
  }
}

export function integrate(this: Effects, p: Particle, dt: number) {
  if (p.life <= 0) return;
  p.life = Math.max(0, p.life - dt);
  p.vy -= p.gravity * dt;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.z += p.vz * dt;
  if (p.y < 0.035) {
    p.y = 0.035;
    p.vy = Math.abs(p.vy) * 0.24;
    p.vx *= 0.88;
    p.vz *= 0.88;
  }
}

export function placeTracer(this: Effects, t: Tracer, a: Vec3, b: Vec3) {
  this.direction.set(b.x - a.x, b.y - a.y, b.z - a.z);
  const length = this.direction.length();
  t.mesh.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  t.mesh.scale.set(t.width ?? 1, Math.max(0.005, length), t.width ?? 1);
  if (length > 0.00001) t.mesh.quaternion.setFromUnitVectors(up, this.direction.normalize());
}
