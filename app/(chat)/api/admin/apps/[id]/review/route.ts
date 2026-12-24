import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { isResolvedAdminUser } from "@/lib/auth/admin-policy.server";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import { reviewCommunityApp } from "@/lib/tools-platform/community-store";

const reviewSchema = z.object({
  decision: z.enum(["published", "rejected"]),
  reviewNote: z.string().max(1000).optional(),
});

/**
 * POST /api/admin/apps/[id]/review — Validation ou rejet administratif
 * d'une application de la communauté soumise à publication publique (`pending_review`).
 */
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
  if (
    !(await isResolvedAdminUser({
      email: session.user.email,
      userId: session.userId,
    }))
  ) {
    return errorResponse("access_denied", {
      message: "Droits administrateur requis pour modérer le catalogue.",
      status: 403,
    });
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
    const parsed = reviewSchema.safeParse(json);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    const updated = await reviewCommunityApp({
      appId: id,
      decision: parsed.data.decision,
      reviewNote: parsed.data.reviewNote,
      reviewerUserId: session.userId,
    });
    if (!updated) {
      return errorResponse("not_found", {
        message: "Application introuvable.",
      });
    }
    return Response.json({ app: updated });
  } catch (error) {
    logError("POST /api/admin/apps/[id]/review", error);
    return errorResponse("internal_error", {
      message: "Impossible d'enregistrer la décision de modération.",
    });
  }
}
