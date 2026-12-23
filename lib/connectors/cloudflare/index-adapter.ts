import "server-only";

import { safeFetchText } from "@/lib/web/safe-fetch";
import type {
  ConnectorIndexAdapter,
  IndexableConnectorItem,
} from "../index/types";

/**
 * Adaptateur d'indexation Cloudflare (lecture seule) :
 * indexe uniquement les métadonnées légères des zones et scripts Workers.
 */

async function cfGet<T>(url: string, token: string): Promise<T | null> {
  const res = await safeFetchText(url, {
    allowedProtocols: ["https:"],
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
    },
    maxBytes: 512_000,
    maxRedirects: 0,
    method: "GET",
    timeoutMs: 12_000,
    tokenOriginAllowlist: ["https://api.cloudflare.com"],
  });
  if (!res.ok) return null;
  try {
    return JSON.parse(res.text) as T;
  } catch {
    return null;
  }
}

async function syncCloudflare(params: {
  accessToken: string;
  maxItems: number;
}): Promise<{
  cursor: Record<string, unknown>;
  hasMore: boolean;
  items: IndexableConnectorItem[];
}> {
  const items: IndexableConnectorItem[] = [];
  const zones = await cfGet<{ result?: Record<string, unknown>[] }>(
    `https://api.cloudflare.com/client/v4/zones?per_page=${Math.min(params.maxItems, 50)}`,
    params.accessToken
  );
  for (const zone of zones?.result ?? []) {
    if (items.length >= params.maxItems) break;
    const id = String(zone.id ?? "");
    if (!id) continue;
    const name = String(zone.name ?? "zone");
    const status = String(zone.status ?? "");
    const planObj = zone.plan as { name?: string } | undefined;
    items.push({
      excerpt: [
        "Zone Cloudflare",
        status,
        planObj?.name ? `plan ${planObj.name}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
      externalId: `zone:${id}`,
      itemType: "cloudflare_zone",
      metadata: { plan: planObj?.name ?? null, status },
      provider: "cloudflare",
      service: "cloudflare",
      sourceUpdatedAt:
        typeof zone.modified_on === "string"
          ? new Date(zone.modified_on)
          : null,
      title: name,
      url: "https://dash.cloudflare.com/",
    });
  }
  return {
    cursor: { syncedAt: new Date().toISOString() },
    hasMore: false,
    items,
  };
}

export const cloudflareIndexAdapter: ConnectorIndexAdapter = {
  fetchDelta: ({ accessToken, maxItems }) =>
    syncCloudflare({ accessToken, maxItems }),
  fetchInitial: ({ accessToken, maxItems }) =>
    syncCloudflare({ accessToken, maxItems }),
  provider: "cloudflare",
  services: ["cloudflare"],
};
