import { NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { getMusicTrackDetail } from "@/lib/music/queries";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }
  const { id } = await context.params;
  try {
    const detail = await getMusicTrackDetail(id, auth.userId);
    if (!detail) {
      return errorResponse("not_found", {
        message: "Piste musicale introuvable.",
        status: 404,
      });
    }
    return NextResponse.json(detail, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("GET /api/music/tracks/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger cette piste.",
    });
  }
}
