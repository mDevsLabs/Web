import "server-only";

import type { SearchResponse } from "./types";

// ─────────────────────────────────────────────
// Cache mémoire court (TTL = 5 minutes)
// ─────────────────────────────────────────────
interface CacheEntry {
  arxivTruncated: boolean;
  expiresAt: number;
  fetchedCount: number;
  githubTruncated: boolean;
  response: SearchResponse;
}

export interface WantedSearchSources {
  arxiv: boolean;
  github: boolean;
  images: boolean;
  news: boolean;
  videos: boolean;
  web: boolean;
}

const SEARCH_CACHE = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 min

export function clearMaiSearchCache(): void {
  SEARCH_CACHE.clear();
}

function sliceSearchResponseToCount(
  entry: CacheEntry,
  requestedCount: number,
  wanted: WantedSearchSources
): SearchResponse {
  const webResults = entry.response.results.slice(0, requestedCount);
  const newsLimited = entry.response.news.slice(0, requestedCount);
  const imagesLimited = entry.response.images.slice(0, requestedCount);
  const videosLimited = entry.response.videos.slice(0, requestedCount);
  const githubHits = wanted.github
    ? entry.response.github.slice(0, requestedCount)
    : [];
  const arxivHits = wanted.arxiv
    ? entry.response.arxiv.slice(0, requestedCount)
    : [];

  const dedicatedCap = Math.min(requestedCount, 30);
  const githubTruncated =
    githubHits.length < dedicatedCap ||
    (requestedCount >= 30 && entry.githubTruncated);
  const arxivTruncated =
    arxivHits.length < dedicatedCap ||
    (requestedCount >= 30 && entry.arxivTruncated);

  const truncated =
    (wanted.web && webResults.length < requestedCount) ||
    (wanted.news && newsLimited.length < requestedCount) ||
    (wanted.images && imagesLimited.length < requestedCount) ||
    (wanted.videos && videosLimited.length < requestedCount) ||
    (wanted.github && githubTruncated) ||
    (wanted.arxiv && arxivTruncated);

  return {
    ...entry.response,
    arxiv: arxivHits,
    cached: true,
    github: githubHits,
    images: imagesLimited,
    news: newsLimited,
    results: webResults,
    success:
      webResults.length > 0 ||
      imagesLimited.length > 0 ||
      newsLimited.length > 0 ||
      videosLimited.length > 0 ||
      githubHits.length > 0 ||
      arxivHits.length > 0,
    truncated,
    videos: videosLimited,
  };
}

export function getFromCache(
  key: string,
  requestedCount: number,
  wanted: WantedSearchSources
): SearchResponse | null {
  const entry = SEARCH_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    SEARCH_CACHE.delete(key);
    return null;
  }
  // I-05 : une entrée mise en cache pour un volume plus petit (ex. 26 dans un
  // seau de 50) ne doit jamais sous-livrer une requête demandant 50 résultats.
  if (entry.fetchedCount < requestedCount) {
    return null;
  }
  return sliceSearchResponseToCount(entry, requestedCount, wanted);
}

export function setInCache(
  key: string,
  response: SearchResponse,
  meta: {
    arxivTruncated: boolean;
    fetchedCount: number;
    githubTruncated: boolean;
  }
) {
  // Limiter la taille du cache à 200 entrées max
  if (SEARCH_CACHE.size > 200) {
    const oldestKey = SEARCH_CACHE.keys().next().value;
    if (oldestKey) SEARCH_CACHE.delete(oldestKey);
  }
  SEARCH_CACHE.set(key, {
    arxivTruncated: meta.arxivTruncated,
    expiresAt: Date.now() + CACHE_TTL_MS,
    fetchedCount: meta.fetchedCount,
    githubTruncated: meta.githubTruncated,
    response,
  });
}
