/**
 * ============================================================================
 * SYSTÈME INTELLIGENT DE DÉCISION D'ATTAQUE, TACTIQUE & VIE SOCIALE PNJ
 * ============================================================================
 *
 * Quatre rôles distincts dans un monde 100 % PNJ :
 *  - `citizen`  : habitant civil non armé, mène ses routines quotidiennes, salue ou
 *                 applaudit selon la réputation, discute via choix [1]/[2], et court
 *                 se réfugier À L'INTÉRIEUR des bâtiments (`sheltering`) en fusillade ;
 *  - `defender` : citoyen armé / milicien d'Owl, protège le joueur, utilise couvert
 *                 et contournement en combat ;
 *  - `ally`     : équipier Sentinelle Blackowl, couvre et manœuvre tactiquement ;
 *  - `enemy`    : hostile de faction (5 factions) doté d'une jauge d'agression
 *                 (`calm` → `wary` → `hostile` / `flanking` / `taking_cover`) et d'un
 *                 appel de renforts radio (`shouldCallBackup`).
 */

import type { DistrictId } from '../types.ts';

export type NpcRole = 'citizen' | 'defender' | 'ally' | 'enemy';

export type NpcPosture =
  | 'calm'
  | 'wary'
  | 'hostile'
  | 'defending'
  | 'fleeing'
  | 'following'
  | 'sheltering'
  | 'taking_cover'
  | 'flanking'
  | 'celebrating';

export type SocialMood = 'neutral' | 'friendly' | 'wary' | 'celebrating';

export interface ThreatInput {
  role: NpcRole;
  currentPosture: NpcPosture;
  aggro: number; // 0..1
  distanceToPlayer: number;
  canSeePlayer: boolean;
  playerAimingAtNpc: boolean;
  playerFiredRecently: boolean;
  damagedByPlayerRecently: boolean;
  damagedByEnemyRecently: boolean;
  nearbyHostileCount: number;
  shootoutActive: boolean;
  districtDanger: 0 | 1 | 2 | 3;
  districtReputation: number; // -100..+100
  recruited: boolean;
  dt: number;
  hpRatio?: number;
  reloading?: boolean;
  recentlyWonShootout?: boolean;
  alliedAlertNearby?: boolean;
  nearbyOpponentCount?: number;
  /** Provocation explicite du joueur (visée maintenue, tir proche, dégâts, prime). */
  provoked?: boolean;
  /** Escarmouche PNJ-PNJ lointaine, sans implication du joueur. */
  ambientSkirmish?: boolean;
}

export interface ThreatDecision {
  posture: NpcPosture;
  aggro: number;
  shouldAttackPlayer: boolean;
  shouldAttackEnemies: boolean;
  shouldWarnPlayer: boolean;
  shouldFlee: boolean;
  shouldShelter: boolean;
  shouldSeekCover: boolean;
  shouldFlank: boolean;
  shouldCallBackup: boolean;
  socialMood: SocialMood;
}

/**
 * Évalue la décision intelligente et tactique d'un PNJ.
 * Fonction pure, déterministe et couverte par tests unitaires.
 */
export function evaluateNpcDecision(input: ThreatInput): ThreatDecision {
  const {
    role,
    currentPosture,
    distanceToPlayer,
    canSeePlayer,
    playerAimingAtNpc,
    playerFiredRecently,
    damagedByPlayerRecently,
    damagedByEnemyRecently,
    nearbyHostileCount,
    shootoutActive,
    districtDanger,
    districtReputation,
    recruited,
    dt,
    hpRatio = 1,
    reloading = false,
    recentlyWonShootout = false,
    alliedAlertNearby = false,
    nearbyOpponentCount = 0,
    ambientSkirmish = false,
  } = input;
  const provoked =
    input.provoked ??
    (damagedByPlayerRecently ||
      (canSeePlayer && playerAimingAtNpc && distanceToPlayer < 22) ||
      (canSeePlayer && playerFiredRecently && distanceToPlayer < 25));

  let aggro = Math.max(0, Math.min(1, input.aggro));
  const baseMood: SocialMood =
    recentlyWonShootout && distanceToPlayer < 45
      ? 'celebrating'
      : districtReputation >= 25
        ? 'friendly'
        : districtReputation <= -20
          ? 'wary'
          : 'neutral';

  // ── 1. CITOYEN CIVIL ──
  if (role === 'citizen') {
    const panic =
      damagedByPlayerRecently ||
      damagedByEnemyRecently ||
      (shootoutActive && distanceToPlayer < 48) ||
      (nearbyHostileCount > 0 && distanceToPlayer < 38) ||
      (playerAimingAtNpc && distanceToPlayer < 12 && districtReputation < 0);
    if (panic) {
      return {
        posture: 'sheltering',
        aggro: 0,
        shouldAttackPlayer: false,
        shouldAttackEnemies: false,
        shouldWarnPlayer: false,
        shouldFlee: true,
        shouldShelter: true,
        shouldSeekCover: false,
        shouldFlank: false,
        shouldCallBackup: false,
        socialMood: 'wary',
      };
    }
    if (recentlyWonShootout && distanceToPlayer < 36) {
      return {
        posture: 'celebrating',
        aggro: 0,
        shouldAttackPlayer: false,
        shouldAttackEnemies: false,
        shouldWarnPlayer: false,
        shouldFlee: false,
        shouldShelter: false,
        shouldSeekCover: false,
        shouldFlank: false,
        shouldCallBackup: false,
        socialMood: 'celebrating',
      };
    }
    return {
      posture: 'calm',
      aggro: 0,
      shouldAttackPlayer: false,
      shouldAttackEnemies: false,
      shouldWarnPlayer: false,
      shouldFlee: false,
      shouldShelter: false,
      shouldSeekCover: false,
      shouldFlank: false,
      shouldCallBackup: false,
      socialMood: baseMood,
    };
  }

  // ── 2. CITOYEN DÉFENSEUR / ÉQUIPIER ALLIÉ ──
  if (role === 'defender' || role === 'ally') {
    if (damagedByPlayerRecently) {
      return {
        posture: 'hostile',
        aggro: 1,
        shouldAttackPlayer: true,
        shouldAttackEnemies: false,
        shouldWarnPlayer: false,
        shouldFlee: false,
        shouldShelter: false,
        shouldSeekCover: hpRatio < 0.4,
        shouldFlank: false,
        shouldCallBackup: false,
        socialMood: 'wary',
      };
    }
    const combat =
      nearbyHostileCount > 0 ||
      damagedByEnemyRecently ||
      (shootoutActive && distanceToPlayer < 65);
    if (combat) {
      const needCover = hpRatio < 0.45 || reloading;
      const canFlank = !needCover && nearbyHostileCount >= 2;
      return {
        posture: needCover ? 'taking_cover' : canFlank ? 'flanking' : 'defending',
        aggro: 0,
        shouldAttackPlayer: false,
        shouldAttackEnemies: true,
        shouldWarnPlayer: false,
        shouldFlee: false,
        shouldShelter: false,
        shouldSeekCover: needCover,
        shouldFlank: canFlank,
        shouldCallBackup: false,
        socialMood: baseMood,
      };
    }
    // Seuls les défenseurs explicitement recrutés via dialogue suivent le joueur ; les autres patrouillent leur quartier
    return {
      posture: recruited ? 'following' : 'calm',
      aggro: 0,
      shouldAttackPlayer: false,
      shouldAttackEnemies: false,
      shouldWarnPlayer: false,
      shouldFlee: false,
      shouldShelter: false,
      shouldSeekCover: false,
      shouldFlank: false,
      shouldCallBackup: false,
      socialMood: baseMood,
    };
  }

  // ── 3. OPPOSANT DE FACTION : COMBAT MUTUEL (JOUEUR + DÉFENSEURS) + COUVERT + CONTOURNEMENT ──
  if (damagedByPlayerRecently) {
    const needCover = hpRatio < 0.42 || reloading;
    return {
      posture: needCover ? 'taking_cover' : 'hostile',
      aggro: 1,
      shouldAttackPlayer: true,
      shouldAttackEnemies: nearbyOpponentCount > 0,
      shouldWarnPlayer: false,
      shouldFlee: false,
      shouldShelter: false,
      shouldSeekCover: needCover,
      shouldFlank: !needCover && distanceToPlayer > 14 && distanceToPlayer < 34,
      shouldCallBackup: currentPosture !== 'hostile' && currentPosture !== 'flanking' && currentPosture !== 'taking_cover',
      socialMood: 'wary',
    };
  }

  const repModifier = districtReputation >= 40 ? -0.18 : districtReputation <= -25 ? 0.25 : 0;
  // La vue seule ne déclenche plus l'attaque : elle installe au plus une
  // méfiance lente. Il faut une provocation explicite (visée maintenue, tir
  // proche, dégâts, prime) ou une escarmouche PNJ-PNJ scriptée.
  let rate = -0.14;
  if (provoked) {
    rate = 1.45;
  } else if (ambientSkirmish) {
    rate = nearbyOpponentCount > 0 ? 1.25 : 0.28;
  } else if (canSeePlayer) {
    rate = distanceToPlayer < 30 ? 0.14 + repModifier * 0.2 : 0.05;
  }

  aggro = Math.max(0, Math.min(1, aggro + rate * dt));

  const wasInCombat =
    currentPosture === 'hostile' || currentPosture === 'flanking' || currentPosture === 'taking_cover';

  if ((provoked || ambientSkirmish) && (aggro >= 0.78 || (wasInCombat && aggro >= 0.35))) {
    const needCover = hpRatio < 0.42 || reloading;
    const doFlank = !needCover && distanceToPlayer > 12 && distanceToPlayer < 34;
    return {
      posture: needCover ? 'taking_cover' : doFlank ? 'flanking' : 'hostile',
      aggro,
      shouldAttackPlayer: provoked && (canSeePlayer || distanceToPlayer < 42),
      shouldAttackEnemies: (provoked || ambientSkirmish) && nearbyOpponentCount > 0,
      shouldWarnPlayer: false,
      shouldFlee: false,
      shouldShelter: false,
      shouldSeekCover: needCover,
      shouldFlank: doFlank,
      shouldCallBackup: !wasInCombat,
      socialMood: 'wary',
    };
  }

  if (aggro >= 0.28) {
    return {
      posture: 'wary',
      aggro,
      shouldAttackPlayer: false,
      shouldAttackEnemies: false,
      shouldWarnPlayer: currentPosture === 'calm',
      shouldFlee: false,
      shouldShelter: false,
      shouldSeekCover: false,
      shouldFlank: false,
      shouldCallBackup: false,
      socialMood: 'wary',
    };
  }

  return {
    posture: 'calm',
    aggro,
    shouldAttackPlayer: false,
    shouldAttackEnemies: false,
    shouldWarnPlayer: false,
    shouldFlee: false,
    shouldShelter: false,
    shouldSeekCover: false,
    shouldFlank: false,
    shouldCallBackup: false,
    socialMood: 'neutral',
  };
}

export const DISTRICT_NPC_RATIO: Record<
  DistrictId,
  { citizens: number; defenders: number; allies: number; enemies: number }
> = {
  owl: { citizens: 36, defenders: 10, allies: 5, enemies: 7 },
  sylva: { citizens: 22, defenders: 7, allies: 5, enemies: 12 },
  givremur: { citizens: 18, defenders: 6, allies: 5, enemies: 13 },
  apex_chantier: { citizens: 24, defenders: 8, allies: 5, enemies: 15 },
  port_aigue: { citizens: 24, defenders: 7, allies: 5, enemies: 13 },
  braise: { citizens: 16, defenders: 6, allies: 5, enemies: 16 },
  foret_est: { citizens: 14, defenders: 4, allies: 0, enemies: 0 },
  montagnes_ouest: { citizens: 12, defenders: 4, allies: 0, enemies: 0 },
  lac_nord: { citizens: 16, defenders: 4, allies: 0, enemies: 0 },
  zoo_sud: { citizens: 28, defenders: 6, allies: 0, enemies: 0 },
};
