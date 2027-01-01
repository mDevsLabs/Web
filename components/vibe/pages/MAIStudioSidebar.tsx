"use client";

import {
  ClipboardCopyIcon as ClipboardCopy,
  CopyPlusIcon as CopyPlus,
  DownloadIcon as Download,
  Edit2Icon as Edit2,
  FileJsonIcon as FileJson,
  Loader2Icon as Loader2,
  MessagesSquareIcon as MessagesSquare,
  MoreVerticalIcon as MoreVertical,
  SquarePenIcon as SquarePen,
  Trash2Icon as Trash2,
} from "@mdevs/icons";
import type React from "react";
import {
  renderInlineRichMarkdown,
  stripMarkdownText,
} from "@/components/vibe/common/richMarkdown";
import { sanitizeRichHtml } from "@/components/vibe/common/richSanitizer";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import type {
  MAIConversationSummary,
  MaiToolCall,
} from "@/lib/vibe/types/vibe";

/** Formate le Markdown inline dans l'historique mAI (gras, code, etc.) sans astérisques bruts */
export const formatConversationPreview = (
  preview?: string,
  messageCount?: number
): { __html: string } | string => {
  if (!preview) {
    const count = messageCount || 0;
    return `${count} message${count > 1 ? "s" : ""}`;
  }
  const cleaned = preview
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/^#+\s+/gm, "")
    .replace(/^>\s+/gm, "")
    .replace(/^[-*+]\s+/gm, "")
    .replace(/^\d+\.\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();

  const inlineHtml = renderInlineRichMarkdown(cleaned);
  return { __html: sanitizeRichHtml(inlineHtml) };
};

export interface ChatMessage {
  content: string;
  id: string;
  modelUsed?: string;
  /** Réflexion persistée du fournisseur. */
  reasoning?: string;
  requiresApproval?: boolean;
  sender: "user" | "mai";
  /** Id serveur du message persisté (mai_messages.id). */
  serverId?: string;
  time: string;
  /** Outils utilisés par l'IA (chips persistantes). */
  toolCalls?: MaiToolCall[];
  toolExecuted?: any;
}

export const formatConvDate = (iso?: string): string => {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    const sameDay = d.toDateString() === new Date().toDateString();
    return sameDay
      ? d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
      : d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  } catch {
    return "";
  }
};

export const DEFAULT_MODELS = [
  {
    description: "Modèle par défaut de l'application, rapide et multimodal",
    id: DEFAULT_CHAT_MODEL,
    name: "Gemini 3.8 Flash",
    provider: "Google",
  },
  {
    description: "Modèle IA d'élite mAI — Raisonnement profond & Vision",
    id: "mai-1.5-apex",
    name: "mAI 1.5 Apex",
    provider: "mDevsLabs",
  },
  {
    description: "Modèle agile mAI ultra-rapide",
    id: "mai-1.5-light",
    name: "mAI 1.5 Light",
    provider: "mDevsLabs",
  },
  {
    description: "Vitesse instantanée et compréhension multimodale",
    id: "google/gemini-2.5-flash",
    name: "Gemini 2.5 Flash",
    provider: "Google",
  },
  {
    description: "Raisonnement avancé et synthèse complexe",
    id: "google/gemini-2.5-pro",
    name: "Gemini 2.5 Pro",
    provider: "Google",
  },
  {
    description: "Écriture élégante et codage expert",
    id: "anthropic/claude-3.7-sonnet",
    name: "Claude 3.7 Sonnet",
    provider: "Anthropic",
  },
  {
    description: "Modèle polyvalent haut de gamme",
    id: "openai/gpt-4o",
    name: "GPT-4o",
    provider: "OpenAI",
  },
  {
    description: "Performances logiques et mathématiques",
    id: "deepseek/deepseek-chat",
    name: "DeepSeek V3",
    provider: "DeepSeek",
  },
];

export function MAIStudioConversationList(props: {
  activeConversationId: string | null;
  cancelRenameRef: React.MutableRefObject<boolean>;
  convItemMenuId: string | null;
  conversations: MAIConversationSummary[];
  conversationsLoading: boolean;
  handleCopyConversation: (id: string) => void;
  handleCopyConversationAsJson: (id: string) => void;
  handleDeleteConversation: (id: string) => void;
  handleDuplicateConversation: (id: string) => void;
  handleExportConversation: (id: string, format: "md" | "json") => void;
  handleNewConversation: () => void;
  handleRenameConversation: (id: string, title: string) => void;
  handleSelectConversation: (id: string) => void;
  renameDraft: string;
  renamingId: string | null;
  setConvItemMenuId: (id: string | null) => void;
  setRenameDraft: (val: string) => void;
  setRenamingId: (id: string | null) => void;
}) {
  const {
    activeConversationId,
    cancelRenameRef,
    convItemMenuId,
    conversations,
    conversationsLoading,
    handleCopyConversation,
    handleCopyConversationAsJson,
    handleDeleteConversation,
    handleDuplicateConversation,
    handleExportConversation,
    handleNewConversation,
    handleRenameConversation,
    handleSelectConversation,
    renameDraft,
    renamingId,
    setConvItemMenuId,
    setRenameDraft,
    setRenamingId,
  } = props;
  return (
    <>
      <div className="p-3 border-b border-[var(--border-subtle)] vibe-dark:border-zinc-800 flex items-center justify-between gap-2 shrink-0">
        <span className="text-xs font-bold text-[var(--text-primary)] vibe-dark:text-white uppercase tracking-wide flex items-center gap-1.5">
          <MessagesSquare className="w-3.5 h-3.5" /> Discussions
        </span>
        <button
          className="p-1.5 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--chat-hover)] vibe-dark:text-zinc-400 vibe-dark:hover:text-white vibe-dark:hover:bg-zinc-900 transition-colors"
          onClick={handleNewConversation}
          title="Nouvelle discussion mAI"
        >
          <SquarePen className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5 min-h-0">
        {conversationsLoading && conversations.length === 0 ? (
          <div className="p-4 text-center text-[11px] text-zinc-500 flex items-center justify-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Chargement…
          </div>
        ) : conversations.length === 0 ? (
          <p className="p-4 text-center text-[11px] text-zinc-500">
            Aucune discussion pour l'instant.
          </p>
        ) : (
          conversations.map((c) => {
            const isActive = c.id === activeConversationId;
            const isRenaming = renamingId === c.id;
            return (
              <div
                className={`group/item relative rounded-xl transition-colors ${isActive ? "bg-[var(--chat-hover)] vibe-dark:bg-zinc-900" : "hover:bg-[var(--chat-hover)]/60 vibe-dark:hover:bg-zinc-900/60"}`}
                key={c.id}
              >
                {isRenaming ? (
                  <input
                    autoFocus
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] vibe-dark:bg-zinc-900 vibe-dark:border-zinc-700 vibe-dark:text-white focus-visible:ring-2 focus-visible:ring-zinc-400/60"
                    maxLength={120}
                    onBlur={() => {
                      if (cancelRenameRef.current) {
                        cancelRenameRef.current = false;
                        return;
                      }
                      handleRenameConversation(c.id, renameDraft);
                    }}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleRenameConversation(c.id, renameDraft);
                      }
                      if (e.key === "Escape") {
                        e.preventDefault();
                        cancelRenameRef.current = true;
                        setRenamingId(null);
                        setRenameDraft("");
                      }
                    }}
                    value={renameDraft}
                  />
                ) : (
                  <button
                    className="w-full text-left px-3 py-2 pr-9"
                    onClick={() => handleSelectConversation(c.id)}
                    type="button"
                  >
                    <span className="flex items-center gap-1.5">
                      <span className="block text-[11px] font-bold text-[var(--text-primary)] vibe-dark:text-white truncate flex-1">
                        {stripMarkdownText(c.title)}
                      </span>
                      <span className="text-[9px] text-zinc-600 font-mono shrink-0">
                        {formatConvDate(c.updated_at)}
                      </span>
                    </span>
                    {(() => {
                      const formatted = formatConversationPreview(
                        c.preview,
                        c.message_count
                      );
                      if (typeof formatted === "string") {
                        return (
                          <span className="block text-[10px] text-zinc-600 truncate mt-0.5">
                            {formatted}
                          </span>
                        );
                      }
                      return (
                        <span
                          className="block text-[10px] text-[var(--text-secondary)] vibe-dark:text-zinc-500 truncate mt-0.5 [&_strong]:font-semibold [&_strong]:text-[var(--text-primary)] vibe-dark:[&_strong]:text-zinc-300 [&_b]:font-semibold [&_b]:text-[var(--text-primary)] vibe-dark:[&_b]:text-zinc-300 [&_code]:bg-[var(--chat-hover)] vibe-dark:[&_code]:bg-zinc-800 [&_code]:px-1 [&_code]:rounded [&_code]:text-[9px]"
                          // biome-ignore lint/security/noDangerouslySetInnerHtml: aperçu produit par formatConversationPreview → sanitizeRichHtml (DOMPurify).
                          dangerouslySetInnerHTML={formatted}
                        />
                      );
                    })()}
                  </button>
                )}
                {!isRenaming && (
                  <div className="absolute right-1 top-1.5">
                    <button
                      className={`p-1 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--chat-hover)] vibe-dark:text-zinc-500 vibe-dark:hover:text-white vibe-dark:hover:bg-zinc-800 transition-opacity ${convItemMenuId === c.id ? "opacity-100" : "opacity-0 group-hover/item:opacity-100"}`}
                      onClick={() =>
                        setConvItemMenuId(convItemMenuId === c.id ? null : c.id)
                      }
                      title="Actions de la discussion"
                      type="button"
                    >
                      <MoreVertical className="w-3.5 h-3.5" />
                    </button>
                    {convItemMenuId === c.id && (
                      <>
                        <div
                          className="fixed inset-0 z-30"
                          onClick={() => setConvItemMenuId(null)}
                        />
                        <div className="absolute right-0 top-full mt-1 w-48 z-40 p-1 rounded-xl vibe-menu shadow-2xl animate-fadeIn">
                          <button
                            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[11px] text-[var(--text-primary)] hover:bg-[var(--chat-hover)] vibe-dark:text-zinc-300 vibe-dark:hover:bg-zinc-800 vibe-dark:hover:text-white text-left"
                            onClick={() => {
                              setConvItemMenuId(null);
                              setRenamingId(c.id);
                              setRenameDraft(c.title);
                            }}
                            type="button"
                          >
                            <Edit2 className="w-3.5 h-3.5" /> Renommer
                          </button>
                          <button
                            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[11px] text-[var(--text-primary)] hover:bg-[var(--chat-hover)] vibe-dark:text-zinc-300 vibe-dark:hover:bg-zinc-800 vibe-dark:hover:text-white text-left"
                            onClick={() => handleDuplicateConversation(c.id)}
                            type="button"
                          >
                            <CopyPlus className="w-3.5 h-3.5" /> Dupliquer
                          </button>
                          <div className="border-t border-[var(--border-subtle)] vibe-dark:border-zinc-800 my-1" />
                          <button
                            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[11px] text-[var(--text-primary)] hover:bg-[var(--chat-hover)] vibe-dark:text-zinc-300 vibe-dark:hover:bg-zinc-800 vibe-dark:hover:text-white text-left"
                            onClick={() => handleExportConversation(c.id, "md")}
                            type="button"
                          >
                            <Download className="w-3.5 h-3.5" /> Exporter
                            (Markdown)
                          </button>
                          <button
                            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[11px] text-[var(--text-primary)] hover:bg-[var(--chat-hover)] vibe-dark:text-zinc-300 vibe-dark:hover:bg-zinc-800 vibe-dark:hover:text-white text-left"
                            onClick={() =>
                              handleExportConversation(c.id, "json")
                            }
                            type="button"
                          >
                            <FileJson className="w-3.5 h-3.5" /> Exporter (JSON)
                          </button>
                          <button
                            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[11px] text-[var(--text-primary)] hover:bg-[var(--chat-hover)] vibe-dark:text-zinc-300 vibe-dark:hover:bg-zinc-800 vibe-dark:hover:text-white text-left"
                            onClick={() => handleCopyConversation(c.id)}
                            type="button"
                          >
                            <ClipboardCopy className="w-3.5 h-3.5" /> Copier
                            (Markdown)
                          </button>
                          <button
                            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[11px] text-[var(--text-primary)] hover:bg-[var(--chat-hover)] vibe-dark:text-zinc-300 vibe-dark:hover:bg-zinc-800 vibe-dark:hover:text-white text-left"
                            onClick={() => handleCopyConversationAsJson(c.id)}
                            type="button"
                          >
                            <ClipboardCopy className="w-3.5 h-3.5" /> Copier
                            (JSON)
                          </button>
                          <div className="border-t border-[var(--border-subtle)] vibe-dark:border-zinc-800 my-1" />
                          <button
                            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[11px] text-red-400 hover:bg-red-950/40 text-left"
                            onClick={() => handleDeleteConversation(c.id)}
                            type="button"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Supprimer
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </>
  );
}
