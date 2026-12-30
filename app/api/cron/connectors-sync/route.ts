import { and, eq, isNull } from "drizzle-orm";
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
  const initialNow = new Date();
  // BUG-47 : éviter la famine au-delà des 20 premières connexions en chargeant
  // l'état d'échéance de toutes les connexions actives et en triant par
  // échéance la plus ancienne (jamais synchronisées en premier).
  const allConnections = await db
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
    .limit(500);

  const states = await db
    .select({
      nextAllowedSyncAt: connectorSyncState.nextAllowedSyncAt,
      provider: connectorSyncState.provider,
      service: connectorSyncState.service,
      userId: connectorSyncState.userId,
    })
    .from(connectorSyncState)
    .limit(2000);

  const stateByKey = new Map<string, Date | null>();
  for (const st of states) {
    stateByKey.set(
      `${st.userId}\0${st.provider}\0${st.service}`,
      st.nextAllowedSyncAt ?? null
    );
  }

  const dueItems: Array<{
    dueAtMs: number;
    provider: string;
    service: string;
    userId: string;
  }> = [];

  for (const conn of allConnections) {
    const adapter = await getConnectorIndexAdapter(conn.provider);
    if (!adapter) continue;
    const services =
      Array.isArray(conn.enabledServices) && conn.enabledServices.length > 0
        ? conn.enabledServices.filter((s) => adapter.services.includes(s))
        : [...adapter.services];
    for (const service of services) {
      const key = `${conn.userId}\0${conn.provider}\0${service}`;
      if (stateByKey.has(key)) {
        const nextAt = stateByKey.get(key);
        if (!nextAt || nextAt.getTime() <= initialNow.getTime()) {
          dueItems.push({
            dueAtMs: nextAt ? nextAt.getTime() : 0,
            provider: conn.provider,
            service,
            userId: conn.userId,
          });
        }
      } else {
        dueItems.push({
          dueAtMs: 0,
          provider: conn.provider,
          service,
          userId: conn.userId,
        });
      }
    }
  }

  dueItems.sort((a, b) => a.dueAtMs - b.dueAtMs);
  const batch = dueItems.slice(0, 20);

  let processed = 0;
  let synced = 0;
  const startedAt = Date.now();
  const timeBudgetMs = 80_000;
  const tierCacheByUser = new Map<string, "free" | "plus" | "pro" | "max">();

  for (const item of batch) {
    if (Date.now() - startedAt > timeBudgetMs) {
      break;
    }
    const adapter = await getConnectorIndexAdapter(item.provider);
    if (!adapter) continue;

    let tier = tierCacheByUser.get(item.userId);
    if (!tier) {
      const tierResult = await getPersistedTier({
        userId: item.userId,
      }).catch(() => ({ ok: false as const }));
      tier = tierResult.ok ? tierResult.tier : "free";
      tierCacheByUser.set(item.userId, tier);
    }

    // Recalculer `now` juste avant l'exécution du service courant.
    const currentNow = new Date();
    const key = `${item.userId}\0${item.provider}\0${item.service}`;
    const existingDue = stateByKey.get(key);
    if (existingDue && existingDue.getTime() > currentNow.getTime()) {
      continue;
    }

    processed += 1;
    const outcome = await runConnectorSyncForUser({
      adapter,
      force: false,
      maxItems: 40,
      service: item.service,
      tier,
      userId: item.userId,
    });
    if (outcome.ok && outcome.reason !== "not_due") {
      synced += 1;
    }
  }

  return NextResponse.json({ ok: true, processed, synced });
}
