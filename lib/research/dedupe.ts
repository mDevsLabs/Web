import { createHash } from "node:crypto";
import type { CandidateSource } from "./types";

/**
 * Normalisation d'URL et déduplication des sources Deep Research (DR-3).
 */

export function normalizeSourceUrl(
  raw: string | null | undefined
): string | null {
  if (!raw?.trim()) {
    return null;
  }
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    parsed.hash = "";
    // Retire les paramètres de suivi courants.
    for (const key of [
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "utm_term",
      "utm_content",
      "fbclid",
      "gclid",
    ]) {
      parsed.searchParams.delete(key);
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, "") || "/";
    parsed.pathname = cleanPath;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function hashCandidateSource(source: CandidateSource): string {
  const normUrl = normalizeSourceUrl(source.url);
  const basis = normUrl
    ? `${source.isPersonal ? "p" : "w"}:${normUrl}`
    : `${source.originKind}:${source.title.trim().toLowerCase()}:${source.snippet.slice(0, 180).trim().toLowerCase()}`;
  return createHash("sha256").update(basis).digest("hex");
}

export function dedupeCandidateSources(
  sources: readonly CandidateSource[]
): Array<CandidateSource & { contentHash: string }> {
  const byHash = new Map<string, CandidateSource & { contentHash: string }>();
  for (const src of sources) {
    const contentHash = hashCandidateSource(src);
    const existing = byHash.get(contentHash);
    if (!existing) {
      byHash.set(contentHash, {
        ...src,
        contentHash,
        url: normalizeSourceUrl(src.url) ?? src.url,
      });
      continue;
    }
    // Conserve la version avec le plus de contenu lu.
    const existingLen = (existing.contentExcerpt ?? existing.snippet).length;
    const candidateLen = (src.contentExcerpt ?? src.snippet).length;
    if (src.fetchedOk && (!existing.fetchedOk || candidateLen > existingLen)) {
      byHash.set(contentHash, {
        ...src,
        contentHash,
        url: normalizeSourceUrl(src.url) ?? src.url,
      });
    }
  }
  return [...byHash.values()];
}
