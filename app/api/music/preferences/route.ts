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
  getMusicUserPreferences,
  upsertMusicUserPreferences,
} from "@/lib/music/queries";
import {
  MUSIC_HOME_SECTION_IDS,
  normalizeMusicHomeLayout,
} from "@/lib/music/types";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const musicPreferencesSchema = z.object({
  homeLayout: z
    .object({
      defaultCatalogSort: z
        .enum(["recent", "popular", "duration", "bpm"])
        .optional(),
      sections: z
        .array(
          z.object({
            id: z.enum(MUSIC_HOME_SECTION_IDS),
            visible: z.boolean(),
          })
        )
        .min(1)
        .max(MUSIC_HOME_SECTION_IDS.length),
    })
    .optional(),
  pinnedPlaylistIds: z.array(z.string().uuid()).max(24).optional(),
});

/**
 * GET / PUT /api/music/preferences
 * Lit et persiste par compte l'organisation personnalisée de l'accueil mAI Music
 * ainsi que la liste des playlists épinglées.
 */
export async function GET() {
  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }
  try {
    const prefs = await getMusicUserPreferences(auth.userId);
    return NextResponse.json(prefs, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("GET /api/music/preferences", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger vos préférences mAI Music.",
    });
  }
}

export async function PUT(request: Request) {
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
    const parsed = musicPreferencesSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    const saved = await upsertMusicUserPreferences({
      ...(parsed.data.homeLayout
        ? { homeLayout: normalizeMusicHomeLayout(parsed.data.homeLayout) }
        : {}),
      ...(parsed.data.pinnedPlaylistIds
        ? { pinnedPlaylistIds: parsed.data.pinnedPlaylistIds }
        : {}),
      userId: auth.userId,
    });
    return NextResponse.json(
      { ok: true, ...saved },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("PUT /api/music/preferences", error);
    return errorResponse("internal_error", {
      message: "Impossible d'enregistrer vos préférences mAI Music.",
    });
  }
}
