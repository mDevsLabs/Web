import { NextResponse } from "next/server";
import { fetchUsageBundle } from "@/lib/account/usage";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireCodeBearerUser } from "@/lib/code/auth-bearer";

export async function GET(request: Request) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const bundle = await fetchUsageBundle({
      fallbackUser: auth.user,
      sessionToken: auth.token,
    });

    return NextResponse.json(
      {
        avatarUrl: auth.user.avatarUrl ?? null,
        email: auth.user.email,
        id: auth.userId,
        limit: bundle.aiUsage.limit,
        ok: true,
        resetAt: bundle.aiUsage.resetAt ?? null,
        tier: bundle.aiUsage.tier,
        tokensUsed: bundle.aiUsage.tokensUsed,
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
