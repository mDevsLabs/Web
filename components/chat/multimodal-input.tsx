"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import equal from "fast-deep-equal";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  type Dispatch,
  memo,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { useWindowSize } from "usehooks-ts";
import { PromptInput } from "@/components/ai-elements/prompt-input";
import { composerShellChildClass } from "@/components/chat/composer-primitives";
import { AttachmentPreviewItem } from "@/components/chat/input/attachment-preview-item";
import {
  AgentChip,
  PendingToolsChips,
  ProjectChip,
  QuotedMessageChip,
  SkillChip,
} from "@/components/chat/input/context-chips";
import {
  EditingBanner,
  GhostBanner,
  NoToolsWarning,
  QuotaBanner,
} from "@/components/chat/input/input-banners";
import { MentionHighlightedTextarea } from "@/components/chat/input/mention-highlighted-textarea";
import { useComposerCatalogs } from "@/components/chat/input/use-composer-catalogs";
import { useDrafts } from "@/components/chat/input/use-drafts";
import { useModelCapabilities } from "@/components/chat/input/use-model-capabilities";
import { useMultimodalTriggerHandlers } from "@/components/chat/input/use-multimodal-handlers";
import { useQuotaMeter } from "@/components/chat/input/use-quota-meter";
import { MentionMenu } from "@/components/chat/mention-menu";
import {
  MultimodalFooterBar,
  MultimodalOverlays,
} from "@/components/chat/multimodal-input-footer";
import { PreviewAttachment } from "@/components/chat/preview-attachment";
import { getChatHistoryPaginationKey } from "@/components/chat/sidebar-history";
import {
  type SlashCommand,
  SlashCommandMenu,
} from "@/components/chat/slash-commands";
import { SuggestedActions } from "@/components/chat/suggested-actions";
import type { VisibilityType } from "@/components/chat/visibility-selector";
import { useActiveChat } from "@/hooks/use-active-chat";
import {
  MAX_FILES_PER_MESSAGE,
  useChatAttachments,
} from "@/hooks/use-chat-attachments";
import { useComposerTriggers } from "@/hooks/use-composer-triggers";
import { useProjects } from "@/hooks/use-projects";
import { useTier } from "@/hooks/use-tier";
import { markInFlightChat } from "@/lib/chat/in-flight";
import {
  formatQuotedMessagePrompt,
  type PendingQuotedMessage,
} from "@/lib/chat/quoted-message";
import type { Attachment, ChatMessage } from "@/lib/types";
import { cn } from "@/lib/utils";

function PureMultimodalInput({
  chatId,
  input,
  setInput,
  status,
  stop,
  attachments,
  setAttachments,
  messages,
  setMessages,
  sendMessage,
  className,
  selectedVisibilityType,
  selectedModelId,
  onModelChange,
  editingMessage,
  onCancelEdit,
  isLoading,
}: {
  chatId: string;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  status: UseChatHelpers<ChatMessage>["status"];
  stop: () => void;
  attachments: Attachment[];
  setAttachments: Dispatch<SetStateAction<Attachment[]>>;
  messages: UIMessage[];
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  sendMessage:
    | UseChatHelpers<ChatMessage>["sendMessage"]
    | (() => Promise<void>);
  className?: string;
  selectedVisibilityType: VisibilityType;
  selectedModelId: string;
  onModelChange?: (modelId: string) => void;
  editingMessage?: ChatMessage | null;
  onCancelEdit?: () => void;
  isLoading?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const isNewChatInput = !pathname?.includes("/chat/");
  const { setTheme, resolvedTheme } = useTheme();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { width } = useWindowSize();
  const hasAutoFocused = useRef(false);
  const isMobileWidth = width ? width < 768 : false;

  useEffect(() => {
    if (!hasAutoFocused.current && width && !isMobileWidth) {
      const timer = setTimeout(() => {
        textareaRef.current?.focus();
        hasAutoFocused.current = true;
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [width, isMobileWidth]);

  const [cloudPickerOpen, setCloudPickerOpen] = useState(false);
  const [quizDialogOpen, setQuizDialogOpen] = useState(false);

  const {
    pendingProject,
    setPendingProject,
    clearPendingProject,
    activeSkill,
    setActiveSkill,
    clearActiveSkill,
    activeAgent,
    setActiveAgent,
    clearActiveAgent,
    pendingTools,
    togglePendingTool,
    setPendingTools,
    clearPendingTools,
    setPendingCommand,
    setSkillParamValues,
    isGhostMode,
    toggleGhostMode,
    resetChat,
    clearPendingCommand,
  } = useActiveChat();
  const [quotedMessage, setQuotedMessage] =
    useState<PendingQuotedMessage | null>(null);
  const { clearCurrentDraft } = useDrafts({
    chatId,
    input,
    isNewChatInput,
    setAttachments,
    setInput,
    setPendingTools,
    setQuotedMessage,
    textareaRef,
  });

  const { isFree, raw: tierRaw } = useTier();
  const { projects, isLoading: isProjectsLoading } = useProjects();

  const { mutate: mutateGlobal } = useSWRConfig();
  const invalidateHistory = useCallback(
    () => mutateGlobal(unstable_serialize(getChatHistoryPaginationKey)),
    [mutateGlobal]
  );

  const {
    customCommands,
    customMentionCommands,
    installedPlugins,
    memoryAtLimit,
    memoryCount,
    memoryLimit,
    userAgents,
    userMcpServers,
    userSkills,
  } = useComposerCatalogs({
    activeAgentId: activeAgent?.id,
    isFree,
    tierRaw,
  });

  useEffect(() => {
    if (!pendingProject || projects.length === 0) {
      return;
    }
    const found = projects.find((p) => p.id === pendingProject.id);
    if (
      found &&
      (found.name !== pendingProject.name ||
        found.color !== pendingProject.color ||
        found.icon !== pendingProject.icon)
    ) {
      setPendingProject({
        color: found.color,
        icon: found.icon,
        id: found.id,
        name: found.name,
      });
    }
  }, [projects, pendingProject, setPendingProject]);

  const { costAiLimit, costAiUsed, costPercent, isQuotaExhausted } =
    useQuotaMeter();

  const {
    currentCapabilities,
    hasStrictCaps,
    hasVisionSupport,
    supportsTools,
  } = useModelCapabilities(selectedModelId);

  useEffect(() => {
    if (!supportsTools && pendingTools.length > 0) {
      clearPendingTools();
      toast.warning(
        "Outils désactivés : ce modèle ne prend pas en charge les outils (tools)."
      );
    }
  }, [supportsTools, pendingTools.length, clearPendingTools]);

  const {
    dismissUploadFailure,
    fileInputRef,
    uploadQueue,
    handleFileChange,
    handleCloudAttachments,
    resetUploadedBytes,
    uploadFailures,
  } = useChatAttachments({
    attachments,
    hasStrictCaps,
    hasVisionSupport,
    setAttachments,
    textareaRef,
  });

  const {
    handleCustomMention,
    handleMentionSuggestion,
    handleSlashCommand,
    resolveMention,
  } = useMultimodalTriggerHandlers({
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
    onOpenQuizConfig: () => setQuizDialogOpen(true),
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
  });

  const {
    closeMenus,
    filteredSlashCommands,
    customSlashCommands,
    handleMentionSelect,
    handleSlashSelect,
    handleTextareaKeyDown: handleSharedTextareaKeyDown,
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
    activeAgent,
    activeSkill,
    clearActiveAgent,
    clearActiveSkill,
    clearCurrentDraft,
    clearPendingProject,
    customCommands,
    customMentionCommands,
    input,
    installedPlugins,
    isFree,
    isNewChatInput,
    mcpServers: userMcpServers,
    memoryAtLimit,
    memoryLimit,
    mode: "chat",
    onCustomCommand: handleCustomMention,
    onSlashCommand: handleSlashCommand,
    onSuggestionSelect: handleMentionSuggestion,
    pendingProject,
    pendingTools,
    projects,
    resolveMention,
    setInput,
    skills: userSkills,
    supportsTools,
    textareaRef,
    togglePendingTool,
    userAgents,
  });

  const [skillParamsDialogOpen, setSkillParamsDialogOpen] = useState(false);

  const skillParamsList = useMemo(
    () =>
      Array.isArray((activeSkill as any)?.parameters)
        ? ((activeSkill as any).parameters as Array<{ name?: string }>).filter(
            (p) => p?.name
          )
        : [],
    [activeSkill]
  );

  const doSendCurrentMessage = useCallback(() => {
    markInFlightChat(chatId);
    if (!isGhostMode) {
      window.history.pushState(
        {},
        "",
        `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/chat/${chatId}`
      );
    }

    const outgoingText = quotedMessage
      ? formatQuotedMessagePrompt(quotedMessage, input)
      : input;

    sendMessage({
      parts: [
        ...attachments.map((attachment) => ({
          mediaType: attachment.contentType,
          name: attachment.name,
          pathname: attachment.pathname,
          type: "file" as const,
          url: attachment.url,
        })),
        {
          text: outgoingText,
          type: "text",
        },
      ],
      role: "user",
    });

    setAttachments([]);
    setInput("");
    setQuotedMessage(null);
    resetUploadedBytes();
    clearCurrentDraft();

    if (width && width > 768) {
      textareaRef.current?.focus();
    }
  }, [
    input,
    quotedMessage,
    setInput,
    attachments,
    sendMessage,
    setAttachments,
    width,
    chatId,
    isGhostMode,
    resetUploadedBytes,
    clearCurrentDraft,
  ]);

  const handleSkillParamsSubmit = useCallback(
    (values: Record<string, string>) => {
      setSkillParamValues(values);
      doSendCurrentMessage();
    },
    [doSendCurrentMessage, setSkillParamValues]
  );

  const submitForm = useCallback(() => {
    if (isQuotaExhausted) {
      toast.error(
        "Votre limite hebdomadaire d'usage mAI est atteinte (100%). Consultez les forfaits pour continuer."
      );
      return;
    }

    if (attachments.length > 0 && !hasVisionSupport && hasStrictCaps) {
      toast.error(
        "Ce modèle ne prend pas en charge les fichiers. Retirez les pièces jointes ou changez de modèle."
      );
      return;
    }

    if (attachments.length > MAX_FILES_PER_MESSAGE) {
      toast.error(
        `Maximum ${MAX_FILES_PER_MESSAGE} fichiers par message. Retirez des pièces jointes.`
      );
      return;
    }

    if (skillParamsList.length > 0) {
      setSkillParamsDialogOpen(true);
      return;
    }

    doSendCurrentMessage();
  }, [
    isQuotaExhausted,
    attachments,
    hasVisionSupport,
    hasStrictCaps,
    skillParamsList,
    doSendCurrentMessage,
  ]);

  useEffect(() => {
    if (hasVisionSupport || !hasStrictCaps) {
      return;
    }
    const handler = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes("Files")) {
        e.preventDefault();
        if (e.type === "drop") {
          toast.error(
            "Ce modèle ne prend pas en charge les fichiers. Changez de modèle pour glisser-déposer."
          );
        }
      }
    };
    const el = textareaRef.current?.closest("form") || document;
    el.addEventListener("dragover", handler as any);
    el.addEventListener("drop", handler as any);
    return () => {
      el.removeEventListener("dragover", handler as any);
      el.removeEventListener("drop", handler as any);
    };
  }, [hasVisionSupport, hasStrictCaps]);

  const handleSlashClose = useCallback(() => {
    closeMenus();
  }, [closeMenus]);

  const handleMentionClose = useCallback(() => {
    closeMenus();
  }, [closeMenus]);

  const handlePromptSubmit = useCallback(() => {
    if (mentionOpen || slashOpen) {
      return;
    }

    const exactSlash = input.trim().match(/^\/([\p{L}\p{N}_-]+)$/u);
    if (exactSlash) {
      const query = exactSlash[1].toLowerCase();
      const matches = (item: SlashCommand) =>
        item.name.toLowerCase() === query ||
        item.aliases?.some((alias) => alias.toLowerCase() === query);
      const command =
        filteredSlashCommands.find(
          (item) => item.action !== "custom" && matches(item)
        ) ?? filteredSlashCommands.find(matches);
      if (command) {
        handleSlashSelect(command);
        return;
      }
    }

    if (!input.trim() && attachments.length === 0 && !quotedMessage) {
      return;
    }
    if (attachments.length > 0 && !hasVisionSupport && hasStrictCaps) {
      toast.error(
        "Ce modèle ne prend pas en charge les fichiers. Retirez les pièces jointes ou changez de modèle."
      );
      return;
    }
    if (status === "ready" || status === "error") {
      submitForm();
    } else {
      toast.error("Attendez que le modèle termine sa réponse !");
    }
  }, [
    attachments.length,
    filteredSlashCommands,
    handleSlashSelect,
    hasVisionSupport,
    hasStrictCaps,
    input,
    mentionOpen,
    quotedMessage,
    slashOpen,
    status,
    submitForm,
  ]);

  const handleTextareaKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key === "Escape" && editingMessage && onCancelEdit) {
        event.preventDefault();
        onCancelEdit();
        return;
      }
      handleSharedTextareaKeyDown(event);
    },
    [editingMessage, handleSharedTextareaKeyDown, onCancelEdit]
  );

  const handleTextareaBlur = useCallback(() => {
    closeMenus();
  }, [closeMenus]);

  return (
    <div
      className={cn("relative flex w-full flex-col gap-3 md:gap-4", className)}
      data-app-update-blocked={
        status === "submitted" ||
        status === "streaming" ||
        input.trim().length > 0 ||
        Boolean(quotedMessage) ||
        attachments.length > 0 ||
        uploadQueue.length > 0 ||
        Boolean(editingMessage)
      }
    >
      {isGhostMode ? <GhostBanner toggleGhostMode={toggleGhostMode} /> : null}

      {pendingProject ? (
        <ProjectChip
          clearPendingProject={clearPendingProject}
          pendingProject={pendingProject}
        />
      ) : null}

      {activeAgent ? (
        <AgentChip
          activeAgent={activeAgent}
          clearActiveAgent={clearActiveAgent}
        />
      ) : null}
      {activeSkill ? (
        <SkillChip
          activeSkill={activeSkill}
          clearActiveSkill={clearActiveSkill}
        />
      ) : null}

      {quotedMessage ? (
        <QuotedMessageChip
          clearQuotedMessage={() => setQuotedMessage(null)}
          quotedMessage={quotedMessage}
        />
      ) : null}

      {costPercent >= 75 ? (
        <QuotaBanner
          costAiLimit={costAiLimit}
          costAiUsed={costAiUsed}
          costPercent={costPercent}
          tierLabel={tierRaw}
        />
      ) : null}

      {editingMessage && onCancelEdit ? (
        <EditingBanner onCancelEdit={onCancelEdit} />
      ) : null}

      {!editingMessage &&
        !isLoading &&
        messages.length === 0 &&
        attachments.length === 0 &&
        uploadQueue.length === 0 && (
          <SuggestedActions
            chatId={chatId}
            selectedVisibilityType={selectedVisibilityType}
            sendMessage={sendMessage}
          />
        )}

      <input
        accept={
          hasVisionSupport || !hasStrictCaps
            ? "image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain,text/markdown,text/csv,application/json"
            : ""
        }
        className="pointer-events-none fixed -top-4 -left-4 size-0.5 opacity-0"
        disabled={!hasVisionSupport && hasStrictCaps}
        multiple
        onChange={handleFileChange}
        ref={fileInputRef}
        tabIndex={-1}
        type="file"
      />

      <div className="relative">
        {slashOpen ? (
          <SlashCommandMenu
            context={{ isFree, isHome: isNewChatInput, mode: "chat" }}
            customCommands={customSlashCommands}
            id={slashMenuId}
            onClose={handleSlashClose}
            onSelect={handleSlashSelect}
            query={slashQuery}
            selectedIndex={slashIndex}
            supportsTools={supportsTools}
          />
        ) : null}
        {mentionOpen ? (
          <MentionMenu
            agents={userAgents}
            customCommands={customMentionCommands}
            id={mentionMenuId}
            isLoadingProjects={isProjectsLoading}
            mcpServers={userMcpServers}
            memoryAtLimit={memoryAtLimit}
            memoryCount={memoryCount}
            memoryLimit={memoryLimit}
            onClose={handleMentionClose}
            onSelect={handleMentionSelect}
            plugins={installedPlugins}
            projects={projects}
            query={mentionQuery}
            selectedIndex={mentionIndex}
            skills={userSkills}
            supportsTools={supportsTools}
          />
        ) : null}
      </div>

      {!supportsTools && <NoToolsWarning />}

      <PromptInput
        className={cn(
          composerShellChildClass,
          "[&>div]:p-2 [&>div]:has-[[data-slot=input-group-control]:focus-visible]:ring-0 [&>div]:has-[[data-slot=input-group-control]:focus-visible]:border-border/70 [&>div]:has-[[data-slot=input-group-control]:focus-visible]:outline-none"
        )}
        data-onboarding="chat-input"
        onSubmit={handlePromptSubmit}
      >
        {(attachments.length > 0 ||
          uploadQueue.length > 0 ||
          uploadFailures.length > 0) && (
          <div
            className="flex w-full self-start flex-row gap-2 overflow-x-auto px-4 pt-3 no-scrollbar"
            data-testid="attachments-preview"
          >
            {attachments.map((attachment) => (
              <AttachmentPreviewItem
                attachment={attachment}
                fileInputRef={fileInputRef}
                key={attachment.url}
                setAttachments={setAttachments}
              />
            ))}

            {uploadQueue.map((filename) => (
              <PreviewAttachment
                attachment={{
                  contentType: "",
                  name: filename,
                  url: "",
                }}
                isUploading={true}
                key={filename}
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
        )}

        {pendingTools.length > 0 ? (
          <PendingToolsChips
            clearPendingTools={clearPendingTools}
            input={input}
            pendingTools={pendingTools}
            setInput={setInput}
            togglePendingTool={togglePendingTool}
            userMcpServers={userMcpServers}
            variant="icons"
          />
        ) : null}

        <MentionHighlightedTextarea
          agents={userAgents}
          aria-label={
            editingMessage ? "Modifier votre message" : "Message à mAI"
          }
          data-testid="multimodal-input"
          mcpServers={userMcpServers}
          name="message"
          {...textareaProps}
          onBlur={handleTextareaBlur}
          onKeyDown={handleTextareaKeyDown}
          placeholder={
            editingMessage ? "Modifier votre message..." : "Poser une question"
          }
          plugins={installedPlugins}
          skills={userSkills}
          submitFormOnEnter
          textareaRef={textareaRef}
          topPaddingClass={
            pendingTools.length > 0 ||
            attachments.length > 0 ||
            uploadQueue.length > 0
              ? "pt-1.5"
              : "pt-3.5"
          }
          value={input}
        />
        <MultimodalFooterBar
          attachmentsCount={attachments.length}
          chatId={chatId}
          contextWindow={currentCapabilities?.contextWindow}
          fileInputRef={fileInputRef}
          input={input}
          isNewChatInput={isNewChatInput}
          isQuotaExhausted={isQuotaExhausted}
          memoryAtLimit={memoryAtLimit}
          onModelChange={onModelChange}
          onOpenCloudPicker={() => setCloudPickerOpen(true)}
          quotedMessage={quotedMessage}
          selectedModelId={selectedModelId}
          setInput={setInput}
          setMessages={setMessages}
          status={status}
          stop={stop}
          supportsTools={supportsTools}
          textareaRef={textareaRef}
          uploadQueueCount={uploadQueue.length}
        />
      </PromptInput>

      <MultimodalOverlays
        activeSkill={activeSkill}
        cloudPickerOpen={cloudPickerOpen}
        onCloseQuiz={() => setQuizDialogOpen(false)}
        onCloudAttachments={handleCloudAttachments}
        onSkillParamsSubmit={handleSkillParamsSubmit}
        quizDialogOpen={quizDialogOpen}
        setCloudPickerOpen={setCloudPickerOpen}
        setSkillParamsDialogOpen={setSkillParamsDialogOpen}
        skillParamsDialogOpen={skillParamsDialogOpen}
      />
    </div>
  );
}

export const MultimodalInput = memo(
  PureMultimodalInput,
  (prevProps, nextProps) => {
    if (prevProps.input !== nextProps.input) {
      return false;
    }
    if (prevProps.status !== nextProps.status) {
      return false;
    }
    if (!equal(prevProps.attachments, nextProps.attachments)) {
      return false;
    }
    if (prevProps.selectedVisibilityType !== nextProps.selectedVisibilityType) {
      return false;
    }
    if (prevProps.selectedModelId !== nextProps.selectedModelId) {
      return false;
    }
    if (prevProps.editingMessage !== nextProps.editingMessage) {
      return false;
    }
    if (prevProps.isLoading !== nextProps.isLoading) {
      return false;
    }
    if (prevProps.messages.length !== nextProps.messages.length) {
      return false;
    }

    return true;
  }
);
