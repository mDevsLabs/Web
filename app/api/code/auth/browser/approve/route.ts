import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { approveBrowserLoginChallenge } from "@/lib/code/cli-session-service";

const approveSchema = z.object({
  userCode: z.string().trim().min(4).max(16),
});

/**
 * POST /api/code/auth/browser/approve
 * Valide un code de connexion CLI depuis la session mAI Web authentifiée (CLI-D22).
 */
export async function POST(request: Request) {
  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }

  try {
    const raw = await request.json().catch(() => null);
    const parsed = approveSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Code de connexion CLI invalide.",
      });
    }

    const result = await approveBrowserLoginChallenge({
      tier: auth.user.tier,
      tokenVersion: auth.user.tokenVersion,
      userCode: parsed.data.userCode,
      userEmail: auth.user.email,
      userId: auth.userId,
      username: auth.user.username,
    });

    if (!result.ok) {
      return errorResponse("invalid_request", {
        message: result.message,
        status: 400,
      });
    }

    return NextResponse.json(
      { ok: true },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/code/auth/browser/approve", error);
    return errorResponse("internal_error", {
      message: "Impossible d'approuver cette connexion CLI.",
    });
  }
}
