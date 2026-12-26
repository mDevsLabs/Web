import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { addUserReaction, removeUserReaction } from "@/lib/may/reactions";
import { getMayChat } from "@/lib/may/thread";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const emojiBodySchema = z.object({
  emoji: z.string().min(1).max(32),
});

/**
 * POST /api/may/messages/:id/reactions — Pose une réaction emoji utilisateur (idempotent).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) return crossOrigin;

  const access = await requireMayAccess();
  if (!access.allowed) return access.response;

  const { userId } = access.context;
  const { id } = await params;

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsed = emojiBodySchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Indiquez un emoji valide.",
      });
    }

    const chatRow = await getMayChat(userId);
    if (!chatRow) {
      return errorResponse("not_found", { message: "Fil May introuvable." });
    }

    const result = await addUserReaction({
      chatId: chatRow.id,
      emoji: parsed.data.emoji,
      messageId: id,
      userId,
    });

    if (!result.ok) {
      return errorResponse(
        result.code === "not_found" ? "not_found" : "invalid_request",
        { message: result.message }
      );
    }

    return Response.json({ messageId: id, reactions: result.reactions });
  } catch (error) {
    logError("POST /api/may/messages/[id]/reactions", error);
    return errorResponse("internal_error", {
      message: "Impossible d'ajouter cette réaction.",
    });
  }
}

/**
 * DELETE /api/may/messages/:id/reactions — Retire la réaction emoji de l'utilisateur
 * (jamais celle de May).
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) return crossOrigin;

  const access = await requireMayAccess();
  if (!access.allowed) return access.response;

  const { userId } = access.context;
  const { id } = await params;

  try {
    const { searchParams } = new URL(request.url);
    const queryEmoji = searchParams.get("emoji");
    let body: unknown;
    if (queryEmoji) {
      body = { emoji: queryEmoji };
    } else {
      const deleteBody = await readBoundedJsonBody(
        request,
        BODY_LIMITS.SIMPLE_ACTION,
        { fallbackOnInvalidJson: {} }
      );
      if (!deleteBody.ok) {
        return deleteBody.response;
      }
      body = deleteBody.data;
    }
    const parsed = emojiBodySchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Indiquez l'emoji à retirer.",
      });
    }

    const chatRow = await getMayChat(userId);
    if (!chatRow) {
      return errorResponse("not_found", { message: "Fil May introuvable." });
    }

    const result = await removeUserReaction({
      chatId: chatRow.id,
      emoji: parsed.data.emoji,
      messageId: id,
      userId,
    });

    if (!result.ok) {
      return errorResponse("invalid_request", { message: result.message });
    }

    return Response.json({ messageId: id, reactions: result.reactions });
  } catch (error) {
    logError("DELETE /api/may/messages/[id]/reactions", error);
    return errorResponse("internal_error", {
      message: "Impossible de retirer cette réaction.",
    });
  }
}
