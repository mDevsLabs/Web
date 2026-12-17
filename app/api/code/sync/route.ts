import { requireCodeBearerUser } from "@/lib/code/auth-bearer";
import { buildCodeSyncBundle, parseCodeSyncMode } from "@/lib/code/sync";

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
