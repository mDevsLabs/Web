import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { assertMayComputerAccess } from "@/lib/may/computer/broker";
import { cancelUserComputerSession } from "@/lib/may/computer/sessions";

/**
 * POST /api/may/computer/cancel
 * Annulation idempotente de la session active ou en file d'attente,
 * reliée au bouton Arrêter du fil May et à l'annulation conversationnelle.
 */
export async function POST() {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
  }

  const guard = await assertMayComputerAccess({
    email: access.context.email,
    tier: access.context.tier,
    userId: access.context.userId,
  });
  if (!guard.allowed && guard.code !== "vm_unavailable") {
    return errorResponse("access_denied", {
      message: guard.message,
      status: 403,
    });
  }

  try {
    const res = await cancelUserComputerSession({
      ownerScope: "may",
      reason: "stop_button",
      userId: access.context.userId,
    });
    return Response.json({
      cancelled: res.cancelled,
      ok: true,
    });
  } catch (error) {
    logError("POST /api/may/computer/cancel", error);
    return errorResponse("internal_error", {
      message: "Impossible d'annuler la session en cours.",
    });
  }
}
