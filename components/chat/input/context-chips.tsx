"use client";

import {
  CornerUpLeftIcon,
  CpuIcon,
  FolderKanbanIcon,
  SparklesIcon,
  XIcon,
} from "@mdevs/icons";
import type { Dispatch, SetStateAction } from "react";
import { AgentIcon } from "@/components/agents/agent-icon";
import { ProjectIcon } from "@/components/chat/project-icon";
import { TOOLS_META, type ToolId } from "@/lib/ai/tools/config";
import type { PendingQuotedMessage } from "@/lib/chat/quoted-message";
import type { Agent, McpServer, Skill } from "@/lib/db/schema";
import { getPluginByToolId } from "@/lib/plugins/core/catalog";
import { PluginIcon } from "@/lib/plugins/core/icon";
import type { PluginManifest } from "@/lib/plugins/core/types";
import { tokenForPendingTool } from "./mention-utils";

export function ProjectChip({
  pendingProject,
  clearPendingProject,
}: {
  pendingProject: {
    id: string;
    name: string;
    color?: string | null;
    icon?: string | null;
  };
  clearPendingProject: () => void;
}) {
  return (
    <div className="flex items-center gap-2 px-1 -mb-1">
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 px-2.5 py-1 text-[11px] font-medium text-foreground">
        <FolderKanbanIcon className="size-3.5 text-primary" />
        <ProjectIcon
          className="size-3.5"
          name={pendingProject.icon}
          style={{ color: pendingProject.color ?? undefined }}
        />
        <span>Dans : {pendingProject.name}</span>
        <button
          aria-label="Retirer le projet"
          className="ml-1 rounded-full p-0.5 hover:bg-muted text-muted-foreground hover:text-foreground"
          onClick={clearPendingProject}
          title="Retirer le projet"
          type="button"
        >
          <XIcon className="size-3" />
        </button>
      </span>
      <span className="text-[11px] text-muted-foreground">
        Session complète — toutes les nouvelles discussions y seront
        enregistrées.
      </span>
    </div>
  );
}

export function AgentChip({
  activeAgent,
  clearActiveAgent,
}: {
  activeAgent: Agent;
  clearActiveAgent: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-1 -mb-1">
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border/40 bg-muted/50 px-2.5 py-1 text-[11px] font-medium text-foreground">
        <span
          className="size-5 rounded-full flex items-center justify-center text-white text-xs"
          style={{ backgroundColor: activeAgent.color || "#6366f1" }}
        >
          <AgentIcon icon={activeAgent.icon} size={12} variant="plain" />
        </span>
        <span className="max-w-[180px] truncate">
          Modèle d&apos;agent actif : {activeAgent.name}
        </span>
        <button
          aria-label="Retirer le modèle d'agent"
          className="ml-1 rounded-full p-0.5 hover:bg-muted text-muted-foreground hover:text-foreground"
          onClick={clearActiveAgent}
          title="Retirer le modèle d'agent"
          type="button"
        >
          <XIcon className="size-3" />
        </button>
      </span>
      <span className="max-w-full truncate text-[11px] text-muted-foreground">
        Sélection globale — modèle {activeAgent.defaultModelId}
      </span>
    </div>
  );
}

export function QuotedMessageChip({
  clearQuotedMessage,
  quotedMessage,
}: {
  clearQuotedMessage: () => void;
  quotedMessage: PendingQuotedMessage;
}) {
  return (
    <div className="flex items-center gap-2 px-1 -mb-1">
      <div className="flex min-w-0 max-w-full items-center gap-2 rounded-2xl border border-info/35 bg-info/10 px-3 py-1.5 text-xs text-foreground">
        <CornerUpLeftIcon className="size-3.5 shrink-0 text-info" />
        <div className="min-w-0 flex-1">
          <span className="mr-1.5 font-semibold text-foreground">
            {quotedMessage.author}
          </span>
          <span className="text-[11px] text-muted-foreground">
            · depuis May
          </span>
          <p className="truncate text-[11.5px] text-muted-foreground">
            {quotedMessage.excerpt}
          </p>
        </div>
        <button
          aria-label="Retirer la mention"
          className="ml-1 shrink-0 cursor-pointer rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          onClick={clearQuotedMessage}
          title="Retirer la mention"
          type="button"
        >
          <XIcon className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

export function SkillChip({
  activeSkill,
  clearActiveSkill,
}: {
  activeSkill: Skill;
  clearActiveSkill: () => void;
}) {
  return (
    <div className="flex items-center gap-2 px-1 -mb-1">
      <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-foreground">
        <SparklesIcon className="size-3.5 text-primary" />
        <span>Compétence active : {activeSkill.name}</span>
        <button
          aria-label="Retirer la compétence"
          className="ml-1 rounded-full p-0.5 hover:bg-primary/20 text-muted-foreground hover:text-foreground"
          onClick={clearActiveSkill}
          title="Retirer la compétence"
          type="button"
        >
          <XIcon className="size-3" />
        </button>
      </span>
      <span className="text-[11px] text-muted-foreground">
        Appliquée à toute la discussion
      </span>
    </div>
  );
}

type GroupedPendingToolChip = {
  IconComponent: any;
  key: string;
  label: string;
  plugin: PluginManifest | null;
  removeLabel: string;
  toolIds: string[];
};

export function groupPendingToolsForChips(
  pendingTools: readonly unknown[],
  userMcpServers: McpServer[]
): GroupedPendingToolChip[] {
  const chips: GroupedPendingToolChip[] = [];
  const pluginChipIndex = new Map<string, number>();

  for (const rawTid of pendingTools) {
    const tidStr = String(rawTid);
    if (tidStr.startsWith("mcp:") || tidStr === "mcp") {
      const srvId = tidStr.replace(/^mcp:/, "");
      const srv = userMcpServers.find(
        (s) => s.id === srvId || s.name.toLowerCase() === srvId.toLowerCase()
      );
      const label = srv ? srv.name : srvId || "Outil MCP";
      chips.push({
        IconComponent: CpuIcon,
        key: tidStr,
        label,
        plugin: null,
        removeLabel: `Désactiver ${label}`,
        toolIds: [tidStr],
      });
      continue;
    }

    const plugin = getPluginByToolId(tidStr);
    if (plugin) {
      const existingIndex = pluginChipIndex.get(plugin.id);
      if (existingIndex !== undefined) {
        chips[existingIndex].toolIds.push(tidStr);
        continue;
      }
      // Regroupe tous les outils d'un même plugin en une seule pastille compacte.
      pluginChipIndex.set(plugin.id, chips.length);
      chips.push({
        IconComponent: null,
        key: `plugin:${plugin.id}`,
        label: plugin.name,
        plugin,
        removeLabel: `Désactiver ${plugin.name}`,
        toolIds: [tidStr],
      });
      continue;
    }

    const meta = TOOLS_META[rawTid as ToolId];
    const label = meta?.label || tidStr;
    chips.push({
      IconComponent: meta?.icon ?? null,
      key: tidStr,
      label,
      plugin: null,
      removeLabel: `Désactiver ${label}`,
      toolIds: [tidStr],
    });
  }

  return chips;
}

// Pastilles des outils activés — deux variantes historiques conservées :
// "plain" (bloc au-dessus de la zone de saisie) et "icons" (rangée dans le PromptInput).
export function PendingToolsChips({
  pendingTools,
  userMcpServers,
  input: _input,
  setInput,
  togglePendingTool,
  clearPendingTools,
  variant,
}: {
  pendingTools: readonly unknown[];
  userMcpServers: McpServer[];
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  togglePendingTool: (toolId: any) => void;
  clearPendingTools: () => void;
  variant: "plain" | "icons";
}) {
  const groupedChips = groupPendingToolsForChips(pendingTools, userMcpServers);

  const removeChip = (chip: GroupedPendingToolChip) => {
    for (const tidStr of chip.toolIds) {
      togglePendingTool(tidStr as ToolId);
    }
    const token =
      chip.plugin?.name ??
      (chip.toolIds[0]
        ? tokenForPendingTool(chip.toolIds[0], userMcpServers)
        : null);
    if (token) {
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      setInput((prev) =>
        prev.replace(new RegExp(`@${escaped}( |\u00A0)?`, "g"), "").trim()
      );
    }
  };

  if (variant === "plain") {
    return (
      <div className="flex flex-wrap items-center gap-1.5 px-1 -mb-1">
        <span className="text-[11px] font-semibold text-muted-foreground">
          Outils actifs :
        </span>
        {groupedChips.map((chip) => (
          <span
            className="inline-flex items-center gap-1 rounded-full bg-primary/10 border border-primary/30 px-2 py-0.5 text-[11px] font-medium text-primary"
            key={chip.key}
          >
            {chip.plugin ? (
              <PluginIcon className="size-3" icon={chip.plugin.icon} />
            ) : null}
            {chip.label}
            <button
              aria-label={chip.removeLabel}
              className="ml-0.5 rounded-full p-0.5 hover:bg-primary/20"
              onClick={() => removeChip(chip)}
              type="button"
            >
              <XIcon className="size-3" />
            </button>
          </span>
        ))}
        <button
          className="text-[11px] text-muted-foreground hover:text-foreground underline ml-1"
          onClick={clearPendingTools}
          type="button"
        >
          Tout désactiver
        </button>
        <span className="text-[10px] text-muted-foreground">
          — pour le prochain message
        </span>
      </div>
    );
  }

  return (
    <div className="flex w-full self-start flex-wrap items-center gap-1.5 px-4 pt-2.5">
      {groupedChips.map((chip) => {
        const IconComponent = chip.IconComponent;
        return (
          <span
            className="inline-flex items-center gap-1.5 rounded-full bg-info/10 border border-info/30 px-2.5 py-0.5 text-[11px] font-medium text-info shadow-xs"
            key={chip.key}
          >
            {chip.plugin ? (
              <PluginIcon className="size-3" icon={chip.plugin.icon} />
            ) : IconComponent ? (
              <IconComponent className="size-3" />
            ) : null}
            <span>{chip.label}</span>
            <button
              aria-label={chip.removeLabel}
              className="ml-0.5 rounded-full p-0.5 hover:bg-info/20 cursor-pointer"
              onClick={() => removeChip(chip)}
              type="button"
            >
              <XIcon className="size-3" />
            </button>
          </span>
        );
      })}
    </div>
  );
}
