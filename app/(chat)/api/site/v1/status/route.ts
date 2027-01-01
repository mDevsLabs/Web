/**
 * Route GET `/api/site/v1/status` exposant l'état Instatus mis en cache par le serveur.
 */

import { cacheLife, cacheTag } from "next/cache";
import { NextResponse } from "next/server";
import { getSupportStatus } from "@/lib/site/support-status";

function responseHeaders(): HeadersInit {
  return {
    "Cache-Control":
      "public, max-age=60, s-maxage=60, stale-while-revalidate=300",
  };
}

async function getCachedStatusPayload() {
  "use cache";
  cacheLife("minutes");
  cacheTag("support-status");
  return await getSupportStatus({ allowCache: true });
}

export async function GET() {
  const status = await getCachedStatusPayload();
  return NextResponse.json(status, { headers: responseHeaders() });
}
