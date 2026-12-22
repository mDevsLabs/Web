import { and, eq } from "drizzle-orm";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { updateMessage } from "@/lib/db/queries/chats";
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
    .returning({
      chatId: deepResearchJob.chatId,
      depth: deepResearchJob.depth,
      documentId: deepResearchJob.documentId,
      id: deepResearchJob.id,
      mode: deepResearchJob.mode,
      progress: deepResearchJob.progress,
      query: deepResearchJob.query,
    });

  if (updated.length === 0) {
    return errorResponse("not_found", { message: "Recherche introuvable." });
  }
  const row = updated[0];
  const assistantMessageId =
    typeof row.progress?.assistantMessageId === "string"
      ? row.progress.assistantMessageId
      : null;
  if (row.chatId && assistantMessageId && row.mode !== "may") {
    await updateMessage({
      chatId: row.chatId,
      id: assistantMessageId,
      parts: [
        {
          data: {
            depth: row.depth,
            documentId: row.documentId ?? null,
            jobId: row.id,
            query: row.query,
            status: "cancelled",
          },
          type: "data-deep-research",
        },
      ] as never,
      userId: session.userId,
    }).catch(() => {});
  }
  return Response.json({ cancelled: true, ok: true });
}
