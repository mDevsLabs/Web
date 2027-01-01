/**
 * Compositeur flottant du studio mAI avec autocomplétion `@`/`/`, dictée
 * vocale et bouton d'arrêt/envoi.
 */

import type React from "react";
import type { RefObject } from "react";
import { VoiceRecorderButton } from "@/components/chat/input/voice-recorder-button";
import { AiSendIcon, AiStopIcon } from "@/components/common/ai-action-icons";
import { ToolAutocomplete } from "@/components/vibe/layout/ToolAutocomplete";
import type { MAITool } from "@/lib/vibe/data/maiTools";

export const MAIStudioComposer: React.FC<{
  autocompleteQuery: string;
  autocompleteTrigger: "/" | "@" | null;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  isExecuting: boolean;
  onCloseAutocomplete: () => void;
  onInputChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  onSelectTool: (tool: MAITool) => void;
  onSend: () => void;
  onStop: () => void;
  promptInput: string;
  setPromptInput: React.Dispatch<React.SetStateAction<string>>;
}> = ({
  autocompleteQuery,
  autocompleteTrigger,
  inputRef,
  isExecuting,
  onCloseAutocomplete,
  onInputChange,
  onSelectTool,
  onSend,
  onStop,
  promptInput,
  setPromptInput,
}) => (
  <div className="sticky bottom-0 z-20 border-t border-zinc-800 bg-zinc-950 p-3 sm:p-4">
    <form
      className="relative flex flex-col gap-1.5 rounded-[22px] border border-zinc-800 bg-zinc-900/95 px-3.5 py-2.5 shadow-sm transition-[border-color,box-shadow] focus-within:border-zinc-600 focus-within:ring-2 focus-within:ring-zinc-500/20"
      onSubmit={(e) => {
        e.preventDefault();
        onSend();
      }}
    >
      {autocompleteTrigger && (
        <ToolAutocomplete
          onClose={onCloseAutocomplete}
          onSelect={onSelectTool}
          query={autocompleteQuery}
          trigger={autocompleteTrigger}
        />
      )}

      <textarea
        aria-label="Message à mAI"
        className="max-h-40 min-h-[44px] w-full resize-none bg-transparent py-1 text-xs text-white placeholder-zinc-500 focus:outline-none sm:text-sm"
        onChange={onInputChange}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onSend();
          }
        }}
        placeholder="Écrivez un message, ou tapez @ ou / pour un outil (ex: /image, /search, /trends)..."
        ref={inputRef}
        rows={1}
        value={promptInput}
      />

      <div className="flex items-center justify-end gap-2">
        <VoiceRecorderButton
          input={promptInput}
          setInput={setPromptInput}
          textareaRef={inputRef}
        />
        {isExecuting ? (
          <button
            aria-label="Arrêter la génération"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-black transition-all hover:opacity-85 active:scale-95"
            onClick={onStop}
            title="Arrêter la génération"
            type="button"
          >
            <AiStopIcon className="size-3.5" />
          </button>
        ) : (
          <button
            aria-label="Envoyer le message"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-black transition-all hover:bg-zinc-200 active:scale-95 disabled:opacity-40"
            disabled={!promptInput.trim()}
            title="Envoyer"
            type="submit"
          >
            <AiSendIcon className="size-4" />
          </button>
        )}
      </div>
    </form>
  </div>
);
