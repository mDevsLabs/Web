import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { assertComputerAccess } from "@/lib/may/computer/broker";
import { cancelUserComputerSession } from "@/lib/may/computer/sessions";

/**
 * POST /api/computer/cancel
 * Annulation idempotente de la session VM active ou en file d'attente (May/Agent/Plan).
 */
export async function POST() {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const tierResult = await resolveEffectiveUserTier(session.user);
  if (!tierResult.ok) {
    return tierResult.response;
  }

  const guard = await assertComputerAccess({
    email: session.user.email ?? "",
    tier: tierResult.tier,
    userId: session.userId,
  });
  if (!guard.allowed && guard.code !== "vm_unavailable") {
    return errorResponse("access_denied", {
      message: guard.message,
      status: 403,
    });
  }

  try {
    const res = await cancelUserComputerSession({
      ownerScope: "agent",
      reason: "stop_button",
      userId: session.userId,
    });
    return Response.json({
      cancelled: res.cancelled,
      ok: true,
    });
  } catch (error) {
    logError("POST /api/computer/cancel", error);
    return errorResponse("internal_error", {
      message: "Impossible d'annuler la session en cours.",
    });
  }
}
