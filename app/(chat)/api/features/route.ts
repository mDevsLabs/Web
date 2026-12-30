import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/error-response";
import { getMaiUser } from "@/lib/auth/session";
import { getCliBridgeFlags } from "@/lib/features/cli-bridge-flags";
import { getConnectorResearchFlags } from "@/lib/features/connector-research-flags";

/**
 * GET /api/features — Expose les feature flags résolus (lecture seule, aucun secret).
 */
export async function GET() {
  // SEC-40 : garde d'authentification explicite dans le handler.
  const user = await getMaiUser();
  if (!user) {
    return errorResponse("auth_required", { message: "Non authentifié." });
  }
  const flags = {
    ...getConnectorResearchFlags(),
    ...getCliBridgeFlags(),
  };
  return NextResponse.json(
    { flags },
    {
      headers: {
        "Cache-Control": "private, max-age=30",
      },
    }
  );
}
