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
import { maiAppInstallation } from "@/lib/db/schema";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import { installCommunityAppForUser } from "@/lib/tools-platform/community-store";

const installSchema = z.object({
  secretToken: z.string().max(4000).optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(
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
      BODY_LIMITS.STANDARD_CRUD,
      {
        fallbackOnInvalidJson: {},
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const parsed = installSchema.safeParse(json);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    const installation = await installCommunityAppForUser({
      appId: id,
      secretToken: parsed.data.secretToken,
      settings: parsed.data.settings,
      userId: session.userId,
    });
    if (!installation) {
      return errorResponse("not_found", {
        message: "Application introuvable ou non publiée.",
      });
    }
    return Response.json({ installation }, { status: 201 });
  } catch (error) {
    logError("POST /api/apps/[id]/install", error);
    return errorResponse("internal_error", {
      message:
        error instanceof Error
          ? error.message
          : "Impossible d'installer cette application.",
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
    await db
      .delete(maiAppInstallation)
      .where(
        and(
          eq(maiAppInstallation.userId, session.userId),
          eq(maiAppInstallation.appKey, `community:${id}`)
        )
      );
    return Response.json({ uninstalled: true });
  } catch (error) {
    logError("DELETE /api/apps/[id]/install", error);
    return errorResponse("internal_error", {
      message: "Impossible de désinstaller cette application.",
    });
  }
}
