import "server-only";
import { and, count, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import {
  type NOTIFICATION_TYPES,
  type NotificationOrigin,
  type NotificationType,
  originForNotificationType,
} from "@/lib/notifications/types";
import { notification, userNotificationPrefs } from "../schema";
import * as connection from "./connection";
import { dbReady } from "./connection";

async function resolveNotificationReadDb() {
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (hasDbUrl && typeof connection.getHttpDb === "function") {
    return connection.getHttpDb();
  }
  return await dbReady();
}

// ==========================================
// NOTIFICATIONS QUERIES
// ==========================================

export async function getUserNotificationPrefs(userId: string) {
  const db = await resolveNotificationReadDb();
  const [prefs] = await db
    .select()
    .from(userNotificationPrefs)
    .where(eq(userNotificationPrefs.userId, userId))
    .limit(1);
  if (prefs) {
    return prefs;
  }
  // default prefs if not exists
  //
  // Les préférences Agent sont incluses : l'écran groupé les affiche, et une
  // absence vaudrait « faux » — donc une case cochée qui ne l'est pas.
  return {
    agentApprovalRequired: true,
    agentRunFailed: true,
    agentRunFinished: true,
    agentUserInputRequired: true,
    aiResponse: true,
    createdAt: new Date(),
    enabled: false,
    mcpAccessRequest: true,
    mcpCreated: true,
    news: true,
    planningTaskCompleted: true,
    planningTaskFailed: true,
    projectCreated: true,
    quotaWarning: true,
    regenerateMode: "truncate" as const,
    updatedAt: new Date(),
    userId,
  };
}

export async function upsertUserNotificationPrefs(
  userId: string,
  data: Partial<{
    enabled: boolean;
    aiResponse: boolean;
    projectCreated: boolean;
    mcpCreated: boolean;
    mcpAccessRequest: boolean;
    news: boolean;
    planningTaskCompleted: boolean;
    planningTaskFailed: boolean;
    pushEnabled: boolean;
    emailDigestFrequency: "off" | "daily" | "weekly";
    quotaWarning: boolean;
    regenerateMode: "truncate" | "fork";
    // Préférences Agent (migration 0017) : elles existent en base et sont
    // exposées par l'API, mais le type d'écriture ne les mentionnait pas —
    // l'upsert les acceptait par accident (spread), sans les insérer
    // correctement sur une ligne neuve.
    agentApprovalRequired: boolean;
    agentRunFailed: boolean;
    agentRunFinished: boolean;
    agentUserInputRequired: boolean;
  }>
) {
  const db = await dbReady();
  const updateSet: Partial<typeof userNotificationPrefs.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (data.enabled !== undefined) updateSet.enabled = data.enabled;
  if (data.aiResponse !== undefined) updateSet.aiResponse = data.aiResponse;
  if (data.projectCreated !== undefined)
    updateSet.projectCreated = data.projectCreated;
  if (data.mcpCreated !== undefined) updateSet.mcpCreated = data.mcpCreated;
  if (data.mcpAccessRequest !== undefined)
    updateSet.mcpAccessRequest = data.mcpAccessRequest;
  if (data.news !== undefined) updateSet.news = data.news;
  if (data.planningTaskCompleted !== undefined)
    updateSet.planningTaskCompleted = data.planningTaskCompleted;
  if (data.planningTaskFailed !== undefined)
    updateSet.planningTaskFailed = data.planningTaskFailed;
  if (data.pushEnabled !== undefined) updateSet.pushEnabled = data.pushEnabled;
  if (data.emailDigestFrequency !== undefined)
    updateSet.emailDigestFrequency = data.emailDigestFrequency;
  if (data.quotaWarning !== undefined)
    updateSet.quotaWarning = data.quotaWarning;
  if (data.regenerateMode !== undefined)
    updateSet.regenerateMode = data.regenerateMode;
  if (data.agentApprovalRequired !== undefined)
    updateSet.agentApprovalRequired = data.agentApprovalRequired;
  if (data.agentRunFailed !== undefined)
    updateSet.agentRunFailed = data.agentRunFailed;
  if (data.agentRunFinished !== undefined)
    updateSet.agentRunFinished = data.agentRunFinished;
  if (data.agentUserInputRequired !== undefined)
    updateSet.agentUserInputRequired = data.agentUserInputRequired;

  const [saved] = await db
    .insert(userNotificationPrefs)
    .values({
      agentApprovalRequired: data.agentApprovalRequired ?? true,
      agentRunFailed: data.agentRunFailed ?? true,
      agentRunFinished: data.agentRunFinished ?? true,
      agentUserInputRequired: data.agentUserInputRequired ?? true,
      aiResponse: data.aiResponse ?? true,
      emailDigestFrequency: data.emailDigestFrequency ?? "off",
      enabled: data.enabled ?? false,
      mcpAccessRequest: data.mcpAccessRequest ?? true,
      mcpCreated: data.mcpCreated ?? true,
      news: data.news ?? true,
      planningTaskCompleted: data.planningTaskCompleted ?? true,
      planningTaskFailed: data.planningTaskFailed ?? true,
      projectCreated: data.projectCreated ?? true,
      pushEnabled: data.pushEnabled ?? false,
      quotaWarning: data.quotaWarning ?? true,
      regenerateMode: data.regenerateMode ?? "truncate",
      userId,
    })
    .onConflictDoUpdate({
      set: updateSet,
      target: userNotificationPrefs.userId,
    })
    .returning();
  return saved;
}

export async function createNotification(data: {
  userId: string;
  type: NotificationType;
  title: string;
  body?: string | null;
  dedupeKey?: string | null;
  isGhostMode?: boolean;
  link?: string | null;
  /** Origine de l'événement. Déduite du type quand elle est omise. */
  origin?: NotificationOrigin;
  /** Identifiant de l'événement dans sa source. */
  sourceId?: string | null;
  /** Charge utile propre à la source. */
  sourceMeta?: Record<string, unknown> | null;
}) {
  if (data.isGhostMode) {
    return null;
  }
  const db = await dbReady();
  const { notification } = await import("../schema");
  const origin = data.origin ?? originForNotificationType(data.type);
  let shouldSendPush = origin === "vibe";
  // check prefs gating
  try {
    const prefs = await getUserNotificationPrefs(data.userId);
    // Le gate `enabled` ne s'applique PAS aux notifications RÉPLIQUÉES.
    // Une notification Vibe a déjà été décidée par sa source :
    // la rejuger par le réglage global de mAI la ferait disparaître alors
    // que l'utilisateur l'a demandée dans l'application d'origine. Seules
    // les notifications natives de mAI obéissent à `prefs.enabled`.
    if (!prefs.enabled && origin === "mai") {
      return null;
    }
    if (origin === "mai") {
      shouldSendPush = Boolean(
        (prefs as { pushEnabled?: boolean }).pushEnabled
      );
    }
    // Le gate DOIT couvrir les 12 types. Un type absent de cette table
    // valait `undefined`, donc différent de `false` : la notification passait
    // sans jamais consulter la préférence correspondante. C'était le cas des
    // 6 types `agent_*` et de `project_member_joined`, dont les colonnes
    // existent en base (migrations 0017 / 0020) mais n'étaient pas câblées ici.
    // `?? true` reste le repli : une ligne de prefs partielle (base antérieure
    // à une migration) ne doit jamais faire perdre une notification.
    const gate: Record<string, boolean> = {
      agent_approval_required: (prefs as any).agentApprovalRequired ?? true,
      agent_run_failed: (prefs as any).agentRunFailed ?? true,
      agent_run_finished: (prefs as any).agentRunFinished ?? true,
      agent_user_input_required: (prefs as any).agentUserInputRequired ?? true,
      ai_response: prefs.aiResponse,
      may_task_completed: (prefs as any).planningTaskCompleted ?? true,
      may_task_failed: (prefs as any).planningTaskFailed ?? true,
      mcp_access_request: prefs.mcpAccessRequest,
      mcp_created: prefs.mcpCreated,
      news: prefs.news,
      planning_task_completed: (prefs as any).planningTaskCompleted ?? true,
      planning_task_failed: (prefs as any).planningTaskFailed ?? true,
      project_created: prefs.projectCreated,
      project_invited: prefs.projectCreated,
      // Pas de colonne dédiée : la participation à un projet est un événement
      // factuel, governed par projectCreated.
      project_member_joined: prefs.projectCreated,
      quizzly_gift: prefs.news,
      quizzly_league: prefs.news,
      quizzly_reminder: prefs.news,
      quizzly_streak: prefs.news,
      quota_warning: (prefs as any).quotaWarning ?? true,
    };
    // Les types répliqués (Vibe) ne sont pas dans la table : leur
    // décision a été prise à la source. `undefined` ne doit donc pas être
    // lu comme « à vérifier ».
    const decision = gate[data.type];
    if (decision === false) {
      return null;
    }
  } catch (prefsErr) {
    // Repli volontaire : préférences illisibles → notification envoyée par
    // défaut, mais l'incident est tracé.
    console.warn("Préférences de notification illisibles:", prefsErr);
  }
  const [created] = await db
    .insert(notification)
    .values({
      body: data.body ?? null,
      dedupeKey: data.dedupeKey ?? null,
      link: data.link ?? null,
      origin,
      sourceId: data.sourceId ?? null,
      sourceMeta: (data.sourceMeta as any) ?? null,
      title: data.title,
      type: data.type,
      userId: data.userId,
    })
    .onConflictDoNothing()

    .returning();
  if (created && shouldSendPush) {
    // Envoi Web Push borné, best-effort (ne bloque jamais l'écriture en base).
    import("@/lib/notifications/push")
      .then(({ sendWebPushToUser }) =>
        sendWebPushToUser({
          body: created.body,
          link: created.link,
          title: created.title,
          userId: created.userId,
        })
      )
      .catch(() => undefined);
  }
  return created;
}

/**
 * Réplique une notification venue d'une autre application.
 *
 * L'upsert est idempotent : la contrainte unique `(origin, sourceId)` fait
 * qu'un rejeu de tick ne duplique rien. C'est ce qui rend le tick de
 * réplication sans risque.
 */
export async function replicateNotification(data: {
  body?: string | null;
  createdAt?: Date;
  dedupeKey?: string | null;
  link?: string | null;
  origin: NotificationOrigin;
  sourceId: string;
  sourceMeta?: Record<string, unknown> | null;
  title: string;
  type: (typeof NOTIFICATION_TYPES)[number];
  userId: string;
}) {
  const db = await dbReady();
  const [created] = await db
    .insert(notification)
    .values({
      body: data.body ?? null,
      createdAt: data.createdAt ?? new Date(),
      dedupeKey: data.dedupeKey ?? null,
      link: data.link ?? null,
      origin: data.origin,
      sourceId: data.sourceId,
      sourceMeta: (data.sourceMeta as any) ?? null,
      title: data.title,
      type: data.type,
      userId: data.userId,
    })
    .onConflictDoNothing({
      target: [notification.origin, notification.sourceId],
      where: sql`${notification.sourceId} is not null`,
    })
    .returning();
  return created ?? null;
}

/**
 * Réplication en lot (batch) de notifications.
 * Réduit drastiquement le nombre d'allers-retours SQL lors des synchronisations cron.
 */
export async function replicateNotificationsBatch(
  items: Array<{
    body?: string | null;
    createdAt?: Date;
    dedupeKey?: string | null;
    link?: string | null;
    origin: NotificationOrigin;
    sourceId: string;
    sourceMeta?: Record<string, unknown> | null;
    title: string;
    type: (typeof NOTIFICATION_TYPES)[number];
    userId: string;
  }>
): Promise<number> {
  if (!Array.isArray(items) || items.length === 0) {
    return 0;
  }
  const db = await dbReady();
  const rows = items.map((data) => ({
    body: data.body ?? null,
    createdAt: data.createdAt ?? new Date(),
    dedupeKey: data.dedupeKey ?? null,
    link: data.link ?? null,
    origin: data.origin,
    sourceId: data.sourceId,
    sourceMeta: (data.sourceMeta as any) ?? null,
    title: data.title,
    type: data.type,
    userId: data.userId,
  }));

  const inserted = await db
    .insert(notification)
    .values(rows)
    .onConflictDoNothing({
      target: [notification.origin, notification.sourceId],
      where: sql`${notification.sourceId} is not null`,
    })
    .returning({
      body: notification.body,
      id: notification.id,
      link: notification.link,
      title: notification.title,
      userId: notification.userId,
    });

  // Seules les lignes réellement insérées (non dupliquées par ON CONFLICT)
  // déclenchent un Web Push : rejouer le tick ne renvoie aucun doublon.
  if (inserted.length > 0) {
    import("@/lib/notifications/push")
      .then(async ({ isWebPushConfigured, sendWebPushToUser }) => {
        if (!isWebPushConfigured()) {
          return;
        }
        await Promise.all(
          inserted.slice(0, 20).map((item) =>
            sendWebPushToUser({
              body: item.body,
              link: item.link,
              title: item.title,
              userId: item.userId,
            })
          )
        );
      })
      .catch(() => undefined);
  }

  return inserted.length;
}

export async function getNotificationsByUserId({
  userId,
  limit = 20,
  offset = 0,
  unreadOnly = false,
  origins,
}: {
  userId: string;
  limit?: number;
  offset?: number;
  unreadOnly?: boolean;
  /** Restreint la lecture à certaines origines. Absent = toutes. */
  origins?: NotificationOrigin[];
}) {
  const db = await resolveNotificationReadDb();
  const { notification } = await import("../schema");
  const conditions = [eq(notification.userId, userId)];
  if (unreadOnly) {
    conditions.push(eq(notification.isRead, false));
  }
  if (origins && origins.length > 0) {
    conditions.push(inArray(notification.origin, origins));
  }
  const rows = await db
    .select()
    .from(notification)
    .where(and(...conditions))
    .orderBy(desc(notification.createdAt))
    .limit(Math.min(limit, 50))
    .offset(offset);
  return rows;
}

export async function getUnreadNotificationCount(
  userId: string,
  origins?: NotificationOrigin[]
) {
  const db = await resolveNotificationReadDb();
  const { notification } = await import("../schema");
  const conditions = [
    eq(notification.userId, userId),
    eq(notification.isRead, false),
  ];
  if (origins && origins.length > 0) {
    conditions.push(inArray(notification.origin, origins));
  }
  const [row] = await db
    .select({ count: count() })
    .from(notification)
    .where(and(...conditions));
  return Number(row?.count ?? 0);
}

/**
 * Lit la page de notifications ET le total non lu en UNE seule requête SQL
 * (évite deux allers-retours séquentiels à chaque ouverture de la cloche).
 */
export async function getNotificationsWithUnreadCount({
  userId,
  limit = 20,
  offset = 0,
  unreadOnly = false,
  origins,
}: {
  userId: string;
  limit?: number;
  offset?: number;
  unreadOnly?: boolean;
  origins?: NotificationOrigin[];
}) {
  const db = await resolveNotificationReadDb();
  const conditions = [eq(notification.userId, userId)];
  if (unreadOnly) {
    conditions.push(eq(notification.isRead, false));
  }
  if (origins && origins.length > 0) {
    conditions.push(inArray(notification.origin, origins));
  }

  const unreadSubqueryConditions = [
    sql`n2."userId" = ${userId}`,
    sql`n2."isRead" = false`,
  ];
  if (origins && origins.length > 0) {
    const originsList = sql.join(
      origins.map((origin) => sql`${origin}`),
      sql`, `
    );
    unreadSubqueryConditions.push(sql`n2."origin" IN (${originsList})`);
  }

  const rows = await db
    .select({
      body: notification.body,
      createdAt: notification.createdAt,
      dedupeKey: notification.dedupeKey,
      id: notification.id,
      isRead: notification.isRead,
      link: notification.link,
      origin: notification.origin,
      sourceId: notification.sourceId,
      sourceMeta: notification.sourceMeta,
      title: notification.title,
      type: notification.type,
      unreadCount: sql<number>`(
        SELECT count(*)::int FROM "Notification" n2
        WHERE ${sql.join(unreadSubqueryConditions, sql` AND `)}
      )`,
      userId: notification.userId,
    })
    .from(notification)
    .where(and(...conditions))
    .orderBy(desc(notification.createdAt))
    .limit(Math.min(limit, 50))
    .offset(offset);

  if (rows.length === 0) {
    if (offset === 0 && unreadOnly) {
      return { notifications: [], unreadCount: 0 };
    }
    const unreadCount = await getUnreadNotificationCount(userId, origins);
    return { notifications: [], unreadCount };
  }

  const unreadCount = Number(rows[0]?.unreadCount ?? 0);
  const notifications = rows.map(({ unreadCount: _ignored, ...rest }) => rest);
  return { notifications, unreadCount };
}

export async function markNotificationRead({
  id,
  userId,
  isRead = true,
}: {
  id: string;
  userId: string;
  isRead?: boolean;
}) {
  const db = await dbReady();
  const { notification } = await import("../schema");
  const [updated] = await db
    .update(notification)
    .set({ isRead })
    .where(and(eq(notification.id, id), eq(notification.userId, userId)))
    .returning();
  return updated ?? null;
}

export async function markAllNotificationsRead(userId: string) {
  const db = await dbReady();
  const { notification } = await import("../schema");
  await db
    .update(notification)
    .set({ isRead: true })
    .where(
      and(eq(notification.userId, userId), eq(notification.isRead, false))
    );
  return { success: true };
}

export async function deleteNotification({
  id,
  userId,
}: {
  id: string;
  userId: string;
}) {
  const db = await dbReady();
  const { notification } = await import("../schema");
  const [deleted] = await db
    .delete(notification)
    .where(and(eq(notification.id, id), eq(notification.userId, userId)))
    .returning();
  return deleted ?? null;
}

/**
 * Notification unifiée correspondant à un événement de source.
 *
 * Sert à la propagation du « lu » : retrouver l'événement répliqué pour
 * connaître son `sourceId` et son `sourceMeta` avant de prévenir la source.
 */
export async function getNotificationBySource({
  origin,
  sourceId,
  userId,
}: {
  origin: NotificationOrigin;
  sourceId: string;
  userId: string;
}) {
  const db = await dbReady();
  const { notification } = await import("../schema");
  const [row] = await db
    .select()
    .from(notification)
    .where(
      and(
        eq(notification.userId, userId),
        eq(notification.origin, origin),
        eq(notification.sourceId, sourceId)
      )
    )
    .limit(1);
  return row ?? null;
}

export async function deleteAllNotifications(userId: string) {
  const db = await dbReady();
  const { notification } = await import("../schema");
  await db.delete(notification).where(eq(notification.userId, userId));
  return { success: true };
}

/**
 * Supprime TOUTES les notifications lues du compte, sans borne silencieuse.
 *
 * L'ancienne route chargeait les 50 plus récentes puis filtrait `isRead` en
 * mémoire : avec 50 non-lues récentes et 10 lues plus anciennes, elle
 * répondait `deleted: 0` et ne les atteignait jamais. Le filtre est ici en SQL
 * et `RETURNING` fournit le compte réel des lignes supprimées.
 */
export async function deleteReadNotifications(userId: string) {
  const db = await dbReady();
  const { notification } = await import("../schema");
  const deleted = await db
    .delete(notification)
    .where(and(eq(notification.userId, userId), eq(notification.isRead, true)))
    .returning({ id: notification.id });
  return { deleted: deleted.length };
}

export async function broadcastNewsNotification(data: {
  title: string;
  body?: string | null;
  link?: string | null;
}) {
  const db = await dbReady();
  const { userNotificationPrefs, notification } = await import("../schema");
  // get all users with enabled+news
  const eligible = await db
    .select({ userId: userNotificationPrefs.userId })
    .from(userNotificationPrefs)
    .where(
      and(
        eq(userNotificationPrefs.enabled, true),
        eq(userNotificationPrefs.news, true)
      )
    );
  if (eligible.length === 0) {
    return { sent: 0 };
  }
  const values = eligible.map((e) => ({
    body: data.body ?? null,
    link: data.link ?? null,
    title: data.title,
    type: "news" as const,
    userId: e.userId,
  }));
  // batch insert 500 at a time
  let sent = 0;
  for (let i = 0; i < values.length; i += 500) {
    const chunk = values.slice(i, i + 500);
    await db.insert(notification).values(chunk as any);
    sent += chunk.length;
  }
  return { sent };
}

/**
 * Liste les `sourceId` encore marqués non lus sur la table hôte `Notification`
 * pour un compte et une origine donnés, afin de converger l'état lu depuis
 * l'application source sans jamais écrire dans ses tables.
 */
export async function listUnreadReplicatedSourceIds(params: {
  origin: NotificationOrigin;
  userId: string;
}): Promise<string[]> {
  const db = await resolveNotificationReadDb();
  const { notification } = await import("../schema");
  const rows = await db
    .select({ sourceId: notification.sourceId })
    .from(notification)
    .where(
      and(
        eq(notification.userId, params.userId),
        eq(notification.origin, params.origin),
        eq(notification.isRead, false),
        isNotNull(notification.sourceId)
      )
    )
    .limit(500);
  return rows
    .map((r) => r.sourceId)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
}

/**
 * Marque comme lues dans la table hôte `Notification` les notifications déjà
 * lues dans leur application d'origine.
 */
export async function markReplicatedNotificationsRead(params: {
  origin: NotificationOrigin;
  sourceIds: readonly string[];
  userId: string;
}): Promise<number> {
  if (params.sourceIds.length === 0) return 0;
  const db = await dbReady();
  const { notification } = await import("../schema");
  const updated = await db
    .update(notification)
    .set({ isRead: true })
    .where(
      and(
        eq(notification.userId, params.userId),
        eq(notification.origin, params.origin),
        eq(notification.isRead, false),
        inArray(notification.sourceId, [...params.sourceIds])
      )
    )
    .returning({ id: notification.id });
  return updated.length;
}

/**
 * Liste les adresses e-mail des comptes ayant au moins une notification
 * répliquée encore non lue sur l'hôte (lecture pure via `getHttpSql` si dispo).
 */
export async function listHostEmailsWithUnreadNotifications(
  origin: NotificationOrigin,
  limit = 500
): Promise<string[]> {
  const query = `
    SELECT DISTINCT LOWER(u.email) AS email
    FROM "Notification" n
    JOIN users u ON u.id::text = n."userId"
    WHERE n.origin = $1
      AND n."isRead" = false
      AND u.email IS NOT NULL
      AND TRIM(u.email) <> ''
    LIMIT $2
  `;
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  let rows: Array<{ email: string | null }> = [];
  if (hasDbUrl && typeof connection.getHttpSql === "function") {
    rows = (await connection
      .getHttpSql()
      .query(query, [origin, limit])) as Array<{ email: string | null }>;
  } else {
    await dbReady();
    const raw = connection.getRawClient();
    if (!raw) return [];
    rows = (await raw.unsafe(query, [origin, limit])) as Array<{
      email: string | null;
    }>;
  }
  return rows
    .map((r) =>
      String(r.email ?? "")
        .trim()
        .toLowerCase()
    )
    .filter((e) => e.length > 0);
}
