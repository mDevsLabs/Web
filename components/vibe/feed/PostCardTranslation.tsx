import {
  LanguagesIcon as Languages,
  Loader2Icon as Loader2,
} from "@mdevs/icons";
import type { MouseEvent } from "react";
import { RichContent } from "@/components/vibe/common/RichContent";

export function PostCardTranslation({
  hasContent,
  isTranslating,
  onClear,
  onTranslate,
  translation,
}: {
  hasContent: boolean;
  isTranslating: boolean;
  onClear: () => void;
  onTranslate: (e: MouseEvent) => void;
  translation: {
    language?: string | null;
    targetLanguage?: string | null;
    text: string;
  } | null;
}) {
  return (
    <>
      {(translation || isTranslating) && (
        <div className="pt-1.5" onClick={(e) => e.stopPropagation()}>
          {isTranslating ? (
            <div className="flex items-center gap-2 text-[11px] text-zinc-500">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>Traduction en cours…</span>
            </div>
          ) : (
            <div className="pl-2.5 border-l-2 border-zinc-700">
              <div className="text-sm text-zinc-300 leading-relaxed break-words">
                <RichContent content={translation!.text} />
              </div>
              <div className="mt-1 flex items-center gap-3 text-[11px]">
                <span className="text-zinc-600">
                  {translation!.targetLanguage
                    ? `Traduit en ${translation!.targetLanguage} via mAI`
                    : translation!.language
                      ? `Traduit de l'« ${translation!.language} » via mAI`
                      : "Traduit via mAI"}
                </span>
                <button
                  className="text-zinc-500 hover:text-white transition-colors font-bold"
                  onClick={onClear}
                  type="button"
                >
                  Afficher l'original
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {!translation && !isTranslating && hasContent && (
        <div onClick={(e) => e.stopPropagation()}>
          <button
            className="inline-flex items-center gap-1.5 text-[11px] text-zinc-600 hover:text-white transition-colors"
            onClick={onTranslate}
            title="Traduire dans votre langue (mAI)"
            type="button"
          >
            <Languages className="w-3.5 h-3.5" />
            <span>Traduire</span>
          </button>
        </div>
      )}
    </>
  );
}
