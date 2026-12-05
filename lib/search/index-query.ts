import "server-only";

import { isPaidTier } from "@/lib/auth/plan";
import {
  PAID_ONLY_SOURCES,
  type SearchHit,
  type SearchIndexResponse,
  type SearchSourceKey,
  type SourceSearchContext,
} from "@/lib/search/types";
import { type SearchTerm, toSearchTerms } from "./sources/helpers";
import { SQL_SOURCES } from "./sources/sql-sources";
import { UPSTREAM_SOURCES } from "./sources/upstream-sources";

export { type SearchTerm, toSearchTerms };

const ALL_SOURCES = [...SQL_SOURCES, ...UPSTREAM_SOURCES];

/**
 * Ordre d'affichage. Il suit l'usage plutôt que l'alphabet : ce qu'on cherche
 * en premier est une discussion, ce qu'on cherche en dernier est un fichier
 * Cloud. L'ordre des clés demandées ne change rien — les groupes sont
 * réordonnés ici, pas dans la réponse.
 */
export const SOURCE_ORDER: SearchSourceKey[] = [
  "chat",
  "message",
  "quizzly",
  "blackline",
  "wakies",
  "project",
  "page",
  "doc",
  "coder",
  "skill",
  "command",
  "cli",
  "mcp",
  "bot",
  "memory",
  "planning",
  "run",
  "image",
  "audio",
  "vibe",
  "site",
  "model",
  "stats",
  "plugin",
  "file",
];

export type IndexQuery = {
  limit: number;
  offset: number;
  query: string;
  sources: SearchSourceKey[];
  user: {
    email?: string | null;
    id?: string | null;
    tier?: string | null;
    username?: string | null;
  };
};

/**
 * Cache LRU serveur en mémoire (45 secondes de durée de vie).
 * Évite de répéter les requêtes lourdes lors de frappes rapides ou de relectures.
 */
type SearchCacheEntry = {
  data: SearchIndexResponse;
  expiresAt: number;
};
const searchMemoryCache = new Map<string, SearchCacheEntry>();
const SEARCH_CACHE_TTL_MS = 45_000;
const SEARCH_CACHE_MAX_ENTRIES = 200;

function getCachedSearch(key: string): SearchIndexResponse | null {
  const entry = searchMemoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    searchMemoryCache.delete(key);
    return null;
  }
  return entry.data;
}

function setCachedSearch(key: string, data: SearchIndexResponse): void {
  if (searchMemoryCache.size >= SEARCH_CACHE_MAX_ENTRIES) {
    const oldestKey = searchMemoryCache.keys().next().value;
    if (oldestKey) searchMemoryCache.delete(oldestKey);
  }
  searchMemoryCache.set(key, {
    data,
    expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
  });
}

function withSourceTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timeout")), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

/**
 * Interroge les sources demandées et renvoie une page.
 *
 * `Promise.allSettled` est délibéré : une source qui tombe (table absente sur un
 * environnement non migré, amont indisponible) ne doit pas faire échouer les
 * autres. Les sources en échec sont nommées dans `failed`, pour que la
 * page dise laquelle manque au lieu d'afficher un « aucun résultat » trompeur.
 */
export async function searchIndex(
  input: IndexQuery
): Promise<SearchIndexResponse> {
  const terms = toSearchTerms(input.query);
  const identity = [input.user.id, input.user.email, input.user.username]
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter((value) => value.length > 0);
  const userIds = [...new Set(identity)];

  if (terms.length === 0 || userIds.length === 0) {
    return { counts: {}, failed: [], hits: [], nextOffset: null, total: 0 };
  }

  // Vérification du cache mémoire
  const cacheKey = `${userIds.join(",")}:${input.query.trim().toLowerCase()}:${[...input.sources].sort().join(",")}:${input.limit}:${input.offset}`;
  const cachedResponse = getCachedSearch(cacheKey);
  if (cachedResponse) {
    return cachedResponse;
  }

  const isPaid = isPaidTier(input.user.tier);
  const ctx: SourceSearchContext = {
    isPaid,
    limit: input.limit,
    offset: input.offset,
    user: {
      email: input.user.email ?? null,
      id: input.user.id ?? null,
    },
    userIds,
  };

  // Si aucune source n'est précisée (sources = [] ou non spécifié, scope "all"),
  // interroger l'ensemble des sources autorisées pour le forfait.
  const hasSpecificSources =
    Array.isArray(input.sources) && input.sources.length > 0;
  const requested = hasSpecificSources ? new Set(input.sources) : null;
  const resolvers = ALL_SOURCES.filter(
    (resolver) =>
      (requested === null || requested.has(resolver.key)) &&
      (!PAID_ONLY_SOURCES.includes(resolver.key) || isPaid)
  );

  const settled = await Promise.allSettled(
    resolvers.map((resolver) =>
      withSourceTimeout(resolver.search(ctx, terms), 1500)
    )
  );

  const counts: SearchIndexResponse["counts"] = {};
  const failed: SearchSourceKey[] = [];
  const hits: SearchHit[] = [];
  let total = 0;
  let cappedSources = 0;

  settled.forEach((outcome, position) => {
    const resolver = resolvers[position];
    if (outcome.status === "rejected") {
      failed.push(resolver.key);
      console.error(
        `[mAI] Index de recherche : source « ${resolver.key} » indisponible`,
        outcome.reason instanceof Error
          ? outcome.reason.message
          : outcome.reason
      );
      return;
    }
    const result = outcome.value;
    counts[resolver.key] = result.total;
    total += result.total;
    hits.push(...result.hits);
    if (result.capped) {
      cappedSources += 1;
    }
  });

  const response: SearchIndexResponse = {
    counts,
    failed,
    hits,
    nextOffset: cappedSources > 0 ? input.offset + input.limit : null,
    total,
  };

  setCachedSearch(cacheKey, response);
  return response;
}
