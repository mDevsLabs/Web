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
  deleteUserPlaylist,
  getPlaylistDetail,
  updateUserPlaylist,
} from "@/lib/music/queries";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const patchPlaylistSchema = z.object({
  addTrackId: z.string().uuid().optional(),
  addTrackIds: z.array(z.string().uuid()).max(100).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  isPublic: z.boolean().optional(),
  orderedTrackIds: z.array(z.string().uuid()).max(200).optional(),
  regenerateShareToken: z.boolean().optional(),
  removeTrackId: z.string().uuid().optional(),
  removeTrackIds: z.array(z.string().uuid()).max(100).optional(),
  title: z.string().trim().min(1).max(120).optional(),
});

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
    const playlist = await getPlaylistDetail(id, auth.userId);
    if (!playlist) {
      return errorResponse("not_found", {
        message: "Playlist introuvable.",
        status: 404,
      });
    }
    return NextResponse.json(
      { playlist },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/music/playlists/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger cette playlist.",
    });
  }
}

export async function PATCH(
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
  const { id } = await context.params;
  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsed = patchPlaylistSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    const playlist = await updateUserPlaylist({
      ...parsed.data,
      playlistId: id,
      userId: auth.userId,
    });
    if (!playlist) {
      return errorResponse("not_found", {
        message: "Playlist introuvable ou non modifiable.",
        status: 404,
      });
    }
    return NextResponse.json(
      { ok: true, playlist },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("PATCH /api/music/playlists/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de modifier cette playlist.",
    });
  }
}

export async function DELETE(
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
  const { id } = await context.params;
  try {
    const deleted = await deleteUserPlaylist(id, auth.userId);
    if (!deleted) {
      return errorResponse("not_found", {
        message: "Playlist introuvable ou protégée.",
        status: 404,
      });
    }
    return NextResponse.json(
      { deleted: true, ok: true },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("DELETE /api/music/playlists/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de supprimer cette playlist.",
    });
  }
}
