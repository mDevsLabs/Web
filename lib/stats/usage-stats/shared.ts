import "server-only";

import { FALLBACK_MODELS, normalizeModelDisplayName } from "@/lib/ai/models";
import * as queries from "@/lib/db/queries";
import { toNumber } from "@/lib/stats/sql-helpers";
import {
  countBuckets,
  maxPointsFor,
  type StatsGranularity,
  type StatsModelUsage,
  type StatsQuery,
  type UsageStats,
} from "@/lib/stats/stats-types";

/**
 * Sentinelle d'un `UsageEvent` sans modèle. Volontairement une constante et
 * non une chaîne en dur : elle sert à la fois de valeur de repli SQL
 * (`coalesce`) et de libellé affiché, et les deux ne doivent pas diverger.
 */
export const UNKNOWN_MODEL = "inconnu";

/** Résolution interne du périmètre : dates, granularités, identité. */
export type ResolvedScope = {
  consumptionGranularity: StatsGranularity;
  conversationsGranularity: StatsGranularity;
  from: Date;
  to: Date;
  userIds: string[];
  /** Vrai si la période demandée est « tout l'historique ». */
  unbounded: boolean;
};

export function getUsageStatsReadDb() {
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (hasDbUrl && typeof queries.getHttpDb === "function") {
    return queries.getHttpDb();
  }
  return queries.getDb();
}

export function resolveConsumptionGranularity(
  from: Date,
  to: Date
): StatsGranularity {
  return countBuckets(from, to, "week") <= maxPointsFor("week")
    ? "week"
    : "month";
}

export function resolveConversationsGranularity(
  from: Date,
  to: Date
): StatsGranularity {
  if (countBuckets(from, to, "month") >= 2) {
    return "month";
  }
  return countBuckets(from, to, "week") <= maxPointsFor("week")
    ? "week"
    : "month";
}

export function resolveModelName(modelId: string): string {
  const trimmed = modelId.trim();
  if (!trimmed || trimmed === UNKNOWN_MODEL) {
    return trimmed || UNKNOWN_MODEL;
  }
  const known = FALLBACK_MODELS.find((entry) => entry.id === trimmed);
  if (known) {
    return normalizeModelDisplayName(known.id, known.name);
  }
  return normalizeModelDisplayName(trimmed);
}

/** Modèles classés par volume de tokens, avec part relative. */
export function rankModels(
  rows: { model: string | null; tokens: string }[],
  limit: number
): StatsModelUsage[] {
  const total = rows.reduce((sum, row) => sum + toNumber(row.tokens), 0);
  return rows
    .map((row) => ({
      model: row.model ?? UNKNOWN_MODEL,
      name: resolveModelName(row.model ?? UNKNOWN_MODEL),
      share: total > 0 ? toNumber(row.tokens) / total : 0,
      tokens: toNumber(row.tokens),
    }))
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, limit);
}

/** Vide analytique : aucun historique, aucun filtre possible. */
export function emptyUsageStats(
  query: StatsQuery,
  now: Date,
  warnings: string[] = []
): UsageStats {
  const today = now.toISOString().slice(0, 10);
  return {
    activity: {
      agentShare: 0,
      chatShare: 0,
      longestAgentTaskMs: 0,
      peakWeekStart: null,
      peakWeekTokens: 0,
      streaks: { current: 0, longest: 0 },
      tools: [],
      topReasoning: null,
      totals: {
        distinctSkillsUsed: 0,
        totalChats: 0,
        totalMessages: 0,
        totalSkillInvocations: 0,
      },
    },
    consumption: [],
    consumptionGranularity: "week",
    conversations: [],
    conversationsGranularity: "week",
    daily: [],
    dailyFrom: today,
    filterOptions: { models: [], projects: [] },
    from: now.toISOString(),
    models: [],
    overview: {
      topModel: null,
      totalAudioTokens: 0,
      totalConversations: 0,
      totalImages: 0,
      totalTokens: 0,
    },
    period: query.period,
    to: now.toISOString(),
    warnings,
  };
}
