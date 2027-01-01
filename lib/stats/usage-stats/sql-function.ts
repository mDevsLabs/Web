import "server-only";

import { REASONING_LEVEL_LABELS } from "@/lib/ai/registry/reasoning";
import * as queries from "@/lib/db/queries";
import { getPluginByToolId } from "@/lib/plugins/core/catalog";
import { computeStreaks } from "@/lib/stats/activity-stats";
import { toNumber } from "@/lib/stats/sql-helpers";
import {
  bucketKey,
  buildBucketAxis,
  type StatsActivity,
  type StatsDailyActivity,
  type StatsFilterOptions,
  type StatsQuery,
  type StatsToolUsage,
  type UsageStats,
} from "@/lib/stats/stats-types";
import {
  type ResolvedScope,
  rankModels,
  resolveModelName,
  UNKNOWN_MODEL,
} from "./shared";

type SqlStatsPayload = {
  activity?: {
    longestAgentTaskMs?: number;
    modeSplit?: {
      deletedAgent?: number;
      deletedTotal?: number;
      liveAgent?: number;
      liveTotal?: number;
    };
    peakWeek?: { tokens?: number; weekStart?: string | null } | null;
    reasoning?: Array<{ level: string; total: number }>;
    tools?: {
      agent?: Array<{ category: string; count: number; toolId: string }>;
      chatMcp?: Array<{
        count: number;
        serverId: string | null;
        serverName: string;
      }>;
      chatPlugins?: Array<{ count: number; toolId: string }>;
    };
    totals?: {
      deletedChats?: number;
      distinctSkillsUsed?: number;
      liveChats?: number;
      totalMessages?: number;
      totalSkillInvocations?: number;
    };
  };
  audioSeries?: Array<{ bucket: string; tokens: number }>;
  chatSeries?: Array<{ agent: number; bucket: string; chat: number }>;
  daily?: {
    audio?: Array<{ day: string; tokens: number }>;
    chats?: Array<{ day: string; total: number }>;
    deletedChats?: Array<{ day: string; total: number }>;
    images?: Array<{ count: number; day: string }>;
    runs?: Array<{ day: string; total: number }>;
    text?: Array<{ day: string; tokens: number }>;
  };
  filterModels?: string[];
  filterProjects?: Array<{ id: string; name: string }>;
  imageSeries?: Array<{ bucket: string; count: number }>;
  models?: Array<{ model: string; tokens: number }>;
  overview?: {
    totalAudioTokens?: number;
    totalConversations?: number;
    totalImages?: number;
  };
  textSeries?: Array<{ bucket: string; tokens: number }>;
  unattributedTokens?: number;
};

/**
 * Exécute la fonction PostgreSQL consolidée `get_user_usage_stats_json` en
 * un seul aller-retour HTTP ; renvoie `null` pour basculer sur Drizzle si indisponible.
 */
export async function tryGetUsageStatsViaSqlFunction(params: {
  heatmapFrom: Date;
  now: Date;
  query: StatsQuery;
  scope: ResolvedScope;
  today: string;
  warnings: string[];
}): Promise<UsageStats | null> {
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (!(hasDbUrl && typeof queries.getHttpSql === "function")) {
    return null;
  }

  try {
    const httpSql = queries.getHttpSql();
    const rows = (await httpSql.query(
      `SELECT get_user_usage_stats_json(
        $1::text[],
        $2::timestamptz,
        $3::timestamptz,
        $4::timestamptz,
        $5::text,
        $6::text,
        $7::uuid,
        $8::text,
        $9::text
      ) AS payload`,
      [
        params.scope.userIds,
        params.scope.from.toISOString(),
        params.scope.to.toISOString(),
        params.heatmapFrom.toISOString(),
        params.query.model ?? null,
        params.query.mode ?? null,
        params.query.projectId ?? null,
        params.scope.consumptionGranularity,
        params.scope.conversationsGranularity,
      ]
    )) as Array<{ payload?: SqlStatsPayload }>;

    const payload = rows[0]?.payload;
    if (!payload || typeof payload !== "object") {
      return null;
    }

    const warnings = [...params.warnings];
    const unattributedTokens = toNumber(payload.unattributedTokens);
    if (unattributedTokens > 0) {
      warnings.push(
        `${Math.round(unattributedTokens).toLocaleString("fr-FR")} tokens de la période appartiennent à des conversations supprimées avant leur attribution : ils restent comptés dans le total global, mais ne peuvent être rattachés ni à un mode ni à un projet.`
      );
    }

    const modelRows = (payload.models ?? []).map((row) => ({
      model: row.model ?? UNKNOWN_MODEL,
      tokens: String(row.tokens ?? 0),
    }));
    const rankedModels = rankModels(modelRows, 6);
    const totalTokens = modelRows.reduce(
      (sum, row) => sum + toNumber(row.tokens),
      0
    );

    const textByBucket = new Map(
      (payload.textSeries ?? []).map((r) => [r.bucket, toNumber(r.tokens)])
    );
    const audioByBucket = new Map(
      (payload.audioSeries ?? []).map((r) => [r.bucket, toNumber(r.tokens)])
    );
    const imageByBucket = new Map(
      (payload.imageSeries ?? []).map((r) => [r.bucket, toNumber(r.count)])
    );
    const chatByBucket = new Map(
      (payload.chatSeries ?? []).map((r) => [
        r.bucket,
        { agent: toNumber(r.agent), chat: toNumber(r.chat) },
      ])
    );

    const consumption = buildBucketAxis(
      params.scope.from,
      params.scope.to,
      params.scope.consumptionGranularity
    ).map((date) => {
      const key = bucketKey(date);
      return {
        audioTokens: audioByBucket.get(key) ?? 0,
        bucket: key,
        imageCount: imageByBucket.get(key) ?? 0,
        textTokens: textByBucket.get(key) ?? 0,
      };
    });

    const conversations = buildBucketAxis(
      params.scope.from,
      params.scope.to,
      params.scope.conversationsGranularity
    ).map((date) => {
      const key = bucketKey(date);
      const entry = chatByBucket.get(key);
      return {
        agent: entry?.agent ?? 0,
        bucket: key,
        chat: entry?.chat ?? 0,
      };
    });

    const byDay = new Map<string, StatsDailyActivity>();
    const ensureDay = (key: string): StatsDailyActivity => {
      const existing = byDay.get(key);
      if (existing) return existing;
      const created: StatsDailyActivity = {
        agentRuns: 0,
        audioTokens: 0,
        conversations: 0,
        day: key,
        imageCount: 0,
        textTokens: 0,
        tokens: 0,
      };
      byDay.set(key, created);
      return created;
    };
    for (const r of payload.daily?.text ?? []) {
      ensureDay(r.day).textTokens = toNumber(r.tokens);
    }
    for (const r of payload.daily?.audio ?? []) {
      ensureDay(r.day).audioTokens = toNumber(r.tokens);
    }
    for (const r of payload.daily?.images ?? []) {
      ensureDay(r.day).imageCount = toNumber(r.count);
    }
    for (const r of payload.daily?.chats ?? []) {
      ensureDay(r.day).conversations = toNumber(r.total);
    }
    for (const r of payload.daily?.deletedChats ?? []) {
      ensureDay(r.day).conversations += toNumber(r.total);
    }
    for (const r of payload.daily?.runs ?? []) {
      ensureDay(r.day).agentRuns = toNumber(r.total);
    }
    const daily = buildBucketAxis(params.heatmapFrom, params.now, "day").map(
      (date) => {
        const entry = ensureDay(bucketKey(date));
        entry.tokens = entry.textTokens + entry.audioTokens;
        return entry;
      }
    );

    const reasoningRows = payload.activity?.reasoning ?? [];
    const totalReasoning = reasoningRows.reduce(
      (sum, row) => sum + toNumber(row.total),
      0
    );
    const topReason = reasoningRows[0];
    const topReasoning: StatsActivity["topReasoning"] =
      topReason && totalReasoning > 0
        ? {
            label:
              REASONING_LEVEL_LABELS[
                topReason.level as keyof typeof REASONING_LEVEL_LABELS
              ] ?? topReason.level,
            level: topReason.level,
            share: toNumber(topReason.total) / totalReasoning,
          }
        : null;

    const split = payload.activity?.modeSplit;
    const chatTotal =
      toNumber(split?.liveTotal) + toNumber(split?.deletedTotal);
    const agentTotal =
      toNumber(split?.liveAgent) + toNumber(split?.deletedAgent);
    const agentShare = chatTotal > 0 ? agentTotal / chatTotal : 0;
    const chatShare = chatTotal > 0 ? (chatTotal - agentTotal) / chatTotal : 0;

    const toolTotals = new Map<string, StatsToolUsage>();
    const bumpTool = (
      key: string,
      label: string,
      scopeType: StatsToolUsage["scope"],
      field: "agentExecutions" | "chatExecutions",
      value: number
    ) => {
      const existing = toolTotals.get(key);
      if (existing) {
        existing[field] += value;
        existing.total = existing.agentExecutions + existing.chatExecutions;
        return;
      }
      toolTotals.set(key, {
        agentExecutions: field === "agentExecutions" ? value : 0,
        chatExecutions: field === "chatExecutions" ? value : 0,
        label,
        scope: scopeType,
        total: value,
      });
    };
    const pluginIdentity = (toolId: string) => {
      const manifest = getPluginByToolId(toolId);
      return manifest
        ? { key: `plugin:${manifest.id}`, label: manifest.name }
        : { key: `plugin:${toolId}`, label: toolId };
    };
    for (const row of payload.activity?.tools?.agent ?? []) {
      if (row.category === "plugins") {
        const { key, label } = pluginIdentity(row.toolId);
        bumpTool(key, label, "plugin", "agentExecutions", toNumber(row.count));
      } else {
        bumpTool(
          `mcp:agent:${row.toolId}`,
          row.toolId.replace(/^mcp_/, "").replace(/_/g, " "),
          "mcp",
          "agentExecutions",
          toNumber(row.count)
        );
      }
    }
    for (const row of payload.activity?.tools?.chatPlugins ?? []) {
      const { key, label } = pluginIdentity(row.toolId);
      bumpTool(key, label, "plugin", "chatExecutions", toNumber(row.count));
    }
    for (const row of payload.activity?.tools?.chatMcp ?? []) {
      bumpTool(
        `mcp:${row.serverId ?? row.serverName}`,
        row.serverName,
        "mcp",
        "chatExecutions",
        toNumber(row.count)
      );
    }

    const totals = payload.activity?.totals;
    const activity: StatsActivity = {
      agentShare,
      chatShare,
      longestAgentTaskMs: Math.max(
        0,
        Math.round(toNumber(payload.activity?.longestAgentTaskMs))
      ),
      peakWeekStart: payload.activity?.peakWeek?.weekStart ?? null,
      peakWeekTokens: toNumber(payload.activity?.peakWeek?.tokens),
      streaks: computeStreaks(daily, params.today),
      tools: [...toolTotals.values()]
        .filter((entry) => entry.total > 0)
        .sort((a, b) => b.total - a.total)
        .slice(0, 5),
      topReasoning,
      totals: {
        distinctSkillsUsed: toNumber(totals?.distinctSkillsUsed),
        totalChats:
          toNumber(totals?.liveChats) + toNumber(totals?.deletedChats),
        totalMessages: toNumber(totals?.totalMessages),
        totalSkillInvocations: toNumber(totals?.totalSkillInvocations),
      },
    };

    const filterOptions: StatsFilterOptions = {
      models: (payload.filterModels ?? [])
        .filter((model): model is string => Boolean(model))
        .map((model) => ({ id: model, name: resolveModelName(model) })),
      projects: (payload.filterProjects ?? []).map((p) => ({
        id: p.id,
        name: p.name,
      })),
    };

    return {
      activity,
      consumption,
      consumptionGranularity: params.scope.consumptionGranularity,
      conversations,
      conversationsGranularity: params.scope.conversationsGranularity,
      daily,
      dailyFrom: bucketKey(params.heatmapFrom),
      filterOptions,
      from: params.scope.from.toISOString(),
      models: rankedModels,
      overview: {
        topModel: rankedModels[0] ?? null,
        totalAudioTokens: toNumber(payload.overview?.totalAudioTokens),
        totalConversations: toNumber(payload.overview?.totalConversations),
        totalImages: toNumber(payload.overview?.totalImages),
        totalTokens,
      },
      period: params.query.period,
      to: params.now.toISOString(),
      warnings,
    };
  } catch (error) {
    const code = String(
      (error as { code?: unknown; cause?: { code?: unknown } })?.code ??
        (error as { cause?: { code?: unknown } })?.cause?.code ??
        ""
    );
    if (code && code !== "42883" && code !== "42P01") {
      console.warn(
        "[stats] Repli Drizzle pour get_user_usage_stats_json:",
        error instanceof Error ? error.message : String(error)
      );
    }
    return null;
  }
}
