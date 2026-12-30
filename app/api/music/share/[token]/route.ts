import { NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import {
  cloneSharedPlaylistForUser,
  getSharedPlaylistByToken,
} from "@/lib/music/queries";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * GET /api/music/share/[token] — Lecture publique d'une playlist partagée.
 * POST /api/music/share/[token] — Clone la playlist partagée dans la
 * bibliothèque du compte connecté.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
    return errorResponse("invalid_request", {
      message: "Lien de partage invalide.",
      status: 400,
    });
  }
  try {
    const playlist = await getSharedPlaylistByToken(token);
    if (!playlist) {
      return errorResponse("not_found", {
        message: "Cette playlist partagée est introuvable ou privée.",
        status: 404,
      });
    }
    return NextResponse.json(
      { playlist },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/music/share/[token]", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger cette playlist partagée.",
    });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> }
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
  const { token } = await context.params;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
    return errorResponse("invalid_request", {
      message: "Lien de partage invalide.",
      status: 400,
    });
  }
  try {
    const cloned = await cloneSharedPlaylistForUser({
      shareToken: token,
      userId: auth.userId,
    });
    if (!cloned) {
      return errorResponse("not_found", {
        message: "Playlist partagée introuvable.",
        status: 404,
      });
    }
    return NextResponse.json(
      { ok: true, playlist: cloned },
      { headers: { "Cache-Control": "no-store" }, status: 201 }
    );
  } catch (error) {
    logError("POST /api/music/share/[token]", error);
    return errorResponse("internal_error", {
      message: "Impossible d'importer cette playlist dans votre bibliothèque.",
    });
  }
}
