import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { assertMayComputerAccess } from "@/lib/may/computer/broker";
import { listUserComputerJournal } from "@/lib/may/computer/journal";

/**
 * GET /api/may/computer/journal
 * Journal en lecture seule des 7 derniers jours (étapes résumées et sites
 * visités uniquement ; aucune commande brute ni secret).
 */
export async function GET() {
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
    const entries = await listUserComputerJournal({
      limit: 150,
      userId: access.context.userId,
    });
    return Response.json(
      { entries },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/may/computer/journal", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger le journal de l'ordinateur.",
    });
  }
}
