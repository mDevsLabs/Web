import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import trendingSuggestions from "@/lib/search/trending-suggestions.json";
import type { TrendItem } from "@/lib/search/trends";
import { getDynamicTrends } from "@/lib/search/trends.server";

/**
 * GET /api/mai-search/trends — tendances actualisées dynamiquement pour
 * l'accueil de mAI Search, avec repli garanti sur le catalogue éditorial.
 */
export async function GET(request: Request) {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }

  try {
    const { searchParams } = new URL(request.url);
    const forceRefresh = searchParams.get("refresh") === "1";
    const result = await getDynamicTrends({ forceRefresh });
    return NextResponse.json(result, {
      headers: {
        "Cache-Control": forceRefresh
          ? "no-store"
          : "private, max-age=300, stale-while-revalidate=600",
      },
    });
  } catch (error) {
    console.error("[mAI-Search-Trends] Repli catalogue statique:", error);
    return NextResponse.json({
      items: trendingSuggestions.items as TrendItem[],
      source: "curated",
      updatedAt: trendingSuggestions.updatedAt,
    });
  }
}
