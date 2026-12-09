import { errorResponse } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import {
  chargerStatistiquesQuizzly,
  resumeQuizzly,
} from "@/lib/quizzly/queries";

/**
 * Charge le profil léger, les agrégats et les succès en un seul appel.
 * Route protégée, privée et non cachable : elle écrit aussi le backfill
 * idempotent des succès déjà satisfaits.
 */
export async function GET() {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  try {
    const resume = await resumeQuizzly(session.userId, session.user);
    const donnees = await chargerStatistiquesQuizzly(session.userId, resume);
    return Response.json(
      { ...donnees, resume },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("GET /api/quizzly/statistiques", error);
    return errorResponse("database_error");
  }
}
