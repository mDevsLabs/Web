"use client";

import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  FileTextIcon,
  Link2Icon,
  PencilIcon,
  PinIcon,
  RefreshCwIcon,
  StarIcon,
  TrashIcon,
  XIcon,
} from "@mdevs/icons";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import { Shimmer } from "@/components/ai-elements/shimmer";
import {
  MessageBubble,
  type MessageGroupPosition,
  shouldShowMessageTail,
} from "@/components/common/message-bubble";
import { MayAvatar, type MayAvatarState } from "@/components/may/may-avatar";
import { MayStructuredCard } from "@/components/may/may-cards";
import {
  MayMessageReactionsBar,
  MayReactionPickerButton,
} from "@/components/may/may-reactions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { MayCardPart, MayThreadMessage } from "@/lib/may/contracts";
import { cn } from "@/lib/utils";

type MessagePart = Record<string, unknown>;

function MayThinkingIndicator({ isBriefing }: { isBriefing: boolean }) {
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
          {isBriefing ? "Prépare votre briefing…" : "May réfléchit…"}
        </Shimmer>
      </div>
    </MessageBubble>
  );
}

export function MayMessageItem({
  animateEntrance = false,
  disabled = false,
  groupPosition = "single",
  highlighted = false,
  isStreaming = false,
  message,
  onApprovalDecision,
  onDelete,
  onEdit,
  onExportMay,
  onQuickPrompt,
  onRegenerate,
  onTogglePin,
  onToggleReaction,
  showAuthorHeader = true,
}: {
  animateEntrance?: boolean;
  disabled?: boolean;
  groupPosition?: MessageGroupPosition;
  highlighted?: boolean;
  isStreaming?: boolean;
  message: MayThreadMessage;
  onApprovalDecision: (
    approvalId: string,
    decision: "approved" | "denied"
  ) => Promise<void>;
  onDelete: (messageId: string) => Promise<void>;
  onEdit: (messageId: string, nextText: string) => Promise<void>;
  onExportMay: () => void;
  onQuickPrompt: (text: string) => void;
  onRegenerate: (messageId: string) => Promise<void>;
  onTogglePin: (
    messageId: string,
    kind: "pin" | "favorite",
    active: boolean
  ) => Promise<void>;
  onToggleReaction: (
    messageId: string,
    emoji: string,
    currentlyHasUser: boolean
  ) => Promise<void>;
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

  const sources = parts
    .filter((p) => p?.type === "source-url" && typeof p.url === "string")
    .map((p) => ({
      title: typeof p.title === "string" ? p.title : String(p.url),
      url: String(p.url),
    }));

  const fileParts = parts.filter(
    (p) => p?.type === "file" && typeof p.url === "string"
  );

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
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (longPressRef.current) clearTimeout(longPressRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    },
    []
  );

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
    const toCopy =
      textContent ||
      cardParts
        .map((c) => ("summary" in c ? c.summary : "title" in c ? c.title : ""))
        .filter(Boolean)
        .join("\n");
    if (!toCopy.trim()) return;
    await navigator.clipboard.writeText(toCopy);
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 1600);
    toast.success("Copié dans le presse-papiers.");
  };

  const handleCopyDeepLink = async () => {
    const url = `${window.location.origin}/may?message=${encodeURIComponent(message.id)}`;
    await navigator.clipboard.writeText(url);
    toast.success("Lien du message copié.");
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
        isUser ? "items-end" : "items-start"
      )}
      data-may-message-id={message.id}
      id={`may-msg-${message.id}`}
      initial={animateEntrance ? { opacity: 0, scale: 0.985, y: 10 } : false}
      onTouchCancel={handleTouchEnd}
      onTouchEnd={handleTouchEnd}
      onTouchStart={handleTouchStart}
      transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
    >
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
          {!isUser &&
          (isStreaming || message.pinned || message.favorited) &&
          showAuthorHeader ? (
            <div className="mb-1 flex items-center gap-1.5 px-1">
              {isStreaming ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                  <span className="inline-block size-1.5 animate-pulse rounded-full bg-foreground/70" />
                  {isWaitingFirstToken ? "Réfléchit" : "Écrit"}
                </span>
              ) : null}
              {message.pinned ? (
                <span className="rounded-full bg-warning/10 px-1.5 py-0.5 text-[10px] font-medium text-warning">
                  Épinglé
                </span>
              ) : null}
              {message.favorited ? (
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
                  <MayThinkingIndicator isBriefing={isBriefingStream} />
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
              </div>
            )}
          </AnimatePresence>

          {isUser &&
          (message.pinned ||
            message.favorited ||
            shouldShowMessageTail(groupPosition)) ? (
            <div className="mt-1 flex items-center gap-1.5 px-1 text-[10px] text-muted-foreground">
              <span className="opacity-0 transition-opacity group-hover:opacity-100">
                {timeLabel}
              </span>
              {message.pinned ? (
                <span className="rounded-full bg-warning/10 px-1.5 py-0.5 text-[10px] font-medium text-warning">
                  Épinglé
                </span>
              ) : null}
              {message.favorited ? (
                <span className="rounded-full bg-warning/10 px-1.5 py-0.5 text-[10px] font-medium text-warning">
                  Favori
                </span>
              ) : null}
            </div>
          ) : null}

          <MayMessageReactionsBar
            disabled={disabled || isStreaming}
            onToggleUserReaction={(emoji, hasUser) =>
              void onToggleReaction(message.id, emoji, hasUser)
            }
            reactions={message.reactions}
          />

          {isStreaming ? null : (
            <div
              className={cn(
                "mt-1 flex flex-wrap items-center gap-0.5 transition-all duration-150",
                mobileActionsOpen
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
              <Button
                aria-label={
                  message.pinned ? "Retirer l'épingle" : "Épingler le message"
                }
                className={cn(
                  "h-7 w-7 transition-transform active:scale-90",
                  message.pinned
                    ? "text-warning"
                    : "text-muted-foreground hover:text-foreground"
                )}
                disabled={disabled}
                onClick={() =>
                  void onTogglePin(message.id, "pin", message.pinned)
                }
                size="icon-sm"
                title={message.pinned ? "Désépingler" : "Épingler"}
                type="button"
                variant="ghost"
              >
                <PinIcon className="size-3.5" />
              </Button>
              <Button
                aria-label={
                  message.favorited
                    ? "Retirer des favoris"
                    : "Ajouter aux favoris"
                }
                className={cn(
                  "h-7 w-7 transition-transform active:scale-90",
                  message.favorited
                    ? "text-warning"
                    : "text-muted-foreground hover:text-foreground"
                )}
                disabled={disabled}
                onClick={() =>
                  void onTogglePin(message.id, "favorite", message.favorited)
                }
                size="icon-sm"
                title={message.favorited ? "Retirer favori" : "Favori"}
                type="button"
                variant="ghost"
              >
                <StarIcon className="size-3.5" />
              </Button>
              <Button
                aria-label="Copier le lien du message"
                className="h-7 w-7 text-muted-foreground transition-transform hover:text-foreground active:scale-90"
                onClick={() => void handleCopyDeepLink()}
                size="icon-sm"
                title="Copier le lien"
                type="button"
                variant="ghost"
              >
                <Link2Icon className="size-3.5" />
              </Button>

              {isUser ? (
                <>
                  <Button
                    aria-label="Modifier ce message"
                    className="h-7 w-7 text-muted-foreground transition-transform hover:text-foreground active:scale-90"
                    disabled={disabled}
                    onClick={() => {
                      setEditDraft(textContent);
                      setIsEditing(true);
                    }}
                    size="icon-sm"
                    title="Modifier"
                    type="button"
                    variant="ghost"
                  >
                    <PencilIcon className="size-3.5" />
                  </Button>
                  <Button
                    aria-label="Supprimer ce message"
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
                </>
              ) : (
                <Button
                  aria-label="Régénérer la réponse de May"
                  className="h-7 w-7 text-muted-foreground transition-transform hover:text-foreground active:scale-90"
                  disabled={disabled}
                  onClick={() => void onRegenerate(message.id)}
                  size="icon-sm"
                  title="Régénérer"
                  type="button"
                  variant="ghost"
                >
                  <RefreshCwIcon className="size-3.5" />
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </motion.article>
  );
}
