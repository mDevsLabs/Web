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
  installPlugin,
  setPluginEnabled,
  uninstallPlugin,
} from "@/lib/db/queries";
import {
  buildCatalogEntries,
  getPluginAliasesFor,
  getPluginManifest,
} from "@/lib/plugins/core/catalog";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const patchPluginSchema = z.object({
  isEnabled: z.boolean(),
});

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const user = await getMaiUser();
  if (!user) {
    return errorResponse("auth_required");
  }
  const userId = user.id || user.email;
  const { id } = await params;

  try {
    await enforceChatRateLimit(request, userId);
    const manifest = getPluginManifest(id);
    const targetIds = manifest
      ? [manifest.id, ...getPluginAliasesFor(manifest.id)]
      : [id];
    await Promise.all(
      targetIds.map((pluginId) => uninstallPlugin({ pluginId, userId }))
    );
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
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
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
    const canonicalId = manifest.id;
    let updated = await setPluginEnabled({
      isEnabled: parsed.isEnabled,
      pluginId: canonicalId,
      userId,
    });
    if (!updated) {
      const existing = await getPluginInstallationsByUserId({ userId });
      const aliases = new Set(getPluginAliasesFor(canonicalId));
      const hasAliasInstall = existing.some((item) =>
        aliases.has(item.pluginId)
      );
      if (hasAliasInstall) {
        await installPlugin({
          pluginId: canonicalId,
          userId,
          version: manifest.version,
        });
        updated = await setPluginEnabled({
          isEnabled: parsed.isEnabled,
          pluginId: canonicalId,
          userId,
        });
        await Promise.all(
          existing
            .filter((item) => aliases.has(item.pluginId))
            .map((item) => uninstallPlugin({ pluginId: item.pluginId, userId }))
        );
      }
    }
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
