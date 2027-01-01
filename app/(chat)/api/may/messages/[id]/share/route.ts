import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import {
  createOrRotateMayMessageShare,
  getMayMessageShareStatus,
  revokeMayMessageShare,
} from "@/lib/may/share";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * GET / POST / DELETE /api/may/messages/:id/share
 * Gère le lien public lecture seule d'un message de May (`/may/s/[token]`).
 */

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) return access.response;

  try {
    const { id } = await params;
    const status = await getMayMessageShareStatus({
      messageId: id,
      userId: access.context.userId,
    });
    return Response.json(status);
  } catch (error) {
    logError("GET /api/may/messages/[id]/share", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger l'état de partage.",
    });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) return crossOrigin;

  // S-08 : un compte gelé ne crée ni ne régénère de lien public.
  const access = await requireMayAccess();
  if (!access.allowed) return access.response;

  try {
    const { id } = await params;
    const created = await createOrRotateMayMessageShare({
      messageId: id,
      userId: access.context.userId,
    });
    if (!created.ok) {
      return Response.json(
        { message: created.message },
        { status: created.status }
      );
    }
    return Response.json({
      createdAt: created.createdAt,
      path: created.path,
    });
  } catch (error) {
    logError("POST /api/may/messages/[id]/share", error);
    return errorResponse("internal_error", {
      message: "Impossible de créer le lien de partage.",
    });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) return crossOrigin;

  // Révoquer un lien public réduit l'exposition : autorisé sur compte gelé.
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) return access.response;

  try {
    const { id } = await params;
    const revoked = await revokeMayMessageShare({
      messageId: id,
      userId: access.context.userId,
    });
    return Response.json({ revoked });
  } catch (error) {
    logError("DELETE /api/may/messages/[id]/share", error);
    return errorResponse("internal_error", {
      message: "Impossible de révoquer le lien de partage.",
    });
  }
}
