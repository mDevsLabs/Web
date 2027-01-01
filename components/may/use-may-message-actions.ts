"use client";

import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { toast } from "sonner";
import type { MayReplyTarget } from "@/components/may/may-composer";
import type { MayThreadPayload } from "@/components/may/may-shell-types";
import type { PendingQuotedMessage } from "@/lib/chat/quoted-message";
import { MAI_PENDING_ATTACHMENT_KEY } from "@/lib/constants";
import {
  type MayFeedbackRating,
  type MayFeedbackView,
  type MayReactionView,
  type MayThreadMessage,
  resolveMayDisplayName,
} from "@/lib/may/contracts";
import {
  extractMayMessageExcerpt,
  extractMayMessagePlainText,
  formatMayMessagesToMarkdown,
} from "@/lib/may/export-markdown";

/**
 * Actions utilisateur sur les messages du fil May (avis, réponse, transfert,
 * favoris, épingles, réactions, édition, suppression, sélection, export) et
 * raccourcis clavier associés.
 */
export function useMayMessageActions({
  composerTextareaRef,
  loadThread,
  messages,
  panelMode,
  router,
  setMessages,
  setPanelMode,
  streamingMessageId,
  streamMayResponse,
  thread,
}: {
  composerTextareaRef: RefObject<HTMLTextAreaElement | null>;
  loadThread: () => Promise<void>;
  messages: MayThreadMessage[];
  panelMode: "search" | "pins" | "voice" | null;
  router: AppRouterInstance;
  setMessages: Dispatch<SetStateAction<MayThreadMessage[]>>;
  setPanelMode: Dispatch<SetStateAction<"search" | "pins" | "voice" | null>>;
  streamingMessageId: string | null;
  streamMayResponse: (
    endpoint: string,
    body: Record<string, unknown>,
    targetMessageId?: string
  ) => Promise<"accepted" | "rejected" | "stream_error">;
  thread: MayThreadPayload | null;
}) {
  const [replyTarget, setReplyTarget] = useState<MayReplyTarget | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [externalEditId, setExternalEditId] = useState<string | null>(null);

  const displayName = thread?.settings?.displayName;

  const handleSubmitFeedback = useCallback(
    async (
      messageId: string,
      payload: {
        comment: string | null;
        rating: MayFeedbackRating;
        reasons: string[];
      }
    ) => {
      const res = await fetch(
        `/api/may/messages/${encodeURIComponent(messageId)}/feedback`,
        {
          body: JSON.stringify(payload),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }
      );
      if (!res.ok) {
        toast.error("Impossible d'enregistrer votre avis.");
        return;
      }
      const data = (await res.json()) as { feedback: MayFeedbackView };
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, feedback: data.feedback } : m
        )
      );
      toast.success(
        payload.rating === "good"
          ? "Merci pour votre retour positif."
          : `Merci, ${resolveMayDisplayName(displayName)} en tiendra compte.`
      );
    },
    [displayName, setMessages]
  );

  const handleDeleteFeedback = useCallback(
    async (messageId: string) => {
      const res = await fetch(
        `/api/may/messages/${encodeURIComponent(messageId)}/feedback`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        toast.error("Impossible de retirer votre avis.");
        return;
      }
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, feedback: null } : m))
      );
      toast.success("Avis retiré.");
    },
    [setMessages]
  );

  const handleReply = useCallback((msg: MayThreadMessage) => {
    setReplyTarget({
      excerpt: extractMayMessageExcerpt(msg, 180),
      messageId: msg.id,
      role: msg.role,
    });
  }, []);

  const handleForwardToChat = useCallback(
    (msg: MayThreadMessage) => {
      const author =
        msg.role === "user" ? "Vous" : resolveMayDisplayName(displayName);
      const excerpt = extractMayMessageExcerpt(msg, 160);
      const text = extractMayMessagePlainText(msg) || excerpt;
      const quotedMessage: PendingQuotedMessage = {
        author,
        excerpt,
        messageId: msg.id,
        source: "may",
        text,
      };
      try {
        sessionStorage.setItem(
          MAI_PENDING_ATTACHMENT_KEY,
          JSON.stringify({ quotedMessage })
        );
      } catch {
        // Navigation privée stricte : on redirige quand même vers Chat.
      }
      toast.success("Message transféré vers Chat.");
      router.push("/");
    },
    [displayName, router]
  );

  const handleToggleFavorite = useCallback(
    async (msg: MayThreadMessage) => {
      const isSaved = Boolean(msg.favorited || msg.pinned);
      if (isSaved) {
        const reqs: Promise<Response>[] = [];
        if (msg.favorited) {
          reqs.push(
            fetch(`/api/may/messages/${encodeURIComponent(msg.id)}/pin`, {
              body: JSON.stringify({ kind: "favorite" }),
              headers: { "Content-Type": "application/json" },
              method: "DELETE",
            })
          );
        }
        if (msg.pinned) {
          reqs.push(
            fetch(`/api/may/messages/${encodeURIComponent(msg.id)}/pin`, {
              body: JSON.stringify({ kind: "pin" }),
              headers: { "Content-Type": "application/json" },
              method: "DELETE",
            })
          );
        }
        const results = await Promise.all(reqs);
        if (results.every((r) => r.ok)) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msg.id ? { ...m, favorited: false, pinned: false } : m
            )
          );
          toast.success("Retiré des favoris.");
        } else {
          toast.error("Impossible de retirer des favoris.");
        }
        return;
      }

      const res = await fetch(
        `/api/may/messages/${encodeURIComponent(msg.id)}/pin`,
        {
          body: JSON.stringify({ kind: "favorite" }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }
      );
      if (res.ok) {
        setMessages((prev) =>
          prev.map((m) => (m.id === msg.id ? { ...m, favorited: true } : m))
        );
        toast.success("Ajouté aux favoris.");
      } else {
        toast.error("Impossible d'ajouter aux favoris.");
      }
    },
    [setMessages]
  );

  const handleStartSelection = useCallback((messageId: string) => {
    setSelectionMode(true);
    setSelectedIds(new Set([messageId]));
  }, []);

  const handleToggleSelect = useCallback((messageId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(messageId)) {
        next.delete(messageId);
      } else {
        next.add(messageId);
      }
      return next;
    });
  }, []);

  const handleClearSelection = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  }, []);

  const selectedMessages = useMemo(
    () => messages.filter((m) => selectedIds.has(m.id)),
    [messages, selectedIds]
  );

  const handleForwardSelectionToChat = useCallback(() => {
    if (selectedMessages.length === 0) return;
    const sorted = [...selectedMessages].sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    const md = sorted
      .map((m) => {
        const who =
          m.role === "user" ? "Vous" : resolveMayDisplayName(displayName);
        return `**${who}** : ${extractMayMessagePlainText(m) || extractMayMessageExcerpt(m)}`;
      })
      .join("\n\n");
    const quotedMessage: PendingQuotedMessage = {
      author: `Sélection ${resolveMayDisplayName(displayName)}`,
      excerpt: `${sorted.length} message(s) sélectionné(s)`,
      messageId: sorted[0].id,
      source: "may",
      text: md,
    };
    try {
      sessionStorage.setItem(
        MAI_PENDING_ATTACHMENT_KEY,
        JSON.stringify({ quotedMessage })
      );
    } catch {
      // Navigation privée stricte
    }
    handleClearSelection();
    toast.success(`${sorted.length} message(s) transféré(s) vers Chat.`);
    router.push("/");
  }, [displayName, handleClearSelection, router, selectedMessages]);

  const handleCopySelection = useCallback(async () => {
    if (selectedMessages.length === 0) return;
    await navigator.clipboard.writeText(
      formatMayMessagesToMarkdown(selectedMessages)
    );
    toast.success(`${selectedMessages.length} message(s) copié(s).`);
  }, [selectedMessages]);

  useEffect(() => {
    if (!thread?.hasOnboarding) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isEditable =
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        Boolean(target?.isContentEditable);

      if (
        !event.defaultPrevented &&
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        setPanelMode((prev) => (prev === "search" ? null : "search"));
        return;
      }
      if (event.key === "Escape") {
        if (replyTarget) {
          setReplyTarget(null);
          return;
        }
        if (selectionMode) {
          handleClearSelection();
          return;
        }
        if (panelMode) {
          setPanelMode(null);
        }
        return;
      }
      if (
        event.key.toLowerCase() === "r" &&
        !isEditable &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        const lastMsg = messages.at(-1);
        if (lastMsg && !streamingMessageId) {
          event.preventDefault();
          handleReply(lastMsg);
        }
        return;
      }
      if (
        event.key === "ArrowUp" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !streamingMessageId
      ) {
        const isEmptyComposer =
          target === composerTextareaRef.current &&
          !(composerTextareaRef.current?.value ?? "").trim();
        if (!isEditable || isEmptyComposer) {
          const lastUser = [...messages]
            .reverse()
            .find((m) => m.role === "user");
          if (lastUser) {
            event.preventDefault();
            setExternalEditId(lastUser.id);
            document
              .getElementById(`may-msg-${lastUser.id}`)
              ?.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    composerTextareaRef,
    handleClearSelection,
    handleReply,
    messages,
    panelMode,
    replyTarget,
    selectionMode,
    setPanelMode,
    streamingMessageId,
    thread?.hasOnboarding,
  ]);

  const handleToggleReaction = useCallback(
    async (messageId: string, emoji: string, currentlyHasUser: boolean) => {
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId) return m;
          const next = currentlyHasUser
            ? m.reactions.filter(
                (r) => !(r.actor === "user" && r.emoji === emoji)
              )
            : [
                ...m.reactions,
                {
                  actor: "user" as const,
                  createdAt: new Date().toISOString(),
                  emoji,
                  id: `opt-${emoji}`,
                },
              ];
          return { ...m, reactions: next };
        })
      );

      const res = await fetch(
        `/api/may/messages/${encodeURIComponent(messageId)}/reactions`,
        {
          body: JSON.stringify({ emoji }),
          headers: { "Content-Type": "application/json" },
          method: currentlyHasUser ? "DELETE" : "POST",
        }
      );
      if (res.ok) {
        const data = (await res.json()) as { reactions: MayReactionView[] };
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId ? { ...m, reactions: data.reactions } : m
          )
        );
      } else {
        await loadThread();
      }
    },
    [loadThread, setMessages]
  );

  const handleTogglePin = useCallback(
    async (messageId: string, kind: "pin" | "favorite", active: boolean) => {
      const res = await fetch(
        `/api/may/messages/${encodeURIComponent(messageId)}/pin`,
        {
          body: JSON.stringify({ kind }),
          headers: { "Content-Type": "application/json" },
          method: active ? "DELETE" : "POST",
        }
      );
      if (res.ok) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId
              ? {
                  ...m,
                  ...(kind === "pin" ? { pinned: !active } : {}),
                  ...(kind === "favorite" ? { favorited: !active } : {}),
                }
              : m
          )
        );
        toast.success(
          active
            ? kind === "pin"
              ? "Épingle retirée."
              : "Retiré des favoris."
            : kind === "pin"
              ? "Message épinglé."
              : "Ajouté aux favoris."
        );
      }
    },
    [setMessages]
  );

  const handleEdit = useCallback(
    async (messageId: string, nextText: string) => {
      const res = await fetch(
        `/api/may/messages/${encodeURIComponent(messageId)}`,
        {
          body: JSON.stringify({ text: nextText }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }
      );
      if (!res.ok) {
        toast.error("Impossible de modifier ce message.");
        return;
      }
      const data = (await res.json()) as {
        notice?: string | null;
        parts: unknown[];
      };
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, parts: data.parts } : m))
      );
      if (data.notice) {
        toast.info(data.notice);
      } else {
        toast.success("Message modifié.");
      }
    },
    [setMessages]
  );

  const handleDelete = useCallback(
    async (messageId: string) => {
      const res = await fetch(
        `/api/may/messages/${encodeURIComponent(messageId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        toast.error("Impossible de supprimer ce message.");
        return;
      }
      const data = (await res.json()) as { notice?: string | null };
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
      if (data.notice) {
        toast.info(data.notice);
      } else {
        toast.success("Message supprimé.");
      }
    },
    [setMessages]
  );

  const handleRegenerate = useCallback(
    async (
      messageId: string,
      variant: "default" | "shorter" | "longer" = "default"
    ) => {
      await streamMayResponse(
        `/api/may/messages/${encodeURIComponent(messageId)}/regenerate`,
        variant === "default" ? {} : { regenerateVariant: variant },
        messageId
      );
    },
    [streamMayResponse]
  );

  const handleApprovalDecision = useCallback(
    async (approvalId: string, decision: "approved" | "denied") => {
      const res = await fetch(
        `/api/may/approvals/${encodeURIComponent(approvalId)}/decide`,
        {
          body: JSON.stringify({ decision }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        toast.error(body.message || "Impossible d'enregistrer votre décision.");
        return;
      }
      toast.success(
        decision === "approved" ? "Action approuvée." : "Action refusée."
      );
      await loadThread();
    },
    [loadThread]
  );

  const handleExportMay = useCallback(async () => {
    try {
      const res = await fetch("/api/may/export", { method: "POST" });
      if (!res.ok) {
        toast.error(
          `Impossible d'exporter vos données ${resolveMayDisplayName(displayName)}.`
        );
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `may-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(
        `Export complet ${resolveMayDisplayName(displayName)} téléchargé.`
      );
    } catch {
      toast.error(`L'export ${resolveMayDisplayName(displayName)} a échoué.`);
    }
  }, [displayName]);

  return {
    externalEditId,
    handleApprovalDecision,
    handleClearSelection,
    handleCopySelection,
    handleDelete,
    handleDeleteFeedback,
    handleEdit,
    handleExportMay,
    handleForwardSelectionToChat,
    handleForwardToChat,
    handleRegenerate,
    handleReply,
    handleStartSelection,
    handleSubmitFeedback,
    handleToggleFavorite,
    handleTogglePin,
    handleToggleReaction,
    handleToggleSelect,
    replyTarget,
    selectedIds,
    selectedMessages,
    selectionMode,
    setExternalEditId,
    setReplyTarget,
    setSelectedIds,
  };
}
