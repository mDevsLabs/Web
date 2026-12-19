import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { getMayChat, getMayMessagesAround } from "@/lib/may/thread";

/**
 * GET /api/may/messages/around?date=AAAA-MM-JJ ou ?messageId=...
 * Charge les messages autour d'une date ou d'un message cible.
 */
export async function GET(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) {
    return access.response;
  }

  const { userId } = access.context;
  const { searchParams } = new URL(request.url);
  const date = searchParams.get("date");
  const messageId = searchParams.get("messageId");

  if (!date && !messageId) {
    return errorResponse("invalid_request", {
      message: "Indiquez une date (AAAA-MM-JJ) ou un identifiant de message.",
    });
  }
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return errorResponse("invalid_request", {
      message: "Format de date invalide (attendu AAAA-MM-JJ).",
    });
  }

  try {
    const chatRow = await getMayChat(userId);
    if (!chatRow) {
      return Response.json({
        anchorMessageId: null,
        hasMoreAfter: false,
        hasMoreBefore: false,
        messages: [],
      });
    }
    const result = await getMayMessagesAround({
      chatId: chatRow.id,
      date,
      messageId,
      userId,
    });
    return Response.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("GET /api/may/messages/around", error);
    return errorResponse("internal_error", {
      message: "Impossible de naviguer vers ce moment du fil.",
    });
  }
}
