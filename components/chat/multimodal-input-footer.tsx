"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import type { Dispatch, RefObject, SetStateAction } from "react";
import { AgentSelectorCompact } from "@/components/agents/agent-selector";
import { PromptInputFooter } from "@/components/ai-elements/prompt-input";
import { CloudFilePickerDialog } from "@/components/chat/cloud-file-picker-dialog";
import { ComposerSendButton } from "@/components/chat/composer-primitives";
import { ContextMeterPopover } from "@/components/chat/context-meter-popover";
import { PlusMenuButton } from "@/components/chat/input/plus-menu";
import { StopButton } from "@/components/chat/input/stop-button";
import { VoiceRecorderButton } from "@/components/chat/input/voice-recorder-button";
import { ModelSelectorCompact } from "@/components/chat/model-selector-compact";
import { QuizConfigDialog } from "@/components/chat/quiz-config-dialog";
import { SkillParamsDialog } from "@/components/chat/skill-params-dialog";
import { ChatVoiceButton } from "@/components/voice/chat-voice-button";
import { chatModels } from "@/lib/ai/models";
import type { Skill } from "@/lib/db/schema";
import type { Attachment, ChatMessage } from "@/lib/types";

export function MultimodalFooterBar({
  attachmentsCount,
  chatId,
  contextWindow,
  fileInputRef,
  input,
  isNewChatInput = false,
  isQuotaExhausted,
  memoryAtLimit,
  onModelChange,
  onOpenCloudPicker,
  quotedMessage,
  selectedModelId,
  setInput,
  setMessages,
  status,
  stop,
  supportsTools,
  textareaRef,
  uploadQueueCount,
}: {
  attachmentsCount: number;
  chatId: string;
  contextWindow?: number | null;
  fileInputRef: RefObject<HTMLInputElement | null>;
  input: string;
  isNewChatInput?: boolean;
  isQuotaExhausted: boolean;
  memoryAtLimit: boolean;
  onModelChange?: (modelId: string) => void;
  onOpenCloudPicker: () => void;
  quotedMessage: unknown;
  selectedModelId: string;
  setInput: Dispatch<SetStateAction<string>>;
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  status: UseChatHelpers<ChatMessage>["status"];
  stop: () => void;
  supportsTools: boolean;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  uploadQueueCount: number;
}) {
  return (
    <PromptInputFooter className="flex flex-wrap items-center justify-between gap-1.5 px-1 pb-1 pt-0 sm:gap-2">
      <div className="flex min-w-0 items-center gap-1">
        <PlusMenuButton
          fileInputRef={fileInputRef}
          memoryAtLimit={memoryAtLimit}
          onOpenCloudPicker={onOpenCloudPicker}
          selectedModelId={selectedModelId}
          status={status}
          supportsTools={supportsTools}
        />
      </div>

      <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1 sm:shrink-0 sm:flex-nowrap">
        <AgentSelectorCompact />
        <ModelSelectorCompact
          fallbackModels={chatModels}
          focusInputAfterSelect
          onModelChange={onModelChange}
          selectedModelId={selectedModelId}
        />
        <ContextMeterPopover
          chatId={chatId}
          contextWindow={contextWindow}
          draftText={input}
          isHome={isNewChatInput}
          modelId={selectedModelId}
        />
        <VoiceRecorderButton
          input={input}
          setInput={setInput}
          textareaRef={textareaRef}
        />
        <ChatVoiceButton
          chatId={chatId}
          disabled={isQuotaExhausted}
          selectedModelId={selectedModelId}
        />
        {status === "submitted" || status === "streaming" ? (
          <StopButton setMessages={setMessages} stop={stop} />
        ) : (
          <ComposerSendButton
            canSend={Boolean(
              input.trim() || attachmentsCount > 0 || quotedMessage
            )}
            loading={uploadQueueCount > 0}
            quotaExhausted={isQuotaExhausted}
            sendLabel="Envoyer le message"
            sendTestId="send-button"
            sendTitle={
              isQuotaExhausted
                ? "Quota hebdomadaire mAI atteint"
                : "Envoyer le message"
            }
            stopLabel="Arrêter la génération"
            type="submit"
          />
        )}
      </div>
    </PromptInputFooter>
  );
}

export function MultimodalOverlays({
  activeSkill,
  cloudPickerOpen,
  onCloseQuiz,
  onCloudAttachments,
  onSkillParamsSubmit,
  quizDialogOpen,
  setCloudPickerOpen,
  setSkillParamsDialogOpen,
  skillParamsDialogOpen,
}: {
  activeSkill: Skill | null;
  cloudPickerOpen: boolean;
  onCloseQuiz: () => void;
  onCloudAttachments: (attachments: Attachment[]) => void;
  onSkillParamsSubmit: (values: Record<string, string>) => void;
  quizDialogOpen: boolean;
  setCloudPickerOpen: (open: boolean) => void;
  setSkillParamsDialogOpen: (open: boolean) => void;
  skillParamsDialogOpen: boolean;
}) {
  return (
    <>
      <CloudFilePickerDialog
        onOpenChange={setCloudPickerOpen}
        onSelectAttachments={onCloudAttachments}
        open={cloudPickerOpen}
      />

      <SkillParamsDialog
        onOpenChange={setSkillParamsDialogOpen}
        onSubmit={onSkillParamsSubmit}
        open={skillParamsDialogOpen}
        skill={activeSkill}
      />

      <QuizConfigDialog isOpen={quizDialogOpen} onClose={onCloseQuiz} />
    </>
  );
}
