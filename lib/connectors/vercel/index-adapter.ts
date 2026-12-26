import "server-only";

import { safeFetchText } from "@/lib/web/safe-fetch";
import type {
  ConnectorIndexAdapter,
  IndexableConnectorItem,
} from "../index/types";

/**
 * Adaptateur d'indexation Vercel (VE-1) :
 * indexe uniquement métadonnées de projets, déploiements récents et domaines.
 * Jamais de variables d'environnement ni de secrets.
 */

async function vGet<T>(url: string, token: string): Promise<T | null> {
  const res = await safeFetchText(url, {
    allowedProtocols: ["https:"],
    headers: { Authorization: `Bearer ${token}` },
    maxBytes: 512_000,
    maxRedirects: 0,
    method: "GET",
    timeoutMs: 12_000,
    tokenOriginAllowlist: ["https://api.vercel.com"],
  });
  if (!res.ok) return null;
  try {
    return JSON.parse(res.text) as T;
  } catch {
    return null;
  }
}

async function syncVercel(params: {
  accessToken: string;
  maxItems: number;
}): Promise<{
  cursor: Record<string, unknown>;
  hasMore: boolean;
  items: IndexableConnectorItem[];
}> {
  const items: IndexableConnectorItem[] = [];
  const projects = await vGet<{ projects?: Record<string, unknown>[] }>(
    "https://api.vercel.com/v9/projects?limit=20",
    params.accessToken
  );
  for (const proj of projects?.projects ?? []) {
    if (items.length >= params.maxItems) break;
    const id = String(proj.id ?? "");
    const name = String(proj.name ?? "projet");
    items.push({
      excerpt: `Projet Vercel · framework ${String(proj.framework ?? "inconnu")}`,
      externalId: `project:${id}`,
      itemType: "vercel_project",
      metadata: { framework: proj.framework ?? null, name },
      provider: "vercel",
      service: "vercel",
      sourceUpdatedAt:
        typeof proj.updatedAt === "number" ? new Date(proj.updatedAt) : null,
      title: name,
      url: "https://vercel.com/dashboard",
    });
  }

  const deployments = await vGet<{
    deployments?: Record<string, unknown>[];
  }>(
    `https://api.vercel.com/v6/deployments?limit=${Math.min(params.maxItems, 25)}`,
    params.accessToken
  );
  for (const dep of deployments?.deployments ?? []) {
    if (items.length >= params.maxItems) break;
    const uid = String(dep.uid ?? dep.id ?? "");
    const meta = dep.meta as
      | { githubCommitMessage?: string; githubCommitRef?: string }
      | undefined;
    items.push({
      excerpt: [
        String(dep.state ?? dep.readyState ?? ""),
        String(dep.target ?? "preview"),
        meta?.githubCommitRef ?? "",
        meta?.githubCommitMessage ?? "",
      ]
        .filter(Boolean)
        .join(" · "),
      externalId: `deployment:${uid}`,
      itemType: "vercel_deployment",
      metadata: {
        state: dep.state ?? dep.readyState ?? null,
        target: dep.target ?? null,
      },
      provider: "vercel",
      service: "vercel",
      sourceUpdatedAt:
        typeof dep.created === "number" ? new Date(dep.created) : null,
      title: `${String(dep.name ?? "déploiement")} (${String(dep.state ?? "")})`,
      url: dep.url ? `https://${String(dep.url)}` : null,
    });
  }

  return {
    cursor: { syncedAt: new Date().toISOString() },
    hasMore: false,
    items,
  };
}

export const vercelIndexAdapter: ConnectorIndexAdapter = {
  fetchDelta: ({ accessToken, maxItems }) =>
    syncVercel({ accessToken, maxItems }),
  fetchInitial: ({ accessToken, maxItems }) =>
    syncVercel({ accessToken, maxItems }),
  provider: "vercel",
  services: ["vercel"],
};
