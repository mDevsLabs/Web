import "server-only";

import { and, desc, eq, ilike, or } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import {
  createScheduledMessage,
  deleteScheduledMessage,
  getScheduledMessagesByUserId,
} from "@/lib/db/queries/planning";
import {
  createUserSearchAlert,
  deleteUserSearchAlert,
  listUserSearchAlerts,
  updateUserSearchAlert,
} from "@/lib/db/queries/search-alerts";
import {
  agent,
  chat,
  document,
  notification,
  project,
  skill,
} from "@/lib/db/schema";
import {
  computeNextOccurrence,
  DEFAULT_MONTHLY_POLICY,
  DEFAULT_PLANNING_TIMEZONE,
  isValidIANATimezone,
} from "@/lib/planning/recurrence";
import { computeNextAlertRunAt } from "@/lib/search/alerts-logic";

/**
 * Helpers partagés d'accès à l'espace mAI (notifications, agents, skills,
 * recherche globale, planifications et alertes de veille).
 */

export async function listUserNotificationsData(params: {
  limit?: number;
  unreadOnly?: boolean;
  userId: string;
}) {
  const db = await dbReady();
  const rows = await db
    .select({
      body: notification.body,
      createdAt: notification.createdAt,
      isRead: notification.isRead,
      origin: notification.origin,
      title: notification.title,
      type: notification.type,
    })
    .from(notification)
    .where(
      params.unreadOnly
        ? and(
            eq(notification.userId, params.userId),
            eq(notification.isRead, false)
          )
        : eq(notification.userId, params.userId)
    )
    .orderBy(desc(notification.createdAt))
    .limit(Math.min(Math.max(params.limit ?? 15, 1), 30));

  return {
    notifications: rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

export async function listUserAgentsData(userId: string) {
  const db = await dbReady();
  const rows = await db
    .select({
      description: agent.description,
      id: agent.id,
      name: agent.name,
    })
    .from(agent)
    .where(eq(agent.userId, userId))
    .orderBy(desc(agent.createdAt))
    .limit(25);
  return { agents: rows };
}

export async function listUserSkillsData(userId: string) {
  const db = await dbReady();
  const rows = await db
    .select({
      description: skill.description,
      id: skill.id,
      isEnabled: skill.isEnabled,
      name: skill.name,
    })
    .from(skill)
    .where(eq(skill.userId, userId))
    .orderBy(desc(skill.createdAt))
    .limit(25);
  return { skills: rows };
}

export async function searchWorkspaceData(params: {
  query: string;
  userId: string;
}) {
  const db = await dbReady();
  const q = params.query.trim();
  const like = `%${q}%`;

  const [chats, documents, projects] = await Promise.all([
    db
      .select({
        id: chat.id,
        mode: chat.mode,
        title: chat.title,
      })
      .from(chat)
      .where(and(eq(chat.userId, params.userId), ilike(chat.title, like)))
      .orderBy(desc(chat.lastMessageAt))
      .limit(8),
    db
      .select({
        createdAt: document.createdAt,
        id: document.id,
        title: document.title,
      })
      .from(document)
      .where(
        and(
          eq(document.userId, params.userId),
          or(ilike(document.title, like), ilike(document.content, like))
        )
      )
      .orderBy(desc(document.createdAt))
      .limit(8),
    db
      .select({
        description: project.description,
        id: project.id,
        name: project.name,
      })
      .from(project)
      .where(
        and(
          eq(project.userId, params.userId),
          or(ilike(project.name, like), ilike(project.description, like))
        )
      )
      .orderBy(desc(project.updatedAt))
      .limit(8),
  ]);

  return {
    chats,
    documents: documents.map((d) => ({
      ...d,
      createdAt: d.createdAt.toISOString(),
    })),
    projects,
  };
}

export async function listPlanningData(userId: string) {
  const items = await getScheduledMessagesByUserId({
    status: "all",
    userId,
  });
  return {
    items: items.slice(0, 20).map((item) => ({
      id: item.id,
      recurrence: item.recurrence,
      scheduledAt: item.scheduledAt.toISOString(),
      status: item.status,
      title: item.title,
    })),
  };
}

export async function createPlanningData(params: {
  dayOfMonth?: number;
  hour?: number;
  minute?: number;
  prompt?: string;
  recurrence?: "none" | "hourly" | "daily" | "weekly" | "monthly";
  timezone?: string;
  title?: string;
  userId: string;
}) {
  const hour = params.hour ?? 9;
  const minute = params.minute ?? 0;
  const tz =
    params.timezone && isValidIANATimezone(params.timezone)
      ? params.timezone
      : DEFAULT_PLANNING_TIMEZONE;
  const rec = params.recurrence ?? "daily";
  const scheduledAt =
    (rec === "none"
      ? null
      : computeNextOccurrence(
          {
            dayOfMonth: params.dayOfMonth ?? null,
            hour,
            minute,
            monthlyPolicy: DEFAULT_MONTHLY_POLICY,
            recurrence: rec,
            timezone: tz,
          },
          new Date()
        )) ?? new Date(Date.now() + 60 * 60 * 1000);

  const created = await createScheduledMessage({
    dayOfMonth: params.dayOfMonth ?? null,
    hour,
    minute,
    prompt: params.prompt ?? params.title ?? "Tâche planifiée",
    recurrence: rec,
    scheduledAt,
    timezone: tz,
    title: (params.title ?? "Envoi planifié").slice(0, 100),
    userId: params.userId,
  });

  return {
    id: created.id,
    ok: true,
    recurrence: created.recurrence,
    scheduledAt: created.scheduledAt.toISOString(),
  };
}

export async function deletePlanningData(params: {
  id: string;
  userId: string;
}) {
  await deleteScheduledMessage({ id: params.id, userId: params.userId });
  return { deleted: true, ok: true };
}

export async function listSearchAlertsData(userId: string) {
  const alerts = await listUserSearchAlerts(userId);
  return {
    alerts: alerts.map((a) => ({
      enabled: a.enabled,
      frequency: a.frequency,
      id: a.id,
      nextRunAt: a.nextRunAt.toISOString(),
      query: a.query,
    })),
  };
}

export async function createSearchAlertData(params: {
  frequency?: "daily" | "weekly";
  query: string;
  timezone?: string;
  userId: string;
}) {
  const frequency = params.frequency ?? "daily";
  const tz =
    params.timezone && isValidIANATimezone(params.timezone)
      ? params.timezone
      : DEFAULT_PLANNING_TIMEZONE;
  const created = await createUserSearchAlert({
    frequency,
    lang: "fr",
    nextRunAt: computeNextAlertRunAt({
      frequency,
      from: new Date(),
      timezone: tz,
    }),
    query: params.query.slice(0, 240),
    resultCount: 10,
    sources: ["web", "news"],
    timezone: tz,
    userId: params.userId,
  });
  return { alert: created, ok: true };
}

export async function pauseSearchAlertData(params: {
  id: string;
  userId: string;
}) {
  const updated = await updateUserSearchAlert({
    enabled: false,
    id: params.id,
    pauseReason: "Mis en pause depuis l'assistant IA.",
    userId: params.userId,
  });
  return { ok: Boolean(updated) };
}

export async function deleteSearchAlertData(params: {
  id: string;
  userId: string;
}) {
  const ok = await deleteUserSearchAlert(params.id, params.userId);
  return { deleted: ok, ok };
}
