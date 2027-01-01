import { NextResponse } from "next/server";
import { fetchUsageBundle } from "@/lib/account/usage";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { getMaiSessionToken } from "@/lib/auth/session";
import { dbReady, getRawClient } from "@/lib/db/queries/connection";
import { getUtcWeekStart } from "@/lib/db/queries/generations";

/**
 * GET /api/site/v1/usage — consommation réelle et préférences du compte pour le Site.
 *
 * L'usage est agrégé par `fetchUsageBundle` (weekly_usage, images du jour,
 * stockage cloud, speech) directement depuis Neon PostgreSQL.
 */

function isoWeekStart(): string {
  return getUtcWeekStart().toISOString();
}

async function readUserNotificationFlags(userId?: string | null): Promise<{
  newsletter?: boolean;
  notify_limits?: boolean;
}> {
  if (!userId) return {};
  if (process.env.VITEST && !process.env.TEST_WITH_REAL_DB) return {};
  try {
    await dbReady();
    const sql = getRawClient();
    if (!sql) return {};
    const rows = await sql<
      { newsletter?: boolean | null; notify_limits?: boolean | null }[]
    >`
      SELECT newsletter, notify_limits
      FROM users
      WHERE id::text = ${userId}::text
      LIMIT 1
    `;
    const row = rows[0];
    if (!row) return {};
    return {
      ...(typeof row.newsletter === "boolean"
        ? { newsletter: row.newsletter }
        : {}),
      ...(typeof row.notify_limits === "boolean"
        ? { notify_limits: row.notify_limits }
        : {}),
    };
  } catch {
    return {};
  }
}

export async function GET() {
  const token = await getMaiSessionToken();
  if (!token) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour consulter votre consommation.",
    });
  }

  const auth = await requireUser(token);
  if (!auth) {
    return errorResponse("auth_required", {
      message: "Session invalide ou expirée. Reconnectez-vous.",
      status: 401,
    });
  }

  try {
    const [bundle, prefs] = await Promise.all([
      fetchUsageBundle({
        fallbackUser: auth.user,
        sessionToken: token,
      }),
      readUserNotificationFlags(auth.user.id),
    ]);

    const weekStart = isoWeekStart();

    return NextResponse.json({
      ai: {
        limit: bundle.aiUsage.limit,
        resetAt: bundle.aiUsage.resetAt ?? null,
        tier: bundle.aiUsage.tier,
        tokensUsed: bundle.aiUsage.tokensUsed,
      },
      degraded: bundle.warnings.length > 0,
      generatedAt: new Date().toISOString(),
      speech: bundle.speechUsage
        ? {
            limit: bundle.speechUsage.limit,
            requestsCount: bundle.speechUsage.requestsCount,
            resetAt: bundle.speechUsage.resetAt ?? null,
            tier: bundle.speechUsage.tier,
            tokensUsed: bundle.speechUsage.tokensUsed,
          }
        : null,
      storage: bundle.cloudUsage,
      user: {
        avatarUrl: auth.user.avatarUrl ?? null,
        email: auth.user.email,
        id: auth.user.id ?? null,
        ...prefs,
        phone: auth.user.phone ?? null,
        tier: bundle.aiUsage.tier,
        username: auth.user.username,
      },
      warnings: bundle.warnings,
      weekStart,
    });
  } catch (error) {
    logError("GET /api/site/v1/usage", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger votre consommation pour le moment.",
    });
  }
}
