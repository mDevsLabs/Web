import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, logError } from "@/lib/api/error-response";
import { startBrowserLoginChallenge } from "@/lib/code/cli-session-service";

const startSchema = z.object({
  deviceName: z.string().trim().max(120).optional(),
  platform: z.string().trim().max(32).optional(),
});

/**
 * POST /api/code/auth/browser/start
 * Démarre un flux de connexion CLI par navigateur (CLI-D22).
 */
export async function POST(request: Request) {
  try {
    const raw = await request.json().catch(() => ({}));
    const parsed = startSchema.safeParse(raw);
    const challenge = await startBrowserLoginChallenge(
      parsed.success ? parsed.data : {}
    );
    return NextResponse.json(
      { ok: true, ...challenge },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/code/auth/browser/start", error);
    return errorResponse("internal_error", {
      message: "Impossible de démarrer la connexion par navigateur.",
    });
  }
}
