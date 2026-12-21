import "server-only";

import { dbReady } from "@/lib/db/queries/connection";
import { mayAlertDedupe } from "@/lib/db/schema";
import {
  DEFAULT_MAY_CONNECTOR_ALERT_PREFS,
  type MayCardPart,
  type MayConnectorAlertType,
} from "@/lib/may/contracts";
import { dispatchMayNotification } from "@/lib/may/notifications";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";
import { getMaySettings } from "@/lib/may/settings";
import { getMayChat, insertIdempotentMayMessage } from "@/lib/may/thread";

/**
 * Alertes proactives May issues des connecteurs (MAY-2) :
 * - Uniquement pour les événements critiques (échec déploiement Vercel, PR
 *   demandant review, workflow CI en échec, conflit d'agenda).
 * - Strictement dédupliquées via `"MayAlertDedupe"`.
 * - Désactivables par type/connecteur dans `MaySettings.connectorAlertPrefs`.
 */

export async function emitMayConnectorAlert(params: {
  alertType: MayConnectorAlertType;
  body: string;
  externalKey: string;
  link?: string | null;
  provider: string;
  title: string;
  userId: string;
}): Promise<{ emitted: boolean; reason?: string }> {
  const settings = await getMaySettings(params.userId).catch(() => null);
  if (settings?.lifecycleState !== "active") {
    return { emitted: false, reason: "inactive" };
  }

  const prefs = {
    ...DEFAULT_MAY_CONNECTOR_ALERT_PREFS,
    ...(settings.connectorAlertPrefs ?? {}),
  };
  if (prefs[params.alertType] === false) {
    return { emitted: false, reason: "disabled_by_user" };
  }

  const db = await dbReady();
  const deduped = await db
    .insert(mayAlertDedupe)
    .values({
      alertType: params.alertType,
      externalKey: params.externalKey.slice(0, 240),
      provider: params.provider,
      userId: params.userId,
    })
    .onConflictDoNothing()
    .returning({ externalKey: mayAlertDedupe.externalKey });

  if (deduped.length === 0) {
    return { emitted: false, reason: "duplicate" };
  }

  const chatRow = await getMayChat(params.userId).catch(() => null);
  let messageId: string | null = null;
  if (chatRow) {
    const safeLink = params.link?.startsWith("https://") ? params.link : null;
    const card: MayCardPart = {
      actionHref: safeLink,
      actionLabel: safeLink ? `Ouvrir sur ${params.provider}` : null,
      cardKind: "urgent_alert",
      reason: params.body.slice(0, 300),
      recommendation:
        "Vérifiez ce point dès que possible ou demandez-moi de l'analyser.",
      severity:
        params.alertType === "vercel_deploy_failed" ||
        params.alertType === "github_workflow_failed"
          ? "urgent"
          : "warning",
      title: params.title.slice(0, 140),
      type: "data-may-card",
    };
    const inserted = await insertIdempotentMayMessage({
      chatId: chatRow.id,
      idempotencyKey: `may:conn-alert:${params.userId}:${params.provider}:${params.alertType}:${params.externalKey}`,
      parts: [card],
      role: "assistant",
      userId: params.userId,
    }).catch(() => null);
    messageId = inserted?.messageId ?? null;
    if (messageId) {
      await publishMayRealtimeEvent(params.userId, {
        payload: { messageId },
        type: "message_created",
      }).catch(() => {});
    }
  }

  await dispatchMayNotification({
    body: params.body.slice(0, 240),
    dedupeKey: `may:conn-alert:${params.provider}:${params.alertType}:${params.externalKey}`,
    messageId,
    reason: "urgent_task",
    title: params.title.slice(0, 120),
    userId: params.userId,
  }).catch(() => {});

  return { emitted: true };
}
