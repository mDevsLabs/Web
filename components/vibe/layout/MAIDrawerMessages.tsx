import {
  FileTextIcon as FileText,
  Loader2Icon as Loader2,
  RefreshCwIcon as RefreshCw,
  SparklesIcon as Sparkles,
} from "@mdevs/icons";
import { motion } from "framer-motion";
import type React from "react";
import { Shimmer } from "@/components/ai-elements/shimmer";
import {
  computeMessageGroupPosition,
  MessageBubbleTail,
  shouldShowMessageTail,
} from "@/components/common/message-bubble";
import { RichContent } from "@/components/vibe/common/RichContent";
import { MaiReasoning } from "@/components/vibe/mai/MaiReasoning";
import { MaiToolChips } from "@/components/vibe/mai/MaiToolChips";
import type { MaiToolCall } from "@/lib/vibe/types/vibe";

export interface MAIDrawerAttachedPostInfo {
  excerpt: string;
  id: string;
  username: string;
}

export interface MAIDrawerMessageItem {
  attachment?: MAIDrawerAttachedPostInfo;
  content: string;
  id: string;
  /** Réflexion persistée du fournisseur. */
  reasoning?: string;
  sender: "user" | "assistant";
  /** Id serveur du message persisté (mai_messages.id). */
  serverId?: string;
  timestamp: string;
  /** Outils utilisés par l'IA (chips persistantes). */
  toolCalls?: MaiToolCall[];
  toolResult?: {
    name?: string;
    result?: { result?: unknown; success?: boolean };
  } | null;
}

/**
 * Fil de messages, indicateur de réflexion et bannière d'approbation d'outil
 * du tiroir assistant mAI dans Vibe.
 */
export function MAIDrawerMessages({
  animationsEnabled,
  isApproving,
  isLoading,
  isRegenerating,
  messages,
  messagesEndRef,
  onApproveTool,
  onEditUserMessage,
  onRegenerate,
  onShareMessage,
  pendingTool,
}: {
  animationsEnabled: boolean;
  isApproving: boolean;
  isLoading: boolean;
  isRegenerating: boolean;
  messages: MAIDrawerMessageItem[];
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  onApproveTool: (approved: boolean) => void;
  onEditUserMessage: (content: string) => void;
  onRegenerate: () => void;
  onShareMessage: (content: string) => void;
  pendingTool: { name: string; args: unknown } | null;
}) {
  return (
    <>
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && (
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            className="h-full flex flex-col items-center justify-center text-center p-6 text-zinc-500 space-y-2"
            initial={animationsEnabled ? { opacity: 0, y: 10 } : false}
            transition={{ duration: 0.25 }}
          >
            <div className="flex size-10 items-center justify-center rounded-2xl bg-zinc-900 border border-zinc-800 text-zinc-200 mb-1">
              <Sparkles className="w-5 h-5" />
            </div>
            <p className="text-sm font-medium text-zinc-200">
              Prêt à répondre à vos requêtes.
            </p>
            <p className="text-xs text-zinc-400 max-w-xs">
              Tapez votre question ou utilisez les commandes @ ou /.
            </p>
          </motion.div>
        )}
        {(() => {
          const groupable = messages.map((item) => ({
            authorKey: item.sender,
          }));
          return messages.map((msg, msgIdx) => {
            const isMe = msg.sender === "user";
            const groupPosition = computeMessageGroupPosition(
              groupable,
              msgIdx
            );
            const showTail = shouldShowMessageTail(groupPosition);
            const groupClass = isMe
              ? "vibe-msg-grouped-me"
              : "vibe-msg-grouped-partner";
            return (
              <div
                className={`flex flex-col ${isMe ? "items-end" : "items-start"} ${
                  showTail ? "mb-2" : "mb-0.5"
                } ${
                  animationsEnabled
                    ? msg.sender === "assistant"
                      ? "message-fade-in"
                      : "animate-[fade-up_0.25s_cubic-bezier(0.22,1,0.36,1)]"
                    : ""
                }`}
                key={msg.id}
              >
                <div
                  className={`max-w-[85%] rounded-[20px] px-3.5 py-2.5 text-sm leading-relaxed relative ${groupClass} ${
                    isMe
                      ? "bg-[var(--bubble-outgoing)] text-[var(--bubble-outgoing-foreground)] font-medium shadow-sm"
                      : "bg-zinc-800 text-zinc-100"
                  }`}
                  data-group={groupPosition}
                >
                  {showTail && (
                    <MessageBubbleTail
                      color={isMe ? "var(--bubble-outgoing)" : "#27272a"}
                      direction={isMe ? "outgoing" : "incoming"}
                    />
                  )}
                  <div className="relative z-[1]">
                    <MaiReasoning
                      defaultOpen={
                        msg.sender === "assistant" &&
                        msgIdx === messages.length - 1
                      }
                      text={msg.reasoning}
                    />
                    {msg.sender === "assistant" ? (
                      <RichContent
                        className="leading-relaxed"
                        content={msg.content}
                      />
                    ) : (
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                    )}

                    {/* Publication mentionnée jointe au message */}
                    {msg.attachment && (
                      <div
                        className={`mt-2.5 p-2 rounded-xl flex items-start gap-2 ${
                          isMe
                            ? "bg-white/15 text-white border border-white/20"
                            : "bg-zinc-900 text-zinc-200 border border-zinc-700"
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5 mt-0.5 shrink-0 opacity-80" />
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold truncate">
                            Publication de @{msg.attachment.username}
                          </div>
                          <p className="text-[10px] leading-snug line-clamp-2">
                            {msg.attachment.excerpt}…
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Outils utilisés par mAI (chips persistantes, rechargées de l'historique) */}
                    <MaiToolChips
                      className="mt-2.5"
                      toolCalls={
                        msg.toolCalls?.length
                          ? msg.toolCalls
                          : msg.toolResult?.result?.result
                            ? [
                                {
                                  args: {},
                                  id: `legacy-${msg.id}`,
                                  name: msg.toolResult.name || "outil",
                                  result: msg.toolResult.result,
                                  status:
                                    msg.toolResult.result?.success === false
                                      ? "error"
                                      : "executed",
                                },
                              ]
                            : []
                      }
                    />

                    {/* Interactive Actions (Copy / Share / Edit / Regenerate) */}
                    <div
                      className={`flex items-center gap-2 pt-2 mt-2 border-t text-[10px] font-mono ${isMe ? "border-white/20 text-white/85 justify-end" : "border-zinc-700 text-zinc-400 justify-start"}`}
                    >
                      <button
                        className="hover:underline flex items-center gap-1"
                        onClick={() =>
                          navigator.clipboard.writeText(msg.content)
                        }
                        type="button"
                      >
                        <span>Copier</span>
                      </button>
                      <button
                        className="hover:underline flex items-center gap-1"
                        onClick={() => onShareMessage(msg.content)}
                        type="button"
                      >
                        <span>Partager</span>
                      </button>
                      {isMe && (
                        <button
                          className="hover:underline flex items-center gap-1"
                          onClick={() => onEditUserMessage(msg.content)}
                          type="button"
                        >
                          <span>Modifier</span>
                        </button>
                      )}
                      {msg.sender === "assistant" &&
                        msgIdx === messages.length - 1 &&
                        !msg.toolResult &&
                        !(msg.toolCalls && msg.toolCalls.length > 0) && (
                          <button
                            className="hover:underline flex items-center gap-1 disabled:opacity-40"
                            disabled={isRegenerating || isLoading}
                            onClick={onRegenerate}
                            title="Regénérer la réponse"
                            type="button"
                          >
                            {isRegenerating ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3 h-3" />
                            )}
                            <span>Regénérer</span>
                          </button>
                        )}
                    </div>
                  </div>
                </div>
                {showTail && (
                  <span className="text-[10px] text-zinc-500 mt-1 px-1 font-mono">
                    {msg.timestamp}
                  </span>
                )}
              </div>
            );
          });
        })()}

        {isLoading && (
          <div className="flex items-center gap-3 p-1">
            <div className="flex size-7 items-center justify-center rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300 shrink-0">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
            <Shimmer
              as="span"
              className="text-[13px] font-medium text-zinc-300"
              duration={1}
            >
              Réflexion
            </Shimmer>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Approbation d'outil sensible (bannière au-dessus du composeur) */}
      {pendingTool && (
        <div className="mx-3 mb-2 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-2">
          <p className="font-bold text-amber-500 flex items-center gap-1.5">
            Approbation requise: {pendingTool.name}
          </p>
          <pre className="text-[10px] text-zinc-500 overflow-x-auto max-h-20">
            {JSON.stringify(pendingTool.args, null, 2)}
          </pre>
          <div className="flex gap-2">
            <button
              className="flex-1 py-1.5 rounded-xl bg-white text-black text-[11px] font-bold disabled:opacity-40"
              disabled={isApproving}
              onClick={() => onApproveTool(true)}
              type="button"
            >
              {isApproving ? "Exécution…" : "Approuver"}
            </button>
            <button
              className="flex-1 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 text-[11px] font-bold disabled:opacity-40"
              disabled={isApproving}
              onClick={() => onApproveTool(false)}
              type="button"
            >
              Refuser
            </button>
          </div>
        </div>
      )}
    </>
  );
}
