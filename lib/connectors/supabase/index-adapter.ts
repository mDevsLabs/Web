import "server-only";

import { safeFetchText } from "@/lib/web/safe-fetch";
import type {
  ConnectorIndexAdapter,
  IndexableConnectorItem,
} from "../index/types";

/**
 * Adaptateur d'indexation Supabase : métadonnées des projets uniquement
 * (référence, nom, région, statut). Aucun secret ni clé d'API n'est lu.
 */

async function syncSupabaseProjects(params: {
  accessToken: string;
  maxItems: number;
}): Promise<{
  cursor: Record<string, unknown>;
  hasMore: boolean;
  items: IndexableConnectorItem[];
}> {
  const res = await safeFetchText("https://api.supabase.com/v1/projects", {
    allowedProtocols: ["https:"],
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${params.accessToken}`,
    },
    maxBytes: 512_000,
    maxRedirects: 0,
    method: "GET",
    timeoutMs: 12_000,
    tokenOriginAllowlist: ["https://api.supabase.com"],
  });
  if (!res.ok) {
    return {
      cursor: { syncedAt: new Date().toISOString() },
      hasMore: false,
      items: [],
    };
  }
  let rows: Record<string, unknown>[] = [];
  try {
    const parsed = JSON.parse(res.text) as unknown;
    rows = Array.isArray(parsed) ? (parsed as Record<string, unknown>[]) : [];
  } catch {
    rows = [];
  }
  const items: IndexableConnectorItem[] = rows
    .slice(0, params.maxItems)
    .flatMap((project) => {
      const ref = String(project.ref ?? project.id ?? "");
      if (!ref) return [];
      const name = String(project.name ?? ref).slice(0, 160);
      const region = String(project.region ?? "");
      const status = String(project.status ?? "");
      return [
        {
          excerpt: `Projet Supabase (${ref}) · ${region} · ${status}`.slice(
            0,
            240
          ),
          externalId: `project:${ref}`,
          itemType: "supabase_project",
          metadata: { region, status },
          provider: "supabase",
          service: "supabase",
          sourceUpdatedAt: null,
          title: name,
          url: `https://supabase.com/dashboard/project/${encodeURIComponent(ref)}`,
        },
      ];
    });
  return {
    cursor: { syncedAt: new Date().toISOString() },
    hasMore: false,
    items,
  };
}

export const supabaseIndexAdapter: ConnectorIndexAdapter = {
  fetchDelta: ({ accessToken, maxItems }) =>
    syncSupabaseProjects({ accessToken, maxItems }),
  fetchInitial: ({ accessToken, maxItems }) =>
    syncSupabaseProjects({ accessToken, maxItems }),
  provider: "supabase",
  services: ["supabase"],
};
