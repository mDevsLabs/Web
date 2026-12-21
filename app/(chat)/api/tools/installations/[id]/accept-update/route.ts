import { and, eq } from "drizzle-orm";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { dbReady } from "@/lib/db/queries/connection";
import { maiAppInstallation } from "@/lib/db/schema";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * POST /api/tools/installations/[id]/accept-update
 * Re-consentement explicite de l'utilisateur lors d'une mise à jour d'un
 * plugin personnalisé élargissant ses permissions (`pendingUpdateVersion`).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) return refused;
  const session = await requireUser();
  if (!session) return unauthorizedResponse();

  const { id } = await params;
  try {
    const db = await dbReady();
    const [existing] = await db
      .select()
      .from(maiAppInstallation)
      .where(
        and(
          eq(maiAppInstallation.id, id),
          eq(maiAppInstallation.userId, session.userId)
        )
      )
      .limit(1);

    if (!existing) {
      return errorResponse("not_found", {
        message: "Installation introuvable.",
      });
    }
    if (!existing.pendingUpdateVersion) {
      return Response.json({
        installedVersion: existing.installedVersion,
        ok: true,
        updated: false,
      });
    }

    const [updated] = await db
      .update(maiAppInstallation)
      .set({
        installedVersion: existing.pendingUpdateVersion,
        pendingUpdateVersion: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(maiAppInstallation.id, existing.id),
          eq(maiAppInstallation.userId, session.userId)
        )
      )
      .returning();

    return Response.json({
      installedVersion:
        updated?.installedVersion ?? existing.pendingUpdateVersion,
      ok: true,
      updated: true,
    });
  } catch (error) {
    logError("POST /api/tools/installations/[id]/accept-update", error);
    return errorResponse("internal_error", {
      message: "Impossible d'appliquer la mise à jour.",
    });
  }
}
