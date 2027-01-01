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
import { duplicatePlaylistForUser } from "@/lib/music/queries";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const duplicateSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
});

/**
 * POST /api/music/playlists/[id]/duplicate
 * Duplique une playlist visible (personnelle ou officielle mAI) dans la
 * bibliothèque personnelle de l'utilisateur.
 */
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
  const limited = await enforceApiRateLimit({
    action: "music_write",
    request,
    userId: auth.userId,
  });
  if (limited) {
    return limited;
  }
  const { id: playlistId } = await context.params;
  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION,
      { fallbackOnInvalidJson: {} }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsed = duplicateSchema.safeParse(bodyResult.data ?? {});
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    const playlist = await duplicatePlaylistForUser({
      playlistId,
      title: parsed.data.title,
      userId: auth.userId,
    });
    if (!playlist) {
      return errorResponse("not_found", {
        message: "Playlist source introuvable ou inaccessible.",
        status: 404,
      });
    }
    return NextResponse.json(
      { ok: true, playlist },
      { headers: { "Cache-Control": "no-store" }, status: 201 }
    );
  } catch (error) {
    logError("POST /api/music/playlists/[id]/duplicate", error);
    return errorResponse("internal_error", {
      message: "Impossible de dupliquer cette playlist.",
    });
  }
}
