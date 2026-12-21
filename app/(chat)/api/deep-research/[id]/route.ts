import { and, eq } from "drizzle-orm";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { dbReady } from "@/lib/db/queries/connection";
import { deepResearchJob } from "@/lib/db/schema";
import { runDeepResearchStep } from "@/lib/research/runner";
import { getDeepResearchJobDTO } from "@/lib/research/store";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * GET /api/deep-research/[id] — État complet, plan, sources et progression.
 * Relance proprement si un bail a expiré (survie à la fermeture d'onglet).
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireUser();
  if (!session) return unauthorizedResponse();
  const { id } = await params;

  try {
    const job = await getDeepResearchJobDTO({
      jobId: id,
      userId: session.userId,
    });
    if (!job) {
      return errorResponse("not_found", { message: "Recherche introuvable." });
    }
    if (
      job.status === "queued" ||
      job.status === "planning" ||
      job.status === "researching"
    ) {
      // Déclenchement opportuniste uniquement si le bail est absent/expiré.
      void runDeepResearchStep({ jobId: job.id }).catch(() => {});
    }
    return Response.json({ job });
  } catch (error) {
    logError("GET /api/deep-research/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de lire cette recherche.",
    });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) return refused;
  const session = await requireUser();
  if (!session) return unauthorizedResponse();
  const { id } = await params;

  const db = await dbReady();
  const updated = await db
    .update(deepResearchJob)
    .set({
      cancelRequested: true,
      status: "cancelled",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(deepResearchJob.id, id),
        eq(deepResearchJob.userId, session.userId)
      )
    )
    .returning({ id: deepResearchJob.id });

  if (updated.length === 0) {
    return errorResponse("not_found", { message: "Recherche introuvable." });
  }
  return Response.json({ cancelled: true, ok: true });
}
