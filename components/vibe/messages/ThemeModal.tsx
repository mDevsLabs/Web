/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — THEME MODAL (components/vibe/messages/ThemeModal.tsx)
 * Modale de personnalisation des bulles, couleurs et fond de discussion
 * ============================================================================
 */

import { Button } from "@mdevs/ui/primitives/button";
import { Dialog } from "@mdevs/ui/primitives/dialog";
import type React from "react";
import { useVibePortalContainer } from "@/components/vibe/common/portal-container";
import {
  CHAT_BACKGROUND_THEMES,
  type ChatBackgroundTheme,
  MESSAGE_BUBBLE_SHAPES,
  MESSAGE_BUBBLE_THEMES,
  type MessageBubbleShape,
  type MessageBubbleTheme,
} from "@/lib/vibe/context/ThemeContext";

export interface ThemeModalProps {
  chatBackgroundTheme: ChatBackgroundTheme;
  messageBubbleShape: MessageBubbleShape;
  messageBubbleTheme: MessageBubbleTheme;
  onChangeChatBackgroundTheme: (bgId: ChatBackgroundTheme) => void;
  onChangeMessageBubbleShape: (shape: MessageBubbleShape) => void;
  onChangeMessageBubbleTheme: (themeId: MessageBubbleTheme) => void;
  onClose: () => void;
  open: boolean;
}

export const ThemeModal: React.FC<ThemeModalProps> = ({
  open,
  messageBubbleTheme,
  chatBackgroundTheme,
  messageBubbleShape,
  onClose,
  onChangeMessageBubbleTheme,
  onChangeChatBackgroundTheme,
  onChangeMessageBubbleShape,
}) => {
  const portalContainer = useVibePortalContainer();

  return (
    <Dialog
      className="w-full max-w-md vibe-chat-modal-content rounded-3xl p-5 text-zinc-900 vibe-dark:text-white max-h-[90vh] overflow-y-auto"
      closeLabel="Fermer"
      container={portalContainer}
      footer={
        <div className="flex justify-end">
          <Button
            className="vibe-chat-send-btn py-2 px-5 text-xs font-bold transition-colors shadow"
            onClick={onClose}
            size="sm"
          >
            Terminer
          </Button>
        </div>
      }
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      open={open}
      title="Personnaliser la discussion"
    >
      <div className="space-y-4">
        {/* Section 1 : Couleur ou Dégradé des bulles envoyées */}
        <div className="space-y-2">
          <label className="text-xs font-bold text-zinc-700 vibe-dark:text-zinc-300 flex items-center gap-1.5">
            <span>Bulle des messages envoyés</span>
          </label>
          <div className="grid grid-cols-2 gap-2">
            {Object.values(MESSAGE_BUBBLE_THEMES).map((themeOpt) => {
              const isSelected = messageBubbleTheme === themeOpt.id;
              return (
                <button
                  className={`vibe-chat-modal-card p-2.5 text-left flex items-center gap-2.5 transition-all ${
                    isSelected ? "selected shadow-md" : ""
                  }`}
                  key={themeOpt.id}
                  onClick={() => onChangeMessageBubbleTheme(themeOpt.id)}
                  type="button"
                >
                  <span
                    className="w-6 h-6 rounded-full shrink-0 border border-black/10 vibe-dark:border-white/20 shadow-inner"
                    style={{
                      background: themeOpt.gradient,
                      border: themeOpt.border,
                    }}
                  />
                  <span className="text-[11px] font-semibold truncate text-zinc-800 vibe-dark:text-zinc-200">
                    {themeOpt.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 2 : Fond de la zone de messages */}
        <div className="space-y-2 pt-2 border-t border-zinc-200 vibe-dark:border-zinc-900">
          <label className="text-xs font-bold text-zinc-700 vibe-dark:text-zinc-300">
            Fond de la discussion
          </label>
          <div className="grid grid-cols-2 gap-2">
            {Object.values(CHAT_BACKGROUND_THEMES).map((bgOpt) => {
              const isSelected = chatBackgroundTheme === bgOpt.id;
              return (
                <button
                  className={`vibe-chat-modal-card p-2.5 text-left flex items-center gap-2.5 transition-all ${
                    isSelected ? "selected shadow-md" : ""
                  }`}
                  key={bgOpt.id}
                  onClick={() => onChangeChatBackgroundTheme(bgOpt.id)}
                  type="button"
                >
                  <span
                    className={`w-6 h-6 rounded-full shrink-0 border border-black/10 vibe-dark:border-white/20 ${bgOpt.previewBg}`}
                    style={{ background: bgOpt.style || undefined }}
                  />
                  <span className="text-[11px] font-semibold truncate text-zinc-800 vibe-dark:text-zinc-200">
                    {bgOpt.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 3 : Forme de la bulle */}
        <div className="space-y-2 pt-2 border-t border-zinc-200 vibe-dark:border-zinc-900">
          <label className="text-xs font-bold text-zinc-700 vibe-dark:text-zinc-300">
            Forme de la bulle
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(Object.keys(MESSAGE_BUBBLE_SHAPES) as MessageBubbleShape[]).map(
              (shapeKey) => {
                const isSelected = messageBubbleShape === shapeKey;
                const s = MESSAGE_BUBBLE_SHAPES[shapeKey];
                return (
                  <button
                    className={`vibe-chat-modal-card py-2 px-2 text-center text-[11px] font-semibold transition-all ${
                      isSelected ? "selected font-bold shadow" : ""
                    }`}
                    key={shapeKey}
                    onClick={() => onChangeMessageBubbleShape(shapeKey)}
                    type="button"
                  >
                    {s.label.split(" ")[0]}
                  </button>
                );
              }
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
};
