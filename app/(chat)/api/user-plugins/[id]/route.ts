import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { getMaiUser } from "@/lib/auth/session";
import { userPluginUpdateSchema } from "@/lib/plugins/core/user-plugin-input";
import {
  deleteUserPlugin,
  getUserPlugin,
  OAuthConnectionRequiredError,
  UserPluginError,
  updateUserPlugin,
} from "@/lib/plugins/core/user-plugin-store";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getMaiUser();
  if (!user) {
    return errorResponse("auth_required");
  }
  const { id } = await params;
  const plugin = await getUserPlugin(user.id || user.email, id);
  if (!plugin) {
    return errorResponse("not_found", { message: "Plugin introuvable." });
  }
  return Response.json({ plugin });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) {
    return refused;
  }
  const user = await getMaiUser();
  if (!user) {
    return errorResponse("auth_required");
  }
  const { id } = await params;
  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const parsed = userPluginUpdateSchema.safeParse(json);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    const plugin = await updateUserPlugin(
      user.id || user.email,
      id,
      parsed.data
    );
    if (!plugin) {
      return errorResponse("not_found", { message: "Plugin introuvable." });
    }
    return Response.json({ plugin });
  } catch (error) {
    if (error instanceof OAuthConnectionRequiredError) {
      return errorResponse("OAUTH_CONNECTION_REQUIRED", {
        message: error.message,
      });
    }
    if (error instanceof UserPluginError) {
      return errorResponse("invalid_request", { message: error.message });
    }
    logError("PATCH /api/user-plugins/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de mettre à jour le plugin.",
    });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) {
    return refused;
  }
  const user = await getMaiUser();
  if (!user) {
    return errorResponse("auth_required");
  }
  const { id } = await params;
  try {
    const removed = await deleteUserPlugin(user.id || user.email, id);
    if (!removed) {
      return errorResponse("not_found", { message: "Plugin introuvable." });
    }
    return Response.json({ success: true });
  } catch (error) {
    logError("DELETE /api/user-plugins/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de supprimer le plugin.",
    });
  }
}
