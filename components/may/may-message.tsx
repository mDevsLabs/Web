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
import { useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import { MayAvatar } from "@/components/may/may-avatar";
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

export function MayMessageItem({
  disabled = false,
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
  disabled?: boolean;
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

  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(textContent);
  const [savingEdit, setSavingEdit] = useState(false);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  return (
    <article
      className={cn(
        "group relative flex w-full flex-col rounded-2xl px-2 py-2 transition-colors",
        highlighted && "bg-info/10 ring-1 ring-info/30",
        isUser ? "items-end" : "items-start"
      )}
      data-may-message-id={message.id}
      id={`may-msg-${message.id}`}
      onTouchCancel={handleTouchEnd}
      onTouchEnd={handleTouchEnd}
      onTouchStart={handleTouchStart}
    >
      <div
        className={cn(
          "flex max-w-[92%] sm:max-w-[82%]",
          isUser ? "flex-col items-end" : "w-full items-start gap-3"
        )}
      >
        {isUser ? null : (
          <div className="mt-0.5 shrink-0">
            <MayAvatar variant="message" />
          </div>
        )}

        <div
          className={cn("min-w-0 flex-1", isUser && "flex flex-col items-end")}
        >
          {!isUser && showAuthorHeader ? (
            <div className="mb-1 flex items-center gap-2">
              <span className="text-xs font-semibold text-foreground">May</span>
              <span className="text-[11px] text-muted-foreground">
                {timeLabel}
              </span>
              {message.pinned ? (
                <span className="text-[10px] font-medium text-warning">
                  Épinglé
                </span>
              ) : null}
              {message.favorited ? (
                <span className="text-[10px] font-medium text-warning">
                  Favori
                </span>
              ) : null}
            </div>
          ) : null}

          {isEditing ? (
            <div className="w-full min-w-[260px] space-y-2 rounded-2xl border border-border bg-card p-3">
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
            </div>
          ) : (
            <>
              {textContent ? (
                <div
                  className={cn(
                    "text-sm leading-relaxed",
                    isUser
                      ? "rounded-2xl rounded-br-sm bg-foreground px-4 py-2.5 text-background"
                      : "prose prose-sm dark:prose-invert max-w-none text-foreground"
                  )}
                >
                  {isUser ? (
                    <p className="whitespace-pre-wrap break-words">
                      {textContent}
                    </p>
                  ) : (
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {textContent}
                    </ReactMarkdown>
                  )}
                  {message.interrupted ? (
                    <span className="mt-1 inline-block text-[11px] italic text-muted-foreground">
                      (Réponse interrompue)
                    </span>
                  ) : null}
                </div>
              ) : null}

              {cardParts.length > 0 ? (
                <div className="mt-2 space-y-2">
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
                          className="block overflow-hidden rounded-xl border border-border/60"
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
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-1 text-xs text-foreground hover:bg-muted/60"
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
                      className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/30 px-2.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground"
                      href={src.url}
                      key={src.url}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      <span className="max-w-[180px] truncate">
                        {src.title}
                      </span>
                      <ExternalLinkIcon className="size-3 shrink-0" />
                    </a>
                  ))}
                </div>
              ) : null}
            </>
          )}

          {isUser ? (
            <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
              <span>{timeLabel}</span>
              {message.pinned ? (
                <span className="text-warning">Épinglé</span>
              ) : null}
              {message.favorited ? (
                <span className="text-warning">Favori</span>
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
                "mt-1 flex flex-wrap items-center gap-0.5 transition-opacity",
                mobileActionsOpen
                  ? "opacity-100"
                  : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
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
                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                onClick={() => void handleCopyText()}
                size="icon-sm"
                title="Copier"
                type="button"
                variant="ghost"
              >
                <CopyIcon className="size-3.5" />
              </Button>
              <Button
                aria-label={
                  message.pinned ? "Retirer l'épingle" : "Épingler le message"
                }
                className={cn(
                  "h-7 w-7",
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
                  "h-7 w-7",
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
                className="h-7 w-7 text-muted-foreground hover:text-foreground"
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
                    className="h-7 w-7 text-muted-foreground hover:text-foreground"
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
                    className="h-7 w-7 text-muted-foreground hover:text-destructive"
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
                  className="h-7 w-7 text-muted-foreground hover:text-foreground"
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
    </article>
  );
}
