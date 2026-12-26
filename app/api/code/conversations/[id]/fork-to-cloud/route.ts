import { NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireCodeOrWebUser } from "@/lib/code/auth-dual";
import { forkOfflineDeviceConversationToCloud } from "@/lib/code/conversation-sync";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * POST /api/code/conversations/[id]/fork-to-cloud
 * CLI-D12 : bascule explicite vers une nouvelle conversation Cloud liée quand
 * l'appareil cible est hors ligne (jamais automatique).
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireCodeOrWebUser(request);
  if (!auth.ok) {
    return auth.response;
  }
  if (auth.surface === "web") {
    const crossOrigin = refuserMutationCrossOrigin(request);
    if (crossOrigin) {
      return crossOrigin;
    }
  }
  const { id } = await context.params;

  try {
    const result = await forkOfflineDeviceConversationToCloud({
      sourceChatId: id,
      userId: auth.userId,
    });
    if (!result.ok) {
      return errorResponse("invalid_request", {
        message: result.message,
        status: result.status,
      });
    }

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
      status: 201,
    });
  } catch (error) {
    logError("POST /api/code/conversations/[id]/fork-to-cloud", error);
    return errorResponse("internal_error", {
      message: "Impossible de créer la conversation Cloud liée.",
    });
  }
}
