/**
 * Éléments réactifs et destructibles des arènes classiques :
 * - Bidons explosifs (`barrel`) avec PV, phase d'embrasement (0,55 s), réaction en chaîne,
 *   dégâts radiaux, souffle (`blastKnockback`), secousse caméra, débris physiques et retrait du collider.
 * - Épaves de voitures/fourgonnettes : gerbe de fumée noire si touchées au moteur.
 */
import type * as T from 'three';
import type { Actor } from '../ai.ts';
import { clamp, distance, visible } from '../math.ts';
import type { Box, Prop, Vec3 } from '../types.ts';
import { addKnockback, blastExposure, blastFalloff, blastKnockback, blastShake, coverFactor } from './blast.ts';

export const BARREL_DEFAULT_HP = 45;
export const BARREL_IGNITE_HP = 20;
export const BARREL_FUSE = 0.55;
export const BARREL_BLAST_RADIUS = 7.2;
export const BARREL_MAX_DAMAGE = 128;

export interface BarrelState {
  id: string;
  prop: Prop;
  hp: number;
  burning: boolean;
  fuse: number;
  exploded: boolean;
  lastAttacker: Actor | null;
  smokeTimer: number;
}

export interface ClassicBlastHooks {
  actors: Actor[];
  props: Prop[];
  player: Actor;
  barrelMeshes?: Map<string, T.Group>;
  onDamage: (target: Actor, amount: number, source: Actor) => void;
  onShake?: (amount: number) => void;
  onExplosionVisual?: (pos: Vec3, radius: number) => void;
  onIgniteSmoke?: (pos: Vec3) => void;
  onExplosionAudio?: (distToPlayer: number) => void;
  onNoise?: (pos: Vec3, radius: number, team: 0 | 1) => void;
}

export class ClassicDestructibles {
  readonly barrels = new Map<string, BarrelState>();

  constructor(props: Prop[]) {
    for (const p of props) {
      if (p.kind !== 'barrel' || !p.barrelId) continue;
      this.barrels.set(p.barrelId, {
        id: p.barrelId,
        prop: p,
        hp: p.hp ?? BARREL_DEFAULT_HP,
        burning: false,
        fuse: BARREL_FUSE,
        exploded: false,
        lastAttacker: null,
        smokeTimer: 0,
      });
    }
  }

  /** Applique un tir sur un bidon. Retourne `true` si la cible était un bidon actif. */
  hitBarrel(box: Box, dmg: number, attacker: Actor, hooks: ClassicBlastHooks): boolean {
    if (box.kind !== 'barrel' || !box.barrelId) return false;
    const state = this.barrels.get(box.barrelId);
    if (!state || state.exploded) return false;

    state.hp = Math.max(0, state.hp - dmg);
    state.lastAttacker = attacker;
    if (state.hp <= 0) {
      this.detonate(state, hooks);
    } else if (state.hp <= BARREL_IGNITE_HP && !state.burning) {
      state.burning = true;
      state.fuse = BARREL_FUSE;
      hooks.onIgniteSmoke?.({ x: state.prop.x, y: (state.prop.y ?? 0) + state.prop.h, z: state.prop.z });
    }
    return true;
  }

  /** Propage une explosion (grenade, roquette ou autre bidon) aux bidons voisins. */
  applyBlastAt(origin: Vec3, radius: number, attacker: Actor, hooks: ClassicBlastHooks): void {
    for (const state of this.barrels.values()) {
      if (state.exploded) continue;
      const d = Math.hypot(state.prop.x - origin.x, state.prop.z - origin.z);
      if (d > radius + 0.6) continue;
      state.lastAttacker = attacker;
      if (d < radius * 0.65) {
        state.burning = true;
        state.fuse = Math.min(state.fuse, 0.18);
      } else {
        state.hp = Math.max(0, state.hp - 30);
        if (state.hp <= BARREL_IGNITE_HP) state.burning = true;
      }
    }
  }

  private updateTick = 0;

  update(dt: number, hooks: ClassicBlastHooks): void {
    // BL-32 : boucle directe sans snapshot allouant ; un drapeau de génération garantit
    // qu'un bidon enflammé pendant ce pas n'est traité qu'au pas suivant.
    const tick = ++this.updateTick;
    for (const state of this.barrels.values()) {
      if (!state.exploded && state.burning) (state as BarrelState & { burnTick?: number }).burnTick = tick;
    }
    for (const state of this.barrels.values()) {
      if (state.exploded || !state.burning || (state as BarrelState & { burnTick?: number }).burnTick !== tick) continue;
      state.fuse -= dt;
      state.smokeTimer -= dt;
      if (state.smokeTimer <= 0) {
        state.smokeTimer = 0.08;
        hooks.onIgniteSmoke?.({ x: state.prop.x, y: (state.prop.y ?? 0) + state.prop.h * 0.95, z: state.prop.z });
      }
      if (state.fuse <= 0) {
        this.detonate(state, hooks);
      }
    }
  }

  private detonate(state: BarrelState, hooks: ClassicBlastHooks): void {
    if (state.exploded) return;
    state.exploded = true;
    state.burning = false;
    state.prop.solid = false;

    const mesh = hooks.barrelMeshes?.get(state.id);
    if (mesh) mesh.visible = false;

    const origin: Vec3 = { x: state.prop.x, y: (state.prop.y ?? 0) + 0.55, z: state.prop.z };
    const source = state.lastAttacker ?? hooks.player;

    hooks.onExplosionVisual?.(origin, BARREL_BLAST_RADIUS);
    hooks.onExplosionAudio?.(distance(origin, hooks.player));
    hooks.onNoise?.(origin, 58, source.team);

    const shake = blastShake(distance(origin, hooks.player), BARREL_BLAST_RADIUS * 1.45);
    if (shake > 0) hooks.onShake?.(shake);

    for (const actor of hooks.actors) {
      if (!actor.alive) continue;
      const d = Math.hypot(actor.x - origin.x, actor.y + 0.8 - origin.y, actor.z - origin.z);
      if (d >= BARREL_BLAST_RADIUS) continue;
      const falloff = blastFalloff(d, BARREL_BLAST_RADIUS);
      const exposure = blastExposure(origin, actor, actor.crouch, (from, to) => visible(from, to, hooks.props));
      const dmg = BARREL_MAX_DAMAGE * falloff * coverFactor(exposure);
      const knock = blastKnockback(actor, origin, BARREL_BLAST_RADIUS, exposure, 7.5);
      const merged = addKnockback({ x: actor.knockX ?? 0, z: actor.knockZ ?? 0 }, knock);
      actor.knockX = merged.x;
      actor.knockZ = merged.z;
      if (dmg > 0) hooks.onDamage(actor, clamp(dmg, 1, 200), source);
    }

    // Réaction en chaîne vers les bidons voisins
    this.applyBlastAt(origin, BARREL_BLAST_RADIUS * 0.85, source, hooks);
  }
}
