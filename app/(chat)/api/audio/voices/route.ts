import { unstable_rethrow } from "next/navigation";
import { type NextRequest, NextResponse } from "next/server";
import { listSpeechVoicesFromDb } from "@/lib/ai/catalog/media-models";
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
    const data = await listSpeechVoicesFromDb(effectiveTier);

    return NextResponse.json(
      {
        data,
        object: "list",
      },
      {
        headers: {
          "Cache-Control": "private, max-age=60, stale-while-revalidate=120",
        },
      }
    );
  } catch (error) {
    unstable_rethrow(error);
    logError("Erreur API audio/voices", error);
    const status = error instanceof ModelAccessError ? error.status : 503;
    return NextResponse.json(
      {
        data: [],
        error: {
          code: "catalog_unavailable",
          message: "Le catalogue des voix est indisponible.",
        },
        object: "list",
      },
      { status }
    );
  }
}
