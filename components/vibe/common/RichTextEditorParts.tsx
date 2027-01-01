import {
  CheckIcon as Check,
  CornerDownLeftIcon as CornerDownLeft,
  Link2Icon as Link2,
  XIcon as X,
} from "@mdevs/icons";
import type React from "react";

export interface RichTextEditorHandle {
  clear: () => void;
  focus: () => void;
  getHTML: () => string;
  getText: () => string;
  /** Insertion de HTML (références de Livres, cartes) à la position du curseur ou en fin. */
  insertHtml: (html: string) => void;
  /** Insertion de texte (dictée vocale) à la position du curseur ou en fin. */
  insertText: (text: string) => void;
  isEmpty: () => boolean;
  setHTML: (html: string) => void;
}

export interface RichTextEditorProps {
  className?: string;
  compact?: boolean;
  disabled?: boolean;
  fillHeight?: boolean;
  initialHTML?: string;
  maxChars?: number;
  onChange?: (html: string, text: string) => void;
  placeholder?: string;
}

export interface LinkDraft {
  lockedUrl: boolean;
  text: string;
  url: string;
}

export const URL_RE = /^https?:\/\/[^\s<>"']+$/i;

export const escapeAttr = (v: string) =>
  v
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

/** Teintes des pastilles de la palette (miroir des classes .vibe-color-*). */
export const COLOR_SWATCHES: Record<string, string> = {
  ambre: "#eab308",
  bleu: "#3b82f6",
  emeraude: "#10b981",
  gris: "#71717a",
  orange: "#f97316",
  rose: "#ec4899",
  rouge: "#ef4444",
  vert: "#22c55e",
  violet: "#8b5cf6",
};

export function RichTextLinkPopover({
  linkDraft,
  linkTextInputRef,
  onChangeDraft,
  onClose,
  onConfirm,
  onPasteRawUrl,
}: {
  linkDraft: LinkDraft;
  linkTextInputRef: React.RefObject<HTMLInputElement | null>;
  onChangeDraft: (updater: (d: LinkDraft | null) => LinkDraft | null) => void;
  onClose: () => void;
  onConfirm: () => void;
  onPasteRawUrl: () => void;
}) {
  return (
    <div className="absolute z-30 top-0 left-0 right-0 p-3 rounded-2xl bg-white vibe-dark:bg-zinc-950 border border-zinc-200 vibe-dark:border-zinc-700 shadow-2xl animate-fadeIn space-y-2 text-black vibe-dark:text-white">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 vibe-dark:text-zinc-400 flex items-center gap-1.5">
          <Link2 className="w-3 h-3" />
          {linkDraft.lockedUrl ? "Coller un lien" : "Insérer un lien"}
        </span>
        <button
          className="p-0.5 rounded-full text-zinc-400 hover:text-black vibe-dark:hover:text-white"
          onClick={onClose}
          type="button"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="flex gap-2">
        <input
          className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-zinc-50 vibe-dark:bg-black border border-zinc-200 vibe-dark:border-zinc-800 text-sm text-black vibe-dark:text-white placeholder-zinc-400 vibe-dark:placeholder-zinc-500 focus-visible:ring-2 focus-visible:ring-zinc-400/60 focus:border-zinc-400 vibe-dark:focus:border-zinc-500"
          onChange={(e) =>
            onChangeDraft((d) => (d ? { ...d, text: e.target.value } : d))
          }
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onConfirm();
            }
          }}
          placeholder="Nom du lien (ex : ICI)"
          ref={linkTextInputRef}
          type="text"
          value={linkDraft.text}
        />
        {!linkDraft.lockedUrl && (
          <input
            className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-zinc-50 vibe-dark:bg-black border border-zinc-200 vibe-dark:border-zinc-800 text-sm text-black vibe-dark:text-white placeholder-zinc-400 vibe-dark:placeholder-zinc-500 focus-visible:ring-2 focus-visible:ring-zinc-400/60 focus:border-zinc-400 vibe-dark:focus:border-zinc-500 font-mono text-xs"
            onChange={(e) =>
              onChangeDraft((d) => (d ? { ...d, url: e.target.value } : d))
            }
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onConfirm();
              }
            }}
            placeholder="https://…"
            type="url"
            value={linkDraft.url}
          />
        )}
        <button
          className="px-3 py-2 rounded-xl bg-zinc-900 text-white vibe-dark:bg-white vibe-dark:text-black text-xs font-bold hover:bg-zinc-800 vibe-dark:hover:bg-zinc-200 transition-colors flex items-center gap-1 shrink-0"
          onClick={onConfirm}
          type="button"
        >
          <Check className="w-3.5 h-3.5" />
          Insérer
        </button>
      </div>
      {linkDraft.lockedUrl && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-zinc-500 font-mono truncate">
            {linkDraft.url}
          </span>
          <button
            className="text-[11px] text-zinc-500 hover:text-black vibe-dark:text-zinc-400 vibe-dark:hover:text-white flex items-center gap-1 shrink-0"
            onClick={onPasteRawUrl}
            type="button"
          >
            <CornerDownLeft className="w-3 h-3" />
            Coller l'URL telle quelle
          </button>
        </div>
      )}
    </div>
  );
}
