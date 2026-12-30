"use client";

import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import type {
  MayAttachment,
  MayReplyTarget,
} from "@/components/may/may-composer";
import {
  INITIAL_MAY_COMPUTER_STATUS,
  type MayComputerApiResponse,
  type MayComputerStatusState,
  type MayThreadPayload,
  mergeComputerApiStatus,
} from "@/components/may/may-shell-types";
import type { MayActivityState } from "@/lib/may/activity";
import {
  type MayFollowupsPart,
  type MayReplyPart,
  type MayThreadMessage,
  resolveMayDisplayName,
} from "@/lib/may/contracts";

/**
 * Gestion du chargement, de la pagination, des liens profonds et du streaming
 * SSE du fil May.
 */
export function useMayThreadStream({
  deepApprovalId,
  deepDate,
  deepMessageId,
  scrollContainerRef,
  messagesEndRef,
}: {
  deepApprovalId: string | null;
  deepDate: string | null;
  deepMessageId: string | null;
  messagesEndRef: RefObject<HTMLDivElement | null>;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
}): {
  accessError: "free" | "flag" | "auth" | "error" | null;
  animatedMessageIds: Set<string>;
  computerStatus: MayComputerStatusState;
  dailyOpenTriggeredRef: RefObject<boolean>;
  handleScroll: () => void;
  handleSend: (params: {
    attachments: MayAttachment[];
    replyTo?: MayReplyTarget | null;
    text: string;
  }) => Promise<boolean>;
  handleStop: () => void;
  hasMoreBefore: boolean;
  highlightedId: string | null;
  jumpToAround: (target: {
    date?: string;
    messageId?: string;
  }) => Promise<void>;
  liveActivity: MayActivityState | null;
  loading: boolean;
  loadingOlder: boolean;
  loadOlderMessages: () => Promise<void>;
  loadThread: () => Promise<void>;
  messages: MayThreadMessage[];
  scrollToBottom: (smooth?: boolean) => void;
  setMessages: Dispatch<SetStateAction<MayThreadMessage[]>>;
  showScrollBottom: boolean;
  streamMayResponse: (
    endpoint: string,
    body: Record<string, unknown>,
    targetMessageId?: string
  ) => Promise<"accepted" | "rejected" | "stream_error">;
  streamingMessageId: string | null;
  thread: MayThreadPayload | null;
} {
  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<
    "free" | "flag" | "auth" | "error" | null
  >(null);
  const [thread, setThread] = useState<MayThreadPayload | null>(null);
  const [messages, setMessages] = useState<MayThreadMessage[]>([]);
  const [hasMoreBefore, setHasMoreBefore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(
    null
  );
  const [liveActivity, setLiveActivity] = useState<MayActivityState | null>(
    null
  );
  const [animatedMessageIds, setAnimatedMessageIds] = useState<Set<string>>(
    () => new Set()
  );
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [computerStatus, setComputerStatus] = useState<MayComputerStatusState>(
    INITIAL_MAY_COMPUTER_STATUS
  );

  const abortControllerRef = useRef<AbortController | null>(null);
  const streamEntryLockRef = useRef(false);
  const threadRequestGenRef = useRef(0);
  const streamingRef = useRef(false);
  const mountedRef = useRef(true);
  const dailyOpenTriggeredRef = useRef(false);
  const initialScrollDoneRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      streamEntryLockRef.current = false;
      streamingRef.current = false;
    };
  }, []);

  const markMessageAnimated = useCallback((id: string) => {
    setAnimatedMessageIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const scrollToBottom = useCallback(
    (smooth = true) => {
      const el = scrollContainerRef.current;
      if (el) {
        if (smooth) {
          el.scrollTo({ behavior: "smooth", top: el.scrollHeight });
        } else {
          el.scrollTop = el.scrollHeight;
        }
      }
      messagesEndRef.current?.scrollIntoView({
        behavior: smooth ? "smooth" : "auto",
        block: "end",
      });
    },
    [messagesEndRef, scrollContainerRef]
  );

  const loadThread = useCallback(async () => {
    const requestGen = ++threadRequestGenRef.current;
    try {
      const res = await fetch("/api/may/thread", { cache: "no-store" });
      if (!mountedRef.current || requestGen !== threadRequestGenRef.current) {
        return;
      }
      if (res.status === 401) {
        setAccessError("auth");
        return;
      }
      if (res.status === 402 || res.status === 403) {
        const body = (await res.json().catch(() => ({}))) as {
          code?: string;
        };
        if (!mountedRef.current || requestGen !== threadRequestGenRef.current) {
          return;
        }
        setAccessError(body.code === "plan_required" ? "free" : "flag");
        return;
      }
      if (!res.ok) {
        setAccessError("error");
        return;
      }
      const data = (await res.json()) as MayThreadPayload;
      if (!mountedRef.current || requestGen !== threadRequestGenRef.current) {
        return;
      }
      setAccessError(null);
      setThread(data);
      // BUG-18 : ne jamais écraser les messages optimistes / en streaming
      // lorsqu'une lecture du fil résout pendant une génération active.
      if (streamingRef.current) {
        setMessages((prev) => {
          const prevIds = new Set(prev.map((m) => m.id));
          const missing = data.messages.filter((m) => !prevIds.has(m.id));
          return missing.length > 0 ? [...missing, ...prev] : prev;
        });
      } else {
        setMessages(data.messages);
      }
      setHasMoreBefore(data.hasMore);
      setNextCursor(data.nextCursor);

      if (data.hasOnboarding && data.settings.lifecycleState === "active") {
        void fetch("/api/may/computer", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((c: MayComputerApiResponse | null) => {
            if (!c || !mountedRef.current) return;
            setComputerStatus((prev) => mergeComputerApiStatus(prev, c));
          })
          .catch(() => {});
      }
    } catch {
      if (mountedRef.current && requestGen === threadRequestGenRef.current) {
        setAccessError("error");
      }
    } finally {
      if (mountedRef.current && requestGen === threadRequestGenRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadThread();
  }, [loadThread]);

  // À l'ouverture de May, positionne directement la vue sur le message le plus
  // récent (sauf si l'URL pointe explicitement vers un lien profond).
  useEffect(() => {
    if (loading || initialScrollDoneRef.current || messages.length === 0) {
      return;
    }
    initialScrollDoneRef.current = true;
    if (deepMessageId || deepDate || deepApprovalId) {
      return;
    }
    const raf = window.requestAnimationFrame(() => scrollToBottom(false));
    const timer = window.setTimeout(() => scrollToBottom(false), 80);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [
    deepApprovalId,
    deepDate,
    deepMessageId,
    loading,
    messages.length,
    scrollToBottom,
  ]);

  const triggerDailyOpen = useCallback(async () => {
    if (dailyOpenTriggeredRef.current || streamEntryLockRef.current) return;
    dailyOpenTriggeredRef.current = true;
    const timezone =
      Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris";
    const now = new Date();
    const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

    // BUG-18 : contrôleur partagé pour que Stop / démontage coupent aussi le briefing.
    const controller = new AbortController();
    abortControllerRef.current?.abort();
    abortControllerRef.current = controller;
    streamEntryLockRef.current = true;
    streamingRef.current = true;
    let tempId: string | null = null;

    try {
      const res = await fetch("/api/may/open", {
        body: JSON.stringify({ localDate, timezone }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
        signal: controller.signal,
      });
      if (
        !res.ok ||
        !mountedRef.current ||
        abortControllerRef.current !== controller
      ) {
        return;
      }

      const contentType = res.headers.get("content-type") ?? "";
      if (contentType.includes("text/event-stream") && res.body) {
        tempId = `briefing-stream-${Date.now()}`;
        const activeTempId = tempId;
        markMessageAnimated(activeTempId);
        setStreamingMessageId(activeTempId);
        setMessages((prev) => [
          ...prev,
          {
            attachments: [],
            createdAt: new Date().toISOString(),
            favorited: false,
            id: activeTempId,
            parts: [{ text: "", type: "text" }],
            pinned: false,
            reactions: [],
            role: "assistant",
          },
        ]);
        requestAnimationFrame(() => scrollToBottom(true));

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let accumulated = "";
        let buffer = "";
        while (!controller.signal.aborted && mountedRef.current) {
          const { done, value } = await reader.read();
          if (done || controller.signal.aborted) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            const raw = line.slice(5).trim();
            if (!raw || raw === "[DONE]") continue;
            try {
              const evt = JSON.parse(raw) as {
                delta?: string;
                done?: boolean;
                text?: string;
              };
              if (typeof evt.delta === "string") {
                accumulated += evt.delta;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === activeTempId
                      ? { ...m, parts: [{ text: accumulated, type: "text" }] }
                      : m
                  )
                );
              }
            } catch {
              // Ignorer ligne non JSON
            }
          }
        }
        if (abortControllerRef.current === controller) {
          streamingRef.current = false;
          setStreamingMessageId(null);
          await loadThread();
        }
      } else {
        const data = (await res.json().catch(() => null)) as {
          created?: boolean;
        } | null;
        if (data?.created && abortControllerRef.current === controller) {
          streamingRef.current = false;
          await loadThread();
        }
      }
    } catch (err) {
      if (
        (err as Error)?.name === "AbortError" &&
        tempId &&
        mountedRef.current
      ) {
        setMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...m, interrupted: true } : m))
        );
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        streamEntryLockRef.current = false;
        streamingRef.current = false;
        if (mountedRef.current) {
          setStreamingMessageId(null);
        }
      }
    }
  }, [loadThread, markMessageAnimated, scrollToBottom]);

  useEffect(() => {
    if (
      thread?.hasOnboarding &&
      thread.settings.lifecycleState === "active" &&
      !thread.quota.exhausted
    ) {
      void triggerDailyOpen();
    }
  }, [thread, triggerDailyOpen]);

  const jumpToAround = useCallback(
    async (target: { date?: string; messageId?: string }) => {
      const requestGen = ++threadRequestGenRef.current;
      const params = new URLSearchParams();
      if (target.messageId) params.set("messageId", target.messageId);
      if (target.date) params.set("date", target.date);
      try {
        const res = await fetch(
          `/api/may/messages/around?${params.toString()}`
        );
        if (
          !res.ok ||
          !mountedRef.current ||
          requestGen !== threadRequestGenRef.current
        ) {
          return;
        }
        const data = (await res.json()) as {
          anchorMessageId: string | null;
          hasMoreBefore: boolean;
          messages: MayThreadMessage[];
        };
        if (!mountedRef.current || requestGen !== threadRequestGenRef.current) {
          return;
        }
        if (data.messages.length > 0 && !streamingRef.current) {
          setMessages(data.messages);
          setHasMoreBefore(data.hasMoreBefore);
          setNextCursor(data.messages[0]?.id ?? null);
          if (data.anchorMessageId) {
            setHighlightedId(data.anchorMessageId);
            setTimeout(() => {
              document
                .getElementById(`may-msg-${data.anchorMessageId}`)
                ?.scrollIntoView({ behavior: "smooth", block: "center" });
            }, 80);
            setTimeout(() => setHighlightedId(null), 3500);
          }
        }
      } catch {
        if (mountedRef.current && requestGen === threadRequestGenRef.current) {
          toast.error("Impossible d'accéder à cet emplacement du fil.");
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!thread?.hasOnboarding) return;
    if (deepMessageId) {
      void jumpToAround({ messageId: deepMessageId });
    } else if (deepDate) {
      void jumpToAround({ date: deepDate });
    } else if (deepApprovalId) {
      setTimeout(() => {
        document
          .querySelector(`[data-approval-id="${deepApprovalId}"]`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 150);
    }
  }, [
    deepApprovalId,
    deepDate,
    deepMessageId,
    jumpToAround,
    thread?.hasOnboarding,
  ]);

  const loadOlderMessages = useCallback(async () => {
    if (!hasMoreBefore || !nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    const container = scrollContainerRef.current;
    const prevScrollHeight = container?.scrollHeight ?? 0;
    const prevScrollTop = container?.scrollTop ?? 0;
    try {
      const res = await fetch(
        `/api/may/messages?cursor=${encodeURIComponent(nextCursor)}&direction=before&limit=40`
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        hasMore: boolean;
        messages: MayThreadMessage[];
        nextCursor: string | null;
      };
      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const older = data.messages.filter((m) => !existingIds.has(m.id));
        return [...older, ...prev];
      });
      setHasMoreBefore(data.hasMore);
      setNextCursor(data.nextCursor);

      requestAnimationFrame(() => {
        if (container) {
          const delta = container.scrollHeight - prevScrollHeight;
          container.scrollTop = prevScrollTop + delta;
        }
      });
    } finally {
      setLoadingOlder(false);
    }
  }, [hasMoreBefore, loadingOlder, nextCursor, scrollContainerRef]);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (el.scrollTop < 120 && hasMoreBefore && !loadingOlder) {
      void loadOlderMessages();
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 380);
  }, [hasMoreBefore, loadOlderMessages, loadingOlder, scrollContainerRef]);

  const streamMayResponse = useCallback(
    async (
      endpoint: string,
      body: Record<string, unknown>,
      targetMessageId?: string
    ): Promise<"accepted" | "rejected" | "stream_error"> => {
      // BUG-18 : garde d'entrée synchrone empêchant deux streams concurrents.
      if (streamEntryLockRef.current) {
        return "rejected";
      }
      streamEntryLockRef.current = true;
      streamingRef.current = true;
      threadRequestGenRef.current += 1;

      const controller = new AbortController();
      abortControllerRef.current = controller;

      const assistantTempId = targetMessageId ?? `may-stream-${Date.now()}`;
      if (!targetMessageId) {
        markMessageAnimated(assistantTempId);
      }
      setStreamingMessageId(assistantTempId);
      setLiveActivity({ kind: "thinking", label: "Réflexion…" });

      if (!targetMessageId) {
        setMessages((prev) => [
          ...prev,
          {
            attachments: [],
            createdAt: new Date().toISOString(),
            favorited: false,
            id: assistantTempId,
            parts: [{ text: "", type: "text" }],
            pinned: false,
            reactions: [],
            role: "assistant",
          },
        ]);
        requestAnimationFrame(() => scrollToBottom(true));
      }

      let accumulated = "";
      let liveFollowups: MayFollowupsPart | null = null;
      let accepted = false;
      try {
        const res = await fetch(endpoint, {
          body: JSON.stringify(body),
          headers: { "Content-Type": "application/json" },
          method: "POST",
          signal: controller.signal,
        });

        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as {
            message?: string;
          };
          toast.error(
            err.message ||
              "May n'a pas pu répondre pour le moment. Veuillez réessayer."
          );
          if (!targetMessageId) {
            setMessages((prev) => prev.filter((m) => m.id !== assistantTempId));
          }
          await loadThread();
          return "rejected";
        }

        accepted = true;
        if (!res.body) {
          await loadThread();
          return "accepted";
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            const raw = line.slice(5).trim();
            if (!raw || raw === "[DONE]") continue;
            try {
              const evt = JSON.parse(raw) as {
                activity?: MayActivityState;
                delta?: string;
                followups?: MayFollowupsPart;
                messageId?: string;
                type?: string;
              };
              if (
                evt.activity &&
                typeof evt.activity.label === "string" &&
                evt.activity.label.trim()
              ) {
                setLiveActivity({
                  kind: evt.activity.kind,
                  label: evt.activity.label,
                });
              }
              if (evt.followups && Array.isArray(evt.followups.options)) {
                liveFollowups = evt.followups;
                const fp = liveFollowups;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantTempId
                      ? {
                          ...m,
                          parts: [
                            ...(accumulated
                              ? [{ text: accumulated, type: "text" }]
                              : []),
                            fp,
                          ],
                        }
                      : m
                  )
                );
              }
              if (typeof evt.delta === "string") {
                accumulated += evt.delta;
                const fp = liveFollowups;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantTempId
                      ? {
                          ...m,
                          parts: [
                            { text: accumulated, type: "text" },
                            ...(fp ? [fp] : []),
                          ],
                        }
                      : m
                  )
                );
              }
            } catch {
              // Ignorer chunk non JSON
            }
          }
        }

        if (abortControllerRef.current === controller) {
          streamingRef.current = false;
        }
        await loadThread();
        requestAnimationFrame(() => scrollToBottom(true));
        return "accepted";
      } catch (error) {
        if ((error as Error)?.name === "AbortError") {
          if (mountedRef.current) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantTempId
                  ? {
                      ...m,
                      interrupted: true,
                      parts: [
                        {
                          text: accumulated || "Réponse interrompue.",
                          type: "text",
                        },
                      ],
                    }
                  : m
              )
            );
          }
          return "accepted";
        }
        if (mountedRef.current) {
          toast.error(
            `Une erreur réseau a interrompu la réponse de ${resolveMayDisplayName(thread?.settings?.displayName)}.`
          );
        }
        if (accepted) {
          if (abortControllerRef.current === controller) {
            streamingRef.current = false;
            await loadThread();
          }
          return "stream_error";
        }
        return "rejected";
      } finally {
        // BUG-18 : ne nettoyer que si ce contrôleur est toujours le courant.
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          streamEntryLockRef.current = false;
          streamingRef.current = false;
          if (mountedRef.current) {
            setStreamingMessageId(null);
            setLiveActivity(null);
            setComputerStatus((prev) =>
              prev.queuePosition
                ? prev
                : {
                    ...prev,
                    active: false,
                    site: null,
                    stepSummary: null,
                  }
            );
          }
        }
      }
    },
    [
      loadThread,
      markMessageAnimated,
      scrollToBottom,
      thread?.settings?.displayName,
    ]
  );

  const handleSend = useCallback(
    async ({
      attachments,
      replyTo,
      text,
    }: {
      attachments: MayAttachment[];
      replyTo?: MayReplyTarget | null;
      text: string;
    }) => {
      if (streamEntryLockRef.current) {
        return false;
      }
      const optimisticId = `user-${Date.now()}`;
      markMessageAnimated(optimisticId);
      const replyPart: MayReplyPart | null = replyTo
        ? {
            replyToExcerpt: replyTo.excerpt,
            replyToMessageId: replyTo.messageId,
            replyToRole: replyTo.role,
            type: "data-may-reply",
          }
        : null;
      const userParts: unknown[] = [
        ...(replyPart ? [replyPart] : []),
        ...(text ? [{ text, type: "text" }] : []),
        ...attachments.map((a) => ({
          filename: a.name,
          mediaType: a.mediaType,
          type: "file",
          url: a.url,
        })),
      ];

      setMessages((prev) => [
        ...prev,
        {
          attachments,
          createdAt: new Date().toISOString(),
          favorited: false,
          id: optimisticId,
          parts: userParts,
          pinned: false,
          reactions: [],
          role: "user",
        },
      ]);
      requestAnimationFrame(() => scrollToBottom(true));

      const outcome = await streamMayResponse("/api/may/messages", {
        attachments,
        clientMessageId: optimisticId,
        ...(replyTo ? { replyTo: { messageId: replyTo.messageId } } : {}),
        text,
      });
      if (outcome === "rejected") {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
        return false;
      }
      return true;
    },
    [markMessageAnimated, scrollToBottom, streamMayResponse]
  );

  const handleStop = useCallback(() => {
    const hadActiveStream =
      abortControllerRef.current !== null ||
      streamEntryLockRef.current ||
      streamingMessageId !== null;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    streamEntryLockRef.current = false;
    streamingRef.current = false;
    setStreamingMessageId(null);
    setLiveActivity(null);
    if (
      hadActiveStream ||
      computerStatus.active ||
      computerStatus.queuePosition
    ) {
      void fetch("/api/may/computer/cancel", { method: "POST" }).catch(
        () => {}
      );
      setComputerStatus((prev) => ({
        ...prev,
        active: false,
        estimatedWaitSeconds: null,
        queuePosition: null,
        site: null,
        stepSummary: null,
      }));
    }
  }, [computerStatus.active, computerStatus.queuePosition, streamingMessageId]);

  return {
    accessError,
    animatedMessageIds,
    computerStatus,
    dailyOpenTriggeredRef,
    handleScroll,
    handleSend,
    handleStop,
    hasMoreBefore,
    highlightedId,
    jumpToAround,
    liveActivity,
    loading,
    loadingOlder,
    loadOlderMessages,
    loadThread,
    messages,
    scrollToBottom,
    setMessages,
    showScrollBottom,
    streamMayResponse,
    streamingMessageId,
    thread,
  };
}
