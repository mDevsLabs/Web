import { NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireCodeBearerUser } from "@/lib/code/auth-bearer";
import { getCliBridgeFlags } from "@/lib/features/cli-bridge-flags";
import { getIntegrationByPluginId } from "@/lib/integrations/providers";
import { getPluginManifest } from "@/lib/plugins/core/catalog";

/**
 * POST /api/code/plugins/[id]/connect-url
 * Retourne l'URL officielle mAI Web pour consentement OAuth depuis le CLI
 * (PLG-2 / CLI-D3 / CLI-D4 / CLI-D40). Aucun jeton OAuth ne quitte jamais le serveur.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!getCliBridgeFlags()["cli.plugins"]) {
    return errorResponse("access_denied", {
      message:
        "Les plugins CLI sont actuellement désactivés sur cette instance.",
      status: 403,
    });
  }

  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { id } = await context.params;
    const manifest = getPluginManifest(id);
    if (!manifest) {
      return errorResponse("not_found", {
        message: `Plugin « ${id} » introuvable dans le catalogue mAI.`,
        status: 404,
      });
    }

    const descriptor = getIntegrationByPluginId(manifest.id);
    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") ||
      new URL(request.url).origin;
    const webUrl = `${origin}/tools/plugins/${encodeURIComponent(manifest.id)}?from=cli`;

    return NextResponse.json(
      {
        authMode: descriptor?.authMode ?? "oauth",
        ok: true,
        pluginId: manifest.id,
        pluginName: manifest.name,
        providerId: descriptor?.id ?? null,
        webUrl,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/code/plugins/[id]/connect-url", error);
    return errorResponse("internal_error", {
      message: "Impossible de générer le lien de connexion OAuth.",
    });
  }
}
