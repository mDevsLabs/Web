import { errorResponse } from "@/lib/api/error-response";
import { enforceWeeklyTokenQuota } from "@/lib/chat/auth";
import { planifierReveil } from "@/lib/cron/schedule";
import { getRawClient } from "@/lib/db/queries/connection";
import { createNotification } from "@/lib/db/queries/notifications";
import {
  claimDueSearchAlerts,
  deferSearchAlert,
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
  const dueAlerts = await claimDueSearchAlerts(now, 20);
  const sql = getRawClient();

  let executed = 0;
  let notified = 0;
  let paused = 0;
  let deferred = 0;

  for (const alert of dueAlerts) {
    let tier = "free";
    if (sql) {
      try {
        const rows = await sql<{ tier: string | null }[]>`
          SELECT tier FROM users WHERE id::text = ${alert.userId}::text LIMIT 1
        `;
        tier = rows[0]?.tier ?? "free";
      } catch (tierErr) {
        console.warn(
          "[cron/mai-search-alerts] Lecture forfait indisponible, veille différée:",
          alert.id,
          tierErr instanceof Error ? tierErr.message : tierErr
        );
        const retryAt = new Date(now.getTime() + 15 * 60 * 1000);
        await deferSearchAlert({
          id: alert.id,
          nextRunAt: retryAt,
          reason: "Vérification du forfait temporairement indisponible.",
        });
        await planifierReveil({
          deduplicationId: `mai-search-alert-retry-${alert.id}-${retryAt.getTime()}`,
          echeance: retryAt,
          payload: { alertId: alert.id },
          route: "/api/cron/mai-search-alerts",
        });
        deferred += 1;
        continue;
      }
    }

    const quotaBlocked = await enforceWeeklyTokenQuota({
      tier,
      userId: alert.userId,
    });
    if (quotaBlocked) {
      // BUG-10 : distinguer le vrai dépassement de quota (429 → pause) d'une
      // indisponibilité DB (503 → différer sans pauser ni notifier à tort).
      if (quotaBlocked.status === 429) {
        await pauseSearchAlertWithReason({
          id: alert.id,
          reason: "Quota hebdomadaire atteint : veille mise en pause.",
        });
        await createNotification({
          body: `Votre veille « ${alert.query} » a été mise en pause car votre quota hebdomadaire est atteint.`,
          link: "/search",
          origin: "mai",
          sourceId: `search-alert-paused:${alert.id}:${alertDayKey(now, alert.timezone)}`,
          title: "Veille Search mise en pause",
          type: "quota_warning",
          userId: alert.userId,
        });
        paused += 1;
      } else {
        const retryAt = new Date(now.getTime() + 15 * 60 * 1000);
        await deferSearchAlert({
          id: alert.id,
          nextRunAt: retryAt,
          reason: "Service de quota temporairement indisponible.",
        });
        await planifierReveil({
          deduplicationId: `mai-search-alert-retry-${alert.id}-${retryAt.getTime()}`,
          echeance: retryAt,
          payload: { alertId: alert.id },
          route: "/api/cron/mai-search-alerts",
        });
        deferred += 1;
      }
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
      // Backoff sur échec de recherche (BUG-10) : évite de réessayer à chaque tick.
      const backoffAt = new Date(now.getTime() + 60 * 60 * 1000);
      await deferSearchAlert({
        id: alert.id,
        nextRunAt: backoffAt,
        reason:
          "Échec temporaire de la recherche, nouvelle tentative planifiée.",
      });
      await planifierReveil({
        deduplicationId: `mai-search-alert-backoff-${alert.id}-${backoffAt.getTime()}`,
        echeance: backoffAt,
        payload: { alertId: alert.id },
        route: "/api/cron/mai-search-alerts",
      }).catch((wakeErr) => {
        console.warn(
          "[cron/mai-search-alerts] Replanification backoff échouée:",
          alert.id,
          wakeErr instanceof Error ? wakeErr.message : wakeErr
        );
      });
      deferred += 1;
      console.warn(
        "[cron/mai-search-alerts] Échec exécution veille (replanifiée +60 min)",
        alert.id,
        error instanceof Error ? error.name : "unknown"
      );
    }
  }

  return Response.json({
    deferred,
    due: dueAlerts.length,
    executed,
    notified,
    paused,
    success: true,
  });
}
