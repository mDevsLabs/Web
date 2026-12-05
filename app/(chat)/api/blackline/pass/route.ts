import { z } from "zod";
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
      parsed.data.tier
    );
    if (!result.ok) {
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
