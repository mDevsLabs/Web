import type { TierKey } from "@/lib/plans/tier-limits";

/**
 * Configuration UNIQUE de Deep Research et des quotas d'indexation des connecteurs.
 *
 * Aucune autre constante de profondeur, budget tokens, durée max ou quota
 * d'index ne doit être écrite ailleurs. Les valeurs commerciales marquées
 * `PLACEHOLDER_*` sont des défauts sûrs temporaires à ajuster par Mathias
 * avant l'ouverture commerciale générale.
 */

export const DEEP_RESEARCH_DEPTHS = ["fast", "standard", "deep"] as const;
export type DeepResearchDepth = (typeof DEEP_RESEARCH_DEPTHS)[number];

export type DeepResearchDepthConfig = {
  description: string;
  /** Estimation affichée dans la jauge avant lancement (en jetons). */
  estimatedTokens: number;
  label: string;
  maxAngles: number;
  maxDurationMs: number;
  maxFollowupRounds: number;
  maxParallelRequests: number;
  maxQueries: number;
  maxSourcesRead: number;
  maxTokensBudget: number;
};

/**
 * PLACEHOLDER_DEPTH_CONFIG : budgets techniques par profondeur.
 * Ajuster les coûts/plafonds selon la télémétrie réelle de consommation.
 */
export const DEEP_RESEARCH_DEPTH_CONFIG: Record<
  DeepResearchDepth,
  DeepResearchDepthConfig
> = {
  deep: {
    description:
      "Investigation complète multi-sources avec recoupements, contradictions et relances d'angles morts.",
    estimatedTokens: 180_000,
    label: "Approfondi",
    maxAngles: 7,
    maxDurationMs: 600_000, // 10 min
    maxFollowupRounds: 2,
    maxParallelRequests: 5,
    maxQueries: 28,
    maxSourcesRead: 40,
    maxTokensBudget: 320_000,
  },
  fast: {
    description:
      "Synthèse rapide et sourcée sur un sujet ciblé (quelques sources fiables).",
    estimatedTokens: 35_000,
    label: "Rapide",
    maxAngles: 3,
    maxDurationMs: 120_000, // 2 min
    maxFollowupRounds: 0,
    maxParallelRequests: 3,
    maxQueries: 8,
    maxSourcesRead: 10,
    maxTokensBudget: 70_000,
  },
  standard: {
    description:
      "Rapport structuré équilibré couvrant web, espace personnel et connecteurs sélectionnés.",
    estimatedTokens: 90_000,
    label: "Standard",
    maxAngles: 5,
    maxDurationMs: 300_000, // 5 min
    maxFollowupRounds: 1,
    maxParallelRequests: 4,
    maxQueries: 16,
    maxSourcesRead: 22,
    maxTokensBudget: 160_000,
  },
};

export type DeepResearchTierPolicy = {
  /** Profondeurs autorisées pour ce forfait. */
  allowedDepths: readonly DeepResearchDepth[];
  /**
   * PLACEHOLDER commercial : nombre max de recherches approfondies par semaine.
   * `null` = limité uniquement par le quota global hebdomadaire en jetons.
   */
  weeklyRunLimit: number | null;
  /** PlaceHolder commercial : jobs actifs simultanés max. */
  maxConcurrentJobs: number;
};

/**
 * PLACEHOLDER_DEEP_RESEARCH_TIER_POLICIES :
 * Free est volontairement borné ; Plus/Pro/Max puisent dans le quota global
 * hebdomadaire (`TIER_LIMITS.*.chatWeeklyTokens`). À régler par Mathias.
 */
export const DEEP_RESEARCH_TIER_POLICIES: Record<
  TierKey,
  DeepResearchTierPolicy
> = {
  free: {
    allowedDepths: ["fast", "standard"],
    maxConcurrentJobs: 1,
    weeklyRunLimit: 3, // PLACEHOLDER à régler par Mathias
  },
  max: {
    allowedDepths: ["fast", "standard", "deep"],
    maxConcurrentJobs: 4,
    weeklyRunLimit: null, // Quota global hebdomadaire uniquement
  },
  plus: {
    allowedDepths: ["fast", "standard", "deep"],
    maxConcurrentJobs: 2,
    weeklyRunLimit: null, // Quota global hebdomadaire uniquement
  },
  pro: {
    allowedDepths: ["fast", "standard", "deep"],
    maxConcurrentJobs: 3,
    weeklyRunLimit: null, // Quota global hebdomadaire uniquement
  },
};

export type ConnectorIndexTierLimits = {
  /** PLACEHOLDER commercial : nombre maximal d'éléments indexés par connecteur. */
  maxItemsPerProvider: number;
  /** PLACEHOLDER commercial : nombre maximal d'éléments indexés tous connecteurs confondus. */
  maxItemsTotal: number;
  /** Taille max stockée par extrait (octets UTF-8). */
  maxExcerptBytes: number;
  /** PLACEHOLDER commercial : volume maximal d'index par utilisateur (octets). */
  maxBytesTotal: number;
  /** Intervalle minimal entre deux syncs automatiques hors webhook (ms). */
  minAutoSyncIntervalMs: number;
};

const HOUR_MS = 60 * 60 * 1000;
const MiB = 1024 * 1024;

/**
 * PLACEHOLDER_CONNECTOR_INDEX_LIMITS :
 * Bornes conservatives pour maîtriser le stockage et les CU-hours. À régler
 * par Mathias si besoin.
 */
export const CONNECTOR_INDEX_TIER_LIMITS: Record<
  TierKey,
  ConnectorIndexTierLimits
> = {
  free: {
    maxBytesTotal: 10 * MiB, // PLACEHOLDER à régler par Mathias
    maxExcerptBytes: 4000,
    maxItemsPerProvider: 250, // PLACEHOLDER à régler par Mathias
    maxItemsTotal: 600, // PLACEHOLDER à régler par Mathias
    minAutoSyncIntervalMs: 24 * HOUR_MS,
  },
  max: {
    maxBytesTotal: 200 * MiB, // PLACEHOLDER à régler par Mathias
    maxExcerptBytes: 12_000,
    maxItemsPerProvider: 5000, // PLACEHOLDER à régler par Mathias
    maxItemsTotal: 15_000, // PLACEHOLDER à régler par Mathias
    minAutoSyncIntervalMs: 6 * HOUR_MS,
  },
  plus: {
    maxBytesTotal: 40 * MiB, // PLACEHOLDER à régler par Mathias
    maxExcerptBytes: 6000,
    maxItemsPerProvider: 1000, // PLACEHOLDER à régler par Mathias
    maxItemsTotal: 2500, // PLACEHOLDER à régler par Mathias
    minAutoSyncIntervalMs: 12 * HOUR_MS,
  },
  pro: {
    maxBytesTotal: 100 * MiB, // PLACEHOLDER à régler par Mathias
    maxExcerptBytes: 8000,
    maxItemsPerProvider: 2500, // PLACEHOLDER à régler par Mathias
    maxItemsTotal: 7500, // PLACEHOLDER à régler par Mathias
    minAutoSyncIntervalMs: 6 * HOUR_MS,
  },
};

export function isDeepResearchDepth(
  value: unknown
): value is DeepResearchDepth {
  return (
    typeof value === "string" &&
    (DEEP_RESEARCH_DEPTHS as readonly string[]).includes(value)
  );
}

export function getDeepResearchDepthConfig(
  depth: DeepResearchDepth
): DeepResearchDepthConfig {
  return DEEP_RESEARCH_DEPTH_CONFIG[depth];
}
