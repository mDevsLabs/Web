"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import { CheckIcon } from "@mdevs/icons";
import { memo, useState } from "react";
import { toast } from "sonner";
import { AgentPlusMenu } from "@/components/agent/composer/agent-plus-menu";
import { DeepResearchDialogHost } from "@/components/research/deep-research-dialog-host";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useActiveChat as useActiveChatForTools } from "@/hooks/use-active-chat";
import { useProjects } from "@/hooks/use-projects";
import { DEFAULT_AGENT_FLAGS } from "@/lib/agent/flags";
import type { AgentComposerActionId } from "@/lib/agent/ui/composer-actions";
import { TOOLS_META, type ToolId } from "@/lib/ai/tools/config";
import { NATIVE_TOOL_IDS } from "@/lib/ai/tools/ids";
import { isGhostExcludedChatTool } from "@/lib/chat/tool-policy";
import type { ChatMessage } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useModelCapabilities } from "./use-model-capabilities";

// Outils dédiés déjà portés directement par des entrées du menu « + »
// ou réservés au paramétrage de compte (non affichés dans le sélecteur Outils).
const DEDICATED_OR_ACCOUNT_CHAT_TOOLS = new Set<string>([
  "audioGenerate",
  "getAccountProfile",
  "getAccountUsage",
  "getConversationsByDate",
  "getUsageStats",
  "imageGenerate",
  "memory",
  "updateAccountProfile",
  "updateProfilePicture",
  "webSearch",
]);

const SELECTABLE_CHAT_TOOLS = NATIVE_TOOL_IDS.filter(
  (id) => !DEDICATED_OR_ACCOUNT_CHAT_TOOLS.has(id)
);

// Menu « + » du Chat : partage exactement l'interface AgentPlusMenu (même
// registre d'actions sans Tâches), tout en conservant les outils natifs
// réellement disponibles dans le mode Chat.
function PurePlusMenuButton({
  fileInputRef,
  memoryAtLimit = false,
  status,
  selectedModelId,
  onOpenCloudPicker,
  supportsTools = true,
}: {
  fileInputRef: React.MutableRefObject<HTMLInputElement | null>;
  memoryAtLimit?: boolean;
  status: UseChatHelpers<ChatMessage>["status"];
  selectedModelId: string;
  onOpenCloudPicker: () => void;
  supportsTools?: boolean;
}) {
  const {
    currentCapabilities,
    hasFileOrImage,
    hasStrictCaps: hasStrictCapsBtn,
    isVisionLoading,
  } = useModelCapabilities(selectedModelId);

  const {
    clearPendingProject,
    isGhostMode,
    pendingProject,
    pendingTools,
    setPendingProject,
    togglePendingTool,
  } = useActiveChatForTools();
  const { projects, isLoading: isProjectsLoading } = useProjects();
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [toolsDialogOpen, setToolsDialogOpen] = useState(false);
  const [deepResearchOpen, setDeepResearchOpen] = useState(false);

  const handleDeviceUploadClick = () => {
    if (!hasFileOrImage && hasStrictCapsBtn && !isVisionLoading) {
      toast.error(
        "Ce modèle ne prend pas en charge l'importation de fichiers."
      );
      return;
    }
    if (isVisionLoading) {
      toast.info("Chargement des capacités du modèle...");
      return;
    }
    fileInputRef.current?.click();
  };

  const handleCloudImportClick = () => {
    if (!hasFileOrImage && hasStrictCapsBtn && !isVisionLoading) {
      toast.error(
        "Ce modèle ne prend pas en charge l'importation de fichiers."
      );
      return;
    }
    if (isVisionLoading) {
      toast.info("Chargement des capacités du modèle...");
      return;
    }
    onOpenCloudPicker();
  };

  const toggleToolExclusive = (toolId: ToolId, label: string) => {
    if (!supportsTools) {
      toast.warning("Ce modèle ne prend pas en charge les outils (tools).");
      return;
    }
    const isCurrentlyEnabled = pendingTools.includes(toolId);
    togglePendingTool(toolId);
    toast.success(
      isCurrentlyEnabled
        ? `${label} désactivé`
        : `${label} activé pour le prochain message`
    );
  };

  const isImageActive = pendingTools.includes("imageGenerate" as ToolId);
  const isAudioActive = pendingTools.includes("audioGenerate" as ToolId);
  const isWebActive = pendingTools.includes("webSearch" as ToolId);
  const isMemoryActive = pendingTools.includes("memory" as ToolId);
  const hasOtherToolsActive = pendingTools.some((id: ToolId) =>
    SELECTABLE_CHAT_TOOLS.includes(id as (typeof SELECTABLE_CHAT_TOOLS)[number])
  );

  const handleSelect = (id: AgentComposerActionId) => {
    switch (id) {
      case "deep-research":
        setDeepResearchOpen(true);
        return;
      case "files":
        handleDeviceUploadClick();
        return;
      case "library":
        handleCloudImportClick();
        return;
      case "image":
        if (isGhostMode) {
          toast.error("La génération d'image est indisponible en Mode fantôme");
          return;
        }
        toggleToolExclusive("imageGenerate", "Création d'image");
        return;
      case "audio":
        if (isGhostMode) {
          toast.error("La génération audio est indisponible en Mode fantôme");
          return;
        }
        toggleToolExclusive("audioGenerate", "Génération audio");
        return;
      case "web":
        toggleToolExclusive("webSearch", "Recherche sur le Web");
        return;
      case "memory":
        if (memoryAtLimit && !isMemoryActive) {
          toast.warning("Limite de mémoires atteinte.");
          return;
        }
        toggleToolExclusive("memory", "Mémoire");
        return;
      case "project":
        setProjectDialogOpen(true);
        return;
      case "tools":
        if (!supportsTools) {
          toast.warning("Ce modèle ne prend pas en charge les outils (tools).");
          return;
        }
        setToolsDialogOpen(true);
        return;
      default:
        return;
    }
  };

  return (
    <>
      <AgentPlusMenu
        activeIds={{
          audio: isAudioActive,
          image: isImageActive,
          memory: isMemoryActive,
          project: Boolean(pendingProject),
          tools: hasOtherToolsActive,
          web: isWebActive,
        }}
        availability={{
          capabilities: {
            ...currentCapabilities,
            tools: supportsTools,
          },
          flags: DEFAULT_AGENT_FLAGS,
          isGhostMode,
          memoryAtLimit,
          mode: "chat",
        }}
        disabled={status !== "ready" && status !== "error"}
        hasActiveSelection={pendingTools.length > 0 || Boolean(pendingProject)}
        onSelect={handleSelect}
        testId="plus-menu-button"
      />

      <DeepResearchDialogHost
        mode="chat"
        onOpenChange={setDeepResearchOpen}
        open={deepResearchOpen}
      />

      {/* Sélecteur de projet pour le prochain échange Chat */}
      <Dialog onOpenChange={setProjectDialogOpen} open={projectDialogOpen}>
        <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Relier à un projet</DialogTitle>
            <DialogDescription>
              Les nouvelles discussions seront associées au projet choisi.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            {isProjectsLoading ? (
              <p className="text-xs text-muted-foreground">
                Chargement des projets…
              </p>
            ) : projects.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Aucun projet disponible pour le moment.
              </p>
            ) : (
              <>
                {pendingProject ? (
                  <button
                    className="flex items-center justify-between rounded-xl border border-border/60 px-3 py-2 text-left text-sm transition-colors hover:bg-muted cursor-pointer"
                    onClick={() => {
                      clearPendingProject();
                      setProjectDialogOpen(false);
                    }}
                    type="button"
                  >
                    <span>Aucun projet</span>
                  </button>
                ) : null}
                {projects.map((project) => {
                  const selected = pendingProject?.id === project.id;
                  return (
                    <button
                      className={cn(
                        "flex items-center justify-between rounded-xl border px-3 py-2 text-left text-sm transition-colors cursor-pointer",
                        selected
                          ? "border-primary/40 bg-primary/10 font-medium"
                          : "border-border/60 hover:bg-muted"
                      )}
                      key={project.id}
                      onClick={() => {
                        setPendingProject({
                          color: project.color ?? undefined,
                          icon: project.icon ?? undefined,
                          id: project.id,
                          name: project.name,
                        });
                        setProjectDialogOpen(false);
                      }}
                      type="button"
                    >
                      <span className="truncate">{project.name}</span>
                      {selected ? (
                        <CheckIcon className="size-4 shrink-0 text-primary" />
                      ) : null}
                    </button>
                  );
                })}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Sélecteur des outils natifs disponibles en mode Chat */}
      <Dialog onOpenChange={setToolsDialogOpen} open={toolsDialogOpen}>
        <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Outils disponibles en mode Chat</DialogTitle>
            <DialogDescription>
              Activez ou désactivez les outils pour le prochain message.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {SELECTABLE_CHAT_TOOLS.map((toolId) => {
              const meta = TOOLS_META[toolId];
              if (!meta) {
                return null;
              }
              const Icon = meta.icon;
              const disabledInGhost =
                isGhostMode && isGhostExcludedChatTool(toolId);
              const active = pendingTools.includes(toolId);
              return (
                <button
                  className={cn(
                    "flex items-start gap-2.5 rounded-xl border p-2.5 text-left transition-colors cursor-pointer",
                    disabledInGhost
                      ? "cursor-not-allowed border-border/40 opacity-50"
                      : active
                        ? "border-primary/40 bg-primary/10"
                        : "border-border/60 hover:bg-muted/60"
                  )}
                  disabled={disabledInGhost}
                  key={toolId}
                  onClick={() => togglePendingTool(toolId)}
                  type="button"
                >
                  <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-1 text-xs font-semibold text-foreground">
                      <span className="truncate">{meta.label}</span>
                      {active ? (
                        <CheckIcon className="size-3.5 shrink-0 text-primary" />
                      ) : null}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-[11px] leading-snug text-muted-foreground">
                      {meta.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export const PlusMenuButton = memo(PurePlusMenuButton);
