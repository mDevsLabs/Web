import { tool } from "ai";
import { z } from "zod";
import type { PluginDefinition, PluginManifest } from "../../../core/types";
import {
  fetchPublicJson,
  sourceRef,
  truncateText,
} from "../../../shared/public-api";
import manifest from "./index.json";

const BASE = "https://hn.algolia.com/api/v1";
const headers = { Accept: "application/json", "User-Agent": "mAI-Web/1.0" };
const attribution = "Données publiques Hacker News (API Algolia HN).";

function mapHit(hit: Record<string, unknown>) {
  const objectId = String(hit.objectID ?? "");
  return {
    author: hit.author ?? null,
    commentsCount: hit.num_comments ?? 0,
    createdAt: hit.created_at ?? null,
    hnUrl: `https://news.ycombinator.com/item?id=${objectId}`,
    id: objectId,
    points: hit.points ?? 0,
    title: truncateText(hit.title ?? hit.story_title, 200),
    url: hit.url ?? null,
  };
}

export const getHackerNewsFrontPage = tool({
  description: "Liste les articles actuellement à la une sur Hacker News.",
  execute: async ({ limit }) => {
    const url = `${BASE}/search?tags=front_page&hitsPerPage=${limit}`;
    const res = await fetchPublicJson<{
      hits?: Record<string, unknown>[];
    }>(url, headers);
    if (!res.ok) return { error: res.error };
    return {
      attribution,
      source: sourceRef("https://news.ycombinator.com/", "Hacker News — Une"),
      stories: (res.data.hits ?? []).slice(0, limit).map(mapHit),
    };
  },
  inputSchema: z.object({
    limit: z.number().int().min(1).max(20).default(10),
  }),
});

export const searchHackerNews = tool({
  description:
    "Recherche des articles, retours d'expérience ou discussions sur Hacker News.",
  execute: async ({ limit, query, sortByDate }) => {
    const endpoint = sortByDate ? "search_by_date" : "search";
    const url = new URL(`${BASE}/${endpoint}`);
    url.searchParams.set("query", query);
    url.searchParams.set("tags", "story");
    url.searchParams.set("hitsPerPage", String(limit));
    const res = await fetchPublicJson<{
      hits?: Record<string, unknown>[];
    }>(url.href, headers);
    if (!res.ok) return { error: res.error };
    return {
      attribution,
      source: sourceRef(url.href, "Hacker News — recherche"),
      stories: (res.data.hits ?? []).slice(0, limit).map(mapHit),
    };
  },
  inputSchema: z.object({
    limit: z.number().int().min(1).max(20).default(8),
    query: z.string().trim().min(1).max(160),
    sortByDate: z.boolean().default(false),
  }),
});

export const hackernewsPlugin: PluginDefinition = {
  createTools: () => ({
    getHackerNewsFrontPage,
    searchHackerNews,
  }),
  manifest: manifest as PluginManifest,
};
