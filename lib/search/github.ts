import "server-only";

import { readCapped } from "./bounded-http";
import type {
  DedicatedSearchResult,
  GithubSearchFilters,
  SearchDedicatedHit,
} from "./dedicated-sources";
import { buildFaviconUrl } from "./favicon";
import { cleanSearchSnippet, cleanSearchText } from "./text";

// GitHub — catégorie publique de mAI Search.
//
// L'accès est ANONYME par choix : pas de jeton, pas de dépôt privé, pas de
// quota personnel consommé. GitHub applique alors 10 requêtes de recherche par
// minute et 60 requêtes REST par heure à l'adresse IP du serveur. Un cache
// court absorbe les recherches répétées, et une limite atteinte rend une liste
// vide avec un message — jamais une erreur qui emporterait les autres sources.
//
// Les URL sont construites ici, à partir d'un hôte constant : aucun appelant ne
// fournit d'adresse, donc pas de risque SSRF.

const GITHUB_SEARCH_BASE = "https://api.github.com/search";
const GITHUB_TIMEOUT_MS = 4000;
const GITHUB_MAX_BYTES = 2_000_000;
const GITHUB_CACHE_TTL_MS = 5 * 60 * 1000;
const GITHUB_CACHE_MAX = 120;
const GITHUB_MAX_RESULTS = 50;
// GitHub refuse au-delà de 10 recherches par minute et par IP en anonyme.
// Le budget est tenu AVANT l'appel : au lieu de marteler puis d'afficher une
// erreur 403, la catégorie rend un message explicite sans consommer le quota.
const GITHUB_WINDOW_MS = 60_000;
const GITHUB_MAX_PER_WINDOW = 10;
const REQUEST_TIMES: number[] = [];

type CacheEntry = { expiresAt: number; value: DedicatedSearchResult };
const CACHE = new Map<string, CacheEntry>();

function takeGithubSlot(): boolean {
  const now = Date.now();
  while (
    REQUEST_TIMES[0] !== undefined &&
    now - REQUEST_TIMES[0] >= GITHUB_WINDOW_MS
  ) {
    REQUEST_TIMES.shift();
  }
  if (REQUEST_TIMES.length >= GITHUB_MAX_PER_WINDOW) {
    return false;
  }
  REQUEST_TIMES.push(now);
  return true;
}

/** Exposé pour les tests : un cache partagé rendrait les cas dépendants. */
export function clearGithubSearchCache(): void {
  CACHE.clear();
  REQUEST_TIMES.length = 0;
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
  if (CACHE.size >= GITHUB_CACHE_MAX) {
    const oldest = CACHE.keys().next().value;
    if (oldest) {
      CACHE.delete(oldest);
    }
  }
  CACHE.set(key, { expiresAt: Date.now() + GITHUB_CACHE_TTL_MS, value });
}

function formatDate(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) {
    return undefined;
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(date);
}

function formatCount(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value)
    ? new Intl.NumberFormat("fr-FR").format(value)
    : "";
}

function repositoryHit(
  item: Record<string, unknown>
): SearchDedicatedHit | null {
  const fullName = cleanSearchText(String(item.full_name ?? ""));
  const url = String(item.html_url ?? "").trim();
  if (!fullName || !/^https:\/\//i.test(url)) {
    return null;
  }
  const stars =
    typeof item.stargazers_count === "number"
      ? item.stargazers_count
      : undefined;
  const language = typeof item.language === "string" ? item.language : null;
  const date = formatDate(item.pushed_at ?? item.updated_at);
  const meta = [
    stars === undefined ? "" : `${formatCount(stars)} étoiles`,
    language ?? "",
    date ?? "",
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    favicon_url: buildFaviconUrl(url),
    id: `github:repository:${fullName}`,
    kind: "repository",
    language,
    meta,
    origin: "github",
    page_age:
      typeof item.pushed_at === "string"
        ? item.pushed_at
        : typeof item.updated_at === "string"
          ? item.updated_at
          : undefined,
    snippet: cleanSearchSnippet(String(item.description ?? ""), 400),
    stars,
    title: fullName,
    type: "github",
    url,
  };
}

function issueHit(
  item: Record<string, unknown>,
  kind: "issue" | "pullRequest"
): SearchDedicatedHit | null {
  const title = cleanSearchText(String(item.title ?? ""));
  const url = String(item.html_url ?? "").trim();
  if (!title || !/^https:\/\//i.test(url)) {
    return null;
  }
  const repo = item.repository as { full_name?: string } | undefined;
  const repository = typeof repo?.full_name === "string" ? repo.full_name : "";
  const number = typeof item.number === "number" ? item.number : undefined;
  const state = typeof item.state === "string" ? item.state : undefined;
  const comments =
    typeof item.comments === "number" ? item.comments : undefined;
  const date = formatDate(item.updated_at);
  const meta = [
    number === undefined ? "" : `#${number}`,
    state === "open" ? "ouvert" : state === "closed" ? "fermé" : "",
    comments === undefined
      ? ""
      : `${formatCount(comments)} commentaire${comments > 1 ? "s" : ""}`,
    repository,
    date ?? "",
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    favicon_url: buildFaviconUrl(url),
    id: `github:${kind}:${repository}#${number ?? title}`,
    kind,
    meta,
    origin: "github",
    page_age: typeof item.updated_at === "string" ? item.updated_at : undefined,
    snippet: cleanSearchSnippet(String(item.body ?? item.title ?? ""), 400),
    state,
    title: repository ? `${repository} · ${title}` : title,
    type: "github",
    url,
  };
}

function rateLimitMessage(status: number): string | undefined {
  if (status === 403 || status === 429) {
    return "Limite de requêtes GitHub atteinte (10 recherches par minute sans jeton). Réessayez dans quelques instants.";
  }
  return undefined;
}

async function fetchGithub(
  url: URL
): Promise<{ data: Record<string, unknown> | null; error?: string }> {
  if (!takeGithubSlot()) {
    return {
      data: null,
      error:
        "Limite de requêtes GitHub atteinte (10 recherches par minute sans jeton). Réessayez dans quelques instants.",
    };
  }
  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "mAI-Search/1.0",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    });
    if (!response.ok) {
      const limited = rateLimitMessage(response.status);
      return {
        data: null,
        error:
          limited ??
          (response.status >= 500
            ? "GitHub est indisponible pour le moment."
            : undefined),
      };
    }
    const text = await readCapped(response, GITHUB_MAX_BYTES);
    if (text === null) {
      return { data: null };
    }
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object"
      ? { data: parsed as Record<string, unknown> }
      : { data: null };
  } catch {
    return { data: null };
  }
}

function clampLimit(value: number): number {
  return Math.max(1, Math.min(Math.round(value), GITHUB_MAX_RESULTS));
}

/**
 * Recherche de dépôts publics.
 *
 * `language` et `stars:>=` sont des qualifiers GitHub, pas des paramètres :
 * ils font partie de `q` et sont donc validés avant construction.
 */
export async function searchGithubRepositories(
  query: string,
  options: {
    language?: string;
    limit?: number;
    minStars?: number;
    sort?: "relevance" | "stars" | "updated";
  } = {}
): Promise<DedicatedSearchResult> {
  const recherche = query.trim();
  if (!recherche) {
    return { hits: [], truncated: false };
  }
  const limit = clampLimit(options.limit ?? 10);
  const sort = options.sort ?? "relevance";
  const cacheKey = `repositories:${sort}:${options.language ?? ""}:${options.minStars ?? ""}:${limit}:${recherche.toLowerCase()}`;
  const cached = readCache(cacheKey);
  if (cached) {
    return cached;
  }

  const terms = [recherche];
  if (options.language?.trim()) {
    terms.push(`language:${options.language.trim()}`);
  }
  if (options.minStars && options.minStars > 0) {
    terms.push(`stars:>=${Math.floor(options.minStars)}`);
  }
  const url = new URL(`${GITHUB_SEARCH_BASE}/repositories`);
  url.searchParams.set("q", terms.join(" "));
  url.searchParams.set("per_page", String(limit));
  if (sort !== "relevance") {
    url.searchParams.set("sort", sort);
    url.searchParams.set("order", "desc");
  }

  const { data, error } = await fetchGithub(url);
  const rawItems = Array.isArray(data?.items) ? data.items : [];
  const hits = rawItems
    .map((item) =>
      item && typeof item === "object"
        ? repositoryHit(item as Record<string, unknown>)
        : null
    )
    .filter((hit): hit is SearchDedicatedHit => hit !== null)
    .slice(0, limit);
  const total =
    typeof data?.total_count === "number" ? data.total_count : hits.length;
  const result: DedicatedSearchResult = {
    ...(error ? { error } : {}),
    hits,
    truncated: total > hits.length,
  };
  // Une réponse de limite est mise en cache aussi : sans cela, chaque
  // recherche martèlerait GitHub pendant la fenêtre de refus.
  writeCache(cacheKey, result);
  return result;
}

/** Recherche d'issues ou de pull requests publiques. */
export async function searchGithubIssues(
  query: string,
  options: {
    kind: "issue" | "pullRequest";
    limit?: number;
    sort?: "created" | "relevance" | "updated";
    state?: "closed" | "open";
  }
): Promise<DedicatedSearchResult> {
  const recherche = query.trim();
  if (!recherche) {
    return { hits: [], truncated: false };
  }
  const limit = clampLimit(options.limit ?? 10);
  const sort = options.sort ?? "relevance";
  const cacheKey = `issues:${options.kind}:${sort}:${options.state ?? ""}:${limit}:${recherche.toLowerCase()}`;
  const cached = readCache(cacheKey);
  if (cached) {
    return cached;
  }

  const terms = [
    recherche,
    options.kind === "pullRequest" ? "type:pr" : "type:issue",
  ];
  if (options.state) {
    terms.push(`state:${options.state}`);
  }
  const url = new URL(`${GITHUB_SEARCH_BASE}/issues`);
  url.searchParams.set("q", terms.join(" "));
  url.searchParams.set("per_page", String(limit));
  if (sort !== "relevance") {
    url.searchParams.set("sort", sort);
    url.searchParams.set("order", "desc");
  }

  const { data, error } = await fetchGithub(url);
  const rawItems = Array.isArray(data?.items) ? data.items : [];
  const hits = rawItems
    .map((item) =>
      item && typeof item === "object"
        ? issueHit(item as Record<string, unknown>, options.kind)
        : null
    )
    .filter((hit): hit is SearchDedicatedHit => hit !== null)
    .slice(0, limit);
  const total =
    typeof data?.total_count === "number" ? data.total_count : hits.length;
  const result: DedicatedSearchResult = {
    ...(error ? { error } : {}),
    hits,
    truncated: total > hits.length,
  };
  writeCache(cacheKey, result);
  return result;
}

/** Point d'entrée unique de la catégorie GitHub, piloté par les filtres. */
export async function searchGithubDedicated(
  query: string,
  filters: GithubSearchFilters,
  limit: number
): Promise<DedicatedSearchResult> {
  if (filters.kind === "repository") {
    return searchGithubRepositories(query, {
      language: filters.language,
      limit,
      minStars: filters.minStars,
      sort: filters.sort,
    });
  }
  return searchGithubIssues(query, {
    kind: filters.kind,
    limit,
    sort: filters.sort,
    state: filters.state,
  });
}
