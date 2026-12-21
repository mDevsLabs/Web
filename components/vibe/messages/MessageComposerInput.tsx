import {
  ArrowUpIcon as ArrowUp,
  CheckIcon as Check,
  Loader2Icon as Loader2,
  MicIcon as Mic,
  MicOffIcon as MicOff,
  TypeIcon as Type,
} from "@mdevs/icons";
import { motion } from "framer-motion";
import type React from "react";
import { MessageRichInput } from "@/components/vibe/messages/MessageRichInput";

export function MessageComposerInputAndSend({
  activePartnerBlocked,
  animationsEnabled,
  attachedMediaCount,
  editingMessage,
  focusMode,
  formattingPinned,
  isListening,
  isSending,
  isSupported,
  justSent,
  messageCharLimit,
  messagePlain,
  onRichInputChange,
  onSendMessage,
  onStartListening,
  onStopListening,
  onToggleFormatting,
  onUserInput,
  overLimit,
  recallLastMessage,
  richInputRef,
  words,
}: {
  activePartnerBlocked: boolean;
  animationsEnabled: boolean;
  attachedMediaCount: number;
  editingMessage: unknown;
  focusMode: boolean;
  formattingPinned: boolean;
  isListening: boolean;
  isSending: boolean;
  isSupported: boolean;
  justSent: boolean;
  messageCharLimit: number;
  messagePlain: string;
  onRichInputChange: (html: string, text: string) => void;
  onSendMessage: () => void;
  onStartListening: () => void;
  onStopListening: () => void;
  onToggleFormatting: () => void;
  onUserInput: () => void;
  overLimit: boolean;
  recallLastMessage: () => void;
  richInputRef: React.RefObject<any>;
  words: number;
}) {
  return (
    <>
      <div
        className={`vibe-chat-input-pill flex-1 flex px-3 min-w-0 ${
          focusMode ? "items-start py-2" : "items-center py-1"
        }`}
      >
        {!editingMessage && (
          <button
            aria-pressed={formattingPinned}
            className={`p-1.5 rounded-full transition-colors shrink-0 ${
              formattingPinned
                ? "text-black vibe-dark:text-white bg-black/10 vibe-dark:bg-white/10"
                : "vibe-chat-icon-btn"
            }`}
            onClick={onToggleFormatting}
            onMouseDown={(e) => e.preventDefault()}
            title={
              formattingPinned
                ? "Masquer la mise en forme"
                : "Afficher la mise en forme"
            }
            type="button"
          >
            <Type className="w-3.5 h-3.5" />
          </button>
        )}

        <MessageRichInput
          className={`flex-1 min-w-0 py-1 text-xs overflow-y-auto whitespace-pre-wrap break-words ${
            focusMode ? "max-h-none text-sm leading-relaxed" : "max-h-32"
          }`}
          disabled={activePartnerBlocked}
          maxChars={messageCharLimit}
          onChange={onRichInputChange}
          onEmptyArrowUp={recallLastMessage}
          onEnterSend={() => {
            if (!activePartnerBlocked && !isSending) onSendMessage();
          }}
          onUserInput={onUserInput}
          placeholder={
            isListening
              ? "Parlez, dictée en cours..."
              : editingMessage
                ? "Modifier votre message..."
                : "Écrire un message..."
          }
          ref={richInputRef}
        />

        {isSupported && (
          <button
            className={`p-1.5 rounded-full transition-colors ml-1.5 shrink-0 ${
              isListening
                ? "bg-red-500 text-white animate-pulse"
                : "vibe-chat-icon-btn"
            }`}
            onClick={isListening ? onStopListening : onStartListening}
            title={isListening ? "Arrêter la dictée" : "Dicter le message"}
            type="button"
          >
            {isListening ? (
              <MicOff className="w-4 h-4" />
            ) : (
              <Mic className="w-4 h-4" />
            )}
          </button>
        )}
      </div>

      <motion.button
        className={`vibe-chat-send-btn w-10 h-10 rounded-full flex items-center justify-center transition-all disabled:opacity-40 shrink-0 shadow cursor-pointer ${
          justSent ? "just-sent animate-pop" : ""
        } ${focusMode ? "self-end" : ""}`}
        disabled={
          activePartnerBlocked ||
          (!messagePlain.trim() && attachedMediaCount === 0) ||
          isSending ||
          overLimit
        }
        title={
          editingMessage ? "Enregistrer la modification" : "Envoyer le message"
        }
        transition={{ damping: 22, stiffness: 500, type: "spring" }}
        type="submit"
        whileTap={animationsEnabled ? { scale: 0.85 } : undefined}
      >
        {isSending ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : justSent ? (
          <Check className="w-5 h-5 stroke-[2.5]" />
        ) : (
          <ArrowUp className="w-5 h-5 stroke-[2.5]" />
        )}
      </motion.button>

      {focusMode && (
        <div className="sr-only">
          {messagePlain.length}/{messageCharLimit} · {words} mots
        </div>
      )}
    </>
  );
}
