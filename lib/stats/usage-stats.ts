import "server-only";

import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import * as queries from "@/lib/db/queries";
import {
  chat,
  mprojectsImageGenerations,
  mprojectsSpeechGenerations,
} from "@/lib/db/schema";
import {
  getActivity,
  getDailyActivity,
  resolveHeatmapStart,
} from "@/lib/stats/activity-stats";
import { resolveUserIdScope, toNumber } from "@/lib/stats/sql-helpers";
import {
  bucketKey,
  maxPointsFor,
  resolvePeriodStart,
  type StatsQuery,
  type UsageStats,
} from "@/lib/stats/stats-types";
import {
  aggregateModels,
  aggregateSeries,
  countUnattributedTokens,
  getEarliestDate,
  getFilterOptions,
} from "./usage-stats/drizzle-queries";
import {
  emptyUsageStats,
  getUsageStatsReadDb,
  type ResolvedScope,
  resolveConsumptionGranularity,
  resolveConversationsGranularity,
} from "./usage-stats/shared";
import { tryGetUsageStatsViaSqlFunction } from "./usage-stats/sql-function";

/**
 * Point d'entrée unique : assemble la réponse complète de la page Statistiques.
 * Passe en priorité par `get_user_usage_stats_json` (un seul aller-retour SQL),
 * puis bascule sur les requêtes Drizzle si la fonction n'est pas disponible.
 */
export async function getUsageStats(
  user: { email?: string | null; id?: string | null },
  query: StatsQuery,
  now: Date = new Date()
): Promise<UsageStats> {
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (!(hasDbUrl && typeof queries.getHttpDb === "function")) {
    await queries.dbReady();
  }

  const userIds = resolveUserIdScope(user);
  if (userIds.length === 0) {
    return emptyUsageStats(query, now);
  }

  const warnings: string[] = [];
  let from = resolvePeriodStart(query.period, now);

  if (from === null) {
    const earliest = await getEarliestDate(userIds);
    if (earliest === null) {
      return {
        ...emptyUsageStats(query, now),
        warnings: [
          "Aucun historique de consommation n'a été trouvé pour ce compte.",
        ],
      };
    }
    from = earliest;
  }

  const scope: ResolvedScope = {
    consumptionGranularity: resolveConsumptionGranularity(from, now),
    conversationsGranularity: resolveConversationsGranularity(from, now),
    from,
    to: now,
    unbounded: query.period === "all",
    userIds,
  };

  if (scope.consumptionGranularity === "month") {
    warnings.push(
      `L'historique dépasse ${maxPointsFor("week")} semaines : la consommation est regroupée par mois.`
    );
  }
  if (scope.conversationsGranularity === "week") {
    warnings.push(
      "Période trop courte pour un axe mensuel : les conversations sont regroupées par semaine."
    );
  }
  if (query.mode || query.projectId) {
    warnings.push(
      "Le filtre ne s'applique qu'aux conversations et aux tokens texte : les images et l'audio ne sont rattachés à aucune conversation en base."
    );
  }

  const today = now.toISOString().slice(0, 10);
  const heatmapFrom = resolveHeatmapStart(now);

  const consolidated = await tryGetUsageStatsViaSqlFunction({
    heatmapFrom,
    now,
    query,
    scope,
    today,
    warnings,
  });
  if (consolidated) {
    return consolidated;
  }

  const unattributedTokens = await countUnattributedTokens(query, scope);
  if (unattributedTokens > 0) {
    warnings.push(
      `${Math.round(unattributedTokens).toLocaleString("fr-FR")} tokens de la période appartiennent à des conversations supprimées avant leur attribution : ils restent comptés dans le total global, mais ne peuvent être rattachés ni à un mode ni à un projet.`
    );
  }

  const database = getUsageStatsReadDb();

  const [
    modelRanking,
    series,
    filterOptions,
    conversationCount,
    imageCount,
    audioTokens,
    daily,
  ] = await Promise.all([
    aggregateModels(query, scope),
    aggregateSeries(query, scope),
    getFilterOptions(scope),
    database
      .select({ count: sql<string>`count(*)::text` })
      .from(chat)
      .where(
        and(
          inArray(chat.userId, userIds),
          gte(chat.createdAt, from),
          lte(chat.createdAt, now),
          query.mode ? eq(chat.mode, query.mode) : undefined,
          query.projectId ? eq(chat.projectId, query.projectId) : undefined
        )
      ),
    database
      .select({ count: sql<string>`count(*)::text` })
      .from(mprojectsImageGenerations)
      .where(
        and(
          inArray(mprojectsImageGenerations.userId, userIds),
          gte(mprojectsImageGenerations.createdAt, from),
          lte(mprojectsImageGenerations.createdAt, now)
        )
      ),
    database
      .select({
        tokens: sql<string>`coalesce(sum(${mprojectsSpeechGenerations.tokensCount}), 0)::text`,
      })
      .from(mprojectsSpeechGenerations)
      .where(
        and(
          inArray(mprojectsSpeechGenerations.userId, userIds),
          gte(mprojectsSpeechGenerations.createdAt, from),
          lte(mprojectsSpeechGenerations.createdAt, now)
        )
      ),
    getDailyActivity(userIds, heatmapFrom, now),
  ]);

  const activity = await getActivity(userIds, daily, from, now, today);

  return {
    activity,
    consumption: series.consumption,
    consumptionGranularity: scope.consumptionGranularity,
    conversations: series.conversations,
    conversationsGranularity: scope.conversationsGranularity,
    daily,
    dailyFrom: bucketKey(heatmapFrom),
    filterOptions,
    from: from.toISOString(),
    models: modelRanking.models,
    overview: {
      topModel: modelRanking.models[0] ?? null,
      totalAudioTokens: toNumber(audioTokens[0]?.tokens),
      totalConversations: toNumber(conversationCount[0]?.count),
      totalImages: toNumber(imageCount[0]?.count),
      totalTokens: modelRanking.totalTokens,
    },
    period: query.period,
    to: now.toISOString(),
    warnings,
  };
}
