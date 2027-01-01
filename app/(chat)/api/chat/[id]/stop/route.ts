import { chatOwnerMatches } from "@/lib/agent/channel";
import { errorResponse } from "@/lib/api/error-response";
import { getMaiUser } from "@/lib/auth/session";
import { isChatUnlockedForUser } from "@/lib/chat/security";
import { requestChatStreamStop } from "@/lib/chat/stop-signal";
import { getChatById } from "@/lib/db/queries";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * Arrêt explicite d'une génération Chat (A1).
 *
 * Dissocié de la fermeture de la connexion HTTP pour préserver la reprise de
 * flux via Redis (`useAutoResume`) lors d'un rechargement de page.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const csrf = refuserMutationCrossOrigin(request);
  if (csrf) {
    return csrf;
  }

  const { id: chatId } = await params;
  if (!chatId || chatId.length > 128) {
    return errorResponse("invalid_request", {
      message: "Identifiant de conversation invalide.",
    });
  }

  const maiUser = await getMaiUser();
  const userId = maiUser?.id || maiUser?.email;
  if (!maiUser || !userId) {
    return errorResponse("auth_required");
  }

  const chat = await getChatById({ id: chatId });
  if (chat) {
    if (
      !chatOwnerMatches({
        chatUserId: chat.userId,
        email: maiUser.email,
        userId,
        username: maiUser.username,
      })
    ) {
      return errorResponse("access_denied");
    }
    if (!(await isChatUnlockedForUser({ chatId, userId }))) {
      return errorResponse("access_denied", {
        message: "Déverrouillez la conversation avec son code PIN.",
      });
    }
  }

  await requestChatStreamStop({ chatId, userId });
  return Response.json(
    { chatId, ok: true },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
