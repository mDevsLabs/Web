"use client";

import type { useRouter } from "next/navigation";
import { type Dispatch, type SetStateAction, useCallback } from "react";
import { toast } from "sonner";
import type { MentionSelectPayload } from "@/components/chat/mention-menu";
import type { SlashCommand } from "@/components/chat/slash-commands";
import type { PendingProject } from "@/hooks/use-active-chat";
import type { ToolId } from "@/lib/ai/tools/config";
import { runSlashCommand } from "@/lib/chat/slash-commands";
import { executeCustomCommand, type PendingCommand } from "@/lib/commands/exec";
import type { Agent, CustomCommand, Skill } from "@/lib/db/schema";
import { readToolIds } from "@/lib/plugins/core/tool-effect";

/**
 * Regroupe les gestionnaires de sélection des menus `@` et `/` du compositeur
 * Chat afin de garder `multimodal-input.tsx` centré sur le rendu et l'envoi.
 */
export function useMultimodalTriggerHandlers({
  chatId,
  clearPendingCommand,
  clearPendingTools,
  editingMessage,
  invalidateHistory,
  isGhostMode,
  memoryAtLimit,
  memoryCount,
  memoryLimit,
  onCancelEdit,
  onOpenQuizConfig,
  pendingTools,
  resetChat,
  resolvedTheme,
  router,
  setActiveAgent,
  setActiveSkill,
  setInput,
  setPendingCommand,
  setPendingProject,
  setTheme,
  stop,
  supportsTools,
  toggleGhostMode,
  togglePendingTool,
  userAgents,
  userSkills,
}: {
  chatId: string;
  clearPendingCommand: () => void;
  clearPendingTools: () => void;
  editingMessage?: unknown;
  invalidateHistory: () => unknown;
  isGhostMode: boolean;
  memoryAtLimit: boolean;
  memoryCount: number;
  memoryLimit: number;
  onCancelEdit?: () => void;
  onOpenQuizConfig: () => void;
  pendingTools: ToolId[];
  resetChat: () => void;
  resolvedTheme: string | undefined;
  router: ReturnType<typeof useRouter>;
  setActiveAgent: (agent: Agent | null) => void;
  setActiveSkill: (skill: Skill | null) => void;
  setInput: Dispatch<SetStateAction<string>>;
  setPendingCommand: (command: PendingCommand) => void;
  setPendingProject: (project: PendingProject) => void;
  setTheme: (theme: string) => void;
  stop: () => void;
  supportsTools: boolean;
  toggleGhostMode: () => void;
  togglePendingTool: (tool: ToolId) => void;
  userAgents: Agent[];
  userSkills: Skill[];
}) {
  const handleSlashCommand = useCallback(
    async (cmd: SlashCommand) => {
      if (editingMessage) {
        onCancelEdit?.();
      }
      await runSlashCommand(cmd, {
        chatId,
        clearPendingTools,
        invalidateHistory,
        isGhostMode,
        onOpenQuizConfig,
        pendingTools,
        resetChat,
        resolvedTheme,
        router,
        setActiveAgent,
        setActiveSkill,
        setInput,
        setPendingCommand: clearPendingCommand,
        setTheme,
        stopStream: stop,
        toggleGhostMode,
        togglePendingTool,
        userAgents,
        userSkills,
      });
    },
    [
      chatId,
      clearPendingCommand,
      clearPendingTools,
      editingMessage,
      invalidateHistory,
      isGhostMode,
      onCancelEdit,
      onOpenQuizConfig,
      pendingTools,
      resetChat,
      resolvedTheme,
      router,
      setActiveAgent,
      setActiveSkill,
      setInput,
      setTheme,
      stop,
      toggleGhostMode,
      togglePendingTool,
      userAgents,
      userSkills,
    ]
  );

  const handleMentionSuggestion = useCallback(
    (payload: MentionSelectPayload) => {
      if (payload.type === "skill") {
        setActiveSkill(payload.skill);
        toast.success(
          `Compétence appliquée à la discussion : ${payload.skill.name}`
        );
      } else if (payload.type === "plugin") {
        for (const pluginToolId of readToolIds(payload.plugin)) {
          if (!pendingTools.includes(pluginToolId as any)) {
            togglePendingTool(pluginToolId as any);
          }
        }
        toast.success(
          `Plugin activé pour le prochain message : ${payload.plugin.name}`
        );
      } else if (payload.type === "mcp") {
        const mcpKey = `mcp:${payload.server.id}`;
        if (
          !pendingTools.includes(mcpKey as any) &&
          !pendingTools.includes("mcp" as any)
        ) {
          togglePendingTool(mcpKey as any);
        }
        toast.success(`Serveur MCP ciblé : ${payload.server.name}`);
      } else if (payload.type === "project") {
        setPendingProject({
          color: payload.project.color,
          icon: payload.project.icon,
          id: payload.project.id,
          name: payload.project.name,
        });
        toast.success(
          `Conversations enregistrées dans : ${payload.project.name}`
        );
      } else if (payload.type === "agent") {
        setActiveAgent(payload.agent);
        toast.success(
          `Modèle d'agent activé : ${payload.agent.name} — modèle ${(payload.agent as any).defaultModelId}`
        );
      } else if (payload.type === "system") {
        if (payload.action === "web") {
          togglePendingTool("webSearch" as any);
          toast.success("Outil Recherche Web activé !");
        } else if (payload.action === "planning") {
          toast.success("Référence à la planification ajoutée !");
        } else if (payload.action === "library") {
          toast.success("Référence au stockage ajoutée !");
        }
      } else if (payload.type === "memory") {
        if (!pendingTools.includes("memory")) {
          togglePendingTool("memory");
        }
        toast.success(
          "Mémoire activée pour le prochain message — l'IA pourra retenir ou retrouver des informations"
        );
      }
    },
    [
      pendingTools,
      setActiveAgent,
      setActiveSkill,
      setPendingProject,
      togglePendingTool,
    ]
  );

  const handleCustomMention = useCallback(
    (command: CustomCommand) => {
      executeCustomCommand(command, {
        agents: userAgents,
        router,
        setActiveAgent: setActiveAgent as any,
        setActiveSkill: setActiveSkill as any,
        setPendingCommand,
        skills: userSkills,
        toast: (opts) => {
          if (opts.type === "error") {
            toast.error(opts.description);
          } else {
            toast.success(opts.description);
          }
        },
        togglePendingTool: togglePendingTool as any,
      });

      return ["agent", "mcp", "skill", "tools"].includes(command.actionType)
        ? `@${command.trigger}`
        : null;
    },
    [
      router,
      setActiveAgent,
      setPendingCommand,
      setActiveSkill,
      togglePendingTool,
      userAgents,
      userSkills,
    ]
  );

  const resolveMention = useCallback(
    (payload: MentionSelectPayload) => {
      if (
        (payload.type === "skill" ||
          payload.type === "mcp" ||
          payload.type === "plugin" ||
          (payload.type === "system" && payload.action === "web")) &&
        !supportsTools
      ) {
        toast.warning(
          "Ce modèle ne prend pas en charge les outils (tools). Les compétences et MCP sont indisponibles."
        );
        return false;
      }
      if (payload.type === "memory" && memoryAtLimit) {
        toast.warning(
          `Limite de mémoires atteinte (${memoryCount}/${memoryLimit}) — libérez de l'espace dans l'onglet Mémoire des paramètres.`
        );
        return false;
      }
      return true;
    },
    [memoryAtLimit, memoryCount, memoryLimit, supportsTools]
  );

  return {
    handleCustomMention,
    handleMentionSuggestion,
    handleSlashCommand,
    resolveMention,
  };
}
