/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — mAI DRAWER (src/components/layout/MAIDrawer.tsx)
 * Retractable slide-over AI assistant with tools, @ and / support
 * ============================================================================
 */

import {
  ChevronDownIcon as ChevronDown,
  FileTextIcon as FileText,
  Loader2Icon as Loader2,
  MessagesSquareIcon as MessagesSquare,
  RefreshCwIcon as RefreshCw,
  SearchIcon as Search,
  SparklesIcon as Sparkles,
  SquarePenIcon as SquarePen,
  XIcon as X,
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
import { RichContent } from "@/components/vibe/common/RichContent";
import { makeExcerpt } from "@/components/vibe/common/richTextUtils";
import { ShareToDMModal } from "@/components/vibe/common/ShareToDMModal";
import { ToolAutocomplete } from "@/components/vibe/layout/ToolAutocomplete";
import { MaiReasoning } from "@/components/vibe/mai/MaiReasoning";
import { MaiToolChips } from "@/components/vibe/mai/MaiToolChips";
import { chatModels, DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { formatUserFacingAiError } from "@/lib/ai/server-error-message";
import { useAuth } from "@/lib/vibe/context/AuthContext";
import type { MAITool } from "@/lib/vibe/data/maiTools";
import { useAvailableMAITools } from "@/lib/vibe/hooks/useAvailableMAITools";
import { useMotionPrefs } from "@/lib/vibe/hooks/useMotionPrefs";
import { ApiService } from "@/lib/vibe/services/api";
import { haptics } from "@/lib/vibe/services/haptics";
import { NotificationService } from "@/lib/vibe/services/notificationService";
import type {
  MAIConversationSummary,
  MaiToolCall,
  Post,
} from "@/lib/vibe/types/vibe";

interface MAIDrawerProps {
  /** Post pré-attaché (bouton « Mentionner dans mAI» depuis une publication). */
  attachedPostId?: string | null;
  isOpen: boolean;
  onClearAttachedPost?: () => void;
  onClose: () => void;
  onPostCreated?: () => void;
}

interface AttachedPostInfo {
  excerpt: string;
  id: string;
  username: string;
}

interface MessageItem {
  attachment?: AttachedPostInfo;
  content: string;
  id: string;
  /** Réflexion persistée du fournisseur. */
  reasoning?: string;
  sender: "user" | "assistant";
  /** Id serveur du message persisté (mai_messages.id). */
  serverId?: string;
  timestamp: string;
  /** Outils utilisés par l'IA (chips persistantes). */
  toolCalls?: MaiToolCall[];
  toolResult?: any;
}

const generateMessageId = () =>
  `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const formatCurrentTime = () =>
  new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export const MAIDrawer: React.FC<MAIDrawerProps> = ({
  isOpen,
  onClose,
  onPostCreated,
  attachedPostId,
  onClearAttachedPost,
}) => {
  const { user, refreshQuotas } = useAuth();
  const { animationsEnabled } = useMotionPrefs();
  const availableTools = useAvailableMAITools();
  const [selectedModel, setSelectedModel] =
    useState<string>(DEFAULT_CHAT_MODEL);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  // Approbation d'outil sensible (même flux que mAI Studio)
  const [pendingTool, setPendingTool] = useState<{
    name: string;
    args: any;
  } | null>(null);
  const [isApproving, setIsApproving] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [shareMessageText, setShareMessageText] = useState<string | null>(null);
  // Publication mentionnée jointe à la conversation
  const [attachedPost, setAttachedPost] = useState<AttachedPostInfo | null>(
    null
  );
  // Sélecteur de posts (« Mentionner un post»)
  const [showPostPicker, setShowPostPicker] = useState(false);
  const [postPickerQuery, setPostPickerQuery] = useState("");
  const [postPickerResults, setPostPickerResults] = useState<Post[]>([]);
  const [postPickerLoading, setPostPickerLoading] = useState(false);
  // Multi-conversations: sélecteur compact (titre actif + menu des dernières)
  const [conversations, setConversations] = useState<MAIConversationSummary[]>(
    []
  );
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(null);
  const [convMenuOpen, setConvMenuOpen] = useState(false);

  // Mémoïsé: l'effet qui charge l'historique à l'ouverture du panneau liste
  // cette fonction en dépendance (elle ne doit pas changer d'identité).
  const refreshDrawerConversations = useCallback(() => {
    ApiService.getMAIConversations()
      .then((res) => setConversations(res.conversations || []))
      .catch(() => {});
  }, []);

  /** Charge une conversation du sélecteur (messages + outils persistés). */
  const loadDrawerHistory = async (conversationId?: string | null) => {
    try {
      const res = await ApiService.getMAIHistory(conversationId || undefined);
      setActiveConversationId(res.conversation_id || null);
      setMessages(
        (res.messages || []).map((m) => ({
          content: m.content,
          id: m.id,
          reasoning: m.reasoning || "",
          sender: (m.role === "assistant"
            ? "assistant"
            : "user") as MessageItem["sender"],
          serverId: m.id,
          timestamp: new Date(m.created_at).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
          toolCalls: Array.isArray(m.tool_calls) ? m.tool_calls : [],
        }))
      );
      setPendingTool(null);
    } catch {}
  };

  const handleSelectDrawerConversation = (conversationId: string) => {
    setConvMenuOpen(false);
    setPendingTool(null);
    setActiveConversationId(conversationId);
    loadDrawerHistory(conversationId);
  };

  const handleNewDrawerConversation = async () => {
    setConvMenuOpen(false);
    try {
      const res = await ApiService.newMAIConversation();
      if (res?.conversation_id) setActiveConversationId(res.conversation_id);
      setMessages([]);
      setPendingTool(null);
      refreshDrawerConversations();
      inputRef.current?.focus();
    } catch {}
  };

  /** Regénère la dernière réponse mAI (remplace la bulle, contexte du post joint conservé). */
  const handleRegenerate = async () => {
    if (isRegenerating || isLoading) return;
    setIsRegenerating(true);
    try {
      const res = await ApiService.regenerateMAI({
        conversationId: activeConversationId || undefined,
        model: selectedModel,
        postId: attachedPost?.id,
      });
      setMessages((prev) => {
        const next = [...prev];
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i].sender === "assistant") {
            next[i] = {
              ...next[i],
              content: res.reply,
              reasoning: res.reasoning || "",
              toolCalls: [],
              toolResult: null,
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

  useEffect(() => {
    // La préférence de l'hôte (`defaultChatModel`) prime: elle est commune à
    // Chat et Agent. `mai_default_model` reste lu pour les comptes qui
    // avaient choisi un modèle dans Vibe avant l'unification.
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
  }, [isOpen]);

  /** Changement de modèle: appliqué et enregistré dans la préférence partagée. */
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

  // Historique persisté: chargé à la première ouverture du panneau
  // (le drapeau n'est posé qu'en cas de succès pour permettre un nouvel essai)
  const historyLoadedRef = useRef(false);
  useEffect(() => {
    if (!isOpen || historyLoadedRef.current) return;
    ApiService.getMAIHistory()
      .then((res) => {
        historyLoadedRef.current = true;
        setActiveConversationId(res.conversation_id || null);
        if (res.messages && res.messages.length > 0) {
          setMessages(
            res.messages.map((m) => ({
              content: m.content,
              id: m.id,
              sender: (m.role === "assistant"
                ? "assistant"
                : "user") as MessageItem["sender"],
              serverId: m.id,
              timestamp: new Date(m.created_at).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              }),
              toolCalls: Array.isArray(m.tool_calls) ? m.tool_calls : [],
            }))
          );
        }
      })
      .catch(() => {});
    refreshDrawerConversations();
  }, [isOpen, refreshDrawerConversations]);

  // Post pré-attaché depuis l'extérieur (bouton « Mentionner dans mAI»)
  useEffect(() => {
    if (!isOpen || !attachedPostId) return;
    if (attachedPost?.id === attachedPostId) return;
    let cancelled = false;
    ApiService.getPost(attachedPostId)
      .then((data) => {
        if (cancelled || !data?.post) return;
        setAttachedPost({
          excerpt: makeExcerpt(data.post.content, 90),
          id: data.post.id,
          username: data.post.username || "utilisateur",
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, attachedPostId, attachedPost?.id]);

  // Recherche de publications pour le sélecteur (debounce 300 ms)
  useEffect(() => {
    if (!showPostPicker) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled) return;
      setPostPickerLoading(true);
      try {
        if (postPickerQuery.trim()) {
          const res = await ApiService.searchPosts(postPickerQuery.trim(), 12);
          if (!cancelled) setPostPickerResults(res.posts || []);
        } else {
          const feed = await ApiService.getFeed("for_you");
          if (!cancelled) setPostPickerResults(feed.posts?.slice(0, 12) || []);
        }
      } catch {
        if (!cancelled) setPostPickerResults([]);
      } finally {
        if (!cancelled) setPostPickerLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [showPostPicker, postPickerQuery]);

  // Autocomplete state
  const [autocompleteTrigger, setAutocompleteTrigger] = useState<
    "/" | "@" | null
  >(null);
  const [autocompleteQuery, setAutocompleteQuery] = useState("");

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Mémoïsé: dépendance d'un effet qui, lui, se déclenche à chaque message.
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
    }
  }, [messages, isOpen, scrollToBottom]);

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const text = e.target.value;
    setInputValue(text);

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
    setIsLoading(false);
  }, []);

  const handleSelectTool = (tool: MAITool) => {
    const tag =
      autocompleteTrigger === "/" ? tool.slashCommand : tool.mentionTag;
    const words = inputValue.split(/\s+/);
    words.pop();
    const newPrefix = words.length > 0 ? `${words.join(" ")} ` : "";
    const updated = `${newPrefix}${tag} `;

    setInputValue(updated);
    setAutocompleteTrigger(null);
    setAutocompleteQuery("");
    inputRef.current?.focus();
  };

  const handleSendMessage = async (customText?: string) => {
    const textToSend = (customText || inputValue).trim();
    if (!textToSend || isLoading) return;

    const currentAttachment = attachedPost;
    const userMsg: MessageItem = {
      attachment: currentAttachment
        ? {
            excerpt: currentAttachment.excerpt,
            id: currentAttachment.id,
            username: currentAttachment.username,
          }
        : undefined,
      content: textToSend,
      id: generateMessageId(),
      sender: "user",
      timestamp: formatCurrentTime(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputValue("");
    setAutocompleteTrigger(null);
    setShowPostPicker(false);
    setIsLoading(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const response = await ApiService.chatMAI(
        textToSend,
        undefined,
        selectedModel,
        currentAttachment ? { post_id: currentAttachment.id } : undefined,
        activeConversationId || undefined,
        controller.signal
      );
      // Outils utilisés (persistés côté serveur) — repli local pour les anciens formats
      const toolCalls: MaiToolCall[] = response.toolCalls?.length
        ? response.toolCalls
        : response.toolExecuted
          ? [
              {
                args: {},
                at: new Date().toISOString(),
                id: `local-${Date.now()}`,
                name: response.toolExecuted.name,
                result: response.toolExecuted.result,
                status:
                  response.toolExecuted.result?.success === false
                    ? "error"
                    : "executed",
              },
            ]
          : response.requiresApproval && response.pendingTool
            ? [
                {
                  args: response.pendingTool.args,
                  at: new Date().toISOString(),
                  id: `local-${Date.now()}`,
                  name: response.pendingTool.name,
                  status: "pending_approval",
                },
              ]
            : [];
      const assistantMsg: MessageItem = {
        content: response.reply,
        id: generateMessageId(),
        reasoning: response.reasoning || "",
        sender: "assistant",
        serverId: response.assistant_message_id || undefined,
        timestamp: formatCurrentTime(),
        toolCalls,
        toolResult: response.toolExecuted,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      if (
        response.conversation_id &&
        response.conversation_id !== activeConversationId
      ) {
        setActiveConversationId(response.conversation_id);
      }
      refreshDrawerConversations();
      refreshQuotas();

      // Outil sensible: le serveur demande une approbation explicite
      if (response.requiresApproval && response.pendingTool) {
        setPendingTool(response.pendingTool);
      }

      if (response.toolExecuted?.name === "create_post" && onPostCreated) {
        onPostCreated();
      }
    } catch (err: any) {
      if (err?.name === "AbortError") {
        return;
      }
      const errorMsg: MessageItem = {
        content: formatUserFacingAiError(err),
        id: generateMessageId(),
        sender: "assistant",
        timestamp: formatCurrentTime(),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      abortControllerRef.current = null;
      setIsLoading(false);
    }
  };

  /** Exécution (ou refus) de l'outil sensible en attente d'approbation. */
  const handleApproveTool = async (approved: boolean) => {
    if (!pendingTool || isApproving) return;
    setIsApproving(true);
    const tool = pendingTool;
    setPendingTool(null);

    const pushAssistant = (
      content: string,
      toolResult?: any,
      toolCalls?: MaiToolCall[]
    ) => {
      setMessages((prev) => [
        ...prev,
        {
          content,
          id: generateMessageId(),
          sender: "assistant",
          timestamp: formatCurrentTime(),
          toolCalls,
          toolResult,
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
        pushAssistant(res.reply, undefined, res.toolCalls);
      } catch {
        pushAssistant(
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
      pushAssistant(res.reply, res.toolExecuted, res.toolCalls);
      refreshQuotas();
      if (res.toolExecuted?.name === "create_post" && onPostCreated) {
        onPostCreated();
      }
    } catch (err: any) {
      pushAssistant(formatUserFacingAiError(err));
    } finally {
      setIsApproving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm animate-fadeIn select-none"
      data-app-update-blocked={isLoading || isRegenerating || isApproving}
      onClick={onClose}
    >
      <motion.div
        animate={{ opacity: 1, x: 0 }}
        className="dark w-full max-w-md h-full bg-zinc-950 border-l border-zinc-800 flex flex-col shadow-2xl animate-slideLeft"
        drag={animationsEnabled ? "x" : false}
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.18}
        initial={animationsEnabled ? { opacity: 0, x: 60 } : false}
        onClick={(e) => e.stopPropagation()}
        onDragEnd={(_, info) => {
          if (info.offset.x > 90 || info.velocity.x > 600) onClose();
        }}
        transition={{ damping: 32, stiffness: 380, type: "spring" }}
      >
        {/* Header */}
        <div className="p-3.5 border-b border-zinc-800 flex items-center justify-between bg-black/80">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-white text-black font-black flex items-center justify-center text-sm shrink-0">
              <Sparkles className="w-4 h-4 text-black" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-xs text-white truncate">
                Assistant mAI
              </div>
              <div className="text-[10px] text-zinc-500 font-mono truncate max-w-[140px]">
                {conversations.find((c) => c.id === activeConversationId)
                  ?.title || "Multi-modèles"}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 relative">
            <button
              className={`p-1.5 rounded-full transition-colors ${convMenuOpen ? "text-white bg-zinc-900" : "text-zinc-400 hover:text-white hover:bg-zinc-900"}`}
              onClick={() => setConvMenuOpen((v) => !v)}
              title="Changer de discussion mAI"
            >
              <ChevronDown className="w-4 h-4" />
            </button>

            {convMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setConvMenuOpen(false)}
                />
                <div className="absolute right-0 top-full mt-1 w-64 z-50 p-1.5 rounded-2xl vibe-menu shadow-2xl animate-fadeIn max-h-80 overflow-y-auto">
                  <button
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-[11px] font-bold text-white hover:bg-zinc-800 text-left"
                    onClick={handleNewDrawerConversation}
                    type="button"
                  >
                    <SquarePen className="w-3.5 h-3.5" /> Nouvelle discussion
                  </button>
                  {conversations.length > 0 && (
                    <div className="border-t border-zinc-800 my-1" />
                  )}
                  {conversations.length === 0 ? (
                    <p className="px-2.5 py-2 text-[10px] text-zinc-500">
                      Aucune conversation enregistrée.
                    </p>
                  ) : (
                    conversations.slice(0, 20).map((c) => (
                      <button
                        className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-[11px] text-left transition-colors ${
                          c.id === activeConversationId
                            ? "bg-zinc-800 text-white font-bold"
                            : "text-zinc-300 hover:bg-zinc-800 hover:text-white"
                        }`}
                        key={c.id}
                        onClick={() => handleSelectDrawerConversation(c.id)}
                        type="button"
                      >
                        <MessagesSquare className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
                        <span className="truncate flex-1">{c.title}</span>
                        <span className="text-[9px] text-zinc-500 font-mono shrink-0">
                          {c.message_count || 0}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </>
            )}

            <ModelSelectorCompact
              fallbackModels={chatModels}
              onModelChange={handleSelectModel}
              popoverClassName="dark"
              selectedModelId={selectedModel}
              side="bottom"
              source="chat"
              triggerClassName="h-8 border border-zinc-800 bg-zinc-900/90 text-zinc-200 hover:bg-zinc-800 hover:text-white rounded-xl px-2.5"
              variant="compact"
            />

            <button
              className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors"
              onClick={onClose}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Bannière utilisateur (affichée uniquement avant le début de la conversation) */}
        {messages.length === 0 && (
          <div className="mx-3 mt-3 p-3 rounded-2xl bg-zinc-900/90 border border-zinc-800 flex items-center gap-3 animate-fadeIn">
            <div className="w-8 h-8 rounded-xl bg-white text-black flex items-center justify-center font-black shrink-0">
              <Sparkles className="w-4 h-4 text-black" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">
                Bienvenue, @{user?.username || "utilisateur"}!
              </div>
              <div className="text-[10px] text-zinc-400 truncate">
                Posez vos questions ou utilisez les commandes @ ou /.
              </div>
            </div>
          </div>
        )}

        {/* Messages Container */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.length === 0 && (
            <motion.div
              animate={{ opacity: 1, y: 0 }}
              className="h-full flex flex-col items-center justify-center text-center p-6 text-zinc-500 space-y-2"
              initial={animationsEnabled ? { opacity: 0, y: 10 } : false}
              transition={{ duration: 0.25 }}
            >
              <div className="flex size-10 items-center justify-center rounded-2xl bg-zinc-900 border border-zinc-800 text-zinc-200 mb-1">
                <Sparkles className="w-5 h-5" />
              </div>
              <p className="text-sm font-medium text-zinc-200">
                Prêt à répondre à vos requêtes.
              </p>
              <p className="text-xs text-zinc-400 max-w-xs">
                Tapez votre question ou utilisez les commandes @ ou /.
              </p>
            </motion.div>
          )}
          {(() => {
            const groupable = messages.map((item) => ({
              authorKey: item.sender,
            }));
            return messages.map((msg, msgIdx) => {
              const isMe = msg.sender === "user";
              const groupPosition = computeMessageGroupPosition(
                groupable,
                msgIdx
              );
              const showTail = shouldShowMessageTail(groupPosition);
              const groupClass = isMe
                ? "vibe-msg-grouped-me"
                : "vibe-msg-grouped-partner";
              return (
                <div
                  className={`flex flex-col ${isMe ? "items-end" : "items-start"} ${
                    showTail ? "mb-2" : "mb-0.5"
                  } ${
                    animationsEnabled
                      ? msg.sender === "assistant"
                        ? "message-fade-in"
                        : "animate-[fade-up_0.25s_cubic-bezier(0.22,1,0.36,1)]"
                      : ""
                  }`}
                  key={msg.id}
                >
                  <div
                    className={`max-w-[85%] rounded-[20px] px-3.5 py-2.5 text-sm leading-relaxed relative ${groupClass} ${
                      isMe
                        ? "bg-[var(--bubble-outgoing)] text-[var(--bubble-outgoing-foreground)] font-medium shadow-sm"
                        : "bg-zinc-800 text-zinc-100"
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
                      <MaiReasoning
                        defaultOpen={
                          msg.sender === "assistant" &&
                          msgIdx === messages.length - 1
                        }
                        text={msg.reasoning}
                      />
                      {msg.sender === "assistant" ? (
                        <RichContent
                          className="leading-relaxed"
                          content={msg.content}
                        />
                      ) : (
                        <div className="whitespace-pre-wrap">{msg.content}</div>
                      )}

                      {/* Publication mentionnée jointe au message */}
                      {msg.attachment && (
                        <div
                          className={`mt-2.5 p-2 rounded-xl flex items-start gap-2 ${
                            isMe
                              ? "bg-white/15 text-white border border-white/20"
                              : "bg-zinc-900 text-zinc-200 border border-zinc-700"
                          }`}
                        >
                          <FileText className="w-3.5 h-3.5 mt-0.5 shrink-0 opacity-80" />
                          <div className="min-w-0">
                            <div className="text-[10px] font-bold truncate">
                              Publication de @{msg.attachment.username}
                            </div>
                            <p className="text-[10px] leading-snug line-clamp-2">
                              {msg.attachment.excerpt}…
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Outils utilisés par mAI (chips persistantes, rechargées de l'historique) */}
                      <MaiToolChips
                        className="mt-2.5"
                        toolCalls={
                          msg.toolCalls?.length
                            ? msg.toolCalls
                            : msg.toolResult?.result?.result
                              ? [
                                  {
                                    args: {},
                                    id: `legacy-${msg.id}`,
                                    name: msg.toolResult.name || "outil",
                                    result: msg.toolResult.result,
                                    status:
                                      msg.toolResult.result?.success === false
                                        ? "error"
                                        : "executed",
                                  },
                                ]
                              : []
                        }
                      />

                      {/* Interactive Actions (Copy / Share / Edit / Regenerate) */}
                      <div
                        className={`flex items-center gap-2 pt-2 mt-2 border-t text-[10px] font-mono ${isMe ? "border-white/20 text-white/85 justify-end" : "border-zinc-700 text-zinc-400 justify-start"}`}
                      >
                        <button
                          className="hover:underline flex items-center gap-1"
                          onClick={() =>
                            navigator.clipboard.writeText(msg.content)
                          }
                          type="button"
                        >
                          <span>Copier</span>
                        </button>
                        <button
                          className="hover:underline flex items-center gap-1"
                          onClick={() => setShareMessageText(msg.content)}
                          type="button"
                        >
                          <span>Partager</span>
                        </button>
                        {isMe && (
                          <button
                            className="hover:underline flex items-center gap-1"
                            onClick={() => {
                              setInputValue(msg.content);
                              inputRef.current?.focus();
                            }}
                            type="button"
                          >
                            <span>Modifier</span>
                          </button>
                        )}
                        {msg.sender === "assistant" &&
                          msgIdx === messages.length - 1 &&
                          !msg.toolResult &&
                          !(msg.toolCalls && msg.toolCalls.length > 0) && (
                            <button
                              className="hover:underline flex items-center gap-1 disabled:opacity-40"
                              disabled={isRegenerating || isLoading}
                              onClick={handleRegenerate}
                              title="Regénérer la réponse"
                              type="button"
                            >
                              {isRegenerating ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3 h-3" />
                              )}
                              <span>Regénérer</span>
                            </button>
                          )}
                      </div>
                    </div>
                  </div>
                  {showTail && (
                    <span className="text-[10px] text-zinc-500 mt-1 px-1 font-mono">
                      {msg.timestamp}
                    </span>
                  )}
                </div>
              );
            });
          })()}

          {isLoading && (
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

        {/* Approbation d'outil sensible (bannière au-dessus du composeur) */}
        {pendingTool && (
          <div className="mx-3 mb-2 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-2">
            <p className="font-bold text-amber-500 flex items-center gap-1.5">
              Approbation requise: {pendingTool.name}
            </p>
            <pre className="text-[10px] text-zinc-500 overflow-x-auto max-h-20">
              {JSON.stringify(pendingTool.args, null, 2)}
            </pre>
            <div className="flex gap-2">
              <button
                className="flex-1 py-1.5 rounded-xl bg-white text-black text-[11px] font-bold disabled:opacity-40"
                disabled={isApproving}
                onClick={() => handleApproveTool(true)}
                type="button"
              >
                {isApproving ? "Exécution…" : "Approuver"}
              </button>
              <button
                className="flex-1 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 text-[11px] font-bold disabled:opacity-40"
                disabled={isApproving}
                onClick={() => handleApproveTool(false)}
                type="button"
              >
                Refuser
              </button>
            </div>
          </div>
        )}

        {/* Quick Tools Strip */}
        <div className="px-3 py-2 flex gap-1.5 overflow-x-auto no-scrollbar border-t border-zinc-800/60 bg-black/40">
          {availableTools.slice(0, 5).map((tool) => (
            <button
              className="py-1 px-2.5 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 text-[11px] font-mono whitespace-nowrap hover:text-white hover:border-zinc-700 transition-colors"
              key={tool.id}
              onClick={() => handleSendMessage(tool.samplePrompt)}
            >
              {tool.slashCommand}
            </button>
          ))}
        </div>

        {/* Input Bar */}
        <div className="p-3 border-t border-zinc-800 bg-black/90 relative">
          {autocompleteTrigger && !showPostPicker && (
            <ToolAutocomplete
              onClose={() => setAutocompleteTrigger(null)}
              onSelect={handleSelectTool}
              query={autocompleteQuery}
              specialAction={
                attachedPost
                  ? undefined
                  : {
                      description:
                        "Joindre une publication Vibe (contenu, médias, stats, commentaires) et poser une question dessus",
                      label: autocompleteTrigger === "/" ? "/post" : "@post",
                      onSelect: () => {
                        const words = inputValue.split(/\s+/);
                        words.pop();
                        setInputValue(
                          words.length > 0 ? `${words.join(" ")} ` : ""
                        );
                        setAutocompleteTrigger(null);
                        setAutocompleteQuery("");
                        setPostPickerQuery("");
                        setPostPickerResults([]);
                        setShowPostPicker(true);
                      },
                    }
              }
              trigger={autocompleteTrigger}
            />
          )}

          {/* Sélecteur de publications à mentionner */}
          {showPostPicker && (
            <div className="absolute bottom-full left-0 mb-2 w-full bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden z-50 animate-scaleUp">
              <div className="p-2 border-b border-zinc-900 bg-zinc-900/50 flex items-center gap-2">
                <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <input
                  autoFocus
                  className="flex-1 bg-transparent text-xs text-white placeholder-zinc-500 rounded-md focus-visible:ring-2 focus-visible:ring-zinc-400/60"
                  onChange={(e) => setPostPickerQuery(e.target.value)}
                  placeholder="Rechercher une publication à mentionner…"
                  type="text"
                  value={postPickerQuery}
                />
                <button
                  className="p-1 rounded-full text-zinc-500 hover:text-white hover:bg-zinc-800 transition-colors"
                  onClick={() => setShowPostPicker(false)}
                  title="Fermer le sélecteur"
                  type="button"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-zinc-900">
                {postPickerLoading && (
                  <div className="p-3 flex items-center justify-center gap-2 text-[11px] text-zinc-500 font-mono">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Recherche…
                  </div>
                )}
                {!postPickerLoading && postPickerResults.length === 0 && (
                  <div className="p-3 text-center text-[11px] text-zinc-500">
                    Aucune publication trouvée.
                  </div>
                )}
                {!postPickerLoading &&
                  postPickerResults.map((p) => (
                    <button
                      className="w-full p-2.5 flex items-start gap-2.5 text-left hover:bg-zinc-900 transition-colors"
                      key={p.id}
                      onClick={() => {
                        setAttachedPost({
                          excerpt: makeExcerpt(p.content, 90),
                          id: p.id,
                          username: p.username || "utilisateur",
                        });
                        setShowPostPicker(false);
                        inputRef.current?.focus();
                      }}
                      type="button"
                    >
                      <FileText className="w-4 h-4 mt-0.5 text-zinc-500 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-white truncate">
                          @{p.username} · {p.display_name || p.username}
                        </div>
                        <p className="text-[11px] text-zinc-500 line-clamp-2 leading-snug">
                          {p.content || "—"}
                        </p>
                      </div>
                    </button>
                  ))}
              </div>
            </div>
          )}

          {/* Chip de la publication mentionnée */}
          {attachedPost && (
            <div className="mb-2 flex items-center gap-2 p-2 rounded-xl bg-zinc-900 border border-zinc-800 animate-fadeIn">
              <FileText className="w-4 h-4 text-white shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-[11px] font-bold text-white truncate">
                  Publication de @{attachedPost.username}
                </div>
                <div className="text-[10px] text-zinc-500 truncate">
                  {attachedPost.excerpt}…
                </div>
              </div>
              <button
                className="p-1 rounded-full text-zinc-500 hover:text-white hover:bg-zinc-800 transition-colors"
                onClick={() => {
                  setAttachedPost(null);
                  onClearAttachedPost?.();
                }}
                title="Retirer la publication jointe"
                type="button"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <form
            className="flex flex-col gap-1.5 rounded-[22px] border border-zinc-800 bg-zinc-900/95 px-3 py-2 shadow-sm transition-[border-color,box-shadow] focus-within:border-zinc-600 focus-within:ring-2 focus-within:ring-zinc-500/20"
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
          >
            <textarea
              aria-label="Message à mAI"
              className="max-h-32 min-h-[40px] w-full resize-none bg-transparent py-1 text-xs sm:text-sm text-white placeholder-zinc-500 focus:outline-none"
              onChange={handleInputChange}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  handleSendMessage();
                }
              }}
              placeholder="Tapez @ ou / pour un outil ou écrivez..."
              ref={inputRef}
              rows={1}
              value={inputValue}
            />
            <div className="flex items-center justify-end gap-1.5">
              <VoiceRecorderButton
                input={inputValue}
                setInput={setInputValue}
                textareaRef={inputRef}
              />
              {isLoading ? (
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
                  disabled={!inputValue.trim()}
                  title="Envoyer"
                  type="submit"
                >
                  <ArrowUpIcon size={16} />
                </button>
              )}
            </div>
          </form>
        </div>
      </motion.div>

      {/* Partage d'un message mAI par message Vibe */}
      {shareMessageText !== null && (
        <ShareToDMModal
          initialMessage={shareMessageText}
          isOpen={shareMessageText !== null}
          onClose={() => setShareMessageText(null)}
        />
      )}
    </div>
  );
};
