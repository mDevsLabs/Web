import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { getDb } from "@/lib/db/queries/connection";
import { maiApp } from "@/lib/db/schema";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import {
  getCommunityAppWithVersions,
  publishNewCommunityAppVersion,
} from "@/lib/tools-platform/community-store";
import { appManifestSchema } from "@/lib/tools-platform/manifest";

const patchVersionSchema = z.object({
  changelog: z.string().max(1000).optional(),
  manifest: appManifestSchema,
});

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const { id } = await params;
  try {
    const data = await getCommunityAppWithVersions({
      appId: id,
      userId: session.userId,
    });
    if (!data) {
      return errorResponse("not_found", {
        message: "Application introuvable.",
      });
    }
    return Response.json(data);
  } catch (error) {
    logError("GET /api/apps/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de lire l'application.",
    });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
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
    const parsed = patchVersionSchema.safeParse(json);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    const updated = await publishNewCommunityAppVersion({
      appId: id,
      changelog: parsed.data.changelog,
      manifest: parsed.data.manifest,
      ownerUserId: session.userId,
    });
    if (!updated) {
      return errorResponse("not_found", {
        message: "Application introuvable ou non autorisée.",
      });
    }
    return Response.json(updated);
  } catch (error) {
    logError("PATCH /api/apps/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de publier cette nouvelle version.",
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
  const { id } = await params;
  try {
    const db = getDb();
    const deleted = await db
      .delete(maiApp)
      .where(and(eq(maiApp.id, id), eq(maiApp.ownerUserId, session.userId)))
      .returning({ id: maiApp.id });
    if (deleted.length === 0) {
      return errorResponse("not_found", {
        message: "Application introuvable.",
      });
    }
    return Response.json({ deleted: true });
  } catch (error) {
    logError("DELETE /api/apps/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de supprimer l'application.",
    });
  }
}
