import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { assertComputerAccess } from "@/lib/may/computer/broker";
import { getComputerLiveState } from "@/lib/may/computer/live-control";

/**
 * GET /api/computer/live
 * État live en lecture seule (statut VM, contrôle, métadonnées écran, queue terminal).
 * Ne réveille JAMAIS une VM en veille. Réservé Plus/Pro/Max (403 sur Free).
 */
export async function GET(request: Request) {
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

  const url = new URL(request.url);
  const includeTerminal = url.searchParams.get("includeTerminal") === "1";
  const chatId = url.searchParams.get("chatId")?.trim() || null;

  try {
    const live = await getComputerLiveState(session.userId, {
      chatId,
      includeTerminal,
      ownerScope: "agent",
    });
    return Response.json(live, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("GET /api/computer/live", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger l'état en direct de la VM.",
    });
  }
}
