import { and, count, desc, eq, inArray } from "drizzle-orm";
import { errorResponse, logError } from "@/lib/api/error-response";
import { getWeeklyAiTokenUsage } from "@/lib/db/queries/chats";
import { dbReady } from "@/lib/db/queries/connection";
import { agentRun, mayBriefing, notification } from "@/lib/db/schema";
import { requireMayAccess } from "@/lib/may/access";
import {
  getMaySettings,
  getOrCreateMaySettings,
  serializeMaySettings,
} from "@/lib/may/settings";
import {
  getMayChat,
  getOrCreateMayChat,
  listMayMessagesPaginated,
} from "@/lib/may/thread";
import { getTierChatWeeklyLimit } from "@/lib/plans/tier-limits";
import { getWeeklyResetDate } from "@/lib/plans/usage-engine";

/**
 * GET /api/may/thread — État complet du fil singleton May :
 * réglages résumés, quota, briefing du jour, messages récents paginés
 * (avec réactions et épingles/favoris) et indicateur d'activité discret.
 */
export async function GET(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: true, request });
  if (!access.allowed) {
    return access.response;
  }

  const { userId, tier, lifecycleState } = access.context;
  const { searchParams } = new URL(request.url);
  const limitParam = Number(searchParams.get("limit") ?? 40);
  const limit = Number.isFinite(limitParam)
    ? Math.min(Math.max(Math.floor(limitParam), 1), 100)
    : 40;

  try {
    const isFrozen =
      lifecycleState === "frozen" || lifecycleState === "deletion_scheduled";
    const settingsRow = isFrozen
      ? await getMaySettings(userId)
      : await getOrCreateMaySettings(userId);

    if (!settingsRow) {
      return errorResponse("not_found", {
        message: "Aucun fil May existant.",
      });
    }

    const chatRow = isFrozen
      ? await getMayChat(userId)
      : await getOrCreateMayChat(userId);

    const db = await dbReady();
    const [page, weeklyUsedRaw, activeRunsRow, latestBriefing, unreadUrgent] =
      await Promise.all([
        chatRow
          ? listMayMessagesPaginated({
              chatId: chatRow.id,
              direction: "before",
              limit,
              userId,
            })
          : Promise.resolve({ hasMore: false, messages: [], nextCursor: null }),
        getWeeklyAiTokenUsage({ userId }),
        db
          .select({ total: count() })
          .from(agentRun)
          .where(
            and(
              eq(agentRun.userId, userId),
              eq(agentRun.originChannel, "may"),
              inArray(agentRun.status, [
                "queued",
                "running",
                "waiting_for_tool",
              ])
            )
          ),
        db
          .select()
          .from(mayBriefing)
          .where(eq(mayBriefing.userId, userId))
          .orderBy(desc(mayBriefing.localDate))
          .limit(1),
        db
          .select({ total: count() })
          .from(notification)
          .where(
            and(
              eq(notification.userId, userId),
              eq(notification.isRead, false),
              inArray(notification.type, [
                "may_urgent_alert",
                "may_approval_required",
                "may_security_notice",
              ])
            )
          ),
      ]);

    const weeklyLimit = getTierChatWeeklyLimit(tier);
    const weeklyUsed = weeklyUsedRaw ?? 0;
    const quotaPercent =
      weeklyLimit > 0
        ? Math.min(100, Math.round((weeklyUsed / weeklyLimit) * 100))
        : 0;
    const quotaExhausted = weeklyLimit > 0 && weeklyUsed >= weeklyLimit;

    return Response.json(
      {
        activeBackgroundTasks: Number(activeRunsRow[0]?.total ?? 0),
        chatId: chatRow?.id ?? null,
        hasMore: page.hasMore,
        hasOnboarding: Boolean(settingsRow.onboardingCompletedAt),
        latestBriefing: latestBriefing[0]
          ? {
              id: latestBriefing[0].id,
              kind: latestBriefing[0].kind,
              localDate: latestBriefing[0].localDate,
              messageId: latestBriefing[0].messageId,
              status: latestBriefing[0].status,
            }
          : null,
        messages: page.messages,
        nextCursor: page.nextCursor,
        quota: {
          alertPercent: settingsRow.quotaAlertPercent,
          exhausted: quotaExhausted,
          limit: weeklyLimit,
          percent: quotaPercent,
          resetAt: getWeeklyResetDate().toISOString(),
          used: weeklyUsed,
        },
        settings: serializeMaySettings(settingsRow),
        urgentUnreadCount: Number(unreadUrgent[0]?.total ?? 0),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/may/thread", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger votre fil May pour le moment.",
    });
  }
}
