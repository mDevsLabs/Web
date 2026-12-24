import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser } from "@/lib/auth/require-user";
import { compactChatContext } from "@/lib/chat/compaction";
import { getChatById } from "@/lib/db/queries";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const bodySchema = z.object({
  keepRecentMessages: z.number().int().min(2).max(30).optional(),
  modelId: z.string().min(1).max(200).optional(),
});

/**
 * POST /api/chat/[id]/compact
 * Compacte manuellement le contexte d'une conversation Chat, Agent ou Plan
 * sans supprimer ni masquer les messages affichés à l'utilisateur.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) return refused;
  const auth = await requireUser();
  if (!auth) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour compacter cette conversation.",
    });
  }

  const limited = await enforceApiRateLimit({
    action: "memory_summary",
    request,
    userId: auth.userId,
  });
  if (limited) return limited;

  const { id } = await params;
  const bodyResult = await readBoundedJsonBody(
    request,
    BODY_LIMITS.RICH_CONTENT,
    {
      fallbackOnInvalidJson: {},
    }
  );
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const parsed = bodySchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  try {
    const existing = await getChatById({ id });
    if (!existing || existing.userId !== auth.userId) {
      return errorResponse("not_found", {
        message: "Conversation introuvable.",
      });
    }
    const mode =
      existing.mode === "agent"
        ? "agent"
        : existing.mode === "plan"
          ? "plan"
          : "chat";
    const result = await compactChatContext({
      chatId: id,
      force: true,
      keepRecentMessages: parsed.data.keepRecentMessages,
      mode,
      modelId: parsed.data.modelId ?? "mai-3-omni",
      userId: auth.userId,
    });
    return NextResponse.json(result);
  } catch (error) {
    logError(`POST /api/chat/${id}/compact`, error);
    return errorResponse("internal_error", {
      message: "Impossible de compacter le contexte pour le moment.",
    });
  }
}
