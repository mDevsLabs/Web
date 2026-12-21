import { NextResponse } from "next/server";
import { getConnectorResearchFlags } from "@/lib/features/connector-research-flags";

/**
 * GET /api/features — Expose les feature flags résolus (lecture seule, aucun secret).
 */
export function GET() {
  const flags = getConnectorResearchFlags();
  return NextResponse.json(
    { flags },
    {
      headers: {
        "Cache-Control": "private, max-age=30",
      },
    }
  );
}
