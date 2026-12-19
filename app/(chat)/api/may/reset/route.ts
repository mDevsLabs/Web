import { z } from "zod";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { resetMayAccountData } from "@/lib/may/quota";

const RESET_PHRASE = "RÉINITIALISER MAY";

const resetSchema = z.object({
  confirmation: z.string(),
});

/**
 * POST /api/may/reset
 * Réinitialisation complète de May (distincte de la suppression du compte mAI).
 * Exige une confirmation forte (`RÉINITIALISER MAY`).
 */
export async function POST(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) {
    return access.response;
  }

  try {
    const raw = await request.json().catch(() => null);
    const parsed = resetSchema.safeParse(raw);
    if (!parsed.success || parsed.data.confirmation.trim() !== RESET_PHRASE) {
      return errorResponse("invalid_request", {
        message: `Confirmation invalide : saisissez exactement « ${RESET_PHRASE} ».`,
      });
    }

    const result = await resetMayAccountData({
      reason: "user_reset",
      userId: access.context.userId,
    });

    return Response.json({
      deletedMessages: result.deletedMessages,
      ok: true,
    });
  } catch (error) {
    logError("POST /api/may/reset", error);
    return errorResponse("internal_error", {
      message: "Impossible de réinitialiser les données May.",
    });
  }
}
