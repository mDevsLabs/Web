/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — RICH TEXT EDITOR (src/components/common/RichTextEditor.tsx)
 * Éditeur WYSIWYG contenteditable : gras, italique, souligné, barré, listes à
 * barre d'outils WYSIWYG & collage d'URL avec nom de lien.
 * ============================================================================
 */

import type React from "react";

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  escapeAttr,
  type LinkDraft,
  type RichTextEditorHandle,
  type RichTextEditorProps,
  RichTextLinkPopover,
  URL_RE,
} from "@/components/vibe/common/RichTextEditorParts";
import {
  type RichTextActiveStates,
  RichTextEditorToolbar,
} from "@/components/vibe/common/RichTextEditorToolbar";
import { prepareEditorHtml } from "@/components/vibe/common/richSanitizer";
import { tryApplyInlineMarkdown } from "@/components/vibe/common/richTextUtils";
import { useRichTextMentions } from "@/components/vibe/common/useRichTextMentions";
import { MentionAutocomplete } from "@/components/vibe/feed/MentionAutocomplete";

export type { RichTextEditorHandle };

/**
 * React 19 : `ref` est une prop comme une autre, `forwardRef` est déprécié.
 * Les composants qui montent l'éditeur passent toujours une `ref` impérative —
 * la signature d'appel ne change pas, seule la déclaration change de forme.
 */
export function RichTextEditor({
  initialHTML,
  onChange,
  placeholder = "Écrivez votre vibe…",
  compact = false,
  disabled = false,
  className = "",
  fillHeight = false,
  maxChars,
  ref,
}: RichTextEditorProps & { ref?: React.Ref<RichTextEditorHandle> }) {
  const editorRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const [_isEmpty, setIsEmpty] = useState(true);
  const [activeStates, setActiveStates] = useState<RichTextActiveStates>({
    bold: false,
    color: null,
    italic: false,
    mark: false,
    strikeThrough: false,
    underline: false,
  });
  const [linkDraft, setLinkDraft] = useState<LinkDraft | null>(null);
  const linkTextInputRef = useRef<HTMLInputElement>(null);

  // ── Utilitaires internes ────────────────────────────────────────────

  const syncEmptyState = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const html = el.innerHTML.replace(/<br\s*\/?>/gi, "").trim();
    const empty =
      el.textContent!.trim().length === 0 && !el.querySelector("img,li");
    el.dataset.empty = String(empty);
    setIsEmpty(empty || html === "");
  }, []);

  const emitChange = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    syncEmptyState();
    onChange?.(el.innerHTML, el.textContent || "");
  }, [onChange, syncEmptyState]);

  const {
    closeMention,
    detectMention,
    handleMentionKeyDown,
    mention,
    mentionBooks,
    mentionIndex,
    mentionUsers,
    selectBookMention,
    selectMention,
  } = useRichTextMentions({ editorRef, emitChange });

  // Cap de caractères (texte brut) : refuse les insertions au-delà de maxChars
  useEffect(() => {
    const el = editorRef.current;
    if (!el || !maxChars || !Number.isFinite(maxChars)) return;
    const onBeforeInput = (e: InputEvent) => {
      if (e.inputType?.startsWith("insert") && e.data) {
        if ((el.textContent || "").length >= maxChars) e.preventDefault();
      }
    };
    el.addEventListener("beforeinput", onBeforeInput);
    return () => el.removeEventListener("beforeinput", onBeforeInput);
  }, [maxChars]);

  const focusEditor = useCallback(() => {
    editorRef.current?.focus();
  }, []);

  const exec = useCallback(
    (cmd: string, value?: string) => {
      focusEditor();
      document.execCommand(cmd, false, value);
      emitChange();
    },
    [emitChange, focusEditor]
  );

  const readActiveStates = useCallback(() => {
    try {
      const sel = window.getSelection();
      const anchorEl = sel?.anchorNode
        ? sel.anchorNode instanceof HTMLElement
          ? sel.anchorNode
          : sel.anchorNode.parentElement
        : null;
      const colorSpan = anchorEl?.closest(
        'span[class*="vibe-color-"]'
      ) as HTMLElement | null;
      const activeColor = colorSpan
        ? Array.from(colorSpan.classList)
            .find((cls) => cls.startsWith("vibe-color-"))
            ?.slice("vibe-color-".length) || null
        : null;
      setActiveStates({
        bold: document.queryCommandState("bold"),
        color: activeColor,
        italic: document.queryCommandState("italic"),
        mark: Boolean(anchorEl?.closest("mark")),
        strikeThrough: document.queryCommandState("strikeThrough"),
        underline: document.queryCommandState("underline"),
      });
    } catch {
      /* navigateur sans queryCommandState */
    }
  }, []);

  const saveSelection = useCallback(() => {
    const sel = window.getSelection();
    if (
      sel &&
      sel.rangeCount > 0 &&
      editorRef.current?.contains(sel.anchorNode)
    ) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
  }, []);

  const restoreSelection = useCallback(() => {
    const sel = window.getSelection();
    const range = savedRangeRef.current;
    if (sel && range) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
    focusEditor();
  }, [focusEditor]);

  // ── Règles Markdown à la frappe ─────────────────────────────────────

  const applyInlineMarkdown = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    if (tryApplyInlineMarkdown(el)) emitChange();
  }, [emitChange]);

  const applyBlockMarkdown = useCallback(() => {
    const sel = window.getSelection();
    const el = editorRef.current;
    if (!sel?.isCollapsed || !el?.contains(sel.anchorNode)) return;
    // Bloc courant = enfant direct de l'éditeur contenant le curseur
    let node: Node | null = sel.anchorNode;
    let block: HTMLElement | null = null;
    while (node && node !== el) {
      if (
        node.nodeType === Node.ELEMENT_NODE &&
        (node as HTMLElement).parentElement === el
      ) {
        block = node as HTMLElement;
        break;
      }
      node = node.parentNode;
    }
    if (!block) {
      // Première ligne : texte direct dans l'éditeur
      if (sel.anchorNode?.parentElement === el || sel.anchorNode === el) {
        const text = (el.textContent || "").trim();
        if (/^(-|\*|1\.|>) $/.test(`${text} `)) {
          el.textContent = "";
          if (text.trim() === ">")
            document.execCommand("formatBlock", false, "blockquote");
          else
            document.execCommand(
              text.trim() === "1." ? "insertOrderedList" : "insertUnorderedList"
            );
          emitChange();
        }
      }
      return;
    }
    const blockText = (block.textContent || "").trim();
    if (blockText === "-" || blockText === "*") {
      block.innerHTML = "";
      document.execCommand("insertUnorderedList");
      emitChange();
    } else if (blockText === "1.") {
      block.innerHTML = "";
      document.execCommand("insertOrderedList");
      emitChange();
    } else if (blockText === ">") {
      block.innerHTML = "";
      document.execCommand("formatBlock", false, "blockquote");
      emitChange();
    }
  }, [emitChange]);

  // ── Enrichissements : surlignage, couleur, formule, bloc de code ────

  /** Remonte l'arbre jusqu'au premier élément vérifiant le prédicat (borné à l'éditeur). */
  const closestInlineWrapper = useCallback(
    (
      node: Node | null,
      predicate: (el: HTMLElement) => boolean
    ): HTMLElement | null => {
      const el = editorRef.current;
      let current: Node | null = node;
      while (current && current !== el) {
        if (current instanceof HTMLElement && predicate(current))
          return current;
        current = current.parentNode;
      }
      return null;
    },
    []
  );

  const unwrapElement = useCallback((wrapper: HTMLElement) => {
    const parent = wrapper.parentNode;
    if (!parent) return;
    while (wrapper.firstChild) parent.insertBefore(wrapper.firstChild, wrapper);
    parent.removeChild(wrapper);
  }, []);

  // Mémoïsé : cette fonction est une dépendance de `applyWrapper`, qui n'a pas
  // à changer d'identité à chaque rendu.
  const isColorSpan = useCallback(
    (el: HTMLElement) =>
      el.tagName === "SPAN" &&
      Array.from(el.classList).some((cls) => cls.startsWith("vibe-color-")),
    []
  );

  /**
   * Applique (ou retire, en toggle) un wrapper inline sur la sélection.
   * Le contenu est extrait puis réenveloppé : les enrichissements existants
   * (mark dans une couleur, couleur dans un mark…) sont préservés, et un
   * second clic sur le même style retire le wrapper englobant.
   */
  const applyWrapper = useCallback(
    (tagName: "mark" | "span", className?: string) => {
      const sel = window.getSelection();
      const el = editorRef.current;
      if (!sel || !el?.contains(sel.anchorNode)) return;

      const findWrapper = (node: Node | null) =>
        tagName === "mark"
          ? closestInlineWrapper(node, (n) => n.tagName === "MARK")
          : closestInlineWrapper(node, isColorSpan);

      // Curseur simple : retire le surlignage / la couleur englobante
      if (sel.isCollapsed) {
        const enclosing = findWrapper(sel.anchorNode);
        if (!enclosing) return;
        unwrapElement(enclosing);
        emitChange();
        return;
      }

      const range = sel.getRangeAt(0);
      const startWrapper = findWrapper(range.startContainer);
      const endWrapper = findWrapper(range.endContainer);

      // Toggle OFF : toute la sélection est déjà dans le même wrapper
      if (startWrapper && startWrapper === endWrapper) {
        if (
          tagName === "span" &&
          className &&
          !startWrapper.classList.contains(className)
        ) {
          // Même famille (couleur) mais teinte différente : remplacement direct
          Array.from(startWrapper.classList)
            .filter((cls) => cls.startsWith("vibe-color-"))
            .forEach((cls) => startWrapper.classList.remove(cls));
          startWrapper.classList.add(className);
        } else {
          unwrapElement(startWrapper);
        }
        emitChange();
        return;
      }

      el.focus();
      const frag = range.extractContents();
      const node = document.createElement(tagName);
      if (className) node.className = className;
      node.appendChild(frag);
      range.insertNode(node);
      sel.removeAllRanges();
      const next = document.createRange();
      next.selectNodeContents(node);
      sel.addRange(next);
      emitChange();
    },
    [closestInlineWrapper, emitChange, isColorSpan, unwrapElement]
  );

  const clearColor = useCallback(() => {
    const sel = window.getSelection();
    const el = editorRef.current;
    if (!sel || !el?.contains(sel.anchorNode)) return;
    let node: Node | null = sel.anchorNode;
    while (node && node !== el) {
      if (
        node instanceof HTMLElement &&
        node.tagName === "SPAN" &&
        Array.from(node.classList).some((cls) => cls.startsWith("vibe-color-"))
      ) {
        const parent = node.parentNode;
        if (parent) {
          while (node.firstChild) parent.insertBefore(node.firstChild, node);
          parent.removeChild(node);
        }
        emitChange();
        return;
      }
      node = node.parentNode;
    }
  }, [emitChange]);

  const insertFormula = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || !el.contains(sel.anchorNode)) focusEditor();

    // Sélection : l'entoure de $…$ (formule en ligne)
    const s = window.getSelection();
    if (s && !s.isCollapsed && s.rangeCount > 0 && el.contains(s.anchorNode)) {
      const tex = s.toString().replace(/\$/g, "").trim();
      if (tex) document.execCommand("insertText", false, `$${tex}$`);
      emitChange();
      return;
    }

    document.execCommand("insertText", false, "$$");
    // Place le curseur entre les deux $ pour taper la formule
    const after = window.getSelection();
    const range = after && after.rangeCount > 0 ? after.getRangeAt(0) : null;
    if (after && range && range.startContainer.nodeType === Node.TEXT_NODE) {
      const inner = document.createRange();
      inner.setStart(range.startContainer, Math.max(0, range.startOffset - 1));
      inner.collapse(true);
      after.removeAllRanges();
      after.addRange(inner);
    }
    emitChange();
  }, [emitChange, focusEditor]);

  const insertCodeBlock = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    if (!el.contains(sel.anchorNode)) {
      // Curseur en fin d'éditeur
      const end = document.createRange();
      end.selectNodeContents(el);
      end.collapse(false);
      sel.removeAllRanges();
      sel.addRange(end);
    }
    const s = window.getSelection();
    if (!s || s.rangeCount === 0) return;
    const range = s.getRangeAt(0);
    const hasContent = !s.isCollapsed;
    const codeText = hasContent ? range.toString() : "code";
    range.deleteContents();
    const pre = document.createElement("pre");
    pre.className = "hljs-block";
    const code = document.createElement("code");
    code.textContent = codeText;
    pre.appendChild(code);
    const frag = document.createDocumentFragment();
    frag.appendChild(pre);
    frag.appendChild(document.createElement("br"));
    range.insertNode(frag);
    // Placeholder sélectionné (frappe directe) ou curseur en fin de code
    const next = document.createRange();
    next.selectNodeContents(code);
    if (hasContent) next.collapse(false);
    s.removeAllRanges();
    s.addRange(next);
    emitChange();
  }, [emitChange]);

  // ── Synchronisation de la sélection avec la barre d'outils ─────────
  const handleSelectionUpdate = useCallback(() => {
    readActiveStates();
    saveSelection();
  }, [readActiveStates, saveSelection]);

  // ── Colle le lien : popover de nommage ──────────────────────────────

  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      if (disabled) return;
      const pasted = (e.clipboardData.getData("text/plain") || "").trim();
      if (pasted && URL_RE.test(pasted)) {
        e.preventDefault();
        const sel = window.getSelection();
        const selectedText =
          sel && !sel.isCollapsed && editorRef.current?.contains(sel.anchorNode)
            ? sel.toString()
            : "";
        saveSelection();
        setLinkDraft({ lockedUrl: true, text: selectedText, url: pasted });
        setTimeout(() => linkTextInputRef.current?.focus(), 30);
        return;
      }
      // Collage en texte brut : évite tout HTML parasite copié ailleurs
      if (pasted) {
        e.preventDefault();
        const remaining =
          maxChars && Number.isFinite(maxChars)
            ? Math.max(
                0,
                maxChars - (editorRef.current?.textContent || "").length
              )
            : pasted.length;
        const clipped = pasted.slice(0, remaining);
        if (clipped) document.execCommand("insertText", false, clipped);
      }
    },
    [disabled, maxChars, saveSelection]
  );

  // M-49 : un dépôt HTML arrive en `text/html`, jamais par `onPaste`. Sans
  // interception, un fragment déposé (`<img src=x onerror=…>`) entrait brut
  // dans l'éditeur contentEditable. On ne lit que `text/plain` et on l'insère
  // comme du TEXTE : aucun nœud du document source ne survit au dépôt.
  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      if (disabled) return;
      const dropped = (e.dataTransfer?.getData("text/plain") || "").trim();
      if (!dropped) return;
      const remaining =
        maxChars && Number.isFinite(maxChars)
          ? Math.max(
              0,
              maxChars - (editorRef.current?.textContent || "").length
            )
          : dropped.length;
      const clipped = dropped.slice(0, remaining);
      if (!clipped) return;
      document.execCommand("insertText", false, clipped);
      emitChange();
    },
    [disabled, emitChange, maxChars]
  );

  const insertLinkHTML = useCallback(
    (url: string, text: string) => {
      restoreSelection();
      const sel = window.getSelection();
      const hasSelection =
        sel && !sel.isCollapsed && editorRef.current?.contains(sel.anchorNode);
      const html = `<a href="${escapeAttr(url)}" target="_blank" rel="noopener noreferrer">${escapeAttr(text || url)}</a>&nbsp;`;
      if (hasSelection) {
        document.execCommand("insertHTML", false, html);
      } else {
        document.execCommand("insertHTML", false, html);
      }
      savedRangeRef.current = null;
      emitChange();
    },
    [emitChange, restoreSelection]
  );

  const openLinkPopover = useCallback(() => {
    const sel = window.getSelection();
    const selectedText =
      sel && !sel.isCollapsed && editorRef.current?.contains(sel.anchorNode)
        ? sel.toString()
        : "";
    saveSelection();
    setLinkDraft({ lockedUrl: false, text: selectedText, url: "" });
    setTimeout(() => linkTextInputRef.current?.focus(), 30);
  }, [saveSelection]);

  const confirmLink = useCallback(() => {
    if (!linkDraft) return;
    const url = linkDraft.url.trim();
    if (!url || !URL_RE.test(url)) {
      // URL invalide : insertion en texte simple
      if (linkDraft.text.trim()) {
        restoreSelection();
        document.execCommand("insertText", false, `${linkDraft.text} ${url}`);
      }
    } else {
      insertLinkHTML(url, linkDraft.text.trim());
    }
    setLinkDraft(null);
  }, [insertLinkHTML, linkDraft, restoreSelection]);

  const toggleBlockquote = useCallback(() => {
    const sel = window.getSelection();
    const el = editorRef.current;
    if (!sel || !el?.contains(sel.anchorNode)) return;
    let node: Node | null = sel.anchorNode;
    let inQuote = false;
    while (node) {
      if (node === el) break;
      if ((node as HTMLElement).tagName === "BLOCKQUOTE") {
        inQuote = true;
        break;
      }
      node = node.parentNode;
    }
    exec("formatBlock", inQuote ? "div" : "blockquote");
  }, [exec]);

  // ── API impérative (dictée, préremplissage, soumission) ─────────────

  useImperativeHandle(ref, () => ({
    clear: () => {
      const el = editorRef.current;
      if (!el) return;
      el.innerHTML = "";
      syncEmptyState();
    },
    focus: () => editorRef.current?.focus(),
    getHTML: () => {
      const el = editorRef.current;
      if (!el) return "";
      const html = el.innerHTML;
      if (
        html.replace(/<br\s*\/?>/gi, "").trim() === "" &&
        !el.querySelector("img,li,blockquote,ul,ol,a")
      ) {
        return "";
      }
      return html;
    },
    getText: () => editorRef.current?.textContent || "",
    insertHtml: (html: string) => {
      const el = editorRef.current;
      if (!el) return;
      el.focus();
      const sel = window.getSelection();
      if (!sel || !el.contains(sel.anchorNode)) {
        // Curseur en fin d'éditeur
        const range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
      document.execCommand("insertHTML", false, html);
      emitChange();
    },
    insertText: (text: string) => {
      const el = editorRef.current;
      if (!el) return;
      el.focus();
      const sel = window.getSelection();
      if (!sel || !el.contains(sel.anchorNode)) {
        // Curseur en fin d'éditeur
        const range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
      document.execCommand("insertText", false, text);
      emitChange();
    },
    isEmpty: () => {
      const el = editorRef.current;
      if (!el) return true;
      return (
        el.textContent!.trim().length === 0 &&
        !el.querySelector("img,li,blockquote,ul,ol,a")
      );
    },
    setHTML: (html: string) => {
      const el = editorRef.current;
      if (!el) return;
      el.innerHTML = prepareEditorHtml(html);
      syncEmptyState();
    },
  }));

  // Contenu initial : montage uniquement, volontairement.
  // Ajouter `initialHTML` et `syncEmptyState` rejouerait la pose du contenu à
  // chaque changement de prop — un éditeur contrôlé qui réécrirait la saisie de
  // l'utilisateur. La prop est documentée « lu au montage uniquement ».
  // biome-ignore lint/correctness/useExhaustiveDependencies: contenu initial posé au montage, par contrat.
  useEffect(() => {
    const el = editorRef.current;
    if (el && initialHTML) {
      el.innerHTML = prepareEditorHtml(initialHTML);
    }
    syncEmptyState();
  }, []);

  const handleInput = useCallback(() => {
    applyBlockMarkdown();
    applyInlineMarkdown();
    emitChange();
    detectMention();
  }, [applyBlockMarkdown, applyInlineMarkdown, emitChange, detectMention]);

  return (
    <div
      className={`relative ${fillHeight ? "flex-1 flex flex-col min-h-0" : ""} ${className}`}
      onClick={(e) => {
        // Cliquer dans la zone libre de l'éditeur place le focus
        if (
          e.target === wrapperRef.current &&
          editorRef.current &&
          document.activeElement !== editorRef.current
        ) {
          editorRef.current.focus();
        }
      }}
      ref={wrapperRef}
    >
      {/* Barre d'outils principale */}
      <RichTextEditorToolbar
        activeStates={activeStates}
        compact={compact}
        disabled={disabled}
        onApplyWrapper={applyWrapper}
        onClearColor={clearColor}
        onExec={exec}
        onInsertCodeBlock={insertCodeBlock}
        onInsertFormula={insertFormula}
        onOpenLinkPopover={openLinkPopover}
        onToggleBlockquote={toggleBlockquote}
      />{" "}
      {/*
          Éditeur riche contenteditable : la règle a11y voudrait un <textarea>,
          qui ne peut porter ni le gras, ni les liens, ni les mentions que cet
          éditeur produit et relit.
        */}
      {/* biome-ignore lint/a11y/useSemanticElements: éditeur riche contenteditable — un <textarea> ne peut pas porter le HTML (gras, liens, mentions) que cet éditeur produit et relit. */}
      <div
        aria-multiline="true"
        className={`rte-content w-full bg-transparent text-black vibe-dark:text-white text-sm sm:text-base leading-relaxed rounded-md focus-visible:ring-2 focus-visible:ring-zinc-400/60 overflow-y-auto ${
          fillHeight
            ? "flex-1 min-h-[10rem] sm:min-h-[14rem]"
            : compact
              ? "min-h-[2.75rem] max-h-32"
              : "min-h-[7rem] max-h-[45vh]"
        }`}
        contentEditable={!disabled}
        data-placeholder={placeholder}
        onBlur={() => {
          saveSelection();
          closeMention();
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        onInput={handleInput}
        onKeyDown={handleMentionKeyDown}
        onKeyUp={handleSelectionUpdate}
        onMouseUp={handleSelectionUpdate}
        onPaste={handlePaste}
        ref={editorRef}
        role="textbox"
        suppressContentEditableWarning
        tabIndex={disabled ? -1 : 0}
      />
      {/* Popover d'autocomplete de mentions « @ » (comptes + Livres publics) */}
      {mention && (mentionUsers.length > 0 || mentionBooks.length > 0) && (
        <MentionAutocomplete
          books={mentionBooks}
          highlightedIndex={mentionIndex}
          onSelect={selectMention}
          onSelectBook={selectBookMention}
          users={mentionUsers}
        />
      )}
      {/* Popover de nommage des liens (collage d'URL ou bouton lien) */}
      {linkDraft && (
        <RichTextLinkPopover
          linkDraft={linkDraft}
          linkTextInputRef={linkTextInputRef}
          onChangeDraft={setLinkDraft}
          onClose={() => setLinkDraft(null)}
          onConfirm={confirmLink}
          onPasteRawUrl={() => {
            restoreSelection();
            document.execCommand("insertText", false, linkDraft.url);
            setLinkDraft(null);
            emitChange();
          }}
        />
      )}
    </div>
  );
}
