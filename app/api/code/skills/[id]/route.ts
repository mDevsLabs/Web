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
import { buildCodeSkillsSnapshot } from "@/lib/code/skills";
import { deleteSkill, setSkillEnabled } from "@/lib/db/queries";

const patchSkillSchema = z.object({
  isEnabled: z.boolean(),
});

/** Active ou désactive un skill (personnel ou issu d'un modèle) par UUID. */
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
    await enforceChatRateLimit(request, auth.userId);
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const parsed = patchSkillSchema.parse(json);

    const updated = await setSkillEnabled({
      id,
      isEnabled: parsed.isEnabled,
      userId: auth.userId,
    });
    if (!updated) {
      return errorResponse("not_found", { message: "Skill introuvable." });
    }

    const tierResult = await resolveEffectiveUserTier(auth.user);
    if (!tierResult.ok) {
      return tierResult.response;
    }

    const snapshot = await buildCodeSkillsSnapshot({
      tier: tierResult.tier,
      userId: auth.userId,
    });
    return Response.json(
      {
        skill: snapshot.personal.find((item) => item.id === id) ?? null,
        ...snapshot,
      },
      { headers: { "Cache-Control": "no-store" }, status: 200 }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(error),
      });
    }
    logError(`PATCH /api/code/skills/${id}`, error);
    return errorResponse("internal_error");
  }
}

/** Supprime un skill du compte depuis mAI Code. */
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
    await enforceChatRateLimit(request, auth.userId);
    const deleted = await deleteSkill({ id, userId: auth.userId });
    if (!deleted) {
      return errorResponse("not_found", { message: "Skill introuvable." });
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
    logError(`DELETE /api/code/skills/${id}`, error);
    return errorResponse("internal_error");
  }
}
