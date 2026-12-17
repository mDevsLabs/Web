import { z } from "zod";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import { submitCommunityAppForPublication } from "@/lib/tools-platform/community-store";

const publishSchema = z.object({
  visibility: z.enum(["private", "unlisted", "public"]),
});

/**
 * POST /api/apps/[id]/publish — Change la visibilité :
 * - `private` : personnelle ;
 * - `unlisted` : génère un `shareToken` de partage ;
 * - `public` : soumet l'application à la file de revue admin (`pending_review`).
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
  const { id } = await params;

  try {
    const json = await request.json();
    const parsed = publishSchema.safeParse(json);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    const updated = await submitCommunityAppForPublication({
      appId: id,
      ownerUserId: session.userId,
      visibility: parsed.data.visibility,
    });
    if (!updated) {
      return errorResponse("not_found", {
        message: "Application introuvable.",
      });
    }
    return Response.json({ app: updated });
  } catch (error) {
    logError("POST /api/apps/[id]/publish", error);
    return errorResponse("internal_error", {
      message: "Impossible de mettre à jour la publication.",
    });
  }
}
