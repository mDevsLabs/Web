import { NextResponse } from "next/server";
import { fetchUsageBundle } from "@/lib/account/usage";
import { errorResponse, logError } from "@/lib/api/error-response";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { requireCodeBearerUser } from "@/lib/code/auth-bearer";
import {
  getTierChatWeeklyLimit,
  getTierLimits,
  getTierTranscriptionDailyMinutes,
} from "@/lib/plans/tier-limits";

function percentOf(used: number, limit: number): number {
  return limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
}

export async function GET(request: Request) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  // Résout le forfait depuis Neon (`users.tier`) plutôt que depuis le cache
  // JWT afin que le plafond hebdomadaire soit strictement identique au Web.
  const tierRes = await resolveEffectiveUserTier(auth.user);
  if (!tierRes.ok) {
    return tierRes.response;
  }
  const canonicalTierLabel = getTierLimits(tierRes.tier).label;
  const canonicalLimit = getTierChatWeeklyLimit(tierRes.tier);

  try {
    const bundle = await fetchUsageBundle({
      fallbackUser: {
        ...auth.user,
        limit: canonicalLimit,
        tier: canonicalTierLabel,
      },
      sessionToken: auth.token,
    });
    const tier = canonicalTierLabel;
    const aiPercent = percentOf(
      bundle.aiUsage.tokensUsed,
      bundle.aiUsage.limit
    );
    const images = bundle.imagesUsage
      ? (() => {
          const usedToday = bundle.imagesUsage.usedToday ?? 0;
          const dailyLimit = bundle.imagesUsage.dailyLimit ?? 0;
          return {
            dailyLimit,
            percent: percentOf(usedToday, dailyLimit),
            resetAt: bundle.imagesUsage.resetAt ?? null,
            usedToday,
          };
        })()
      : null;
    const speech = bundle.speechUsage
      ? {
          limit: bundle.speechUsage.limit,
          percent: percentOf(
            bundle.speechUsage.tokensUsed,
            bundle.speechUsage.limit
          ),
          requestsCount: bundle.speechUsage.requestsCount ?? 0,
          resetAt: bundle.speechUsage.resetAt ?? null,
          tokensUsed: bundle.speechUsage.tokensUsed,
          transcriptionDailyMinutesLimit:
            getTierTranscriptionDailyMinutes(tier),
        }
      : null;
    const storage = bundle.cloudUsage
      ? {
          bytesLimit: bundle.cloudUsage.bytesLimit,
          bytesUsed: bundle.cloudUsage.bytesUsed,
          filesCount: bundle.cloudUsage.filesCount,
          overLimit: bundle.cloudUsage.overLimit,
          percent:
            bundle.cloudUsage.percentUsed ||
            percentOf(
              bundle.cloudUsage.bytesUsed,
              bundle.cloudUsage.bytesLimit
            ),
        }
      : null;

    return NextResponse.json(
      {
        ai: {
          limit: bundle.aiUsage.limit,
          percent: aiPercent,
          resetAt: bundle.aiUsage.resetAt ?? null,
          tokensUsed: bundle.aiUsage.tokensUsed,
          weekStart: auth.user.weekStart ?? null,
        },
        avatarUrl: auth.user.avatarUrl ?? null,
        email: auth.user.email,
        id: auth.userId,
        images,
        limit: bundle.aiUsage.limit,
        ok: true,
        resetAt: bundle.aiUsage.resetAt ?? null,
        speech,
        storage,
        tier,
        tokensUsed: bundle.aiUsage.tokensUsed,
        usageUrl: new URL("/settings", request.url).toString(),
        username: auth.user.username,
        weekStart: auth.user.weekStart ?? null,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    logError("GET /api/code/usage", error);
    return errorResponse("service_unavailable", {
      message: "Impossible de charger le quota mAI pour le moment.",
    });
  }
}
