/**
 * Séquence de lancer d'une grenade.
 *
 * POURQUOI CETTE MACHINE À ÉTATS
 *
 * `throwGrenade()` créait auparavant le projectile dans la même image que
 * l'appui : aucune main, aucun dégoupillage, aucune inertie lisible. Ici, la
 * décision est séparée en phases pures, et `releaseGrenade()` n'est appelé
 * qu'au point de relâchement. Le module ne connaît ni Three.js ni la scène :
 * les tests peuvent vérifier la chronologie et la pose de la main.
 */

import type { GrenadeKind } from './grenade-physics.ts';

export type ThrowKind = Exclude<GrenadeKind, 'rocket'>;
export type ThrowPhase = 'idle' | 'pin' | 'windup' | 'release' | 'recover';

export const THROW_PIN = 0.18;
export const THROW_WINDUP = 0.32;
export const THROW_RELEASE = 0.05;
export const THROW_RECOVER = 0.25;
export const THROW_TOTAL = THROW_PIN + THROW_WINDUP + THROW_RELEASE + THROW_RECOVER;

export interface GrenadeThrowState {
  phase: ThrowPhase;
  kind: ThrowKind | null;
  time: number;
}

export interface ThrowStep {
  state: GrenadeThrowState;
  /** Vrai exactement une fois, au passage de `windup` à `release`. */
  release: boolean;
  /** Vrai quand la séquence vient de revenir à `idle`. */
  finished: boolean;
}

export interface ThrowPose {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  /** 0 = goupille en place, 1 = goupille retirée. */
  pin: number;
  grenadeVisible: boolean;
  handVisible: boolean;
}

export function idleThrow(): GrenadeThrowState {
  return { phase: 'idle', kind: null, time: 0 };
}

export function startThrow(kind: ThrowKind): GrenadeThrowState {
  return { phase: 'pin', kind, time: 0 };
}

/** Avance la séquence d'un pas de temps. Le relâchement est signalé une seule fois. */
export function stepThrow(state: GrenadeThrowState, dt: number): ThrowStep {
  if (state.phase === 'idle') return { state, release: false, finished: false };
  let phase: ThrowPhase = state.phase;
  let time = state.time + Math.max(0, dt);
  let release = false;
  let finished = false;
  if (phase === 'pin' && time >= THROW_PIN) {
    phase = 'windup';
    time = 0;
  } else if (phase === 'windup' && time >= THROW_WINDUP) {
    phase = 'release';
    time = 0;
    release = true;
  } else if (phase === 'release' && time >= THROW_RELEASE) {
    phase = 'recover';
    time = 0;
  } else if (phase === 'recover' && time >= THROW_RECOVER) {
    phase = 'idle';
    time = 0;
    finished = true;
  }
  return {
    state: { phase, kind: phase === 'idle' ? null : state.kind, time },
    release,
    finished,
  };
}

function smooth(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped * clamped * (3 - 2 * clamped);
}

function mix(from: number, to: number, t: number): number {
  return from + (to - from) * smooth(t);
}

/**
 * Pose de la main 1P. Les coordonnées sont dans l'espace du `gunScene`, donc
 * juste devant la caméra, avec le même repère que le modèle d'arme.
 */
export function throwPose(state: GrenadeThrowState): ThrowPose {
  const phase = state.phase;
  if (phase === 'idle') {
    return {
      x: 0.28,
      y: -0.3,
      z: -0.46,
      rx: 0,
      ry: 0,
      rz: 0,
      pin: 0,
      grenadeVisible: false,
      handVisible: false,
    };
  }
  const progress = phase === 'pin'
    ? state.time / THROW_PIN
    : phase === 'windup'
      ? state.time / THROW_WINDUP
      : phase === 'release'
        ? state.time / THROW_RELEASE
        : state.time / THROW_RECOVER;

  if (phase === 'pin') {
    return {
      x: mix(0.27, 0.26, progress),
      y: mix(-0.38, -0.24, progress),
      z: mix(-0.42, -0.4, progress),
      rx: mix(0.18, 0.1, progress),
      ry: mix(-0.25, -0.18, progress),
      rz: mix(-0.2, -0.08, progress),
      pin: Math.min(1, progress * 1.35),
      grenadeVisible: true,
      handVisible: true,
    };
  }
  if (phase === 'windup') {
    return {
      x: mix(0.26, 0.33, progress),
      y: mix(-0.24, -0.17, progress),
      z: mix(-0.4, -0.22, progress),
      rx: mix(0.1, -0.34, progress),
      ry: mix(-0.18, -0.3, progress),
      rz: mix(-0.08, -0.22, progress),
      pin: 1,
      grenadeVisible: true,
      handVisible: true,
    };
  }
  if (phase === 'release') {
    return {
      x: mix(0.33, 0.12, progress),
      y: mix(-0.17, -0.02, progress),
      z: mix(-0.22, -0.66, progress),
      rx: mix(-0.34, -0.92, progress),
      ry: mix(-0.3, 0.08, progress),
      rz: mix(-0.22, 0.12, progress),
      pin: 1,
      grenadeVisible: false,
      handVisible: true,
    };
  }
  return {
    x: mix(0.12, 0.24, progress),
    y: mix(-0.02, -0.31, progress),
    z: mix(-0.66, -0.5, progress),
    rx: mix(-0.92, -0.06, progress),
    ry: mix(0.08, -0.1, progress),
    rz: mix(0.12, -0.04, progress),
    pin: 1,
    grenadeVisible: false,
    handVisible: progress < 0.92,
  };
}
