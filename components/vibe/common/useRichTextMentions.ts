import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  MentionBook,
  MentionUser,
} from "@/components/vibe/feed/MentionAutocomplete";
import { ApiService } from "@/lib/vibe/services/api";

/**
 * Autocomplétion de mentions « @ » (comptes Vibe et Livres publics) dans RichTextEditor.
 */
export function useRichTextMentions({
  editorRef,
  emitChange,
}: {
  editorRef: React.RefObject<HTMLDivElement | null>;
  emitChange: () => void;
}) {
  const [mention, setMention] = useState<{ query: string } | null>(null);
  const [mentionUsers, setMentionUsers] = useState<MentionUser[]>([]);
  const [mentionBooks, setMentionBooks] = useState<MentionBook[]>([]);
  const [mentionIndex, setMentionIndex] = useState(0);
  const mentionRangeRef = useRef<Range | null>(null);

  const closeMention = useCallback(() => {
    setMention(null);
    setMentionUsers([]);
    setMentionBooks([]);
    setMentionIndex(0);
  }, []);

  const detectMention = useCallback(() => {
    const sel = window.getSelection();
    const el = editorRef.current;
    if (
      !sel?.isCollapsed ||
      !el?.contains(sel.anchorNode) ||
      sel.anchorNode?.nodeType !== Node.TEXT_NODE
    ) {
      closeMention();
      return;
    }
    const before =
      (sel.anchorNode as Text).textContent?.slice(0, sel.anchorOffset) || "";
    const lastWord = before.split(/\s+/).pop() || "";
    if (/^@[a-zA-Z0-9_]{0,30}$/.test(lastWord)) {
      mentionRangeRef.current = sel.getRangeAt(0).cloneRange();
      setMention((prev) =>
        prev?.query === lastWord ? prev : { query: lastWord }
      );
      setMentionIndex(0);
    } else {
      closeMention();
    }
  }, [closeMention, editorRef]);

  const mentionQuery = mention ? mention.query.slice(1) : "";

  useEffect(() => {
    if (!mention || mentionQuery.length < 1) {
      setMentionUsers([]);
      setMentionBooks([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      // Recherche parallèle : comptes Vibe + Livres publics (dès 2 caractères)
      const [usersRes, booksRes] = await Promise.all([
        ApiService.searchUsers(mentionQuery).catch(() => null),
        mentionQuery.length >= 2
          ? ApiService.searchPublicBooks(mentionQuery).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (cancelled) return;
      setMentionUsers((usersRes?.users || []).slice(0, 6));
      const booksPayload = booksRes as { books?: MentionBook[] } | null;
      setMentionBooks((booksPayload?.books || []).slice(0, 4));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mentionQuery, mention]);

  const selectMention = useCallback(
    (user: MentionUser) => {
      const el = editorRef.current;
      const range = mentionRangeRef.current;
      if (!el || !range) {
        closeMention();
        return;
      }
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      el.focus();
      document.execCommand("insertText", false, `@${user.username} `);
      emitChange();
      closeMention();
    },
    [closeMention, editorRef, emitChange]
  );

  /** Ancre de référence de Livre (@livre) insérée dans le contenu. */
  const bookAnchorHtml = useCallback((book: MentionBook) => {
    const safeTitle = String(book.title || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
    return `<a data-book-id="${book.id}" href="/books/${book.id}" class="rich-link">@${safeTitle}</a>&nbsp;`;
  }, []);

  const selectBookMention = useCallback(
    (book: MentionBook) => {
      const el = editorRef.current;
      const range = mentionRangeRef.current;
      if (!el || !range) {
        closeMention();
        return;
      }
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      el.focus();
      document.execCommand("insertHTML", false, bookAnchorHtml(book));
      emitChange();
      closeMention();
    },
    [bookAnchorHtml, closeMention, editorRef, emitChange]
  );

  const handleMentionKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const total = mentionUsers.length + mentionBooks.length;
      if (!mention || total === 0) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMentionIndex((i) => (i + 1) % total);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setMentionIndex((i) => (i - 1 + total) % total);
      } else if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        if (mentionIndex < mentionUsers.length) {
          const user = mentionUsers[mentionIndex];
          if (user) selectMention(user);
        } else {
          const book = mentionBooks[mentionIndex - mentionUsers.length];
          if (book) selectBookMention(book);
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeMention();
      }
    },
    [
      mention,
      mentionUsers,
      mentionBooks,
      mentionIndex,
      selectMention,
      selectBookMention,
      closeMention,
    ]
  );

  return {
    closeMention,
    detectMention,
    handleMentionKeyDown,
    mention,
    mentionBooks,
    mentionIndex,
    mentionUsers,
    selectBookMention,
    selectMention,
  };
}
