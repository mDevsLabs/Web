import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { getMayQuotaStatus } from "@/lib/may/quota";

/**
 * GET /api/may/quota
 * Renvoie la jauge du quota hebdomadaire global, la part May, le seuil d'alerte
 * et l'état d'arrêt éventuel.
 */
export async function GET() {
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) {
    return access.response;
  }

  try {
    const quota = await getMayQuotaStatus({
      tier: access.context.tier,
      userId: access.context.userId,
    });
    return Response.json(
      { quota },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/may/quota", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger votre jauge de quota.",
    });
  }
}
