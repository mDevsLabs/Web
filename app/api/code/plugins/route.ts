import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { enforceChatRateLimit } from "@/lib/chat/auth";
import { requireCodeBearerUser } from "@/lib/code/auth-bearer";
import { buildCodePluginsSnapshot } from "@/lib/code/plugins";
import { installPlugin } from "@/lib/db/queries";
import { getPluginManifest } from "@/lib/plugins/core/catalog";

const installBodySchema = z.object({
  pluginId: z.string().min(1).max(64),
});

/**
 * Catalogue complet des plugins (`lib/plugins`) et état personnel pour mAI Code.
 */
export async function GET(request: Request) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const snapshot = await buildCodePluginsSnapshot(auth.userId);
    return Response.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
      status: 200,
    });
  } catch (error) {
    logError("GET /api/code/plugins", error);
    return errorResponse("internal_error");
  }
}

/** Installe et active un plugin du catalogue officiel pour le compte mAI. */
export async function POST(request: Request) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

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
    const parsed = installBodySchema.parse(json);

    const manifest = getPluginManifest(parsed.pluginId);
    if (!manifest) {
      return errorResponse("not_found", {
        message: `Plugin introuvable : « ${parsed.pluginId} ».`,
      });
    }

    await installPlugin({
      pluginId: manifest.id,
      userId: auth.userId,
      version: manifest.version,
    });

    const snapshot = await buildCodePluginsSnapshot(auth.userId);
    return Response.json(
      {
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
    logError("POST /api/code/plugins", error);
    return errorResponse("internal_error");
  }
}
