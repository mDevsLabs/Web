import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { searchConnectorIndex } from "@/lib/connectors/index/store";

/**
 * GET /api/connectors/index/search — Recherche instantanée dans l'index
 * personnel des connecteurs (`tsvector` + GIN), strictement isolée sur `userId`.
 */
export async function GET(request: Request) {
  const session = await requireUser();
  if (!session) return unauthorizedResponse();

  try {
    const url = new URL(request.url);
    const query = url.searchParams.get("q")?.trim() ?? "";
    if (!query) {
      return Response.json({ hits: [] });
    }
    const providersRaw = url.searchParams.get("providers")?.trim();
    const servicesRaw = url.searchParams.get("services")?.trim();
    const rawLimit = Number(url.searchParams.get("limit") ?? "15");
    const limit = Number.isFinite(rawLimit) ? rawLimit : 15;

    const hits = await searchConnectorIndex({
      limit,
      providers: providersRaw
        ? providersRaw
            .split(",")
            .map((p) => p.trim())
            .filter(Boolean)
        : undefined,
      query,
      services: servicesRaw
        ? servicesRaw
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined,
      userId: session.userId,
    });

    return Response.json({ hits });
  } catch (error) {
    logError("GET /api/connectors/index/search", error);
    return errorResponse("internal_error", {
      message: "La recherche dans vos connecteurs a échoué.",
    });
  }
}
