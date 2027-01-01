import { connection } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { getMaiUser } from "@/lib/auth/session";
import { getAgentTemplates } from "@/lib/db/queries";

export async function GET() {
  await connection();
  // SEC-40 : garde d'authentification explicite dans le handler.
  const user = await getMaiUser();
  if (!user) {
    return errorResponse("auth_required", { message: "Non authentifié." });
  }
  try {
    const templates = await getAgentTemplates();
    return Response.json(templates, {
      headers: {
        "Cache-Control": "private, max-age=300, stale-while-revalidate=600",
      },
    });
  } catch (error) {
    logError("Erreur chargement templates agents", error);
    return errorResponse("internal_error", {
      message: "Erreur lors du chargement des templates.",
    });
  }
}
