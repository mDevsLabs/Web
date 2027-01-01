"use client";

import { useMemo } from "react";
import useSWR from "swr";
import { asArray, jsonArray, jsonObject } from "@/lib/api/client-fetch";
import { memoryLimitForTier } from "@/lib/auth/plan";
import type { Agent, CustomCommand, McpServer, Skill } from "@/lib/db/schema";
import type { PluginCatalogEntry } from "@/lib/plugins/core/types";

/**
 * Charge et normalise les catalogues nécessaires aux menus `@` et `/` du
 * compositeur Chat, ainsi que le quota de mémoire applicable au prochain envoi.
 */
export function useComposerCatalogs({
  activeAgentId,
  isFree,
  tierRaw,
}: {
  activeAgentId?: string | null;
  isFree: boolean;
  tierRaw: string | null | undefined;
}) {
  const { data: userSkillsData } = useSWR<Skill[]>(
    "/api/skills",
    (url: string) => jsonArray<Skill>(url),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const userSkills = useMemo(
    () => asArray<Skill>(userSkillsData),
    [userSkillsData]
  );

  const { data: pluginsData } = useSWR<{ plugins: PluginCatalogEntry[] }>(
    "/api/plugins",
    (url: string) => jsonObject<{ plugins: PluginCatalogEntry[] }>(url),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const installedPlugins = useMemo(
    () =>
      asArray<PluginCatalogEntry>(pluginsData?.plugins).filter(
        (plugin) => plugin.installed && plugin.enabled
      ),
    [pluginsData]
  );

  const { data: mcpData } = useSWR<{ servers: McpServer[] }>(
    "/api/mcp",
    (url: string) => jsonObject<{ servers: McpServer[] }>(url),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const userMcpServers = useMemo(
    () => asArray<McpServer>(mcpData?.servers),
    [mcpData]
  );

  const { data: userAgentsData } = useSWR<{
    agents: Agent[];
    limit: number | null;
  }>(
    "/api/agents",
    (url: string) => jsonObject<{ agents: Agent[]; limit: number | null }>(url),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const userAgents = useMemo(
    () => asArray<Agent>(userAgentsData?.agents),
    [userAgentsData]
  );

  const { data: customCommandsData } = useSWR<CustomCommand[]>(
    isFree ? null : "/api/commands?kind=slash",
    (url: string) => jsonArray<CustomCommand>(url),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const customCommands = useMemo(
    () => asArray<CustomCommand>(customCommandsData),
    [customCommandsData]
  );

  const { data: customMentionCommandsData } = useSWR<CustomCommand[]>(
    isFree ? null : "/api/commands?kind=mention",
    (url: string) => jsonArray<CustomCommand>(url),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const customMentionCommands = useMemo(
    () => asArray<CustomCommand>(customMentionCommandsData),
    [customMentionCommandsData]
  );

  const { data: memoryQuotaData } = useSWR<{
    limit: number;
    memories: unknown[];
  }>(
    !isFree && activeAgentId
      ? `/api/memory?agentId=${activeAgentId}`
      : "/api/memory",
    (url: string) =>
      fetch(url)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    { dedupingInterval: 15_000, revalidateOnFocus: false }
  );

  const fallbackLimit = memoryLimitForTier(tierRaw);
  const memoryLimit =
    typeof memoryQuotaData?.limit === "number" && memoryQuotaData.limit > 0
      ? memoryQuotaData.limit
      : fallbackLimit;
  const memoryCount = Array.isArray(memoryQuotaData?.memories)
    ? memoryQuotaData.memories.length
    : 0;
  const memoryAtLimit = Boolean(
    memoryLimit > 0 &&
      Array.isArray(memoryQuotaData?.memories) &&
      memoryCount >= memoryLimit
  );

  return {
    customCommands,
    customMentionCommands,
    installedPlugins,
    memoryAtLimit,
    memoryCount,
    memoryLimit,
    userAgents,
    userMcpServers,
    userSkills,
  };
}
