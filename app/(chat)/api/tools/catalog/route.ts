import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { listUnifiedCatalogForUser } from "@/lib/tools-platform/registry";

/**
 * GET /api/tools/catalog — Catalogue unifié mAI Tools 1.0.0.
 * Filtre optionnel par `kind` (native|community|connected|bot|space_readonly),
 * `category` et recherche texte `q`.
 */
export async function GET(request: Request) {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }

  try {
    const url = new URL(request.url);
    const kind = url.searchParams.get("kind")?.trim() || null;
    const category = url.searchParams.get("category")?.trim() || null;
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();

    const all = await listUnifiedCatalogForUser(session.userId);
    const filtered = all.filter((entry) => {
      if (kind && entry.kind !== kind) {
        return false;
      }
      if (category && entry.category !== category) {
        return false;
      }
      if (q) {
        const haystack = [
          entry.name,
          entry.description,
          entry.slug,
          entry.category,
          entry.author,
          ...(entry.manifest.tags ?? []),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) {
          return false;
        }
      }
      return true;
    });

    return Response.json({
      apps: filtered,
      total: filtered.length,
    });
  } catch (error) {
    logError("GET /api/tools/catalog", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger le catalogue mAI Tools.",
    });
  }
}
