import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { dbReady } from "@/lib/db/queries/connection";
import { mayMessagePin, message } from "@/lib/db/schema";
import { requireMayAccess } from "@/lib/may/access";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";
import { getMayChat } from "@/lib/may/thread";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const bodySchema = z.object({
  kind: z.enum(["pin", "favorite"]).default("pin"),
});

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
        fallbackOnInvalidJson: {},
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const raw = bodyResult.data;
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Type d'épingle invalide (pin ou favorite).",
      });
    }

    const chatRow = await getMayChat(userId);
    if (!chatRow) {
      return errorResponse("not_found", { message: "Fil May introuvable." });
    }

    const db = await dbReady();
    const [exists] = await db
      .select({ id: message.id })
      .from(message)
      .where(and(eq(message.id, id), eq(message.chatId, chatRow.id)))
      .limit(1);
    if (!exists) {
      return errorResponse("not_found", { message: "Message introuvable." });
    }

    await db
      .insert(mayMessagePin)
      .values({
        chatId: chatRow.id,
        kind: parsed.data.kind,
        messageId: id,
        userId,
      })
      .onConflictDoNothing();

    await publishMayRealtimeEvent(userId, {
      payload: { active: true, kind: parsed.data.kind, messageId: id },
      type: "pin_updated",
    });

    return Response.json({
      active: true,
      kind: parsed.data.kind,
      messageId: id,
    });
  } catch (error) {
    logError("POST /api/may/messages/[id]/pin", error);
    return errorResponse("internal_error", {
      message: "Impossible d'épingler ce message.",
    });
  }
}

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
    const { searchParams } = new URL(request.url);
    const kindParam = searchParams.get("kind");
    const bodyResult2 = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION,
      {
        fallbackOnInvalidJson: {},
      }
    );
    if (!bodyResult2.ok) {
      return bodyResult2.response;
    }
    const raw = bodyResult2.data;
    const kind =
      kindParam === "favorite" || (raw as { kind?: string }).kind === "favorite"
        ? "favorite"
        : "pin";

    const db = await dbReady();
    await db
      .delete(mayMessagePin)
      .where(
        and(
          eq(mayMessagePin.userId, userId),
          eq(mayMessagePin.messageId, id),
          eq(mayMessagePin.kind, kind)
        )
      );

    await publishMayRealtimeEvent(userId, {
      payload: { active: false, kind, messageId: id },
      type: "pin_updated",
    });

    return Response.json({ active: false, kind, messageId: id });
  } catch (error) {
    logError("DELETE /api/may/messages/[id]/pin", error);
    return errorResponse("internal_error", {
      message: "Impossible de retirer cette épingle.",
    });
  }
}
