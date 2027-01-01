import {
  BookOpenIcon as BookOpen,
  ClockIcon as Clock,
  DramaIcon as Drama,
  ExpandIcon as Expand,
  ImageIcon,
  Maximize2Icon as Maximize2,
  PenLineIcon as PenLine,
  PlusIcon as Plus,
  QuoteIcon as Quote,
  ScissorsIcon as Scissors,
  SparklesIcon as Sparkles,
  Wand2Icon as Wand2,
  XIcon as X,
  ZapIcon as Zap,
} from "@mdevs/icons";
import type React from "react";
import {
  QUICK_REPLIES_MAX,
  type QuickReply,
  removeQuickReply,
} from "@/lib/vibe/services/quickReplies";

const PRESET_OPTIONS: {
  key: "shorten" | "extend" | "tone" | "improve" | "custom";
  label: string;
  icon: React.ReactNode;
}[] = [
  {
    icon: <Scissors className="w-3.5 h-3.5" />,
    key: "shorten",
    label: "Réduire",
  },
  {
    icon: <Expand className="w-3.5 h-3.5" />,
    key: "extend",
    label: "Allonger",
  },
  {
    icon: <Drama className="w-3.5 h-3.5" />,
    key: "tone",
    label: "Changer le ton",
  },
  {
    icon: <Wand2 className="w-3.5 h-3.5" />,
    key: "improve",
    label: "Améliorer",
  },
  {
    icon: <PenLine className="w-3.5 h-3.5" />,
    key: "custom",
    label: "Personnalisé…",
  },
];

/**
 * Menu « + » du composeur de messages Vibe : médias, réponses rapides,
 * presets mAI, programmation, publication du Livre et mode rédaction.
 */
export function MessageComposerPlusMenu({
  fileInputRef,
  isBookConv,
  isUploading,
  mediaLimitLabel,
  messagePlain,
  onClosePlusMenu,
  onEnterFocusMode,
  onGenerateSuggestion,
  onInsertQuickReply,
  onOpenBookPostPicker,
  onPersistQuickReplies,
  onSaveCurrentAsQuickReply,
  onTogglePlusMenu,
  onToggleSchedule,
  plusMenuOpen,
  quickReplies,
}: {
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  isBookConv: boolean;
  isUploading: boolean;
  mediaLimitLabel: string;
  messagePlain: string;
  onClosePlusMenu: () => void;
  onEnterFocusMode: () => void;
  onGenerateSuggestion: (
    preset: "improve" | "shorten" | "extend" | "tone" | "custom",
    customPrompt?: string
  ) => void;
  onInsertQuickReply: (reply: QuickReply) => void;
  onOpenBookPostPicker: () => void;
  onPersistQuickReplies: (next: QuickReply[]) => void;
  onSaveCurrentAsQuickReply: () => void;
  onTogglePlusMenu: () => void;
  onToggleSchedule: () => void;
  plusMenuOpen: boolean;
  quickReplies: QuickReply[];
}) {
  return (
    <div className="relative shrink-0">
      <button
        className={`vibe-chat-plus-btn w-10 h-10 rounded-full flex items-center justify-center transition-all ${
          plusMenuOpen ? "rotate-45 shadow-md" : ""
        }`}
        onClick={onTogglePlusMenu}
        title="Ajouter des médias, une réponse rapide ou une option mAI"
        type="button"
      >
        <Plus className="w-5 h-5 transition-transform" />
      </button>

      {plusMenuOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={onClosePlusMenu} />
          <div className="absolute bottom-full left-0 mb-2.5 z-50 w-72 max-h-[70vh] overflow-y-auto rounded-3xl vibe-menu p-2 shadow-2xl animate-fadeIn space-y-1">
            <button
              className="vibe-chat-menu-item w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-xs transition-colors text-left"
              disabled={isUploading}
              onClick={() => {
                onClosePlusMenu();
                fileInputRef.current?.click();
              }}
              type="button"
            >
              <div className="vibe-chat-modal-card p-2 rounded-xl shrink-0">
                <ImageIcon className="w-4 h-4" />
              </div>
              <div>
                <p className="font-semibold text-zinc-900 vibe-dark:text-white">
                  Importer photos & vidéos
                </p>
                <p className="text-[10px] text-zinc-500">
                  Jusqu'à {mediaLimitLabel} de médias au total
                </p>
              </div>
            </button>

            {/* Réponses rapides : rédaction en un clic */}
            <div className="border-t border-zinc-200 vibe-dark:border-zinc-800 my-1" />
            <div className="px-3 pt-1 pb-1 text-[10px] uppercase font-bold tracking-wider text-zinc-500 flex items-center gap-1.5">
              <Zap className="w-3 h-3 text-zinc-700 vibe-dark:text-white" />
              <span>Réponses rapides</span>
              <span className="ml-auto font-mono text-[9px] normal-case">
                {quickReplies.length}/{QUICK_REPLIES_MAX}
              </span>
            </div>
            {quickReplies.length === 0 ? (
              <p className="px-3 pb-1 text-[10px] text-zinc-500">
                Aucune réponse enregistrée.
              </p>
            ) : (
              quickReplies.map((reply) => (
                <div
                  className="flex items-center gap-1 rounded-xl pr-1"
                  key={reply.id}
                >
                  <button
                    className="vibe-chat-menu-item flex-1 min-w-0 flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs text-left"
                    onClick={() => onInsertQuickReply(reply)}
                    title={reply.text}
                    type="button"
                  >
                    <Quote className="w-3 h-3 shrink-0 text-zinc-500" />
                    <span className="truncate">{reply.label}</span>
                  </button>
                  <button
                    className="p-1 rounded-lg text-zinc-400 hover:text-red-500 shrink-0"
                    onClick={() =>
                      onPersistQuickReplies(
                        removeQuickReply(quickReplies, reply.id)
                      )
                    }
                    title="Supprimer cette réponse rapide"
                    type="button"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))
            )}
            <button
              className="vibe-chat-menu-item w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs text-left disabled:opacity-40"
              disabled={!messagePlain.trim()}
              onClick={onSaveCurrentAsQuickReply}
              title="Enregistrer le texte en cours comme réponse rapide"
              type="button"
            >
              <Plus className="w-3 h-3 text-zinc-500" />
              Enregistrer ce texte
            </button>

            <div className="border-t border-zinc-200 vibe-dark:border-zinc-800 my-1" />

            {/* Presets mAI */}
            <div className="px-3 pt-1 pb-1 text-[10px] uppercase font-bold tracking-wider text-zinc-500 flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 text-zinc-700 vibe-dark:text-white" />
              <span>Assistant mAI</span>
            </div>
            {PRESET_OPTIONS.map((opt) => (
              <button
                className="vibe-chat-menu-item w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs transition-colors text-left disabled:opacity-40 disabled:hover:bg-transparent"
                disabled={!messagePlain.trim() && opt.key !== "custom"}
                key={opt.key}
                onClick={() => {
                  onClosePlusMenu();
                  onGenerateSuggestion(opt.key);
                }}
                type="button"
              >
                <span className="text-zinc-500 vibe-dark:text-zinc-400">
                  {opt.icon}
                </span>
                <span>{opt.label}</span>
              </button>
            ))}

            <div className="border-t border-zinc-200 vibe-dark:border-zinc-800 my-1" />

            {/* Actions occasionnelles : programmation, Livre, rédaction */}
            <button
              className="vibe-chat-menu-item w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-left"
              onClick={() => {
                onClosePlusMenu();
                onToggleSchedule();
              }}
              type="button"
            >
              <Clock className="w-3.5 h-3.5 text-zinc-500" />
              Programmer l'envoi
            </button>
            {isBookConv && (
              <button
                className="vibe-chat-menu-item w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-left"
                onClick={() => {
                  onClosePlusMenu();
                  onOpenBookPostPicker();
                }}
                type="button"
              >
                <BookOpen className="w-3.5 h-3.5 text-zinc-500" />
                Joindre une Vibe du Livre
              </button>
            )}
            <button
              className="vibe-chat-menu-item w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-left"
              onClick={() => {
                onClosePlusMenu();
                onEnterFocusMode();
              }}
              type="button"
            >
              <Maximize2 className="w-3.5 h-3.5 text-zinc-500" />
              Mode rédaction (plein écran)
            </button>
          </div>
        </>
      )}
    </div>
  );
}
