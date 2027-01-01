import { NextResponse } from "next/server";
import { readBoundedBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { hasLocalPassword } from "@/lib/auth/oauth/repository";
import { deleteUserPasskey, renameUserPasskey } from "@/lib/auth/passkey/store";
import {
  passkeyDeleteSchema,
  passkeyRenameSchema,
  passkeyUuidSchema,
} from "@/lib/auth/passkey/validation";
import {
  requireSensitiveUser,
  unauthorizedResponse,
} from "@/lib/auth/require-user";
import { verifyUserPasswordById } from "@/lib/auth/server-auth";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * PATCH /api/auth/passkeys/[id] : renomme une clé d'accès du compte connecté.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const session = await requireSensitiveUser();
  if (!session) {
    return unauthorizedResponse();
  }

  const limited = await enforceApiRateLimit({
    action: "passkey_manage",
    request,
    userId: session.userId,
  });
  if (limited) {
    return limited;
  }

  const { id } = await params;
  const parsedId = passkeyUuidSchema.safeParse(id);
  if (!parsedId.success) {
    return errorResponse("invalid_request", {
      message: "Identifiant de clé d'accès invalide.",
    });
  }

  const bodyResult = await readBoundedBody(request, 2048);
  if (!bodyResult.ok) {
    return errorResponse("invalid_request", {
      message:
        bodyResult.reason === "too_large"
          ? "Requête trop volumineuse."
          : "Impossible de lire la requête.",
      status: bodyResult.reason === "too_large" ? 413 : 400,
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyResult.text);
  } catch {
    return errorResponse("invalid_request", {
      message: "Corps JSON invalide.",
    });
  }

  const parsed = passkeyRenameSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  try {
    const updated = await renameUserPasskey({
      id: parsedId.data,
      name: parsed.data.name,
      userId: session.userId,
    });
    if (!updated) {
      return errorResponse("not_found", {
        message: "Clé d'accès introuvable.",
      });
    }
    return NextResponse.json(
      { passkey: updated },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("PATCH /api/auth/passkeys/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de renommer cette clé d'accès.",
    });
  }
}

/**
 * DELETE /api/auth/passkeys/[id] : supprime définitivement une clé d'accès
 * après vérification obligatoire du mot de passe actuel.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const session = await requireSensitiveUser();
  if (!session) {
    return unauthorizedResponse();
  }

  const limited = await enforceApiRateLimit({
    action: "passkey_manage",
    request,
    userId: session.userId,
  });
  if (limited) {
    return limited;
  }

  const { id } = await params;
  const parsedId = passkeyUuidSchema.safeParse(id);
  if (!parsedId.success) {
    return errorResponse("invalid_request", {
      message: "Identifiant de clé d'accès invalide.",
    });
  }

  const bodyResult = await readBoundedBody(request, 2048);
  if (!bodyResult.ok) {
    return errorResponse("invalid_request", {
      message:
        bodyResult.reason === "too_large"
          ? "Requête trop volumineuse."
          : "Impossible de lire la requête.",
      status: bodyResult.reason === "too_large" ? 413 : 400,
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyResult.text);
  } catch {
    return errorResponse("invalid_request", {
      message: "Corps JSON invalide.",
    });
  }

  const parsed = passkeyDeleteSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  try {
    const hasPassword = await hasLocalPassword(session.userId);
    if (!hasPassword) {
      return errorResponse("access_denied", {
        message:
          "Un mot de passe local est requis pour supprimer une clé d'accès.",
        status: 403,
      });
    }

    const validPassword = await verifyUserPasswordById(
      session.userId,
      parsed.data.password
    );
    if (!validPassword) {
      return errorResponse("access_denied", {
        message: "Mot de passe actuel incorrect.",
        status: 403,
      });
    }

    const deleted = await deleteUserPasskey({
      id: parsedId.data,
      userId: session.userId,
    });
    if (!deleted) {
      return errorResponse("not_found", {
        message: "Clé d'accès introuvable.",
      });
    }

    return NextResponse.json(
      { deleted: true },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("DELETE /api/auth/passkeys/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de supprimer cette clé d'accès.",
    });
  }
}
