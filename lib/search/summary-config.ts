import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { isModelAllowedForTier } from "@/lib/ai/registry/tiers";
import { MAI_SEARCH_SUMMARY_MODEL_ID } from "@/lib/search/summary-stream";

/**
 * Extrait les résultats à synthétiser depuis le corps JSON de `/api/mai-search/summary`.
 *
 * Lit `searchResults` en priorité et tolère `sources` pour éviter tout
 * échec silencieux si un appelant transmet l'ancien champ client.
 */
export function extractSummarySearchResults(body: unknown): unknown[] {
  if (!body || typeof body !== "object") {
    return [];
  }
  const record = body as { searchResults?: unknown; sources?: unknown };
  if (Array.isArray(record.searchResults)) {
    return record.searchResults;
  }
  if (Array.isArray(record.sources)) {
    return record.sources;
  }
  return [];
}

/**
 * Résout le modèle utilisé pour les synthèses mAI Search :
 * - priorité au modèle choisi dans les préférences utilisateur s'il est
 *   disponible dans le catalogue et autorisé pour le forfait ;
 * - repli sur `MAI_SEARCH_SUMMARY_MODEL_ID` (`mai-2.5-omni`) ;
 * - repli ultime sur `DEFAULT_CHAT_MODEL`.
 */
export function resolveSummaryModelId(params: {
  catalogue: ReadonlyArray<{
    id: string;
    fournisseur?: string | null;
    isFree?: boolean;
  }>;
  preferredModelId?: string | null;
  tier?: string | null;
}): string {
  const tier = params.tier ?? "free";
  const isUsable = (id: string) => {
    const matched = params.catalogue.find((model) => model.id === id);
    if (params.catalogue.length > 0 && !matched) {
      return false;
    }
    return isModelAllowedForTier(id, tier, {
      fournisseur: matched?.fournisseur,
      isFree: matched?.isFree,
    });
  };

  const preferred = params.preferredModelId?.trim();
  if (preferred && isUsable(preferred)) {
    return preferred;
  }

  if (isUsable(MAI_SEARCH_SUMMARY_MODEL_ID)) {
    return MAI_SEARCH_SUMMARY_MODEL_ID;
  }

  return DEFAULT_CHAT_MODEL;
}
