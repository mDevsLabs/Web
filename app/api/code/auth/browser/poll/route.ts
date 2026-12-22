import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, logError } from "@/lib/api/error-response";
import { pollBrowserLoginChallenge } from "@/lib/code/cli-session-service";

const pollSchema = z.object({
  pollCode: z.string().trim().min(16).max(128),
});

/**
 * POST /api/code/auth/browser/poll
 * Vérifie l'état d'un défi de connexion CLI par navigateur et délivre la
 * session à usage unique une fois approuvée (CLI-D22).
 */
export async function POST(request: Request) {
  try {
    const raw = await request.json().catch(() => null);
    const parsed = pollSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Jeton de suivi de connexion invalide.",
      });
    }

    const result = await pollBrowserLoginChallenge(parsed.data.pollCode);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("POST /api/code/auth/browser/poll", error);
    return errorResponse("internal_error", {
      message: "Impossible de vérifier l'état de la connexion.",
    });
  }
}
