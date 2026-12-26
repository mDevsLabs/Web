import { and, eq } from "drizzle-orm";
import { REGENERATE_VARIANT_SCHEMA } from "@/lib/ai/regenerate-variant";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { dbReady } from "@/lib/db/queries/connection";
import { message } from "@/lib/db/schema";
import { requireMayAccess } from "@/lib/may/access";
import { markMayCompactionDirty } from "@/lib/may/compaction";
import { streamMayTurn } from "@/lib/may/runtime";
import { getMayChat, saveMayMessageVersion } from "@/lib/may/thread";

export const maxDuration = 120;

/**
 * POST /api/may/messages/:id/regenerate
 * Régénère une réponse de May en place sur le fil unique (aucune branche)
 * tout en archivant l'ancienne version dans `MayMessageVersion`.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
  }

  const { email, tier, userId } = access.context;
  const { id } = await context.params;

  try {
    const bodyResult = await readBoundedJsonBody<{
      regenerateVariant?: unknown;
    }>(request, BODY_LIMITS.RICH_CONTENT, { fallbackOnInvalidJson: {} });
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const body = bodyResult.data;
    const parsedVariant = REGENERATE_VARIANT_SCHEMA.safeParse(
      body?.regenerateVariant
    );
    const regenerateVariant = parsedVariant.success
      ? parsedVariant.data
      : undefined;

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
    if (existing.role !== "assistant") {
      return errorResponse("invalid_request", {
        message: "Seule une réponse de May peut être régénérée.",
      });
    }

    await saveMayMessageVersion({
      author: "may",
      chatId: chatRow.id,
      messageId: existing.id,
      parts: existing.parts,
      reason: "regenerate",
      userId,
    });

    await markMayCompactionDirty({ chatId: chatRow.id });

    return await streamMayTurn({
      abortSignal: request.signal,
      email,
      regenerateMessageId: existing.id,
      regenerateVariant,
      tier,
      userId,
    });
  } catch (error) {
    logError("POST /api/may/messages/[id]/regenerate", error);
    return errorResponse("internal_error", {
      message: "Impossible de régénérer cette réponse pour le moment.",
    });
  }
}
