import { desc, eq } from "drizzle-orm";
import { errorResponse, logError } from "@/lib/api/error-response";
import { dbReady } from "@/lib/db/queries/connection";
import { mayMessageVersion } from "@/lib/db/schema";
import { requireMayAccess } from "@/lib/may/access";
import { extractSearchTextFromParts } from "@/lib/may/contracts";

/**
 * GET /api/may/versions — Anciennes versions de messages édités ou régénérés.
 */
export async function GET() {
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) return access.response;

  const { userId } = access.context;

  try {
    const db = await dbReady();
    const rows = await db
      .select()
      .from(mayMessageVersion)
      .where(eq(mayMessageVersion.userId, userId))
      .orderBy(desc(mayMessageVersion.createdAt))
      .limit(100);

    return Response.json({
      versions: rows.map((row) => ({
        author: row.author,
        createdAt: row.createdAt.toISOString(),
        excerpt: extractSearchTextFromParts(row.parts).slice(0, 240),
        id: row.id,
        messageId: row.messageId,
        parts: row.parts,
        reason: row.reason,
      })),
    });
  } catch (error) {
    logError("GET /api/may/versions", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger l'historique des versions.",
    });
  }
}
