import {
  Loader2Icon as Loader2,
  Undo2Icon as Undo2,
  XIcon as X,
} from "@mdevs/icons";
import { ProfileAvatar } from "@/components/vibe/common/ProfileAvatar";
import { htmlToPlainText } from "@/components/vibe/common/RichContent";

export function PostComposerQuotedAndStatus({
  aiError,
  aiSnapshot,
  imagesCount,
  isUploading,
  onClearQuoted,
  onUndoAi,
  quotedPost,
  videosCount,
}: {
  aiError: string | null;
  aiSnapshot: unknown;
  imagesCount: number;
  isUploading: boolean;
  onClearQuoted: () => void;
  onUndoAi: () => void;
  quotedPost: any;
  videosCount: number;
}) {
  return (
    <>
      {Boolean(aiError || aiSnapshot) && (
        <div
          className="flex items-center gap-3 text-[11px] shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          {aiError && <span className="text-amber-400">{aiError}</span>}
          {Boolean(aiSnapshot) && (
            <button
              className="inline-flex items-center gap-1 text-zinc-400 hover:text-white transition-colors font-bold"
              onClick={onUndoAi}
              type="button"
            >
              <Undo2 className="w-3 h-3" />
              Annuler la transformation mAI
            </button>
          )}
        </div>
      )}

      {quotedPost && (
        <div className="relative rounded-2xl border border-zinc-800 bg-zinc-950 p-3 flex items-start gap-2.5 shrink-0">
          <ProfileAvatar
            alt={quotedPost.username}
            className="border border-zinc-800 shrink-0"
            fallbackName={quotedPost.username}
            size="sm"
            src={quotedPost.avatar_url}
          />
          <div className="flex-1 min-w-0">
            <div className="text-xs font-bold text-white truncate">
              {quotedPost.display_name || quotedPost.username}{" "}
              <span className="text-zinc-500 font-normal">
                @{quotedPost.username}
              </span>
            </div>
            <p className="text-xs text-zinc-400 line-clamp-3 mt-0.5 leading-relaxed">
              {htmlToPlainText(quotedPost.content)}
            </p>
          </div>
          <button
            className="p-1 rounded-full bg-black/80 text-white hover:bg-black transition-colors shrink-0"
            onClick={onClearQuoted}
            title="Retirer la citation"
            type="button"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {isUploading && (
        <div className="p-3 rounded-2xl bg-zinc-900/80 border border-zinc-800 flex items-center justify-center gap-2 text-xs text-zinc-300 shrink-0">
          <Loader2 className="w-4 h-4 animate-spin text-white" />
          <span>
            Téléversement des médias ({imagesCount + videosCount} fichier(s))...
          </span>
        </div>
      )}
    </>
  );
}
