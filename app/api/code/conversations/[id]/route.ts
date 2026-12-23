import { NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireCodeOrWebUser } from "@/lib/code/auth-dual";
import {
  deleteSyncedConversation,
  getSyncedConversationDetail,
} from "@/lib/code/conversation-sync";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireCodeOrWebUser(request);
  if (!auth.ok) {
    return auth.response;
  }
  const { id } = await context.params;
  const { searchParams } = new URL(request.url);
  const limit = Number(searchParams.get("limit") ?? 50);
  const offset = Number(searchParams.get("offset") ?? 0);

  try {
    const detail = await getSyncedConversationDetail({
      chatId: id,
      limit: Number.isFinite(limit) ? limit : 50,
      offset: Number.isFinite(offset) ? offset : 0,
      userId: auth.userId,
    });
    if (!detail) {
      return errorResponse("not_found", {
        message: "Conversation introuvable.",
        status: 404,
      });
    }
    return NextResponse.json(detail, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("GET /api/code/conversations/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger l'historique de cette conversation.",
    });
  }
}

export async function DELETE(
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
    const deleted = await deleteSyncedConversation({
      chatId: id,
      originSurface: auth.surface,
      userId: auth.userId,
    });
    if (!deleted) {
      return errorResponse("not_found", {
        message: "Conversation introuvable ou non supprimable.",
        status: 404,
      });
    }
    return NextResponse.json(
      {
        deleted: true,
        localFilesUntouched: true,
        ok: true,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("DELETE /api/code/conversations/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de supprimer cette conversation.",
    });
  }
}
