import "server-only";

import { and, desc, eq } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { createNotification } from "@/lib/db/queries/notifications";
import { createPageWithinLimit } from "@/lib/db/queries/pages";
import { listUserSearchAlerts } from "@/lib/db/queries/search-alerts";
import { page, scheduledMessage, userMemory } from "@/lib/db/schema";
import {
  buildBriefingPageTitle,
  composeDailyBriefingMarkdown,
  isDailyBriefingSchedule,
} from "@/lib/planning/daily-briefing-pure";
import {
  getTierBriefingMaxTokens,
  getTierPageLimit,
} from "@/lib/plans/tier-limits";
import { alertDayKey, normalizeAlertTimeZone } from "@/lib/search/alerts-logic";

/**
 * Exécuteur serveur du preset « Briefing quotidien ».
 *
 * - Une seule Page créée par jour et par compte (déduplication par titre
 *   canonique dans le fuseau IANA du compte).
 * - Lecture seule sur Quizzly : aucune récompense XP/gemme accordée ici.
 * - Si le quota de Pages ou de tokens est insuffisant, aucune Page vide n'est
 *   créée et une erreur claire est retournée.
 */
export async function runDailyBriefingForUser(params: {
  now?: Date;
  tier: string;
  timezone?: string | null;
  userId: string;
}): Promise<
  | { deduplicated: boolean; ok: true; pageId: string; title: string }
  | { message: string; ok: false }
> {
  const now = params.now ?? new Date();
  const tz = normalizeAlertTimeZone(params.timezone);
  const title = buildBriefingPageTitle(now, tz);
  const dayKey = alertDayKey(now, tz);

  const db = await dbReady();

  // Déduplication : ne jamais créer une seconde Page pour le même jour.
  const [existing] = await db
    .select({ id: page.id, title: page.title })
    .from(page)
    .where(and(eq(page.userId, params.userId), eq(page.title, title)))
    .limit(1);

  if (existing) {
    return {
      deduplicated: true,
      ok: true,
      pageId: existing.id,
      title: existing.title,
    };
  }

  // 1. Tâches planifiées du jour (hors briefing lui-même)
  const pending = await db
    .select({
      prompt: scheduledMessage.prompt,
      scheduledAt: scheduledMessage.scheduledAt,
      title: scheduledMessage.title,
    })
    .from(scheduledMessage)
    .where(
      and(
        eq(scheduledMessage.userId, params.userId),
        eq(scheduledMessage.status, "pending")
      )
    )
    .limit(30);

  const todaysTasks = pending.filter(
    (item) =>
      !isDailyBriefingSchedule(item) &&
      alertDayKey(new Date(item.scheduledAt), tz) === dayKey
  );

  // 2. Mémoires pertinentes
  const memories = await db
    .select({
      content: userMemory.content,
      isImportant: userMemory.isImportant,
    })
    .from(userMemory)
    .where(
      and(eq(userMemory.userId, params.userId), eq(userMemory.isEnabled, true))
    )
    .orderBy(desc(userMemory.isImportant), desc(userMemory.updatedAt))
    .limit(10);

  // 3. Nouveautés des veilles mAI Search (Lot D)
  const alerts = await listUserSearchAlerts(params.userId).catch(() => []);

  // 4. Quêtes Quizzly du jour en lecture seule (aucune récompense accordée)
  let quizzlyQuests: Array<{
    completed: boolean;
    label: string;
    progress: number;
    target: number;
  }> = [];
  try {
    const { listerQuetes } = await import("@/lib/quizzly/queries");
    const rawQuests = await listerQuetes(params.userId);
    const list = Array.isArray(rawQuests)
      ? rawQuests
      : Array.isArray((rawQuests as { quotidiennes?: unknown[] })?.quotidiennes)
        ? (rawQuests as { quotidiennes: Record<string, unknown>[] })
            .quotidiennes
        : [];
    quizzlyQuests = list.slice(0, 6).map((q: Record<string, unknown>) => ({
      completed: Boolean(q.claimed || q.reclamee || q.terminee),
      label: String(q.label || q.titre || q.title || "Quête du jour"),
      progress: Number(q.progress ?? q.progression ?? 0),
      target: Number(q.target ?? q.objectif ?? 1),
    }));
  } catch {
    quizzlyQuests = [];
  }

  const maxChars = getTierBriefingMaxTokens(params.tier) * 4;
  const content = composeDailyBriefingMarkdown({
    alerts: alerts.map((a) => ({
      preview: a.lastDigestPreview ?? [],
      query: a.query,
    })),
    date: now,
    maxChars,
    memories,
    quizzlyQuests,
    tasks: todaysTasks.map((t) => ({
      scheduledAt: t.scheduledAt,
      title: t.title || "Tâche planifiée",
    })),
    timezone: tz,
  });

  if (!content.trim()) {
    return {
      message: "Contenu de briefing vide : aucune Page créée.",
      ok: false,
    };
  }

  const pageLimit = getTierPageLimit(params.tier);
  const created = await createPageWithinLimit({
    content,
    limit: pageLimit,
    ownerIds: [params.userId],
    title,
    userId: params.userId,
  });

  if (created.status !== "created") {
    return {
      message:
        "Plafond de Pages atteint pour votre forfait : le briefing quotidien n'a pas été créé.",
      ok: false,
    };
  }

  await createNotification({
    body: `Votre ${title} est prêt (${todaysTasks.length} tâche(s), ${alerts.length} veille(s)).`,
    link: `/pages/${created.page.id}`,
    origin: "mai",
    sourceId: `daily-briefing:${params.userId}:${dayKey}`,
    title,
    type: "planning_task_completed",
    userId: params.userId,
  });

  return {
    deduplicated: false,
    ok: true,
    pageId: created.page.id,
    title,
  };
}
