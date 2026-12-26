import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { fetchActiveRemoteRunForChat } from "@/lib/agent/remote-device-executor";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { getSyncedConversationDetail } from "@/lib/code/conversation-sync";
import { requireRemoteControlAccess } from "@/lib/code/remote-gate";
import { dbReady } from "@/lib/db/queries/connection";
import { chat } from "@/lib/db/schema";

/**
 * GET /api/code/remote/chats/[id]/active
 * Retrouve le dernier run actif ou récent sur l'appareil lié à cette
 * conversation afin de raccrocher automatiquement la vue en direct après
 * rechargement ou changement d'onglet.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }

  const gate = await requireRemoteControlAccess({
    requireLiveView: true,
    user: auth.user,
    userId: auth.userId,
  });
  if (!gate.allowed) {
    return gate.response;
  }

  const { id: chatId } = await context.params;

  try {
    const db = await dbReady();
    const [conv] = await db
      .select()
      .from(chat)
      .where(and(eq(chat.id, chatId), eq(chat.userId, auth.userId)))
      .limit(1);

    if (conv?.executionTarget !== "device" || !conv.executionDeviceId) {
      return errorResponse("not_found", {
        message: "Conversation distante introuvable.",
        status: 404,
      });
    }

    const [activeRes, detail] = await Promise.all([
      fetchActiveRemoteRunForChat({
        chatId: conv.id,
        deviceId: conv.executionDeviceId,
        userId: auth.userId,
      }),
      getSyncedConversationDetail({
        chatId: conv.id,
        userId: auth.userId,
      }),
    ]);

    return NextResponse.json(
      {
        artifacts: detail?.artifacts ?? [],
        deviceOffline: !activeRes.ok,
        message: activeRes.ok ? undefined : activeRes.message,
        ok: true,
        run: activeRes.ok ? (activeRes.data.run ?? null) : null,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/code/remote/chats/[id]/active", error);
    return errorResponse("internal_error", {
      message: "Impossible de consulter l'état actif sur l'appareil.",
    });
  }
}
