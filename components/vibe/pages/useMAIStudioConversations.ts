/**
 * Gestion des multi-conversations du studio mAI (chargement, création,
 * renommage, duplication, suppression, export et copie).
 */

import type React from "react";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useConfirmDialog } from "@/components/vibe/common/ConfirmDialog";
import {
  buildMAIConversationJSON,
  buildMAIConversationMarkdown,
  maiExportSlug,
} from "@/lib/vibe/algorithms";
import { ApiService } from "@/lib/vibe/services/api";
import { haptics } from "@/lib/vibe/services/haptics";
import { downloadTextFile } from "@/lib/vibe/services/mediaActions";
import { NotificationService } from "@/lib/vibe/services/notificationService";
import type { MAIConversationSummary } from "@/lib/vibe/types/vibe";
import { useLocation } from "../router";
import type { ChatMessage } from "./MAIStudioSidebar";

export function useMAIStudioConversations({
  inputRef,
  setMessages,
  setPendingTool,
}: {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  setPendingTool: React.Dispatch<
    React.SetStateAction<{ args: any; name: string } | null>
  >;
}) {
  const location = useLocation();
  const isCreatingConvRef = useRef(false);
  const lastHandledNewRef = useRef<string | null>(null);
  const [conversations, setConversations] = useState<MAIConversationSummary[]>(
    []
  );
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(null);
  const [conversationsLoading, setConversationsLoading] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const cancelRenameRef = useRef(false);
  const [convItemMenuId, setConvItemMenuId] = useState<string | null>(null);
  const { confirm, confirmDialog } = useConfirmDialog();

  const loadConversations = useCallback(async (): Promise<
    MAIConversationSummary[]
  > => {
    try {
      const res = await ApiService.getMAIConversations();
      const list = res.conversations || [];
      setConversations(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const loadHistory = useCallback(
    async (conversationId?: string | null) => {
      try {
        const res = await ApiService.getMAIHistory(conversationId || undefined);
        setActiveConversationId(res.conversation_id || null);
        setMessages(
          (res.messages || []).map((m) => ({
            content: m.content,
            id: m.id,
            reasoning: m.reasoning || "",
            sender:
              m.role === "assistant" ? ("mai" as const) : ("user" as const),
            serverId: m.id,
            time: new Date(m.created_at).toLocaleTimeString("fr-FR", {
              hour: "2-digit",
              minute: "2-digit",
            }),
            toolCalls: Array.isArray(m.tool_calls) ? m.tool_calls : [],
          }))
        );
        setPendingTool(null);
      } catch {}
    },
    [setMessages, setPendingTool]
  );

  const handleNewConversation = useCallback(async () => {
    if (isCreatingConvRef.current) return;
    isCreatingConvRef.current = true;
    try {
      const res = await ApiService.newMAIConversation();
      if (res?.conversation_id) setActiveConversationId(res.conversation_id);
      setMessages([]);
      setPendingTool(null);
      setConvItemMenuId(null);
      setSidebarOpen(false);
      await loadConversations();
      inputRef.current?.focus();
      haptics.selection();
    } catch (err: any) {
      NotificationService.showInAppToast(
        "Nouvelle discussion",
        err?.message || "Impossible de créer une nouvelle discussion.",
        "error"
      );
    } finally {
      isCreatingConvRef.current = false;
    }
  }, [inputRef, loadConversations, setMessages, setPendingTool]);

  useEffect(() => {
    (async () => {
      setConversationsLoading(true);
      const params = new URLSearchParams(window.location.search);
      const isNew = params.has("new");
      if (isNew) {
        lastHandledNewRef.current = params.get("new");
        await handleNewConversation();
      } else {
        const list = await loadConversations();
        await loadHistory(list[0]?.id);
        if (list.length === 0) await loadConversations();
      }
      setConversationsLoading(false);
    })();
  }, [handleNewConversation, loadConversations, loadHistory]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const newParam = params.get("new");
    if (newParam && newParam !== lastHandledNewRef.current) {
      lastHandledNewRef.current = newParam;
      handleNewConversation();
    }
  }, [location.search, handleNewConversation]);

  useEffect(() => {
    const onNewConvEvent = () => {
      handleNewConversation();
    };
    window.addEventListener("vibe:mai:new_conversation", onNewConvEvent);
    return () => {
      window.removeEventListener("vibe:mai:new_conversation", onNewConvEvent);
    };
  }, [handleNewConversation]);

  const handleSelectConversation = (conversationId: string) => {
    haptics.light();
    setActiveConversationId(conversationId);
    setConvItemMenuId(null);
    setSidebarOpen(false);
    setPendingTool(null);
    loadHistory(conversationId);
  };

  const handleRenameConversation = async (
    conversationId: string,
    title: string
  ) => {
    const clean = title.replace(/\s+/g, " ").trim();
    setRenamingId(null);
    setRenameDraft("");
    if (!clean) return;
    const current = conversations.find((c) => c.id === conversationId);
    if (current && current.title === clean) return;
    try {
      await ApiService.renameMAIConversation(conversationId, clean);
      setConversations((list) =>
        list.map((c) => (c.id === conversationId ? { ...c, title: clean } : c))
      );
    } catch (err: any) {
      NotificationService.showInAppToast(
        "Renommage",
        err?.message || "Impossible de renommer la discussion.",
        "error"
      );
    }
  };

  const handleDeleteConversation = async (conversationId: string) => {
    setConvItemMenuId(null);
    const ok = await confirm({
      confirmLabel: "Supprimer",
      message: "Tous ses messages seront définitivement supprimés.",
      title: "Supprimer cette discussion?",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await ApiService.deleteMAIConversation(conversationId);
      const list = await loadConversations();
      if (activeConversationId === conversationId) {
        const next = list[0]?.id || null;
        setPendingTool(null);
        await loadHistory(next);
      }
      haptics.medium();
      NotificationService.showInAppToast(
        "Discussion supprimée",
        "La conversation a été supprimée.",
        "info"
      );
    } catch (err: any) {
      haptics.error();
      NotificationService.showInAppToast(
        "Suppression",
        err?.message || "Impossible de supprimer la discussion.",
        "error"
      );
    }
  };

  const handleDuplicateConversation = async (conversationId: string) => {
    setConvItemMenuId(null);
    try {
      const res = await ApiService.duplicateMAIConversation(conversationId);
      await loadConversations();
      if (res?.conversation_id) {
        await loadHistory(res.conversation_id);
        setActiveConversationId(res.conversation_id);
      }
      haptics.success();
      NotificationService.showInAppToast(
        "Discussion dupliquée",
        "La copie est prête dans la liste.",
        "success"
      );
    } catch (err: any) {
      haptics.error();
      NotificationService.showInAppToast(
        "Duplication",
        err?.message || "Impossible de dupliquer la discussion.",
        "error"
      );
    }
  };

  const fetchFullConversation = async (conversationId: string) => {
    const res = await ApiService.getMAIHistory(conversationId, 1000);
    const summary = conversations.find((c) => c.id === conversationId);
    return {
      conv: {
        created_at: summary?.created_at,
        id: conversationId,
        title: summary?.title || "Discussion mAI",
        updated_at: summary?.updated_at,
      },
      messages: (res.messages || []).map((m) => ({
        content: m.content,
        created_at: m.created_at,
        role: m.role,
        tool_calls: Array.isArray(m.tool_calls) ? m.tool_calls : [],
      })),
    };
  };

  const handleExportConversation = async (
    conversationId: string,
    format: "md" | "json"
  ) => {
    setConvItemMenuId(null);
    try {
      const { conv, messages: msgs } =
        await fetchFullConversation(conversationId);
      const slug = maiExportSlug(conv.title);
      if (format === "md") {
        downloadTextFile(
          `${slug}.md`,
          buildMAIConversationMarkdown(conv, msgs),
          "text/markdown;charset=utf-8"
        );
      } else {
        downloadTextFile(
          `${slug}.json`,
          buildMAIConversationJSON(conv, msgs),
          "application/json;charset=utf-8"
        );
      }
      haptics.success();
      NotificationService.showInAppToast(
        "Export",
        `Discussion exportée en ${format.toUpperCase()}.`,
        "success"
      );
    } catch (err: any) {
      haptics.error();
      NotificationService.showInAppToast(
        "Export",
        err?.message || "L'export a échoué.",
        "error"
      );
    }
  };

  const handleCopyConversation = async (conversationId: string) => {
    setConvItemMenuId(null);
    try {
      const { conv, messages: msgs } =
        await fetchFullConversation(conversationId);
      await navigator.clipboard.writeText(
        buildMAIConversationMarkdown(conv, msgs)
      );
      haptics.success();
      NotificationService.showInAppToast(
        "Copié",
        "La discussion a été copiée dans le presse-papiers.",
        "success"
      );
    } catch (err: any) {
      NotificationService.showInAppToast(
        "Copie",
        err?.message || "Impossible de copier la discussion.",
        "error"
      );
    }
  };

  const handleCopyConversationAsJson = async (conversationId: string) => {
    setConvItemMenuId(null);
    try {
      const { conv, messages: msgs } =
        await fetchFullConversation(conversationId);
      await navigator.clipboard.writeText(buildMAIConversationJSON(conv, msgs));
      haptics.success();
      NotificationService.showInAppToast(
        "Copié",
        "JSON de la discussion copié.",
        "success"
      );
    } catch (err: any) {
      NotificationService.showInAppToast(
        "Copie",
        err?.message || "Impossible de copier la discussion.",
        "error"
      );
    }
  };

  return {
    activeConversationId,
    cancelRenameRef,
    confirmDialog,
    conversations,
    conversationsLoading,
    convItemMenuId,
    handleCopyConversation,
    handleCopyConversationAsJson,
    handleDeleteConversation,
    handleDuplicateConversation,
    handleExportConversation,
    handleNewConversation,
    handleRenameConversation,
    handleSelectConversation,
    loadConversations,
    renameDraft,
    renamingId,
    setActiveConversationId,
    setConvItemMenuId,
    setRenameDraft,
    setRenamingId,
    setSidebarOpen,
    sidebarOpen,
  };
}
