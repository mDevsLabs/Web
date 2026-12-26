import "server-only";

import { createHash } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { connectorIndexItem, connectorSyncState } from "@/lib/db/schema";
import { getTierConnectorIndexLimits } from "@/lib/plans/tier-limits";
import type { ConnectorIndexHit, IndexableConnectorItem } from "./types";

/**
 * Stockage et recherche plein texte (`tsvector` + GIN) de l'index des connecteurs.
 *
 * INVARIANT CRITIQUE : toutes les lectures, écritures et purges filtrent
 * STRICTEMENT sur l'identifiant canonique `userId` (`users.id::text`).
 * Aucune tolérance email/username n'est jamais appliquée ici.
 */

function computeContentHash(item: {
  excerpt: string;
  metadata?: Record<string, unknown>;
  title: string;
  url?: string | null;
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        excerpt: item.excerpt,
        metadata: item.metadata ?? {},
        title: item.title,
        url: item.url ?? null,
      })
    )
    .digest("hex");
}

function truncateUtf8(text: string, maxBytes: number): string {
  const clean = text.replace(/\u0000/g, "").trim();
  if (Buffer.byteLength(clean, "utf8") <= maxBytes) {
    return clean;
  }
  let end = Math.min(clean.length, maxBytes);
  while (end > 0 && Buffer.byteLength(clean.slice(0, end), "utf8") > maxBytes) {
    end -= Math.max(1, Math.floor((end - maxBytes / 4) / 8) || 1);
  }
  return clean.slice(0, end).trimEnd();
}

export async function getUserConnectorIndexUsage(userId: string): Promise<{
  bytesByProvider: Record<string, number>;
  countByProvider: Record<string, number>;
  totalBytes: number;
  totalItems: number;
}> {
  if (!userId) {
    return {
      bytesByProvider: {},
      countByProvider: {},
      totalBytes: 0,
      totalItems: 0,
    };
  }
  const db = await dbReady();
  const rows = await db
    .select({
      bytes: sql<number>`coalesce(sum(${connectorIndexItem.byteSize}), 0)::int`,
      count: sql<number>`count(*)::int`,
      provider: connectorIndexItem.provider,
    })
    .from(connectorIndexItem)
    .where(eq(connectorIndexItem.userId, userId))
    .groupBy(connectorIndexItem.provider);

  const bytesByProvider: Record<string, number> = {};
  const countByProvider: Record<string, number> = {};
  let totalBytes = 0;
  let totalItems = 0;
  for (const row of rows) {
    bytesByProvider[row.provider] = row.bytes;
    countByProvider[row.provider] = row.count;
    totalBytes += row.bytes;
    totalItems += row.count;
  }
  return { bytesByProvider, countByProvider, totalBytes, totalItems };
}

export async function upsertConnectorIndexItems(params: {
  items: readonly IndexableConnectorItem[];
  tier?: string | null;
  userId: string;
}): Promise<{
  insertedOrUpdated: number;
  skippedByQuota: number;
  unchanged: number;
}> {
  if (!params.userId || params.items.length === 0) {
    return { insertedOrUpdated: 0, skippedByQuota: 0, unchanged: 0 };
  }
  const limits = getTierConnectorIndexLimits(params.tier);
  const usage = await getUserConnectorIndexUsage(params.userId);
  const db = await dbReady();

  let remainingTotal = Math.max(0, limits.maxItemsTotal - usage.totalItems);
  let remainingBytes = Math.max(0, limits.maxBytesTotal - usage.totalBytes);
  const providerCounts = { ...usage.countByProvider };

  let insertedOrUpdated = 0;
  let skippedByQuota = 0;
  let unchanged = 0;

  for (const rawItem of params.items) {
    const title = truncateUtf8(rawItem.title || "", 500);
    const excerpt = truncateUtf8(rawItem.excerpt || "", limits.maxExcerptBytes);
    const metadata = rawItem.metadata ?? {};
    const contentHash = computeContentHash({
      excerpt,
      metadata,
      title,
      url: rawItem.url,
    });
    const byteSize =
      Buffer.byteLength(title, "utf8") +
      Buffer.byteLength(excerpt, "utf8") +
      Buffer.byteLength(JSON.stringify(metadata), "utf8");

    const [existing] = await db
      .select({
        byteSize: connectorIndexItem.byteSize,
        contentHash: connectorIndexItem.contentHash,
        id: connectorIndexItem.id,
      })
      .from(connectorIndexItem)
      .where(
        and(
          eq(connectorIndexItem.userId, params.userId),
          eq(connectorIndexItem.provider, rawItem.provider),
          eq(connectorIndexItem.service, rawItem.service),
          eq(connectorIndexItem.externalId, rawItem.externalId)
        )
      )
      .limit(1);

    if (existing) {
      if (existing.contentHash === contentHash) {
        unchanged += 1;
        continue;
      }
      const deltaBytes = byteSize - existing.byteSize;
      if (deltaBytes > 0 && deltaBytes > remainingBytes) {
        skippedByQuota += 1;
        continue;
      }
      await db
        .update(connectorIndexItem)
        .set({
          byteSize,
          contentHash,
          excerpt,
          indexedAt: new Date(),
          itemType: rawItem.itemType,
          metadata,
          sourceUpdatedAt: rawItem.sourceUpdatedAt ?? null,
          title,
          url: rawItem.url ?? null,
        })
        .where(
          and(
            eq(connectorIndexItem.id, existing.id),
            eq(connectorIndexItem.userId, params.userId)
          )
        );
      remainingBytes -= deltaBytes;
      insertedOrUpdated += 1;
      continue;
    }

    const currentForProvider = providerCounts[rawItem.provider] ?? 0;
    if (
      remainingTotal <= 0 ||
      currentForProvider >= limits.maxItemsPerProvider ||
      byteSize > remainingBytes
    ) {
      skippedByQuota += 1;
      continue;
    }

    await db
      .insert(connectorIndexItem)
      .values({
        byteSize,
        contentHash,
        excerpt,
        externalId: rawItem.externalId,
        indexedAt: new Date(),
        itemType: rawItem.itemType,
        metadata,
        provider: rawItem.provider,
        service: rawItem.service,
        sourceUpdatedAt: rawItem.sourceUpdatedAt ?? null,
        title,
        url: rawItem.url ?? null,
        userId: params.userId,
      })
      .onConflictDoUpdate({
        set: {
          byteSize,
          contentHash,
          excerpt,
          indexedAt: new Date(),
          itemType: rawItem.itemType,
          metadata,
          sourceUpdatedAt: rawItem.sourceUpdatedAt ?? null,
          title,
          url: rawItem.url ?? null,
        },
        target: [
          connectorIndexItem.userId,
          connectorIndexItem.provider,
          connectorIndexItem.service,
          connectorIndexItem.externalId,
        ],
      });

    remainingTotal -= 1;
    remainingBytes -= byteSize;
    providerCounts[rawItem.provider] = currentForProvider + 1;
    insertedOrUpdated += 1;
  }

  return { insertedOrUpdated, skippedByQuota, unchanged };
}

export async function searchConnectorIndex(params: {
  limit?: number;
  providers?: readonly string[];
  query: string;
  services?: readonly string[];
  userId: string;
}): Promise<ConnectorIndexHit[]> {
  // Isolation stricte fail-closed : sans userId canonique, zéro résultat.
  if (!params.userId?.trim()) {
    return [];
  }
  const cleanQuery = params.query.trim().slice(0, 200);
  if (!cleanQuery) {
    return [];
  }
  const limit = Math.min(Math.max(params.limit ?? 15, 1), 50);
  const db = await dbReady();

  const conditions = [
    eq(connectorIndexItem.userId, params.userId),
    sql`"ConnectorIndexItem"."searchVector" @@ (websearch_to_tsquery('french', ${cleanQuery}) || websearch_to_tsquery('simple', ${cleanQuery}))`,
  ];

  if (params.providers && params.providers.length > 0) {
    conditions.push(
      inArray(connectorIndexItem.provider, [...params.providers])
    );
  }
  if (params.services && params.services.length > 0) {
    conditions.push(inArray(connectorIndexItem.service, [...params.services]));
  }

  const rows = await db
    .select({
      excerpt: connectorIndexItem.excerpt,
      externalId: connectorIndexItem.externalId,
      id: connectorIndexItem.id,
      indexedAt: connectorIndexItem.indexedAt,
      itemType: connectorIndexItem.itemType,
      metadata: connectorIndexItem.metadata,
      provider: connectorIndexItem.provider,
      rank: sql<number>`ts_rank("ConnectorIndexItem"."searchVector", websearch_to_tsquery('french', ${cleanQuery}) || websearch_to_tsquery('simple', ${cleanQuery}))`,
      service: connectorIndexItem.service,
      sourceUpdatedAt: connectorIndexItem.sourceUpdatedAt,
      title: connectorIndexItem.title,
      url: connectorIndexItem.url,
    })
    .from(connectorIndexItem)
    .where(and(...conditions))
    .orderBy(
      sql`ts_rank("ConnectorIndexItem"."searchVector", websearch_to_tsquery('french', ${cleanQuery}) || websearch_to_tsquery('simple', ${cleanQuery})) DESC`,
      sql`${connectorIndexItem.indexedAt} DESC`
    )
    .limit(limit);

  return rows.map((row) => ({
    excerpt: row.excerpt,
    externalId: row.externalId,
    id: row.id,
    indexedAt: row.indexedAt.toISOString(),
    itemType: row.itemType,
    metadata: row.metadata ?? {},
    provider: row.provider,
    rank: Number(row.rank ?? 0),
    service: row.service,
    sourceUpdatedAt: row.sourceUpdatedAt
      ? row.sourceUpdatedAt.toISOString()
      : null,
    title: row.title,
    url: row.url ?? null,
  }));
}

export async function purgeUserConnectorIndex(params: {
  provider?: string;
  userId: string;
}): Promise<{ deletedItems: number }> {
  if (!params.userId) {
    return { deletedItems: 0 };
  }
  const db = await dbReady();
  const itemCondition = params.provider
    ? and(
        eq(connectorIndexItem.userId, params.userId),
        eq(connectorIndexItem.provider, params.provider)
      )
    : eq(connectorIndexItem.userId, params.userId);
  const stateCondition = params.provider
    ? and(
        eq(connectorSyncState.userId, params.userId),
        eq(connectorSyncState.provider, params.provider)
      )
    : eq(connectorSyncState.userId, params.userId);

  const deleted = await db
    .delete(connectorIndexItem)
    .where(itemCondition)
    .returning({ id: connectorIndexItem.id });
  await db.delete(connectorSyncState).where(stateCondition);

  return { deletedItems: deleted.length };
}
