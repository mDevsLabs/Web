import {
  BODY_LIMITS,
  payloadTooLargeResponse,
  readBoundedJson,
} from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { assertMayComputerOperational } from "@/lib/may/computer/broker";
import { dispatchUserComputerInput } from "@/lib/may/computer/live-control";
import { computerInputBodySchema } from "@/lib/may/computer/live-schemas";

/**
 * POST /api/may/computer/input
 * Miroir May de `POST /api/computer/input`.
 */
export async function POST(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
  }

  const guard = await assertMayComputerOperational({
    email: access.context.email,
    tier: access.context.tier,
    userId: access.context.userId,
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

  try {
    const res = await dispatchUserComputerInput({
      ownerScope: "may",
      payload: parsed.data.input,
      userId: access.context.userId,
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
    logError("POST /api/may/computer/input", error);
    return errorResponse("internal_error", {
      message: "Impossible d'envoyer l'action à l'ordinateur de May.",
    });
  }
}
