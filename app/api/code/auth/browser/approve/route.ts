import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { approveBrowserLoginChallenge } from "@/lib/code/cli-session-service";
import { getClientIp } from "@/lib/net/client-ip";
import { getTierLimits } from "@/lib/plans/tier-limits";
import { checkAuthRateLimit } from "@/lib/ratelimit";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const approveSchema = z.object({
  userCode: z.string().trim().min(4).max(16),
});

/**
 * POST /api/code/auth/browser/approve
 * Valide un code de connexion CLI depuis la session mAI Web authentifiée (CLI-D22).
 */
export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }

  const rate = await checkAuthRateLimit({
    action: "cli_browser_approve",
    identifier: auth.userId,
    ip: getClientIp(request.headers),
  });
  if (!rate.allowed) {
    return errorResponse("rate_limited", {
      headers: { "Retry-After": String(rate.retryAfterSeconds ?? 60) },
      message: "Trop de tentatives d'approbation CLI. Réessayez plus tard.",
    });
  }

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const raw = bodyResult.data;
    const parsed = approveSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Code de connexion CLI invalide.",
      });
    }

    const tierResult = await resolveEffectiveUserTier(auth.user);
    if (!tierResult.ok) {
      return tierResult.response;
    }

    const result = await approveBrowserLoginChallenge({
      tier: getTierLimits(tierResult.tier).label,
      tokenVersion: auth.user.tokenVersion,
      userCode: parsed.data.userCode,
      userEmail: auth.user.email,
      userId: auth.userId,
      username: auth.user.username,
    });

    if (!result.ok) {
      return errorResponse("invalid_request", {
        message: result.message,
        status: 400,
      });
    }

    return NextResponse.json(
      { ok: true },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/code/auth/browser/approve", error);
    return errorResponse("internal_error", {
      message: "Impossible d'approuver cette connexion CLI.",
    });
  }
}
