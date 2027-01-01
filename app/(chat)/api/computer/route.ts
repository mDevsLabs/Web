import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { assertComputerAccess } from "@/lib/may/computer/broker";
import { getComputerWorkspaceOverview } from "@/lib/may/computer/workspace";

/**
 * GET /api/computer
 * État en lecture seule de la machine virtuelle cloud partagée (May, Agent, Plan).
 * Réservé aux forfaits Plus/Pro/Max (refus 403 en Free). Aucun ID Instabox exposé.
 */
export async function GET() {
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
    const overview = await getComputerWorkspaceOverview(session.userId);
    return Response.json(overview, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("GET /api/computer", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger l'état de la machine virtuelle.",
    });
  }
}
