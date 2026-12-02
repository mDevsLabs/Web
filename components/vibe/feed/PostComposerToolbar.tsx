import {
  BarChart2Icon as BarChart2,
  BookHeartIcon as BookHeart,
  CalendarClockIcon as CalendarClock,
  CheckIcon as Check,
  ClockIcon as Clock,
  GlobeIcon as Globe,
  ImageIcon,
  Loader2Icon as Loader2,
  LockIcon as Lock,
  MicIcon as Mic,
  MicOffIcon as MicOff,
  SendIcon as Send,
  SparklesIcon as Sparkles,
  UsersIcon as Users,
  Wand2Icon as Wand2,
} from "@mdevs/icons";
import type React from "react";
import {
  AI_TONES,
  formatScheduleLabel,
  type PostVisibility,
  type SelectedCoAuthor,
  VISIBILITY_OPTIONS,
} from "./postComposerUtils";

export interface PostComposerToolbarProps {
  activeVisibility: (typeof VISIBILITY_OPTIONS)[number];
  aiBusy: boolean;
  aiCompletionEnabled: boolean;
  aiMenuOpen: boolean;
  applyAiAction: (
    action: "fix_spelling" | "lengthen" | "shorten" | "tone",
    tone?: string
  ) => void;
  canSchedule: boolean;
  collabSelected: SelectedCoAuthor | null;
  contentText: string;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  handleFilesSelected: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleSubmit: (e: React.FormEvent) => void;
  isAIGenerated: boolean;
  isEditing: boolean;
  isListening: boolean;
  isModal: boolean;
  isSubmitting: boolean;
  isSupported: boolean;
  isUploading: boolean;
  justSent: boolean;
  mediaLimitLabel: string;
  mediaListLength: number;
  scheduledAt: string;
  setAiCompletionEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  setAiMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsAIGenerated: React.Dispatch<React.SetStateAction<boolean>>;
  setShowBookAttach: React.Dispatch<React.SetStateAction<boolean>>;
  setShowCollab: React.Dispatch<React.SetStateAction<boolean>>;
  setShowPoll: React.Dispatch<React.SetStateAction<boolean>>;
  setShowSchedule: React.Dispatch<React.SetStateAction<boolean>>;
  setShowVisibility: React.Dispatch<React.SetStateAction<boolean>>;
  setVisibility: React.Dispatch<React.SetStateAction<PostVisibility>>;
  showBookAttach: boolean;
  showCollab: boolean;
  showPoll: boolean;
  showSchedule: boolean;
  showVisibility: boolean;
  startListening: () => void;
  stopListening: () => void;
  submitDisabled: boolean;
  userTier?: string;
  validateSchedule: () => string | null;
  visibility: PostVisibility;
}

export function PostComposerToolbar(props: PostComposerToolbarProps) {
  const {
    activeVisibility,
    aiBusy,
    aiCompletionEnabled,
    aiMenuOpen,
    applyAiAction,
    canSchedule,
    collabSelected,
    contentText,
    fileInputRef,
    handleFilesSelected,
    handleSubmit,
    isAIGenerated,
    isEditing,
    isListening,
    isModal,
    isSubmitting,
    isSupported,
    isUploading,
    justSent,
    mediaLimitLabel,
    scheduledAt,
    setAiCompletionEnabled,
    setAiMenuOpen,
    setIsAIGenerated,
    setShowBookAttach,
    setShowCollab,
    setShowPoll,
    setShowSchedule,
    setShowVisibility,
    setVisibility,
    showCollab,
    showPoll,
    showSchedule,
    showVisibility,
    startListening,
    stopListening,
    submitDisabled,
    validateSchedule,
    visibility,
  } = props;
  return (
    <>
      {/* Action Tools Bar */}
      <div
        className={`flex items-center justify-between border-t border-zinc-900 shrink-0 ${
          isModal ? "pt-3.5 mt-auto pb-safe sm:pb-0" : "pt-2"
        }`}
      >
        <div className="flex items-center gap-1 sm:gap-2">
          <input
            accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
            className="hidden"
            multiple
            onChange={handleFilesSelected}
            ref={fileInputRef}
            type="file"
          />

          {/* Bouton unique pour l'import de photos ET vidéos */}
          <button
            className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors"
            disabled={isUploading}
            onClick={() => fileInputRef.current?.click()}
            title={`Ajouter photos ou vidéos (max ${mediaLimitLabel} au total)`}
            type="button"
          >
            <ImageIcon className="w-4 h-4" />
          </button>

          {/* Référencer un Livre public (@livre) — carte sous la Vibe */}
          <button
            className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors"
            onClick={() => setShowBookAttach(true)}
            title="Référencer un Livre (@livre) : carte affichée sous la Vibe"
            type="button"
          >
            <BookHeart className="w-4 h-4" />
          </button>

          {/* Outils mAI : continuation Tab + actions rapides sur le brouillon */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              className={`p-2 rounded-full transition-colors ${
                aiMenuOpen || aiBusy
                  ? "bg-violet-500/20 text-violet-300"
                  : "text-zinc-400 hover:text-white hover:bg-zinc-900"
              }`}
              disabled={aiBusy}
              onClick={() => setAiMenuOpen(!aiMenuOpen)}
              title="mAI : corriger l'orthographe, allonger, réduire, changer le ton"
              type="button"
            >
              {aiBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Wand2 className="w-4 h-4" />
              )}
            </button>

            {aiMenuOpen && (
              <div className="absolute left-0 bottom-full mb-1 z-20 w-56 vibe-menu rounded-2xl p-1.5 space-y-1 shadow-2xl">
                <p className="px-3 pt-1 pb-0.5 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                  mAI transforme votre brouillon
                </p>
                <button
                  className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-40 flex items-center gap-2"
                  disabled={!contentText.trim()}
                  onClick={() => applyAiAction("fix_spelling")}
                  type="button"
                >
                  <Check className="w-3.5 h-3.5 text-white" />
                  Corriger l'orthographe
                </button>
                <button
                  className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-40 flex items-center gap-2"
                  disabled={!contentText.trim()}
                  onClick={() => applyAiAction("lengthen")}
                  type="button"
                >
                  <span className="w-3.5 h-3.5 flex items-center justify-center text-white text-xs font-bold">
                    +
                  </span>
                  Allonger
                </button>
                <button
                  className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-40 flex items-center gap-2"
                  disabled={!contentText.trim()}
                  onClick={() => applyAiAction("shorten")}
                  type="button"
                >
                  <span className="w-3.5 h-3.5 flex items-center justify-center text-white text-xs font-bold">
                    −
                  </span>
                  Réduire
                </button>
                <div className="border-t border-zinc-800 my-1" />
                <p className="px-3 pb-0.5 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                  Changer le ton
                </p>
                {AI_TONES.map((t) => (
                  <button
                    className="w-full text-left px-3 py-1.5 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-40"
                    disabled={!contentText.trim()}
                    key={t.value}
                    onClick={() => applyAiAction("tone", t.value)}
                    type="button"
                  >
                    {t.label}
                  </button>
                ))}
                <div className="border-t border-zinc-800 my-1" />
                <button
                  className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 flex items-center gap-2"
                  onClick={() => {
                    setAiCompletionEnabled(!aiCompletionEnabled);
                    setAiMenuOpen(false);
                  }}
                  type="button"
                >
                  <Sparkles className="w-3.5 h-3.5 text-white" />
                  <span className="flex-1">Suggestions automatiques (Tab)</span>
                  {aiCompletionEnabled && <Check className="w-3 h-3 ml-auto" />}
                </button>
              </div>
            )}
          </div>

          {/* Audience : Public / Abonnés uniquement / Cercle Privé */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              className={`flex items-center gap-1 px-2 py-1.5 rounded-full transition-colors text-[11px] font-bold ${
                showVisibility || visibility !== "public"
                  ? "bg-white/10 text-white"
                  : "text-zinc-400 hover:text-white hover:bg-zinc-900"
              }`}
              onClick={() => setShowVisibility(!showVisibility)}
              title={`Audience : ${activeVisibility.label} — cliquer pour changer`}
              type="button"
            >
              {visibility === "public" && <Globe className="w-3.5 h-3.5" />}
              {visibility === "followers" && <Users className="w-3.5 h-3.5" />}
              {(visibility === "circle" || visibility === "private") && (
                <span className="relative inline-flex">
                  <Users className="w-3.5 h-3.5" />
                  <Lock className="w-2 h-2 absolute -top-0.5 -right-0.5" />
                </span>
              )}
              <span className="hidden sm:inline max-w-[9rem] truncate">
                {visibility === "private" ? "Privé" : activeVisibility.label}
              </span>
            </button>

            {showVisibility && (
              <div className="absolute left-0 bottom-full mb-1 z-20 w-56 vibe-menu rounded-2xl p-1.5 space-y-1 shadow-2xl">
                {VISIBILITY_OPTIONS.map((opt) => (
                  <button
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-zinc-800 flex items-start gap-2"
                    key={opt.value}
                    onClick={() => {
                      setVisibility(opt.value);
                      setShowVisibility(false);
                    }}
                    type="button"
                  >
                    <span className="mt-0.5 w-3.5 flex justify-center shrink-0">
                      {opt.value === "public" && (
                        <Globe className="w-3.5 h-3.5 text-white" />
                      )}
                      {opt.value === "followers" && (
                        <Users className="w-3.5 h-3.5 text-white" />
                      )}
                      {opt.value === "circle" && (
                        <span className="inline-flex relative">
                          <Users className="w-3.5 h-3.5 text-white" />
                          <Lock className="w-2 h-2 absolute -top-0.5 -right-0.5 text-white" />
                        </span>
                      )}
                    </span>
                    <span className="min-w-0">
                      <span
                        className={`block text-xs font-bold ${visibility === opt.value ? "text-white" : "text-zinc-300"}`}
                      >
                        {opt.label}
                      </span>
                      <span className="block text-[10px] text-zinc-500 leading-snug">
                        {opt.hint}
                      </span>
                    </span>
                    {visibility === opt.value && (
                      <Check className="w-3 h-3 ml-auto mt-1 shrink-0" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Planification (Plus / Pro / Max) */}
          {!isEditing && (
            <button
              className={`p-2 rounded-full transition-colors relative ${
                showSchedule || scheduledAt
                  ? "bg-white text-black"
                  : "text-zinc-400 hover:text-white hover:bg-zinc-900"
              }`}
              onClick={() => setShowSchedule(!showSchedule)}
              title={
                canSchedule
                  ? "Planifier la publication"
                  : "Planification réservée aux abonnés Plus · Pro · Max"
              }
              type="button"
            >
              {canSchedule ? (
                <Clock className="w-4 h-4" />
              ) : (
                <CalendarClock className="w-4 h-4" />
              )}
              {!canSchedule && (
                <Lock className="w-2 h-2 absolute top-1 right-1 text-zinc-400" />
              )}
            </button>
          )}

          {/* Sondage */}
          {!isEditing && (
            <button
              className={`p-2 rounded-full transition-colors ${
                showPoll
                  ? "bg-white text-black"
                  : "text-zinc-400 hover:text-white hover:bg-zinc-900"
              }`}
              onClick={() => setShowPoll(!showPoll)}
              title="Ajouter un sondage (2-4 options)"
              type="button"
            >
              <BarChart2 className="w-4 h-4" />
            </button>
          )}

          {/* Co-auteur */}
          {!isEditing && (
            <button
              className={`p-2 rounded-full transition-colors ${
                showCollab || collabSelected
                  ? "bg-white text-black"
                  : "text-zinc-400 hover:text-white hover:bg-zinc-900"
              }`}
              onClick={() => setShowCollab(!showCollab)}
              title="Inviter un co-auteur"
              type="button"
            >
              <Users className="w-4 h-4" />
            </button>
          )}

          {/* Badge « Créé avec l'IA » (défaut = réglage posts_ai_generated_by_default) */}
          {!isEditing && (
            <button
              className={`p-2 rounded-full transition-colors ${
                isAIGenerated
                  ? "bg-violet-500/20 text-violet-300"
                  : "text-zinc-400 hover:text-white hover:bg-zinc-900"
              }`}
              onClick={() => setIsAIGenerated(!isAIGenerated)}
              title={
                isAIGenerated
                  ? "Publication marquée « créée avec l'IA » — cliquer pour retirer"
                  : "Marquer cette publication comme créée avec l'IA"
              }
              type="button"
            >
              <Sparkles className="w-4 h-4" />
            </button>
          )}

          {isSupported && (
            <button
              className={`p-2 rounded-full transition-colors ${
                isListening
                  ? "bg-red-500 text-white animate-pulse"
                  : "text-zinc-400 hover:text-white hover:bg-zinc-900"
              }`}
              onClick={isListening ? stopListening : startListening}
              title={isListening ? "Arrêter la dictée" : "Dicter la vibe"}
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

        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono text-zinc-500 max-w-24 truncate">
            {scheduledAt && validateSchedule() === null
              ? `⏱ ${formatScheduleLabel(scheduledAt)}`
              : ""}
          </span>

          <button
            className={`py-2 px-5 rounded-full bg-white text-black font-bold text-xs hover:brightness-90 transition-all flex items-center gap-1.5 shadow-lg disabled:opacity-40 ${justSent ? "animate-pop" : ""}`}
            disabled={submitDisabled && !justSent}
            onClick={handleSubmit}
            style={{
              backgroundColor: justSent
                ? "#22c55e"
                : "var(--vibe-accent, #ffffff)",
            }}
          >
            {justSent ? (
              <Check className="w-3.5 h-3.5" />
            ) : isSubmitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : scheduledAt && canSchedule ? (
              <CalendarClock className="w-3.5 h-3.5" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            <span>
              {justSent
                ? "Publié !"
                : isEditing
                  ? "Enregistrer"
                  : scheduledAt && canSchedule
                    ? "Planifier"
                    : "Poster une vibe"}
            </span>
          </button>
        </div>
      </div>
    </>
  );
}
