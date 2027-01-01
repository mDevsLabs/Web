import { after, NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { isResolvedAdminUser } from "@/lib/auth/admin-policy.server";
import { requireUser } from "@/lib/auth/require-user";
import { getRedisClient } from "@/lib/cache/redis-client";
import { runtimeCacheGet, runtimeCacheSet } from "@/lib/cache/runtime-cache";
import {
  broadcastNewsNotification,
  createNotification,
  getNotificationsWithUnreadCount,
  markAllNotificationsRead,
} from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { sanitizeNotificationLink } from "@/lib/notifications/link";
import { replicateVibeNotifications } from "@/lib/notifications/replication";
import {
  isNotificationOrigin,
  NOTIFICATION_TYPES,
  type NotificationType,
} from "@/lib/notifications/types";

// Réplication à la demande (sans CRON en arrière-plan) : bornée par utilisateur
// à un passage toutes les 5 minutes pour éviter d'éveiller les sources à chaque
// ouverture ou revalidation de la cloche.
const REPLICATION_THROTTLE_MS = 5 * 60_000;
const REPLICATION_CACHE_MAX_ENTRIES = 1000;
const lastReplicationByUser = new Map<string, number>();

async function maybeReplicateForUser(
  userId: string,
  email?: string | null
): Promise<void> {
  const now = Date.now();
  const throttleSeconds = Math.ceil(REPLICATION_THROTTLE_MS / 1000);
  const redis = await getRedisClient();

  if (redis) {
    try {
      const acquired = await redis.set(`notif:rep:${userId}`, String(now), {
        EX: throttleSeconds,
        NX: true,
      });
      if (acquired !== "OK") {
        return;
      }
    } catch {
      // En cas d'erreur Redis, repli transparent sur le throttle local.
      const lastAt = lastReplicationByUser.get(userId);
      if (lastAt !== undefined && now - lastAt < REPLICATION_THROTTLE_MS) {
        return;
      }
      lastReplicationByUser.set(userId, now);
    }
  } else {
    const runtimeKey = `notif:rep:${userId}`;
    const runtimeLastAt = await runtimeCacheGet<number>(runtimeKey);
    if (
      runtimeLastAt !== null &&
      now - runtimeLastAt < REPLICATION_THROTTLE_MS
    ) {
      return;
    }
    const lastAt = lastReplicationByUser.get(userId);
    if (lastAt !== undefined && now - lastAt < REPLICATION_THROTTLE_MS) {
      return;
    }
    if (lastReplicationByUser.size >= REPLICATION_CACHE_MAX_ENTRIES) {
      const oldest = lastReplicationByUser.keys().next().value as
        | string
        | undefined;
      if (oldest) {
        lastReplicationByUser.delete(oldest);
      }
    }
    lastReplicationByUser.set(userId, now);
    void runtimeCacheSet(runtimeKey, now, {
      name: "notifications-replication-throttle",
      tags: ["notifications-replication"],
      ttl: throttleSeconds,
    });
  }

  try {
    await Promise.allSettled([
      email ? replicateVibeNotifications(email) : Promise.resolve(0),
    ]);
  } catch (err) {
    console.warn(
      "[notifications] Réplication à la demande partielle :",
      err instanceof Error ? err.message : err
    );
  }
}

const notificationSchema = z.object({
  body: z.string().max(500).nullish(),
  broadcast: z.boolean().optional(),
  link: z.string().max(500).nullish(),
  title: z.string().min(1).max(120),
  type: z.string().max(50).nullish(),
});

export async function GET(request: Request) {
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const { userId } = session;
  const { searchParams } = new URL(request.url);
  // BUG-74 : valider que limit et offset sont finis (Number.isFinite) avant clamp.
  const rawLimit = Number.parseInt(searchParams.get("limit") || "20", 10);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(rawLimit, 1), 50)
    : 20;
  const rawOffset = Number.parseInt(searchParams.get("offset") || "0", 10);
  const offset = Number.isFinite(rawOffset) ? Math.max(rawOffset, 0) : 0;
  const unreadOnly = searchParams.get("unreadOnly") === "true";
  // Filtre par origine : la cloche mAI affiche les trois applications, mais
  // l'utilisateur peut n'en vouloir qu'une. Une origine inconnue est
  // ignorée — jamais appliquée comme un filtre qui ne définirait rien.
  const rawOrigins = searchParams.get("origins");
  const origins = rawOrigins
    ? rawOrigins
        .split(",")
        .map((valeur) => valeur.trim())
        .filter(isNotificationOrigin)
    : undefined;
  if (!unreadOnly && offset === 0) {
    // Hors chemin critique : la réplication inter-apps s'exécute après l'envoi
    // de la réponse via `after()` afin de libérer immédiatement le temps CPU
    // bloquant et la latence d'ouverture de la cloche.
    const replicate = () => maybeReplicateForUser(userId, session.user.email);
    try {
      after(replicate);
    } catch {
      await replicate();
    }
  }
  const { notifications, unreadCount } = await getNotificationsWithUnreadCount({
    limit,
    offset,
    origins,
    unreadOnly,
    userId,
  });
  return NextResponse.json({ notifications, unreadCount });
}

export async function POST(request: Request) {
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const { user } = session;
  const bodyResult = await readBoundedJsonBody(
    request,
    BODY_LIMITS.SIMPLE_ACTION,
    {
      fallbackOnInvalidJson: {},
    }
  );
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.data;
  const parsed = notificationSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: "Payload invalide (titre 1-120, corps/lien ≤500).",
    });
  }
  const { type, title, body: notifBody, link, broadcast } = parsed.data;

  // F-12 : le lien est rendu en `href` et utilisé comme cible de navigation.
  // Seul un chemin interne est accepté — `javascript:`, `//evil.com` et une
  // URL absolue sont refusés à l'ÉCRITURE. Le rendu revalide de son côté.
  const safeLink = sanitizeNotificationLink(link);
  if (link !== null && link !== undefined && link !== "" && !safeLink) {
    return errorResponse("invalid_request", {
      message: "Lien de notification invalide : un chemin interne est attendu.",
    });
  }

  if (broadcast) {
    // Broadcast réservé aux admins (politique unifiée dans lib/auth/admin-policy.ts).
    if (
      !(await isResolvedAdminUser({
        email: user.email,
        userId: session.userId,
      }))
    ) {
      return errorResponse("access_denied");
    }
    const result = await broadcastNewsNotification({
      body: notifBody ?? null,
      link: safeLink,
      title,
    });
    return NextResponse.json(result);
  }

  // single notification - for system triggers, not direct user creation; but allow manual test
  if (!title || !type) {
    return errorResponse("invalid_request", {
      message: "Les champs 'type' et 'titre' sont obligatoires.",
    });
  }
  // Aligné sur `Notification_type_check` (migration 0026) via
  // NOTIFICATION_TYPES. Cette liste n'en listait que 5 : les 6 types Agent et
  // `project_member_joined` étaient rejetés en 400 alors que la contrainte
  // base les autorisait. Les types Agent sont produits en interne par
  // lib/agent/notifications, mais ils doivent aussi pouvoir transiter par
  // cette route (tests, rejeux, intégrations).
  const allowed: readonly string[] = NOTIFICATION_TYPES;
  if (!allowed.includes(type)) {
    return errorResponse("invalid_request", {
      message: "Type de notification invalide.",
    });
  }
  const created = await createNotification({
    body: notifBody ?? null,
    link: safeLink,
    title,
    type: type as NotificationType,
    userId: session.userId,
  });
  return NextResponse.json(created);
}

export async function PATCH(request: Request) {
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const bodyResult2 = await readBoundedJsonBody<{ action?: unknown }>(
    request,
    BODY_LIMITS.SIMPLE_ACTION,
    {
      fallbackOnInvalidJson: {},
    }
  );
  if (!bodyResult2.ok) {
    return bodyResult2.response;
  }
  const body = bodyResult2.data;
  if (body.action === "markAllRead") {
    await markAllNotificationsRead(session.userId);
    // Ce marquage porte sur la table unifiée. Vibe a sa propre granularité :
    // il est propagé par le CLIENT, seul détenteur du JWT Vibe.
    return NextResponse.json({ success: true });
  }
  return errorResponse("invalid_request", {
    message: "Action invalide.",
  });
}

export async function DELETE(request: Request) {
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const { userId } = session;
  const { searchParams } = new URL(request.url);
  const clearRead = searchParams.get("clearRead") === "true";
  const all = searchParams.get("all") === "true";

  if (all) {
    const { deleteAllNotifications } = await import("@/lib/db/queries");
    await deleteAllNotifications(userId);
    return NextResponse.json({ success: true });
  }

  if (clearRead) {
    // Filtre `isRead` EN BASE, sans borne de lot : les lues anciennes ne sont
    // plus invisibles derrière les 50 notifications récentes.
    const { deleteReadNotifications } = await import("@/lib/db/queries");
    const result = await deleteReadNotifications(userId);
    return NextResponse.json(result);
  }

  // Also check if body has action: 'deleteAll'
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    try {
      const bodyResult = await readBoundedJsonBody<{ action?: unknown }>(
        request,
        BODY_LIMITS.SIMPLE_ACTION,
        { fallbackOnInvalidJson: {} }
      );
      if (!bodyResult.ok) {
        return bodyResult.response;
      }
      const body = bodyResult.data;
      if (body?.action === "deleteAll") {
        const { deleteAllNotifications } = await import("@/lib/db/queries");
        await deleteAllNotifications(userId);
        return NextResponse.json({ success: true });
      }
    } catch (error) {
      console.warn("Corps JSON invalide pour DELETE notifications:", error);
    }
  }

  return errorResponse("invalid_request", {
    message: "Action de suppression invalide.",
  });
}
