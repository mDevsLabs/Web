import "server-only";

import { searchConnectorIndex } from "@/lib/connectors/index/store";
import { isConnectorEnabled } from "@/lib/features/connector-research-flags";
import { wrapUntrustedContent } from "@/lib/security/untrusted-content";
import type { CandidateSource, DeepResearchOriginKind } from "../types";

/**
 * Collecteur Deep Research sur les connecteurs personnels (DR-4) :
 * - Interroge strictement l'index isolé sur `userId` canonique ;
 * - Chaque hit conserve son `originKind` réel (`github`, `google`, `notion`,
 *   `vercel`) et `isPersonal: true` (jamais mélangé anonymement aux sources web).
 */

function originKindForProvider(provider: string): DeepResearchOriginKind {
  if (
    provider === "github" ||
    provider === "google" ||
    provider === "notion" ||
    provider === "vercel"
  ) {
    return provider;
  }
  return "custom_plugin";
}

export async function collectConnectorSources(params: {
  connectorIds: readonly string[];
  limit?: number;
  query: string;
  userId: string;
}): Promise<CandidateSource[]> {
  const allowed = params.connectorIds.filter((id) => isConnectorEnabled(id));
  if (allowed.length === 0 || !params.userId) {
    return [];
  }

  const hits = await searchConnectorIndex({
    limit: Math.min(Math.max(params.limit ?? 10, 1), 25),
    providers: allowed,
    query: params.query,
    userId: params.userId,
  }).catch(() => []);

  return hits.map((hit) => ({
    contentExcerpt: hit.excerpt
      ? wrapUntrustedContent(hit.excerpt, 3500)
      : null,
    fetchedOk: true,
    isPersonal: true,
    originKind: originKindForProvider(hit.provider),
    publishedAt: hit.sourceUpdatedAt ?? hit.indexedAt,
    snippet: hit.excerpt.slice(0, 320),
    title: hit.title,
    url: hit.url,
  }));
}
