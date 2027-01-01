import { unstable_rethrow } from "next/navigation";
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
} from "@/lib/db/queries";
import {
  buildCatalogEntries,
  getPluginManifest,
  indexInstallationsByCanonicalId,
} from "@/lib/plugins/core/catalog";
import { getCachedPluginManifests } from "@/lib/plugins/core/catalog-cache";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const installPluginSchema = z.object({
  pluginId: z.string().min(1).max(64),
});

export async function GET() {
  const user = await getMaiUser();
  if (!user) {
    return errorResponse("auth_required");
  }
  const userId = user.id || user.email;

  try {
    const [installations, manifests] = await Promise.all([
      getPluginInstallationsByUserId({ userId }),
      getCachedPluginManifests(),
    ]);
    const byId = indexInstallationsByCanonicalId(
      installations.map((i) => ({
        isEnabled: i.isEnabled,
        pluginId: i.pluginId,
        version: i.version,
      }))
    );
    const plugins = manifests.map((manifest) => {
      const installation = byId.get(manifest.id);
      return {
        ...manifest,
        enabled: installation?.isEnabled ?? false,
        installed: Boolean(installation),
        installedVersion: installation ? manifest.version : null,
        updateAvailable: false,
      };
    });
    return Response.json(
      { plugins },
      {
        headers: {
          "Cache-Control": "private, max-age=120, stale-while-revalidate=300",
        },
      }
    );
  } catch (error) {
    unstable_rethrow(error);
    logError("GET /api/plugins", error);
    return errorResponse("internal_error");
  }
}

export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const user = await getMaiUser();
  if (!user) {
    return errorResponse("auth_required");
  }
  const userId = user.id || user.email;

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
    const parsed = installPluginSchema.parse(json);

    const manifest = getPluginManifest(parsed.pluginId);
    if (!manifest) {
      return errorResponse("not_found", {
        message: `Plugin introuvable : « ${parsed.pluginId} ».`,
      });
    }

    await installPlugin({
      pluginId: manifest.id,
      userId,
      version: manifest.version,
    });

    const installations = await getPluginInstallationsByUserId({ userId });
    const plugins = buildCatalogEntries(
      installations.map((i) => ({
        isEnabled: i.isEnabled,
        pluginId: i.pluginId,
        version: i.version,
      }))
    );
    return Response.json({
      plugin: plugins.find((p) => p.id === manifest.id) ?? null,
      plugins,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(error),
      });
    }
    logError("POST /api/plugins", error);
    return errorResponse("internal_error");
  }
}
