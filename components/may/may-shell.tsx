"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  computeMessageGroupPosition,
  formatCenteredTimestamp,
  shouldShowCenteredTimestamp,
} from "@/components/common/message-bubble";
import type { MayMood } from "@/components/may/may-avatar";
import { MayComposer } from "@/components/may/may-composer";
import {
  MayHubDialog,
  type MayHubSection,
} from "@/components/may/may-hub-dialog";
import { MayMessageItem } from "@/components/may/may-message";
import { MayOnboarding } from "@/components/may/may-onboarding";
import { MaySidePanel } from "@/components/may/may-panels";
import {
  MayShellAuthError,
  MayShellFreePaywall,
  MayShellLoadingState,
  MayShellUnavailableError,
} from "@/components/may/may-shell-access-states";
import {
  MayShellFilterBar,
  MayShellHeader,
} from "@/components/may/may-shell-header";
import {
  MayShellComputerStatusBanner,
  MayShellEmptyThread,
  MayShellScrollBottomButton,
  MayShellSelectionBar,
} from "@/components/may/may-shell-overlays";
import {
  computeMayStatusIndicator,
  filterMayMessages,
} from "@/components/may/may-shell-types";
import { useMayMessageActions } from "@/components/may/use-may-message-actions";
import { useMayThreadStream } from "@/components/may/use-may-thread-stream";
import { Button } from "@/components/ui/button";
import { useMayNativePush } from "@/hooks/use-may-native-push";
import { useMaySync } from "@/hooks/use-may-sync";
import {
  type MayThreadFilter,
  resolveMayDisplayName,
} from "@/lib/may/contracts";

/**
 * Shell principal du fil unique May : orchestre la synchronisation, le flux,
 * les actions messages et les panneaux sans concentrer leur implémentation.
 */
export function MayShell() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const deepMessageId = searchParams.get("message");
  const deepDate = searchParams.get("date");
  const deepApprovalId = searchParams.get("approval");

  const [panelMode, setPanelMode] = useState<
    "search" | "pins" | "voice" | null
  >(null);
  const [hubOpen, setHubOpen] = useState(false);
  const [hubSection, setHubSection] = useState<MayHubSection>("schedules");
  const [threadFilter, setThreadFilter] = useState<MayThreadFilter>("all");
  const [headerMoodFlash] = useState<MayMood | null>(null);

  const moodFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(
    () => () => {
      if (moodFlashTimerRef.current) clearTimeout(moodFlashTimerRef.current);
    },
    []
  );

  const stream = useMayThreadStream({
    deepApprovalId,
    deepDate,
    deepMessageId,
    messagesEndRef,
    scrollContainerRef,
  });

  useMayNativePush({
    enabled: Boolean(stream.thread?.hasOnboarding),
    onDeepLink: (path) => router.push(path),
  });

  useMaySync({
    busy: Boolean(
      stream.computerStatus.active ||
        stream.computerStatus.queuePosition ||
        (stream.thread?.activeBackgroundTasks ?? 0) > 0
    ),
    enabled: Boolean(
      stream.thread?.hasOnboarding && !stream.streamingMessageId
    ),
    onFallbackPoll: () => {
      if (!stream.streamingMessageId) {
        void stream.loadThread();
      }
    },
  });

  const actions = useMayMessageActions({
    composerTextareaRef,
    loadThread: stream.loadThread,
    messages: stream.messages,
    panelMode,
    router,
    setMessages: stream.setMessages,
    setPanelMode,
    streamingMessageId: stream.streamingMessageId,
    streamMayResponse: stream.streamMayResponse,
    thread: stream.thread,
  });

  const filteredMessages = useMemo(
    () => filterMayMessages(stream.messages, threadFilter),
    [stream.messages, threadFilter]
  );

  const statusIndicator = useMemo(
    () =>
      computeMayStatusIndicator({
        computerStatus: stream.computerStatus,
        headerMoodFlash,
        liveActivity: stream.liveActivity,
        messages: stream.messages,
        streamingMessageId: stream.streamingMessageId,
        thread: stream.thread,
      }),
    [
      headerMoodFlash,
      stream.computerStatus,
      stream.liveActivity,
      stream.messages,
      stream.streamingMessageId,
      stream.thread,
    ]
  );

  if (stream.loading) {
    return <MayShellLoadingState />;
  }
  if (stream.accessError === "auth") {
    return <MayShellAuthError />;
  }
  if (stream.accessError === "free") {
    return <MayShellFreePaywall />;
  }
  if (
    stream.accessError === "flag" ||
    stream.accessError === "error" ||
    !stream.thread
  ) {
    return (
      <MayShellUnavailableError
        isFlag={stream.accessError === "flag"}
        onRetry={() => void stream.loadThread()}
      />
    );
  }

  if (!stream.thread.hasOnboarding) {
    return (
      <MayOnboarding
        initialTimezone={stream.thread.settings.timezone}
        onCompleted={async () => {
          stream.dailyOpenTriggeredRef.current = false;
          await stream.loadThread();
        }}
      />
    );
  }

  const thread = stream.thread;
  const assistantName = resolveMayDisplayName(thread.settings.displayName);
  const isFrozen =
    thread.settings.lifecycleState === "frozen" ||
    thread.settings.lifecycleState === "deletion_scheduled";
  const isQuotaExhausted = thread.quota.exhausted;
  const composerDisabled = isFrozen || isQuotaExhausted;
  const composerDisabledReason = isFrozen
    ? `${assistantName} est gelée suite au passage au forfait Free. Vous pouvez relire, rechercher et exporter votre fil, ou réactiver un forfait payant.`
    : isQuotaExhausted
      ? `Votre quota hebdomadaire est épuisé. ${assistantName} reprendra automatiquement dès son renouvellement.`
      : null;

  const groupItems = filteredMessages.map((m) => ({
    authorKey: m.role,
    createdAt: m.createdAt,
  }));
  const lastAssistantId =
    [...filteredMessages].reverse().find((m) => m.role === "assistant")?.id ??
    null;

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-background">
      <MayShellHeader
        assistantName={assistantName}
        computerStatus={stream.computerStatus}
        isFrozen={isFrozen}
        onExportMay={() => void actions.handleExportMay()}
        onOpenHub={() => {
          setHubSection("schedules");
          setHubOpen(true);
        }}
        onTogglePanel={(mode) =>
          setPanelMode((prev) => (prev === mode ? null : mode))
        }
        panelMode={panelMode}
        quota={thread.quota}
        showLiveLabel={Boolean(
          stream.streamingMessageId || thread.activeBackgroundTasks > 0
        )}
        statusIndicator={statusIndicator}
        urgentUnreadCount={thread.urgentUnreadCount}
      />

      <MayShellFilterBar
        onChange={setThreadFilter}
        threadFilter={threadFilter}
      />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div
            className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-4 pb-6 md:px-6"
            onScroll={stream.handleScroll}
            ref={scrollContainerRef}
          >
            <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-0.5">
              {stream.loadingOlder ? (
                <div className="space-y-2 py-2">
                  <div className="h-10 w-2/3 animate-pulse rounded-2xl bg-muted/40" />
                  <div className="ml-auto h-8 w-1/2 animate-pulse rounded-2xl bg-muted/40" />
                </div>
              ) : stream.hasMoreBefore ? (
                <div className="flex justify-center py-1">
                  <Button
                    onClick={() => void stream.loadOlderMessages()}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    Charger les messages plus anciens
                  </Button>
                </div>
              ) : null}

              {stream.messages.length === 0 ? (
                <MayShellEmptyThread
                  assistantName={assistantName}
                  composerDisabled={composerDisabled}
                  onQuickPrompt={(prompt) =>
                    void stream.handleSend({ attachments: [], text: prompt })
                  }
                />
              ) : filteredMessages.length === 0 ? (
                <div className="py-16 text-center text-xs text-muted-foreground">
                  Aucun message pour ce filtre.{" "}
                  <button
                    className="cursor-pointer font-medium text-foreground underline underline-offset-2"
                    onClick={() => setThreadFilter("all")}
                    type="button"
                  >
                    Tout afficher
                  </button>
                </div>
              ) : (
                filteredMessages.map((msg, index) => {
                  const prevMsg =
                    index > 0 ? filteredMessages[index - 1] : null;
                  const nextMsg =
                    index < filteredMessages.length - 1
                      ? filteredMessages[index + 1]
                      : null;
                  const nextAssistantMessageId =
                    msg.role === "user" && nextMsg?.role === "assistant"
                      ? nextMsg.id
                      : null;
                  const showTimeSep = shouldShowCenteredTimestamp(
                    prevMsg?.createdAt,
                    msg.createdAt
                  );
                  const groupPosition = computeMessageGroupPosition(
                    groupItems,
                    index
                  );
                  const showAuthorHeader =
                    groupPosition === "single" || groupPosition === "first";

                  return (
                    <Fragment key={msg.id}>
                      {showTimeSep ? (
                        <div className="my-2.5 flex justify-center">
                          <button
                            className="cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                            onClick={() => setPanelMode("search")}
                            title="Sauter à une date"
                            type="button"
                          >
                            {formatCenteredTimestamp(msg.createdAt)}
                          </button>
                        </div>
                      ) : null}
                      <MayMessageItem
                        activityLabel={
                          stream.streamingMessageId === msg.id
                            ? (stream.liveActivity?.label ?? null)
                            : null
                        }
                        animateEntrance={stream.animatedMessageIds.has(msg.id)}
                        assistantName={assistantName}
                        disabled={
                          composerDisabled || Boolean(stream.streamingMessageId)
                        }
                        externalEditRequested={
                          actions.externalEditId === msg.id
                        }
                        groupPosition={groupPosition}
                        highlighted={stream.highlightedId === msg.id}
                        isLatestAssistant={msg.id === lastAssistantId}
                        isStreaming={stream.streamingMessageId === msg.id}
                        message={msg}
                        nextAssistantMessageId={nextAssistantMessageId}
                        onApprovalDecision={actions.handleApprovalDecision}
                        onDelete={actions.handleDelete}
                        onDeleteFeedback={actions.handleDeleteFeedback}
                        onEdit={actions.handleEdit}
                        onExportMay={() => void actions.handleExportMay()}
                        onExternalEditConsumed={() =>
                          actions.setExternalEditId(null)
                        }
                        onForwardToChat={actions.handleForwardToChat}
                        onJumpToMessage={(messageId) =>
                          void stream.jumpToAround({ messageId })
                        }
                        onQuickPrompt={(prompt) => {
                          void stream.handleSend({
                            attachments: [],
                            text: prompt,
                          });
                        }}
                        onRegenerate={actions.handleRegenerate}
                        onReply={actions.handleReply}
                        onStartSelection={actions.handleStartSelection}
                        onSubmitFeedback={actions.handleSubmitFeedback}
                        onToggleFavorite={actions.handleToggleFavorite}
                        onToggleReaction={actions.handleToggleReaction}
                        onToggleSelect={actions.handleToggleSelect}
                        selected={actions.selectedIds.has(msg.id)}
                        selectionMode={actions.selectionMode}
                        showAuthorHeader={showAuthorHeader}
                      />
                    </Fragment>
                  );
                })
              )}
              <div
                aria-hidden="true"
                className="h-2 shrink-0"
                ref={messagesEndRef}
              />
            </div>
          </div>

          <MayShellScrollBottomButton
            onClick={() => stream.scrollToBottom(true)}
            visible={stream.showScrollBottom}
          />

          <MayShellComputerStatusBanner
            computerStatus={stream.computerStatus}
            onOpenComputer={() => {
              setHubSection("computer");
              setHubOpen(true);
            }}
            onStop={stream.handleStop}
          />

          <MayShellSelectionBar
            filteredCount={filteredMessages.length}
            onClear={actions.handleClearSelection}
            onCopy={() => void actions.handleCopySelection()}
            onForward={actions.handleForwardSelectionToChat}
            onToggleSelectAll={() =>
              actions.setSelectedIds(
                actions.selectedIds.size === filteredMessages.length
                  ? new Set()
                  : new Set(filteredMessages.map((m) => m.id))
              )
            }
            selectedCount={actions.selectedIds.size}
            selectedMessages={actions.selectedMessages}
            selectionMode={actions.selectionMode}
          />

          <MayComposer
            assistantName={assistantName}
            computerBusy={Boolean(
              stream.computerStatus.stepSummary ||
                stream.computerStatus.queuePosition
            )}
            disabled={composerDisabled}
            disabledReason={composerDisabledReason}
            externalTextareaRef={composerTextareaRef}
            isStreaming={Boolean(stream.streamingMessageId)}
            onCancelReply={() => actions.setReplyTarget(null)}
            onSend={stream.handleSend}
            onStop={stream.handleStop}
            onVoiceCallEnded={() => void stream.loadThread()}
            replyTarget={actions.replyTarget}
          />
        </div>

        <MaySidePanel
          assistantName={assistantName}
          mode={panelMode}
          onClose={() => setPanelMode(null)}
          onJumpToDate={(date) => {
            setPanelMode(null);
            void stream.jumpToAround({ date });
          }}
          onJumpToMessage={(messageId) => {
            setPanelMode(null);
            void stream.jumpToAround({ messageId });
          }}
          onUnpin={(messageId, kind) =>
            actions.handleTogglePin(messageId, kind, true)
          }
        />
      </div>

      <MayHubDialog
        assistantName={assistantName}
        avatarState={statusIndicator?.avatarState ?? "idle"}
        disabled={composerDisabled}
        initialSection={hubSection}
        mood={statusIndicator?.mood}
        onExportMay={() => void actions.handleExportMay()}
        onJumpToDate={(date) => void stream.jumpToAround({ date })}
        onJumpToMessage={(messageId) => void stream.jumpToAround({ messageId })}
        onOpenChange={setHubOpen}
        onUnpin={(messageId, kind) =>
          actions.handleTogglePin(messageId, kind, true)
        }
        open={hubOpen}
        quota={thread.quota}
        settings={thread.settings}
        statusLabel={statusIndicator?.label ?? "Disponible"}
      />
    </div>
  );
}
