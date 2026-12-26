import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { getMaiUser } from "@/lib/auth/session";
import { enforceChatRateLimit } from "@/lib/chat/auth";
import {
  getPluginInstallationsByUserId,
  setPluginEnabled,
  uninstallPlugin,
} from "@/lib/db/queries";
import {
  buildCatalogEntries,
  getPluginManifest,
} from "@/lib/plugins/core/catalog";

const patchPluginSchema = z.object({
  isEnabled: z.boolean(),
});

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getMaiUser();
  if (!user) {
    return errorResponse("auth_required");
  }
  const userId = user.id || user.email;
  const { id } = await params;

  try {
    await enforceChatRateLimit(request, userId);
    await uninstallPlugin({ pluginId: id, userId });
    const installations = await getPluginInstallationsByUserId({ userId });
    return Response.json({
      plugins: buildCatalogEntries(
        installations.map((i) => ({
          isEnabled: i.isEnabled,
          pluginId: i.pluginId,
          version: i.version,
        }))
      ),
    });
  } catch (error) {
    logError("DELETE /api/plugins/[id]", error);
    return errorResponse("internal_error");
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getMaiUser();
  if (!user) {
    return errorResponse("auth_required");
  }
  const userId = user.id || user.email;
  const { id } = await params;

  const manifest = getPluginManifest(id);
  if (!manifest) {
    return errorResponse("not_found", {
      message: `Plugin introuvable : « ${id} ».`,
    });
  }

  try {
    await enforceChatRateLimit(request, userId);
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const parsed = patchPluginSchema.parse(json);
    const updated = await setPluginEnabled({
      isEnabled: parsed.isEnabled,
      pluginId: id,
      userId,
    });
    if (!updated) {
      return errorResponse("not_found", {
        message: "Ce plugin n'est pas installé.",
      });
    }
    const installations = await getPluginInstallationsByUserId({ userId });
    return Response.json({
      plugins: buildCatalogEntries(
        installations.map((i) => ({
          isEnabled: i.isEnabled,
          pluginId: i.pluginId,
          version: i.version,
        }))
      ),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(error),
      });
    }
    logError("PATCH /api/plugins/[id]", error);
    return errorResponse("internal_error");
  }
}
