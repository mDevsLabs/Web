import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { getMayChat, searchMayMessages } from "@/lib/may/thread";

/**
 * GET /api/may/messages/search?q=&cursor=&limit=
 * Recherche plein texte et trigramme strictement bornée au fil May du compte.
 */
export async function GET(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: true, request });
  if (!access.allowed) {
    return access.response;
  }

  const { userId } = access.context;
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  const cursor = searchParams.get("cursor");
  const limitRaw = Number(searchParams.get("limit") ?? 25);
  const limit = Number.isFinite(limitRaw)
    ? Math.min(Math.max(Math.floor(limitRaw), 1), 50)
    : 25;

  if (!q) {
    return Response.json({ hasMore: false, nextCursor: null, results: [] });
  }

  try {
    const chatRow = await getMayChat(userId);
    if (!chatRow) {
      return Response.json({ hasMore: false, nextCursor: null, results: [] });
    }
    const result = await searchMayMessages({
      chatId: chatRow.id,
      cursor,
      limit,
      query: q,
      userId,
    });
    return Response.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("GET /api/may/messages/search", error);
    return errorResponse("internal_error", {
      message: "La recherche dans votre fil May a échoué.",
    });
  }
}
