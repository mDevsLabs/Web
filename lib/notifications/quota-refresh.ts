import "server-only";

import { and, eq } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { createNotification } from "@/lib/db/queries/notifications";
import { userNotificationPrefs } from "@/lib/db/schema";

/**
 * Notifications quotidiennes « Quotas actualisés » déclenchées à minuit UTC
 * par `.github/workflows/cron-hourly.yml` (`POST /api/cron/notifications`
 * avec `{ action: "quota_refreshed" }`).
 *
 * Alignement strict avec les réinitialisations serveur :
 * - Tous les jours à 00:00 UTC : quota quotidien d'images
 *   (`lib/db/queries/generations.ts` -> `today.setUTCHours(0, 0, 0, 0)`).
 * - Chaque lundi à 00:00 UTC : quotas hebdomadaires tokens IA et synthèse
 *   vocale (`getUtcWeekStart`).
 *
 * Idempotence stricte via `dedupeKey` et `sourceId` : un rejeu du CRON ne
 * duplique jamais la notification.
 */

export type QuotaRefreshedNotificationContent = {
  body: string;
  dedupeSuffix: string;
  isWeeklyReset: boolean;
  title: string;
};

export function buildQuotaRefreshedNotificationContent(
  now: Date
): QuotaRefreshedNotificationContent {
  const dayKey = now.toISOString().slice(0, 10);
  const isWeeklyReset = now.getUTCDay() === 1;

  if (isWeeklyReset) {
    return {
      body: "Vos quotas hebdomadaires (tokens IA et synthèse vocale) ainsi que votre quota quotidien d'images ont été réinitialisés.",
      dedupeSuffix: `${dayKey}:weekly`,
      isWeeklyReset: true,
      title: "Quotas actualisés",
    };
  }

  return {
    body: "Votre quota quotidien de génération d'images a été réinitialisé.",
    dedupeSuffix: `${dayKey}:daily`,
    isWeeklyReset: false,
    title: "Quotas actualisés",
  };
}

export type QuotaRefreshedSummary = {
  checked: number;
  failed: number;
  isWeeklyReset: boolean;
  notified: number;
};

export async function sendQuotaRefreshedNotifications(options?: {
  chunkSize?: number;
  limit?: number;
  now?: Date;
}): Promise<QuotaRefreshedSummary> {
  const now = options?.now ?? new Date();
  const limit = Math.min(2000, Math.max(1, Math.floor(options?.limit ?? 500)));
  const chunkSize = Math.min(
    25,
    Math.max(1, Math.floor(options?.chunkSize ?? 10))
  );
  const content = buildQuotaRefreshedNotificationContent(now);
  const db = await dbReady();

  // Ne cible que les comptes ayant explicitement activé les notifications mAI
  // et conservé l'alerte de quota active.
  const recipients = await db
    .select({ userId: userNotificationPrefs.userId })
    .from(userNotificationPrefs)
    .where(
      and(
        eq(userNotificationPrefs.enabled, true),
        eq(userNotificationPrefs.quotaWarning, true)
      )
    )
    .limit(limit);

  let notified = 0;
  let failed = 0;

  for (let i = 0; i < recipients.length; i += chunkSize) {
    const chunk = recipients.slice(i, i + chunkSize);
    const settled = await Promise.allSettled(
      chunk.map(async ({ userId }) => {
        const dedupeKey = `quota-refreshed:${userId}:${content.dedupeSuffix}`;
        const created = await createNotification({
          body: content.body,
          dedupeKey,
          link: "/settings?tab=usage",
          origin: "mai",
          sourceId: dedupeKey,
          sourceMeta: {
            isWeeklyReset: content.isWeeklyReset,
            kind: "quota_refreshed",
          },
          title: content.title,
          type: "quota_warning",
          userId,
        });
        return Boolean(created);
      })
    );

    for (const outcome of settled) {
      if (outcome.status === "fulfilled") {
        if (outcome.value) notified += 1;
      } else {
        failed += 1;
      }
    }
  }

  return {
    checked: recipients.length,
    failed,
    isWeeklyReset: content.isWeeklyReset,
    notified,
  };
}
