import { NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { searchMusicTracks } from "@/lib/music/queries";

export async function GET(request: Request) {
  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }
  try {
    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q") ?? undefined;
    const genre = searchParams.get("genre") ?? undefined;
    const mood = searchParams.get("mood") ?? undefined;
    const sortParam = searchParams.get("sort");
    const sort =
      sortParam === "popular" || sortParam === "title" || sortParam === "bpm"
        ? sortParam
        : "recent";
    const minBpmRaw = searchParams.get("minBpm");
    const maxBpmRaw = searchParams.get("maxBpm");
    const limitRaw = Number(searchParams.get("limit") ?? 50);

    const tracks = await searchMusicTracks({
      genre,
      limit: Number.isFinite(limitRaw) ? limitRaw : 50,
      maxBpm:
        maxBpmRaw && Number.isFinite(Number(maxBpmRaw))
          ? Number(maxBpmRaw)
          : undefined,
      minBpm:
        minBpmRaw && Number.isFinite(Number(minBpmRaw))
          ? Number(minBpmRaw)
          : undefined,
      mood,
      query,
      sort,
      userId: auth.userId,
    });
    return NextResponse.json(
      { tracks },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/music/tracks", error);
    return errorResponse("internal_error", {
      message: "Impossible de rechercher dans le catalogue mAI Music.",
    });
  }
}
