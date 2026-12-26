import { NextResponse } from "next/server";
import { getCliBridgeFlags } from "@/lib/features/cli-bridge-flags";
import { getConnectorResearchFlags } from "@/lib/features/connector-research-flags";

/**
 * GET /api/features — Expose les feature flags résolus (lecture seule, aucun secret).
 */
export function GET() {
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
