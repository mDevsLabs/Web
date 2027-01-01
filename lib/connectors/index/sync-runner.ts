import "server-only";

import { and, eq } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { connectorSyncState, integrationConnection } from "@/lib/db/schema";
import { accessTokenForProvider } from "@/lib/integrations/tokens";
import { redactMcpText } from "@/lib/mcp/redaction";
import { getTierConnectorIndexLimits } from "@/lib/plans/tier-limits";
import { getUserConnectorIndexUsage, upsertConnectorIndexItems } from "./store";
import type { ConnectorIndexAdapter } from "./types";

/**
 * Orchestrateur borné de synchronisation incrémentale des connecteurs.
 * Respecte strictement `nextAllowedSyncAt`, `rateLimitedUntil` et les quotas
 * d'indexation du forfait afin d'économiser les CU-hours et les quotas API.
 */

export type ConnectorSyncOutcome = {
  insertedOrUpdated: number;
  ok: boolean;
  provider: string;
  reason?: string;
  service: string;
  skippedByQuota: number;
  unchanged: number;
};

export async function runConnectorSyncForUser(params: {
  adapter: ConnectorIndexAdapter;
  force?: boolean;
  maxItems?: number;
  service: string;
  tier?: string | null;
  userId: string;
}): Promise<ConnectorSyncOutcome> {
  const db = await dbReady();
  const limits = getTierConnectorIndexLimits(params.tier);
  const now = new Date();

  const [state] = await db
    .select()
    .from(connectorSyncState)
    .where(
      and(
        eq(connectorSyncState.userId, params.userId),
        eq(connectorSyncState.provider, params.adapter.provider),
        eq(connectorSyncState.service, params.service)
      )
    )
    .limit(1);

  if (
    state?.rateLimitedUntil &&
    state.rateLimitedUntil.getTime() > now.getTime()
  ) {
    return {
      insertedOrUpdated: 0,
      ok: false,
      provider: params.adapter.provider,
      reason: "rate_limited",
      service: params.service,
      skippedByQuota: 0,
      unchanged: 0,
    };
  }

  if (
    !params.force &&
    state?.nextAllowedSyncAt &&
    state.nextAllowedSyncAt.getTime() > now.getTime()
  ) {
    return {
      insertedOrUpdated: 0,
      ok: true,
      provider: params.adapter.provider,
      reason: "not_due",
      service: params.service,
      skippedByQuota: 0,
      unchanged: 0,
    };
  }

  const tokenOutcome = await accessTokenForProvider({
    provider: params.adapter.provider as never,
    userId: params.userId,
  }).catch(() => ({ accessToken: null, revoked: false, scopes: "" }));

  if (!tokenOutcome.accessToken) {
    await db
      .insert(connectorSyncState)
      .values({
        lastError: tokenOutcome.revoked
          ? "Reconnexion requise pour reprendre la synchronisation."
          : "Connecteur non connecté.",
        provider: params.adapter.provider,
        service: params.service,
        status: tokenOutcome.revoked ? "reconnect_required" : "idle",
        updatedAt: now,
        userId: params.userId,
      })
      .onConflictDoUpdate({
        set: {
          lastError: tokenOutcome.revoked
            ? "Reconnexion requise pour reprendre la synchronisation."
            : "Connecteur non connecté.",
          status: tokenOutcome.revoked ? "reconnect_required" : "idle",
          updatedAt: now,
        },
        target: [
          connectorSyncState.userId,
          connectorSyncState.provider,
          connectorSyncState.service,
        ],
      });
    return {
      insertedOrUpdated: 0,
      ok: false,
      provider: params.adapter.provider,
      reason: tokenOutcome.revoked ? "reconnect_required" : "not_connected",
      service: params.service,
      skippedByQuota: 0,
      unchanged: 0,
    };
  }

  await db
    .insert(connectorSyncState)
    .values({
      provider: params.adapter.provider,
      service: params.service,
      status: "syncing",
      updatedAt: now,
      userId: params.userId,
    })
    .onConflictDoUpdate({
      set: { status: "syncing", updatedAt: now },
      target: [
        connectorSyncState.userId,
        connectorSyncState.provider,
        connectorSyncState.service,
      ],
    });

  const maxItems = Math.min(
    Math.max(params.maxItems ?? 60, 1),
    limits.maxItemsPerProvider
  );

  try {
    const hasCursor = state?.cursor && Object.keys(state.cursor).length > 0;
    const batch = hasCursor
      ? await params.adapter.fetchDelta({
          accessToken: tokenOutcome.accessToken,
          authKind: tokenOutcome.authKind,
          cursor: state.cursor,
          maxItems,
          service: params.service,
          userId: params.userId,
        })
      : await params.adapter.fetchInitial({
          accessToken: tokenOutcome.accessToken,
          authKind: tokenOutcome.authKind,
          maxItems,
          service: params.service,
          userId: params.userId,
        });

    const stats = await upsertConnectorIndexItems({
      items: batch.items,
      tier: params.tier,
      userId: params.userId,
    });
    const usage = await getUserConnectorIndexUsage(params.userId);
    const nextAllowedSyncAt = new Date(
      Date.now() + limits.minAutoSyncIntervalMs
    );

    await db
      .insert(connectorSyncState)
      .values({
        bytesUsed: usage.bytesByProvider[params.adapter.provider] ?? 0,
        cursor: batch.cursor,
        itemCount: usage.countByProvider[params.adapter.provider] ?? 0,
        lastError: null,
        lastRunAt: new Date(),
        nextAllowedSyncAt,
        provider: params.adapter.provider,
        rateLimitedUntil: null,
        service: params.service,
        status: "idle",
        updatedAt: new Date(),
        userId: params.userId,
      })
      .onConflictDoUpdate({
        set: {
          bytesUsed: usage.bytesByProvider[params.adapter.provider] ?? 0,
          cursor: batch.cursor,
          itemCount: usage.countByProvider[params.adapter.provider] ?? 0,
          lastError: null,
          lastRunAt: new Date(),
          nextAllowedSyncAt,
          rateLimitedUntil: null,
          status: "idle",
          updatedAt: new Date(),
        },
        target: [
          connectorSyncState.userId,
          connectorSyncState.provider,
          connectorSyncState.service,
        ],
      });

    await db
      .update(integrationConnection)
      .set({
        lastSyncAt: new Date(),
        lastSyncError: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(integrationConnection.userId, params.userId),
          eq(integrationConnection.provider, params.adapter.provider as never)
        )
      )
      .catch(() => {});

    return {
      insertedOrUpdated: stats.insertedOrUpdated,
      ok: true,
      provider: params.adapter.provider,
      service: params.service,
      skippedByQuota: stats.skippedByQuota,
      unchanged: stats.unchanged,
    };
  } catch (error) {
    const safeError = redactMcpText(
      error instanceof Error ? error.message : "Erreur de synchronisation.",
      240
    );
    await db
      .update(connectorSyncState)
      .set({
        lastError: safeError,
        lastRunAt: new Date(),
        nextAllowedSyncAt: new Date(Date.now() + 60 * 60 * 1000),
        status: "error",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(connectorSyncState.userId, params.userId),
          eq(connectorSyncState.provider, params.adapter.provider),
          eq(connectorSyncState.service, params.service)
        )
      )
      .catch(() => {});

    return {
      insertedOrUpdated: 0,
      ok: false,
      provider: params.adapter.provider,
      reason: safeError,
      service: params.service,
      skippedByQuota: 0,
      unchanged: 0,
    };
  }
}
