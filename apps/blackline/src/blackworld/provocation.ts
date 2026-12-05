/**
 * ============================================================================
 * PROVOCATION — MÉMOIRE PURE, DÉTERMINISTE ET TESTABLE
 * ============================================================================
 *
 * La simple vue du joueur ne rend plus un PNJ hostile. Ce module centralise
 * les seules causes légitimes : visée maintenue, tir proche avec ligne de vue,
 * dégâts, mort d'un membre de la faction, prime acceptée.
 *
 * Le module ne connaît ni Three.js, ni le temps réel : toutes les dates sont
 * des secondes de jeu fournies par l'appelant.
 */

export const PROVOCATION = {
  /** Durée de visée continue nécessaire. */
  aimSeconds: 1.5,
  /** Portée maximale de la visée provocatrice. */
  aimRange: 22,
  /** Portée maximale d'un tir ressenti comme provocateur. */
  shotRange: 25,
  /** Après ce délai sans nouvel acte, l'agressivité décroît. */
  decaySeconds: 8,
  /** Retour au calme complet après ce délai, si le joueur s'est éloigné. */
  calmSeconds: 20,
  /** Distance au-delà de laquelle le calme peut revenir. */
  calmDistance: 40,
} as const;

export type ProvocationSource = 'aim' | 'shot' | 'damage' | 'faction' | 'prime';

export interface ProvocationMemory {
  /** Temps cumulé de visée sur ce PNJ. */
  aimTime: number;
  /** Dernière provocation toutes causes confondues. */
  lastProvokedAt: number;
  /** Dernier tir du joueur à portée. */
  lastShotAt: number;
  /** Derniers dégâts infligés par le joueur. */
  lastDamageAt: number;
  /** Dernière mort d'un membre de la faction. */
  lastFactionKillAt: number;
  /** Dernière prime acceptée. */
  lastPrimeAt: number;
  /** Dernière cause, utile au HUD/diagnostic. */
  source: ProvocationSource | null;
}

export function createProvocationMemory(now = -99): ProvocationMemory {
  return {
    aimTime: 0,
    lastProvokedAt: -99,
    lastShotAt: -99,
    lastDamageAt: -99,
    lastFactionKillAt: -99,
    lastPrimeAt: -99,
    source: null,
  };
}

export function provoke(memory: ProvocationMemory, now: number, source: ProvocationSource): void {
  memory.lastProvokedAt = Math.max(memory.lastProvokedAt, now);
  memory.source = source;
}

/**
 * Accumule la visée. Il faut 1,5 s continues à moins de 22 m ; dès que la
 * visée est relâchée, le compteur redescend deux fois plus vite.
 */
export function noteAim(
  memory: ProvocationMemory,
  now: number,
  dt: number,
  distance: number,
  aiming: boolean
): boolean {
  if (aiming && distance < PROVOCATION.aimRange) {
    memory.aimTime += Math.max(0, dt);
    if (memory.aimTime >= PROVOCATION.aimSeconds) {
      provoke(memory, now, 'aim');
      return true;
    }
  } else {
    memory.aimTime = Math.max(0, memory.aimTime - Math.max(0, dt) * 2);
  }
  return false;
}

export function noteShot(
  memory: ProvocationMemory,
  now: number,
  distance: number,
  lineOfSight: boolean
): boolean {
  if (!lineOfSight || distance >= PROVOCATION.shotRange) return false;
  memory.lastShotAt = now;
  provoke(memory, now, 'shot');
  return true;
}

export function noteDamage(memory: ProvocationMemory, now: number): void {
  memory.lastDamageAt = now;
  provoke(memory, now, 'damage');
}

export function noteFactionKill(memory: ProvocationMemory, now: number): void {
  memory.lastFactionKillAt = now;
  provoke(memory, now, 'faction');
}

export function notePrime(memory: ProvocationMemory, now: number): void {
  memory.lastPrimeAt = now;
  provoke(memory, now, 'prime');
}

/**
 * Le PNJ est-il encore sous le coup d'une provocation ?
 * - moins de 8 s : oui, pleinement ;
 * - 8 à 20 s : oui, mais la décision peut déjà redescendre en `wary` ;
 * - au-delà de 20 s et à plus de 40 m : non, retour au calme.
 */
export function isProvoked(memory: ProvocationMemory, now: number, distance: number): boolean {
  if (memory.lastProvokedAt < 0) return false;
  const age = now - memory.lastProvokedAt;
  return !(age > PROVOCATION.calmSeconds && distance > PROVOCATION.calmDistance);
}

/** Décroissance temporelle : la visée s'oublie après 8 s (décroissance en `dt`, indépendante du framerate). */
export function tickProvocation(
  memory: ProvocationMemory,
  now: number,
  distance: number,
  dt = 0
): boolean {
  if (now - memory.lastProvokedAt > PROVOCATION.decaySeconds) {
    // Décroissance en `dt` (indépendante du framerate) ; repli sur 0,5 par appel
    // quand l'appelant ne fournit pas de `dt` (compat. historique + tests).
    memory.aimTime = Math.max(0, memory.aimTime - (dt > 0 ? dt * 2 : 0.5));
  }
  if (now - memory.lastProvokedAt > PROVOCATION.calmSeconds && distance > PROVOCATION.calmDistance) {
    memory.lastProvokedAt = -99;
    memory.aimTime = 0;
    memory.source = null;
    return false;
  }
  return isProvoked(memory, now, distance);
}
