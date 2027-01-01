import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { resetMayAccountData } from "@/lib/may/quota";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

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
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) {
    return access.response;
  }

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const raw = bodyResult.data;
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
