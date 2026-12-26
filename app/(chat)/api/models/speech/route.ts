import { unstable_rethrow } from "next/navigation";
import { type NextRequest, NextResponse } from "next/server";
import { listSpeechModelsFromDb } from "@/lib/ai/catalog/media-models";
import { ModelAccessError } from "@/lib/ai/openrouter-models";
import { logError } from "@/lib/api/error-response";
import { getMaiUser } from "@/lib/auth/session";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";

export async function GET(_req: NextRequest) {
  try {
    const user = await getMaiUser();
    let effectiveTier: string | undefined;
    if (user) {
      const tierResult = await resolveEffectiveUserTier(user);
      if (!tierResult.ok) {
        return tierResult.response;
      }
      effectiveTier = tierResult.tier;
    }
    const models = await listSpeechModelsFromDb(effectiveTier);

    return NextResponse.json(
      {
        data: models,
        models,
        object: "list",
      },
      {
        headers: {
          "Cache-Control": "private, max-age=600, stale-while-revalidate=1800",
        },
      }
    );
  } catch (error) {
    unstable_rethrow(error);
    logError("Erreur API models/speech", error);
    const status = error instanceof ModelAccessError ? error.status : 503;
    return NextResponse.json(
      {
        error: {
          code: "catalog_unavailable",
          message: "Le catalogue des modèles audio est indisponible.",
        },
      },
      { status }
    );
  }
}
