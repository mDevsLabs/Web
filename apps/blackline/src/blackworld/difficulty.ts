/**
 * Difficulté de BlackWorld (Facile / Normal / Difficile), modifiable à tout moment.
 * Module pur : il ne fait que décrire les réglages ; chaque système (IA, escouades,
 * fusillades, missions, boutique, véhicules) lit le profil courant au moment voulu,
 * ce qui permet un changement à chaud sans recharger la partie.
 *
 * À ne pas confondre avec `Difficulty` (recrue / opérateur / vétéran, mode Classique)
 * ni avec `MissionDifficulty` (standard / vétéran / élite, rang d'un contrat).
 */

import type { Difficulty } from '../types.ts';

export type BlackWorldDifficulty = 'easy' | 'normal' | 'hard';

export const BLACKWORLD_DIFFICULTIES: readonly BlackWorldDifficulty[] = ['easy', 'normal', 'hard'];
export const DEFAULT_BLACKWORLD_DIFFICULTY: BlackWorldDifficulty = 'normal';

export interface BlackWorldDifficultyProfile {
  id: BlackWorldDifficulty;
  label: string;
  description: string;
  /** Profil de base du cerveau des PNJ armés (précision, délai de réaction, vue). */
  ai: Difficulty;
  /** Multiplicateur de l'erreur de visée ennemie (< 1 = plus précis). */
  enemySpreadMult: number;
  /** Multiplicateur du délai de réaction ennemi (< 1 = plus rapide). */
  reactionMult: number;
  /** Multiplicateur de la distance de repérage des ennemis. */
  sightMult: number;
  /** Plafond de combattants simultanés (escouades + fusillades). */
  maxCombatants: number;
  /** Multiplicateur du nombre d'ennemis par vague / fusillade. */
  enemyCountMult: number;
  /** Multiplicateur des prix de la boutique (appliqué à l'achat, prix payé mémorisé). */
  shopPriceMult: number;
  /** Multiplicateur des gains de BW, d'XP et de score. */
  rewardMult: number;
  /** Multiplicateur des délais de mission / fusillade (> 1 = plus de temps). */
  timeLimitMult: number;
  /** Multiplicateur des points de vie des véhicules. */
  vehicleHealthMult: number;
}

export const BLACKWORLD_DIFFICULTY_PROFILES: Readonly<Record<BlackWorldDifficulty, BlackWorldDifficultyProfile>> = {
  easy: {
    id: 'easy',
    label: 'Facile',
    description: 'Ennemis moins nombreux et moins précis, boutique moins chère, plus de temps.',
    ai: 'recruit',
    enemySpreadMult: 1.35,
    reactionMult: 1.4,
    sightMult: 0.85,
    maxCombatants: 9,
    enemyCountMult: 0.7,
    shopPriceMult: 0.85,
    rewardMult: 1,
    timeLimitMult: 1.3,
    vehicleHealthMult: 1.4,
  },
  normal: {
    id: 'normal',
    label: 'Normal',
    description: "L'expérience prévue : équilibre entre tension et progression.",
    ai: 'regular',
    enemySpreadMult: 1,
    reactionMult: 1,
    sightMult: 1,
    maxCombatants: 12,
    enemyCountMult: 1,
    shopPriceMult: 1,
    rewardMult: 1,
    timeLimitMult: 1,
    vehicleHealthMult: 1,
  },
  hard: {
    id: 'hard',
    label: 'Difficile',
    description: 'Ennemis nombreux, rapides et précis, prix plus élevés, mais récompenses ×1,5.',
    ai: 'veteran',
    enemySpreadMult: 0.8,
    reactionMult: 0.75,
    sightMult: 1.15,
    maxCombatants: 15,
    enemyCountMult: 1.35,
    shopPriceMult: 1.2,
    rewardMult: 1.5,
    timeLimitMult: 0.8,
    vehicleHealthMult: 0.75,
  },
};

export function isBlackWorldDifficulty(value: unknown): value is BlackWorldDifficulty {
  return typeof value === 'string' && (BLACKWORLD_DIFFICULTIES as readonly string[]).includes(value);
}

/** Valeur inconnue, absente ou corrompue → Normal. */
export function normalizeBlackWorldDifficulty(value: unknown): BlackWorldDifficulty {
  return isBlackWorldDifficulty(value) ? value : DEFAULT_BLACKWORLD_DIFFICULTY;
}

export function difficultyProfile(value: unknown): BlackWorldDifficultyProfile {
  return BLACKWORLD_DIFFICULTY_PROFILES[normalizeBlackWorldDifficulty(value)];
}

function roundTo(value: number, step: number): number {
  return Math.max(0, Math.round(value / step) * step);
}

/** Gain de BW / XP / score selon la difficulté (arrondi au pas, jamais négatif). */
export function scaleReward(base: number, difficulty: unknown, step = 5): number {
  if (!(base > 0)) return 0;
  const mult = difficultyProfile(difficulty).rewardMult;
  // Multiplicateur neutre : on conserve la valeur exacte (pas d'arrondi parasite).
  return mult === 1 ? base : Math.max(step, roundTo(base * mult, step));
}

/** Prix boutique selon la difficulté ; un article gratuit reste gratuit. */
export function scaleShopPrice(base: number, difficulty: unknown): number {
  if (!(base > 0)) return 0;
  return Math.max(5, roundTo(base * difficultyProfile(difficulty).shopPriceMult, 5));
}

/** Délai de mission en secondes (au moins 20 s). */
export function scaleTimeLimit(seconds: number, difficulty: unknown): number {
  if (!(seconds > 0)) return seconds;
  return Math.max(20, Math.round(seconds * difficultyProfile(difficulty).timeLimitMult));
}

/** Nombre d'ennemis d'une vague (au moins 1 si la vague en prévoyait). */
export function scaleEnemyCount(base: number, difficulty: unknown): number {
  if (!(base > 0)) return 0;
  return Math.max(1, Math.round(base * difficultyProfile(difficulty).enemyCountMult));
}

/** Points de vie d'un véhicule. */
export function scaleVehicleHealth(base: number, difficulty: unknown): number {
  return Math.max(1, Math.round(base * difficultyProfile(difficulty).vehicleHealthMult));
}
