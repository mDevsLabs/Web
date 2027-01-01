import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { recordMusicTrackPlay } from "@/lib/music/queries";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const playBodySchema = z.object({
  completed: z.boolean().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }
  const { id } = await context.params;

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD,
      { fallbackOnInvalidJson: {} }
    );
    const parsed = playBodySchema.safeParse(
      bodyResult.ok ? bodyResult.data : {}
    );
    const ok = await recordMusicTrackPlay({
      completed: parsed.success ? parsed.data.completed : false,
      trackId: id,
      userId: auth.userId,
    });
    if (!ok) {
      return errorResponse("not_found", {
        message: "Piste introuvable.",
        status: 404,
      });
    }
    return NextResponse.json(
      { ok: true },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/music/tracks/[id]/play", error);
    return errorResponse("internal_error", {
      message: "Impossible d'enregistrer l'écoute.",
    });
  }
}
