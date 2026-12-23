import "server-only";

import { NOTION_API_VERSION } from "@/lib/integrations/providers";
import { safeFetchText } from "@/lib/web/safe-fetch";
import type {
  ConnectorIndexAdapter,
  IndexableConnectorItem,
} from "../index/types";

/**
 * Adaptateur d'indexation Notion (NO-1) :
 * métadonnées + extraits bornés des pages/bases accessibles à la connexion.
 */

const NOTION_BASE = "https://api.notion.com/v1";

function notionTitle(obj: Record<string, unknown>): string {
  const props = obj.properties as Record<string, unknown> | undefined;
  if (props) {
    for (const val of Object.values(props)) {
      const rec = val as {
        title?: Array<{ plain_text?: string }>;
        type?: string;
      };
      if (rec?.type === "title" && Array.isArray(rec.title)) {
        const t = rec.title
          .map((r) => r.plain_text ?? "")
          .join("")
          .trim();
        if (t) return t;
      }
    }
  }
  const titleArr = obj.title as Array<{ plain_text?: string }> | undefined;
  if (Array.isArray(titleArr)) {
    const t = titleArr
      .map((r) => r.plain_text ?? "")
      .join("")
      .trim();
    if (t) return t;
  }
  return "Sans titre";
}

function extractBlockText(results: Record<string, unknown>[]): string {
  const parts: string[] = [];
  for (const block of results) {
    const type = String(block.type ?? "");
    const payload = block[type] as
      | { rich_text?: Array<{ plain_text?: string }> }
      | undefined;
    if (Array.isArray(payload?.rich_text)) {
      const txt = payload.rich_text
        .map((r) => r.plain_text ?? "")
        .join("")
        .trim();
      if (txt) parts.push(txt);
    }
  }
  return parts.join("\n").slice(0, 3000);
}

async function syncNotionPages(params: {
  accessToken: string;
  maxItems: number;
}): Promise<{
  cursor: Record<string, unknown>;
  hasMore: boolean;
  items: IndexableConnectorItem[];
}> {
  const cap = Math.min(params.maxItems, 40);
  const res = await safeFetchText(`${NOTION_BASE}/search`, {
    allowedProtocols: ["https:"],
    body: JSON.stringify({
      page_size: cap,
      sort: { direction: "descending", timestamp: "last_edited_time" },
    }),
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${params.accessToken}`,
      "Content-Type": "application/json",
      "Notion-Version": NOTION_API_VERSION,
    },
    maxBytes: 1_000_000,
    maxRedirects: 0,
    method: "POST",
    timeoutMs: 12_000,
    tokenOriginAllowlist: ["https://api.notion.com"],
  });
  if (!res.ok) {
    return {
      cursor: { syncedAt: new Date().toISOString() },
      hasMore: false,
      items: [],
    };
  }
  const parsed = JSON.parse(res.text) as {
    results?: Record<string, unknown>[];
  };
  const items: IndexableConnectorItem[] = [];
  for (const obj of parsed.results ?? []) {
    const id = String(obj.id ?? "");
    if (!id) continue;
    let excerpt = "";
    if (obj.object === "page") {
      const blockRes = await safeFetchText(
        `${NOTION_BASE}/blocks/${encodeURIComponent(id)}/children?page_size=25`,
        {
          allowedProtocols: ["https:"],
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${params.accessToken}`,
            "Notion-Version": NOTION_API_VERSION,
          },
          maxBytes: 250_000,
          maxRedirects: 0,
          method: "GET",
          timeoutMs: 8000,
          tokenOriginAllowlist: ["https://api.notion.com"],
        }
      );
      if (blockRes.ok) {
        try {
          const blocks = JSON.parse(blockRes.text) as {
            results?: Record<string, unknown>[];
          };
          excerpt = extractBlockText(blocks.results ?? []);
        } catch {
          // Ignore un bloc illisible.
        }
      }
    }
    items.push({
      excerpt,
      externalId: `${String(obj.object ?? "page")}:${id}`,
      itemType: obj.object === "database" ? "notion_database" : "notion_page",
      metadata: { object: obj.object },
      provider: "notion",
      service: "notion",
      sourceUpdatedAt:
        typeof obj.last_edited_time === "string"
          ? new Date(obj.last_edited_time)
          : null,
      title: notionTitle(obj),
      url: typeof obj.url === "string" ? obj.url : null,
    });
  }
  return {
    cursor: { syncedAt: new Date().toISOString() },
    hasMore: false,
    items,
  };
}

export const notionIndexAdapter: ConnectorIndexAdapter = {
  fetchDelta: ({ accessToken, maxItems }) =>
    syncNotionPages({ accessToken, maxItems }),
  fetchInitial: ({ accessToken, maxItems }) =>
    syncNotionPages({ accessToken, maxItems }),
  provider: "notion",
  services: ["notion"],
};
