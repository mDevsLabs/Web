import {
  FileTextIcon as FileText,
  Loader2Icon as Loader2,
  SearchIcon as Search,
  XIcon as X,
} from "@mdevs/icons";
import type React from "react";
import { VoiceRecorderButton } from "@/components/chat/input/voice-recorder-button";
import { AiSendIcon, AiStopIcon } from "@/components/common/ai-action-icons";

export function MAIDrawerPostPicker({
  loading,
  onClose,
  onQueryChange,
  onSelect,
  query,
  results,
}: {
  loading: boolean;
  onClose: () => void;
  onQueryChange: (value: string) => void;
  onSelect: (post: any) => void;
  query: string;
  results: any[];
}) {
  return (
    <div className="absolute bottom-full left-0 mb-2 w-full bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden z-50 animate-scaleUp">
      <div className="p-2 border-b border-zinc-900 bg-zinc-900/50 flex items-center gap-2">
        <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
        <input
          autoFocus
          className="flex-1 bg-transparent text-xs text-white placeholder-zinc-500 rounded-md focus-visible:ring-2 focus-visible:ring-zinc-400/60"
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Rechercher une publication à mentionner…"
          type="text"
          value={query}
        />
        <button
          className="p-1 rounded-full text-zinc-500 hover:text-white hover:bg-zinc-800 transition-colors"
          onClick={onClose}
          title="Fermer le sélecteur"
          type="button"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="max-h-56 overflow-y-auto divide-y divide-zinc-900">
        {loading && (
          <div className="p-3 flex items-center justify-center gap-2 text-[11px] text-zinc-500 font-mono">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Recherche…
          </div>
        )}
        {!loading && results.length === 0 && (
          <div className="p-3 text-center text-[11px] text-zinc-500">
            Aucune publication trouvée.
          </div>
        )}
        {!loading &&
          results.map((p) => (
            <button
              className="w-full p-2.5 flex items-start gap-2.5 text-left hover:bg-zinc-900 transition-colors"
              key={p.id}
              onClick={() => onSelect(p)}
              type="button"
            >
              <FileText className="w-4 h-4 mt-0.5 text-zinc-500 shrink-0" />
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-white truncate">
                  @{p.username} · {p.display_name || p.username}
                </div>
                <p className="text-[11px] text-zinc-500 line-clamp-2 leading-snug">
                  {p.content || "—"}
                </p>
              </div>
            </button>
          ))}
      </div>
    </div>
  );
}

export function MAIDrawerComposerForm({
  attachedPost,
  inputRef,
  inputValue,
  isLoading,
  onClearAttachedPost,
  onInputChange,
  onSendMessage,
  onStopRequest,
  setInputValue,
}: {
  attachedPost: { excerpt: string; id: string; username: string } | null;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  inputValue: string;
  isLoading: boolean;
  onClearAttachedPost: () => void;
  onInputChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  onSendMessage: () => void;
  onStopRequest: () => void;
  setInputValue: React.Dispatch<React.SetStateAction<string>>;
}) {
  return (
    <>
      {attachedPost && (
        <div className="mb-2 flex items-center gap-2 p-2 rounded-xl bg-zinc-900 border border-zinc-800 animate-fadeIn">
          <FileText className="w-4 h-4 text-white shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-[11px] font-bold text-white truncate">
              Publication de @{attachedPost.username}
            </div>
            <div className="text-[10px] text-zinc-500 truncate">
              {attachedPost.excerpt}…
            </div>
          </div>
          <button
            className="p-1 rounded-full text-zinc-500 hover:text-white hover:bg-zinc-800 transition-colors"
            onClick={onClearAttachedPost}
            title="Retirer la publication jointe"
            type="button"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <form
        className="flex flex-col gap-1.5 rounded-[22px] border border-zinc-800 bg-zinc-900/95 px-3 py-2 shadow-sm transition-[border-color,box-shadow] focus-within:border-zinc-600 focus-within:ring-2 focus-within:ring-zinc-500/20"
        onSubmit={(e) => {
          e.preventDefault();
          onSendMessage();
        }}
      >
        <textarea
          aria-label="Message à mAI"
          className="max-h-32 min-h-[40px] w-full resize-none bg-transparent py-1 text-xs sm:text-sm text-white placeholder-zinc-500 focus:outline-none"
          onChange={onInputChange}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              onSendMessage();
            }
          }}
          placeholder="Tapez @ ou / pour un outil ou écrivez..."
          ref={inputRef}
          rows={1}
          value={inputValue}
        />
        <div className="flex items-center justify-end gap-1.5">
          <VoiceRecorderButton
            input={inputValue}
            setInput={setInputValue}
            textareaRef={inputRef}
          />
          {isLoading ? (
            <button
              aria-label="Arrêter la génération"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-black transition-all hover:opacity-85 active:scale-95 shrink-0"
              onClick={onStopRequest}
              title="Arrêter la génération"
              type="button"
            >
              <AiStopIcon className="size-3.5" />
            </button>
          ) : (
            <button
              aria-label="Envoyer le message"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 disabled:opacity-40 transition-all active:scale-95 shrink-0"
              disabled={!inputValue.trim()}
              title="Envoyer"
              type="submit"
            >
              <AiSendIcon className="size-4" />
            </button>
          )}
        </div>
      </form>
    </>
  );
}
