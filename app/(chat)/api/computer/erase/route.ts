import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { assertComputerAccess } from "@/lib/may/computer/broker";
import { MAY_COMPUTER_ERASE_CONFIRMATION } from "@/lib/may/computer/constants";
import { eraseUserComputerWorkspace } from "@/lib/may/computer/workspace";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const eraseSchema = z.object({
  confirmation: z.string(),
});

/**
 * POST /api/computer/erase
 * Effacement complet de l'espace de travail partagé de la machine virtuelle
 * après confirmation forte (`EFFACER ORDINATEUR`).
 */
export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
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
    const parsed = eraseSchema.safeParse(raw);
    if (
      !parsed.success ||
      parsed.data.confirmation.trim() !== MAY_COMPUTER_ERASE_CONFIRMATION
    ) {
      return errorResponse("invalid_request", {
        message: `Confirmation invalide : saisissez exactement « ${MAY_COMPUTER_ERASE_CONFIRMATION} ».`,
      });
    }

    const result = await eraseUserComputerWorkspace({
      purgeJournal: false,
      reason: "user_erase",
      userId: session.userId,
    });

    return Response.json({
      erasedFiles: result.erasedFiles,
      ok: true,
    });
  } catch (error) {
    logError("POST /api/computer/erase", error);
    return errorResponse("internal_error", {
      message: "Impossible d'effacer l'espace de la machine virtuelle.",
    });
  }
}
