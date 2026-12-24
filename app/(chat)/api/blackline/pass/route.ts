import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { PASS_TOTAL_TIERS } from "@/lib/blackline/pass-catalog";
import {
  claimBlackworldPassTier,
  getBlackworldPassState,
} from "@/lib/blackline/shop-queries";

const claimSchema = z
  .object({
    tier: z.number().int().min(1).max(PASS_TOTAL_TIERS),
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
  const bodyResult = await readBoundedJsonBody(
    request,
    BODY_LIMITS.SIMPLE_ACTION,
    {
      fallbackOnInvalidJson: null,
    }
  );
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.data;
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
      new Date()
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
