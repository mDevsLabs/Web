import "server-only";

import { safeFetchText } from "@/lib/web/safe-fetch";
import type {
  ConnectorIndexAdapter,
  IndexableConnectorItem,
} from "../index/types";

/**
 * Adaptateur d'indexation Discord :
 * indexe uniquement les métadonnées des serveurs accessibles (jamais les
 * messages privés ni le contenu des salons en arrière-plan).
 */

async function syncDiscordGuilds(params: {
  accessToken: string;
  authKind?: string;
  maxItems: number;
}): Promise<{
  cursor: Record<string, unknown>;
  hasMore: boolean;
  items: IndexableConnectorItem[];
}> {
  const authorization =
    params.authKind === "oauth"
      ? `Bearer ${params.accessToken}`
      : `Bot ${params.accessToken}`;
  const res = await safeFetchText(
    "https://discord.com/api/v10/users/@me/guilds?limit=100",
    {
      allowedProtocols: ["https:"],
      headers: {
        Accept: "application/json",
        Authorization: authorization,
        "User-Agent": "mAI (https://mai.example, 1.0)",
      },
      maxBytes: 512_000,
      maxRedirects: 0,
      method: "GET",
      timeoutMs: 12_000,
      tokenOriginAllowlist: ["https://discord.com"],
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
    const parsed = JSON.parse(res.text) as unknown;
    rows = Array.isArray(parsed) ? (parsed as Record<string, unknown>[]) : [];
  } catch {
    rows = [];
  }
  const items: IndexableConnectorItem[] = rows
    .slice(0, params.maxItems)
    .flatMap((guild) => {
      const id = String(guild.id ?? "");
      if (!id) return [];
      const name = String(guild.name ?? "Serveur Discord");
      const owner = guild.owner === true;
      return [
        {
          excerpt: owner
            ? "Serveur Discord · propriétaire"
            : "Serveur Discord accessible",
          externalId: `guild:${id}`,
          itemType: "discord_guild",
          metadata: { owner },
          provider: "discord",
          service: "discord",
          sourceUpdatedAt: null,
          title: name,
          url: `https://discord.com/channels/${id}`,
        },
      ];
    });
  return {
    cursor: { syncedAt: new Date().toISOString() },
    hasMore: false,
    items,
  };
}

export const discordIndexAdapter: ConnectorIndexAdapter = {
  fetchDelta: ({ accessToken, authKind, maxItems }) =>
    syncDiscordGuilds({ accessToken, authKind, maxItems }),
  fetchInitial: ({ accessToken, authKind, maxItems }) =>
    syncDiscordGuilds({ accessToken, authKind, maxItems }),
  provider: "discord",
  services: ["discord"],
};
