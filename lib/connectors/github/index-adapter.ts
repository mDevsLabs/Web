import "server-only";

import { safeFetchText } from "@/lib/web/safe-fetch";
import type {
  ConnectorIndexAdapter,
  IndexableConnectorItem,
} from "../index/types";

/**
 * Adaptateur d'indexation incrémentale GitHub (GH-4) :
 * - Indexe les métadonnées des dépôts, issues, pull requests, releases et README ;
 * - N'indexe JAMAIS l'intégralité du code source (coût/quotas) : la recherche
 *   de code passe à la demande par l'API GitHub (`searchGithubCode`).
 */

const GH_HEADERS = (token: string) => ({
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${token}`,
  "User-Agent": "mAI-Web/1.0",
  "X-GitHub-Api-Version": "2022-11-28",
});

async function ghGetJson<T>(url: string, token: string): Promise<T | null> {
  const res = await safeFetchText(url, {
    allowedProtocols: ["https:"],
    headers: GH_HEADERS(token),
    maxBytes: 1_000_000,
    maxRedirects: 0,
    method: "GET",
    timeoutMs: 12_000,
    tokenOriginAllowlist: ["https://api.github.com"],
  });
  if (!res.ok) return null;
  try {
    return JSON.parse(res.text) as T;
  } catch {
    return null;
  }
}

async function fetchReadmeExcerpt(
  fullName: string,
  token: string
): Promise<string> {
  const res = await safeFetchText(
    `https://api.github.com/repos/${fullName}/readme`,
    {
      allowedProtocols: ["https:"],
      headers: {
        ...GH_HEADERS(token),
        Accept: "application/vnd.github.raw+json",
      },
      maxBytes: 32_000,
      maxRedirects: 0,
      method: "GET",
      timeoutMs: 8000,
      tokenOriginAllowlist: ["https://api.github.com"],
    }
  );
  if (!res.ok) return "";
  return res.text.slice(0, 3500);
}

async function collectGitHubItems(params: {
  accessToken: string;
  maxItems: number;
  since?: string;
}): Promise<{
  cursor: Record<string, unknown>;
  hasMore: boolean;
  items: IndexableConnectorItem[];
}> {
  const items: IndexableConnectorItem[] = [];
  const repos = await ghGetJson<Record<string, unknown>[]>(
    "https://api.github.com/user/repos?sort=updated&per_page=15",
    params.accessToken
  );
  if (!Array.isArray(repos)) {
    return {
      cursor: { since: params.since ?? new Date().toISOString() },
      hasMore: false,
      items: [],
    };
  }

  for (const repo of repos) {
    if (items.length >= params.maxItems) break;
    const fullName = String(repo.full_name ?? "");
    if (!fullName || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(fullName)) {
      continue;
    }
    const readme = await fetchReadmeExcerpt(fullName, params.accessToken);
    items.push({
      excerpt: [String(repo.description ?? ""), readme]
        .filter(Boolean)
        .join("\n\n"),
      externalId: `repo:${String(repo.id ?? fullName)}`,
      itemType: "repository",
      metadata: {
        defaultBranch: repo.default_branch ?? "main",
        language: repo.language ?? null,
        private: Boolean(repo.private),
        repository: fullName,
      },
      provider: "github",
      service: "github",
      sourceUpdatedAt:
        typeof repo.updated_at === "string" ? new Date(repo.updated_at) : null,
      title: fullName,
      url: typeof repo.html_url === "string" ? repo.html_url : null,
    });

    if (items.length >= params.maxItems) break;
    const sinceQuery = params.since
      ? `&since=${encodeURIComponent(params.since)}`
      : "";
    const issues = await ghGetJson<Record<string, unknown>[]>(
      `https://api.github.com/repos/${fullName}/issues?state=all&sort=updated&per_page=8${sinceQuery}`,
      params.accessToken
    );
    for (const issue of Array.isArray(issues) ? issues : []) {
      if (items.length >= params.maxItems) break;
      const isPr = Boolean(issue.pull_request);
      items.push({
        excerpt: String(issue.body ?? "").slice(0, 2000),
        externalId: `${isPr ? "pr" : "issue"}:${fullName}#${String(issue.number ?? "")}`,
        itemType: isPr ? "pull_request" : "issue",
        metadata: {
          number: issue.number,
          repository: fullName,
          state: issue.state,
        },
        provider: "github",
        service: "github",
        sourceUpdatedAt:
          typeof issue.updated_at === "string"
            ? new Date(issue.updated_at)
            : null,
        title: `${fullName}#${String(issue.number ?? "")} ${String(issue.title ?? "")}`,
        url: typeof issue.html_url === "string" ? issue.html_url : null,
      });
    }

    if (items.length >= params.maxItems) break;
    const releases = await ghGetJson<Record<string, unknown>[]>(
      `https://api.github.com/repos/${fullName}/releases?per_page=3`,
      params.accessToken
    );
    for (const rel of Array.isArray(releases) ? releases : []) {
      if (items.length >= params.maxItems) break;
      items.push({
        excerpt: String(rel.body ?? "").slice(0, 2000),
        externalId: `release:${fullName}@${String(rel.tag_name ?? rel.id ?? "")}`,
        itemType: "release",
        metadata: { repository: fullName, tagName: rel.tag_name },
        provider: "github",
        service: "github",
        sourceUpdatedAt:
          typeof rel.published_at === "string"
            ? new Date(rel.published_at)
            : null,
        title: `${fullName} ${String(rel.name ?? rel.tag_name ?? "release")}`,
        url: typeof rel.html_url === "string" ? rel.html_url : null,
      });
    }
  }

  return {
    cursor: { since: new Date().toISOString() },
    hasMore: false,
    items,
  };
}

export const githubIndexAdapter: ConnectorIndexAdapter = {
  fetchDelta: ({ accessToken, cursor, maxItems }) =>
    collectGitHubItems({
      accessToken,
      maxItems,
      since: typeof cursor.since === "string" ? cursor.since : undefined,
    }),
  fetchInitial: ({ accessToken, maxItems }) =>
    collectGitHubItems({ accessToken, maxItems }),
  provider: "github",
  services: ["github"],
};
