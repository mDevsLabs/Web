import "server-only";

import {
  and,
  asc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  sql,
} from "drizzle-orm";
import {
  chat,
  mprojectsImageGenerations,
  mprojectsSpeechGenerations,
  project,
  usageEvent,
} from "@/lib/db/schema";
import { toNumber } from "@/lib/stats/sql-helpers";
import {
  bucketKey,
  buildBucketAxis,
  type StatsConsumptionPoint,
  type StatsConversationsPoint,
  type StatsFilterOptions,
  type StatsModelUsage,
  type StatsQuery,
} from "@/lib/stats/stats-types";
import {
  getUsageStatsReadDb,
  type ResolvedScope,
  rankModels,
  resolveModelName,
} from "./shared";

/**
 * Requêtes Drizzle de repli pour le calcul des statistiques d'usage.
 */
export async function aggregateModels(
  query: StatsQuery,
  scope: ResolvedScope
): Promise<{ models: StatsModelUsage[]; totalTokens: number }> {
  const database = getUsageStatsReadDb();

  const conditions = [
    inArray(usageEvent.userId, scope.userIds),
    eq(usageEvent.isGhostMode, false),
    gte(usageEvent.createdAt, scope.from),
    lte(usageEvent.createdAt, scope.to),
    query.model ? eq(usageEvent.model, query.model) : undefined,
    query.mode ? eq(usageEvent.chatMode, query.mode) : undefined,
    query.projectId ? eq(usageEvent.chatProjectId, query.projectId) : undefined,
  ];
  const model = sql<string>`coalesce(${usageEvent.model}, 'inconnu')`;
  const tokens = sql<string>`coalesce(sum(${usageEvent.totalTokens}), 0)::text`;

  const rows = await database
    .select({ model, tokens })
    .from(usageEvent)
    .where(and(...conditions))
    .groupBy(model);

  return {
    models: rankModels(rows, 6),
    totalTokens: rows.reduce((sum, row) => sum + toNumber(row.tokens), 0),
  };
}

export async function countUnattributedTokens(
  query: StatsQuery,
  scope: ResolvedScope
): Promise<number> {
  if (!query.mode && !query.projectId) {
    return 0;
  }
  const database = getUsageStatsReadDb();
  const rows = await database
    .select({
      tokens: sql<string>`coalesce(sum(${usageEvent.totalTokens}), 0)::text`,
    })
    .from(usageEvent)
    .where(
      and(
        inArray(usageEvent.userId, scope.userIds),
        eq(usageEvent.isGhostMode, false),
        gte(usageEvent.createdAt, scope.from),
        lte(usageEvent.createdAt, scope.to),
        isNotNull(usageEvent.chatId),
        isNull(usageEvent.chatMode)
      )
    );
  return toNumber(rows.at(0)?.tokens);
}

export async function aggregateSeries(
  query: StatsQuery,
  scope: ResolvedScope
): Promise<{
  consumption: StatsConsumptionPoint[];
  conversations: StatsConversationsPoint[];
}> {
  const database = getUsageStatsReadDb();
  // BUG-50 : alignement explicite en UTC et exclusion des médias non terminés.
  const consumptionTrunc =
    scope.consumptionGranularity === "week"
      ? sql`date_trunc('week', ${usageEvent.createdAt} AT TIME ZONE 'UTC')`
      : sql`date_trunc('month', ${usageEvent.createdAt} AT TIME ZONE 'UTC')`;
  const conversationsTrunc =
    scope.conversationsGranularity === "week"
      ? sql`date_trunc('week', ${chat.createdAt} AT TIME ZONE 'UTC')`
      : sql`date_trunc('month', ${chat.createdAt} AT TIME ZONE 'UTC')`;

  const audioTrunc =
    scope.consumptionGranularity === "week"
      ? sql`date_trunc('week', ${mprojectsSpeechGenerations.createdAt} AT TIME ZONE 'UTC')`
      : sql`date_trunc('month', ${mprojectsSpeechGenerations.createdAt} AT TIME ZONE 'UTC')`;
  const imageTrunc =
    scope.consumptionGranularity === "week"
      ? sql`date_trunc('week', ${mprojectsImageGenerations.createdAt} AT TIME ZONE 'UTC')`
      : sql`date_trunc('month', ${mprojectsImageGenerations.createdAt} AT TIME ZONE 'UTC')`;

  const textConditions = [
    inArray(usageEvent.userId, scope.userIds),
    eq(usageEvent.isGhostMode, false),
    gte(usageEvent.createdAt, scope.from),
    lte(usageEvent.createdAt, scope.to),
    query.model ? eq(usageEvent.model, query.model) : undefined,
    query.mode ? eq(usageEvent.chatMode, query.mode) : undefined,
    query.projectId ? eq(usageEvent.chatProjectId, query.projectId) : undefined,
  ];
  const textTokens = sql<string>`coalesce(sum(${usageEvent.totalTokens}), 0)::text`;
  const audioColumn = mprojectsSpeechGenerations.createdAt;
  const imageColumn = mprojectsImageGenerations.createdAt;

  const [textRows, audioRows, imageRows, chatRows] = await Promise.all([
    database
      .select({
        bucket: sql<string>`${consumptionTrunc}::text`,
        tokens: textTokens,
      })
      .from(usageEvent)
      .where(and(...textConditions))
      .groupBy(consumptionTrunc)
      .orderBy(asc(consumptionTrunc)),
    database
      .select({
        bucket: sql<string>`${audioTrunc}::text`,
        tokens: sql<string>`coalesce(sum(${mprojectsSpeechGenerations.tokensCount}), 0)::text`,
      })
      .from(mprojectsSpeechGenerations)
      .where(
        and(
          inArray(mprojectsSpeechGenerations.userId, scope.userIds),
          eq(mprojectsSpeechGenerations.status, "completed"),
          gte(audioColumn, scope.from),
          lte(audioColumn, scope.to)
        )
      )
      .groupBy(audioTrunc),
    database
      .select({
        bucket: sql<string>`${imageTrunc}::text`,
        count: sql<string>`count(*)::text`,
      })
      .from(mprojectsImageGenerations)
      .where(
        and(
          inArray(mprojectsImageGenerations.userId, scope.userIds),
          eq(mprojectsImageGenerations.status, "completed"),
          gte(imageColumn, scope.from),
          lte(imageColumn, scope.to)
        )
      )
      .groupBy(imageTrunc),
    database
      .select({
        agent: sql<string>`count(*) FILTER (WHERE ${chat.mode} = 'agent')::text`,
        bucket: sql<string>`${conversationsTrunc}::text`,
        chat: sql<string>`count(*) FILTER (WHERE ${chat.mode} = 'chat')::text`,
      })
      .from(chat)
      .where(
        and(
          inArray(chat.userId, scope.userIds),
          gte(chat.createdAt, scope.from),
          lte(chat.createdAt, scope.to),
          query.mode ? eq(chat.mode, query.mode) : undefined,
          query.projectId ? eq(chat.projectId, query.projectId) : undefined
        )
      )
      .groupBy(conversationsTrunc)
      .orderBy(asc(conversationsTrunc)),
  ]);

  const textByBucket = new Map(
    textRows.map((entry) => [entry.bucket.slice(0, 10), toNumber(entry.tokens)])
  );
  const audioByBucket = new Map(
    audioRows.map((entry) => [
      entry.bucket.slice(0, 10),
      toNumber(entry.tokens),
    ])
  );
  const imageByBucket = new Map(
    imageRows.map((entry) => [entry.bucket.slice(0, 10), toNumber(entry.count)])
  );
  const chatByBucket = new Map(
    chatRows.map((entry) => [
      entry.bucket.slice(0, 10),
      { agent: toNumber(entry.agent), chat: toNumber(entry.chat) },
    ])
  );

  const consumptionAxis = buildBucketAxis(
    scope.from,
    scope.to,
    scope.consumptionGranularity
  );
  const consumption = consumptionAxis.map((date) => {
    const key = bucketKey(date);
    return {
      audioTokens: audioByBucket.get(key) ?? 0,
      bucket: key,
      imageCount: imageByBucket.get(key) ?? 0,
      textTokens: textByBucket.get(key) ?? 0,
    };
  });

  const conversationsAxis = buildBucketAxis(
    scope.from,
    scope.to,
    scope.conversationsGranularity
  );
  const conversations = conversationsAxis.map((date) => {
    const key = bucketKey(date);
    const entry = chatByBucket.get(key);
    return {
      agent: entry?.agent ?? 0,
      bucket: key,
      chat: entry?.chat ?? 0,
    };
  });

  return { consumption, conversations };
}

export async function getFilterOptions(
  scope: ResolvedScope
): Promise<StatsFilterOptions> {
  const database = getUsageStatsReadDb();

  const [modelRows, projectRows] = await Promise.all([
    database
      .selectDistinct({ model: usageEvent.model })
      .from(usageEvent)
      .where(
        and(
          inArray(usageEvent.userId, scope.userIds),
          eq(usageEvent.isGhostMode, false),
          gte(usageEvent.createdAt, scope.from),
          lte(usageEvent.createdAt, scope.to)
        )
      )
      .orderBy(asc(usageEvent.model)),
    database
      .select({ id: project.id, name: project.name })
      .from(project)
      .where(
        and(
          inArray(project.userId, scope.userIds),
          eq(project.isArchived, false)
        )
      )
      .orderBy(asc(project.name)),
  ]);

  return {
    models: modelRows
      .map((row) => row.model)
      .filter((model): model is string => Boolean(model))
      .map((model) => ({ id: model, name: resolveModelName(model) })),
    projects: projectRows.map((row) => ({ id: row.id, name: row.name })),
  };
}

export async function getEarliestDate(userIds: string[]): Promise<Date | null> {
  if (userIds.length === 0) {
    return null;
  }
  const database = getUsageStatsReadDb();
  const userIdList = sql.join(
    userIds.map((userId) => sql`${userId}`),
    sql`, `
  );
  const result = await database.execute<{ earliest: string | null }>(sql`
    SELECT min(earliest_at) AS earliest FROM (
      SELECT min("createdAt") AS earliest_at FROM "UsageEvent"
        WHERE "userId" IN (${userIdList}) AND "isGhostMode" = false
      UNION ALL
      SELECT min("created_at") FROM "mprojects_speech_generations"
        WHERE "user_id" IN (${userIdList})
      UNION ALL
      SELECT min("created_at") FROM "mprojects_image_generations"
        WHERE "user_id" IN (${userIdList})
    ) AS sources
  `);
  const rows = Array.isArray(result) ? result : result.rows;
  const value = rows[0]?.earliest;
  if (!value) {
    return null;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
