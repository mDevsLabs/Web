import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { enforceChatRateLimit } from "@/lib/chat/auth";
import { requireCodeBearerUser } from "@/lib/code/auth-bearer";
import { buildCodePluginsSnapshot } from "@/lib/code/plugins";
import {
  installPlugin,
  setPluginEnabled,
  uninstallPlugin,
} from "@/lib/db/queries";
import { getIntegrationByPluginId } from "@/lib/integrations/providers";
import {
  connectIntegrationWithToken,
  disconnectIntegrationProvider,
} from "@/lib/integrations/token-connection";
import { getPluginManifest } from "@/lib/plugins/core/catalog";
import {
  deleteUserPlugin,
  OAuthConnectionRequiredError,
  UserPluginError,
  updateUserPlugin,
} from "@/lib/plugins/core/user-plugin-store";

const patchBodySchema = z.object({
  disconnectToken: z.boolean().optional(),
  fields: z.record(z.string(), z.unknown()).optional(),
  isEnabled: z.boolean().optional(),
  kind: z.enum(["builtin", "user"]).optional(),
  token: z.string().max(4000).optional(),
});

/**
 * Met à jour un plugin pour mAI Code :
 * - activation / désactivation (`isEnabled`) ;
 * - connexion / révocation du jeton personnel d'intégration associé (`token` / `disconnectToken`).
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await params;

  try {
    await enforceChatRateLimit(request, auth.userId);
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const parsed = patchBodySchema.parse(json);

    if (parsed.kind === "user") {
      if (parsed.isEnabled === undefined) {
        return errorResponse("invalid_request", {
          message: "Précisez isEnabled pour modifier ce plugin personnel.",
        });
      }
      const updated = await updateUserPlugin(auth.userId, id, {
        isEnabled: parsed.isEnabled,
      });
      if (!updated) {
        return errorResponse("not_found", {
          message: `Plugin personnel introuvable : « ${id} ».`,
        });
      }
      const snapshot = await buildCodePluginsSnapshot(auth.userId);
      return Response.json(
        { plugin: updated, ...snapshot },
        { headers: { "Cache-Control": "no-store" }, status: 200 }
      );
    }

    const manifest = getPluginManifest(id);
    if (!manifest) {
      return errorResponse("not_found", {
        message: `Plugin introuvable : « ${id} ».`,
      });
    }

    let accountLabel: string | null = null;
    if (typeof parsed.token === "string" && parsed.token.trim().length > 0) {
      const descriptor = getIntegrationByPluginId(manifest.id);
      if (!descriptor) {
        return errorResponse("invalid_request", {
          message: `Ce plugin (« ${manifest.name} ») ne requiert pas de jeton personnel.`,
        });
      }
      const limited = await enforceApiRateLimit({
        action: "integration_token",
        request,
        userId: auth.userId,
      });
      if (limited) {
        return limited;
      }
      const connected = await connectIntegrationWithToken({
        fields: parsed.fields,
        provider: descriptor.id,
        token: parsed.token,
        userId: auth.userId,
      });
      if (!connected.ok) {
        return errorResponse(connected.code, { message: connected.message });
      }
      accountLabel = connected.accountLabel;
      await installPlugin({
        pluginId: manifest.id,
        userId: auth.userId,
        version: manifest.version,
      });
      await setPluginEnabled({
        isEnabled: true,
        pluginId: manifest.id,
        userId: auth.userId,
      });
    } else if (parsed.disconnectToken) {
      const descriptor = getIntegrationByPluginId(manifest.id);
      if (!descriptor) {
        return errorResponse("invalid_request", {
          message: `Aucune intégration associée à « ${manifest.name} ».`,
        });
      }
      await disconnectIntegrationProvider({
        provider: descriptor.id,
        userId: auth.userId,
      });
    }

    if (typeof parsed.isEnabled === "boolean") {
      if (parsed.isEnabled) {
        await installPlugin({
          pluginId: manifest.id,
          userId: auth.userId,
          version: manifest.version,
        });
      }
      await setPluginEnabled({
        isEnabled: parsed.isEnabled,
        pluginId: manifest.id,
        userId: auth.userId,
      });
    }

    const snapshot = await buildCodePluginsSnapshot(auth.userId);
    return Response.json(
      {
        accountLabel,
        plugin: snapshot.catalog.find((p) => p.id === manifest.id) ?? null,
        ...snapshot,
      },
      { headers: { "Cache-Control": "no-store" }, status: 200 }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(error),
      });
    }
    if (error instanceof OAuthConnectionRequiredError) {
      return errorResponse("conflict", { message: error.message });
    }
    if (error instanceof UserPluginError) {
      return errorResponse("invalid_request", { message: error.message });
    }
    logError(`PATCH /api/code/plugins/${id}`, error);
    return errorResponse("internal_error");
  }
}

/** Désinstalle un plugin du catalogue ou supprime un plugin personnel. */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await params;
  const kind = new URL(request.url).searchParams.get("kind");

  try {
    await enforceChatRateLimit(request, auth.userId);
    if (kind === "user") {
      const deleted = await deleteUserPlugin(auth.userId, id);
      if (!deleted) {
        return errorResponse("not_found", {
          message: `Plugin personnel introuvable : « ${id} ».`,
        });
      }
    } else {
      await uninstallPlugin({ pluginId: id, userId: auth.userId });
    }
    const snapshot = await buildCodePluginsSnapshot(auth.userId);
    return Response.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
      status: 200,
    });
  } catch (error) {
    logError(`DELETE /api/code/plugins/${id}`, error);
    return errorResponse("internal_error");
  }
}
