import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, logError } from "@/lib/api/error-response";
import { refreshCliAccessToken } from "@/lib/code/cli-session-service";

const refreshSchema = z.object({
  refreshToken: z.string().trim().min(16).max(256),
});

/**
 * POST /api/code/auth/refresh
 * Renouvelle silencieusement un JWT court (≤ 7 j) à partir d'une session CLI
 * glissante de 30 jours non révoquée (CLI-D23).
 */
export async function POST(request: Request) {
  try {
    const raw = await request.json().catch(() => null);
    const parsed = refreshSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Jeton de session CLI manquant ou invalide.",
      });
    }

    const result = await refreshCliAccessToken(parsed.data.refreshToken);
    if (!result.ok) {
      return errorResponse("auth_required", {
        details: { reason: result.code },
        message: result.message,
        status: 401,
      });
    }

    return NextResponse.json(
      {
        deviceId: result.deviceId,
        expiresAt: result.expiresAt,
        ok: true,
        token: result.token,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/code/auth/refresh", error);
    return errorResponse("internal_error", {
      message: "Impossible de renouveler la session CLI.",
    });
  }
}
