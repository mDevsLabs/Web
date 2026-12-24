import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { pollBrowserLoginChallenge } from "@/lib/code/cli-session-service";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";

const pollSchema = z.object({
  pollCode: z.string().trim().min(16).max(128),
});

/**
 * POST /api/code/auth/browser/poll
 * Vérifie l'état d'un défi de connexion CLI par navigateur et délivre la
 * session à usage unique une fois approuvée (CLI-D22).
 */
export async function POST(request: Request) {
  const rate = await checkAuthRateLimit({
    action: "cli_browser_poll",
    ip: getClientIp(request.headers),
  });
  if (!rate.allowed) {
    return errorResponse("rate_limited", {
      headers: { "Retry-After": String(rate.retryAfterSeconds ?? 30) },
      message:
        "Trop de vérifications de connexion CLI. Patientez quelques instants.",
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
    const parsed = pollSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Jeton de suivi de connexion invalide.",
      });
    }

    const result = await pollBrowserLoginChallenge(parsed.data.pollCode);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("POST /api/code/auth/browser/poll", error);
    return errorResponse("internal_error", {
      message: "Impossible de vérifier l'état de la connexion.",
    });
  }
}
