/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — mAI STUDIO & CHAT (src/pages/MAIStudioPage.tsx)
 * AI Multi-Model Hub, Copy/Edit Prompt, Model Selector, @ and / Command Support
 * ============================================================================
 */

import {
  CheckIcon as Check,
  CopyIcon as Copy,
  Edit2Icon as Edit2,
  Loader2Icon as Loader2,
  MenuIcon as Menu,
  RefreshCwIcon as RefreshCw,
  SendIcon as Send,
  Share2Icon as Share2,
  ShieldAlertIcon as ShieldAlert,
  ShieldCheckIcon as ShieldCheck,
  SparklesIcon as Sparkles,
  SquarePenIcon as SquarePen,
  XCircleIcon as XCircle,
} from "@mdevs/icons";
import { motion } from "framer-motion";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { ArrowUpIcon, StopIcon } from "@/components/chat/icons";
import { VoiceRecorderButton } from "@/components/chat/input/voice-recorder-button";
import { ModelSelectorCompact } from "@/components/chat/model-selector-compact";
import {
  computeMessageGroupPosition,
  MessageBubbleTail,
  shouldShowMessageTail,
} from "@/components/common/message-bubble";
import { useConfirmDialog } from "@/components/vibe/common/ConfirmDialog";
import { RichContent } from "@/components/vibe/common/RichContent";
import { ShareToDMModal } from "@/components/vibe/common/ShareToDMModal";
import { ToolAutocomplete } from "@/components/vibe/layout/ToolAutocomplete";
import { MaiReasoning } from "@/components/vibe/mai/MaiReasoning";
import { MaiToolChips } from "@/components/vibe/mai/MaiToolChips";
import { chatModels, DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { formatUserFacingAiError } from "@/lib/ai/server-error-message";
import {
  buildMAIConversationJSON,
  buildMAIConversationMarkdown,
  maiExportSlug,
} from "@/lib/vibe/algorithms";
import { useAuth } from "@/lib/vibe/context/AuthContext";
import { useTheme } from "@/lib/vibe/context/ThemeContext";
import type { MAITool } from "@/lib/vibe/data/maiTools";
import { useMotionPrefs } from "@/lib/vibe/hooks/useMotionPrefs";
import { ApiService } from "@/lib/vibe/services/api";
import { haptics } from "@/lib/vibe/services/haptics";
import { downloadTextFile } from "@/lib/vibe/services/mediaActions";
import { NotificationService } from "@/lib/vibe/services/notificationService";
import type {
  MAIConversationSummary,
  MaiToolCall,
} from "@/lib/vibe/types/vibe";
import { useLocation } from "../router";

import {
  type ChatMessage,
  MAIStudioConversationList,
} from "./MAIStudioSidebar";

export const MAIStudioPage: React.FC = () => {
  const { user, refreshQuotas } = useAuth();
  const { resolvedTheme } = useTheme();
  const { animationsEnabled } = useMotionPrefs();
  const location = useLocation();
  const isCreatingConvRef = useRef(false);
  const lastHandledNewRef = useRef<string | null>(null);
  const [selectedModel, setSelectedModel] =
    useState<string>(DEFAULT_CHAT_MODEL);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [promptInput, setPromptInput] = useState("");
  const [isExecuting, setIsExecuting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [shareMessageText, setShareMessageText] = useState<string | null>(null);
  // Approbation des outils sensibles: l'IA doit demander l'accord de
  // l'utilisateur, sauf si l'auto-approbation a été activée en paramètre.
  const [pendingTool, setPendingTool] = useState<{
    name: string;
    args: any;
  } | null>(null);
  const [autoApprove, setAutoApprove] = useState<boolean>(false);
  const [isApproving, setIsApproving] = useState(false);

  // Multi-conversations mAI (liste latérale, renommage, duplication, export)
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
  // Échap démonte le champ : le blur qui suit ne doit pas enregistrer le titre.
  const cancelRenameRef = useRef(false);
  const [convItemMenuId, setConvItemMenuId] = useState<string | null>(null);
  const { confirm, confirmDialog } = useConfirmDialog();

  // Autocomplete state
  const [autocompleteTrigger, setAutocompleteTrigger] = useState<
    "/" | "@" | null
  >(null);
  const [autocompleteQuery, setAutocompleteQuery] = useState("");

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    // Préremplissage depuis un lien externe (?prefill=…) — ex. bouton mAI de la page Statistiques
    try {
      const prefill = new URLSearchParams(window.location.search).get(
        "prefill"
      );
      if (prefill?.trim()) {
        setPromptInput(prefill.trim());
        // Nettoie l'URL pour éviter le renvoi du prompt au rafraîchissement
        window.history.replaceState({}, "", window.location.pathname);
      }
    } catch {}
    // Préférence partagée de l'hôte d'abord, ancien réglage Vibe ensuite.
    Promise.allSettled([
      fetch(
        `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/user/preferences`
      ).then((response) => (response.ok ? response.json() : null)),
      ApiService.getSettings(),
    ]).then(([preference, settings]) => {
      const host =
        preference.status === "fulfilled"
          ? (preference.value?.defaultChatModel as string | null | undefined)
          : null;
      const saved =
        host ??
        (settings.status === "fulfilled"
          ? (settings.value as any)?.settings?.mai_default_model
          : null);
      if (
        saved &&
        saved !== "openrouter/free" &&
        !String(saved).startsWith("openrouter/")
      ) {
        setSelectedModel(String(saved));
      }
    });
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Multi-conversations: liste + chargement de l'historique persisté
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

  const loadHistory = useCallback(async (conversationId?: string | null) => {
    try {
      const res = await ApiService.getMAIHistory(conversationId || undefined);
      setActiveConversationId(res.conversation_id || null);
      setMessages(
        (res.messages || []).map((m) => ({
          content: m.content,
          id: m.id,
          reasoning: m.reasoning || "",
          sender: m.role === "assistant" ? ("mai" as const) : ("user" as const),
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
  }, []);

  // Démarrer une nouvelle conversation mAI (vide l'historique actif)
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
  }, [loadConversations]);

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
        // Aucune conversation existante: l'historique vient d'en créer une
        if (list.length === 0) await loadConversations();
      }
      setConversationsLoading(false);
    })();
  }, [handleNewConversation, loadConversations, loadHistory]);

  // Détection d'un clic sur mAI depuis la barre latérale quand on est déjà sur la page
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const newParam = params.get("new");
    if (newParam && newParam !== lastHandledNewRef.current) {
      lastHandledNewRef.current = newParam;
      handleNewConversation();
    }
  }, [location.search, handleNewConversation]);

  // Événement personnalisé émis par la Sidebar pour garantir une nouvelle discussion au clic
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

  /** Renomme une conversation (Entrée / perte de focus valident, Échap annule). */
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

  /** Supprime une conversation (messages en cascade) + bascule sur la suivante. */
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

  /** Duplique une conversation (messages copiés) puis l'ouvre. */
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

  /** Charge l'intégralité d'une conversation (pour export / copie). */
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

  /** Export fichier Markdown / JSON d'une conversation. */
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

  /** Copie la conversation entière (Markdown) dans le presse-papiers. */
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

  // Charger le réglage d'auto-approbation des outils mAI
  useEffect(() => {
    ApiService.getSettings()
      .then((res) =>
        setAutoApprove(Boolean(res?.settings?.mai_auto_approve_tools))
      )
      .catch(() => {});
  }, []);

  const toggleAutoApprove = async () => {
    const next = !autoApprove;
    setAutoApprove(next);
    try {
      await ApiService.updateSettings({ mai_auto_approve_tools: next });
    } catch {
      setAutoApprove(!next);
    }
  };

  const handleSelectModel = (modelId: string) => {
    setSelectedModel(modelId);
    void fetch(
      `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/user/preferences`,
      {
        body: JSON.stringify({ defaultChatModel: modelId }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      }
    ).catch(() => {});
    ApiService.updateSettings({ mai_default_model: modelId }).catch(() => {});
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const text = e.target.value;
    setPromptInput(text);

    const cursor = e.target.selectionStart || text.length;
    const textBeforeCursor = text.slice(0, cursor);
    const lastWord = textBeforeCursor.split(/\s+/).pop() || "";

    if (lastWord.startsWith("/") || lastWord.startsWith("@")) {
      setAutocompleteTrigger(lastWord[0] as "/" | "@");
      setAutocompleteQuery(lastWord);
    } else {
      setAutocompleteTrigger(null);
      setAutocompleteQuery("");
    }
  };

  const handleStopRequest = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsExecuting(false);
  }, []);

  const handleSelectTool = (tool: MAITool) => {
    const tag =
      autocompleteTrigger === "/" ? tool.slashCommand : tool.mentionTag;
    const words = promptInput.split(/\s+/);
    words.pop();
    const newPrefix = words.length > 0 ? `${words.join(" ")} ` : "";
    const updated = `${newPrefix}${tag} `;

    setPromptInput(updated);
    setAutocompleteTrigger(null);
    setAutocompleteQuery("");
    inputRef.current?.focus();
  };

  const handleSendPrompt = async (textToSend?: string) => {
    const query = (textToSend || promptInput).trim();
    if (!query || isExecuting) return;

    const userMsg: ChatMessage = {
      content: query,
      id: Date.now().toString(),
      sender: "user",
      time: new Date().toLocaleTimeString("fr-FR", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setPromptInput("");
    setAutocompleteTrigger(null);
    setIsExecuting(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await ApiService.chatMAI(
        query,
        undefined,
        selectedModel,
        undefined,
        activeConversationId || undefined,
        controller.signal
      );
      // Outils utilisés (persistés côté serveur) — repli local pour les anciens formats
      const toolCalls: MaiToolCall[] = res.toolCalls?.length
        ? res.toolCalls
        : res.toolExecuted
          ? [
              {
                args: {},
                at: new Date().toISOString(),
                id: `local-${Date.now()}`,
                name: res.toolExecuted.name,
                result: res.toolExecuted.result,
                status:
                  res.toolExecuted.result?.success === false
                    ? "error"
                    : "executed",
              },
            ]
          : res.requiresApproval && res.pendingTool
            ? [
                {
                  args: res.pendingTool.args,
                  at: new Date().toISOString(),
                  id: `local-${Date.now()}`,
                  name: res.pendingTool.name,
                  status: "pending_approval",
                },
              ]
            : [];
      const maiMsg: ChatMessage = {
        content: res.reply,
        id: (Date.now() + 1).toString(),
        modelUsed: res.modelUsed || selectedModel,
        reasoning: res.reasoning || "",
        requiresApproval: Boolean(res.requiresApproval),
        sender: "mai",
        serverId: res.assistant_message_id || undefined,
        time: new Date().toLocaleTimeString("fr-FR", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        toolCalls,
        toolExecuted: res.toolExecuted,
      };
      setMessages((prev) => [...prev, maiMsg]);
      if (res.requiresApproval && res.pendingTool) {
        setPendingTool(res.pendingTool);
      }
      if (res.conversation_id && res.conversation_id !== activeConversationId) {
        setActiveConversationId(res.conversation_id);
      }
      // Titre automatique (premier message) + ordre de la liste
      loadConversations();
      refreshQuotas();
    } catch (err: any) {
      if (err?.name === "AbortError") {
        return;
      }
      const errorMsg: ChatMessage = {
        content: formatUserFacingAiError(err),
        id: (Date.now() + 1).toString(),
        sender: "mai",
        time: new Date().toLocaleTimeString("fr-FR", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      abortControllerRef.current = null;
      setIsExecuting(false);
    }
  };

  const handleApproveTool = async (approved: boolean) => {
    if (!pendingTool || isApproving) return;
    setIsApproving(true);
    const tool = pendingTool;
    setPendingTool(null);

    const pushMaiMsg = (
      content: string,
      toolExecuted?: any,
      toolCalls?: MaiToolCall[]
    ) => {
      setMessages((prev) => [
        ...prev,
        {
          content,
          id: (Date.now() + 2).toString(),
          modelUsed: selectedModel,
          sender: "mai",
          time: new Date().toLocaleTimeString("fr-FR", {
            hour: "2-digit",
            minute: "2-digit",
          }),
          toolCalls,
          toolExecuted,
        },
      ]);
    };

    if (!approved) {
      // Refus persisté côté serveur (flux d'approbation conservé dans l'historique)
      try {
        const res = await ApiService.refuseMAITool(
          tool.name,
          tool.args,
          activeConversationId || undefined
        );
        pushMaiMsg(res.reply, undefined, res.toolCalls);
      } catch {
        pushMaiMsg(
          ` Très bien, je n'exécute pas l'outil « ${tool.name}». Dites-moi si je peux faire autre chose pour vous.`
        );
      }
      setIsApproving(false);
      return;
    }

    try {
      const res = await ApiService.executeMAITool(
        tool.name,
        tool.args,
        selectedModel,
        true,
        activeConversationId || undefined
      );
      pushMaiMsg(res.reply, res.toolExecuted, res.toolCalls);
      refreshQuotas();
    } catch (err: any) {
      pushMaiMsg(formatUserFacingAiError(err));
    } finally {
      setIsApproving(false);
    }
  };

  const handleCopyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleEditPrompt = (text: string) => {
    setPromptInput(text);
    inputRef.current?.focus();
  };

  const handlePublishAsPost = (content: string, imageUrl?: string) => {
    // Préremplit le composer Vibe — l'utilisateur valide la publication lui-même
    window.dispatchEvent(
      new CustomEvent("vibe:open_composer", { detail: { content, imageUrl } })
    );
  };

  /** Regénère la dernière réponse mAI (remplace la bulle, sans rejouer le prompt côté client). */
  const handleRegenerate = async () => {
    if (isRegenerating || isExecuting) return;
    setIsRegenerating(true);
    try {
      const res = await ApiService.regenerateMAI({
        conversationId: activeConversationId || undefined,
        model: selectedModel,
      });
      setMessages((prev) => {
        const next = [...prev];
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i].sender === "mai") {
            next[i] = {
              ...next[i],
              content: res.reply,
              modelUsed: res.modelUsed || next[i].modelUsed,
              reasoning: res.reasoning || "",
              toolCalls: [],
              toolExecuted: null,
            };
            break;
          }
        }
        return next;
      });
      haptics.success();
      refreshQuotas();
    } catch (err: any) {
      haptics.error();
      NotificationService.showInAppToast(
        "Régénération",
        formatUserFacingAiError(err),
        "error"
      );
    } finally {
      setIsRegenerating(false);
    }
  };

  // Liste des conversations mAI (sidebar desktop + tiroir mobile)
  const conversationList = (
    <MAIStudioConversationList
      activeConversationId={activeConversationId}
      cancelRenameRef={cancelRenameRef}
      conversations={conversations}
      conversationsLoading={conversationsLoading}
      convItemMenuId={convItemMenuId}
      handleCopyConversation={handleCopyConversation}
      handleCopyConversationAsJson={handleCopyConversationAsJson}
      handleDeleteConversation={handleDeleteConversation}
      handleDuplicateConversation={handleDuplicateConversation}
      handleExportConversation={handleExportConversation}
      handleNewConversation={handleNewConversation}
      handleRenameConversation={handleRenameConversation}
      handleSelectConversation={handleSelectConversation}
      renameDraft={renameDraft}
      renamingId={renamingId}
      setConvItemMenuId={setConvItemMenuId}
      setRenameDraft={setRenameDraft}
      setRenamingId={setRenamingId}
    />
  );

  return (
    <>
      <div
        className="dark flex-1 h-screen border-r border-zinc-800 bg-black flex select-none"
        data-app-update-blocked={isExecuting || isRegenerating || isApproving}
        style={{ height: "calc(100dvh - var(--vibe-kb-offset, 0px))" }}
      >
        {/* Sidebar desktop: multi-conversations mAI */}
        <aside className="hidden md:flex w-64 lg:w-72 shrink-0 flex-col border-r border-zinc-800">
          {conversationList}
        </aside>

        <div className="flex-1 min-w-0 flex flex-col">
          {/* Top Header */}
          <header className="sticky top-0 z-20 backdrop-blur-md bg-black/80 border-b border-zinc-800 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                className="p-2 -ml-1 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors md:hidden"
                onClick={() => setSidebarOpen(true)}
                title="Discussions mAI"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="w-10 h-10 rounded-2xl bg-white text-black flex items-center justify-center font-black">
                <Sparkles className="w-5 h-5 text-black" />
              </div>
              <div>
                <h1 className="text-base font-bold text-white tracking-tight">
                  <span>mAI</span>
                </h1>
                <p className="text-xs text-zinc-400 truncate max-w-[40vw]">
                  {conversations.find((c) => c.id === activeConversationId)
                    ?.title || "Assistant IA unifié & modèles intelligents"}
                </p>
              </div>
            </div>

            {/* Model Selector Bar */}
            <div className="flex items-center gap-2">
              <ModelSelectorCompact
                fallbackModels={chatModels}
                onModelChange={handleSelectModel}
                popoverClassName={resolvedTheme}
                selectedModelId={selectedModel}
                side="bottom"
                source="chat"
                triggerClassName="h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-primary)] hover:bg-[var(--chat-hover)] vibe-dark:border-zinc-800 vibe-dark:bg-zinc-900/90 vibe-dark:text-zinc-200 vibe-dark:hover:bg-zinc-800 vibe-dark:hover:text-white px-3"
                variant="compact"
              />

              <button
                className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors"
                onClick={handleNewConversation}
                title="Nouvelle discussion mAI"
              >
                <SquarePen className="w-4 h-4" />
              </button>

              <button
                className={`p-2 rounded-full transition-colors ${
                  autoApprove
                    ? "text-amber-400 bg-amber-400/10"
                    : "text-zinc-400 hover:text-white hover:bg-zinc-900"
                }`}
                onClick={toggleAutoApprove}
                title={
                  autoApprove
                    ? "Auto-approbation des outils mAI activée"
                    : "Approbation manuelle des outils mAI"
                }
              >
                {autoApprove ? (
                  <ShieldAlert className="w-4 h-4" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
              </button>
            </div>
          </header>

          {/* Bannière utilisateur (affichée uniquement avant le début de la conversation) */}
          {messages.length === 0 && (
            <div className="mx-4 mt-3 p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-zinc-900 via-zinc-900/80 to-zinc-950 border border-zinc-800 shadow-xl flex items-center justify-between gap-4 animate-fadeIn">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-white text-black flex items-center justify-center font-black shrink-0 shadow-md">
                  <Sparkles className="w-5 h-5 text-black" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-white tracking-tight truncate">
                    Bienvenue,{" "}
                    <span className="text-white font-black">
                      @{user?.username || "utilisateur"}
                    </span>{" "}
                    !
                  </h2>
                  <p className="text-xs text-zinc-400 truncate">
                    Assistant mAI — Posez vos questions ou utilisez les
                    commandes @ et /.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Chat Messages Log */}
          <div className="flex-1 min-h-0 p-4 space-y-4 overflow-y-auto">
            {messages.length === 0 && (
              <motion.div
                animate={{ opacity: 1, y: 0 }}
                className="h-full flex flex-col items-center justify-center text-center p-8 text-zinc-500 space-y-2"
                initial={animationsEnabled ? { opacity: 0, y: 10 } : false}
                transition={{ duration: 0.25 }}
              >
                <div className="flex size-12 items-center justify-center rounded-2xl bg-zinc-900 border border-zinc-800 text-zinc-200 mb-1">
                  <Sparkles className="w-6 h-6" />
                </div>
                <p className="text-base font-medium text-zinc-200">
                  Comment puis-je vous aider aujourd&apos;hui ?
                </p>
                <p className="text-xs text-zinc-400 max-w-sm">
                  Posez une question, ou tapez{" "}
                  <span className="font-mono text-zinc-300">/image</span> pour
                  créer un visuel,{" "}
                  <span className="font-mono text-zinc-300">/search</span> pour
                  chercher sur le web.
                </p>
              </motion.div>
            )}
            {(() => {
              const groupable = messages.map((item) => ({
                authorKey: item.sender,
              }));
              return messages.map((m, idx) => {
                const isMe = m.sender === "user";
                const isCopied = copiedId === m.id;
                const groupPosition = computeMessageGroupPosition(
                  groupable,
                  idx
                );
                const showTail = shouldShowMessageTail(groupPosition);
                const imageUrl =
                  m.toolCalls?.find((tc) => tc.result?.result?.imageUrl)?.result
                    ?.result?.imageUrl ||
                  m.toolExecuted?.result?.result?.imageUrl ||
                  null;

                return (
                  <div
                    className={`flex flex-col ${isMe ? "items-end" : "items-start"} ${
                      showTail ? "mb-2" : "mb-0.5"
                    } group ${
                      animationsEnabled
                        ? isMe
                          ? "animate-[fade-up_0.25s_cubic-bezier(0.22,1,0.36,1)]"
                          : "message-fade-in"
                        : ""
                    }`}
                    key={m.id}
                  >
                    <div
                      className={`max-w-[85%] rounded-[22px] px-4 py-3 text-xs sm:text-sm leading-relaxed relative ${
                        isMe
                          ? "vibe-msg-grouped-me bg-[var(--bubble-outgoing)] text-[var(--bubble-outgoing-foreground)] font-medium shadow-sm"
                          : "vibe-msg-grouped-partner bg-zinc-800 text-zinc-100"
                      }`}
                      data-group={groupPosition}
                    >
                      {showTail && (
                        <MessageBubbleTail
                          color={isMe ? "var(--bubble-outgoing)" : "#27272a"}
                          direction={isMe ? "outgoing" : "incoming"}
                        />
                      )}
                      <div className="relative z-[1]">
                        {!isMe && (
                          <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-zinc-700/80 text-[11px] font-mono text-zinc-300">
                            <span className="flex items-center gap-1 font-bold text-white">
                              <Sparkles className="w-3 h-3" />
                              mAI
                            </span>
                            <span>{m.time}</span>
                          </div>
                        )}

                        <MaiReasoning
                          defaultOpen={!isMe && idx === messages.length - 1}
                          text={m.reasoning}
                        />

                        <div className="leading-relaxed space-y-2">
                          <RichContent
                            className="leading-relaxed"
                            content={m.content}
                          />
                        </div>

                        {/* Outils utilisés par mAI (chips persistantes, rechargées de l'historique) */}
                        <MaiToolChips
                          className="mt-2.5"
                          toolCalls={m.toolCalls}
                        />

                        {/* Panneau d'approbation utilisateur pour les outils sensibles */}
                        {m.requiresApproval && pendingTool && (
                          <div className="mt-3 p-3 rounded-2xl bg-zinc-900 border border-amber-500/40 space-y-2">
                            <p className="text-[11px] font-mono text-amber-300 uppercase tracking-wide">
                              Outil sensible: {pendingTool.name}
                            </p>
                            <pre className="text-[10px] text-zinc-400 whitespace-pre-wrap break-all max-h-24 overflow-y-auto">
                              {JSON.stringify(pendingTool.args, null, 2)}
                            </pre>
                            <div className="flex items-center gap-2">
                              <button
                                className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-zinc-200 transition-colors disabled:opacity-50"
                                disabled={isApproving}
                                onClick={() => handleApproveTool(true)}
                              >
                                {isApproving ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                )}
                                Approuver
                              </button>
                              <button
                                className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold hover:bg-zinc-700 transition-colors disabled:opacity-50"
                                disabled={isApproving}
                                onClick={() => handleApproveTool(false)}
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Refuser
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Rich Tool Execution Display */}
                        {imageUrl && (
                          <div className="mt-3 rounded-2xl overflow-hidden border border-zinc-700">
                            <img
                              alt="Génération mAI"
                              className="w-full max-h-96 object-cover"
                              src={imageUrl}
                            />
                          </div>
                        )}

                        {/* Interactive Message Actions (Copy / Edit / Share) */}
                        <div
                          className={`flex flex-wrap items-center gap-x-2 gap-y-1.5 pt-2.5 mt-2 border-t text-[11px] font-mono ${isMe ? "border-white/20 text-white/85 justify-end" : "border-zinc-700/80 text-zinc-300 justify-between"}`}
                        >
                          <div className="flex items-center gap-2">
                            <button
                              className={`flex items-center gap-1 transition-colors p-1 rounded-md ${isMe ? "hover:text-white" : "hover:text-white"}`}
                              onClick={() => handleCopyText(m.id, m.content)}
                              title="Copier le texte"
                              type="button"
                            >
                              {isCopied ? (
                                <Check className="w-3.5 h-3.5 text-green-300" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{isCopied ? "Copié!" : "Copier"}</span>
                            </button>

                            <button
                              className="flex items-center gap-1 transition-colors p-1 rounded-md hover:text-white"
                              onClick={() => setShareMessageText(m.content)}
                              title="Partager par message Vibe"
                              type="button"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>Partager</span>
                            </button>

                            {isMe && (
                              <button
                                className="flex items-center gap-1 hover:text-white transition-colors p-1 rounded-md"
                                onClick={() => handleEditPrompt(m.content)}
                                title="Modifier le prompt"
                                type="button"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                                <span>Modifier</span>
                              </button>
                            )}
                          </div>

                          {!isMe && (
                            <div className="flex items-center gap-2">
                              {idx === messages.length - 1 &&
                                !m.toolExecuted &&
                                !(m.toolCalls && m.toolCalls.length > 0) && (
                                  <button
                                    className="flex items-center gap-1 text-zinc-300 hover:text-white transition-colors p-1 disabled:opacity-40"
                                    disabled={
                                      isRegenerating ||
                                      isExecuting ||
                                      Boolean(m.requiresApproval)
                                    }
                                    onClick={handleRegenerate}
                                    title="Regénérer la réponse"
                                    type="button"
                                  >
                                    {isRegenerating ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <RefreshCw className="w-3.5 h-3.5" />
                                    )}
                                    <span>Regénérer</span>
                                  </button>
                                )}
                              <button
                                className="flex items-center gap-1 text-zinc-300 hover:text-white transition-colors p-1"
                                onClick={() =>
                                  handlePublishAsPost(
                                    m.content,
                                    imageUrl || undefined
                                  )
                                }
                                title="Publier sur Vibe"
                                type="button"
                              >
                                <Share2 className="w-3.5 h-3.5" />
                                <span>Publier sur Vibe</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {isMe && showTail && (
                      <span className="text-[10px] text-zinc-500 px-2 mt-1 font-mono">
                        {m.time}
                      </span>
                    )}
                  </div>
                );
              });
            })()}

            {isExecuting && (
              <div className="flex items-center gap-3 p-1">
                <div className="flex size-7 items-center justify-center rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300 shrink-0">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
                <Shimmer
                  as="span"
                  className="text-[13px] font-medium text-zinc-300"
                  duration={1}
                >
                  Réflexion
                </Shimmer>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Floating Prompt Input Form with @ and / autocomplete */}
          <div className="p-3 sm:p-4 border-t border-zinc-800 bg-zinc-950 sticky bottom-0 z-20">
            <form
              className="relative flex flex-col gap-1.5 rounded-[22px] border border-zinc-800 bg-zinc-900/95 px-3.5 py-2.5 shadow-sm transition-[border-color,box-shadow] focus-within:border-zinc-600 focus-within:ring-2 focus-within:ring-zinc-500/20"
              onSubmit={(e) => {
                e.preventDefault();
                handleSendPrompt();
              }}
            >
              {autocompleteTrigger && (
                <ToolAutocomplete
                  onClose={() => setAutocompleteTrigger(null)}
                  onSelect={handleSelectTool}
                  query={autocompleteQuery}
                  trigger={autocompleteTrigger}
                />
              )}

              <textarea
                aria-label="Message à mAI"
                className="max-h-40 min-h-[44px] w-full resize-none bg-transparent py-1 text-xs sm:text-sm text-white placeholder-zinc-500 focus:outline-none"
                onChange={handleInputChange}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    handleSendPrompt();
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
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-black transition-all hover:opacity-85 active:scale-95 shrink-0"
                    onClick={handleStopRequest}
                    title="Arrêter la génération"
                    type="button"
                  >
                    <StopIcon size={14} />
                  </button>
                ) : (
                  <button
                    aria-label="Envoyer le message"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 disabled:opacity-40 transition-all active:scale-95 shrink-0"
                    disabled={!promptInput.trim()}
                    title="Envoyer"
                    type="submit"
                  >
                    <ArrowUpIcon size={16} />
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      </div>

      {/* Tiroir mobile: liste des conversations mAI */}
      {sidebarOpen && (
        <div className="md:hidden fixed inset-0 z-[70]">
          <div
            className="absolute inset-0 bg-black/70 backdrop-blur-sm animate-fadeIn"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-black border-r border-zinc-800 flex flex-col shadow-2xl animate-fadeIn">
            {conversationList}
          </aside>
        </div>
      )}

      {/* Partage d'un message mAI par message Vibe */}
      {shareMessageText !== null && (
        <ShareToDMModal
          initialMessage={shareMessageText}
          isOpen={shareMessageText !== null}
          onClose={() => setShareMessageText(null)}
        />
      )}

      {confirmDialog}
    </>
  );
};
