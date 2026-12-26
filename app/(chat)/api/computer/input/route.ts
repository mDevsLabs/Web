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
import { dispatchUserComputerInput } from "@/lib/may/computer/live-control";
import { computerInputBodySchema } from "@/lib/may/computer/live-schemas";

/**
 * POST /api/computer/input
 * Relaie une action manuelle (navigateur ou terminal) pendant que l'utilisateur
 * détient le contrôle (`controlOwner === "user"`).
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
  const parsed = computerInputBodySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: "Action utilisateur invalide.",
      status: 400,
    });
  }

  if (await isChatInPlanMode(parsed.data.chatId, session.userId)) {
    return errorResponse("access_denied", {
      message:
        "Le mode Plan est strictement en lecture seule : les actions interactives sont désactivées.",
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
    const res = await dispatchUserComputerInput({
      ownerScope: "agent",
      payload: parsed.data.input,
      userId: session.userId,
    });
    if (!res.ok) {
      const status =
        res.code === "control_required"
          ? 409
          : res.code === "rate_limited"
            ? 429
            : res.code === "daemon_unavailable"
              ? 503
              : 400;
      const code =
        res.code === "control_required"
          ? "conflict"
          : res.code === "rate_limited"
            ? "rate_limited"
            : res.code === "daemon_unavailable"
              ? "service_unavailable"
              : "invalid_request";
      return errorResponse(code, {
        message: res.message,
        status,
      });
    }
    return Response.json(res, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logError("POST /api/computer/input", error);
    return errorResponse("internal_error", {
      message: "Impossible d'envoyer l'action à la VM.",
    });
  }
}
