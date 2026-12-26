/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — mAI STUDIO & CHAT (src/pages/MAIStudioPage.tsx)
 * AI Multi-Model Hub, Copy/Edit Prompt, Model Selector, @ and / Command Support
 * ============================================================================
 */

import { SparklesIcon as Sparkles } from "@mdevs/icons";
import { motion } from "framer-motion";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Shimmer } from "@/components/ai-elements/shimmer";
import {
  computeMessageGroupPosition,
  shouldShowMessageTail,
} from "@/components/common/message-bubble";
import { ShareToDMModal } from "@/components/vibe/common/ShareToDMModal";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { formatUserFacingAiError } from "@/lib/ai/server-error-message";
import { useAuth } from "@/lib/vibe/context/AuthContext";
import { useTheme } from "@/lib/vibe/context/ThemeContext";
import type { MAITool } from "@/lib/vibe/data/maiTools";
import { useMotionPrefs } from "@/lib/vibe/hooks/useMotionPrefs";
import { ApiService } from "@/lib/vibe/services/api";
import { haptics } from "@/lib/vibe/services/haptics";
import { NotificationService } from "@/lib/vibe/services/notificationService";
import type { MaiToolCall } from "@/lib/vibe/types/vibe";
import { MAIStudioComposer } from "./MAIStudioComposer";
import { MAIStudioHeader } from "./MAIStudioHeader";
import { MAIStudioMessageItem } from "./MAIStudioMessageItem";
import {
  type ChatMessage,
  MAIStudioConversationList,
} from "./MAIStudioSidebar";
import { useMAIStudioConversations } from "./useMAIStudioConversations";

export const MAIStudioPage: React.FC = () => {
  const { user, refreshQuotas } = useAuth();
  const { resolvedTheme } = useTheme();
  const { animationsEnabled } = useMotionPrefs();

  const [selectedModel, setSelectedModel] =
    useState<string>(DEFAULT_CHAT_MODEL);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [promptInput, setPromptInput] = useState("");
  const [isExecuting, setIsExecuting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [shareMessageText, setShareMessageText] = useState<string | null>(null);
  const [pendingTool, setPendingTool] = useState<{
    args: any;
    name: string;
  } | null>(null);
  const [autoApprove, setAutoApprove] = useState<boolean>(false);
  const [isApproving, setIsApproving] = useState(false);
  const [autocompleteTrigger, setAutocompleteTrigger] = useState<
    "/" | "@" | null
  >(null);
  const [autocompleteQuery, setAutocompleteQuery] = useState("");

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const conv = useMAIStudioConversations({
    inputRef,
    setMessages,
    setPendingTool,
  });

  useEffect(() => {
    try {
      const prefill = new URLSearchParams(window.location.search).get(
        "prefill"
      );
      if (prefill?.trim()) {
        setPromptInput(prefill.trim());
        window.history.replaceState({}, "", window.location.pathname);
      }
    } catch {}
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
    setPromptInput(`${newPrefix}${tag} `);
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
        conv.activeConversationId || undefined,
        controller.signal
      );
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
      if (
        res.conversation_id &&
        res.conversation_id !== conv.activeConversationId
      ) {
        conv.setActiveConversationId(res.conversation_id);
      }
      conv.loadConversations();
      refreshQuotas();
    } catch (err: any) {
      if (err?.name === "AbortError") {
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          content: formatUserFacingAiError(err),
          id: (Date.now() + 1).toString(),
          sender: "mai",
          time: new Date().toLocaleTimeString("fr-FR", {
            hour: "2-digit",
            minute: "2-digit",
          }),
        },
      ]);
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
      try {
        const res = await ApiService.refuseMAITool(
          tool.name,
          tool.args,
          conv.activeConversationId || undefined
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
        conv.activeConversationId || undefined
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
    window.dispatchEvent(
      new CustomEvent("vibe:open_composer", { detail: { content, imageUrl } })
    );
  };

  const handleRegenerate = async (
    variant: "default" | "shorter" | "longer" = "default"
  ) => {
    if (isRegenerating || isExecuting) return;
    setIsRegenerating(true);
    try {
      const res = await ApiService.regenerateMAI({
        conversationId: conv.activeConversationId || undefined,
        model: selectedModel,
        variant,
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

  const conversationList = (
    <MAIStudioConversationList
      activeConversationId={conv.activeConversationId}
      cancelRenameRef={conv.cancelRenameRef}
      conversations={conv.conversations}
      conversationsLoading={conv.conversationsLoading}
      convItemMenuId={conv.convItemMenuId}
      handleCopyConversation={conv.handleCopyConversation}
      handleCopyConversationAsJson={conv.handleCopyConversationAsJson}
      handleDeleteConversation={conv.handleDeleteConversation}
      handleDuplicateConversation={conv.handleDuplicateConversation}
      handleExportConversation={conv.handleExportConversation}
      handleNewConversation={conv.handleNewConversation}
      handleRenameConversation={conv.handleRenameConversation}
      handleSelectConversation={conv.handleSelectConversation}
      renameDraft={conv.renameDraft}
      renamingId={conv.renamingId}
      setConvItemMenuId={conv.setConvItemMenuId}
      setRenameDraft={conv.setRenameDraft}
      setRenamingId={conv.setRenamingId}
    />
  );

  const groupable = messages.map((item) => ({ authorKey: item.sender }));
  const activeTitle = conv.conversations.find(
    (c) => c.id === conv.activeConversationId
  )?.title;

  return (
    <>
      <div
        className="flex h-dvh flex-1 select-none border-r border-zinc-800 bg-black"
        data-app-update-blocked={isExecuting || isRegenerating || isApproving}
        style={{ height: "calc(100dvh - var(--vibe-kb-offset, 0px))" }}
      >
        <aside className="hidden w-64 shrink-0 flex-col border-r border-zinc-800 md:flex lg:w-72">
          {conversationList}
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <MAIStudioHeader
            activeTitle={activeTitle}
            autoApprove={autoApprove}
            onNewConversation={conv.handleNewConversation}
            onOpenSidebar={() => conv.setSidebarOpen(true)}
            onSelectModel={handleSelectModel}
            onToggleAutoApprove={toggleAutoApprove}
            resolvedTheme={resolvedTheme}
            selectedModel={selectedModel}
          />

          {messages.length === 0 && (
            <div className="mx-4 mt-3 flex animate-fadeIn items-center justify-between gap-4 rounded-2xl border border-zinc-800 bg-gradient-to-r from-zinc-900 via-zinc-900/80 to-zinc-950 p-3.5 shadow-xl sm:p-4">
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white font-black text-black shadow-md">
                  <Sparkles className="h-5 w-5 text-black" />
                </div>
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-bold tracking-tight text-white sm:text-base">
                    Bienvenue,{" "}
                    <span className="font-black text-white">
                      @{user?.username || "utilisateur"}
                    </span>{" "}
                    !
                  </h2>
                  <p className="truncate text-xs text-zinc-400">
                    Assistant mAI — Posez vos questions ou utilisez les
                    commandes @ et /.
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            {messages.length === 0 && (
              <motion.div
                animate={{ opacity: 1, y: 0 }}
                className="flex h-full flex-col items-center justify-center space-y-2 p-8 text-center text-zinc-500"
                initial={animationsEnabled ? { opacity: 0, y: 10 } : false}
                transition={{ duration: 0.25 }}
              >
                <div className="mb-1 flex size-12 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-zinc-200">
                  <Sparkles className="h-6 w-6" />
                </div>
                <p className="text-base font-medium text-zinc-200">
                  Comment puis-je vous aider aujourd&apos;hui ?
                </p>
                <p className="max-w-sm text-xs text-zinc-400">
                  Posez une question, ou tapez{" "}
                  <span className="font-mono text-zinc-300">/image</span> pour
                  créer un visuel,{" "}
                  <span className="font-mono text-zinc-300">/search</span> pour
                  chercher sur le web.
                </p>
              </motion.div>
            )}

            {messages.map((m, idx) => {
              const groupPosition = computeMessageGroupPosition(groupable, idx);
              return (
                <MAIStudioMessageItem
                  animationsEnabled={animationsEnabled}
                  copied={copiedId === m.id}
                  groupPosition={groupPosition}
                  isApproving={isApproving}
                  isExecuting={isExecuting}
                  isLast={idx === messages.length - 1}
                  isRegenerating={isRegenerating}
                  key={m.id}
                  message={m}
                  onApproveTool={handleApproveTool}
                  onCopy={handleCopyText}
                  onEditPrompt={handleEditPrompt}
                  onPublishAsPost={handlePublishAsPost}
                  onRegenerate={handleRegenerate}
                  onShare={setShareMessageText}
                  pendingTool={pendingTool}
                  showTail={shouldShowMessageTail(groupPosition)}
                />
              );
            })}

            {isExecuting && (
              <div className="flex items-center gap-3 p-1">
                <div className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300">
                  <Sparkles className="h-3.5 w-3.5" />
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

          <MAIStudioComposer
            autocompleteQuery={autocompleteQuery}
            autocompleteTrigger={autocompleteTrigger}
            inputRef={inputRef}
            isExecuting={isExecuting}
            onCloseAutocomplete={() => setAutocompleteTrigger(null)}
            onInputChange={handleInputChange}
            onSelectTool={handleSelectTool}
            onSend={handleSendPrompt}
            onStop={handleStopRequest}
            promptInput={promptInput}
            setPromptInput={setPromptInput}
          />
        </div>
      </div>

      {conv.sidebarOpen && (
        <div className="fixed inset-0 z-[70] md:hidden">
          <div
            className="absolute inset-0 animate-fadeIn bg-black/70 backdrop-blur-sm"
            onClick={() => conv.setSidebarOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] animate-fadeIn flex-col border-r border-zinc-800 bg-black shadow-2xl">
            {conversationList}
          </aside>
        </div>
      )}

      {shareMessageText !== null && (
        <ShareToDMModal
          initialMessage={shareMessageText}
          isOpen={shareMessageText !== null}
          onClose={() => setShareMessageText(null)}
        />
      )}

      {conv.confirmDialog}
    </>
  );
};
