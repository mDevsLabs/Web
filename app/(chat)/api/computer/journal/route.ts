import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { assertComputerAccess } from "@/lib/may/computer/broker";
import { listUserComputerJournal } from "@/lib/may/computer/journal";

/**
 * GET /api/computer/journal
 * Journal en lecture seule des 7 derniers jours (May, Agent, Plan — sans commandes brutes).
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
    const entries = await listUserComputerJournal({
      limit: 150,
      userId: session.userId,
    });
    return Response.json(
      { entries },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/computer/journal", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger le journal de la machine virtuelle.",
    });
  }
}
