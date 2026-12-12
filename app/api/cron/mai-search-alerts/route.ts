import { errorResponse } from "@/lib/api/error-response";
import { enforceWeeklyTokenQuota } from "@/lib/chat/auth";
import { planifierReveil } from "@/lib/cron/schedule";
import { getRawClient } from "@/lib/db/queries/connection";
import { createNotification } from "@/lib/db/queries/notifications";
import {
  listDueSearchAlerts,
  pauseSearchAlertWithReason,
  recordSearchAlertRun,
} from "@/lib/db/queries/search-alerts";
import {
  alertDayKey,
  computeNextAlertRunAt,
  diffAlertDigest,
  normalizeAlertLanguage,
} from "@/lib/search/alerts-logic";
import type { MaiSearchSourceKey } from "@/lib/search/sources";
import { executeMaiSearch } from "@/lib/search/you-client";
import { authorizeCronRequestAsync } from "@/lib/security/cron-auth";

export const maxDuration = 120;

/**
 * Exécution événementielle des veilles mAI Search échues (réveil QStash
 * auto-reprogrammé, fail-closed via `authorizeCronRequestAsync`).
 *
 * - Aucun polling ni balayage au démarrage.
 * - Quota épuisé ⇒ mise en pause explicite avec notification (aucune boucle).
 * - Notification dédupliquée par `(origin: "mai", sourceId: "search-alert:<id>:<jour>")`.
 */
export async function POST(request: Request) {
  const decision = await authorizeCronRequestAsync(request);
  if (!decision.ok) {
    return errorResponse("auth_required", { message: "Non autorisé." });
  }

  const now = new Date();
  const dueAlerts = await listDueSearchAlerts(now, 20);
  const sql = getRawClient();

  let executed = 0;
  let notified = 0;
  let paused = 0;

  for (const alert of dueAlerts) {
    let tier = "free";
    if (sql) {
      try {
        const rows = await sql<{ tier: string | null }[]>`
          SELECT tier FROM users WHERE id::text = ${alert.userId}::text LIMIT 1
        `;
        tier = rows[0]?.tier ?? "free";
      } catch {
        tier = "free";
      }
    }

    const quotaBlocked = await enforceWeeklyTokenQuota({
      tier,
      userId: alert.userId,
    });
    if (quotaBlocked) {
      await pauseSearchAlertWithReason({
        id: alert.id,
        reason: "Quota hebdomadaire atteint : veille mise en pause.",
      });
      await createNotification({
        body: `Votre veille « ${alert.query} » a été mise en pause car votre quota hebdomadaire est atteint.`,
        link: "/search",
        origin: "mai",
        sourceId: `search-alert-paused:${alert.id}:${alertDayKey(now, alert.timezone)}`,
        title: "Veille mAI Search mise en pause",
        type: "quota_warning",
        userId: alert.userId,
      });
      paused += 1;
      continue;
    }

    try {
      const searchRes = await executeMaiSearch({
        count: alert.resultCount,
        lang: normalizeAlertLanguage(alert.lang),
        query: alert.query,
        sources: alert.sources as MaiSearchSourceKey[],
      });

      const hits = [
        ...(searchRes.news ?? []).map((h) => ({
          title: h.title,
          url: h.url,
        })),
        ...(searchRes.results ?? []).map((h) => ({
          title: h.title,
          url: h.url,
        })),
      ];

      const diff = diffAlertDigest(alert.lastDigestHashes ?? [], hits);
      const nextRunAt = computeNextAlertRunAt({
        frequency: alert.frequency,
        from: now,
        timezone: alert.timezone,
      });

      await recordSearchAlertRun({
        id: alert.id,
        lastDigestHashes: diff.nextHashes,
        lastDigestPreview:
          diff.preview.length > 0
            ? diff.preview
            : (alert.lastDigestPreview ?? []),
        lastRunAt: now,
        nextRunAt,
      });

      if (diff.newHits.length > 0) {
        const dayKey = alertDayKey(now, alert.timezone);
        await createNotification({
          body: `${diff.newHits.length} nouveau${diff.newHits.length > 1 ? "x" : ""} résultat${diff.newHits.length > 1 ? "s" : ""} : ${diff.newHits[0]?.title ?? ""}`,
          link: `/search?q=${encodeURIComponent(alert.query)}`,
          origin: "mai",
          sourceId: `search-alert:${alert.id}:${dayKey}`,
          sourceMeta: {
            alertId: alert.id,
            kind: "search_alert",
            newCount: diff.newHits.length,
            query: alert.query,
          },
          title: `Veille « ${alert.query.slice(0, 60)} »`,
          type: "news",
          userId: alert.userId,
        });
        notified += 1;
      }

      await planifierReveil({
        deduplicationId: `mai-search-alert-${alert.id}-${nextRunAt.getTime()}`,
        echeance: nextRunAt,
        payload: { alertId: alert.id },
        route: "/api/cron/mai-search-alerts",
      });
      executed += 1;
    } catch (error) {
      console.warn(
        "[cron/mai-search-alerts] Échec exécution veille",
        alert.id,
        error instanceof Error ? error.name : "unknown"
      );
    }
  }

  return Response.json({
    due: dueAlerts.length,
    executed,
    notified,
    paused,
    success: true,
  });
}
