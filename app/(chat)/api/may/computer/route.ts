import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { assertMayComputerAccess } from "@/lib/may/computer/broker";
import { getComputerWorkspaceOverview } from "@/lib/may/computer/workspace";

/**
 * GET /api/may/computer
 * État en lecture seule de l'espace ordinateur de May pour l'utilisateur :
 * taille utilisée sur 1 Go, nombre de fichiers, session active ou file d'attente.
 * Aucun identifiant Instabox n'est exposé.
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
    const overview = await getComputerWorkspaceOverview(access.context.userId);
    return Response.json(overview, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("GET /api/may/computer", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger l'état de l'ordinateur de May.",
    });
  }
}
