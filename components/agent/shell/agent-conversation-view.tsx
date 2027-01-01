"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import { RefreshCwIcon } from "@mdevs/icons";
import type { ChatStatus } from "ai";
import { AgentRunFeedback } from "@/components/agent/agent-run-feedback";
import type { AgentStreamState } from "@/components/agent/agent-stream-provider";
import { AgentSuggestedActions } from "@/components/agent/agent-suggested-actions";
import type { AgentUserInputSubmit } from "@/components/agent/agent-user-input-card";
import type { SelectedExecutionTarget } from "@/components/agent/execution-target-picker";
import { RemoteRunPanel } from "@/components/agent/remote-run-panel";
import { PreviewMessage, ThinkingMessage } from "@/components/chat/message";
import type { AgentRunHistoryPayload } from "@/hooks/use-agent-chat";
import type { RemoteLiveStreamState } from "@/hooks/use-remote-run-stream";
import { MAI_SERVER_DIFFICULTIES_MESSAGE } from "@/lib/ai/server-error-message";
import type { ChatMessage } from "@/lib/types";

/**
 * Contenu défilant de la conversation Agent/Plan : retour sur exécution,
 * reprise guidée, actions suggérées, panneau distant, messages et erreurs.
 */
export function AgentConversationMessages({
  activityFlagEnabled,
  addToolApprovalResponse,
  chatId,
  deviceOnline,
  errorMessage,
  executePlanButton,
  executionTarget,
  guidedResumeFlagEnabled,
  history,
  isHydrating,
  isRemoteRunning,
  isRunning,
  isSettingsFree,
  liveRemoteAssistantMessage,
  messages,
  onForkedToCloud,
  onOpenWorkspaceDrawer,
  onReconnectRemote,
  onRegenerate,
  onRegenerateTruncated,
  onRetryLastTurn,
  onSetResumeFromRunId,
  remoteEffectiveChatId,
  remoteLiveStream,
  remoteParallelSameFolderWarning,
  remoteRunId,
  resumeFromRunId,
  setMessages,
  state,
  status,
  submitUserInputAnswer,
  suggestedActions,
}: {
  activityFlagEnabled: boolean;
  addToolApprovalResponse: (args: {
    id: string;
    approved: boolean;
    reason?: string;
  }) => void;
  chatId: string;
  deviceOnline: boolean;
  errorMessage: string | null;
  executePlanButton: React.ReactNode;
  executionTarget: SelectedExecutionTarget;
  guidedResumeFlagEnabled: boolean;
  history: AgentRunHistoryPayload | undefined;
  isHydrating: boolean;
  isRemoteRunning: boolean;
  isRunning: boolean;
  isSettingsFree: boolean;
  liveRemoteAssistantMessage: ChatMessage | null;
  messages: ChatMessage[];
  onForkedToCloud: (newChatId: string) => void;
  onOpenWorkspaceDrawer: () => void;
  onReconnectRemote: () => void;
  onRegenerate: UseChatHelpers<ChatMessage>["regenerate"];
  onRegenerateTruncated: (args: {
    removedMessages: ChatMessage[];
    targetMessageId: string;
  }) => void;
  onRetryLastTurn: () => void;
  onSetResumeFromRunId: (runId: string | null) => void;
  remoteEffectiveChatId: string | null;
  remoteLiveStream: RemoteLiveStreamState;
  remoteParallelSameFolderWarning?: boolean;
  remoteRunId: string | null;
  resumeFromRunId: string | null;
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  state: AgentStreamState;
  status: ChatStatus;
  submitUserInputAnswer: AgentUserInputSubmit;
  suggestedActions: {
    id: string;
    label: string;
    payload: Record<string, unknown>;
  }[];
}) {
  return (
    <>
      {activityFlagEnabled &&
      state.run &&
      ["completed", "failed", "cancelled", "timed_out"].includes(
        state.run.status
      ) ? (
        <AgentRunFeedback
          goalReached={
            (
              (history?.runs ?? []).find(
                (run) => run.id === state.run?.runId
              ) as { goalReached?: boolean | null } | undefined
            )?.goalReached ?? null
          }
          key={state.run.runId}
          runId={state.run.runId}
          useful={
            (
              (history?.runs ?? []).find(
                (run) => run.id === state.run?.runId
              ) as { useful?: boolean | null } | undefined
            )?.useful ?? null
          }
        />
      ) : null}
      {guidedResumeFlagEnabled &&
      !isRunning &&
      state.run?.status === "timed_out" ? (
        <div className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm">
          <p>
            Le délai est dépassé. Vous pouvez poursuivre dans un nouveau run lié
            à celui-ci.
          </p>
          <button
            className="mt-2 rounded-md bg-primary px-3 py-1.5 text-primary-foreground"
            onClick={() => onSetResumeFromRunId(state.run?.runId ?? null)}
            type="button"
          >
            Poursuivre
          </button>
          {resumeFromRunId ? (
            <p className="mt-2 text-xs">
              Ajoutez votre consigne dans la zone de saisie, puis envoyez-la.
            </p>
          ) : null}
        </div>
      ) : null}
      {!isRunning && suggestedActions.length > 0 ? (
        <AgentSuggestedActions
          actions={suggestedActions}
          runId={state.run?.runId ?? ""}
        />
      ) : null}
      {executionTarget.kind === "device" && remoteEffectiveChatId ? (
        <RemoteRunPanel
          canControlRemote={!isSettingsFree}
          chatId={remoteEffectiveChatId}
          deviceName={executionTarget.deviceName}
          deviceOnline={deviceOnline}
          directory={executionTarget.directory}
          hasCheckpoint={remoteLiveStream.hasCheckpoint}
          liveError={remoteLiveStream.error}
          liveStatus={remoteLiveStream.status}
          onForkedToCloud={onForkedToCloud}
          onOpenWorkspaceDrawer={onOpenWorkspaceDrawer}
          onReconnect={onReconnectRemote}
          parallelSameFolderWarning={remoteParallelSameFolderWarning}
          pendingApprovals={remoteLiveStream.pendingApprovals}
          pendingForms={remoteLiveStream.pendingForms}
          reconnectAttempt={remoteLiveStream.reconnectAttempt}
          runId={remoteRunId}
          section="header"
          showErrorBanner={false}
        />
      ) : null}
      {executePlanButton}
      {messages.map((message, index) => (
        <PreviewMessage
          addToolApprovalResponse={addToolApprovalResponse}
          allMessages={messages}
          chatId={chatId}
          isLoading={status === "streaming" && index === messages.length - 1}
          isReadonly={false}
          key={message.id}
          message={message}
          onRegenerateTruncated={onRegenerateTruncated}
          regenerate={onRegenerate}
          requiresScrollPadding={false}
          setMessages={setMessages}
          submitUserInputAnswer={submitUserInputAnswer}
          vote={undefined}
        />
      ))}
      {liveRemoteAssistantMessage ? (
        <PreviewMessage
          addToolApprovalResponse={addToolApprovalResponse}
          allMessages={[...messages, liveRemoteAssistantMessage]}
          chatId={remoteEffectiveChatId ?? chatId}
          isLoading={remoteLiveStream.status === "running"}
          isReadonly={false}
          key={liveRemoteAssistantMessage.id}
          message={liveRemoteAssistantMessage}
          onRegenerateTruncated={onRegenerateTruncated}
          regenerate={onRegenerate}
          requiresScrollPadding={false}
          setMessages={setMessages}
          submitUserInputAnswer={submitUserInputAnswer}
          vote={undefined}
        />
      ) : null}
      {(status === "submitted" && messages.at(-1)?.role !== "assistant") ||
      (isRemoteRunning && !liveRemoteAssistantMessage) ? (
        <ThinkingMessage />
      ) : null}
      {executionTarget.kind === "device" && remoteEffectiveChatId ? (
        <RemoteRunPanel
          canControlRemote={!isSettingsFree}
          chatId={remoteEffectiveChatId}
          deviceName={executionTarget.deviceName}
          deviceOnline={deviceOnline}
          directory={executionTarget.directory}
          hasCheckpoint={remoteLiveStream.hasCheckpoint}
          liveError={remoteLiveStream.error}
          liveStatus={remoteLiveStream.status}
          onOpenWorkspaceDrawer={onOpenWorkspaceDrawer}
          onReconnect={onReconnectRemote}
          onRetryLastTurn={onRetryLastTurn}
          pendingApprovals={remoteLiveStream.pendingApprovals}
          pendingForms={remoteLiveStream.pendingForms}
          reconnectAttempt={remoteLiveStream.reconnectAttempt}
          runId={remoteRunId}
          section="interactions"
        />
      ) : null}
      {executionTarget.kind !== "device" &&
      !isRunning &&
      (errorMessage || state.run?.status === "failed") &&
      !(messages.at(-1)?.parts ?? []).some(
        (part) => (part as { type?: string }).type === "error"
      ) ? (
        <div
          className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive"
          data-testid="agent-error-banner"
          role="alert"
        >
          <span className="min-w-0 break-words">
            {errorMessage ??
              state.run?.error ??
              MAI_SERVER_DIFFICULTIES_MESSAGE}
          </span>
          <button
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-destructive/30 bg-background/60 px-2.5 py-1 font-medium text-xs text-destructive transition-colors hover:bg-destructive/15"
            onClick={onRetryLastTurn}
            type="button"
          >
            <RefreshCwIcon className="size-3.5" />
            Régénérer
          </button>
        </div>
      ) : null}
      {isHydrating && messages.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Chargement de la conversation…
        </p>
      ) : null}
      {executePlanButton}
    </>
  );
}
