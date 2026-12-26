import { errorResponse, logError } from "@/lib/api/error-response";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { requireCodeBearerUser } from "@/lib/code/auth-bearer";
import { buildCodeSkillsSnapshot } from "@/lib/code/skills";

/**
 * Vue unifiée des skills personnels et modèles de skills du compte mAI.
 */
export async function GET(request: Request) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  const tierResult = await resolveEffectiveUserTier(auth.user);
  if (!tierResult.ok) {
    return tierResult.response;
  }

  try {
    const snapshot = await buildCodeSkillsSnapshot({
      tier: tierResult.tier,
      userId: auth.userId,
    });
    return Response.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
      status: 200,
    });
  } catch (error) {
    logError("GET /api/code/skills", error);
    return errorResponse("internal_error");
  }
}
