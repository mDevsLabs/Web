/**
 * Bulle de message du studio mAI : rendu riche, raisonnement, puces d'outils,
 * panneau d'approbation sensible et actions (copier, partager, éditer, publier).
 */

import {
  CheckIcon as Check,
  CopyIcon as Copy,
  Edit2Icon as Edit2,
  Loader2Icon as Loader2,
  SendIcon as Send,
  Share2Icon as Share2,
  SparklesIcon as Sparkles,
  XCircleIcon as XCircle,
} from "@mdevs/icons";
import type React from "react";
import {
  MessageBubbleTail,
  type MessageGroupPosition,
} from "@/components/common/message-bubble";
import { RetryDropdown } from "@/components/common/retry-dropdown";
import { RichContent } from "@/components/vibe/common/RichContent";
import { MaiReasoning } from "@/components/vibe/mai/MaiReasoning";
import { MaiToolChips } from "@/components/vibe/mai/MaiToolChips";
import type { ChatMessage } from "./MAIStudioSidebar";

export const MAIStudioMessageItem: React.FC<{
  animationsEnabled: boolean;
  copied: boolean;
  groupPosition: MessageGroupPosition;
  isApproving: boolean;
  isExecuting: boolean;
  isLast: boolean;
  isRegenerating: boolean;
  message: ChatMessage;
  onApproveTool: (approved: boolean) => void;
  onCopy: (id: string, text: string) => void;
  onEditPrompt: (text: string) => void;
  onPublishAsPost: (content: string, imageUrl?: string) => void;
  onRegenerate: (variant?: "default" | "shorter" | "longer") => void;
  onShare: (text: string) => void;
  pendingTool: { args: any; name: string } | null;
  showTail: boolean;
}> = ({
  animationsEnabled,
  copied,
  groupPosition,
  isApproving,
  isExecuting,
  isLast,
  isRegenerating,
  message: m,
  onApproveTool,
  onCopy,
  onEditPrompt,
  onPublishAsPost,
  onRegenerate,
  onShare,
  pendingTool,
  showTail,
}) => {
  const isMe = m.sender === "user";
  const imageUrl =
    m.toolCalls?.find((tc) => tc.result?.result?.imageUrl)?.result?.result
      ?.imageUrl ||
    m.toolExecuted?.result?.result?.imageUrl ||
    null;

  return (
    <div
      className={`group flex flex-col ${isMe ? "items-end" : "items-start"} ${
        showTail ? "mb-2" : "mb-0.5"
      } ${
        animationsEnabled
          ? isMe
            ? "animate-[fade-up_0.25s_cubic-bezier(0.22,1,0.36,1)]"
            : "message-fade-in"
          : ""
      }`}
    >
      <div
        className={`relative max-w-[85%] rounded-[22px] px-4 py-3 text-xs leading-relaxed sm:text-sm ${
          isMe
            ? "vibe-msg-grouped-me bg-[var(--bubble-outgoing)] font-medium text-[var(--bubble-outgoing-foreground)] shadow-sm"
            : "vibe-msg-grouped-partner bg-zinc-800 text-zinc-100"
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
          {!isMe && (
            <div className="mb-2 flex items-center justify-between gap-2 border-b border-zinc-700/80 pb-2 font-mono text-[11px] text-zinc-300">
              <span className="flex items-center gap-1 font-bold text-white">
                <Sparkles className="h-3 w-3" />
                mAI
              </span>
              <span>{m.time}</span>
            </div>
          )}

          <MaiReasoning defaultOpen={!isMe && isLast} text={m.reasoning} />

          <div className="space-y-2 leading-relaxed">
            <RichContent className="leading-relaxed" content={m.content} />
          </div>

          <MaiToolChips className="mt-2.5" toolCalls={m.toolCalls} />

          {m.requiresApproval && pendingTool && (
            <div className="mt-3 space-y-2 rounded-2xl border border-amber-500/40 bg-zinc-900 p-3">
              <p className="font-mono text-[11px] tracking-wide text-amber-300 uppercase">
                Outil sensible: {pendingTool.name}
              </p>
              <pre className="max-h-24 overflow-y-auto whitespace-pre-wrap break-all text-[10px] text-zinc-400">
                {JSON.stringify(pendingTool.args, null, 2)}
              </pre>
              <div className="flex items-center gap-2">
                <button
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white py-2 text-xs font-bold text-black transition-colors hover:bg-zinc-200 disabled:opacity-50"
                  disabled={isApproving}
                  onClick={() => onApproveTool(true)}
                  type="button"
                >
                  {isApproving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  Approuver
                </button>
                <button
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 py-2 text-xs font-bold text-zinc-200 transition-colors hover:bg-zinc-700 disabled:opacity-50"
                  disabled={isApproving}
                  onClick={() => onApproveTool(false)}
                  type="button"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Refuser
                </button>
              </div>
            </div>
          )}

          {imageUrl && (
            <div className="mt-3 overflow-hidden rounded-2xl border border-zinc-700">
              <img
                alt="Génération mAI"
                className="max-h-96 w-full object-cover"
                src={imageUrl}
              />
            </div>
          )}

          <div
            className={`mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t pt-2.5 font-mono text-[11px] ${isMe ? "justify-end border-white/20 text-white/85" : "justify-between border-zinc-700/80 text-zinc-300"}`}
          >
            <div className="flex items-center gap-2">
              <button
                className="flex items-center gap-1 rounded-md p-1 transition-colors hover:text-white"
                onClick={() => onCopy(m.id, m.content)}
                title="Copier le texte"
                type="button"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-green-300" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copied ? "Copié!" : "Copier"}</span>
              </button>

              <button
                className="flex items-center gap-1 rounded-md p-1 transition-colors hover:text-white"
                onClick={() => onShare(m.content)}
                title="Partager par message Vibe"
                type="button"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Partager</span>
              </button>

              {isMe && (
                <button
                  className="flex items-center gap-1 rounded-md p-1 transition-colors hover:text-white"
                  onClick={() => onEditPrompt(m.content)}
                  title="Modifier le prompt"
                  type="button"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                  <span>Modifier</span>
                </button>
              )}
            </div>

            {!isMe && (
              <div className="flex items-center gap-2">
                {isLast &&
                  !m.toolExecuted &&
                  !(m.toolCalls && m.toolCalls.length > 0) && (
                    <RetryDropdown
                      align="end"
                      disabled={
                        isRegenerating ||
                        isExecuting ||
                        Boolean(m.requiresApproval)
                      }
                      label="Réessayer"
                      loading={isRegenerating}
                      onSelect={(variant) => onRegenerate(variant)}
                      variant="dark"
                    />
                  )}
                <button
                  className="flex items-center gap-1 p-1 text-zinc-300 transition-colors hover:text-white"
                  onClick={() =>
                    onPublishAsPost(m.content, imageUrl || undefined)
                  }
                  title="Publier sur Vibe"
                  type="button"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Publier sur Vibe</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {isMe && showTail && (
        <span className="mt-1 px-2 font-mono text-[10px] text-zinc-500">
          {m.time}
        </span>
      )}
    </div>
  );
};
