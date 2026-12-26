"use client";

import type {
  ClipboardEventHandler,
  ComponentProps,
  KeyboardEventHandler,
  RefObject,
} from "react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { renderHighlightedMentions } from "@/components/chat/input/mention-utils";
import type { Agent, McpServer, Skill } from "@/lib/db/schema";
import type { PluginManifest } from "@/lib/plugins/core/types";
import { cn } from "@/lib/utils";

/**
 * Métriques typographiques uniques partagées au pixel près entre le calque de
 * surlignage des mentions (`@…`) et le `<textarea>` natif dans tous les modes
 * (Chat, Agent, Plan).
 *
 * Pourquoi une seule constante sans `@mdevs/ui` ni `md:text-sm` :
 * - `PromptInputTextarea` ajoutait `md:text-sm` (14 px sur desktop) non écrasé
 *   par `text-[15px]`, et `.md-textarea` forçait `line-height: 1.6` face à
 *   `leading-relaxed` (1.625) : le curseur natif du `<textarea>` transparent se
 *   décalait progressivement vers la gauche par rapport au texte affiché.
 * - `[font-variant-ligatures:none]` empêche un écart de chasse typographique
 *   lorsqu'un token `@mention` est découpé en `<span>` distincts.
 */
export const COMPOSER_TEXT_METRICS_CLASS =
  "block w-full min-h-[52px] max-h-36 px-4 pb-1.5 font-sans text-[15px] md:text-[15px] font-normal leading-[1.625] tracking-normal whitespace-pre-wrap break-words [overflow-wrap:break-word] [font-variant-ligatures:none] [tab-size:2] no-scrollbar box-border border-0 m-0";

export type MentionHighlightedTextareaProps = Omit<
  ComponentProps<"textarea">,
  "children" | "ref" | "value"
> & {
  agents?: Agent[];
  mcpServers?: McpServer[];
  plugins?: PluginManifest[];
  skills?: Skill[];
  /** Soumet le `<form>` parent sur Entrée (hors Shift+Entrée et IME). */
  submitFormOnEnter?: boolean;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  topPaddingClass?: string;
  value: string;
};

export function MentionHighlightedTextarea({
  agents = [],
  className,
  mcpServers = [],
  onCompositionEnd,
  onCompositionStart,
  onInput,
  onKeyDown,
  onPaste,
  onScroll,
  plugins = [],
  skills = [],
  submitFormOnEnter = false,
  textareaRef,
  topPaddingClass = "pt-3.5",
  value,
  ...rest
}: MentionHighlightedTextareaProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const [isComposing, setIsComposing] = useState(false);

  const hasMention = Boolean(value && /@[\p{L}\p{N}_-]/u.test(value));

  // Maintient la hauteur du `<textarea>` synchronisée avec son contenu avant
  // peinture (repli fiable pour les navigateurs sans `field-sizing: content`)
  // et réaligne immédiatement le scroll du calque miroir.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (value) {
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
    } else {
      el.style.height = "";
    }
    if (overlayRef.current) {
      overlayRef.current.dataset.padding = topPaddingClass;
      overlayRef.current.scrollTop = el.scrollTop;
      overlayRef.current.scrollLeft = el.scrollLeft;
    }
  }, [textareaRef, topPaddingClass, value]);

  const handleKeyDown: KeyboardEventHandler<HTMLTextAreaElement> = useCallback(
    (event) => {
      onKeyDown?.(event);
      if (event.defaultPrevented || !submitFormOnEnter) {
        return;
      }
      if (event.key === "Enter") {
        if (isComposing || event.nativeEvent.isComposing || event.shiftKey) {
          return;
        }
        event.preventDefault();
        const form = event.currentTarget.form;
        const submitButton = form?.querySelector(
          'button[type="submit"]'
        ) as HTMLButtonElement | null;
        if (submitButton?.disabled) {
          return;
        }
        form?.requestSubmit();
      }
    },
    [isComposing, onKeyDown, submitFormOnEnter]
  );

  const handlePaste: ClipboardEventHandler<HTMLTextAreaElement> = useCallback(
    (event) => {
      onPaste?.(event);
    },
    [onPaste]
  );

  return (
    <div className="relative w-full">
      {hasMention ? (
        <div
          aria-hidden="true"
          className={cn(
            COMPOSER_TEXT_METRICS_CLASS,
            "pointer-events-none absolute inset-0 overflow-hidden text-foreground select-none",
            topPaddingClass
          )}
          data-slot="mention-highlight-overlay"
          ref={overlayRef}
        >
          {renderHighlightedMentions(
            value.endsWith("\n") ? `${value}\u200b` : value,
            mcpServers,
            skills,
            agents,
            plugins
          )}
        </div>
      ) : null}
      <textarea
        {...rest}
        className={cn(
          COMPOSER_TEXT_METRICS_CLASS,
          "relative z-10 resize-none outline-none focus-visible:outline-none placeholder:text-muted-foreground/60",
          topPaddingClass,
          hasMention
            ? "bg-transparent text-transparent caret-foreground selection:bg-info/30 selection:text-transparent"
            : "bg-transparent text-foreground caret-foreground",
          className
        )}
        data-slot="composer-textarea"
        onCompositionEnd={(event) => {
          setIsComposing(false);
          onCompositionEnd?.(event);
        }}
        onCompositionStart={(event) => {
          setIsComposing(true);
          onCompositionStart?.(event);
        }}
        onInput={(event) => {
          const el = event.currentTarget;
          el.style.height = "auto";
          el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
          if (overlayRef.current) {
            overlayRef.current.scrollTop = el.scrollTop;
            overlayRef.current.scrollLeft = el.scrollLeft;
          }
          onInput?.(event);
        }}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onScroll={(event) => {
          if (overlayRef.current) {
            overlayRef.current.scrollTop = event.currentTarget.scrollTop;
            overlayRef.current.scrollLeft = event.currentTarget.scrollLeft;
          }
          onScroll?.(event);
        }}
        ref={textareaRef}
        rows={1}
        value={value}
      />
    </div>
  );
}
