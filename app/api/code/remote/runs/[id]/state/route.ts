import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { fetchRemoteRunSnapshot } from "@/lib/agent/remote-device-executor";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { getSyncedConversationDetail } from "@/lib/code/conversation-sync";
import { requireRemoteControlAccess } from "@/lib/code/remote-gate";
import { dbReady } from "@/lib/db/queries/connection";
import { chat } from "@/lib/db/schema";

/**
 * GET /api/code/remote/runs/[id]/state?chatId=...
 * Retourne l'instantané complet du run distant sur l'appareil ainsi que les
 * artefacts synchronisés de la conversation (reprise après refresh ou coupure).
 */
export async function GET(
  request: Request,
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

  const { id: runId } = await context.params;
  const { searchParams } = new URL(request.url);
  const chatId = searchParams.get("chatId")?.trim();
  if (!chatId) {
    return errorResponse("invalid_request", {
      message: "Paramètre `chatId` requis.",
    });
  }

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

    const [snapshotRes, detail] = await Promise.all([
      fetchRemoteRunSnapshot({
        chatId: conv.id,
        deviceId: conv.executionDeviceId,
        runId,
        userId: auth.userId,
      }),
      getSyncedConversationDetail({
        chatId: conv.id,
        userId: auth.userId,
      }),
    ]);

    if (!snapshotRes.ok) {
      return NextResponse.json(
        {
          artifacts: detail?.artifacts ?? [],
          code: snapshotRes.code,
          message: snapshotRes.message,
          ok: false,
          run: null,
        },
        {
          headers: { "Cache-Control": "no-store" },
          status: snapshotRes.status,
        }
      );
    }

    return NextResponse.json(
      {
        artifacts: detail?.artifacts ?? [],
        ok: true,
        run: snapshotRes.data.run ?? null,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/code/remote/runs/[id]/state", error);
    return errorResponse("internal_error", {
      message: "Impossible de lire l'état du run distant.",
    });
  }
}
