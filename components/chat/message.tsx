"use client";
import type { UseChatHelpers } from "@ai-sdk/react";
import { useMemo } from "react";
import type { AgentUserInputSubmit } from "@/components/agent/agent-user-input-card";
import { RetryDropdown } from "@/components/common/retry-dropdown";
import { isToolMessagePart } from "@/lib/ai/tools/display";
import type { Vote } from "@/lib/db/schema";
import type { ChatMessage } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useDataStream } from "./data-stream-provider";
import { SparklesIcon } from "./icons";
import { MessageActions } from "./message-actions";
import { WaitingText } from "./message-helpers";
import { MessagePartItem } from "./message-part-item";
import { MessageToolsSummary } from "./message-tools-summary";
import { PreviewAttachment } from "./preview-attachment";

const PurePreviewMessage = ({
  addToolApprovalResponse,
  allMessages,
  chatId,
  message,
  vote,
  isLoading,
  setMessages,
  regenerate,
  onRegenerateTruncated,
  isReadonly,
  requiresScrollPadding: _requiresScrollPadding,
  onEdit,
  searchQuery,
  isCurrentMatch,
  submitUserInputAnswer,
}: {
  addToolApprovalResponse: UseChatHelpers<ChatMessage>["addToolApprovalResponse"];
  allMessages?: ChatMessage[];
  // Réponse à une question Agent: le serveur valide, persiste puis relance le
  // MÊME run. Absent côté Chat, où la clarification reste locale au message.
  submitUserInputAnswer?: AgentUserInputSubmit;
  chatId: string;
  message: ChatMessage;
  vote: Vote | undefined;
  isLoading: boolean;
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  regenerate: UseChatHelpers<ChatMessage>["regenerate"];
  onRegenerateTruncated?: (params: {
    removedMessages: ChatMessage[];
    targetMessageId: string;
  }) => void;
  isReadonly: boolean;
  requiresScrollPadding: boolean;
  onEdit?: (message: ChatMessage) => void;
  searchQuery?: string;
  isCurrentMatch?: boolean;
}) => {
  // `parts` est `notNull` en base et toujours un tableau côté SDK, mais c'était la
  // SEULE lecture non gardée de ce fichier: une ligne malformée suffisait à
  // faire tomber le segment de route entier — donc la conversation, le
  // compositeur et l'historique avec. Toute lecture passe par cette liste.
  const messageParts = message.parts ?? [];

  const attachmentsFromMessage = messageParts.filter(
    (part) => part.type === "file"
  );

  useDataStream();

  const isUser = message.role === "user";
  const isAssistant = message.role === "assistant";

  const hasAnyContent = messageParts.some(
    (part) =>
      (part.type === "text" && part.text?.trim().length > 0) ||
      (part.type === "reasoning" &&
        "text" in part &&
        part.text?.trim().length > 0) ||
      isToolMessagePart(part)
  );
  const isThinking = isAssistant && isLoading && !hasAnyContent;

  const attachments = attachmentsFromMessage.length > 0 && (
    <div
      className="flex flex-row justify-end gap-2"
      data-testid={"message-attachments"}
    >
      {attachmentsFromMessage.map((attachment) => (
        <PreviewAttachment
          attachment={{
            contentType: attachment.mediaType,
            name: attachment.filename ?? "file",
            pathname: (attachment as { pathname?: string }).pathname,
            url: attachment.url,
          }}
          key={attachment.url}
        />
      ))}
    </div>
  );

  const mergedReasoning = messageParts.reduce(
    (acc, part) => {
      if (part.type === "reasoning" && part.text?.trim().length > 0) {
        return {
          isStreaming: "state" in part ? part.state === "streaming" : false,
          rendered: false,
          text: acc.text ? `${acc.text}\n\n${part.text}` : part.text,
        };
      }
      return acc;
    },
    { isStreaming: false, rendered: false, text: "" }
  ) ?? { isStreaming: false, rendered: false, text: "" };

  // Fin prématurée: le stream s'est arrêté juste après l'appel d'un outil,
  // sans résultat ni continuation (ex. le modèle annonce une recherche puis plus rien).
  const interruptedAfterToolCall = useMemo(() => {
    if (!isAssistant || isLoading) {
      return false;
    }
    const last = messageParts.at(-1);
    if (!last) {
      return false;
    }
    const lastType = last.type as string;
    if (!lastType.startsWith("tool-") && lastType !== "dynamic-tool") {
      return false;
    }
    const state = (last as { state?: string }).state;
    return (
      state === "input-available" ||
      state === "input-streaming" ||
      state === "approval-responded"
    );
  }, [isAssistant, isLoading, messageParts]);

  const parts = messageParts.map((part, index) => (
    <MessagePartItem
      addToolApprovalResponse={addToolApprovalResponse}
      chatId={chatId}
      hasAnyContent={hasAnyContent}
      index={index}
      isCurrentMatch={isCurrentMatch}
      isLoading={isLoading}
      isReadonly={isReadonly}
      key={`message-${message.id}-part-${index}`}
      mergedReasoning={mergedReasoning}
      message={message}
      messageParts={messageParts}
      part={part}
      regenerate={regenerate}
      searchQuery={searchQuery}
      submitUserInputAnswer={submitUserInputAnswer}
    />
  ));

  const actions = !isReadonly && (
    <MessageActions
      allMessages={allMessages}
      chatId={chatId}
      isLoading={isLoading}
      key={`action-${message.id}`}
      message={message}
      onEdit={onEdit ? () => onEdit(message) : undefined}
      onRegenerateTruncated={onRegenerateTruncated}
      onSetMessages={setMessages}
      vote={vote}
    />
  );

  const content = isThinking ? (
    <WaitingText />
  ) : (
    <>
      {attachments}
      {isAssistant && (
        <MessageToolsSummary messageId={message.id} parts={messageParts} />
      )}
      {parts}
      {interruptedAfterToolCall && !isReadonly && (
        <div className="flex items-center gap-2 rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 text-[12px] text-warning">
          <span className="min-w-0 flex-1">
            La réponse s'est interrompue avant le résultat de l'outil.
          </span>
          <RetryDropdown
            align="end"
            label="Réessayer"
            onSelect={(variant) =>
              regenerate(
                variant === "default"
                  ? undefined
                  : { body: { regenerateVariant: variant } }
              )
            }
            variant="link"
          />
        </div>
      )}
      {actions}
    </>
  );

  return (
    <div
      className={cn(
        "group/message w-full",
        isAssistant
          ? "message-fade-in"
          : "animate-[fade-up_0.25s_cubic-bezier(0.22,1,0.36,1)]"
      )}
      data-role={message.role}
      data-testid={`message-${message.role}`}
    >
      <div
        className={cn(
          isUser ? "flex flex-col items-end gap-2" : "flex items-start gap-3"
        )}
      >
        {isAssistant && (
          <div className="flex h-[calc(13px*1.65)] shrink-0 items-center">
            <div className="flex size-7 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground ring-1 ring-border/50">
              <SparklesIcon size={13} />
            </div>
          </div>
        )}
        {isAssistant ? (
          <div className="flex min-w-0 flex-1 flex-col gap-2">{content}</div>
        ) : (
          content
        )}
      </div>
    </div>
  );
};

export const PreviewMessage = PurePreviewMessage;

export const ThinkingMessage = () => (
  <div
    className="group/message w-full"
    data-role="assistant"
    data-testid="message-assistant-loading"
  >
    <div className="flex items-start gap-3">
      <div className="flex h-[calc(13px*1.65)] shrink-0 items-center">
        <div className="flex size-7 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground ring-1 ring-border/50">
          <SparklesIcon size={13} />
        </div>
      </div>

      <WaitingText />
    </div>
  </div>
);
