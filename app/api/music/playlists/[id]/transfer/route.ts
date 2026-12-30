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
import { transferPlaylistTracks } from "@/lib/music/queries";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const transferSchema = z.object({
  mode: z.enum(["copy", "move"]).default("move"),
  targetPlaylistId: z.string().uuid(),
  trackIds: z.array(z.string().uuid()).min(1).max(100),
});

/**
 * POST /api/music/playlists/[id]/transfer
 * Déplace ou copie une ou plusieurs pistes de la playlist `[id]` vers une
 * autre playlist appartenant à l'utilisateur.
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
  const { id: sourcePlaylistId } = await context.params;
  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsed = transferSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    if (parsed.data.targetPlaylistId === sourcePlaylistId) {
      return errorResponse("invalid_request", {
        message: "La playlist de destination doit être différente.",
      });
    }
    const result = await transferPlaylistTracks({
      mode: parsed.data.mode,
      sourcePlaylistId,
      targetPlaylistId: parsed.data.targetPlaylistId,
      trackIds: parsed.data.trackIds,
      userId: auth.userId,
    });
    if (!result) {
      return errorResponse("not_found", {
        message:
          "Transfert impossible (playlist introuvable, non modifiable ou piste absente).",
        status: 404,
      });
    }
    return NextResponse.json(
      { ok: true, ...result },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/music/playlists/[id]/transfer", error);
    return errorResponse("internal_error", {
      message: "Impossible de transférer ces pistes vers la playlist cible.",
    });
  }
}
