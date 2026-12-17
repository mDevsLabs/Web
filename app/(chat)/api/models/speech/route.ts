import { unstable_rethrow } from "next/navigation";
import { type NextRequest, NextResponse } from "next/server";
import { listSpeechModelsFromDb } from "@/lib/ai/catalog/media-models";
import { ModelAccessError } from "@/lib/ai/openrouter-models";
import { logError } from "@/lib/api/error-response";
import { getMaiUser } from "@/lib/auth/session";

export async function GET(_req: NextRequest) {
  try {
    const user = await getMaiUser();
    const models = await listSpeechModelsFromDb(user?.tier);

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
