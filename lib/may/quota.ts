import "server-only";

import { and, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { CanonicalTier } from "@/lib/auth/plan";
import { planifierReveil } from "@/lib/cron/schedule";
import { getWeeklyAiTokenUsage } from "@/lib/db/queries/chats";
import { dbReady } from "@/lib/db/queries/connection";
import {
  agentRun,
  agentSchedule,
  chat,
  mayAuditEvent,
  mayBriefing,
  mayComputerFile,
  mayComputerJournalEntry,
  mayComputerQueueEntry,
  mayComputerSession,
  mayComputerWorkspace,
  mayContextSummary,
  mayDeviceToken,
  mayInterest,
  mayMessageFeedback,
  mayMessagePin,
  mayMessageReaction,
  mayMessageSearch,
  mayMessageVersion,
  mayPluginFinding,
  mayPluginReview,
  maySettings,
  message,
  notification,
  usageEvent,
  userMemory,
} from "@/lib/db/schema";
import { recordMayAuditEvent } from "@/lib/may/audit";
import {
  eraseUserComputerWorkspace,
  exportComputerAccountMetadata,
} from "@/lib/may/computer/workspace";
import {
  MAY_GRACE_PERIOD_DAYS,
  type MayCardPart,
  mayIdempotencyKey,
} from "@/lib/may/contracts";
import {
  expirePendingMayApprovalsForUser,
  listMayApprovalsHistory,
} from "@/lib/may/permissions";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";
import { getMaySettings, serializeMaySettings } from "@/lib/may/settings";
import { getMayChat, insertIdempotentMayMessage } from "@/lib/may/thread";
import { getTierChatWeeklyLimit } from "@/lib/plans/tier-limits";
import { alertDayKey } from "@/lib/search/alerts-logic";

/**
 * Quota hebdomadaire global, arrêt complet à épuisement, gel sur downgrade
 * vers Free, délai de grâce configurable (30 jours par défaut), reprise sur
 * réabonnement, export complet et réinitialisation forte de May.
 */

export function getMayGracePeriodDays(): number {
  const raw = Number(
    process.env.MAY_GRACE_PERIOD_DAYS ?? MAY_GRACE_PERIOD_DAYS
  );
  if (!Number.isFinite(raw) || raw < 1) {
    return MAY_GRACE_PERIOD_DAYS;
  }
  return Math.min(Math.floor(raw), 365);
}

export function getCurrentUtcWeekBounds(): {
  nextResetAt: Date;
  weekStart: string;
} {
  const now = new Date();
  const day = now.getUTCDay(); // 0 = dimanche, 1 = lundi
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + diffToMonday,
      0,
      0,
      0,
      0
    )
  );
  const nextResetAt = new Date(monday.getTime() + 7 * 24 * 60 * 60 * 1000);
  return {
    nextResetAt,
    weekStart: monday.toISOString().slice(0, 10),
  };
}

export type MayQuotaStatus = {
  alertPercent: number;
  exhausted: boolean;
  limitTokens: number;
  mayUsedTokens: number;
  percentUsed: number;
  resetAt: string;
  unavailable?: boolean;
  usedTokens: number;
  weekStart: string;
};

export async function getMayQuotaStatus(params: {
  tier: CanonicalTier;
  userId: string;
}): Promise<MayQuotaStatus> {
  const limitTokens = getTierChatWeeklyLimit(params.tier);
  const { nextResetAt, weekStart } = getCurrentUtcWeekBounds();

  const [weeklyUsed, settingsRow, mayUsageRow] = await Promise.all([
    getWeeklyAiTokenUsage({ userId: params.userId }),
    getMaySettings(params.userId),
    (async () => {
      try {
        const db = await dbReady();
        const [row] = await db
          .select({
            total: sql<number>`COALESCE(SUM(${usageEvent.totalTokens}), 0)::bigint`,
          })
          .from(usageEvent)
          .where(
            and(
              eq(usageEvent.userId, params.userId),
              eq(usageEvent.chatMode, "may"),
              gte(usageEvent.createdAt, new Date(`${weekStart}T00:00:00.000Z`))
            )
          );
        return Number(row?.total ?? 0);
      } catch (err) {
        console.warn(
          "[may/quota] Lecture usageEvent impossible:",
          err instanceof Error ? err.message : err
        );
        return 0;
      }
    })(),
  ]);

  // BUG-03 (invariant fail-closed) : base injoignable (weeklyUsed === null)
  // ne doit JAMAIS devenir 0 token utilisé. On refuse/met en pause (503).
  if (weeklyUsed === null) {
    return {
      alertPercent: settingsRow?.quotaAlertPercent ?? 80,
      exhausted: true,
      limitTokens,
      mayUsedTokens: Math.max(0, mayUsageRow),
      percentUsed: 0,
      resetAt: nextResetAt.toISOString(),
      unavailable: true,
      usedTokens: 0,
      weekStart,
    };
  }

  const usedTokens = Math.max(0, Number(weeklyUsed));
  const percentUsed =
    limitTokens > 0
      ? Math.min(100, Math.round((usedTokens / limitTokens) * 100))
      : 100;
  const alertPercent = settingsRow?.quotaAlertPercent ?? 80;
  const exhausted = limitTokens > 0 && usedTokens >= limitTokens;

  return {
    alertPercent,
    exhausted,
    limitTokens,
    mayUsedTokens: Math.max(0, mayUsageRow),
    percentUsed,
    resetAt: nextResetAt.toISOString(),
    usedTokens,
    weekStart,
  };
}

/**
 * Vérifie le seuil d'alerte configurable et crée une notification in-app
 * unique pour la semaine (jamais de push non urgent).
 */
export async function checkMayQuotaAlertThreshold(params: {
  tier: CanonicalTier;
  userId: string;
}): Promise<MayQuotaStatus> {
  const status = await getMayQuotaStatus(params);
  if (status.unavailable) {
    // Base temporairement indisponible : ne pas émettre d'alerte « épuisé ».
    return status;
  }
  if (status.exhausted) {
    await handleMayQuotaExhausted({
      resetAt: status.resetAt,
      userId: params.userId,
      weekStart: status.weekStart,
    });
    return status;
  }

  if (status.percentUsed >= status.alertPercent) {
    const db = await dbReady();
    const settingsRow = await getMaySettings(params.userId);
    if (settingsRow && settingsRow.quotaAlertWeekStart !== status.weekStart) {
      await db
        .update(maySettings)
        .set({ quotaAlertWeekStart: status.weekStart, updatedAt: new Date() })
        .where(eq(maySettings.userId, params.userId));

      await db
        .insert(notification)
        .values({
          body: `Vous avez utilisé ${status.percentUsed} % de votre quota hebdomadaire mAI. May continuera normalement jusqu'à 100 %.`,
          dedupeKey: `may:quota-warn:${params.userId}:${status.weekStart}`,
          link: "/settings?tab=usage",
          origin: "mai",
          title: "May — Seuil de quota atteint",
          type: "quota_warning",
          userId: params.userId,
        })
        .onConflictDoNothing();
    }
  }

  return status;
}

/**
 * Arrêt complet de May à quota épuisé :
 * - Annule les runs May en file ou actifs.
 * - Expire les approbations en attente.
 * - Insère une carte unique `quota_exhausted` pour la semaine.
 */
export async function handleMayQuotaExhausted(params: {
  resetAt: string | null;
  userId: string;
  weekStart: string;
}): Promise<void> {
  const db = await dbReady();
  const now = new Date();

  await db
    .update(agentRun)
    .set({
      completedAt: now,
      status: "cancelled",
      stopReason: "quota_exhausted",
    })
    .where(
      and(
        eq(agentRun.userId, params.userId),
        eq(agentRun.originChannel, "may"),
        inArray(agentRun.status, [
          "queued",
          "running",
          "waiting_for_tool",
          "waiting_for_approval",
          "waiting_for_user",
        ])
      )
    )
    .catch(() => {});

  await expirePendingMayApprovalsForUser(params.userId).catch(() => {});

  const chatRow = await getMayChat(params.userId);
  if (chatRow) {
    const card: MayCardPart = {
      cardKind: "quota_exhausted",
      resetAt: params.resetAt,
      summary:
        "Votre quota hebdomadaire mAI est atteint. Je me mets en pause complète jusqu'au renouvellement : vos messages restent lisibles, recherchables et exportables.",
      type: "data-may-card",
    };

    const inserted = await insertIdempotentMayMessage({
      chatId: chatRow.id,
      idempotencyKey: mayIdempotencyKey.quotaExhausted(
        params.userId,
        params.weekStart
      ),
      parts: [card],
      role: "assistant",
      userId: params.userId,
    });

    if (inserted.created) {
      await recordMayAuditEvent({
        action: "quota_exhausted_stop",
        detail: { resetAt: params.resetAt, weekStart: params.weekStart },
        userId: params.userId,
      });
      await publishMayRealtimeEvent(params.userId, {
        payload: { exhausted: true, resetAt: params.resetAt },
        type: "quota_updated",
      });
    }
  }
}

/**
 * Gèle immédiatement May lors d'un downgrade ou d'une résiliation vers Free.
 * Déclenche le délai de grâce configurable (30 jours par défaut).
 */
export async function freezeMayAccountOnDowngrade(
  userId: string
): Promise<void> {
  const settingsRow = await getMaySettings(userId);
  if (!settingsRow) {
    return;
  }
  if (
    settingsRow.lifecycleState === "frozen" ||
    settingsRow.lifecycleState === "deletion_scheduled"
  ) {
    return;
  }

  const db = await dbReady();
  const now = new Date();
  const graceDays = getMayGracePeriodDays();
  const graceEndsAt = new Date(now.getTime() + graceDays * 24 * 60 * 60 * 1000);

  await db
    .update(maySettings)
    .set({
      frozenAt: now,
      graceEndsAt,
      graceReminderSentAt: null,
      lifecycleState: "frozen",
      updatedAt: now,
    })
    .where(eq(maySettings.userId, userId));

  // Stoppe toute proactivité et expire les approbations en attente
  await db
    .update(agentRun)
    .set({ completedAt: now, status: "cancelled", stopReason: "may_frozen" })
    .where(
      and(
        eq(agentRun.userId, userId),
        eq(agentRun.originChannel, "may"),
        inArray(agentRun.status, [
          "queued",
          "running",
          "waiting_for_tool",
          "waiting_for_approval",
          "waiting_for_user",
        ])
      )
    )
    .catch(() => {});

  await db
    .update(agentSchedule)
    .set({ status: "paused", updatedAt: now })
    .where(
      and(
        eq(agentSchedule.userId, userId),
        sql`(${agentSchedule.config}->>'originChannel') = 'may'`
      )
    )
    .catch(() => {});

  await expirePendingMayApprovalsForUser(userId).catch(() => {});

  // Downgrade vers Free : suppression immédiate de l'espace VM, annulation
  // session et nettoyage de la file (seul le fil May reste gelé 30 jours).
  await eraseUserComputerWorkspace({
    purgeJournal: true,
    reason: "downgrade_free",
    userId,
  }).catch(() => {});

  const chatRow = await getMayChat(userId);
  if (chatRow) {
    const card: MayCardPart = {
      cardKind: "frozen",
      graceDaysRemaining: graceDays,
      graceEndsAt: graceEndsAt.toISOString(),
      summary: `Votre abonnement est repassé sur le forfait Free : May est gelée pendant ${graceDays} jours. Vous pouvez consulter et exporter votre fil, ou vous réabonner avant l'échéance pour reprendre exactement là où nous en étions.`,
      type: "data-may-card",
    };
    await insertIdempotentMayMessage({
      chatId: chatRow.id,
      idempotencyKey: mayIdempotencyKey.freeze(
        userId,
        now.toISOString().slice(0, 10)
      ),
      parts: [card],
      role: "assistant",
      userId,
    });
  }

  // Programme les réveils QStash pour le rappel J-7 et la purge à l'échéance
  const reminderDate = new Date(
    Math.max(
      now.getTime() + 60_000,
      graceEndsAt.getTime() - 7 * 24 * 60 * 60 * 1000
    )
  );
  await Promise.all([
    planifierReveil({
      deduplicationId: `may:grace-reminder:${userId}:${graceEndsAt.toISOString().slice(0, 10)}`,
      echeance: reminderDate,
      route: "/api/cron/may",
    }).catch(() => {}),
    planifierReveil({
      deduplicationId: `may:grace-purge:${userId}:${graceEndsAt.toISOString().slice(0, 10)}`,
      echeance: graceEndsAt,
      route: "/api/cron/may",
    }).catch(() => {}),
  ]);

  await recordMayAuditEvent({
    action: "may_frozen_on_downgrade",
    detail: { graceDays, graceEndsAt: graceEndsAt.toISOString() },
    userId,
  });

  await publishMayRealtimeEvent(userId, {
    payload: {
      graceEndsAt: graceEndsAt.toISOString(),
      lifecycleState: "frozen",
    },
    type: "settings_updated",
  });
}

/**
 * Réabonnement pendant le délai de grâce : reprise complète sans doublon
 * de fil ni rattrapage géant non demandé.
 */
export async function unfreezeMayAccountOnUpgrade(
  userId: string
): Promise<void> {
  const settingsRow = await getMaySettings(userId);
  if (
    !settingsRow ||
    (settingsRow.lifecycleState !== "frozen" &&
      settingsRow.lifecycleState !== "deletion_scheduled")
  ) {
    return;
  }

  const db = await dbReady();
  const now = new Date();
  const todayLocal = alertDayKey(now, settingsRow.timezone);

  await db
    .update(maySettings)
    .set({
      frozenAt: null,
      graceEndsAt: null,
      graceReminderSentAt: null,
      // Met à jour lastOpenedDate pour reprendre un rythme normal sans rattrapage géant non demandé
      lastOpenedDate: todayLocal,
      lifecycleState: "active",
      updatedAt: now,
    })
    .where(eq(maySettings.userId, userId));

  await db
    .update(agentSchedule)
    .set({ status: "active", updatedAt: now })
    .where(
      and(
        eq(agentSchedule.userId, userId),
        eq(agentSchedule.status, "paused"),
        sql`(${agentSchedule.config}->>'originChannel') = 'may'`
      )
    )
    .catch(() => {});

  await recordMayAuditEvent({
    action: "may_unfrozen_on_upgrade",
    detail: { resumedOn: todayLocal },
    userId,
  });

  await publishMayRealtimeEvent(userId, {
    payload: { lifecycleState: "active" },
    type: "settings_updated",
  });
}

/**
 * Suppression complète et atomique des données May (réinitialisation
 * utilisateur ou expiration du délai de grâce après downgrade).
 *
 * Règle légale mémoire partagée : les souvenirs créés par May (`origin` in
 * `may`, `declared`, `inferred`) sont supprimés avec May ; les autres souvenirs
 * créés dans Chat/Agent restent intacts.
 */
export async function resetMayAccountData(params: {
  reason: "user_reset" | "grace_expired";
  userId: string;
}): Promise<{ deletedMessages: number }> {
  const db = await dbReady();
  const mayChatRow = await getMayChat(params.userId);
  let deletedMessages = 0;

  // Purge physique côté VM + annulation session/file avant la transaction DB
  await eraseUserComputerWorkspace({
    purgeJournal: true,
    reason: params.reason === "grace_expired" ? "downgrade_free" : "user_reset",
    userId: params.userId,
  }).catch(() => {});

  await db.transaction(async (tx) => {
    if (mayChatRow) {
      const deletedMsgs = await tx
        .delete(message)
        .where(eq(message.chatId, mayChatRow.id))
        .returning({ id: message.id });
      deletedMessages = deletedMsgs.length;

      await tx.delete(chat).where(eq(chat.id, mayChatRow.id));
    }

    await tx
      .delete(mayMessageReaction)
      .where(eq(mayMessageReaction.userId, params.userId));
    await tx
      .delete(mayMessageFeedback)
      .where(eq(mayMessageFeedback.userId, params.userId));
    await tx
      .delete(mayMessagePin)
      .where(eq(mayMessagePin.userId, params.userId));
    await tx
      .delete(mayMessageVersion)
      .where(eq(mayMessageVersion.userId, params.userId));
    await tx
      .delete(mayMessageSearch)
      .where(eq(mayMessageSearch.userId, params.userId));
    await tx
      .delete(mayContextSummary)
      .where(eq(mayContextSummary.userId, params.userId));
    await tx.delete(mayBriefing).where(eq(mayBriefing.userId, params.userId));
    await tx
      .delete(mayPluginFinding)
      .where(eq(mayPluginFinding.userId, params.userId));
    await tx
      .delete(mayPluginReview)
      .where(eq(mayPluginReview.userId, params.userId));
    await tx.delete(mayInterest).where(eq(mayInterest.userId, params.userId));
    await tx
      .delete(mayDeviceToken)
      .where(eq(mayDeviceToken.userId, params.userId));
    await tx
      .delete(mayComputerQueueEntry)
      .where(eq(mayComputerQueueEntry.userId, params.userId));
    await tx
      .delete(mayComputerSession)
      .where(eq(mayComputerSession.userId, params.userId));
    await tx
      .delete(mayComputerFile)
      .where(eq(mayComputerFile.userId, params.userId));
    await tx
      .delete(mayComputerJournalEntry)
      .where(eq(mayComputerJournalEntry.userId, params.userId));
    await tx
      .delete(mayComputerWorkspace)
      .where(eq(mayComputerWorkspace.userId, params.userId));
    await tx.delete(maySettings).where(eq(maySettings.userId, params.userId));

    // Supprime les runs et schedules May
    await tx
      .delete(agentRun)
      .where(
        and(
          eq(agentRun.userId, params.userId),
          eq(agentRun.originChannel, "may")
        )
      );
    await tx
      .delete(agentSchedule)
      .where(
        and(
          eq(agentSchedule.userId, params.userId),
          sql`(${agentSchedule.config}->>'originChannel') = 'may'`
        )
      );

    // Mémoire partagée : supprime uniquement les souvenirs d'origine May
    await tx
      .delete(userMemory)
      .where(
        and(
          eq(userMemory.userId, params.userId),
          inArray(userMemory.origin, [
            "may",
            "declared",
            "inferred",
            "may_declared",
            "may_inferred",
          ])
        )
      );
  });

  await recordMayAuditEvent({
    action:
      params.reason === "grace_expired"
        ? "may_purged_grace_expired"
        : "may_reset_by_user",
    detail: { deletedMessages, reason: params.reason },
    userId: params.userId,
  });

  return { deletedMessages };
}

/**
 * Exécuté par `/api/cron/may` : envoie un rappel avant expiration du délai de
 * grâce (J-7) et purge les comptes dont `graceEndsAt` est dépassé.
 */
export async function processMayGraceExpirations(): Promise<{
  purged: number;
  reminded: number;
}> {
  const db = await dbReady();
  const now = new Date();
  let purged = 0;
  let reminded = 0;

  const expired = await db
    .select({ userId: maySettings.userId })
    .from(maySettings)
    .where(
      and(
        inArray(maySettings.lifecycleState, ["frozen", "deletion_scheduled"]),
        lte(maySettings.graceEndsAt, now)
      )
    )
    .limit(50);

  for (const row of expired) {
    await resetMayAccountData({ reason: "grace_expired", userId: row.userId });
    purged += 1;
  }

  const reminderCutoff = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const dueReminders = await db
    .select({
      graceEndsAt: maySettings.graceEndsAt,
      userId: maySettings.userId,
    })
    .from(maySettings)
    .where(
      and(
        eq(maySettings.lifecycleState, "frozen"),
        lte(maySettings.graceEndsAt, reminderCutoff),
        sql`${maySettings.graceReminderSentAt} IS NULL`
      )
    )
    .limit(50);

  for (const row of dueReminders) {
    const endDateStr = row.graceEndsAt
      ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(
          row.graceEndsAt
        )
      : "prochainement";
    await db
      .insert(notification)
      .values({
        body: `Vos données May seront définitivement supprimées le ${endDateStr}. Exportez votre fil ou réabonnez-vous avant cette date.`,
        dedupeKey: `may:grace-reminder:${row.userId}:${row.graceEndsAt?.toISOString().slice(0, 10) ?? "soon"}`,
        link: "/may",
        origin: "mai",
        title: "May — Rappel avant suppression des données",
        type: "may_urgent_alert",
        userId: row.userId,
      })
      .onConflictDoNothing();

    await db
      .update(maySettings)
      .set({
        graceReminderSentAt: now,
        lifecycleState: "deletion_scheduled",
        updatedAt: now,
      })
      .where(eq(maySettings.userId, row.userId));
    reminded += 1;
  }

  return { purged, reminded };
}

/**
 * Export JSON complet et autonome des données May (distinct des exports de
 * conversations Chat/Agent/Plan).
 */
export async function exportMayAccountData(userId: string) {
  const db = await dbReady();
  const [
    chatRow,
    settingsRow,
    interests,
    briefings,
    reviews,
    findings,
    pins,
    versions,
    reactions,
    feedbacks,
    approvals,
    auditEvents,
    computer,
  ] = await Promise.all([
    getMayChat(userId),
    getMaySettings(userId),
    db
      .select()
      .from(mayInterest)
      .where(eq(mayInterest.userId, userId))
      .orderBy(desc(mayInterest.createdAt)),
    db
      .select()
      .from(mayBriefing)
      .where(eq(mayBriefing.userId, userId))
      .orderBy(desc(mayBriefing.localDate))
      .limit(365),
    db
      .select()
      .from(mayPluginReview)
      .where(eq(mayPluginReview.userId, userId))
      .orderBy(desc(mayPluginReview.createdAt))
      .limit(200),
    db
      .select()
      .from(mayPluginFinding)
      .where(eq(mayPluginFinding.userId, userId))
      .orderBy(desc(mayPluginFinding.createdAt))
      .limit(500),
    db
      .select()
      .from(mayMessagePin)
      .where(eq(mayMessagePin.userId, userId))
      .orderBy(desc(mayMessagePin.createdAt)),
    db
      .select()
      .from(mayMessageVersion)
      .where(eq(mayMessageVersion.userId, userId))
      .orderBy(desc(mayMessageVersion.createdAt))
      .limit(500),
    db
      .select()
      .from(mayMessageReaction)
      .where(eq(mayMessageReaction.userId, userId))
      .orderBy(desc(mayMessageReaction.createdAt)),
    db
      .select()
      .from(mayMessageFeedback)
      .where(eq(mayMessageFeedback.userId, userId))
      .orderBy(desc(mayMessageFeedback.updatedAt)),
    listMayApprovalsHistory({ limit: 200, userId }),
    db
      .select()
      .from(mayAuditEvent)
      .where(eq(mayAuditEvent.userId, userId))
      .orderBy(desc(mayAuditEvent.createdAt))
      .limit(500),
    exportComputerAccountMetadata(userId).catch(() => ({
      files: [],
      journal: [],
      workspace: null,
    })),
  ]);

  const messages = chatRow
    ? await db
        .select({
          attachments: message.attachments,
          createdAt: message.createdAt,
          id: message.id,
          parts: message.parts,
          role: message.role,
        })
        .from(message)
        .where(eq(message.chatId, chatRow.id))
        .orderBy(message.createdAt)
    : [];

  await recordMayAuditEvent({
    action: "may_export_generated",
    detail: {
      messageCount: messages.length,
      reactionCount: reactions.length,
    },
    userId,
  });

  return {
    approvals,
    auditEvents: auditEvents.map((e) => ({
      action: e.action,
      createdAt: e.createdAt.toISOString(),
      detail: e.detail,
      status: e.status,
    })),
    briefings: briefings.map((b) => ({
      createdAt: b.createdAt.toISOString(),
      kind: b.kind,
      localDate: b.localDate,
      periodEnd: b.periodEnd,
      periodStart: b.periodStart,
      sources: b.sources,
      status: b.status,
      timezone: b.timezone,
    })),
    computer,
    exportedAt: new Date().toISOString(),
    format: "mai-may-export-v1",
    interests: interests.map((i) => ({
      confidence: i.confidence,
      createdAt: i.createdAt.toISOString(),
      label: i.label,
      origin: i.origin,
      sourceMessageDate: i.sourceMessageDate?.toISOString() ?? null,
      sourceMessageExcerpt: i.sourceMessageExcerpt,
      sourceMessageId: i.sourceMessageId,
      status: i.status,
    })),
    messages: messages.map((m) => ({
      attachments: m.attachments,
      createdAt: m.createdAt.toISOString(),
      id: m.id,
      parts: m.parts,
      role: m.role,
    })),
    pins: pins.map((p) => ({
      createdAt: p.createdAt.toISOString(),
      kind: p.kind,
      messageId: p.messageId,
    })),
    pluginReviews: reviews.map((r) => ({
      createdAt: r.createdAt.toISOString(),
      findings: findings
        .filter((f) => f.reviewId === r.id)
        .map((f) => ({
          detail: f.detail,
          findingType: f.findingType,
          pluginName: f.pluginName,
          reportStatus: f.reportStatus,
          severity: f.severity,
        })),
      status: r.status,
    })),
    reactions: reactions.map((r) => ({
      actor: r.actor,
      createdAt: r.createdAt.toISOString(),
      emoji: r.emoji,
      messageId: r.messageId,
    })),
    feedbacks: feedbacks.map((f) => ({
      comment: f.comment,
      messageId: f.messageId,
      rating: f.rating,
      reasons: f.reasons,
      updatedAt: f.updatedAt.toISOString(),
    })),
    settings: settingsRow ? serializeMaySettings(settingsRow) : null,
    versions: versions.map((v) => ({
      author: v.author,
      createdAt: v.createdAt.toISOString(),
      messageId: v.messageId,
      parts: v.parts,
      reason: v.reason,
    })),
  };
}
