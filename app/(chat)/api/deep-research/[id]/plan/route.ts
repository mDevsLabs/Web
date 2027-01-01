import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { modifyResearchPlan } from "@/lib/research/planner";
import { runDeepResearchStep } from "@/lib/research/runner";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const planPatchSchema = z.object({
  action: z.enum(["add", "remove", "retry"]),
  angleId: z.string().uuid().optional(),
  queries: z.array(z.string().min(1).max(180)).max(3).optional(),
  question: z.string().max(400).optional(),
  title: z.string().max(140).optional(),
});

/**
 * PATCH /api/deep-research/[id]/plan — Modification en direct du plan
 * (ajouter, retirer ou relancer un angle) avec historique persisté.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) return refused;
  const session = await requireUser();
  if (!session) return unauthorizedResponse();
  const { id } = await params;

  const bodyResult = await readBoundedJsonBody(
    request,
    BODY_LIMITS.RICH_CONTENT,
    {
      fallbackOnInvalidJson: null,
    }
  );
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const parsed = planPatchSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const outcome = await modifyResearchPlan({
    action: parsed.data.action,
    angleId: parsed.data.angleId,
    jobId: id,
    queries: parsed.data.queries,
    question: parsed.data.question,
    title: parsed.data.title,
    userId: session.userId,
  });
  if (!outcome.ok) {
    return errorResponse("invalid_request", {
      message: outcome.error ?? "Modification refusée.",
    });
  }

  if (parsed.data.action === "add" || parsed.data.action === "retry") {
    void runDeepResearchStep({ jobId: id }).catch(() => {});
  }

  return Response.json({ ok: true, planVersion: outcome.planVersion });
}
