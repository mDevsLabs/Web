import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { assertMayComputerAccess } from "@/lib/may/computer/broker";
import { MAY_COMPUTER_ERASE_CONFIRMATION } from "@/lib/may/computer/constants";
import { eraseUserComputerWorkspace } from "@/lib/may/computer/workspace";

const eraseSchema = z.object({
  confirmation: z.string(),
});

/**
 * POST /api/may/computer/erase
 * Effacement complet de l'espace ordinateur de l'utilisateur après confirmation forte.
 */
export async function POST(request: Request) {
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
      userId: access.context.userId,
    });

    return Response.json({
      erasedFiles: result.erasedFiles,
      ok: true,
    });
  } catch (error) {
    logError("POST /api/may/computer/erase", error);
    return errorResponse("internal_error", {
      message: "Impossible d'effacer l'espace de l'ordinateur.",
    });
  }
}
