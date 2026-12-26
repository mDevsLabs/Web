import "server-only";

import { fetchReadableWebPage } from "@/lib/may/runtime-web";
import { executeMaiSearch } from "@/lib/search/you-client";
import type { CandidateSource } from "../types";

/**
 * Collecteur Web Deep Research (DR-3) : réutilise `executeMaiSearch` et
 * `fetchReadableWebPage` (SSRF DNS-pinned, borné à 500 Ko, encadré
 * `[DONNÉE NON FIABLE]`).
 */
export async function collectWebSourcesForQueries(params: {
  maxParallel?: number;
  maxToRead?: number;
  onQueryStart?: (query: string) => void | Promise<void>;
  onSourceRead?: (source: CandidateSource) => void | Promise<void>;
  onSourceVisiting?: (hit: {
    originKind: "web" | "wikipedia" | "arxiv";
    title: string;
    url: string;
  }) => void | Promise<void>;
  queries: readonly string[];
}): Promise<{ queriesExecuted: number; sources: CandidateSource[] }> {
  const uniqueQueries = [
    ...new Set(params.queries.map((q) => q.trim()).filter(Boolean)),
  ].slice(0, 4);
  const rawHits: Array<{
    originKind: "web" | "wikipedia" | "arxiv";
    publishedAt: string | null;
    snippet: string;
    title: string;
    url: string;
  }> = [];

  for (const query of uniqueQueries) {
    await params.onQueryStart?.(query);
    const res = await executeMaiSearch({
      count: 6,
      lang: "fr",
      query,
      type: "web",
    }).catch(() => null);
    for (const hit of res?.results ?? []) {
      if (!hit.url) continue;
      let originKind: "web" | "wikipedia" | "arxiv" = "web";
      try {
        const host = new URL(hit.url).hostname.toLowerCase();
        if (host.includes("wikipedia.org")) originKind = "wikipedia";
        else if (host.includes("arxiv.org")) originKind = "arxiv";
      } catch {
        continue;
      }
      rawHits.push({
        originKind,
        publishedAt:
          typeof (hit as { age?: string }).age === "string"
            ? ((hit as { age?: string }).age ?? null)
            : null,
        snippet: (hit.snippet ?? "").slice(0, 400),
        title: (hit.title ?? hit.url).slice(0, 220),
        url: hit.url,
      });
    }
  }

  const seenUrls = new Set<string>();
  const uniqueHits = rawHits.filter((h) => {
    if (seenUrls.has(h.url)) return false;
    seenUrls.add(h.url);
    return true;
  });

  const toRead = uniqueHits.slice(
    0,
    Math.min(Math.max(params.maxToRead ?? 4, 1), 8)
  );
  const parallel = Math.min(Math.max(params.maxParallel ?? 3, 1), 4);
  const results: CandidateSource[] = [];

  for (let i = 0; i < toRead.length; i += parallel) {
    const batch = toRead.slice(i, i + parallel);
    const read = await Promise.all(
      batch.map(async (hit) => {
        await params.onSourceVisiting?.({
          originKind: hit.originKind,
          title: hit.title,
          url: hit.url,
        });
        const page = await fetchReadableWebPage(hit.url).catch(() => ({
          error: "Lecture impossible",
          ok: false as const,
        }));
        const candidate: CandidateSource = page.ok
          ? {
              contentExcerpt: page.content,
              fetchedOk: true,
              isPersonal: false,
              originKind: hit.originKind,
              publishedAt: hit.publishedAt,
              snippet: hit.snippet,
              title: hit.title,
              url: page.finalUrl || hit.url,
            }
          : {
              contentExcerpt: null,
              fetchedOk: false,
              isPersonal: false,
              originKind: hit.originKind,
              publishedAt: hit.publishedAt,
              snippet: hit.snippet,
              title: hit.title,
              url: hit.url,
            };
        await params.onSourceRead?.(candidate);
        return candidate;
      })
    );
    results.push(...read);
  }

  return { queriesExecuted: uniqueQueries.length, sources: results };
}
