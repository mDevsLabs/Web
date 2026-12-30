"use client";

import { ArrowUpIcon, PaperclipIcon } from "@mdevs/icons";
import { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { AgentComposerChips } from "@/components/agent/composer/agent-composer-chips";
import {
  AgentProjectPicker,
  AgentToolsPicker,
} from "@/components/agent/composer/agent-option-pickers";
import { AgentPlusMenu } from "@/components/agent/composer/agent-plus-menu";
import {
  type AgentComposerSlashSideEffect,
  useAgentComposerTriggersHandlers,
} from "@/components/agent/composer/use-agent-composer-handlers";
import { ExecutionTargetDropdown } from "@/components/agent/execution-target-dropdown";
import type { SelectedExecutionTarget } from "@/components/agent/execution-target-picker";
import { AgentSelectorCompact } from "@/components/agents/agent-selector";
import { CloudFilePickerDialog } from "@/components/chat/cloud-file-picker-dialog";
import {
  ComposerActionsRow,
  ComposerSendButton,
  ComposerShell,
} from "@/components/chat/composer-primitives";
import { ContextMeterPopover } from "@/components/chat/context-meter-popover";
import { MentionHighlightedTextarea } from "@/components/chat/input/mention-highlighted-textarea";
import { VoiceRecorderButton } from "@/components/chat/input/voice-recorder-button";
import { MentionMenu } from "@/components/chat/mention-menu";
import {
  ModelSelectorCompact,
  type SharedModel,
} from "@/components/chat/model-selector-compact";
import { PreviewAttachment } from "@/components/chat/preview-attachment";
import { SkillParamsDialog } from "@/components/chat/skill-params-dialog";
import { SlashCommandMenu } from "@/components/chat/slash-commands";
import { DeepResearchDialogHost } from "@/components/research/deep-research-dialog-host";
import { useActiveChat } from "@/hooks/use-active-chat";
import type {
  AgentRequestOptions,
  AgentToolMode,
} from "@/hooks/use-agent-chat";
import {
  MAX_FILES_PER_MESSAGE,
  useChatAttachments,
} from "@/hooks/use-chat-attachments";
import { useComposerTriggers } from "@/hooks/use-composer-triggers";
import type { ProjectLite } from "@/hooks/use-projects";
import { useProjects } from "@/hooks/use-projects";
import { useSharedDraft } from "@/hooks/use-shared-draft";
import { useTier } from "@/hooks/use-tier";
import { AGENT_HOME_PLACEHOLDER } from "@/lib/agent/channel";
import type { AgentFlags } from "@/lib/agent/flags";
import type { AgentComposerActionId } from "@/lib/agent/ui/composer-actions";
import type { ModelCapabilities } from "@/lib/ai/registry/capabilities";
import { resolveReasoningEffort } from "@/lib/ai/registry/capabilities";
import {
  DEFAULT_REASONING_LEVEL,
  type ReasoningLevel,
} from "@/lib/ai/registry/reasoning";
import { asArray, jsonArray, jsonObject } from "@/lib/api/client-fetch";
import type { Agent, McpServer, Skill } from "@/lib/db/schema";
import type { PluginCatalogEntry } from "@/lib/plugins/core/types";
import type { Attachment } from "@/lib/types";
import { cn } from "@/lib/utils";

export type { AgentComposerSlashSideEffect };

export type AgentComposerSubmit = {
  attachments: Attachment[];
  options: AgentRequestOptions;
  text: string;
};

/**
 * Compositeur unifié Agent / Plan : s'adapte aux capacités du modèle et aux
 * fonctionnalités actives tout en laissant la validation définitive au serveur.
 */
export function AgentComposer({
  capabilities,
  chatId,
  className,
  defaultReasoningLevel = DEFAULT_REASONING_LEVEL,
  executionTarget = { kind: "cloud" },
  executionTargetLocked = false,
  flags,
  isRunning,
  mode = "agent",
  modelId,
  modelIsCompatible = true,
  models,
  modelsCapabilities,
  onExecutionTargetChange,
  onModelChange,
  onOptionsChange,
  onProjectChange,
  onSlashSideEffect,
  onStop,
  onSubmit,
  options,
  placeholder = AGENT_HOME_PLACEHOLDER,
  project,
  queueCount = 0,
}: {
  capabilities: ModelCapabilities;
  chatId?: string | null;
  className?: string;
  defaultReasoningLevel?: ReasoningLevel;
  executionTarget?: SelectedExecutionTarget;
  executionTargetLocked?: boolean;
  flags: AgentFlags;
  isRunning: boolean;
  mode?: "agent" | "plan";
  modelId: string;
  modelIsCompatible?: boolean;
  models: SharedModel[];
  modelsCapabilities?: Record<string, ModelCapabilities>;
  onExecutionTargetChange?: (next: SelectedExecutionTarget) => void;
  onModelChange: (modelId: string) => void;
  onOptionsChange: (patch: Partial<AgentRequestOptions>) => void;
  onProjectChange: (project: ProjectLite | null) => void;
  onSlashSideEffect: AgentComposerSlashSideEffect;
  onStop: () => void;
  onSubmit: (payload: AgentComposerSubmit) => void;
  options: AgentRequestOptions;
  placeholder?: string;
  project: ProjectLite | null;
  queueCount?: number;
}) {
  const { input, setInput } = useActiveChat();
  const { attachments, setAttachments } = useSharedDraft();
  const [openPicker, setOpenPicker] = useState<
    AgentComposerActionId | "reasoning" | null
  >(null);
  const [isCloudPickerOpen, setIsCloudPickerOpen] = useState(false);
  const [deepResearchOpen, setDeepResearchOpen] = useState(false);
  const [skillParamsDialogOpen, setSkillParamsDialogOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { isFree } = useTier();

  const supportsFiles =
    capabilities.file || capabilities.image || capabilities.vision;
  const maxFiles = Math.min(
    supportsFiles ? capabilities.maxFiles : 0,
    MAX_FILES_PER_MESSAGE
  );

  const {
    dismissUploadFailure,
    fileInputRef,
    handleCloudAttachments,
    handleFileChange,
    removeAttachment,
    uploadFailures,
    uploadQueue,
  } = useChatAttachments({
    attachments,
    hasStrictCaps: true,
    hasVisionSupport: supportsFiles,
    setAttachments,
    textareaRef,
  });

  const showReasoning = Boolean(
    flags["agent.reasoning"] && capabilities.reasoning
  );
  const _reasoning = resolveReasoningEffort({
    capabilities,
    preferred: options.reasoningLevel ?? defaultReasoningLevel,
  });
  const _reasoningLevels = showReasoning ? capabilities.reasoningLevels : [];

  const { projects: allProjects } = useProjects();
  const { data: userSkillsData } = useSWR<Skill[]>(
    "/api/skills",
    (url: string) => jsonArray<Skill>(url),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const skills = useMemo(
    () => asArray<Skill>(userSkillsData),
    [userSkillsData]
  );
  const selectedSkill = useMemo(
    () => skills.find((skill) => skill.id === options.skillId) ?? null,
    [options.skillId, skills]
  );
  const selectedSkillHasParams = useMemo(
    () =>
      Array.isArray((selectedSkill as any)?.parameters) &&
      (selectedSkill as any).parameters.length > 0,
    [selectedSkill]
  );

  const { data: userAgentsData } = useSWR<{
    agents: Agent[];
    limit: number | null;
  }>(
    "/api/agents",
    (url: string) => jsonObject<{ agents: Agent[]; limit: number | null }>(url),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const agents = useMemo(
    () => asArray<Agent>(userAgentsData?.agents),
    [userAgentsData]
  );
  const { data: mcpData } = useSWR<{ servers: McpServer[] }>(
    flags["agent.mcp"] ? "/api/mcp" : null,
    (url: string) => jsonObject<{ servers: McpServer[] }>(url),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const userMcpServers = useMemo(
    () => asArray<McpServer>(mcpData?.servers),
    [mcpData]
  );
  const { data: pluginData } = useSWR<{ plugins: PluginCatalogEntry[] }>(
    flags["agent.plugins"] ? "/api/plugins" : null,
    (url: string) => jsonObject<{ plugins: PluginCatalogEntry[] }>(url),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const userPlugins = useMemo(
    () =>
      asArray<PluginCatalogEntry>(pluginData?.plugins).filter(
        (plugin) => plugin.installed && plugin.enabled
      ),
    [pluginData]
  );

  const { handleMentionSelection, handleSlashSelection } =
    useAgentComposerTriggersHandlers({
      chatId,
      mcpServerIds: options.mcpServerIds,
      mode,
      modelId,
      onOptionsChange,
      onProjectChange,
      onSlashSideEffect,
    });

  const {
    closeMenus,
    handleMentionSelect: insertMentionToken,
    mentionIndex,
    mentionMenuId,
    mentionOpen,
    mentionQuery,
    slashIndex,
    slashMenuId,
    slashOpen,
    slashQuery,
    textareaProps,
  } = useComposerTriggers({
    activeSkill: selectedSkill,
    clearActiveSkill: () =>
      onOptionsChange({ skillId: null, skillParams: null }),
    clearPendingProject: () => onProjectChange(null),
    input,
    installedPlugins: userPlugins,
    isFree,
    isNewChatInput: true,
    mcpServers: userMcpServers,
    mode: "agent",
    onSlashCommand: handleSlashSelection,
    onSuggestionSelect: handleMentionSelection,
    pendingProject: project ? { name: project.name } : null,
    pendingTools: options.mcpServerIds.map((serverId) => `mcp:${serverId}`),
    projects: allProjects,
    setInput,
    skills,
    supportsTools: capabilities.tools,
    textareaRef,
    togglePendingTool: (toolId) => {
      if (!toolId.startsWith("mcp:")) return;
      const serverId = toolId.slice(4);
      onOptionsChange({
        mcpServerIds: options.mcpServerIds.includes(serverId)
          ? options.mcpServerIds.filter((id) => id !== serverId)
          : [...options.mcpServerIds, serverId],
      });
    },
    userAgents: agents,
  });

  const sendTask = useCallback(
    (skillParams: Record<string, string> | null = options.skillParams) => {
      const text = input.trim();
      if (!text && attachments.length === 0) {
        return;
      }
      onSubmit({
        attachments,
        options: {
          ...options,
          projectId: project?.id ?? null,
          skillParams,
        },
        text,
      });
      onOptionsChange({ mcpServerIds: [], skillId: null, skillParams: null });
      setInput("");
      setAttachments([]);
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
    },
    [
      attachments,
      input,
      onOptionsChange,
      onSubmit,
      options,
      project?.id,
      setAttachments,
      setInput,
    ]
  );

  const submit = useCallback(() => {
    const text = input.trim();
    if (!text && attachments.length === 0) {
      return;
    }
    if (selectedSkillHasParams) {
      setSkillParamsDialogOpen(true);
      return;
    }
    sendTask();
  }, [attachments.length, input, selectedSkillHasParams, sendTask]);

  const handleSkillParamsSubmit = useCallback(
    (values: Record<string, string>) => {
      setSkillParamsDialogOpen(false);
      sendTask(values);
    },
    [sendTask]
  );

  const canSend =
    modelIsCompatible && (input.trim().length > 0 || attachments.length > 0);

  const handleTextareaKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      textareaProps.onKeyDown?.(event);
      if (
        event.defaultPrevented ||
        event.key !== "Enter" ||
        event.shiftKey ||
        event.nativeEvent.isComposing ||
        mentionOpen ||
        slashOpen ||
        !canSend
      ) {
        return;
      }
      event.preventDefault();
      submit();
    },
    [canSend, mentionOpen, slashOpen, submit, textareaProps.onKeyDown]
  );

  const resize = useCallback(() => {
    const element = textareaRef.current;
    if (!element) {
      return;
    }
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 320)}px`;
  }, []);

  const handleAction = useCallback(
    (id: AgentComposerActionId) => {
      switch (id) {
        case "deep-research":
          setDeepResearchOpen(true);
          return;
        case "audio":
          if (mode === "plan") {
            toast.info(
              "Création audio indisponible en mode Plan (lecture seule)."
            );
            return;
          }
          onOptionsChange({ audioEnabled: !options.audioEnabled });
          toast.success(
            options.audioEnabled
              ? "Création audio désactivée."
              : "Création audio activée pour la prochaine tâche."
          );
          return;
        case "image":
          if (mode === "plan") {
            toast.info(
              "Création d'image indisponible en mode Plan (lecture seule)."
            );
            return;
          }
          onOptionsChange({ imageEnabled: !options.imageEnabled });
          toast.success(
            options.imageEnabled
              ? "Création d'image désactivée."
              : "Création d'image activée pour la prochaine tâche."
          );
          return;
        case "memory":
          if (mode === "plan") {
            toast.info(
              "Mémoire en écriture indisponible en mode Plan (lecture seule)."
            );
            return;
          }
          onOptionsChange({ memoryEnabled: !options.memoryEnabled });
          toast.success(
            options.memoryEnabled
              ? "Mémoire désactivée."
              : "Mémoire activée pour la prochaine tâche."
          );
          return;
        case "web":
          onOptionsChange({ forceWeb: !options.forceWeb });
          toast.success(
            options.forceWeb
              ? "Recherche Web désactivée."
              : "Recherche Web activée pour la prochaine tâche."
          );
          return;
        default:
          break;
      }

      if (id === "files") {
        if (!supportsFiles) {
          toast.error("Ce modèle ne prend pas en charge ce type de fichier.");
          return;
        }
        if (attachments.length >= maxFiles) {
          toast.error(`Maximum ${maxFiles} fichiers par tâche.`);
          return;
        }
        fileInputRef.current?.click();
        return;
      }
      if (id === "library") {
        if (!supportsFiles) {
          toast.error("Ce modèle ne prend pas en charge ce type de fichier.");
          return;
        }
        setIsCloudPickerOpen(true);
        return;
      }
      setOpenPicker((current) => (current === id ? null : id));
    },
    [
      attachments.length,
      fileInputRef,
      maxFiles,
      mode,
      onOptionsChange,
      options.audioEnabled,
      options.forceWeb,
      options.imageEnabled,
      options.memoryEnabled,
      supportsFiles,
    ]
  );

  const pickerOpenChange = useCallback(
    (id: AgentComposerActionId | "reasoning") => (open: boolean) =>
      setOpenPicker((current) => (open ? id : current === id ? null : current)),
    []
  );

  return (
    <div className={cn("flex w-full flex-col gap-2", className)}>
      <input
        accept="image/*,application/pdf,text/*,.csv,.json,.docx"
        className="hidden"
        multiple={maxFiles > 1}
        onChange={handleFileChange}
        ref={fileInputRef}
        type="file"
      />

      <div className="relative">
        {slashOpen ? (
          <SlashCommandMenu
            context={{ isFree: false, isHome: true, mode: "agent" }}
            customCommands={[]}
            id={slashMenuId}
            onClose={closeMenus}
            onSelect={handleSlashSelection}
            query={slashQuery}
            selectedIndex={slashIndex}
            supportsTools={capabilities.tools}
          />
        ) : null}
        {mentionOpen ? (
          <MentionMenu
            agents={agents}
            customCommands={[]}
            id={mentionMenuId}
            isLoadingProjects={false}
            mcpServers={userMcpServers}
            memoryAtLimit={false}
            onClose={closeMenus}
            onSelect={insertMentionToken}
            plugins={userPlugins}
            projects={allProjects as never}
            query={mentionQuery}
            selectedIndex={mentionIndex}
            skills={skills}
            supportsTools={capabilities.tools}
          />
        ) : null}
      </div>

      <ComposerShell className="p-2">
        {attachments.length > 0 ||
        uploadQueue.length > 0 ||
        uploadFailures.length > 0 ? (
          <div className="flex flex-wrap gap-2 px-2 pt-2">
            {attachments.map((attachment, index) => (
              <PreviewAttachment
                attachment={attachment}
                key={`${attachment.url}-${index}`}
                onRemove={() => removeAttachment(index)}
              />
            ))}
            {uploadFailures.map((failure) => (
              <PreviewAttachment
                attachment={{ contentType: "", name: failure.name, url: "" }}
                errorMessage={failure.message}
                key={`echec-${failure.name}`}
                onRemove={() => dismissUploadFailure(failure.name)}
              />
            ))}
          </div>
        ) : null}

        <MentionHighlightedTextarea
          agents={agents}
          aria-label={
            isRunning
              ? "Ajouter un message à la file d'attente"
              : mode === "plan"
                ? "Décrire la demande pour le mode Plan"
                : "Décrire la tâche à confier à Agent"
          }
          data-testid="agent-composer-input"
          mcpServers={userMcpServers}
          {...textareaProps}
          onInput={resize}
          onKeyDown={handleTextareaKeyDown}
          placeholder={
            isRunning
              ? queueCount > 0
                ? `Ajouter un autre message à la file (${queueCount} en attente)…`
                : "Ajouter un message à la file d'attente pendant l'exécution…"
              : placeholder
          }
          plugins={userPlugins}
          skills={skills}
          textareaRef={textareaRef}
          topPaddingClass={
            attachments.length > 0 ||
            uploadQueue.length > 0 ||
            uploadFailures.length > 0
              ? "pt-1.5"
              : "pt-3.5"
          }
          value={input}
        />

        <ComposerActionsRow className="px-1 pb-1">
          <div className="flex min-w-0 items-center gap-1">
            <AgentPlusMenu
              activeIds={{
                audio: options.audioEnabled,
                image: options.imageEnabled,
                memory: options.memoryEnabled,
                project: Boolean(project),
                tools: options.toolMode !== "auto",
                web: options.forceWeb,
              }}
              availability={{
                capabilities,
                flags,
                mode,
              }}
              disabled={false}
              onSelect={handleAction}
            />
          </div>

          <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1 sm:shrink-0 sm:flex-nowrap">
            <AgentSelectorCompact
              disabled={isRunning}
              testId="agent-composer-assistant-selector"
            />
            <ModelSelectorCompact
              capabilities={
                modelsCapabilities
                  ? { ...modelsCapabilities, [modelId]: capabilities }
                  : { [modelId]: capabilities }
              }
              fallbackToFirst={false}
              models={models}
              onModelChange={onModelChange}
              onReasoningLevelChange={(level) =>
                onOptionsChange({ reasoningLevel: level })
              }
              placeholder="Modèle d'IA"
              reasoningLevel={options.reasoningLevel ?? defaultReasoningLevel}
              selectedModelId={modelId}
            />
            <ContextMeterPopover
              chatId={chatId}
              contextWindow={capabilities.contextWindow}
              draftText={input}
              isHome={!chatId}
              modelId={modelId}
            />
            <VoiceRecorderButton
              input={input}
              setInput={setInput}
              textareaRef={textareaRef}
            />
            {isRunning && canSend ? (
              <button
                aria-label="Ajouter à la file d'attente"
                className="inline-flex h-11 cursor-pointer touch-manipulation items-center gap-1 rounded-full border border-border/60 bg-secondary px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted sm:h-8"
                data-testid="agent-enqueue-button"
                onClick={submit}
                title="Ajouter ce message à la file d'attente (Entrée)"
                type="button"
              >
                <ArrowUpIcon className="size-3.5" />
                <span>En file</span>
              </button>
            ) : null}
            <ComposerSendButton
              canSend={canSend}
              loading={uploadQueue.length > 0}
              onSend={submit}
              onStop={onStop}
              running={isRunning}
              sendLabel={
                mode === "plan"
                  ? "Lancer la planification"
                  : "Confier la tâche à Agent"
              }
              sendTestId="agent-send-button"
              sendTitle={
                modelIsCompatible
                  ? mode === "plan"
                    ? "Lancer la planification"
                    : "Confier la tâche à Agent"
                  : "Choisissez un modèle compatible avec Agent"
              }
              stopLabel={mode === "plan" ? "Arrêter Plan" : "Arrêter Agent"}
              stopTestId="agent-stop-button"
              stopTitle={mode === "plan" ? "Arrêter Plan" : "Arrêter Agent"}
              type="button"
            />
          </div>
        </ComposerActionsRow>
      </ComposerShell>

      <AgentComposerChips
        mode={mode}
        onOptionsChange={onOptionsChange}
        options={options}
      />

      <div className="flex flex-wrap items-center gap-1.5 px-1">
        {onExecutionTargetChange ? (
          <ExecutionTargetDropdown
            canUseRemote={!isFree}
            disabled={isRunning}
            locked={executionTargetLocked}
            mode={mode}
            onChange={onExecutionTargetChange}
            value={executionTarget}
          />
        ) : null}
        {flags["agent.projects"] ? (
          <AgentProjectPicker
            onChange={onProjectChange}
            onOpenChange={pickerOpenChange("project")}
            open={openPicker === "project"}
            projectId={project?.id ?? null}
          />
        ) : null}
        {flags["agent.files"] ? (
          supportsFiles ? (
            <button
              className="flex min-h-11 cursor-pointer touch-manipulation items-center gap-1.5 rounded-full border border-border/40 bg-card/60 px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:min-h-0"
              onClick={() => setIsCloudPickerOpen(true)}
              type="button"
            >
              <PaperclipIcon className="size-3.5" />
              Fichiers
            </button>
          ) : (
            <span
              className="rounded-full border border-border/40 bg-muted/50 px-2.5 py-1 text-xs text-muted-foreground"
              title="Ce modèle ne prend pas en charge ce type de fichier."
            >
              Fichiers indisponibles
            </span>
          )
        ) : null}
        <AgentToolsPicker
          enabledCategories={options.enabledCategories}
          flags={flags}
          onChange={({ enabledCategories, toolMode }) =>
            onOptionsChange({
              enabledCategories,
              toolMode: toolMode as AgentToolMode,
            })
          }
          onOpenChange={pickerOpenChange("tools")}
          open={openPicker === "tools"}
          toolMode={options.toolMode}
        />
      </div>

      <CloudFilePickerDialog
        onOpenChange={setIsCloudPickerOpen}
        onSelectAttachments={handleCloudAttachments}
        open={isCloudPickerOpen}
      />

      <DeepResearchDialogHost
        initialQuery={input.trim()}
        mode={mode}
        onOpenChange={setDeepResearchOpen}
        open={deepResearchOpen}
      />

      <SkillParamsDialog
        onOpenChange={setSkillParamsDialogOpen}
        onSubmit={handleSkillParamsSubmit}
        open={skillParamsDialogOpen}
        skill={selectedSkill}
      />
    </div>
  );
}
