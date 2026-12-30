"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import dynamic from "next/dynamic";
import {
  AgentUserInputCard,
  type AgentUserInputSubmit,
} from "@/components/agent/agent-user-input-card";
import { RetryDropdown } from "@/components/common/retry-dropdown";
import { DeepResearchChatCard } from "@/components/research/deep-research-chat-card";
import { unwrapAgentToolOutput } from "@/lib/agent/types";
import {
  formatUserFacingAiError,
  MAI_SERVER_DIFFICULTIES_MESSAGE,
} from "@/lib/ai/server-error-message";
import { isToolMessagePart } from "@/lib/ai/tools/display";
import type { ChatMessage, GenericToolPart } from "@/lib/types";
import { cn, sanitizeText } from "@/lib/utils";
import { MessageContent, MessageResponse } from "../ai-elements/message";
import { AccountProfileCard } from "./account-profile-card";
import { AccountUsageCard } from "./account-usage-card";
import { AskUserCard } from "./ask-user-card";
import { CalendarReminderCard } from "./calendar-reminder-card";
import { ChartCard } from "./chart-card";
import { CurrencyConverterCard } from "./currency-converter-card";
import { DocumentParserCard } from "./document-parser-card";
import { HighlightedText, stripPlanSourceTags } from "./message-helpers";
import { MessageReasoning } from "./message-reasoning";
import { MusicToolCard } from "./music-tool-card";
import { renderDocumentOrMediaPart } from "./part-renderers/document-and-media";
import { renderSystemToolPart } from "./part-renderers/system-tools";
import { PodcastCard } from "./podcast-card";
import { ProfilePictureCard } from "./profile-picture-card";
import { QrCodeCard } from "./qr-code-card";
import { QuizCard } from "./quiz-card";
import { WebCaptureCard } from "./web-capture-card";

const DiagramCard = dynamic(
  () => import("./diagram-card").then((mod) => mod.DiagramCard),
  { ssr: false }
);

export type MergedReasoningState = {
  isStreaming: boolean;
  rendered: boolean;
  text: string;
};

export type MessagePartItemProps = {
  chatId: string;
  part: NonNullable<ChatMessage["parts"]>[number];
  index: number;
  message: ChatMessage;
  messageParts: NonNullable<ChatMessage["parts"]>;
  isLoading: boolean;
  isReadonly: boolean;
  hasAnyContent: boolean;
  mergedReasoning: MergedReasoningState;
  searchQuery?: string;
  isCurrentMatch?: boolean;
  addToolApprovalResponse: UseChatHelpers<ChatMessage>["addToolApprovalResponse"];
  regenerate: UseChatHelpers<ChatMessage>["regenerate"];
  submitUserInputAnswer?: AgentUserInputSubmit;
};

export function renderMessagePart({
  chatId,
  part,
  index,
  message,
  messageParts,
  isLoading,
  isReadonly,
  hasAnyContent,
  mergedReasoning,
  searchQuery,
  isCurrentMatch,
  addToolApprovalResponse,
  regenerate,
  submitUserInputAnswer,
}: MessagePartItemProps) {
  const { type } = part;
  const key = `message-${message.id}-part-${index}`;

  if (type === "reasoning") {
    if (!mergedReasoning.rendered && mergedReasoning.text) {
      mergedReasoning.rendered = true;
      const hasStartedGeneratingAnswer = messageParts.some(
        (p) =>
          (p.type === "text" && p.text?.trim().length > 0) ||
          isToolMessagePart(p)
      );
      const isReasoningStreaming = Boolean(
        isLoading &&
          !hasStartedGeneratingAnswer &&
          (mergedReasoning.isStreaming || !hasAnyContent)
      );
      return (
        <MessageReasoning
          isLoading={isReasoningStreaming}
          key={key}
          reasoning={mergedReasoning.text}
        />
      );
    }
    return null;
  }

  if (type === "text") {
    const hasSearch = !!searchQuery?.trim();
    const rawText = typeof part.text === "string" ? part.text : "";
    const displayText =
      message.role === "user" ? stripPlanSourceTags(rawText) : rawText;
    return (
      <MessageContent
        className={cn("text-[14px] sm:text-[13px] leading-[1.65]", {
          "w-fit max-w-[85%] sm:max-w-[min(80%,56ch)] overflow-hidden break-words rounded-2xl rounded-br-lg border border-border/60 bg-secondary/85 backdrop-blur-md px-3.5 py-2 sm:py-2 shadow-[inset_0_1px_0_var(--md-highlight),var(--md-shadow)]":
            message.role === "user",
        })}
        data-testid="message-content"
        key={key}
      >
        {hasSearch ? (
          <div className={cn(isCurrentMatch && "ring-1 ring-warning rounded")}>
            <HighlightedText
              isCurrent={isCurrentMatch}
              query={searchQuery}
              text={displayText}
            />
          </div>
        ) : (
          <MessageResponse>{sanitizeText(displayText)}</MessageResponse>
        )}
      </MessageContent>
    );
  }

  if ((type as string) === "error") {
    const errorText = formatUserFacingAiError(
      (part as { errorText?: string }).errorText ||
        MAI_SERVER_DIFFICULTIES_MESSAGE
    );
    return (
      <div
        className="flex items-start justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-[13px] text-destructive"
        key={key}
      >
        <span className="min-w-0 break-words">{errorText}</span>
        {!isReadonly && (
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
        )}
      </div>
    );
  }

  const docOrMedia = renderDocumentOrMediaPart({ isReadonly, key, part });
  if (docOrMedia !== undefined) {
    return docOrMedia;
  }

  if (type === "tool-askUser") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <AskUserCard
        args={(toolPart.input ?? toolPart.args) as never}
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
        toolCallId={toolPart.toolCallId}
      />
    );
  }

  if ((type as string) === "tool-ask_user") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <AgentUserInputCard
        input={(toolPart.input ?? toolPart.args) as never}
        key={toolPart.toolCallId ?? key}
        onSubmit={submitUserInputAnswer}
        output={toolPart.output as never}
        toolCallId={toolPart.toolCallId}
      />
    );
  }

  if (type === "tool-updateAccountProfile") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <AccountProfileCard
        args={(toolPart.input ?? toolPart.args) as never}
        isReadonly={isReadonly}
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
        toolCallId={toolPart.toolCallId}
      />
    );
  }

  if (type === "tool-updateProfilePicture") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <ProfilePictureCard
        args={(toolPart.input ?? toolPart.args) as never}
        isReadonly={isReadonly}
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
        toolCallId={toolPart.toolCallId}
      />
    );
  }

  if (type === "tool-getAccountUsage") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <AccountUsageCard
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "tool-quizzly") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <QuizCard
        args={(toolPart.input ?? toolPart.args) as never}
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
      />
    );
  }

  if (type === "tool-generateChart") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <ChartCard
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "tool-qrCodeGenerator") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <QrCodeCard
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "tool-currencyConverter") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <CurrencyConverterCard
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "tool-generateDiagram") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <DiagramCard
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "tool-audioPodcast") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <PodcastCard
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "tool-webCapture") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <WebCaptureCard
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "tool-documentParser") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <DocumentParserCard
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "tool-calendarReminder") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <CalendarReminderCard
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "tool-maiMusic") {
    const toolPart = part as unknown as GenericToolPart;
    const unwrapped = unwrapAgentToolOutput(toolPart.output);
    return (
      <MusicToolCard
        key={toolPart.toolCallId ?? key}
        output={unwrapped as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "data-deep-research") {
    const rawData = (part as { data?: unknown }).data as
      | { jobId?: unknown; query?: unknown }
      | undefined;
    const jobId = typeof rawData?.jobId === "string" ? rawData.jobId : "";
    if (!jobId) {
      return null;
    }
    const initialQuery =
      typeof rawData?.query === "string" ? rawData.query : undefined;
    return (
      <DeepResearchChatCard
        initialQuery={initialQuery}
        jobId={jobId}
        key={`dr-${jobId}-${index}`}
      />
    );
  }

  const systemTool = renderSystemToolPart({
    addToolApprovalResponse,
    chatId,
    isAgent: Boolean(submitUserInputAnswer),
    isReadonly,
    key,
    part,
  });
  if (systemTool !== undefined) {
    return systemTool;
  }

  return null;
}
