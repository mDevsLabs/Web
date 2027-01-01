import "server-only";

import trendingSuggestions from "./trending-suggestions.json";
import {
  TREND_CATEGORY_LABELS,
  type TrendCategoryKey,
  type TrendItem,
} from "./trends";
import { fetchGoogleNews } from "./you/sources";

const CACHE_TTL_MS = 10 * 60 * 1000;
const MIN_REFRESH_GAP_MS = 5 * 1000;

const CATEGORY_NEWS_QUERIES: Record<TrendCategoryKey, string> = {
  actualites: "actualité France Europe économie",
  creation: "cinéma culture design création numérique",
  productivite: "outils travail productivité numérique organisation",
  science: "science espace recherche climat découvertes",
  tech: "intelligence artificielle logiciel open source tech",
};

type TrendsCache = {
  fetchedAt: number;
  items: TrendItem[];
  source: "live" | "curated";
  updatedAt: string;
};

let cachedTrends: TrendsCache | null = null;
let inflightRefresh: Promise<TrendsCache> | null = null;

function cleanHeadline(raw: string): string {
  // Les titres Google News finissent souvent par « - Nom du média ».
  const trimmed = raw.replace(/\s+[-–|]\s+[^-–|]{2,48}$/, "").trim();
  const base = trimmed.length >= 10 ? trimmed : raw.trim();
  return base.length > 64 ? `${base.slice(0, 61).trimEnd()}…` : base;
}

function buildLiveItemsForCategory(
  category: TrendCategoryKey,
  hits: Awaited<ReturnType<typeof fetchGoogleNews>>
): TrendItem[] {
  const seenTitles = new Set<string>();
  const results: TrendItem[] = [];

  for (const hit of hits) {
    const title = cleanHeadline(hit.title);
    const key = title.toLocaleLowerCase();
    if (!title || title.length < 8 || seenTitles.has(key)) {
      continue;
    }
    seenTitles.add(key);

    const sourceLabel = hit.source?.trim();
    const description = sourceLabel
      ? `Actualité ${TREND_CATEGORY_LABELS[category].toLowerCase()} repérée via ${sourceLabel}.`
      : hit.snippet?.trim() ||
        `Sujet d'actualité dans ${TREND_CATEGORY_LABELS[category]}.`;

    results.push({
      badge: results.length === 0 ? "À la une" : "Tendance",
      category,
      description:
        description.length > 130
          ? `${description.slice(0, 127).trimEnd()}…`
          : description,
      id: `live-${category}-${results.length + 1}`,
      query: title,
      title,
    });

    if (results.length >= 3) {
      break;
    }
  }

  return results;
}

async function refreshDynamicTrends(): Promise<TrendsCache> {
  const curated = trendingSuggestions.items as TrendItem[];
  const categories = Object.keys(CATEGORY_NEWS_QUERIES) as TrendCategoryKey[];

  const settled = await Promise.allSettled(
    categories.map(async (cat) => {
      const hits = await fetchGoogleNews(CATEGORY_NEWS_QUERIES[cat], 8, "fr");
      return buildLiveItemsForCategory(cat, hits);
    })
  );

  const liveItems: TrendItem[] = [];
  for (const entry of settled) {
    if (entry.status === "fulfilled") {
      liveItems.push(...entry.value);
    }
  }

  if (liveItems.length === 0) {
    const fallback: TrendsCache = {
      fetchedAt: Date.now(),
      items: curated,
      source: "curated",
      updatedAt: trendingSuggestions.updatedAt,
    };
    cachedTrends = fallback;
    return fallback;
  }

  const seenQueries = new Set(
    liveItems.map((item) => item.query.trim().toLocaleLowerCase())
  );
  const merged: TrendItem[] = [...liveItems];
  for (const item of curated) {
    const key = item.query.trim().toLocaleLowerCase();
    if (seenQueries.has(key)) {
      continue;
    }
    seenQueries.add(key);
    merged.push(item);
  }

  const next: TrendsCache = {
    fetchedAt: Date.now(),
    items: merged,
    source: "live",
    updatedAt: new Date().toISOString().slice(0, 10),
  };
  cachedTrends = next;
  return next;
}

/**
 * Retourne les tendances à jour pour l'accueil mAI Search, en combinant
 * actualités fraîches par catégorie et catalogue éditorial de secours.
 */
export async function getDynamicTrends(options?: {
  forceRefresh?: boolean;
}): Promise<{
  items: TrendItem[];
  source: "live" | "curated";
  updatedAt: string;
}> {
  const now = Date.now();
  const cached = cachedTrends;
  const cacheFresh = cached !== null && now - cached.fetchedAt < CACHE_TTL_MS;
  const withinRefreshCooldown =
    cached !== null && now - cached.fetchedAt < MIN_REFRESH_GAP_MS;

  if (
    cached &&
    ((cacheFresh && !options?.forceRefresh) || withinRefreshCooldown)
  ) {
    return {
      items: cached.items,
      source: cached.source,
      updatedAt: cached.updatedAt,
    };
  }

  if (!inflightRefresh) {
    inflightRefresh = refreshDynamicTrends().finally(() => {
      inflightRefresh = null;
    });
  }

  const resolved = await inflightRefresh;
  return {
    items: resolved.items,
    source: resolved.source,
    updatedAt: resolved.updatedAt,
  };
}
