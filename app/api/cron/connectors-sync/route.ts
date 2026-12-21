import { and, eq, isNull, lte, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/error-response";
import { getConnectorIndexAdapter } from "@/lib/connectors/index/adapters";
import { runConnectorSyncForUser } from "@/lib/connectors/index/sync-runner";
import { dbReady } from "@/lib/db/queries/connection";
import { connectorSyncState, integrationConnection } from "@/lib/db/schema";
import { getPersistedTier } from "@/lib/db/users";
import { getConnectorResearchFlags } from "@/lib/features/connector-research-flags";
import { authorizeCronRequestAsync } from "@/lib/security/cron-auth";

export const maxDuration = 120;

/**
 * POST /api/cron/connectors-sync
 * Rattrapage optionnel et borné de la synchronisation d'index connecteurs
 * (désactivé par défaut via `FEATURE_CONNECTOR_SYNC_CRON=false` pour préserver
 * les CU-hours Neon). Ne traite que les connexions échues hors webhook.
 */
export async function POST(request: Request) {
  const decision = await authorizeCronRequestAsync(request);
  if (!decision.ok) {
    return errorResponse("auth_required", { message: "Non autorisé." });
  }

  const flags = getConnectorResearchFlags();
  if (!(flags["connectors.v2"] && flags["connectors.syncCron"])) {
    return NextResponse.json({
      ok: true,
      processed: 0,
      skipped: "feature_disabled",
    });
  }

  const db = await dbReady();
  const now = new Date();
  const connections = await db
    .select({
      enabledServices: integrationConnection.enabledServices,
      provider: integrationConnection.provider,
      userId: integrationConnection.userId,
    })
    .from(integrationConnection)
    .where(
      and(
        isNull(integrationConnection.revokedAt),
        eq(integrationConnection.needsReconnect, false)
      )
    )
    .limit(20);

  let processed = 0;
  let synced = 0;
  const startedAt = Date.now();
  const timeBudgetMs = 80_000;

  for (const conn of connections) {
    if (Date.now() - startedAt > timeBudgetMs) {
      break;
    }
    const adapter = await getConnectorIndexAdapter(conn.provider);
    if (!adapter) continue;

    const services =
      Array.isArray(conn.enabledServices) && conn.enabledServices.length > 0
        ? conn.enabledServices.filter((s) => adapter.services.includes(s))
        : [...adapter.services];
    const tierResult = await getPersistedTier({ userId: conn.userId }).catch(
      () => ({ ok: false as const })
    );
    const tier = tierResult.ok ? tierResult.tier : "free";

    for (const service of services) {
      if (Date.now() - startedAt > timeBudgetMs) break;
      const [due] = await db
        .select({ id: connectorSyncState.id })
        .from(connectorSyncState)
        .where(
          and(
            eq(connectorSyncState.userId, conn.userId),
            eq(connectorSyncState.provider, conn.provider),
            eq(connectorSyncState.service, service),
            or(
              lte(connectorSyncState.nextAllowedSyncAt, now),
              isNull(connectorSyncState.nextAllowedSyncAt)
            )
          )
        )
        .limit(1);

      const [anyState] = due
        ? [due]
        : await db
            .select({ id: connectorSyncState.id })
            .from(connectorSyncState)
            .where(
              and(
                eq(connectorSyncState.userId, conn.userId),
                eq(connectorSyncState.provider, conn.provider),
                eq(connectorSyncState.service, service)
              )
            )
            .limit(1);

      // Si une ligne existe déjà mais n'est pas échue, on passe.
      if (anyState && !due) {
        continue;
      }

      processed += 1;
      const outcome = await runConnectorSyncForUser({
        adapter,
        force: false,
        maxItems: 40,
        service,
        tier,
        userId: conn.userId,
      });
      if (outcome.ok && outcome.reason !== "not_due") {
        synced += 1;
      }
    }
  }

  return NextResponse.json({ ok: true, processed, synced });
}
