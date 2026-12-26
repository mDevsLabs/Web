import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { getMaiUser } from "@/lib/auth/session";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import {
  getCommunityAppByUserPluginId,
  syncAndPublishUserPluginToCommunity,
} from "@/lib/tools-platform/community-store";
import { appUiConfigSchema } from "@/lib/tools-platform/manifest";
import { APP_PERMISSIONS } from "@/lib/tools-platform/permissions";

const publishPluginSchema = z.object({
  category: z.string().trim().min(1).max(64).optional(),
  changelog: z.string().trim().max(1000).optional(),
  permissions: z.array(z.enum(APP_PERMISSIONS)).min(1).optional(),
  slug: z.string().trim().max(96).optional(),
  supportedModes: z
    .array(z.enum(["chat", "agent", "plan"]))
    .min(1)
    .optional(),
  tags: z.array(z.string().trim().max(40)).max(12).optional(),
  ui: appUiConfigSchema.optional(),
  visibility: z.enum(["private", "unlisted", "public"]),
});

/**
 * GET /api/user-plugins/[id]/publish — État de publication communautaire
 * d'un plugin personnel (`UserPlugin` lié à `App`).
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getMaiUser();
  if (!user) {
    return errorResponse("auth_required");
  }
  const { id } = await params;
  try {
    const linked = await getCommunityAppByUserPluginId({
      ownerUserId: user.id || user.email,
      userPluginId: id,
    });
    return Response.json(linked ?? { app: null, manifest: null });
  } catch (error) {
    logError("GET /api/user-plugins/[id]/publish", error);
    return errorResponse("internal_error", {
      message: "Impossible de lire l'état de publication du plugin.",
    });
  }
}

/**
 * POST /api/user-plugins/[id]/publish — Synchronise un plugin personnel
 * (MCP ou OAuth) vers le catalogue communautaire (`App` + `AppVersion`) sans
 * jamais copier de secret privé, puis applique sa visibilité.
 */
export async function POST(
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
    const parsed = publishPluginSchema.safeParse(json);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    const result = await syncAndPublishUserPluginToCommunity({
      category: parsed.data.category,
      changelog: parsed.data.changelog,
      ownerUserId: user.id || user.email,
      permissions: parsed.data.permissions,
      slug: parsed.data.slug,
      supportedModes: parsed.data.supportedModes,
      tags: parsed.data.tags,
      ui: parsed.data.ui,
      userPluginId: id,
      visibility: parsed.data.visibility,
    });
    if (!result) {
      return errorResponse("not_found", { message: "Plugin introuvable." });
    }
    return Response.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(error),
      });
    }
    logError("POST /api/user-plugins/[id]/publish", error);
    return errorResponse("internal_error", {
      message:
        error instanceof Error
          ? error.message
          : "Impossible de publier ce plugin dans la communauté.",
    });
  }
}
