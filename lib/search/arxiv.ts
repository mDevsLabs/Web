import "server-only";

import { parseArxivAtom } from "./arxiv-parse";
import { readCapped } from "./bounded-http";
import type {
  ArxivSearchFilters,
  DedicatedSearchResult,
  SearchDedicatedHit,
} from "./dedicated-sources";
import { buildFaviconUrl } from "./favicon";
import { cleanSearchSnippet } from "./text";

// arXiv — catégorie « Sciences » de mAI Search.
//
// L'API publique ne demande aucune clé, mais elle demande de la retenue :
// arXiv recommande un appel toutes les trois secondes. Une recherche ne fait
// donc qu'UN appel, les résultats sont mis en cache cinq minutes, et le
// nombre de résultats est borné. Le parseur Atom est partagé avec le plugin
// arXiv (`lib/search/arxiv-parse.ts`) pour que les deux surfaces affichent la
// même chose.

const ARXIV_API = "https://export.arxiv.org/api/query";
const ARXIV_TIMEOUT_MS = 5000;
const ARXIV_MAX_BYTES = 2_000_000;
const ARXIV_CACHE_TTL_MS = 5 * 60 * 1000;
const ARXIV_CACHE_MAX = 80;
const ARXIV_MAX_RESULTS = 50;

const ARXIV_USER_AGENT = "mAI-Search/1.0 (https://m-ai.fr; contact@m-ai.fr)";

// arXiv demande environ trois secondes entre deux requêtes. Le cache absorbe
// les répétitions, mais deux recherches DISTINCTES lancées coup sur coup
// partiraient sinon ensemble. La file sérialise les appels de cette instance
// et espace les départs ; elle ne retarde jamais un appel isolé.
const ARXIV_MIN_INTERVAL_MS = 3000;
let lastArxivCallAt = 0;
let arxivQueue: Promise<unknown> = Promise.resolve();

function scheduleArxiv<T>(task: () => Promise<T>): Promise<T> {
  const run = arxivQueue.then(async () => {
    const waitMs = Math.max(
      0,
      lastArxivCallAt + ARXIV_MIN_INTERVAL_MS - Date.now()
    );
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    lastArxivCallAt = Date.now();
    return task();
  });
  arxivQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

type CacheEntry = { expiresAt: number; value: DedicatedSearchResult };
const CACHE = new Map<string, CacheEntry>();

/** Exposé pour les tests : le cache ne doit pas rendre les cas dépendants. */
export function clearArxivSearchCache(): void {
  CACHE.clear();
}

function readCache(key: string): DedicatedSearchResult | null {
  const entry = CACHE.get(key);
  if (!entry) {
    return null;
  }
  if (Date.now() > entry.expiresAt) {
    CACHE.delete(key);
    return null;
  }
  return entry.value;
}

function writeCache(key: string, value: DedicatedSearchResult): void {
  if (CACHE.size >= ARXIV_CACHE_MAX) {
    const oldest = CACHE.keys().next().value;
    if (oldest) {
      CACHE.delete(oldest);
    }
  }
  CACHE.set(key, { expiresAt: Date.now() + ARXIV_CACHE_TTL_MS, value });
}

function formatDate(value: string): string | undefined {
  if (!value) {
    return undefined;
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return undefined;
  }
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(date);
}

function formatAuthors(authors: string[]): string {
  if (authors.length === 0) {
    return "";
  }
  const gardes = authors.slice(0, 3);
  return `${gardes.join(", ")}${authors.length > 3 ? " et al." : ""}`;
}

function toHit(entry: {
  authors: string[];
  categories: string[];
  id: string;
  pdfUrl: string;
  published: string;
  summary: string;
  title: string;
  updated: string;
  url: string;
}): SearchDedicatedHit {
  const date = formatDate(entry.updated || entry.published);
  const meta = [
    formatAuthors(entry.authors),
    entry.categories.slice(0, 2).join(", "),
    date ?? "",
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    authors: entry.authors,
    categories: entry.categories,
    favicon_url: buildFaviconUrl("https://arxiv.org"),
    id: `arxiv:${entry.id}`,
    meta,
    origin: "arxiv",
    page_age: entry.updated || entry.published || undefined,
    paperId: entry.id,
    pdfUrl: entry.pdfUrl,
    snippet: cleanSearchSnippet(entry.summary, 400),
    title: entry.title,
    type: "arxiv",
    url: entry.url,
  };
}

/**
 * Convertit une date `YYYY-MM-DD` en borne arXiv `YYYYMMDDHHMM`.
 *
 * arXiv attend une date sans tirets dans le filtre `submittedDate`. La borne
 * de fin est poussée à 23:59 pour inclure la journée entière.
 */
function arxivDateBound(value: string, endOfDay: boolean): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }
  return `${match[1]}${match[2]}${match[3]}${endOfDay ? "2359" : "0000"}`;
}

export async function searchArxiv(
  query: string,
  options: {
    author?: string;
    category?: string;
    limit?: number;
    offset?: number;
    sort?: "lastUpdatedDate" | "relevance" | "submittedDate";
    submitted?: { from?: string; to?: string };
  } = {}
): Promise<DedicatedSearchResult> {
  const recherche = query.trim();
  if (!recherche) {
    return { hits: [], truncated: false };
  }
  const limit = Math.max(
    1,
    Math.min(Math.round(options.limit ?? 10), ARXIV_MAX_RESULTS)
  );
  const offset = Math.max(0, Math.round(options.offset ?? 0));
  const sort = options.sort ?? "relevance";
  const cacheKey = [
    "arxiv",
    sort,
    options.category ?? "",
    options.author ?? "",
    options.submitted?.from ?? "",
    options.submitted?.to ?? "",
    offset,
    limit,
    recherche.toLowerCase(),
  ].join(":");
  const cached = readCache(cacheKey);
  if (cached) {
    return cached;
  }

  const terms = [`all:${recherche}`];
  if (options.category?.trim()) {
    terms.push(`cat:${options.category.trim()}`);
  }
  if (options.author?.trim()) {
    terms.push(`au:"${options.author.trim()}"`);
  }
  if (options.submitted && (options.submitted.from || options.submitted.to)) {
    // Une borne ouverte reste une vraie période : « depuis 2024 » ne doit pas
    // être silencieusement ignoré.
    const from = arxivDateBound(options.submitted.from ?? "1970-01-01", false);
    const to = arxivDateBound(options.submitted.to ?? "9999-12-31", true);
    if (from && to) {
      terms.push(`submittedDate:[${from} TO ${to}]`);
    }
  }

  const url = new URL(ARXIV_API);
  url.searchParams.set("search_query", terms.join(" AND "));
  url.searchParams.set("start", String(offset));
  url.searchParams.set("max_results", String(limit));
  url.searchParams.set("sortBy", sort);
  url.searchParams.set("sortOrder", "descending");

  try {
    const response = await scheduleArxiv(() =>
      fetch(url, {
        headers: {
          Accept: "application/atom+xml, application/xml, text/xml",
          "User-Agent": ARXIV_USER_AGENT,
        },
        signal: AbortSignal.timeout(ARXIV_TIMEOUT_MS),
      })
    );
    if (!response.ok) {
      const result: DedicatedSearchResult = {
        ...(response.status === 429 || response.status === 503
          ? {
              error:
                "arXiv limite temporairement les requêtes. Réessayez dans quelques instants.",
            }
          : {}),
        hits: [],
        truncated: false,
      };
      writeCache(cacheKey, result);
      return result;
    }
    const xml = await readCapped(response, ARXIV_MAX_BYTES);
    if (xml === null) {
      return { hits: [], truncated: false };
    }
    const entries = parseArxivAtom(xml);
    const hits = entries.slice(0, limit).map(toHit);
    const totalMatch = /<opensearch:totalResults[^>]*>(\d+)</i.exec(xml);
    const total = totalMatch
      ? Number.parseInt(totalMatch[1] ?? "0", 10)
      : hits.length;
    const result: DedicatedSearchResult = {
      hits,
      truncated: Number.isFinite(total) ? total > offset + hits.length : false,
    };
    writeCache(cacheKey, result);
    return result;
  } catch {
    return { hits: [], truncated: false };
  }
}

/** Point d'entrée unique de la catégorie Sciences, piloté par les filtres. */
export async function searchArxivDedicated(
  query: string,
  filters: ArxivSearchFilters,
  limit: number
): Promise<DedicatedSearchResult> {
  return searchArxiv(query, {
    author: filters.author,
    category: filters.category,
    limit,
    sort: filters.sort,
    submitted: filters.submitted,
  });
}
