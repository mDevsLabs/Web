import "server-only";

import type { AgentFlags } from "@/lib/agent/flags";
import { filterToolsByFlags } from "@/lib/agent/flags";
import { toToolCategories } from "@/lib/agent/settings";
import { listMcpAgentTools } from "@/lib/agent/tools/adapters/mcp";
import {
  getMentionedPluginToolIds,
  listInstalledPluginAgentTools,
  narrowPluginAgentToolsForTask,
} from "@/lib/agent/tools/adapters/plugins";
import { TASKS_TOOL_ID } from "@/lib/agent/tools/catalog";
import { applyToolPermissions } from "@/lib/agent/tools/permissions";
import { listRegisteredAgentTools } from "@/lib/agent/tools/registry";
import { selectAgentTools } from "@/lib/agent/tools/selector";
import type { ToolSelectionMode } from "@/lib/agent/tools/selector/rules";
import type { RegisteredAgentTool, ToolPermission } from "@/lib/agent/types";
import { toAgentToolId } from "@/lib/ai/tools/ids";
import { loadMcpContext } from "@/lib/chat/mcp";

export type OneShotOptions = {
  audio: boolean;
  image: boolean;
  memory: boolean;
  tasks: boolean;
  web: boolean;
};

/**
 * Sélection et filtrage serveur des outils d'un run Agent / Plan :
 * - agrégation du registre natif, des plugins installés et des serveurs MCP ;
 * - défense en profondeur selon le forfait et le mode Plan (lecture seule) ;
 * - conservation stricte du plateau lors d'une reprise de run ;
 * - application des politiques de permissions et du drapeau d'approbations.
 */
export async function resolveAgentToolsForRequest(params: {
  agentMcpServerIds: string[];
  autonomy: "standard";
  bodyEnabledCategories: string[] | null | undefined;
  bodyToolMode: ToolSelectionMode | undefined;
  chatId: string;
  continuationSnapshot: Record<string, ToolPermission> | null;
  flags: AgentFlags;
  hasParentChat: boolean;
  isPlanMode: boolean;
  oneShotOptions: OneShotOptions | null;
  sessionToken: string | null | undefined;
  settingsEnabledCategories: string[] | null | undefined;
  settingsToolPolicies: Record<string, ToolPermission> | undefined;
  skillMcpServerIds: string[];
  skillMcpToolFilter: Record<string, string[] | null> | null | undefined;
  skillTools: string[];
  supportsFiles: boolean;
  supportsTools: boolean;
  task: string;
  tier: "free" | "plus" | "pro" | "max";
  userId: string;
  parentChatId?: string | null;
}): Promise<{
  approvalRequiredToolIds: string[];
  enabledTools: RegisteredAgentTool[];
  snapshot: Record<string, ToolPermission>;
}> {
  const pluginAgentContext = params.flags["agent.plugins"]
    ? await listInstalledPluginAgentTools({
        tier: params.tier,
        userId: params.userId,
      }).catch((error: unknown) => {
        console.warn(
          JSON.stringify({
            event: "agent_plugin_registry_unavailable",
            message: error instanceof Error ? error.message : "unknown",
          })
        );
        return { pluginIds: [], tools: [] };
      })
    : { pluginIds: [], tools: [] };

  const registeredTools = [
    ...listRegisteredAgentTools(),
    ...pluginAgentContext.tools,
  ];
  const selectedMcpServerIds = Array.from(
    new Set([...params.agentMcpServerIds, ...params.skillMcpServerIds])
  );
  const rawBaselineTools = filterToolsByFlags(
    params.flags["agent.mcp"]
      ? [
          ...registeredTools,
          ...(await loadMcpContext({
            chatId: params.chatId,
            isToolApprovalFlow: false,
            messages: null,
            requestedTools: [],
            serverIds: selectedMcpServerIds,
            skillMcpServerIds: params.skillMcpServerIds,
            skillMcpToolFilter: params.skillMcpToolFilter ?? null,
            userId: params.userId,
          })
            .then((mcp) =>
              listMcpAgentTools({
                mcpToolFilter: params.skillMcpToolFilter,
                serverIds: selectedMcpServerIds,
                servers: mcp.userMcpServers,
                userId: params.userId,
              })
            )
            .catch(() => [])),
        ]
      : registeredTools,
    params.flags
  );

  const paidAccount = params.tier !== "free";
  const tierFilteredTools = paidAccount
    ? rawBaselineTools
    : rawBaselineTools.filter((tool) => !tool.id.startsWith("computer"));
  const baselineTools = params.isPlanMode
    ? tierFilteredTools.filter((tool) => tool.permissions.readOnly === true)
    : tierFilteredTools;
  const skillAgentToolIds = new Set(
    params.skillTools
      .filter((toolId) => toolId !== "mcp")
      .map((toolId) => toAgentToolId(toolId) ?? toolId)
  );

  let selectedTools: RegisteredAgentTool[];
  if (params.continuationSnapshot) {
    selectedTools = baselineTools.filter(
      (tool) => tool.id in params.continuationSnapshot!
    );
  } else {
    const selection = await selectAgentTools({
      capabilities: {
        files: params.supportsFiles,
        tools: params.supportsTools,
      },
      enabledCategories: toToolCategories(
        params.bodyEnabledCategories ?? params.settingsEnabledCategories ?? null
      ),
      mode: params.bodyToolMode ?? "auto",
      optInToolIds: params.oneShotOptions?.tasks ? [TASKS_TOOL_ID] : [],
      sessionToken: params.sessionToken ?? undefined,
      task: params.task,
      tools: baselineTools,
      userId: params.userId,
      userTier: params.tier,
    });
    selectedTools = selection.tools;
    if ((params.bodyToolMode ?? "auto") === "auto") {
      selectedTools = narrowPluginAgentToolsForTask(
        params.task,
        selectedTools,
        pluginAgentContext.pluginIds
      );
    }

    if (params.oneShotOptions) {
      const forcedIds = [
        ...(params.oneShotOptions.tasks ? [TASKS_TOOL_ID] : []),
        ...(params.oneShotOptions.image ? ["generate_image"] : []),
        ...(params.oneShotOptions.audio ? ["generate_audio"] : []),
        ...(params.oneShotOptions.memory ? ["manage_memory"] : []),
        ...(params.oneShotOptions.web ? ["search_web", "read_url"] : []),
      ];
      for (const toolId of forcedIds) {
        if (!selectedTools.some((tool) => tool.id === toolId)) {
          const forced = baselineTools.find((tool) => tool.id === toolId);
          if (forced) {
            selectedTools = [...selectedTools, forced];
          }
        }
      }
    }
    for (const toolId of getMentionedPluginToolIds(
      params.task,
      pluginAgentContext.pluginIds
    )) {
      if (!selectedTools.some((tool) => tool.id === toolId)) {
        const forced = baselineTools.find((tool) => tool.id === toolId);
        if (forced) selectedTools = [...selectedTools, forced];
      }
    }
    for (const tool of baselineTools) {
      if (
        skillAgentToolIds.has(tool.id) &&
        !selectedTools.some((selected) => selected.id === tool.id)
      ) {
        selectedTools = [...selectedTools, tool];
      }
    }

    if (!params.isPlanMode && params.hasParentChat && paidAccount) {
      const planExecComputerToolIds = [
        "computerfilelist",
        "computerfileread",
        "computerfilewrite",
        "computerfiledelete",
        "computerterminalexec",
        "computerbrowseropen",
        "computerbrowserclick",
        "computerbrowsertype",
        "computerbrowsersubmit",
        "computerbrowserdownload",
        "computerfilesendtothread",
      ];
      for (const toolId of planExecComputerToolIds) {
        if (!selectedTools.some((selected) => selected.id === toolId)) {
          const candidate = baselineTools.find((tool) => tool.id === toolId);
          if (candidate) {
            selectedTools = [...selectedTools, candidate];
          }
        }
      }
    }
  }

  const permissions = applyToolPermissions({
    autonomy: params.autonomy,
    overrides: params.settingsToolPolicies,
    tools: selectedTools,
  });

  const enabledTools = params.flags["agent.approvals"]
    ? permissions.enabledTools
    : permissions.enabledTools.filter(
        (tool) => permissions.snapshot[tool.id] === "auto"
      );
  const approvalRequiredToolIds = params.flags["agent.approvals"]
    ? permissions.approvalRequiredToolIds
    : [];

  if (!params.isPlanMode && params.hasParentChat && paidAccount) {
    const enabledIds = new Set(enabledTools.map((tool) => tool.id));
    const missingActions = [
      "computerfilewrite",
      "computerfiledelete",
      "computerterminalexec",
    ].filter((id) => !enabledIds.has(id));
    if (missingActions.length > 0) {
      console.warn(
        JSON.stringify({
          approvalsFlag: params.flags["agent.approvals"],
          chatId: params.chatId,
          event: "plan_to_agent_missing_tools",
          missingActions,
          parentChatId: params.parentChatId ?? null,
          policyOverrides: Object.fromEntries(
            missingActions.map((id) => [
              id,
              params.settingsToolPolicies?.[id] ?? null,
            ])
          ),
        })
      );
    }
  }

  return {
    approvalRequiredToolIds,
    enabledTools,
    snapshot: permissions.snapshot,
  };
}
