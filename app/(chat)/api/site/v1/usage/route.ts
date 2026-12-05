import { NextResponse } from "next/server";
import { fetchUsageBundle } from "@/lib/account/usage";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { getMaiSessionToken } from "@/lib/auth/session";
import { getUtcWeekStart } from "@/lib/db/queries/generations";

/**
 * GET /api/site/v1/usage — consommation réelle du compte pour le Site.
 *
 * POURQUOI CETTE ROUTE EXISTE
 *
 * L'écran de compte du Site lisait `/usage` par le relais BFF
 * (`/api/site/backend/usage`), qui interroge encore l'ancien backend
 * (`MAI_API_URL`). Depuis le passage de l'authentification et de la persistance
 * sur Neon, cet appel échoue : la section « Utilisation de l'IA » restait sur
 * « Impossible de charger le quota » et l'audio affichait un faux 0 %.
 *
 * L'usage est désormais agrégé par `fetchUsageBundle` (weekly_usage, images du
 * jour, stockage, speech) et renvoyé en UNE réponse : le % affiché par le Site
 * est celui que le serveur applique, jamais un repli local.
 */

function isoWeekStart(): string {
  return getUtcWeekStart().toISOString();
}

export async function GET() {
  const token = await getMaiSessionToken();
  if (!token) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour consulter votre consommation.",
    });
  }

  const auth = await requireUser(token);
  if (!auth) {
    return errorResponse("auth_required", {
      message: "Session invalide ou expirée. Reconnectez-vous.",
      status: 401,
    });
  }

  try {
    const bundle = await fetchUsageBundle({
      fallbackUser: auth.user,
      sessionToken: token,
    });

    const weekStart = isoWeekStart();

    return NextResponse.json({
      ai: {
        limit: bundle.aiUsage.limit,
        resetAt: bundle.aiUsage.resetAt ?? null,
        tier: bundle.aiUsage.tier,
        tokensUsed: bundle.aiUsage.tokensUsed,
      },
      generatedAt: new Date().toISOString(),
      speech: bundle.speechUsage
        ? {
            limit: bundle.speechUsage.limit,
            requestsCount: bundle.speechUsage.requestsCount,
            resetAt: bundle.speechUsage.resetAt ?? null,
            tier: bundle.speechUsage.tier,
            tokensUsed: bundle.speechUsage.tokensUsed,
          }
        : null,
      user: {
        avatarUrl: auth.user.avatarUrl ?? null,
        email: auth.user.email,
        id: auth.user.id ?? null,
        phone: auth.user.phone ?? null,
        tier: auth.user.tier,
        username: auth.user.username,
      },
      weekStart,
    });
  } catch (error) {
    logError("GET /api/site/v1/usage", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger votre consommation pour le moment.",
    });
  }
}
