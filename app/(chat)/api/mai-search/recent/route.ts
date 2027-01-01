import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import {
  clearSearchQueries,
  deleteSearchQuery,
  getSearchHistoryPage,
  getSearchQueryForUser,
  patchSearchQuery,
  SEARCH_HISTORY_PAGE_SIZE,
} from "@/lib/db/queries/search-history";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * GET /api/mai-search/recent — historique du compte connecté.
 *
 * Sans `id` : une page (épinglées d'abord). Avec `id` : la recherche, sa
 * synthèse et sa réflexion, pour les rouvrir sans relancer le modèle.
 * Un visiteur sans session reçoit une liste vide : l'historique est un
 * confort, pas une erreur.
 */
export async function GET(request: Request) {
  try {
    const session = await requireUser();
    if (!session) {
      return NextResponse.json({ queries: [] });
    }
    const url = new URL(request.url);
    const id = url.searchParams.get("id");
    if (id) {
      if (!z.string().uuid().safeParse(id).success) {
        return errorResponse("invalid_request", {
          message: "Identifiant invalide.",
          status: 400,
        });
      }
      const row = await getSearchQueryForUser(id, session.userId);
      if (!row) {
        return errorResponse("not_found", {
          message: "Recherche introuvable.",
          status: 404,
        });
      }
      return NextResponse.json({
        query: {
          createdAt: row.createdAt.toISOString(),
          id: row.id,
          pinned: row.pinned,
          query: row.query,
          reasoning: row.reasoning,
          summary: row.summary,
          summarySources: row.summarySources,
          title: row.title,
          vote: row.vote === "good" || row.vote === "bad" ? row.vote : null,
        },
      });
    }

    const limit = Number(
      url.searchParams.get("limit") ?? SEARCH_HISTORY_PAGE_SIZE
    );
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const page = await getSearchHistoryPage({
      limit: Number.isFinite(limit) ? limit : SEARCH_HISTORY_PAGE_SIZE,
      offset: Number.isFinite(offset) ? offset : 0,
      userId: session.userId,
    });
    return NextResponse.json({
      hasMore: page.hasMore,
      nextOffset: page.hasMore
        ? Math.max(0, Number.isFinite(offset) ? offset : 0) +
          page.queries.length
        : null,
      queries: page.queries.map((query) => ({
        createdAt: query.createdAt.toISOString(),
        hasSummary: query.hasSummary,
        id: query.id,
        pinned: query.pinned,
        query: query.query,
        resultsCount: query.resultsCount,
        title: query.title,
      })),
    });
  } catch (error) {
    console.error("[mAI-Search-Recent] Lecture impossible:", error);
    return NextResponse.json({ hasMore: false, queries: [] });
  }
}

const patchSchema = z
  .object({
    id: z.string().uuid(),
    pinned: z.boolean().optional(),
    title: z.string().max(180).nullable().optional(),
  })
  .refine((value) => value.pinned !== undefined || value.title !== undefined, {
    message: "Rien à modifier.",
  });

/**
 * PATCH /api/mai-search/recent — renomme ou épingle une recherche du compte.
 */
export async function PATCH(request: Request) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) {
    return refused;
  }
  try {
    const session = await requireUser();
    if (!session) {
      return errorResponse("auth_required", {
        message: "Non authentifié.",
        status: 401,
      });
    }
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsed = patchSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Modification d'historique invalide.",
        status: 400,
      });
    }
    const updated = await patchSearchQuery({
      id: parsed.data.id,
      pinned: parsed.data.pinned,
      title: parsed.data.title,
      userId: session.userId,
    });
    if (!updated) {
      return errorResponse("not_found", {
        message: "Recherche introuvable.",
        status: 404,
      });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[mAI-Search-Recent] Modification impossible:", error);
    return errorResponse("internal_error", {
      message: "Impossible de modifier l'historique.",
      status: 500,
    });
  }
}

/**
 * DELETE /api/mai-search/recent — purge l'historique de recherche.
 */
const bodySchema = z.union([
  z.object({ all: z.literal(true) }),
  z.object({ id: z.string().uuid() }),
]);

export async function DELETE(request: Request) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) {
    return refused;
  }
  try {
    const session = await requireUser();
    if (!session) {
      return errorResponse("auth_required", {
        message: "Non authentifié.",
        status: 401,
      });
    }

    const bodyResult2 = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult2.ok) {
      return bodyResult2.response;
    }
    const parsed = bodySchema.safeParse(bodyResult2.data);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: "Requête de suppression invalide.",
        status: 400,
      });
    }

    if ("all" in parsed.data) {
      const removed = await clearSearchQueries(session.userId);
      return NextResponse.json({ removed, success: true });
    }

    const removed = await deleteSearchQuery(parsed.data.id, session.userId);
    return NextResponse.json({ removed, success: true });
  } catch (error) {
    console.error("[mAI-Search-Recent] Erreur:", error);
    return errorResponse("internal_error", {
      message: "Impossible de modifier l'historique.",
      status: 500,
    });
  }
}
