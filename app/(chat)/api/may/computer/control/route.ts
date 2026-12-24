import {
  BODY_LIMITS,
  payloadTooLargeResponse,
  readBoundedJson,
} from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { assertMayComputerOperational } from "@/lib/may/computer/broker";
import {
  releaseComputerControl,
  takeOverComputerControl,
} from "@/lib/may/computer/live-control";
import { computerControlBodySchema } from "@/lib/may/computer/live-schemas";

/**
 * POST /api/may/computer/control
 * Miroir May de `POST /api/computer/control`.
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
  const parsed = computerControlBodySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: "Requête de contrôle invalide.",
      status: 400,
    });
  }

  try {
    if (parsed.data.action === "take_over") {
      const res = await takeOverComputerControl({
        ownerScope: "may",
        reason: parsed.data.reason,
        userId: access.context.userId,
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
      ownerScope: "may",
      summary: parsed.data.summary,
      userId: access.context.userId,
    });
    return Response.json(res, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logError("POST /api/may/computer/control", error);
    return errorResponse("internal_error", {
      message: "Impossible de modifier le contrôle de l'ordinateur de May.",
    });
  }
}
