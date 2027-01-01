import "server-only";

import { safeFetchText } from "@/lib/web/safe-fetch";
import type {
  ConnectorIndexAdapter,
  IndexableConnectorItem,
} from "../index/types";

/**
 * Adaptateur d'indexation Linear : indexe les métadonnées des issues récentes
 * accessibles au compte connecté (identifiant, titre, état, priorité, URL).
 */

async function syncLinearIssues(params: {
  accessToken: string;
  maxItems: number;
}): Promise<{
  cursor: Record<string, unknown>;
  hasMore: boolean;
  items: IndexableConnectorItem[];
}> {
  const first = Math.min(Math.max(params.maxItems, 1), 50);
  const res = await safeFetchText("https://api.linear.app/graphql", {
    allowedProtocols: ["https:"],
    body: JSON.stringify({
      query:
        "query RecentIssues($first: Int!) { issues(first: $first, orderBy: updatedAt) { nodes { id identifier title description priorityLabel updatedAt url state { name } team { key name } } } }",
      variables: { first },
    }),
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${params.accessToken}`,
      "Content-Type": "application/json",
    },
    maxBytes: 512_000,
    maxRedirects: 0,
    method: "POST",
    timeoutMs: 12_000,
    tokenOriginAllowlist: ["https://api.linear.app"],
  });
  if (!res.ok) {
    return {
      cursor: { syncedAt: new Date().toISOString() },
      hasMore: false,
      items: [],
    };
  }
  let nodes: Record<string, unknown>[] = [];
  try {
    const parsed = JSON.parse(res.text) as {
      data?: { issues?: { nodes?: Record<string, unknown>[] } };
    };
    nodes = Array.isArray(parsed.data?.issues?.nodes)
      ? parsed.data.issues.nodes
      : [];
  } catch {
    nodes = [];
  }
  const items: IndexableConnectorItem[] = nodes
    .slice(0, params.maxItems)
    .flatMap((issue) => {
      const id = String(issue.id ?? "");
      if (!id) return [];
      const identifier = String(issue.identifier ?? "");
      const title = String(issue.title ?? "Issue sans titre").slice(0, 180);
      const state = (issue.state as { name?: string } | undefined)?.name ?? "";
      const team =
        (issue.team as { key?: string; name?: string } | undefined)?.key ?? "";
      const priority = String(issue.priorityLabel ?? "");
      const description = String(issue.description ?? "").slice(0, 600);
      return [
        {
          excerpt: [state, priority, description]
            .filter(Boolean)
            .join(" · ")
            .slice(0, 800),
          externalId: `issue:${id}`,
          itemType: "linear_issue",
          metadata: {
            identifier: identifier || null,
            state: state || null,
            team: team || null,
          },
          provider: "linear",
          service: "linear",
          sourceUpdatedAt:
            typeof issue.updatedAt === "string"
              ? new Date(issue.updatedAt)
              : null,
          title: identifier ? `${identifier} ${title}` : title,
          url: typeof issue.url === "string" ? issue.url : "https://linear.app",
        },
      ];
    });
  return {
    cursor: { syncedAt: new Date().toISOString() },
    hasMore: false,
    items,
  };
}

export const linearIndexAdapter: ConnectorIndexAdapter = {
  fetchDelta: ({ accessToken, maxItems }) =>
    syncLinearIssues({ accessToken, maxItems }),
  fetchInitial: ({ accessToken, maxItems }) =>
    syncLinearIssues({ accessToken, maxItems }),
  provider: "linear",
  services: ["linear"],
};
