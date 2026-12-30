import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import {
  listUserFavoriteTracks,
  setMusicTrackFavorite,
} from "@/lib/music/queries";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const favSchema = z.object({
  favorite: z.boolean().default(true),
  trackId: z.string().uuid(),
});

export async function GET() {
  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }
  try {
    const tracks = await listUserFavoriteTracks(auth.userId);
    return NextResponse.json(
      { tracks },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/music/favorites", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger vos titres favoris.",
    });
  }
}

export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }
  const limited = await enforceApiRateLimit({
    action: "music_write",
    request,
    userId: auth.userId,
  });
  if (limited) {
    return limited;
  }
  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsed = favSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    const ok = await setMusicTrackFavorite({
      favorite: parsed.data.favorite,
      trackId: parsed.data.trackId,
      userId: auth.userId,
    });
    if (!ok) {
      return errorResponse("not_found", {
        message: "Piste introuvable.",
        status: 404,
      });
    }
    return NextResponse.json(
      {
        favorite: parsed.data.favorite,
        ok: true,
        trackId: parsed.data.trackId,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/music/favorites", error);
    return errorResponse("internal_error", {
      message: "Impossible de mettre à jour vos favoris.",
    });
  }
}
