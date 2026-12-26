import { errorResponse } from "@/lib/api/error-response";
import { isPaidTier } from "@/lib/auth/plan";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { requireCodeBearerUser } from "@/lib/code/auth-bearer";
import { buildCodeSyncBundle, parseCodeSyncMode } from "@/lib/code/sync";
import { MAI_UPGRADE_URL } from "@/lib/constants";

/**
 * Retourne le catalogue synchronisé des plugins, serveurs MCP et skills
 * appartenant au compte authentifié par jeton Bearer mAI Code.
 * Supporte `?mode=plan` (lecture seule stricte) ou `?mode=agent` (défaut).
 */
export async function GET(request: Request) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  // Ce bundle alimente exclusivement les modes Agent et Plan : le forfait Free
  // n'a droit qu'au mode Chat parmi les modes.
  const tierResolution = await resolveEffectiveUserTier(auth.user);
  if (!tierResolution.ok) {
    return tierResolution.response;
  }
  if (!isPaidTier(tierResolution.tier)) {
    return errorResponse("plan_required", {
      details: {
        requiredMinTier: "plus",
        upgradeUrl: MAI_UPGRADE_URL,
      },
      message:
        "Les modes Agent et Plan sont disponibles avec mAI Plus, Pro et Max. Votre forfait Free autorise uniquement le mode Chat.",
    });
  }

  try {
    const mode = parseCodeSyncMode(
      new URL(request.url).searchParams.get("mode")
    );
    const bundle = await buildCodeSyncBundle({ mode, userId: auth.userId });
    return Response.json(bundle, {
      headers: { "Cache-Control": "no-store" },
      status: 200,
    });
  } catch (error) {
    console.error("[api/code/sync] Échec de synchronisation :", error);
    return Response.json(
      {
        error: "Impossible de synchroniser les extensions du compte mAI.",
      },
      { status: 500 }
    );
  }
}
