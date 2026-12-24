import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { dbReady } from "@/lib/db/queries/connection";
import {
  agentRun,
  mayContextSummary,
  mayMessageFeedback,
  mayMessagePin,
  mayMessageReaction,
  mayMessageSearch,
  message,
  toolExecution,
} from "@/lib/db/schema";
import { requireMayAccess } from "@/lib/may/access";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";
import {
  getMayChat,
  indexMayMessageForSearch,
  saveMayMessageVersion,
} from "@/lib/may/thread";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const patchSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Le message ne peut pas être vide.")
    .max(32_000),
});

/**
 * PATCH /api/may/messages/:id — Édition d'un message utilisateur dans le fil unique.
 * Conserve l'ancienne version dans `MayMessageVersion` et marque le résumé
 * de compaction à recalculer si le message en faisait partie.
 */
export async function PATCH(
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
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.RICH_CONTENT
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsed = patchSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }

    const chatRow = await getMayChat(userId);
    if (!chatRow) {
      return errorResponse("not_found", { message: "Fil May introuvable." });
    }

    const db = await dbReady();
    const [existing] = await db
      .select()
      .from(message)
      .where(and(eq(message.id, id), eq(message.chatId, chatRow.id)))
      .limit(1);

    if (!existing) {
      return errorResponse("not_found", { message: "Message introuvable." });
    }
    if (existing.role !== "user") {
      return errorResponse("access_denied", {
        message: "Seuls vos propres messages peuvent être modifiés.",
        status: 403,
      });
    }

    // Archivage de la version précédente
    await saveMayMessageVersion({
      author: "user",
      chatId: chatRow.id,
      messageId: id,
      parts: existing.parts,
      reason: "edit",
      userId,
    });

    const nonTextParts = Array.isArray(existing.parts)
      ? (existing.parts as Array<{ type?: string }>).filter(
          (p) => p && p.type !== "text"
        )
      : [];
    const nextParts = [
      { text: parsed.data.text, type: "text" },
      ...nonTextParts,
    ];

    await db
      .update(message)
      .set({ parts: nextParts })
      .where(and(eq(message.id, id), eq(message.chatId, chatRow.id)));

    await indexMayMessageForSearch({
      chatId: chatRow.id,
      createdAt: existing.createdAt,
      messageId: id,
      parts: nextParts,
      userId,
    });

    // Vérification si des actions irréversibles ont déjà été exécutées sur ce message
    const executedTools = await db
      .select({
        status: toolExecution.status,
        toolId: toolExecution.toolId,
      })
      .from(toolExecution)
      .innerJoin(agentRun, eq(toolExecution.runId, agentRun.id))
      .where(
        and(
          eq(agentRun.chatId, chatRow.id),
          eq(agentRun.messageId, id),
          eq(toolExecution.status, "completed")
        )
      );

    // Marquage de la compaction à recalculer si le message est couvert
    await db
      .update(mayContextSummary)
      .set({ recalcStatus: "dirty", updatedAt: new Date() })
      .where(eq(mayContextSummary.chatId, chatRow.id))
      .catch(() => {});

    await publishMayRealtimeEvent(userId, {
      payload: { messageId: id, parts: nextParts },
      type: "message_updated",
    });

    return Response.json({
      hadExecutedActions: executedTools.length > 0,
      id,
      notice:
        executedTools.length > 0
          ? "Votre message a été mis à jour. Certaines actions déjà effectuées par May lors de cet échange ne peuvent pas être annulées automatiquement."
          : null,
      parts: nextParts,
    });
  } catch (error) {
    logError("PATCH /api/may/messages/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de modifier ce message.",
    });
  }
}

/**
 * DELETE /api/may/messages/:id — Suppression d'un message du fil unique,
 * de ses réactions et épingles, avec signalement des actions déjà effectuées.
 */
export async function DELETE(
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
    const chatRow = await getMayChat(userId);
    if (!chatRow) {
      return errorResponse("not_found", { message: "Fil May introuvable." });
    }

    const db = await dbReady();
    const [existing] = await db
      .select()
      .from(message)
      .where(and(eq(message.id, id), eq(message.chatId, chatRow.id)))
      .limit(1);

    if (!existing) {
      return errorResponse("not_found", { message: "Message introuvable." });
    }

    const executedTools = await db
      .select({
        toolId: toolExecution.toolId,
      })
      .from(toolExecution)
      .innerJoin(agentRun, eq(toolExecution.runId, agentRun.id))
      .where(
        and(
          eq(agentRun.chatId, chatRow.id),
          eq(agentRun.messageId, id),
          eq(toolExecution.status, "completed")
        )
      );

    await db.transaction(async (tx) => {
      await tx
        .delete(mayMessageReaction)
        .where(
          and(
            eq(mayMessageReaction.chatId, chatRow.id),
            eq(mayMessageReaction.messageId, id)
          )
        );
      await tx
        .delete(mayMessageFeedback)
        .where(
          and(
            eq(mayMessageFeedback.chatId, chatRow.id),
            eq(mayMessageFeedback.messageId, id)
          )
        );
      await tx
        .delete(mayMessagePin)
        .where(
          and(
            eq(mayMessagePin.chatId, chatRow.id),
            eq(mayMessagePin.messageId, id)
          )
        );
      await tx
        .delete(mayMessageSearch)
        .where(
          and(
            eq(mayMessageSearch.chatId, chatRow.id),
            eq(mayMessageSearch.messageId, id)
          )
        );
      await tx
        .delete(message)
        .where(and(eq(message.chatId, chatRow.id), eq(message.id, id)));
    });

    await db
      .update(mayContextSummary)
      .set({ recalcStatus: "dirty", updatedAt: new Date() })
      .where(eq(mayContextSummary.chatId, chatRow.id))
      .catch(() => {});

    await publishMayRealtimeEvent(userId, {
      payload: { messageId: id },
      type: "message_deleted",
    });

    return Response.json({
      deleted: true,
      hadExecutedActions: executedTools.length > 0,
      id,
      notice:
        executedTools.length > 0
          ? "Message supprimé. Notez que les actions déjà exécutées par May suite à cet échange restent effectives."
          : null,
    });
  } catch (error) {
    logError("DELETE /api/may/messages/[id]", error);
    return errorResponse("internal_error", {
      message: "Impossible de supprimer ce message.",
    });
  }
}
