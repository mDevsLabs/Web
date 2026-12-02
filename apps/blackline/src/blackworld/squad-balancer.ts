/**
 * ============================================================================
 * ÉQUILIBREUR D'ESCOUADES & RÉPARTITION TACTIQUE SANS POINT UNIQUE
 * ============================================================================
 *
 * Lorsqu'une fusillade éclate dans Blackowl :
 *  - Empêche les PNJ de converger vers un unique point central ;
 *  - Équilibre dynamiquement les forces entre l'Équipe 0 (Joueur + Alliés + Défenseurs)
 *    et l'Équipe 1 (Opposants de faction) afin de conserver des équipes équitables
 *    (|effectif0 - effectif1| <= 1) ;
 *  - Répartit chaque combattant sur des axes distincts (couvert, flanc gauche,
 *    flanc droit, appui, assaut) avec espacement minimal garanti (>= 4,5 m).
 */

import type { Prop, Vec2 } from '../types.ts';
import { clamp, circleBlocked } from '../math.ts';
import { BLACKOWL_HALF } from './districts.ts';
import { isInHarborWater } from './city-layout.ts';
import { computeFlankPoint, findTacticalCover } from './npc-routines.ts';

export type CombatAssignmentKind = 'cover' | 'flank_left' | 'flank_right' | 'overwatch' | 'assault';

export interface CombatUnitInput {
  id: number;
  team: 0 | 1;
  x: number;
  z: number;
  hpRatio: number;
  reloading: boolean;
}

export interface BalancedSpawnOrder {
  team: 0 | 1;
  position: Vec2;
  role: CombatAssignmentKind;
}

export interface SquadBalanceResult {
  effectiveTeam0: number;
  effectiveTeam1: number;
  spawnsNeeded: BalancedSpawnOrder[];
}

export const MIN_COVER_SPACING = 4.5;

/**
 * Calcule le déficit d'effectif entre les deux camps et génère des vecteurs
 * d'apparition multi-axes sûrs pour maintenir des équipes équitables.
 */
export function computeSquadBalance(
  activeUnits: readonly CombatUnitInput[],
  focusCenter: Vec2,
  props: Prop[],
  maxTotalCombatants = 12,
  rand: () => number = Math.random
): SquadBalanceResult {
  let effectiveTeam0 = 0;
  let effectiveTeam1 = 0;
  for (const u of activeUnits) {
    if (u.team === 0) effectiveTeam0++;
    else effectiveTeam1++;
  }

  const spawnsNeeded: BalancedSpawnOrder[] = [];
  const total = effectiveTeam0 + effectiveTeam1;
  let remainingBudget = Math.max(0, maxTotalCombatants - total);

  // Cible d'équité : au moins 3 combattants par camp lors d'un accrochage, et |T0 - T1| <= 1
  const desiredFloor = Math.min(4, Math.floor(maxTotalCombatants / 2));
  let target0 = Math.max(effectiveTeam0, Math.min(desiredFloor, Math.max(effectiveTeam1, 2)));
  let target1 = Math.max(effectiveTeam1, Math.min(desiredFloor, Math.max(effectiveTeam0, 3)));

  // Réduction mutuelle si l'écart dépasse 1
  if (Math.abs(target0 - target1) > 1) {
    const mid = Math.max(target0, target1);
    target0 = mid;
    target1 = mid;
  }

  const roles: CombatAssignmentKind[] = ['flank_left', 'flank_right', 'cover', 'overwatch'];
  let attempt = 0;

  const tryQueueSpawn = (team: 0 | 1): boolean => {
    if (remainingBudget <= 0) return false;
    const baseAngle = team === 0 ? Math.PI : 0;
    for (let k = 0; k < 10; k++) {
      const spread = ((attempt % 5) - 2) * 0.58 + (rand() - 0.5) * 0.45 + k * 0.52;
      const angle = baseAngle + spread;
      const dist = 26 + rand() * 20;
      const sx = clamp(
        focusCenter.x + Math.cos(angle) * dist,
        -BLACKOWL_HALF + 16,
        BLACKOWL_HALF - 16
      );
      const sz = clamp(
        focusCenter.z + Math.sin(angle) * dist,
        -BLACKOWL_HALF + 16,
        BLACKOWL_HALF - 16
      );
      attempt++;
      if (isInHarborWater(sx, sz, 2.5)) continue;
      if (spawnsNeeded.some((s) => Math.hypot(s.position.x - sx, s.position.z - sz) < 7.5)) continue;
      if (activeUnits.some((u) => Math.hypot(u.x - sx, u.z - sz) < 12)) continue;
      if (circleBlocked({ x: sx, z: sz }, 0.7, props)) continue;
      spawnsNeeded.push({
        team,
        position: { x: sx, z: sz },
        role: roles[spawnsNeeded.length % roles.length],
      });
      remainingBudget--;
      return true;
    }
    return false;
  };

  while (effectiveTeam0 < target0 && remainingBudget > 0) {
    if (!tryQueueSpawn(0)) break;
    effectiveTeam0++;
  }
  while (effectiveTeam1 < target1 && remainingBudget > 0) {
    if (!tryQueueSpawn(1)) break;
    effectiveTeam1++;
  }

  return { effectiveTeam0, effectiveTeam1, spawnsNeeded };
}

/**
 * Assigne à un combattant un objectif tactique propre (couvert, flanc ou ligne de tir)
 * à bonne distance des positions déjà réservées par d'autres PNJ (>= MIN_COVER_SPACING).
 */
export function pickDistributedCombatGoal(
  unit: CombatUnitInput,
  threat: Vec2,
  props: Prop[],
  occupiedGoals: Vec2[]
): { goal: Vec2; kind: CombatAssignmentKind } {
  const isTooClose = (pt: Vec2) =>
    occupiedGoals.some((o) => Math.hypot(o.x - pt.x, o.z - pt.z) < MIN_COVER_SPACING);

  // 1. Priorité au couvert si blessé, en rechargement ou pair pair
  if (unit.hpRatio < 0.5 || unit.reloading || unit.id % 3 === 0) {
    const cover = findTacticalCover(unit, threat, props, 24, occupiedGoals);
    if (cover && !isTooClose(cover)) {
      occupiedGoals.push(cover);
      return { goal: cover, kind: 'cover' };
    }
  }

  // 2. Contournement latéral alterné gauche / droite
  const side: 1 | -1 = unit.id % 2 === 0 ? 1 : -1;
  const primaryFlank = computeFlankPoint(unit, threat, side, props, occupiedGoals);
  if (primaryFlank && !isTooClose(primaryFlank)) {
    occupiedGoals.push(primaryFlank);
    return { goal: primaryFlank, kind: side === 1 ? 'flank_right' : 'flank_left' };
  }

  const secondaryFlank = computeFlankPoint(unit, threat, -side as 1 | -1, props, occupiedGoals);
  if (secondaryFlank && !isTooClose(secondaryFlank)) {
    occupiedGoals.push(secondaryFlank);
    return { goal: secondaryFlank, kind: -side === 1 ? 'flank_right' : 'flank_left' };
  }

  // 3. Position de tir en arc répartie à distance de combat (11..19 m autour de la menace)
  for (let step = 0; step < 8; step++) {
    const angle = ((unit.id * 1.618 + step * 0.785) % (Math.PI * 2));
    const radius = 12 + (step % 3) * 3.5;
    const gx = clamp(threat.x + Math.cos(angle) * radius, -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14);
    const gz = clamp(threat.z + Math.sin(angle) * radius, -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14);
    const cand = { x: gx, z: gz };
    if (isInHarborWater(gx, gz, 2)) continue;
    if (isTooClose(cand) || circleBlocked(cand, 0.5, props)) continue;
    occupiedGoals.push(cand);
    return { goal: cand, kind: 'overwatch' };
  }

  return { goal: { x: unit.x, z: unit.z }, kind: 'overwatch' };
}
