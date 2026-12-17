import { errorResponse } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { exporterDonneesQuizzly } from "@/lib/quizzly/rgpd-queries";

export async function GET() {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  try {
    const donnees = await exporterDonneesQuizzly(session.userId);
    const filename = `quizzly-export-${new Date().toISOString().slice(0, 10)}.json`;
    return new Response(JSON.stringify(donnees, null, 2), {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Type": "application/json; charset=utf-8",
      },
      status: 200,
    });
  } catch (error) {
    console.error("GET /api/quizzly/rgpd/export", error);
    return errorResponse("database_error");
  }
}
