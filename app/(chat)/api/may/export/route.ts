import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { exportMayAccountData } from "@/lib/may/quota";

/**
 * POST /api/may/export
 * Export JSON complet et autonome des données May (accessible aussi en état
 * gelé pendant le délai de grâce après downgrade).
 */
export async function POST() {
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) {
    return access.response;
  }

  try {
    const payload = await exportMayAccountData(access.context.userId);
    const filename = `mai-may-export-${new Date().toISOString().slice(0, 10)}.json`;
    return new Response(JSON.stringify(payload, null, 2), {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Type": "application/json; charset=utf-8",
      },
      status: 200,
    });
  } catch (error) {
    logError("POST /api/may/export", error);
    return errorResponse("internal_error", {
      message: "Impossible de générer votre export May.",
    });
  }
}
