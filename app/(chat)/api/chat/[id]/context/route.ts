import { NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { buildChatContextSnapshot } from "@/lib/chat/compaction";
import { getChatById } from "@/lib/db/queries";

/**
 * GET /api/chat/[id]/context?model=<id>&contextWindow=<n>
 * Renvoie la ventilation des 6 segments de contexte, la fenêtre du modèle
 * actif, le total cumulé de jetons de la conversation et l'état de compaction.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireUser();
  if (!auth) {
    return errorResponse("auth_required");
  }
  const { id } = await params;
  const url = new URL(request.url);
  const modelId = url.searchParams.get("model")?.trim() || "mai-3-omni";
  const rawWindow = Number(url.searchParams.get("contextWindow") ?? "");
  const explicitContextWindow =
    Number.isFinite(rawWindow) && rawWindow > 0 ? rawWindow : null;

  try {
    const existing = await getChatById({ id });
    if (!existing || existing.userId !== auth.userId) {
      return errorResponse("not_found", {
        message: "Conversation introuvable.",
      });
    }
    const snapshot = await buildChatContextSnapshot({
      chatId: id,
      explicitContextWindow,
      modelId,
      userId: auth.userId,
    });
    return NextResponse.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError(`GET /api/chat/${id}/context`, error);
    return errorResponse("internal_error");
  }
}
