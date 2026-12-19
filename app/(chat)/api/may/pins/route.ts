import { and, desc, eq } from "drizzle-orm";
import { errorResponse, logError } from "@/lib/api/error-response";
import { dbReady } from "@/lib/db/queries/connection";
import { mayMessagePin, message } from "@/lib/db/schema";
import { requireMayAccess } from "@/lib/may/access";
import { extractSearchTextFromParts } from "@/lib/may/contracts";
import { getMayChat } from "@/lib/may/thread";

/**
 * GET /api/may/pins — Liste des messages épinglés et favoris du fil May.
 */
export async function GET(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) return access.response;

  const { userId } = access.context;
  const { searchParams } = new URL(request.url);
  const kind = searchParams.get("kind");

  try {
    const chatRow = await getMayChat(userId);
    if (!chatRow) {
      return Response.json({ items: [] });
    }

    const db = await dbReady();
    const conditions = [
      eq(mayMessagePin.userId, userId),
      eq(mayMessagePin.chatId, chatRow.id),
    ];
    if (kind === "pin" || kind === "favorite") {
      conditions.push(eq(mayMessagePin.kind, kind));
    }

    const rows = await db
      .select({
        createdAt: mayMessagePin.createdAt,
        id: mayMessagePin.id,
        kind: mayMessagePin.kind,
        messageCreatedAt: message.createdAt,
        messageId: mayMessagePin.messageId,
        parts: message.parts,
        role: message.role,
      })
      .from(mayMessagePin)
      .innerJoin(message, eq(message.id, mayMessagePin.messageId))
      .where(and(...conditions))
      .orderBy(desc(mayMessagePin.createdAt))
      .limit(200);

    return Response.json({
      items: rows.map((row) => ({
        createdAt: row.createdAt.toISOString(),
        excerpt: extractSearchTextFromParts(row.parts).slice(0, 220),
        id: row.id,
        kind: row.kind,
        messageCreatedAt: row.messageCreatedAt.toISOString(),
        messageId: row.messageId,
        role: row.role,
      })),
    });
  } catch (error) {
    logError("GET /api/may/pins", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger vos épingles et favoris.",
    });
  }
}
