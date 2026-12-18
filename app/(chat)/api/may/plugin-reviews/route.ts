import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import {
  listMayPluginReviewsHistory,
  runMayPluginReview,
} from "@/lib/may/plugin-review";

export async function GET() {
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) {
    return access.response;
  }

  try {
    const reviews = await listMayPluginReviewsHistory({
      limit: 30,
      userId: access.context.userId,
    });
    return Response.json(
      { reviews },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/may/plugin-reviews", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger l'historique des revues de plugins.",
    });
  }
}

export async function POST() {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
  }

  try {
    const result = await runMayPluginReview({
      includeInBriefing: false,
      userId: access.context.userId,
    });
    return Response.json({ ok: true, result });
  } catch (error) {
    logError("POST /api/may/plugin-reviews", error);
    return errorResponse("internal_error", {
      message: "Impossible de lancer la revue des plugins.",
    });
  }
}
