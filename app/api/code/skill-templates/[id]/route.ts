import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import {
  enforceChatRateLimit,
  resolveEffectiveUserTier,
} from "@/lib/chat/auth";
import { requireCodeBearerUser } from "@/lib/code/auth-bearer";
import {
  buildCodeSkillsSnapshot,
  removeCodeSkillTemplate,
  toggleCodeSkillTemplate,
} from "@/lib/code/skills";
import { ChatbotError } from "@/lib/errors";

const patchSkillSchema = z.object({
  isEnabled: z.boolean(),
});

/** Active ou désactive un modèle de Skill installé pour mAI Code. */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await params;

  try {
    try {
      await enforceChatRateLimit(request, auth.userId);
    } catch (rateError) {
      if (
        !(rateError instanceof ChatbotError && rateError.type === "offline")
      ) {
        throw rateError;
      }
    }
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const parsed = patchSkillSchema.parse(json);

    const tierResult = await resolveEffectiveUserTier(auth.user);
    if (!tierResult.ok) {
      return tierResult.response;
    }

    const updated = await toggleCodeSkillTemplate({
      id,
      isEnabled: parsed.isEnabled,
      tier: tierResult.tier,
      userId: auth.userId,
    });
    if (!updated.ok) {
      return errorResponse(updated.code, { message: updated.message });
    }

    const snapshot = await buildCodeSkillsSnapshot({
      tier: tierResult.tier,
      userId: auth.userId,
    });
    return Response.json(
      {
        template:
          snapshot.templates.find(
            (item) => item.id === id || item.installedSkillId === id
          ) ?? null,
        ...snapshot,
      },
      { headers: { "Cache-Control": "no-store" }, status: 200 }
    );
  } catch (error) {
    if (error instanceof ChatbotError) {
      return error.toResponse();
    }
    if (error instanceof z.ZodError) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(error),
      });
    }
    logError(`PATCH /api/code/skill-templates/${id}`, error);
    return errorResponse("internal_error");
  }
}

/** Désinstalle un modèle de Skill du compte mAI depuis mAI Code. */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await params;

  try {
    try {
      await enforceChatRateLimit(request, auth.userId);
    } catch (rateError) {
      if (
        !(rateError instanceof ChatbotError && rateError.type === "offline")
      ) {
        throw rateError;
      }
    }
    const removed = await removeCodeSkillTemplate({ id, userId: auth.userId });
    if (!removed.ok) {
      return errorResponse(removed.code, { message: removed.message });
    }

    const tierResult = await resolveEffectiveUserTier(auth.user);
    if (!tierResult.ok) {
      return tierResult.response;
    }

    const snapshot = await buildCodeSkillsSnapshot({
      tier: tierResult.tier,
      userId: auth.userId,
    });
    return Response.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
      status: 200,
    });
  } catch (error) {
    if (error instanceof ChatbotError) {
      return error.toResponse();
    }
    logError(`DELETE /api/code/skill-templates/${id}`, error);
    return errorResponse("internal_error");
  }
}
