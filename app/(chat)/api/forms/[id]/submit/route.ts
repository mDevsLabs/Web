import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { getMaiSessionToken, getMaiUser } from "@/lib/auth/session";
import { ChatbotError } from "@/lib/errors";
import { submitFormResponse } from "@/lib/forms/queries";
import { REWARD_TYPES } from "@/lib/forms/types";
import { redactMcpError } from "@/lib/mcp/redaction";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const submitSchema = z.object({
  answers: z.record(z.string(), z.unknown()),
  rewardType: z.enum(REWARD_TYPES),
});

export async function POST(
  request: Request,
  props: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  try {
    const params = await props.params;
    const formId = params.id;

    if (!formId) {
      return errorResponse("invalid_request", {
        message: "Identifiant de formulaire manquant.",
      });
    }

    const [user, sessionToken] = await Promise.all([
      getMaiUser(),
      getMaiSessionToken(),
    ]);

    if (!user) {
      return errorResponse("auth_required");
    }

    const userId = user.id || user.email;

    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const body = bodyResult.data;
    const parsed = submitSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Format de réponse invalide ou récompense manquante.",
      });
    }

    const result = await submitFormResponse({
      answers: parsed.data.answers,
      formId,
      rewardType: parsed.data.rewardType,
      sessionToken,
      userId,
    });

    return NextResponse.json({
      data: result,
      success: true,
    });
  } catch (error) {
    // Les refus métier (formulaire expiré, réponses invalides, doublon) sont
    // des erreurs 4xx explicites, pas des erreurs internes masquées.
    if (error instanceof ChatbotError) {
      return error.toResponse();
    }
    const requestId = randomUUID();
    console.error(
      `[api/forms/submit] requestId=${requestId} Erreur soumission :`,
      redactMcpError(error)
    );
    return errorResponse("internal_error", {
      details: { requestId },
      message: "Une erreur interne est survenue lors de la soumission.",
    });
  }
}
