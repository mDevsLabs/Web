import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import {
  getSearchQueryForUser,
  recordSearchQuery,
} from "@/lib/db/queries/search-history";
import { getUserPreferences } from "@/lib/db/queries/users";
import { redactMcpError } from "@/lib/mcp/redaction";
import {
  MAI_SEARCH_LANGUAGES,
  MAI_SEARCH_RESULT_COUNT_MAX,
  MAI_SEARCH_SAFETY_LEVELS,
  MAI_SEARCH_SOURCE_KEYS,
  type MaiSearchSourceKey,
  normalizeMaiSearchSources,
  resolveMaiSearchResultCount,
} from "@/lib/search/sources";
import { cleanSearchSnippet, cleanSearchText } from "@/lib/search/text";
import { executeMaiSearch } from "@/lib/search/you-client";

export const maxDuration = 15;

// Le client peut demander un sous-ensemble de sources, mais il ne peut pas
// EN IMPOSER : c'est la préférence du compte qui fait autorité. Sans cette
// distinction, « désactiver les images » serait contournable en un appel.
//
// `count` est borné par la borne ABSOLUE du produit (200) : le plafond du
// compte, lui, est appliqué plus bas, une fois le forfait connu.
const bodySchema = z.object({
  count: z.number().int().min(1).max(MAI_SEARCH_RESULT_COUNT_MAX).optional(),
  deep: z.boolean().optional(),
  historyId: z.string().uuid().optional(),
  lang: z.enum(MAI_SEARCH_LANGUAGES).optional(),
  query: z.string().min(1).max(500),
  safetyLevel: z.enum(MAI_SEARCH_SAFETY_LEVELS).optional(),
  sources: z.array(z.enum(MAI_SEARCH_SOURCE_KEYS)).min(1).optional(),
  type: z.enum(["images", "web", "all"]).optional(),
});

/**
 * Les sources réellement interrogées.
 *
 * La préférence du compte est un PLAFOND, pas une liste figée : le client
 * propose un sous-ensemble, le serveur l'intersecte avec le plafond.
 *
 * Pourquoi une intersection, et non « la préférence gagne » :
 *
 * - le client ne peut pas Élargir : demander « images » alors que le compte
 *   les a désactivées ne remet pas d'images à l'écran ;
 * - le client peut RÉTRÉCIR : c'est ce qui rend les onglets « Actualités »
 *   ou « Images » possibles. Sans cela, désactiver les images dans les
 *   paramètres rendrait l'onglet « Images » vide — et surtout, un compte
 *   qui les a activées ne pourrait pas demander les images SEULES, alors
 *   que c'est précisément ce que fait l'onglet.
 *
 * `type` reste honoré pour les appelants historiques : c'est lui qui porte
 * le comportement « images seules ».
 */
export function resolveSources(params: {
  preferences: { searchSources?: string[] } | null;
  requested?: string[];
  type?: "all" | "images" | "web";
}): MaiSearchSourceKey[] {
  // Le plafond : ce que le compte a autorisé. La normalisation est faite ici,
  // pas seulement à la lecture : c'est elle qui garantit qu'une source
  // fantôme ne finit jamais dans la requête envoyée au moteur.
  const plafond = params.preferences?.searchSources?.length
    ? normalizeMaiSearchSources(params.preferences.searchSources)
    : [...MAI_SEARCH_SOURCE_KEYS];

  // La demande : ce que l'appelant veut, borné par le plafond.
  let demande: MaiSearchSourceKey[] | null = null;
  if (params.requested?.length) {
    demande = normalizeMaiSearchSources(params.requested);
  } else if (params.type === "images") {
    demande = ["images"];
  } else if (params.type === "web") {
    demande = ["web"];
  }

  if (!demande) {
    return plafond;
  }

  // Intersection. Si la demande ne laisse rien dans le plafond — l'onglet
  // « Images » alors que les images sont désactivées — on rend le PLAFOND
  // plutôt que rien : une recherche qui ne rend aucun lien est un échec
  // silencieux, alors que rendre les sources autorisées reste utile.
  const autorisees = plafond.filter((source) => demande.includes(source));
  return autorisees.length > 0 ? autorisees : plafond;
}

export async function POST(request: Request) {
  try {
    // S-03 : la recherche Web engage les crédits You.com — session vérifiée et
    // limitation de débit `web_search` obligatoires avant tout appel externe.
    const session = await requireUser();
    if (!session) {
      return errorResponse("auth_required", {
        message: "Authentification requise pour effectuer une recherche.",
      });
    }

    const limited = await enforceApiRateLimit({
      action: "web_search",
      request,
      userId: session.userId,
    });
    if (limited) {
      return limited;
    }

    const tierResult = await resolveEffectiveUserTier(session.user);
    if (!tierResult.ok) {
      return tierResult.response;
    }
    const effectiveTier = tierResult.tier;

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
    const { count, deep, historyId, lang, query, safetyLevel, sources, type } =
      parsed.data;
    const trimmedQuery = query.trim();
    if (!trimmedQuery) {
      return NextResponse.json(
        { error: "Veuillez fournir une requête de recherche." },
        { status: 400 }
      );
    }

    // Les préférences du compte font autorité : le client propose, le serveur tranche.
    const preferences = await getUserPreferences(session.userId).catch(
      () => null
    );

    const effectiveSources = resolveSources({
      preferences,
      requested: sources,
      type,
    });
    const effectiveLang = preferences?.searchLanguage ?? lang ?? "fr";
    const effectiveSafety =
      preferences?.searchSafetyLevel ?? safetyLevel ?? "medium";
    const preferredCount = preferences?.searchResultCount ?? 10;

    /**
     * Nombre de résultats effectif, PAR SOURCE.
     *
     * Trois bornes se superposent, la plus stricte gagne : la demande du
     * client, la préférence du compte, et le plafond DU FORFAIT. Un compte
     * gratuit ne peut donc pas obtenir 200 résultats en appelant l'API
     * directement : c'est le serveur qui tranche, jamais l'interface.
     */
    const effectiveCount = resolveMaiSearchResultCount({
      preferred: preferredCount,
      requested: count,
      tier: effectiveTier,
    });

    const debut = Date.now();
    const searchResponse = await executeMaiSearch({
      count: effectiveCount,
      deep: deep === true,
      lang: effectiveLang,
      query: trimmedQuery,
      safetyLevel: effectiveSafety,
      // `sources` fait autorité : `type` n'est plus transmis au moteur,
      // sinon deux paramètres décrivant la même chose pourraient
      // diverger.
      sources: effectiveSources,
    });
    const dureeMs = Date.now() - debut;

    let searchId: string | null = null;

    if (session) {
      // Rouvrir une recherche du compte ne doit pas en créer une deuxième.
      // L'identifiant n'est réutilisé que s'il appartient au compte ET que
      // le texte correspond : un historyId arbitraire ne saute pas l'enregistrement.
      const existing = historyId
        ? await getSearchQueryForUser(historyId, session.userId)
        : null;
      searchId =
        existing && existing.query === trimmedQuery
          ? existing.id
          : await recordSearchQuery({
              query: trimmedQuery,
              resultsCount: searchResponse.results.length,
              userId: session.userId,
            });
    }

    return NextResponse.json({
      cached: searchResponse.cached,
      /**
       * Durée de la recherche, en millisecondes.
       *
       * Ce n'est pas un ornement : c'est le seul moyen, pour l'interface,
       * de distinguer « le moteur a été lent » de « le moteur n'a rien
       * trouvé ». La première invite à réessayer, la seconde invite à
       * reformuler — deux gestes opposés.
       */
      arxiv: (searchResponse.arxiv || []).map((hit) => ({
        ...hit,
        snippet: cleanSearchSnippet(hit.snippet, 400),
        title: cleanSearchText(hit.title),
      })),
      deep: searchResponse.deep ?? false,
      durationMs: dureeMs,
      errors: searchResponse.errors,
      github: (searchResponse.github || []).map((hit) => ({
        ...hit,
        snippet: cleanSearchSnippet(hit.snippet, 400),
        title: cleanSearchText(hit.title),
      })),
      images: searchResponse.images,
      // Dernière passe avant le client : quel que soit le fournisseur, ce qui
      // sort d'ici est du texte plan, décodé et borné. Une source qui
      // échapperait encore du HTML ne peut plus atteindre l'interface.
      news: (searchResponse.news || []).map((hit) => ({
        ...hit,
        snippet: cleanSearchSnippet(hit.snippet, 400),
        source: hit.source ? cleanSearchText(hit.source) : hit.source,
        title: cleanSearchText(hit.title),
      })),
      provider: searchResponse.provider,
      query: searchResponse.query,
      /**
       * Nombre de résultats demandés PAR SOURCE, et nombre réellement
       * obtenu.
       *
       * Quand les deux diffèrent, le moteur n'a pas pu tout servir (délai,
       * moteur saturé, source muette). L'interface le dit alors, plutôt que
       * de laisser croire à une recherche exhaustive.
       */
      requestedCount: effectiveCount,
      results: (searchResponse.results || []).map((hit) => ({
        ...hit,
        snippet: hit.snippet
          ? cleanSearchSnippet(hit.snippet, 400)
          : hit.snippet,
        title: cleanSearchText(hit.title),
      })),
      searchId,
      // Le client s'en sert pour masquer un onglet dont la source est
      // désactivée, au lieu d'afficher « aucun résultat » trompeur.
      sources: effectiveSources,
      success: searchResponse.success,
      truncated: searchResponse.truncated ?? false,
      videos: (searchResponse.videos || []).map((hit) => ({
        ...hit,
        title: cleanSearchText(hit.title),
      })),
      wikiFirst: searchResponse.wikiFirst ?? false,
    });
  } catch (error: unknown) {
    const requestId = randomUUID();
    console.error(
      `[mAI-Search-API] requestId=${requestId} Erreur:`,
      redactMcpError(error)
    );
    return NextResponse.json(
      {
        error: "Une erreur est survenue lors de la recherche.",
        requestId,
      },
      { status: 500 }
    );
  }
}
