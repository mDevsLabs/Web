import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { listUnifiedToolAudit } from "@/lib/tools-platform/audit";

/**
 * GET /api/tools/audit — Journal d'audit unifié (ToolExecution + McpLog)
 * filtrable par `appId` et `limit`.
 */
export async function GET(request: Request) {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }

  try {
    const url = new URL(request.url);
    const appId = url.searchParams.get("appId")?.trim() || null;
    const rawLimit = Number(url.searchParams.get("limit") ?? "50");
    const limit = Number.isFinite(rawLimit) ? rawLimit : 50;

    const entries = await listUnifiedToolAudit({
      appId,
      limit,
      userId: session.userId,
    });

    return Response.json({ entries });
  } catch (error) {
    logError("GET /api/tools/audit", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger le journal d'audit.",
    });
  }
}
