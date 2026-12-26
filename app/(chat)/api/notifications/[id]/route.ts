import { NextResponse } from "next/server";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { deleteNotification, markNotificationRead } from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";

/**
 * ============================================================================
 * PATCH / DELETE /api/notifications/:id — une notification unifiée
 * ============================================================================
 *
 * LA PROPAGATION DU « LU »
 *
 * La table `Notification` de l'hôte est l'unique source de vérité de l'état
 * lu/non lu (migration 0063). Vibe a SA page, qui lit SA source : la
 * propagation est portée par le CLIENT, seul détenteur du JWT Vibe. Le
 * serveur n'a donc aucun état de source à propager ici.
 */

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const { userId } = session;
  const bodyResult = await readBoundedJsonBody<{
    action?: unknown;
    isRead?: unknown;
  }>(request, BODY_LIMITS.SIMPLE_ACTION, {
    fallbackOnInvalidJson: {},
  });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.data;
  if (
    body.action === "read" ||
    body.action === "unread" ||
    typeof body.isRead === "boolean"
  ) {
    const isRead =
      typeof body.isRead === "boolean" ? body.isRead : body.action === "read";
    const updated = await markNotificationRead({ id, isRead, userId });
    if (!updated) {
      return errorResponse("not_found", {
        message: "Notification introuvable.",
      });
    }
    return NextResponse.json(updated);
  }
  return errorResponse("invalid_request", {
    message: "Action invalide pour cette notification.",
  });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const deleted = await deleteNotification({ id, userId: session.userId });
  if (!deleted) {
    return errorResponse("not_found", {
      message: "Notification introuvable.",
    });
  }
  return NextResponse.json({ success: true });
}
