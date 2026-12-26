"use client";

import {
  ArrowUpRightIcon,
  CheckIcon,
  CopyIcon,
  CornerUpLeftIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileTextIcon,
  LanguagesIcon,
  MoreHorizontalIcon,
  PencilIcon,
  Share2Icon,
  StarIcon,
  TrashIcon,
  Volume2Icon,
  VolumeXIcon,
  XIcon,
} from "@mdevs/icons";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import { Shimmer } from "@/components/ai-elements/shimmer";
import {
  MessageTranslationBlock,
  useMessageTranslation,
} from "@/components/chat/message-translation";
import {
  MessageBubble,
  type MessageGroupPosition,
  shouldShowMessageTail,
} from "@/components/common/message-bubble";
import { RetryDropdown } from "@/components/common/retry-dropdown";
import { MayAvatar, type MayAvatarState } from "@/components/may/may-avatar";
import { MayStructuredCard } from "@/components/may/may-cards";
import {
  MayFeedbackMenu,
  MayReplyForwardMenu,
} from "@/components/may/may-message-menus";
import {
  MayMessageReactionsBar,
  MayReactionPickerButton,
} from "@/components/may/may-reactions";
import { MayMessageShareDialog } from "@/components/may/may-share-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { speakText, stopSpeaking } from "@/hooks/use-speech";
import {
  TRANSLATION_TARGETS,
  translationTargetLabel,
} from "@/lib/i18n/languages";
import type {
  MayCardPart,
  MayFeedbackRating,
  MayFollowupsPart,
  MayReplyPart,
  MayThreadMessage,
} from "@/lib/may/contracts";
import { downloadMayMarkdown } from "@/lib/may/export-markdown";
import { cn } from "@/lib/utils";

type MessagePart = Record<string, unknown>;

function MayThinkingIndicator({
  activityLabel,
  assistantName = "May",
  isBriefing,
}: {
  activityLabel?: string | null;
  assistantName?: string;
  isBriefing: boolean;
}) {
  return (
    <MessageBubble direction="incoming" position="single">
      <div
        aria-live="polite"
        className="inline-flex items-center gap-2 text-xs text-muted-foreground"
        role="status"
      >
        <span aria-hidden className="inline-flex items-center gap-1">
          <span className="size-1.5 rounded-full bg-current/70 may-dot-wave [animation-delay:0ms]" />
          <span className="size-1.5 rounded-full bg-current/70 may-dot-wave [animation-delay:160ms]" />
          <span className="size-1.5 rounded-full bg-current/70 may-dot-wave [animation-delay:320ms]" />
        </span>
        <Shimmer as="span" className="font-medium" duration={1.4}>
          {activityLabel
            ? activityLabel
            : isBriefing
              ? "Prépare votre briefing…"
              : `${assistantName} réfléchit…`}
        </Shimmer>
      </div>
    </MessageBubble>
  );
}

export function MayMessageItem({
  activityLabel,
  animateEntrance = false,
  assistantName = "May",
  disabled = false,
  externalEditRequested = false,
  groupPosition = "single",
  highlighted = false,
  isLatestAssistant = false,
  isStreaming = false,
  message,
  nextAssistantMessageId = null,
  onApprovalDecision,
  onDelete,
  onDeleteFeedback,
  onEdit,
  onExportMay,
  onExternalEditConsumed,
  onForwardToChat,
  onJumpToMessage,
  onQuickPrompt,
  onRegenerate,
  onReply,
  onStartSelection,
  onSubmitFeedback,
  onToggleFavorite,
  onToggleReaction,
  onToggleSelect,
  selected = false,
  selectionMode = false,
  showAuthorHeader = true,
}: {
  activityLabel?: string | null;
  animateEntrance?: boolean;
  assistantName?: string;
  disabled?: boolean;
  externalEditRequested?: boolean;
  groupPosition?: MessageGroupPosition;
  highlighted?: boolean;
  isLatestAssistant?: boolean;
  isStreaming?: boolean;
  message: MayThreadMessage;
  nextAssistantMessageId?: string | null;
  onApprovalDecision: (
    approvalId: string,
    decision: "approved" | "denied"
  ) => Promise<void>;
  onDelete: (messageId: string) => Promise<void>;
  onDeleteFeedback: (messageId: string) => Promise<void>;
  onEdit: (messageId: string, nextText: string) => Promise<void>;
  onExportMay: () => void;
  onExternalEditConsumed?: () => void;
  onForwardToChat: (message: MayThreadMessage) => void;
  onJumpToMessage: (messageId: string) => void;
  onQuickPrompt: (text: string) => void;
  onRegenerate: (
    messageId: string,
    variant?: "default" | "shorter" | "longer"
  ) => Promise<void>;
  onReply: (message: MayThreadMessage) => void;
  onStartSelection: (messageId: string) => void;
  onSubmitFeedback: (
    messageId: string,
    payload: {
      comment: string | null;
      rating: MayFeedbackRating;
      reasons: string[];
    }
  ) => Promise<void>;
  onToggleFavorite: (message: MayThreadMessage) => Promise<void>;
  onToggleReaction: (
    messageId: string,
    emoji: string,
    currentlyHasUser: boolean
  ) => Promise<void>;
  onToggleSelect?: (messageId: string) => void;
  selected?: boolean;
  selectionMode?: boolean;
  showAuthorHeader?: boolean;
}) {
  const isUser = message.role === "user";
  const parts = (
    Array.isArray(message.parts) ? message.parts : []
  ) as MessagePart[];

  const textContent = parts
    .filter((p) => p?.type === "text" && typeof p.text === "string")
    .map((p) => String(p.text))
    .join("\n\n")
    .trim();

  const cardParts = parts.filter(
    (p): p is MayCardPart => p?.type === "data-may-card"
  );

  const followupParts = parts.filter(
    (p): p is MayFollowupsPart =>
      p?.type === "data-may-followups" && Array.isArray(p.options)
  );

  const sources = parts
    .filter((p) => p?.type === "source-url" && typeof p.url === "string")
    .map((p) => ({
      title: typeof p.title === "string" ? p.title : String(p.url),
      url: String(p.url),
    }));

  const fileParts = parts.filter(
    (p) => p?.type === "file" && typeof p.url === "string"
  );

  const replyPart = parts.find(
    (p): p is MayReplyPart =>
      p?.type === "data-may-reply" &&
      typeof p.replyToMessageId === "string" &&
      typeof p.replyToExcerpt === "string"
  );

  const isSavedFavorite = Boolean(message.favorited || message.pinned);
  const fullPlainText =
    textContent ||
    cardParts
      .map((c) => ("summary" in c ? c.summary : "title" in c ? c.title : ""))
      .filter(Boolean)
      .join("\n");

  const {
    defaultTarget,
    state: translation,
    translate,
  } = useMessageTranslation(fullPlainText);

  const isWaitingFirstToken =
    !isUser &&
    isStreaming &&
    !textContent &&
    cardParts.length === 0 &&
    fileParts.length === 0;
  const isBriefingStream = message.id.startsWith("briefing-stream-");
  const avatarState: MayAvatarState = isWaitingFirstToken
    ? "thinking"
    : isStreaming
      ? "streaming"
      : "idle";

  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(textContent);
  const [savingEdit, setSavingEdit] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speakTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (longPressRef.current) clearTimeout(longPressRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (speakTimerRef.current) clearTimeout(speakTimerRef.current);
    },
    []
  );

  useEffect(() => {
    if (externalEditRequested && isUser && !disabled) {
      setEditDraft(textContent);
      setIsEditing(true);
      onExternalEditConsumed?.();
    }
  }, [
    disabled,
    externalEditRequested,
    isUser,
    onExternalEditConsumed,
    textContent,
  ]);

  const handleTouchStart = () => {
    longPressRef.current = setTimeout(() => {
      setMobileActionsOpen(true);
    }, 420);
  };

  const handleTouchEnd = () => {
    if (longPressRef.current) {
      clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
  };

  const handleCopyText = async () => {
    if (!fullPlainText.trim()) return;
    await navigator.clipboard.writeText(fullPlainText);
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 1600);
    toast.success("Copié dans le presse-papiers.");
  };

  const handleSpeak = () => {
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      if (speakTimerRef.current) clearTimeout(speakTimerRef.current);
      return;
    }
    if (!fullPlainText.trim()) {
      toast.error("Aucun texte à lire.");
      return;
    }
    setIsSpeaking(true);
    speakText(fullPlainText);
    if (speakTimerRef.current) clearTimeout(speakTimerRef.current);
    speakTimerRef.current = setTimeout(
      () => setIsSpeaking(false),
      Math.min(45_000, fullPlainText.length * 65)
    );
  };

  const handleSaveEdit = async () => {
    const clean = editDraft.trim();
    if (!clean) return;
    setSavingEdit(true);
    try {
      await onEdit(message.id, clean);
      setIsEditing(false);
    } finally {
      setSavingEdit(false);
    }
  };

  const timeLabel = new Date(message.createdAt).toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });

  const showAssistantAvatar =
    !isUser && (shouldShowMessageTail(groupPosition) || isWaitingFirstToken);
  const compactTop = groupPosition === "middle" || groupPosition === "last";
  const compactBottom = groupPosition === "first" || groupPosition === "middle";

  return (
    <motion.article
      animate={{ opacity: 1, scale: 1, y: 0 }}
      className={cn(
        "group relative flex w-full min-w-0 flex-col rounded-2xl px-2 transition-colors duration-300",
        compactTop ? "pt-0.5" : "pt-1.5",
        compactBottom ? "pb-0.5" : "pb-1.5",
        highlighted && "bg-info/10 ring-1 ring-info/35 shadow-sm",
        selected && "bg-muted/50 ring-1 ring-foreground/25",
        selectionMode && "cursor-pointer",
        isUser ? "items-end" : "items-start"
      )}
      data-may-message-id={message.id}
      id={`may-msg-${message.id}`}
      initial={animateEntrance ? { opacity: 0, scale: 0.985, y: 10 } : false}
      onClick={
        selectionMode
          ? (e) => {
              e.stopPropagation();
              onToggleSelect?.(message.id);
            }
          : undefined
      }
      onTouchCancel={handleTouchEnd}
      onTouchEnd={handleTouchEnd}
      onTouchStart={handleTouchStart}
      transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
    >
      {selectionMode ? (
        <div
          className={cn(
            "mb-1 flex items-center gap-1.5 px-1",
            isUser ? "self-end" : "self-start"
          )}
        >
          <Checkbox
            aria-label="Sélectionner ce message"
            checked={selected}
            onCheckedChange={() => onToggleSelect?.(message.id)}
            onClick={(e) => e.stopPropagation()}
          />
          <span className="text-[10.5px] text-muted-foreground">
            {selected ? "Sélectionné" : "Sélectionner"}
          </span>
        </div>
      ) : null}
      <div
        className={cn(
          "flex min-w-0 max-w-[92%] sm:max-w-[78%]",
          isUser ? "flex-col items-end" : "w-full items-end gap-2.5",
          !isUser && cardParts.length > 0 && "sm:max-w-[88%]"
        )}
      >
        {isUser ? null : (
          <div className="mb-0.5 size-7 shrink-0">
            {showAssistantAvatar ? (
              <MayAvatar
                interactive={!isStreaming}
                mood={
                  isWaitingFirstToken || isBriefingStream
                    ? "recherche"
                    : undefined
                }
                state={avatarState}
                variant="message"
              />
            ) : null}
          </div>
        )}

        <div
          className={cn(
            "min-w-0 flex-1",
            isUser && "flex flex-col items-end",
            !isUser && "flex flex-col items-start"
          )}
        >
          {!isUser && (isStreaming || isSavedFavorite) && showAuthorHeader ? (
            <div className="mb-1 flex items-center gap-1.5 px-1">
              {isStreaming ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                  <span className="inline-block size-1.5 animate-pulse rounded-full bg-foreground/70" />
                  {isWaitingFirstToken ? "Réfléchit" : "Écrit"}
                </span>
              ) : null}
              {isSavedFavorite ? (
                <span className="rounded-full bg-warning/10 px-1.5 py-0.5 text-[10px] font-medium text-warning">
                  Favori
                </span>
              ) : null}
            </div>
          ) : null}

          <AnimatePresence initial={false} mode="wait">
            {isEditing ? (
              <motion.div
                animate={{ opacity: 1, y: 0 }}
                className="w-full min-w-[260px] space-y-2 rounded-2xl border border-border bg-card p-3 shadow-sm"
                exit={{ opacity: 0, y: -4 }}
                initial={{ opacity: 0, y: 4 }}
                key="editing"
                transition={{ duration: 0.16 }}
              >
                <Textarea
                  className="min-h-[80px] resize-none text-sm"
                  onChange={(e) => setEditDraft(e.target.value)}
                  value={editDraft}
                />
                <div className="flex justify-end gap-2">
                  <Button
                    onClick={() => setIsEditing(false)}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    <XIcon className="mr-1 size-3.5" />
                    Annuler
                  </Button>
                  <Button
                    disabled={savingEdit || !editDraft.trim()}
                    onClick={() => void handleSaveEdit()}
                    size="sm"
                    type="button"
                  >
                    <CheckIcon className="mr-1 size-3.5" />
                    Enregistrer
                  </Button>
                </div>
              </motion.div>
            ) : (
              <div
                className={cn(
                  "min-w-0 max-w-full",
                  cardParts.length > 0 && "w-full",
                  isUser
                    ? "flex flex-col items-end"
                    : "flex flex-col items-start"
                )}
                key="content"
              >
                {isWaitingFirstToken ? (
                  <MayThinkingIndicator
                    activityLabel={activityLabel}
                    assistantName={assistantName}
                    isBriefing={isBriefingStream}
                  />
                ) : null}

                {replyPart ? (
                  <button
                    className={cn(
                      "mb-1 flex max-w-full cursor-pointer items-center gap-1.5 rounded-xl border border-border/60 bg-muted/40 px-2.5 py-1 text-left text-[11px] text-muted-foreground transition-colors hover:border-border hover:text-foreground",
                      isUser && "self-end"
                    )}
                    onClick={(e) => {
                      e.stopPropagation();
                      onJumpToMessage(replyPart.replyToMessageId);
                    }}
                    title="Aller au message cité"
                    type="button"
                  >
                    <CornerUpLeftIcon className="size-3 shrink-0 text-info" />
                    <span className="shrink-0 font-medium text-foreground/85">
                      {replyPart.replyToRole === "user"
                        ? "Vous"
                        : assistantName}{" "}
                      :
                    </span>
                    <span className="truncate">{replyPart.replyToExcerpt}</span>
                  </button>
                ) : null}

                {textContent ? (
                  <MessageBubble
                    className="w-fit max-w-full"
                    direction={isUser ? "outgoing" : "incoming"}
                    position={groupPosition}
                  >
                    {isUser ? (
                      <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                        {textContent}
                      </p>
                    ) : (
                      <div className="prose prose-sm max-w-none text-inherit prose-p:my-1 prose-p:leading-[1.38] prose-p:text-inherit prose-strong:text-inherit prose-headings:text-inherit prose-li:my-0.5 prose-ul:my-1 prose-ol:my-1 prose-code:text-inherit">
                        <ReactMarkdown
                          components={{
                            a: ({ children, href }) => (
                              <a
                                className="break-words underline underline-offset-2 [overflow-wrap:anywhere]"
                                href={href}
                                rel="noopener noreferrer"
                                target="_blank"
                              >
                                {children}
                              </a>
                            ),
                          }}
                          remarkPlugins={[remarkGfm]}
                        >
                          {textContent}
                        </ReactMarkdown>
                      </div>
                    )}
                    {isStreaming && !isUser ? (
                      <span
                        aria-hidden
                        className="ml-1 inline-block size-1.5 animate-pulse rounded-full bg-current align-middle"
                      />
                    ) : null}
                    {message.interrupted ? (
                      <span className="mt-1 inline-block text-[11px] italic opacity-75">
                        (Réponse interrompue)
                      </span>
                    ) : null}
                  </MessageBubble>
                ) : null}

                {cardParts.length > 0 ? (
                  <div className="mt-2 w-full min-w-0 space-y-2">
                    {cardParts.map((card, index) => (
                      <MayStructuredCard
                        assistantName={assistantName}
                        card={card}
                        key={`${message.id}-card-${index}`}
                        onApprovalDecision={onApprovalDecision}
                        onExportMay={onExportMay}
                        onQuickPrompt={onQuickPrompt}
                      />
                    ))}
                  </div>
                ) : null}

                {fileParts.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {fileParts.map((file, idx) => {
                      const url = String(file.url);
                      const mediaType = String(file.mediaType ?? "");
                      const filename = String(file.filename ?? "Fichier");
                      if (mediaType.startsWith("image/")) {
                        return (
                          <a
                            className="block overflow-hidden rounded-xl border border-border/60 transition-transform duration-200 hover:scale-[1.01]"
                            href={url}
                            key={`${url}-${idx}`}
                            rel="noopener noreferrer"
                            target="_blank"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              alt={filename}
                              className="max-h-60 max-w-xs object-cover"
                              src={url}
                            />
                          </a>
                        );
                      }
                      if (mediaType.startsWith("audio/")) {
                        return (
                          <audio
                            className="h-9 max-w-xs"
                            controls
                            key={`${url}-${idx}`}
                            src={url}
                          />
                        );
                      }
                      return (
                        <a
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-muted/60"
                          href={url}
                          key={`${url}-${idx}`}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          <FileTextIcon className="size-3.5" />
                          <span>{filename}</span>
                        </a>
                      );
                    })}
                  </div>
                ) : null}

                {sources.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {sources.map((src) => (
                      <a
                        className="group/src inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/30 px-2.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-border hover:text-foreground"
                        href={src.url}
                        key={src.url}
                        rel="noopener noreferrer"
                        target="_blank"
                      >
                        <span className="max-w-[180px] truncate">
                          {src.title}
                        </span>
                        <ExternalLinkIcon className="size-3 shrink-0 transition-transform group-hover/src:translate-x-0.5 group-hover/src:-translate-y-0.5" />
                      </a>
                    ))}
                  </div>
                ) : null}

                {!isUser &&
                isLatestAssistant &&
                !isStreaming &&
                followupParts.length > 0 ? (
                  <div className="mt-2.5 flex w-full flex-col gap-1.5">
                    {followupParts.map((fp, fpIdx) => (
                      <div
                        className="flex flex-col gap-1.5"
                        key={`${message.id}-followups-${fpIdx}`}
                      >
                        {fp.promptTitle ? (
                          <p className="px-1 text-[11px] font-medium text-muted-foreground">
                            {fp.promptTitle}
                          </p>
                        ) : null}
                        <div className="flex flex-wrap gap-1.5">
                          {fp.options.map((opt) => (
                            <button
                              aria-label={`Envoyer : ${opt.prompt}`}
                              className="group/opt inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border/70 bg-card/85 px-3 py-1.5 text-left text-xs font-medium text-foreground shadow-2xs transition-all duration-150 hover:border-foreground/40 hover:bg-muted/60 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
                              disabled={disabled}
                              key={opt.id}
                              onClick={() => onQuickPrompt(opt.prompt)}
                              type="button"
                            >
                              <span>{opt.label}</span>
                              <ArrowUpRightIcon className="size-3 shrink-0 text-muted-foreground transition-transform group-hover/opt:translate-x-0.5 group-hover/opt:-translate-y-0.5 group-hover/opt:text-foreground" />
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            )}
          </AnimatePresence>

          {isUser &&
          (isSavedFavorite || shouldShowMessageTail(groupPosition)) ? (
            <div className="mt-1 flex items-center gap-1.5 px-1 text-[10px] text-muted-foreground">
              <span className="opacity-0 transition-opacity group-hover:opacity-100">
                {timeLabel}
              </span>
              {isSavedFavorite ? (
                <span className="rounded-full bg-warning/10 px-1.5 py-0.5 text-[10px] font-medium text-warning">
                  Favori
                </span>
              ) : null}
            </div>
          ) : null}

          <MayMessageReactionsBar
            assistantName={assistantName}
            disabled={disabled || isStreaming}
            onToggleUserReaction={(emoji, hasUser) =>
              void onToggleReaction(message.id, emoji, hasUser)
            }
            reactions={message.reactions}
          />

          {isStreaming || selectionMode ? null : (
            <div
              className={cn(
                "mt-1 flex flex-wrap items-center gap-0.5 transition-all duration-150",
                mobileActionsOpen || message.feedback
                  ? "translate-y-0 opacity-100"
                  : "translate-y-0.5 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-within:translate-y-0 focus-within:opacity-100"
              )}
            >
              <MayReactionPickerButton
                disabled={disabled}
                onPickEmoji={(emoji) => {
                  const alreadyHasUser = message.reactions.some(
                    (r) => r.actor === "user" && r.emoji === emoji
                  );
                  void onToggleReaction(message.id, emoji, alreadyHasUser);
                }}
              />
              <Button
                aria-label={
                  isSavedFavorite
                    ? "Retirer des favoris"
                    : "Ajouter aux favoris"
                }
                className={cn(
                  "h-7 w-7 transition-transform active:scale-90",
                  isSavedFavorite
                    ? "text-warning"
                    : "text-muted-foreground hover:text-foreground"
                )}
                disabled={disabled}
                onClick={() => void onToggleFavorite(message)}
                size="icon-sm"
                title={
                  isSavedFavorite
                    ? "Retirer des favoris"
                    : "Ajouter aux favoris"
                }
                type="button"
                variant="ghost"
              >
                <StarIcon
                  className={cn(
                    "size-3.5",
                    isSavedFavorite && "fill-current text-warning"
                  )}
                />
              </Button>
              <Button
                aria-label="Copier le message"
                className={cn(
                  "h-7 w-7 transition-transform active:scale-90",
                  copied
                    ? "text-success"
                    : "text-muted-foreground hover:text-foreground"
                )}
                onClick={() => void handleCopyText()}
                size="icon-sm"
                title={copied ? "Copié" : "Copier"}
                type="button"
                variant="ghost"
              >
                {copied ? (
                  <CheckIcon className="size-3.5" />
                ) : (
                  <CopyIcon className="size-3.5" />
                )}
              </Button>

              {!isUser || nextAssistantMessageId ? (
                <RetryDropdown
                  align={isUser ? "end" : "start"}
                  disabled={disabled}
                  label="Régénérer"
                  onSelect={(variant) =>
                    void onRegenerate(
                      isUser ? nextAssistantMessageId! : message.id,
                      variant
                    )
                  }
                  variant="icon"
                />
              ) : null}

              {isUser ? null : (
                <MayFeedbackMenu
                  disabled={disabled}
                  feedback={message.feedback}
                  onDeleteFeedback={() => onDeleteFeedback(message.id)}
                  onSubmitFeedback={(payload) =>
                    onSubmitFeedback(message.id, payload)
                  }
                />
              )}

              <MayReplyForwardMenu
                disabled={disabled}
                onForwardToChat={() => onForwardToChat(message)}
                onReply={() => onReply(message)}
              />

              <Button
                aria-label="Supprimer le message"
                className="h-7 w-7 text-muted-foreground transition-transform hover:text-destructive active:scale-90"
                disabled={disabled}
                onClick={() => void onDelete(message.id)}
                size="icon-sm"
                title="Supprimer"
                type="button"
                variant="ghost"
              >
                <TrashIcon className="size-3.5" />
              </Button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    aria-label="Plus d'actions"
                    className="h-7 w-7 text-muted-foreground transition-transform hover:text-foreground active:scale-90"
                    size="icon-sm"
                    title="Plus d'actions"
                    type="button"
                    variant="ghost"
                  >
                    <MoreHorizontalIcon className="size-3.5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align={isUser ? "end" : "start"}
                  className="w-56"
                >
                  <DropdownMenuItem
                    disabled={disabled}
                    onClick={() => void onToggleFavorite(message)}
                  >
                    <StarIcon
                      className={cn(
                        "size-4",
                        isSavedFavorite && "text-warning"
                      )}
                    />
                    <span>
                      {isSavedFavorite
                        ? "Retirer des favoris"
                        : "Ajouter aux favoris"}
                    </span>
                  </DropdownMenuItem>

                  {fullPlainText.trim() ? (
                    <>
                      <DropdownMenuItem onClick={handleSpeak}>
                        {isSpeaking ? (
                          <>
                            <VolumeXIcon className="size-4" />
                            <span>Arrêter la lecture</span>
                          </>
                        ) : (
                          <>
                            <Volume2Icon className="size-4" />
                            <span>Écouter</span>
                          </>
                        )}
                      </DropdownMenuItem>

                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger
                          disabled={translation.isPending}
                        >
                          <LanguagesIcon className="size-4" />
                          <span>
                            {translation.isPending ? "Traduction…" : "Traduire"}
                          </span>
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="max-h-72 w-48 overflow-y-auto">
                          {defaultTarget ? (
                            <>
                              <DropdownMenuItem
                                onClick={() => void translate(defaultTarget)}
                              >
                                {translationTargetLabel(defaultTarget)} (préf.)
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                            </>
                          ) : null}
                          {TRANSLATION_TARGETS.map((target) => (
                            <DropdownMenuItem
                              key={target.code}
                              onClick={() => void translate(target.code)}
                            >
                              {target.label}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                    </>
                  ) : null}

                  <DropdownMenuItem onClick={() => setShareOpen(true)}>
                    <Share2Icon className="size-4" />
                    <span>Partager</span>
                  </DropdownMenuItem>

                  <DropdownMenuItem
                    onClick={() => {
                      downloadMayMarkdown([message]);
                      toast.success("Message exporté en Markdown.");
                    }}
                  >
                    <DownloadIcon className="size-4" />
                    <span>Exporter en Markdown</span>
                  </DropdownMenuItem>

                  <DropdownMenuItem
                    onClick={() => onStartSelection(message.id)}
                  >
                    <CheckIcon className="size-4" />
                    <span>Sélectionner</span>
                  </DropdownMenuItem>

                  <DropdownMenuSeparator />

                  {isUser ? (
                    <DropdownMenuItem
                      disabled={disabled}
                      onClick={() => {
                        setEditDraft(textContent);
                        setIsEditing(true);
                      }}
                    >
                      <PencilIcon className="size-4" />
                      <span>Modifier</span>
                    </DropdownMenuItem>
                  ) : null}
                  {!isUser || nextAssistantMessageId ? (
                    <RetryDropdown
                      asSubmenu
                      disabled={disabled}
                      label="Régénérer"
                      onSelect={(variant) =>
                        void onRegenerate(
                          isUser ? nextAssistantMessageId! : message.id,
                          variant
                        )
                      }
                    />
                  ) : null}
                  <DropdownMenuItem
                    disabled={disabled}
                    onClick={() => void onDelete(message.id)}
                    variant="destructive"
                  >
                    <TrashIcon className="size-4" />
                    <span>Supprimer</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}

          {translation.text || translation.isPending ? (
            <div className="mt-1.5 w-full max-w-full">
              <MessageTranslationBlock state={translation} />
            </div>
          ) : null}
        </div>
      </div>
      <MayMessageShareDialog
        messageId={message.id}
        messageText={
          textContent ||
          cardParts
            .map((c) =>
              "summary" in c ? c.summary : "title" in c ? c.title : ""
            )
            .filter(Boolean)
            .join("\n")
        }
        onOpenChange={setShareOpen}
        open={shareOpen}
      />
    </motion.article>
  );
}
