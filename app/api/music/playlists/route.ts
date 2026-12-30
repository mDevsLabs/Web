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
import { createUserPlaylist, listVisiblePlaylists } from "@/lib/music/queries";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const createPlaylistSchema = z.object({
  description: z.string().trim().max(500).nullable().optional(),
  isPublic: z.boolean().optional(),
  title: z.string().trim().min(1, "Un titre est requis.").max(120),
  trackIds: z.array(z.string().uuid()).max(100).optional(),
});

export async function GET() {
  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }
  try {
    const playlists = await listVisiblePlaylists(auth.userId);
    return NextResponse.json(
      { playlists },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/music/playlists", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger vos playlists.",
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
    const parsed = createPlaylistSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    const playlist = await createUserPlaylist({
      ...parsed.data,
      userId: auth.userId,
    });
    return NextResponse.json(
      { ok: true, playlist },
      { headers: { "Cache-Control": "no-store" }, status: 201 }
    );
  } catch (error) {
    logError("POST /api/music/playlists", error);
    return errorResponse("internal_error", {
      message: "Impossible de créer la playlist.",
    });
  }
}
