import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { dbReady } from "@/lib/db/queries/connection";
import { mayMessageFeedback, message } from "@/lib/db/schema";
import { requireMayAccess } from "@/lib/may/access";
import {
  MAY_FEEDBACK_RATINGS,
  MAY_FEEDBACK_REASONS,
  type MayFeedbackRating,
  type MayFeedbackView,
} from "@/lib/may/contracts";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";
import { getMayChat } from "@/lib/may/thread";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const feedbackSchema = z.object({
  comment: z.string().trim().max(1000).optional().nullable(),
  rating: z.enum(MAY_FEEDBACK_RATINGS),
  reasons: z.array(z.string().trim().min(1).max(40)).max(5).optional(),
});

function sanitizeReasons(
  rating: MayFeedbackRating,
  raw: string[] | undefined
): string[] {
  if (!raw || raw.length === 0) return [];
  const allowed = new Set(MAY_FEEDBACK_REASONS[rating].map((r) => r.id));
  return [...new Set(raw.filter((id) => allowed.has(id)))].slice(0, 5);
}

/**
 * POST /api/may/messages/:id/feedback
 * Enregistre ou met à jour le vote (good/bad), les motifs rapides et le
 * commentaire optionnel de l'utilisateur sur une réponse de May.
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
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const raw = bodyResult.data;
    const parsed = feedbackSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Avis invalide (rating attendu : good ou bad).",
      });
    }

    const chatRow = await getMayChat(userId);
    if (!chatRow) {
      return errorResponse("not_found", { message: "Fil May introuvable." });
    }

    const db = await dbReady();
    const [target] = await db
      .select({ id: message.id, role: message.role })
      .from(message)
      .where(and(eq(message.id, id), eq(message.chatId, chatRow.id)))
      .limit(1);

    if (!target) {
      return errorResponse("not_found", { message: "Message introuvable." });
    }
    if (target.role !== "assistant") {
      return errorResponse("invalid_request", {
        message: "Seules les réponses de May peuvent être évaluées.",
      });
    }

    const now = new Date();
    const reasons = sanitizeReasons(parsed.data.rating, parsed.data.reasons);
    const comment = parsed.data.comment?.trim() || null;

    await db
      .insert(mayMessageFeedback)
      .values({
        chatId: chatRow.id,
        comment,
        createdAt: now,
        messageId: id,
        rating: parsed.data.rating,
        reasons,
        updatedAt: now,
        userId,
      })
      .onConflictDoUpdate({
        set: {
          comment,
          rating: parsed.data.rating,
          reasons,
          updatedAt: now,
        },
        target: [mayMessageFeedback.userId, mayMessageFeedback.messageId],
      });

    const feedback: MayFeedbackView = {
      comment,
      rating: parsed.data.rating,
      reasons,
      updatedAt: now.toISOString(),
    };

    await publishMayRealtimeEvent(userId, {
      payload: { feedback, messageId: id },
      type: "feedback_updated",
    });

    return Response.json({ feedback, messageId: id });
  } catch (error) {
    logError("POST /api/may/messages/[id]/feedback", error);
    return errorResponse("internal_error", {
      message: "Impossible d'enregistrer votre avis.",
    });
  }
}

/**
 * DELETE /api/may/messages/:id/feedback
 * Retire l'avis de l'utilisateur sur une réponse de May.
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
    const db = await dbReady();
    await db
      .delete(mayMessageFeedback)
      .where(
        and(
          eq(mayMessageFeedback.userId, userId),
          eq(mayMessageFeedback.messageId, id)
        )
      );

    await publishMayRealtimeEvent(userId, {
      payload: { feedback: null, messageId: id },
      type: "feedback_updated",
    });

    return Response.json({ feedback: null, messageId: id });
  } catch (error) {
    logError("DELETE /api/may/messages/[id]/feedback", error);
    return errorResponse("internal_error", {
      message: "Impossible de retirer votre avis.",
    });
  }
}
