import {
  BoldIcon as Bold,
  BracesIcon as Braces,
  CodeIcon as Code,
  HighlighterIcon as Highlighter,
  ItalicIcon as Italic,
  Link2Icon as Link2,
  ListIcon as List,
  ListOrderedIcon as ListOrdered,
  PaletteIcon as Palette,
  QuoteIcon as Quote,
  SigmaIcon as Sigma,
  StrikethroughIcon as Strikethrough,
  UnderlineIcon,
  XIcon as X,
} from "@mdevs/icons";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import {
  COLOR_SWATCHES,
  escapeAttr,
} from "@/components/vibe/common/RichTextEditorParts";
import { VIBE_COLORS } from "@/components/vibe/common/richMarkdown";

export interface RichTextActiveStates {
  bold: boolean;
  color: string | null;
  italic: boolean;
  mark: boolean;
  strikeThrough: boolean;
  underline: boolean;
}

/**
 * Barre d'outils WYSIWYG et palette de couleurs pour RichTextEditor.
 */
export function RichTextEditorToolbar({
  activeStates,
  compact,
  disabled,
  onApplyWrapper,
  onClearColor,
  onExec,
  onInsertCodeBlock,
  onInsertFormula,
  onOpenLinkPopover,
  onToggleBlockquote,
}: {
  activeStates: RichTextActiveStates;
  compact: boolean;
  disabled: boolean;
  onApplyWrapper: (tagName: "mark" | "span", className?: string) => void;
  onClearColor: () => void;
  onExec: (cmd: string, value?: string) => void;
  onInsertCodeBlock: () => void;
  onInsertFormula: () => void;
  onOpenLinkPopover: () => void;
  onToggleBlockquote: () => void;
}) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const paletteRef = useRef<HTMLSpanElement>(null);

  // Ferme la palette de couleurs au clic extérieur
  useEffect(() => {
    if (!paletteOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (
        paletteRef.current &&
        !paletteRef.current.contains(e.target as Node)
      ) {
        setPaletteOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [paletteOpen]);

  const toolbarBtn = (
    icon: React.ReactNode,
    title: string,
    onClick: () => void,
    active?: boolean
  ) => (
    <button
      className={`p-1.5 rounded-lg transition-colors ${
        active
          ? "bg-zinc-900 text-white vibe-dark:bg-zinc-100 vibe-dark:text-black shadow-sm"
          : "text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 vibe-dark:text-zinc-400 vibe-dark:hover:text-white vibe-dark:hover:bg-zinc-800"
      }`}
      disabled={disabled}
      key={title}
      onClick={onClick}
      onMouseDown={(e) => e.preventDefault()}
      title={title}
      type="button"
    >
      {icon}
    </button>
  );

  return (
    <div className="flex items-center gap-0.5 flex-wrap pb-1.5 border-b border-zinc-200 vibe-dark:border-zinc-800 mb-1 shrink-0">
      {toolbarBtn(
        <Bold className="w-3.5 h-3.5" />,
        "Gras (**texte**)",
        () => onExec("bold"),
        activeStates.bold
      )}
      {toolbarBtn(
        <Italic className="w-3.5 h-3.5" />,
        "Italique (*texte*)",
        () => onExec("italic"),
        activeStates.italic
      )}
      {toolbarBtn(
        <UnderlineIcon className="w-3.5 h-3.5" />,
        "Souligné",
        () => onExec("underline"),
        activeStates.underline
      )}
      {toolbarBtn(
        <Strikethrough className="w-3.5 h-3.5" />,
        "Barré (~~texte~~)",
        () => onExec("strikeThrough"),
        activeStates.strikeThrough
      )}
      {!compact && (
        <>
          <span className="w-px h-4 bg-zinc-300 vibe-dark:bg-zinc-800 mx-1" />
          {toolbarBtn(
            <List className="w-3.5 h-3.5" />,
            "Liste à puces (- + espace)",
            () => onExec("insertUnorderedList")
          )}
          {toolbarBtn(
            <ListOrdered className="w-3.5 h-3.5" />,
            "Liste numérotée (1. + espace)",
            () => onExec("insertOrderedList")
          )}
          {toolbarBtn(
            <Quote className="w-3.5 h-3.5" />,
            "Citation (> + espace)",
            onToggleBlockquote
          )}
          {toolbarBtn(
            <Code className="w-3.5 h-3.5" />,
            "Code (`texte`)",
            () => {
              const sel = window.getSelection();
              if (sel && !sel.isCollapsed)
                onExec(
                  "insertHTML",
                  `<code>${escapeAttr(sel.toString())}</code>&nbsp;`
                );
            }
          )}
        </>
      )}
      <span className="w-px h-4 bg-zinc-300 vibe-dark:bg-zinc-800 mx-1" />
      {toolbarBtn(
        <Highlighter className="w-3.5 h-3.5" />,
        "Surligner / retirer le surlignage (==texte==)",
        () => onApplyWrapper("mark"),
        activeStates.mark
      )}
      <span className="relative" ref={paletteRef}>
        {toolbarBtn(
          <Palette className="w-3.5 h-3.5" />,
          "Couleur du texte ({rouge}texte{/})",
          () => setPaletteOpen((open) => !open),
          paletteOpen || Boolean(activeStates.color)
        )}
        {paletteOpen && (
          <div className="absolute z-40 top-full left-1/2 -translate-x-1/2 mt-1.5 p-2 rounded-2xl bg-white vibe-dark:bg-zinc-950 border border-zinc-200 vibe-dark:border-zinc-700 shadow-2xl flex items-center gap-1.5 animate-fadeIn">
            {VIBE_COLORS.map((color) => (
              <button
                aria-label={`Couleur ${color}`}
                className="w-5 h-5 rounded-full border border-black/10 vibe-dark:border-white/25 hover:scale-110 transition-transform"
                key={color}
                onClick={() => {
                  onApplyWrapper("span", `vibe-color-${color}`);
                  setPaletteOpen(false);
                }}
                onMouseDown={(e) => e.preventDefault()}
                style={{ backgroundColor: COLOR_SWATCHES[color] }}
                title={color}
                type="button"
              />
            ))}
            <button
              aria-label="Retirer la couleur"
              className="w-5 h-5 rounded-full border border-zinc-300 vibe-dark:border-zinc-600 text-zinc-500 hover:text-black vibe-dark:hover:text-white flex items-center justify-center"
              onClick={() => {
                onClearColor();
                setPaletteOpen(false);
              }}
              onMouseDown={(e) => e.preventDefault()}
              title="Aucune couleur"
              type="button"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </span>
      {toolbarBtn(
        <Sigma className="w-3.5 h-3.5" />,
        "Formule mathématique ($…$)",
        onInsertFormula
      )}
      {!compact &&
        toolbarBtn(
          <Braces className="w-3.5 h-3.5" />,
          "Bloc de code",
          onInsertCodeBlock
        )}
      {toolbarBtn(
        <Link2 className="w-3.5 h-3.5" />,
        "Insérer un lien",
        onOpenLinkPopover
      )}
    </div>
  );
}
