import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { listMayApprovalsHistory } from "@/lib/may/permissions";

/**
 * GET /api/may/approvals
 * Historique complet des demandes d'approbation de May (affiché dans les paramètres).
 */
export async function GET(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: true, request });
  if (!access.allowed) {
    return access.response;
  }

  try {
    const approvals = await listMayApprovalsHistory({
      limit: 100,
      userId: access.context.userId,
    });
    return Response.json(
      { approvals },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/may/approvals", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger l'historique des approbations.",
    });
  }
}
