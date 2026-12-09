import { z } from "zod";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import {
  PASS_TOTAL_TIERS,
  PASS_WALLET_MAX_DELTA_BW,
} from "@/lib/blackline/pass-catalog";
import {
  claimBlackworldPassTier,
  getBlackworldPassState,
} from "@/lib/blackline/shop-queries";

const claimSchema = z
  .object({
    tier: z.number().int().min(1).max(PASS_TOTAL_TIERS),
    // M-51 : DELTA de BW gagné, jamais un solde absolu. Un ancien client qui
    // enverrait encore `walletBw` est refusé par `.strict()` (400) plutôt que
    // de voir sa valeur ignorée en silence.
    walletDelta: z
      .number()
      .int()
      .nonnegative()
      .max(PASS_WALLET_MAX_DELTA_BW)
      .optional(),
  })
  .strict();

export async function GET() {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  try {
    const state = await getBlackworldPassState(session.userId);
    return Response.json(state, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("GET /api/blackline/pass", error);
    return errorResponse("database_error");
  }
}

export async function POST(request: Request) {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  const body = await request.json().catch(() => null);
  const parsed = claimSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }
  try {
    const result = await claimBlackworldPassTier(
      session.userId,
      parsed.data.tier,
      new Date(),
      parsed.data.walletDelta ?? 0
    );
    if (!result.ok) {
      // Solde insuffisant : 402 (paiement requis), pas un 400 générique —
      // le client doit pouvoir afficher « BW insuffisants » sans deviner.
      if (result.code === "insufficient_funds") {
        return errorResponse("quota_exceeded", {
          details: { balanceBw: result.balanceBw },
          message: result.message,
          status: 402,
        });
      }
      if (result.code === "not_found") {
        return errorResponse("not_found", { message: result.message });
      }
      return errorResponse("invalid_request", { message: result.message });
    }
    return Response.json(result, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("POST /api/blackline/pass", error);
    return errorResponse("database_error");
  }
}
