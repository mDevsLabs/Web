"use client";

import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  Loader2Icon,
  MessageCircleIcon,
  MicIcon,
  RotateCcwIcon,
  SparklesIcon,
  SquareIcon,
  Trash2Icon,
  Volume2Icon,
  XIcon,
} from "@mdevs/icons";
import { AnimatePresence, motion } from "motion/react";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Streamdown } from "streamdown";
import { AiSendIcon, AiStopIcon } from "@/components/common/ai-action-icons";
import {
  speakText,
  stopSpeaking,
  useSpeechRecognition,
} from "@/hooks/use-speech";

type ActionStep = {
  id: string;
  kind:
    | "docs"
    | "downloads"
    | "models"
    | "news"
    | "pricing"
    | "reading_page"
    | "searching"
    | "status"
    | "thinking";
  label: string;
  status: "done" | "running";
};

type AssistantMessage = {
  actions?: ActionStep[];
  content: string;
  createdAt: string;
  id: string;
  role: "user" | "assistant";
};

const QUICK_PROMPTS = [
  "Quels sont les tarifs et forfaits ?",
  "Quelles sont les dernières actualités ?",
  "Quels modèles mAI sont disponibles ?",
  "Comment télécharger mAI Desktop ?",
] as const;

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function SiteAssistantWidget() {
  const pathname = usePathname() || "/site";
  const [isOpen, setIsOpen] = useState(false);
  const [bannerOpen, setBannerOpen] = useState(false);
  // État strictement en mémoire : jamais enregistré ni en base ni dans le navigateur.
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const listEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const interimBaseRef = useRef<string | null>(null);

  // Dictée vocale 100 % navigateur (aucun appel serveur).
  const speech = useSpeechRecognition(
    (transcript, isFinal) => {
      if (isFinal) {
        const base = interimBaseRef.current ?? draft;
        interimBaseRef.current = null;
        const next =
          `${base}${base && !base.endsWith(" ") ? " " : ""}${transcript}`.trimStart();
        setDraft(next);
      } else {
        if (interimBaseRef.current === null) {
          interimBaseRef.current = draft;
        }
        const base = interimBaseRef.current;
        setDraft(
          `${base}${base && !base.endsWith(" ") ? " " : ""}${transcript}`.trimStart()
        );
      }
    },
    { language: "fr-FR" }
  );

  // Coordonne le non-chevauchement avec BackToTop et le bandeau cookies.
  useEffect(() => {
    const onBanner = (event: Event) => {
      setBannerOpen((event as CustomEvent<{ open: boolean }>).detail.open);
    };
    window.addEventListener("mai:cookie-banner", onBanner);
    return () => window.removeEventListener("mai:cookie-banner", onBanner);
  }, []);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("mai:site-assistant-toggle", { detail: { open: isOpen } })
    );
    if (isOpen) {
      window.setTimeout(() => inputRef.current?.focus(), 80);
    }
  }, [isOpen]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, isStreaming]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      stopSpeaking();
    },
    []
  );

  const stopGeneration = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
  }, []);

  const sendConversation = useCallback(
    async (history: AssistantMessage[]) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setIsStreaming(true);
      setErrorMessage(null);

      const assistantId = makeId();
      setMessages([
        ...history,
        {
          actions: [
            {
              id: "thinking",
              kind: "thinking",
              label: "Réflexion",
              status: "running",
            },
          ],
          content: "",
          createdAt: new Date().toISOString(),
          id: assistantId,
          role: "assistant",
        },
      ]);

      try {
        const response = await fetch("/api/site/assistant", {
          body: JSON.stringify({
            currentPath: pathname,
            messages: history
              .slice(-20)
              .map((m) => ({ content: m.content, role: m.role })),
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
          signal: controller.signal,
        });

        if (!response.ok || !response.body) {
          throw new Error(
            "Le service est momentanément indisponible. Réessayez dans un instant."
          );
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";

          for (const frame of frames) {
            const line = frame
              .split("\n")
              .find((entry) => entry.startsWith("data:"));
            if (!line) continue;
            const rawJson = line.slice(5).trim();
            if (!rawJson) continue;
            let event:
              | {
                  id: string;
                  kind: ActionStep["kind"];
                  label: string;
                  status: "done" | "running";
                  type: "action";
                }
              | { delta: string; type: "text-delta" }
              | { message: string; type: "error" }
              | { type: "done" };
            try {
              event = JSON.parse(rawJson);
            } catch {
              continue;
            }

            if (event.type === "action") {
              setMessages((prev) =>
                prev.map((msg) => {
                  if (msg.id !== assistantId) return msg;
                  const actions = [...(msg.actions ?? [])];
                  const idx = actions.findIndex((a) => a.id === event.id);
                  const nextStep: ActionStep = {
                    id: event.id,
                    kind: event.kind,
                    label: event.label,
                    status: event.status,
                  };
                  if (idx >= 0) actions[idx] = nextStep;
                  else actions.push(nextStep);
                  return { ...msg, actions };
                })
              );
            } else if (event.type === "text-delta") {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === assistantId
                    ? { ...msg, content: msg.content + event.delta }
                    : msg
                )
              );
            } else if (event.type === "error") {
              setErrorMessage(
                "Le service est momentanément indisponible. Réessayez dans un instant."
              );
              setMessages((prev) =>
                prev.filter(
                  (msg) => !(msg.id === assistantId && !msg.content.trim())
                )
              );
            }
          }
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          setErrorMessage(
            "Le service est momentanément indisponible. Réessayez dans un instant."
          );
          setMessages((prev) =>
            prev.filter(
              (msg) => !(msg.id === assistantId && !msg.content.trim())
            )
          );
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        setIsStreaming(false);
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantId
              ? {
                  ...msg,
                  actions: (msg.actions ?? []).map((a) => ({
                    ...a,
                    status: "done" as const,
                  })),
                }
              : msg
          )
        );
      }
    },
    [pathname]
  );

  const handleSubmit = useCallback(
    async (text?: string) => {
      const value = (text ?? draft).trim();
      if (!value || isStreaming) return;
      if (speech.isListening) {
        speech.stop();
        interimBaseRef.current = null;
      }
      const userMsg: AssistantMessage = {
        content: value,
        createdAt: new Date().toISOString(),
        id: makeId(),
        role: "user",
      };
      setDraft("");
      await sendConversation([...messages, userMsg]);
    },
    [draft, isStreaming, messages, sendConversation, speech]
  );

  const handleRegenerate = useCallback(async () => {
    if (isStreaming) return;
    const lastUserIndex = messages.findLastIndex((m) => m.role === "user");
    if (lastUserIndex < 0) return;
    const baseHistory = messages.slice(0, lastUserIndex + 1);
    await sendConversation(baseHistory);
  }, [isStreaming, messages, sendConversation]);

  const handleCopy = useCallback(async (msg: AssistantMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === msg.id ? null : cur));
      }, 1800);
    } catch {
      setErrorMessage("Impossible de copier la réponse.");
    }
  }, []);

  const speakPollTimerRef = useRef<number | null>(null);
  const clearSpeakPoll = useCallback(() => {
    if (speakPollTimerRef.current !== null) {
      window.clearInterval(speakPollTimerRef.current);
      speakPollTimerRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      clearSpeakPoll();
      stopSpeaking();
    },
    [clearSpeakPoll]
  );

  const handleToggleSpeak = useCallback(
    (msg: AssistantMessage) => {
      clearSpeakPoll();
      if (speakingId === msg.id) {
        stopSpeaking();
        setSpeakingId(null);
        return;
      }
      setSpeakingId(msg.id);
      speakText(msg.content, "fr-FR");
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        let polls = 0;
        const MAX_POLLS = 150; // 60 s max
        speakPollTimerRef.current = window.setInterval(() => {
          polls += 1;
          if (!window.speechSynthesis.speaking || polls >= MAX_POLLS) {
            setSpeakingId((cur) => (cur === msg.id ? null : cur));
            clearSpeakPoll();
          }
        }, 400);
      }
    },
    [clearSpeakPoll, speakingId]
  );

  const handleExportJson = useCallback(() => {
    if (messages.length === 0) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      messages: messages.map((m) => ({
        actions: m.actions?.map((a) => a.label),
        content: m.content,
        createdAt: m.createdAt,
        role: m.role,
      })),
      page: pathname,
      source: "mAI Assistant (/site)",
      temporary: true,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `mai-assistant-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }, [messages, pathname]);

  const handleReset = useCallback(() => {
    stopGeneration();
    stopSpeaking();
    setSpeakingId(null);
    setMessages([]);
    setDraft("");
    setErrorMessage(null);
  }, [stopGeneration]);

  if (bannerOpen) {
    return null;
  }

  const lastAssistantId = [...messages]
    .reverse()
    .find((m) => m.role === "assistant")?.id;

  return (
    <>
      <AnimatePresence>
        {isOpen ? (
          <motion.section
            animate={{ opacity: 1, scale: 1, y: 0 }}
            aria-label="mAI Assistant"
            className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] z-50 flex max-h-[min(78dvh,640px)] flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white text-zinc-950 shadow-2xl sm:inset-x-auto sm:right-4 sm:bottom-[calc(env(safe-area-inset-bottom,0px)+4.75rem)] sm:h-[580px] sm:w-[400px] dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            role="dialog"
            transition={{ duration: 0.18, ease: "easeOut" }}
          >
            {/* En-tête */}
            <header className="flex items-center justify-between gap-2 border-b border-zinc-200 px-3.5 py-2.5 dark:border-zinc-800">
              <div className="flex min-w-0 items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-950 text-white dark:bg-white dark:text-zinc-950">
                  <SparklesIcon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold leading-tight">
                    mAI Assistant
                  </p>
                  <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                    Temporaire · jamais enregistré
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  aria-label="Exporter la conversation en JSON"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-40 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-white"
                  disabled={messages.length === 0}
                  onClick={handleExportJson}
                  title="Exporter en JSON"
                  type="button"
                >
                  <DownloadIcon className="h-4 w-4" />
                </button>
                <button
                  aria-label="Effacer la conversation"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-40 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-white"
                  disabled={messages.length === 0 && !isStreaming}
                  onClick={handleReset}
                  title="Nouvelle discussion"
                  type="button"
                >
                  <Trash2Icon className="h-4 w-4" />
                </button>
                <button
                  aria-label="Fermer mAI Assistant"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-white"
                  onClick={() => setIsOpen(false)}
                  title="Fermer"
                  type="button"
                >
                  <XIcon className="h-4 w-4" />
                </button>
              </div>
            </header>

            {/* Zone des messages */}
            <div className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3">
              {messages.length === 0 ? (
                <div className="flex h-full flex-col justify-between gap-4 py-2">
                  <div className="space-y-2">
                    <p className="text-sm font-medium">
                      Comment puis-je vous aider sur mAI&nbsp;?
                    </p>
                    <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                      Posez vos questions sur les fonctionnalités, les tarifs,
                      les modèles, les actualités ou les téléchargements. Cet
                      échange est éphémère et disparaît dès que vous quittez ou
                      réinitialisez la page.
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {QUICK_PROMPTS.map((suggestion) => (
                      <button
                        className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-left text-xs font-medium text-zinc-800 transition-colors hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        key={suggestion}
                        onClick={() => void handleSubmit(suggestion)}
                        type="button"
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => {
                  const isUser = msg.role === "user";
                  const runningAction = msg.actions?.find(
                    (a) => a.status === "running"
                  );
                  const doneActions =
                    msg.actions?.filter((a) => a.status === "done") ?? [];
                  return (
                    <div
                      className={`flex flex-col gap-1 ${isUser ? "items-end" : "items-start"}`}
                      key={msg.id}
                    >
                      {!isUser && (runningAction || doneActions.length > 0) ? (
                        <div className="flex flex-wrap items-center gap-1.5 px-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                          {runningAction ? (
                            <span className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300">
                              <Loader2Icon className="h-3 w-3 animate-spin" />
                              {runningAction.label}…
                            </span>
                          ) : (
                            <span className="truncate">
                              {doneActions.map((a) => a.label).join(" · ")}
                            </span>
                          )}
                        </div>
                      ) : null}

                      <div
                        className={
                          isUser
                            ? "max-w-[85%] rounded-2xl rounded-br-sm bg-zinc-950 px-3 py-2 text-xs leading-relaxed text-white dark:bg-white dark:text-zinc-950"
                            : "max-w-[92%] rounded-2xl rounded-bl-sm border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs leading-relaxed text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                        }
                      >
                        {isUser ? (
                          <p className="whitespace-pre-wrap">{msg.content}</p>
                        ) : msg.content ? (
                          <div className="prose prose-xs max-w-none overflow-x-auto prose-zinc dark:prose-invert">
                            <Streamdown>{msg.content}</Streamdown>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-zinc-500">
                            <Loader2Icon className="h-3 w-3 animate-spin" />
                            En cours…
                          </span>
                        )}
                      </div>

                      {!isUser && msg.content ? (
                        <div className="flex items-center gap-1 px-1">
                          <button
                            aria-label="Copier la réponse"
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
                            onClick={() => void handleCopy(msg)}
                            type="button"
                          >
                            {copiedId === msg.id ? (
                              <CheckIcon className="h-3 w-3" />
                            ) : (
                              <CopyIcon className="h-3 w-3" />
                            )}
                            <span>
                              {copiedId === msg.id ? "Copié" : "Copier"}
                            </span>
                          </button>
                          <button
                            aria-label={
                              speakingId === msg.id
                                ? "Arrêter la lecture"
                                : "Écouter la réponse"
                            }
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
                            onClick={() => handleToggleSpeak(msg)}
                            type="button"
                          >
                            {speakingId === msg.id ? (
                              <SquareIcon className="h-3 w-3" />
                            ) : (
                              <Volume2Icon className="h-3 w-3" />
                            )}
                            <span>
                              {speakingId === msg.id ? "Arrêter" : "Écouter"}
                            </span>
                          </button>
                          {msg.id === lastAssistantId && !isStreaming ? (
                            <button
                              aria-label="Régénérer la réponse"
                              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
                              onClick={() => void handleRegenerate()}
                              type="button"
                            >
                              <RotateCcwIcon className="h-3 w-3" />
                              <span>Régénérer</span>
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
              {errorMessage ? (
                <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                  {errorMessage}
                </p>
              ) : null}
              <div ref={listEndRef} />
            </div>

            {/* Saisie (sans import de fichier, avec dictée vocale native) */}
            <form
              className="border-t border-zinc-200 p-2.5 dark:border-zinc-800"
              onSubmit={(event) => {
                event.preventDefault();
                void handleSubmit();
              }}
            >
              <div className="flex items-end gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 p-1.5 focus-within:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:focus-within:border-zinc-600">
                <textarea
                  aria-label="Votre question"
                  className="max-h-28 min-h-[36px] flex-1 resize-none bg-transparent px-1.5 py-1.5 text-xs outline-none placeholder:text-zinc-500"
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      void handleSubmit();
                    }
                  }}
                  placeholder="Posez une question sur mAI…"
                  ref={inputRef}
                  rows={1}
                  value={draft}
                />
                {speech.isSupported ? (
                  <button
                    aria-label={
                      speech.isListening
                        ? "Arrêter la dictée"
                        : "Dicter une question"
                    }
                    className={
                      speech.isListening
                        ? "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950"
                        : "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-600 transition-colors hover:bg-zinc-200 dark:text-zinc-400 dark:hover:bg-zinc-800"
                    }
                    onClick={() => {
                      if (speech.isListening) {
                        speech.stop();
                        interimBaseRef.current = null;
                      } else {
                        interimBaseRef.current = draft;
                        speech.start();
                      }
                    }}
                    title={
                      speech.isListening ? "Arrêter la dictée" : "Dictée vocale"
                    }
                    type="button"
                  >
                    {speech.isListening ? (
                      <SquareIcon className="h-3.5 w-3.5" />
                    ) : (
                      <MicIcon className="h-4 w-4" />
                    )}
                  </button>
                ) : null}
                {isStreaming ? (
                  <button
                    aria-label="Arrêter la réponse"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-950 text-white dark:bg-white dark:text-zinc-950"
                    onClick={stopGeneration}
                    title="Arrêter"
                    type="button"
                  >
                    <AiStopIcon className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    aria-label="Envoyer"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-950 text-white transition-opacity disabled:opacity-40 dark:bg-white dark:text-zinc-950"
                    disabled={!draft.trim()}
                    title="Envoyer"
                    type="submit"
                  >
                    <AiSendIcon className="h-4 w-4" />
                  </button>
                )}
              </div>
            </form>
          </motion.section>
        ) : null}
      </AnimatePresence>

      {/* Bouton flottant en bas à droite (BackToTop est décalé au-dessus) */}
      <motion.button
        aria-expanded={isOpen}
        aria-label={isOpen ? "Fermer mAI Assistant" : "Ouvrir mAI Assistant"}
        className="fixed right-4 bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] z-40 inline-flex h-11 items-center gap-2 rounded-full border border-zinc-900 bg-zinc-950 px-4 text-xs font-semibold text-white shadow-lg transition-colors hover:bg-zinc-800 dark:border-zinc-200 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200"
        onClick={() => setIsOpen((open) => !open)}
        type="button"
        whileTap={{ scale: 0.96 }}
      >
        {isOpen ? (
          <XIcon className="h-4 w-4" />
        ) : (
          <MessageCircleIcon className="h-4 w-4" />
        )}
        <span className="hidden sm:inline">mAI Assistant</span>
      </motion.button>
    </>
  );
}
