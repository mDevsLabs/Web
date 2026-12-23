import "server-only";

import { safeFetchText } from "@/lib/web/safe-fetch";
import type {
  ConnectorIndexAdapter,
  IndexableConnectorItem,
} from "../index/types";

/**
 * Adaptateur d'indexation Hugging Face (lecture seule) :
 * indexe les métadonnées légères des modèles, datasets et Spaces appartenant
 * au compte connecté (aucun fichier de poids n'est téléchargé).
 */

async function hfGet<T>(url: string, token: string): Promise<T | null> {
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
    tokenOriginAllowlist: ["https://huggingface.co"],
  });
  if (!res.ok) return null;
  try {
    return JSON.parse(res.text) as T;
  } catch {
    return null;
  }
}

async function syncHuggingFaceRepos(params: {
  accessToken: string;
  maxItems: number;
}): Promise<{
  cursor: Record<string, unknown>;
  hasMore: boolean;
  items: IndexableConnectorItem[];
}> {
  const whoami = await hfGet<{ name?: string }>(
    "https://huggingface.co/api/whoami-v2",
    params.accessToken
  );
  const username = whoami?.name?.trim();
  if (!username) {
    return {
      cursor: { syncedAt: new Date().toISOString() },
      hasMore: false,
      items: [],
    };
  }

  const encodedAuthor = encodeURIComponent(username);
  const perKind = Math.min(Math.max(Math.ceil(params.maxItems / 3), 5), 25);
  const [models, datasets, spaces] = await Promise.all([
    hfGet<Record<string, unknown>[]>(
      `https://huggingface.co/api/models?author=${encodedAuthor}&sort=lastModified&direction=-1&limit=${perKind}`,
      params.accessToken
    ),
    hfGet<Record<string, unknown>[]>(
      `https://huggingface.co/api/datasets?author=${encodedAuthor}&sort=lastModified&direction=-1&limit=${perKind}`,
      params.accessToken
    ),
    hfGet<Record<string, unknown>[]>(
      `https://huggingface.co/api/spaces?author=${encodedAuthor}&sort=lastModified&direction=-1&limit=${perKind}`,
      params.accessToken
    ),
  ]);

  const items: IndexableConnectorItem[] = [];
  const pushList = (
    kind: "models" | "datasets" | "spaces",
    list: Record<string, unknown>[] | null
  ) => {
    for (const repo of Array.isArray(list) ? list : []) {
      if (items.length >= params.maxItems) break;
      const id = String(repo.id ?? "");
      if (!id) continue;
      const isPrivate = Boolean(repo.private);
      const pipeline =
        typeof repo.pipeline_tag === "string" ? repo.pipeline_tag : "";
      const kindLabel =
        kind === "models"
          ? "Modèle"
          : kind === "datasets"
            ? "Dataset"
            : "Space";
      const prefix = kind === "models" ? "" : `${kind}/`;
      items.push({
        excerpt: [
          `${kindLabel} Hugging Face`,
          isPrivate ? "Privé" : "Public",
          pipeline,
        ]
          .filter(Boolean)
          .join(" · "),
        externalId: `${kind}:${id}`,
        itemType: "huggingface_repo",
        metadata: { kind, private: isPrivate },
        provider: "huggingface",
        service: "huggingface",
        sourceUpdatedAt:
          typeof repo.lastModified === "string"
            ? new Date(repo.lastModified)
            : null,
        title: id,
        url: `https://huggingface.co/${prefix}${id}`,
      });
    }
  };

  pushList("models", models);
  pushList("datasets", datasets);
  pushList("spaces", spaces);

  return {
    cursor: { syncedAt: new Date().toISOString() },
    hasMore: false,
    items,
  };
}

export const huggingfaceIndexAdapter: ConnectorIndexAdapter = {
  fetchDelta: ({ accessToken, maxItems }) =>
    syncHuggingFaceRepos({ accessToken, maxItems }),
  fetchInitial: ({ accessToken, maxItems }) =>
    syncHuggingFaceRepos({ accessToken, maxItems }),
  provider: "huggingface",
  services: ["huggingface"],
};
