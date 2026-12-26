import { and, count, eq, inArray } from "drizzle-orm";
import { isPaidTier } from "@/lib/auth/plan";
import { requireUser } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { dbReady } from "@/lib/db/queries/connection";
import {
  agentRun,
  approvalRequest,
  maySettings,
  notification,
} from "@/lib/db/schema";
import { resolveMayDisplayName } from "@/lib/may/contracts";
import { evaluateMayFeatureFlag } from "@/lib/may/feature-flag";

/**
 * GET /api/may/status — État léger d'accès, d'onboarding et de badge urgent May.
 *
 * Ne crée JAMAIS de fil ni de ligne `MaySettings` pour un compte Free.
 */
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

export async function GET() {
  const session = await requireUser();
  if (!session) {
    return Response.json(
      {
        allowed: false,
        hasOnboarding: false,
        lifecycleState: null,
        reason: "unauthorized",
        urgentBadgeCount: 0,
      },
      { headers: NO_STORE_HEADERS, status: 200 }
    );
  }

  const tierRes = await resolveEffectiveUserTier(session.user);
  if (!tierRes.ok) {
    const isUnavailable = tierRes.response.status >= 500;
    return Response.json(
      {
        allowed: false,
        hasOnboarding: false,
        lifecycleState: null,
        reason: isUnavailable ? "unavailable" : "plan_required",
        urgentBadgeCount: 0,
      },
      { headers: NO_STORE_HEADERS }
    );
  }

  const tier = tierRes.tier;
  const paid = isPaidTier(tier);

  let settingsRow: {
    displayName: string | null;
    lifecycleState: string;
    onboardingCompletedAt: Date | null;
  } | null = null;
  try {
    const db = await dbReady();
    const [row] = await db
      .select({
        displayName: maySettings.displayName,
        lifecycleState: maySettings.lifecycleState,
        onboardingCompletedAt: maySettings.onboardingCompletedAt,
      })
      .from(maySettings)
      .where(eq(maySettings.userId, session.userId))
      .limit(1);
    settingsRow = row ?? null;
  } catch {
    settingsRow = null;
  }

  const displayName = resolveMayDisplayName(settingsRow?.displayName);

  if (!paid) {
    const isFrozen =
      settingsRow?.lifecycleState === "frozen" ||
      settingsRow?.lifecycleState === "deletion_scheduled";
    return Response.json(
      {
        allowed: isFrozen,
        ...(isFrozen ? { displayName } : {}),
        hasOnboarding: Boolean(settingsRow?.onboardingCompletedAt),
        lifecycleState: settingsRow?.lifecycleState ?? null,
        reason: isFrozen ? "frozen" : "plan_required",
        tier,
        urgentBadgeCount: 0,
      },
      { headers: NO_STORE_HEADERS }
    );
  }

  const flag = await evaluateMayFeatureFlag({
    email: session.user.email,
    tier,
    userId: session.userId,
  });

  if (!flag.allowed) {
    return Response.json(
      {
        allowed: false,
        hasOnboarding: Boolean(settingsRow?.onboardingCompletedAt),
        lifecycleState: settingsRow?.lifecycleState ?? null,
        reason: flag.reason,
        tier,
        urgentBadgeCount: 0,
      },
      { headers: NO_STORE_HEADERS }
    );
  }

  // Badge discret uniquement pour approbation urgente en attente ou alerte urgente non lue
  let urgentBadgeCount = 0;
  try {
    const db = await dbReady();
    const [[pendingApprovals], [unreadUrgent]] = await Promise.all([
      db
        .select({ total: count() })
        .from(approvalRequest)
        .innerJoin(agentRun, eq(approvalRequest.runId, agentRun.id))
        .where(
          and(
            eq(agentRun.userId, session.userId),
            eq(agentRun.originChannel, "may"),
            eq(approvalRequest.status, "pending")
          )
        ),
      db
        .select({ total: count() })
        .from(notification)
        .where(
          and(
            eq(notification.userId, session.userId),
            eq(notification.isRead, false),
            inArray(notification.type, [
              "may_urgent_alert",
              "may_approval_required",
              "may_security_notice",
            ])
          )
        ),
    ]);
    urgentBadgeCount =
      Number(pendingApprovals?.total ?? 0) + Number(unreadUrgent?.total ?? 0);
  } catch {
    urgentBadgeCount = 0;
  }

  return Response.json(
    {
      allowed: true,
      displayName,
      hasOnboarding: Boolean(settingsRow?.onboardingCompletedAt),
      lifecycleState: settingsRow?.lifecycleState ?? "active",
      reason: "ok",
      tier,
      urgentBadgeCount,
    },
    { headers: NO_STORE_HEADERS }
  );
}
