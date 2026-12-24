import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { streamMayTurn } from "@/lib/may/runtime";
import { getMayChat, listMayMessagesPaginated } from "@/lib/may/thread";

export const maxDuration = 120;

const safeHttpUrlSchema = z
  .string()
  .url()
  .max(2000)
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "Seules les URL HTTP(S) sont autorisées.");

const postMessageSchema = z.object({
  attachments: z
    .array(
      z.object({
        contentType: z.string().max(120).optional(),
        name: z.string().max(240).optional(),
        url: safeHttpUrlSchema,
      })
    )
    .max(10)
    .optional(),
  replyTo: z
    .object({
      messageId: z.string().min(1).max(120),
    })
    .optional(),
  text: z.string().max(20_000).optional(),
  voiceMode: z.boolean().optional(),
});

/**
 * GET /api/may/messages?cursor=&direction=before|after&limit=
 * Pagination par curseur du fil unique May.
 */
export async function GET(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: true, request });
  if (!access.allowed) {
    return access.response;
  }

  const { userId } = access.context;
  const { searchParams } = new URL(request.url);
  const cursor = searchParams.get("cursor");
  const direction =
    searchParams.get("direction") === "after" ? "after" : "before";
  const limitRaw = Number(searchParams.get("limit") ?? 40);
  const limit = Number.isFinite(limitRaw)
    ? Math.min(Math.max(Math.floor(limitRaw), 1), 100)
    : 40;

  try {
    const chatRow = await getMayChat(userId);
    if (!chatRow) {
      return Response.json({ hasMore: false, messages: [], nextCursor: null });
    }
    const page = await listMayMessagesPaginated({
      chatId: chatRow.id,
      cursor,
      direction,
      limit,
      userId,
    });
    return Response.json(page, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("GET /api/may/messages", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger les messages du fil May.",
    });
  }
}

/**
 * POST /api/may/messages
 * Envoie un message utilisateur dans le fil unique May et streame la réponse.
 */
export async function POST(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: false, request });
  if (!access.allowed) {
    return access.response;
  }

  const { email, tier, userId } = access.context;

  try {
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
    const raw = bodyResult.data;
    const parsed = postMessageSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Le contenu du message est invalide.",
      });
    }

    return await streamMayTurn({
      abortSignal: request.signal,
      attachments: parsed.data.attachments,
      email,
      replyTo: parsed.data.replyTo ?? null,
      text: parsed.data.text,
      tier,
      userId,
      voiceMode: parsed.data.voiceMode === true,
    });
  } catch (error) {
    logError("POST /api/may/messages", error);
    return errorResponse("internal_error", {
      message: "May n'a pas pu répondre pour le moment.",
    });
  }
}
