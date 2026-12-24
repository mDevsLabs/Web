import {
  BODY_LIMITS,
  payloadTooLargeResponse,
  readBoundedJson,
} from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import {
  assertComputerOperational,
  isChatInPlanMode,
} from "@/lib/may/computer/broker";
import {
  releaseComputerControl,
  takeOverComputerControl,
} from "@/lib/may/computer/live-control";
import { computerControlBodySchema } from "@/lib/may/computer/live-schemas";

/**
 * POST /api/computer/control
 * Bascule la main sur la VM entre l'IA et l'utilisateur.
 * Strictement refusé sur Free et en mode Plan (`Chat.mode === "plan"`).
 */
export async function POST(request: Request) {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const tierResult = await resolveEffectiveUserTier(session.user);
  if (!tierResult.ok) {
    return tierResult.response;
  }

  let body: unknown;
  try {
    const bodyResult = await readBoundedJson(
      request,
      BODY_LIMITS.SIMPLE_ACTION
    );
    if (!bodyResult.ok) {
      if (bodyResult.reason === "too_large") {
        return payloadTooLargeResponse();
      }
      throw new SyntaxError("Corps JSON invalide.");
    }
    body = bodyResult.data;
  } catch {
    return errorResponse("invalid_request", {
      message: "Corps JSON invalide.",
      status: 400,
    });
  }
  const parsed = computerControlBodySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: "Requête de contrôle invalide.",
      status: 400,
    });
  }

  if (await isChatInPlanMode(parsed.data.chatId, session.userId)) {
    return errorResponse("access_denied", {
      message:
        "Le mode Plan est strictement en lecture seule : la prise de contrôle est désactivée.",
      status: 403,
    });
  }

  const guard = await assertComputerOperational({
    email: session.user.email ?? "",
    tier: tierResult.tier,
    userId: session.userId,
  });
  if (!guard.allowed) {
    return errorResponse(
      guard.code === "plan_required" ? "access_denied" : "service_unavailable",
      {
        message: guard.message,
        status: guard.code === "plan_required" ? 403 : 503,
      }
    );
  }

  try {
    if (parsed.data.action === "take_over") {
      const res = await takeOverComputerControl({
        chatId: parsed.data.chatId ?? null,
        ownerScope: "agent",
        reason: parsed.data.reason,
        userId: session.userId,
      });
      if (!res.ok) {
        return errorResponse(
          res.code === "queued" ? "conflict" : "rate_limited",
          {
            message: res.message,
            status: res.code === "queued" ? 409 : 429,
          }
        );
      }
      return Response.json(res, { headers: { "Cache-Control": "no-store" } });
    }

    const res = await releaseComputerControl({
      ownerScope: "agent",
      summary: parsed.data.summary,
      userId: session.userId,
    });
    return Response.json(res, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logError("POST /api/computer/control", error);
    return errorResponse("internal_error", {
      message: "Impossible de modifier le contrôle de la VM.",
    });
  }
}
