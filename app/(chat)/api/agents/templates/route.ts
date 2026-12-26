import { connection } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { getAgentTemplates } from "@/lib/db/queries";

export async function GET() {
  await connection();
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
