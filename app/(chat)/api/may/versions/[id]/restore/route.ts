import { and, eq } from "drizzle-orm";
import { errorResponse, logError } from "@/lib/api/error-response";
import { dbReady } from "@/lib/db/queries/connection";
import {
  agentRun,
  mayContextSummary,
  mayMessageVersion,
  message,
  toolExecution,
} from "@/lib/db/schema";
import { requireMayAccess } from "@/lib/may/access";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";
import {
  indexMayMessageForSearch,
  saveMayMessageVersion,
} from "@/lib/may/thread";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * POST /api/may/versions/:id/restore — Restaure une ancienne réponse de May
 * dans le fil unique uniquement si aucune action irréversible déjà effectuée
 * n'entre en contradiction avec la restauration.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) return crossOrigin;

  const access = await requireMayAccess();
  if (!access.allowed) return access.response;

  const { userId } = access.context;
  const { id } = await params;

  try {
    const db = await dbReady();
    const [version] = await db
      .select()
      .from(mayMessageVersion)
      .where(
        and(eq(mayMessageVersion.id, id), eq(mayMessageVersion.userId, userId))
      )
      .limit(1);

    if (!version) {
      return errorResponse("not_found", { message: "Version introuvable." });
    }
    if (version.author !== "may") {
      return errorResponse("invalid_request", {
        message: "Seule une ancienne réponse de May peut être restaurée ici.",
      });
    }

    const [currentMessage] = await db
      .select()
      .from(message)
      .where(
        and(
          eq(message.id, version.messageId),
          eq(message.chatId, version.chatId)
        )
      )
      .limit(1);

    if (!currentMessage) {
      return errorResponse("not_found", {
        message: "Le message cible n'existe plus dans le fil.",
      });
    }

    // Refuse la restauration si le tour actuel a déjà exécuté une mutation irréversible
    const completedTools = await db
      .select({ id: toolExecution.id })
      .from(toolExecution)
      .innerJoin(agentRun, eq(toolExecution.runId, agentRun.id))
      .where(
        and(
          eq(agentRun.chatId, version.chatId),
          eq(agentRun.messageId, version.messageId),
          eq(toolExecution.status, "completed")
        )
      )
      .limit(1);

    if (completedTools.length > 0) {
      return errorResponse("conflict", {
        message:
          "Cette réponse ne peut pas être restaurée car une action déjà effectuée par May est rattachée à cet échange.",
      });
    }

    // Sauvegarde de la réponse courante avant restauration
    await saveMayMessageVersion({
      author: "may",
      chatId: version.chatId,
      messageId: version.messageId,
      parts: currentMessage.parts,
      reason: "regenerate",
      userId,
    });

    await db
      .update(message)
      .set({ parts: version.parts })
      .where(eq(message.id, version.messageId));

    await indexMayMessageForSearch({
      chatId: version.chatId,
      createdAt: currentMessage.createdAt,
      messageId: version.messageId,
      parts: version.parts,
      userId,
    });

    await db
      .update(mayContextSummary)
      .set({ recalcStatus: "dirty", updatedAt: new Date() })
      .where(eq(mayContextSummary.chatId, version.chatId))
      .catch(() => {});

    await publishMayRealtimeEvent(userId, {
      payload: { messageId: version.messageId, parts: version.parts },
      type: "message_updated",
    });

    return Response.json({
      messageId: version.messageId,
      parts: version.parts,
      restored: true,
    });
  } catch (error) {
    logError("POST /api/may/versions/[id]/restore", error);
    return errorResponse("internal_error", {
      message: "Impossible de restaurer cette version.",
    });
  }
}
