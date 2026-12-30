import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import { createCommunityApp } from "@/lib/tools-platform/community-store";
import { appManifestSchema } from "@/lib/tools-platform/manifest";
import { listUnifiedCatalogForUser } from "@/lib/tools-platform/registry";

const createBodySchema = z.object({
  authorClientSecret: z.string().max(4000).optional(),
  changelog: z.string().max(1000).optional(),
  manifest: appManifestSchema,
  visibility: z.enum(["private", "unlisted", "public"]).optional(),
});

export async function GET() {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  try {
    const apps = await listUnifiedCatalogForUser(session.userId);
    return Response.json({
      apps: apps.filter((a) => a.kind === "community"),
    });
  } catch (error) {
    logError("GET /api/apps", error);
    return errorResponse("internal_error", {
      message: "Impossible de lister les applications communautaires.",
    });
  }
}

export async function POST(request: Request) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) {
    return refused;
  }
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const limited = await enforceApiRateLimit({
    action: "apps_write",
    request,
    userId: session.userId,
  });
  if (limited) {
    return limited;
  }

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const parsed = createBodySchema.safeParse(json);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }

    const result = await createCommunityApp({
      authorClientSecret: parsed.data.authorClientSecret,
      changelog: parsed.data.changelog,
      manifest: parsed.data.manifest,
      ownerUserId: session.userId,
      visibility: parsed.data.visibility,
    });

    return Response.json(result, { status: 201 });
  } catch (error) {
    logError("POST /api/apps", error);
    return errorResponse("internal_error", {
      message:
        error instanceof Error
          ? error.message
          : "Impossible de créer l'application.",
    });
  }
}
