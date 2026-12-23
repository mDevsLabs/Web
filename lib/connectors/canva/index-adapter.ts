import "server-only";

import { safeFetchText } from "@/lib/web/safe-fetch";
import type {
  ConnectorIndexAdapter,
  IndexableConnectorItem,
} from "../index/types";

/**
 * Adaptateur d'indexation Canva (compatible Canva Free) :
 * indexe uniquement les métadonnées des designs (identifiant, titre, dates,
 * lien d'édition). Aucun fichier binaire ni miniature n'est stocké.
 */

async function syncCanvaDesigns(params: {
  accessToken: string;
  maxItems: number;
}): Promise<{
  cursor: Record<string, unknown>;
  hasMore: boolean;
  items: IndexableConnectorItem[];
}> {
  const res = await safeFetchText(
    "https://api.canva.com/rest/v1/designs?ownership=any",
    {
      allowedProtocols: ["https:"],
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${params.accessToken}`,
      },
      maxBytes: 512_000,
      maxRedirects: 0,
      method: "GET",
      timeoutMs: 12_000,
      tokenOriginAllowlist: ["https://api.canva.com"],
    }
  );
  if (!res.ok) {
    return {
      cursor: { syncedAt: new Date().toISOString() },
      hasMore: false,
      items: [],
    };
  }
  let rows: Record<string, unknown>[] = [];
  try {
    const parsed = JSON.parse(res.text) as {
      items?: Record<string, unknown>[];
    };
    rows = Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    rows = [];
  }
  const items: IndexableConnectorItem[] = rows
    .slice(0, params.maxItems)
    .flatMap((design) => {
      const id = String(design.id ?? "");
      if (!id) return [];
      const title = String(design.title ?? "Design sans titre").slice(0, 160);
      const urls = design.urls as
        | { edit_url?: string; view_url?: string }
        | undefined;
      const pages =
        typeof design.page_count === "number" ? design.page_count : null;
      return [
        {
          excerpt: pages
            ? `Design Canva · ${pages} page${pages > 1 ? "s" : ""}`
            : "Design Canva",
          externalId: `design:${id}`,
          itemType: "canva_design",
          metadata: { pageCount: pages },
          provider: "canva",
          service: "canva",
          sourceUpdatedAt:
            typeof design.updated_at === "number"
              ? new Date(design.updated_at * 1000)
              : null,
          title,
          url: urls?.edit_url ?? urls?.view_url ?? "https://www.canva.com/",
        },
      ];
    });
  return {
    cursor: { syncedAt: new Date().toISOString() },
    hasMore: false,
    items,
  };
}

export const canvaIndexAdapter: ConnectorIndexAdapter = {
  fetchDelta: ({ accessToken, maxItems }) =>
    syncCanvaDesigns({ accessToken, maxItems }),
  fetchInitial: ({ accessToken, maxItems }) =>
    syncCanvaDesigns({ accessToken, maxItems }),
  provider: "canva",
  services: ["canva"],
};
