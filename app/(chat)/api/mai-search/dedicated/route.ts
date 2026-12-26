import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { requireUser } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { getUserPreferences } from "@/lib/db/queries/users";
import { searchArxivDedicated } from "@/lib/search/arxiv";
import {
  DEFAULT_ARXIV_FILTERS,
  DEFAULT_GITHUB_FILTERS,
  dedicatedSearchFiltersSchema,
} from "@/lib/search/dedicated-sources";
import { searchGithubDedicated } from "@/lib/search/github";
import {
  MAI_SEARCH_RESULT_COUNT_MAX,
  normalizeMaiSearchSources,
  resolveMaiSearchResultCount,
} from "@/lib/search/sources";

export const maxDuration = 15;

// Rafraîchissement d'UNE catégorie dédiée.
//
// La recherche initiale renvoie déjà les résultats par défaut de GitHub et
// d'arXiv. Cette route ne sert qu'à changer les FILTRES d'un onglet sans
// relancer tout le moteur : elle ne réécrit pas l'historique (la recherche
// d'origine l'a déjà fait) et ne touche à aucune autre source.

const bodySchema = z.object({
  count: z.number().int().min(1).max(MAI_SEARCH_RESULT_COUNT_MAX).optional(),
  filters: dedicatedSearchFiltersSchema.optional(),
  query: z.string().min(1).max(500),
  source: z.enum(["arxiv", "github"]),
});

export async function POST(request: Request) {
  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.RICH_CONTENT,
      {
        fallbackOnInvalidJson: {},
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const body = bodyResult.data;
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Requête de recherche invalide." },
        { status: 400 }
      );
    }
    const { count, filters, query, source } = parsed.data;
    const trimmed = query.trim();
    if (!trimmed) {
      return NextResponse.json(
        { error: "Veuillez fournir une requête de recherche." },
        { status: 400 }
      );
    }
    if (filters && filters.source !== source) {
      return NextResponse.json(
        { error: "Les filtres ne correspondent pas à la source demandée." },
        { status: 400 }
      );
    }

    const session = await requireUser();
    if (!session) {
      return NextResponse.json(
        { error: "Authentification requise." },
        { status: 401 }
      );
    }
    const preferences = await getUserPreferences(session.userId).catch(
      () => null
    );
    const allowed = normalizeMaiSearchSources(preferences?.searchSources);
    if (!allowed.includes(source)) {
      return NextResponse.json(
        {
          error:
            "Cette source est désactivée dans vos paramètres de recherche.",
        },
        { status: 403 }
      );
    }

    const tierResult = await resolveEffectiveUserTier(session.user);
    if (!tierResult.ok) {
      return tierResult.response;
    }

    const effectiveCount = resolveMaiSearchResultCount({
      preferred: preferences?.searchResultCount ?? null,
      requested: count,
      tier: tierResult.tier,
    });

    const result =
      source === "github"
        ? await searchGithubDedicated(
            trimmed,
            filters?.source === "github"
              ? filters.filters
              : DEFAULT_GITHUB_FILTERS,
            effectiveCount
          )
        : await searchArxivDedicated(
            trimmed,
            filters?.source === "arxiv"
              ? filters.filters
              : DEFAULT_ARXIV_FILTERS,
            effectiveCount
          );

    return NextResponse.json({
      ...(result.error ? { error: result.error } : {}),
      requestedCount: effectiveCount,
      results: result.hits,
      source,
      truncated: result.truncated,
    });
  } catch (error: any) {
    console.error("[mAI-Search-Dedicated] Erreur:", error);
    return NextResponse.json(
      { error: "Une erreur est survenue lors de la recherche." },
      { status: 500 }
    );
  }
}
