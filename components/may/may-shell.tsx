"use client";

import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  PinIcon,
  SearchIcon,
  SettingsIcon,
} from "@mdevs/icons";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { Shimmer } from "@/components/ai-elements/shimmer";
import {
  computeMessageGroupPosition,
  formatCenteredTimestamp,
  shouldShowCenteredTimestamp,
} from "@/components/common/message-bubble";
import {
  MayAvatar,
  type MayAvatarState,
  type MayMood,
} from "@/components/may/may-avatar";
import { type MayAttachment, MayComposer } from "@/components/may/may-composer";
import { MayMessageItem } from "@/components/may/may-message";
import { MayOnboarding } from "@/components/may/may-onboarding";
import { MaySidePanel } from "@/components/may/may-panels";
import { Button } from "@/components/ui/button";
import { useMayNativePush } from "@/hooks/use-may-native-push";
import { type MaySyncEvent, useMaySync } from "@/hooks/use-may-sync";
import { MAI_UPGRADE_URL } from "@/lib/constants";
import type {
  MayReactionView,
  MaySettingsDTO,
  MayThreadMessage,
} from "@/lib/may/contracts";
import { cn } from "@/lib/utils";

type ThreadPayload = {
  activeBackgroundTasks: number;
  chatId: string | null;
  hasMore: boolean;
  hasOnboarding: boolean;
  latestBriefing: {
    id: string;
    kind: string;
    localDate: string;
    messageId: string | null;
    status: string;
  } | null;
  messages: MayThreadMessage[];
  nextCursor: string | null;
  quota: {
    alertPercent: number;
    exhausted: boolean;
    limit: number;
    percent: number;
    resetAt: string;
    used: number;
  };
  settings: MaySettingsDTO;
  urgentUnreadCount: number;
};

export function MayShell() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const deepMessageId = searchParams.get("message");
  const deepDate = searchParams.get("date");
  const deepApprovalId = searchParams.get("approval");

  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<
    "free" | "flag" | "auth" | "error" | null
  >(null);
  const [thread, setThread] = useState<ThreadPayload | null>(null);
  const [messages, setMessages] = useState<MayThreadMessage[]>([]);
  const [hasMoreBefore, setHasMoreBefore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(
    null
  );
  const [animatedMessageIds, setAnimatedMessageIds] = useState<Set<string>>(
    () => new Set()
  );
  const [panelMode, setPanelMode] = useState<"search" | "pins" | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const markMessageAnimated = useCallback((id: string) => {
    setAnimatedMessageIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);
  const [computerStatus, setComputerStatus] = useState<{
    active: boolean;
    estimatedWaitSeconds: number | null;
    incidentMessage: string | null;
    queuePosition: number | null;
    site: string | null;
    stepSummary: string | null;
  }>({
    active: false,
    estimatedWaitSeconds: null,
    incidentMessage: null,
    queuePosition: null,
    site: null,
    stepSummary: null,
  });
  const [headerMoodFlash, setHeaderMoodFlash] = useState<MayMood | null>(null);
  const moodFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (moodFlashTimerRef.current) clearTimeout(moodFlashTimerRef.current);
    },
    []
  );

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const dailyOpenTriggeredRef = useRef(false);
  const initialScrollDoneRef = useRef(false);

  useMayNativePush({
    enabled: Boolean(thread?.hasOnboarding),
    onDeepLink: (path) => router.push(path),
  });

  const scrollToBottom = useCallback((smooth = true) => {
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
  }, []);

  const loadThread = useCallback(async () => {
    try {
      const res = await fetch("/api/may/thread", { cache: "no-store" });
      if (res.status === 401) {
        setAccessError("auth");
        return;
      }
      if (res.status === 402 || res.status === 403) {
        const body = (await res.json().catch(() => ({}))) as {
          code?: string;
        };
        setAccessError(body.code === "plan_required" ? "free" : "flag");
        return;
      }
      if (!res.ok) {
        setAccessError("error");
        return;
      }
      const data = (await res.json()) as ThreadPayload;
      setAccessError(null);
      setThread(data);
      setMessages(data.messages);
      setHasMoreBefore(data.hasMore);
      setNextCursor(data.nextCursor);

      if (data.hasOnboarding && data.settings.lifecycleState === "active") {
        void fetch("/api/may/computer", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then(
            (
              c: {
                available?: boolean;
                incidentMessage?: string | null;
                queue?: {
                  estimatedWaitSeconds: number;
                  position: number;
                  status: string;
                } | null;
                session?: {
                  lastActivityAt?: string | null;
                  status: string;
                  updatedAt?: string | null;
                } | null;
              } | null
            ) => {
              if (!c) return;
              const sessionTs = Date.parse(
                c.session?.lastActivityAt ?? c.session?.updatedAt ?? ""
              );
              const sessionFresh =
                !Number.isFinite(sessionTs) ||
                Date.now() - sessionTs < 5 * 60_000;
              const sessActive =
                sessionFresh &&
                (c.session?.status === "starting" ||
                  c.session?.status === "active" ||
                  c.session?.status === "queued");
              setComputerStatus((prev) => ({
                ...prev,
                active: Boolean(sessActive),
                estimatedWaitSeconds:
                  c.queue?.status === "waiting"
                    ? c.queue.estimatedWaitSeconds
                    : null,
                incidentMessage:
                  c.available === false
                    ? (c.incidentMessage ??
                      "L'ordinateur de May est momentanément indisponible. Je continue sans ordinateur dès que possible.")
                    : null,
                queuePosition:
                  c.queue?.status === "waiting" ? c.queue.position : null,
              }));
            }
          )
          .catch(() => {});
      }
    } catch {
      setAccessError("error");
    } finally {
      setLoading(false);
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

  // Ouverture quotidienne atomique (POST /api/may/open) une fois l'onboarding terminé
  const triggerDailyOpen = useCallback(async () => {
    if (dailyOpenTriggeredRef.current) return;
    dailyOpenTriggeredRef.current = true;
    const timezone =
      Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris";
    const now = new Date();
    const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

    try {
      const res = await fetch("/api/may/open", {
        body: JSON.stringify({ localDate, timezone }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!res.ok) return;

      const contentType = res.headers.get("content-type") ?? "";
      if (contentType.includes("text/event-stream") && res.body) {
        const tempId = `briefing-stream-${Date.now()}`;
        markMessageAnimated(tempId);
        setStreamingMessageId(tempId);
        setMessages((prev) => [
          ...prev,
          {
            attachments: [],
            createdAt: new Date().toISOString(),
            favorited: false,
            id: tempId,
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
                delta?: string;
                done?: boolean;
                text?: string;
              };
              if (typeof evt.delta === "string") {
                accumulated += evt.delta;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === tempId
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
        setStreamingMessageId(null);
        await loadThread();
      } else {
        const data = (await res.json().catch(() => null)) as {
          created?: boolean;
        } | null;
        if (data?.created) {
          await loadThread();
        }
      }
    } catch {
      setStreamingMessageId(null);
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

  // Navigation vers lien profond (?message= ou ?date= ou ?approval=)
  const jumpToAround = useCallback(
    async (target: { date?: string; messageId?: string }) => {
      const params = new URLSearchParams();
      if (target.messageId) params.set("messageId", target.messageId);
      if (target.date) params.set("date", target.date);
      try {
        const res = await fetch(
          `/api/may/messages/around?${params.toString()}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          anchorMessageId: string | null;
          hasMoreBefore: boolean;
          messages: MayThreadMessage[];
        };
        if (data.messages.length > 0) {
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
        toast.error("Impossible d'accéder à cet emplacement du fil.");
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

  // Synchronisation multi-appareils SSE + repli polling SWR adaptatif
  const handleSyncEvent = useCallback(
    (event: MaySyncEvent) => {
      if (event.type === "computer_step" && event.payload) {
        const status = String(event.payload.status ?? "");
        const summary =
          typeof event.payload.summary === "string"
            ? event.payload.summary
            : null;
        const site =
          typeof event.payload.site === "string" ? event.payload.site : null;
        const isDone = status === "cancelled" || status === "completed";
        setComputerStatus((prev) => ({
          ...prev,
          active: !isDone && Boolean(summary),
          queuePosition: isDone ? null : prev.queuePosition,
          site: isDone ? null : site,
          stepSummary: isDone ? null : summary,
        }));
        return;
      }
      if (event.type === "computer_queue" && event.payload) {
        const status = String(event.payload.status ?? "");
        const position = Number(event.payload.position ?? 0);
        const estimatedWaitSeconds = Number(
          event.payload.estimatedWaitSeconds ?? 0
        );
        setComputerStatus((prev) => ({
          ...prev,
          active: status === "waiting",
          estimatedWaitSeconds:
            status === "waiting" ? estimatedWaitSeconds : null,
          queuePosition: status === "waiting" && position > 0 ? position : null,
        }));
        return;
      }
      if (event.type === "computer_incident" && event.payload) {
        const incMsg =
          typeof event.payload.message === "string"
            ? event.payload.message
            : null;
        setComputerStatus((prev) => ({
          ...prev,
          active: false,
          incidentMessage: event.payload?.status === "open" ? incMsg : null,
        }));
        return;
      }
      if (event.type === "reaction_updated" && event.payload) {
        const msgId = String(event.payload.messageId ?? "");
        const nextReactions = event.payload.reactions as MayReactionView[];
        if (msgId && Array.isArray(nextReactions)) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId ? { ...m, reactions: nextReactions } : m
            )
          );
        }
        return;
      }
      if (event.type === "message_deleted" && event.payload?.messageId) {
        const deletedId = String(event.payload.messageId);
        setMessages((prev) => prev.filter((m) => m.id !== deletedId));
        return;
      }
      if (event.type === "pin_updated" && event.payload?.messageId) {
        const msgId = String(event.payload.messageId);
        const kind = event.payload.kind;
        const active = Boolean(event.payload.active);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? {
                  ...m,
                  ...(kind === "pin" ? { pinned: active } : {}),
                  ...(kind === "favorite" ? { favorited: active } : {}),
                }
              : m
          )
        );
        return;
      }
      if (event.type === "briefing_ready") {
        setHeaderMoodFlash("contente");
        if (moodFlashTimerRef.current) clearTimeout(moodFlashTimerRef.current);
        moodFlashTimerRef.current = setTimeout(() => {
          setHeaderMoodFlash(null);
        }, 6000);
        void loadThread();
        return;
      }
      void loadThread();
    },
    [loadThread]
  );

  useMaySync({
    enabled: Boolean(thread?.hasOnboarding && !streamingMessageId),
    onEvent: handleSyncEvent,
    onFallbackPoll: () => {
      if (!streamingMessageId) {
        void loadThread();
      }
    },
  });

  // Chargement historique vers le haut en préservant la position de défilement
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
  }, [hasMoreBefore, loadingOlder, nextCursor]);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (el.scrollTop < 120 && hasMoreBefore && !loadingOlder) {
      void loadOlderMessages();
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 380);
  }, [hasMoreBefore, loadOlderMessages, loadingOlder]);

  const streamMayResponse = useCallback(
    async (
      endpoint: string,
      body: Record<string, unknown>,
      targetMessageId?: string
    ): Promise<"accepted" | "rejected" | "stream_error"> => {
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const assistantTempId = targetMessageId ?? `may-stream-${Date.now()}`;
      if (!targetMessageId) {
        markMessageAnimated(assistantTempId);
      }
      setStreamingMessageId(assistantTempId);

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
                delta?: string;
                messageId?: string;
                type?: string;
              };
              if (typeof evt.delta === "string") {
                accumulated += evt.delta;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantTempId
                      ? { ...m, parts: [{ text: accumulated, type: "text" }] }
                      : m
                  )
                );
              }
            } catch {
              // Ignorer chunk non JSON
            }
          }
        }

        await loadThread();
        requestAnimationFrame(() => scrollToBottom(true));
        return "accepted";
      } catch (error) {
        if ((error as Error)?.name === "AbortError") {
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
          return "accepted";
        }
        toast.error("Une erreur réseau a interrompu la réponse de May.");
        if (accepted) {
          await loadThread();
          return "stream_error";
        }
        return "rejected";
      } finally {
        abortControllerRef.current = null;
        setStreamingMessageId(null);
      }
    },
    [loadThread, markMessageAnimated, scrollToBottom]
  );

  const handleSend = useCallback(
    async ({
      attachments,
      text,
    }: {
      attachments: MayAttachment[];
      text: string;
    }) => {
      const optimisticId = `user-${Date.now()}`;
      markMessageAnimated(optimisticId);
      const userParts: unknown[] = [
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
      abortControllerRef.current !== null || streamingMessageId !== null;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setStreamingMessageId(null);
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

  const handleToggleReaction = useCallback(
    async (messageId: string, emoji: string, currentlyHasUser: boolean) => {
      // Mise à jour optimiste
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
    [loadThread]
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
    []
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
    []
  );

  const handleDelete = useCallback(async (messageId: string) => {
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
  }, []);

  const handleRegenerate = useCallback(
    async (messageId: string) => {
      await streamMayResponse(
        `/api/may/messages/${encodeURIComponent(messageId)}/regenerate`,
        {},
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
        toast.error("Impossible d'exporter vos données May.");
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
      toast.success("Export complet May téléchargé.");
    } catch {
      toast.error("L'export May a échoué.");
    }
  }, []);

  const statusIndicator = useMemo<{
    avatarState: MayAvatarState;
    dot: string;
    label: string;
    mood?: MayMood;
  } | null>(() => {
    if (!thread) return null;
    if (
      thread.settings.lifecycleState === "frozen" ||
      thread.settings.lifecycleState === "deletion_scheduled"
    ) {
      return { avatarState: "idle", dot: "bg-warning", label: "Gelée" };
    }
    if (thread.quota.exhausted) {
      return {
        avatarState: "idle",
        dot: "bg-destructive",
        label: "Quota épuisé",
      };
    }
    if (streamingMessageId) {
      const currentStream = messages.find((m) => m.id === streamingMessageId);
      const hasText = Boolean(
        currentStream?.parts?.some(
          (p) =>
            typeof p === "object" &&
            p !== null &&
            (p as { type?: unknown }).type === "text" &&
            String((p as { text?: unknown }).text ?? "").trim().length > 0
        )
      );
      return hasText
        ? {
            avatarState: "streaming",
            dot: "bg-foreground animate-pulse",
            label: "Écrit…",
            mood: "recherche",
          }
        : {
            avatarState: "thinking",
            dot: "bg-info animate-pulse",
            label: "Réfléchit…",
            mood: "recherche",
          };
    }
    if (computerStatus.active || computerStatus.queuePosition) {
      return {
        avatarState: "working",
        dot: "bg-info animate-pulse",
        label: computerStatus.queuePosition ? "En file…" : "Ordinateur actif",
        mood: "pc",
      };
    }
    if (thread.activeBackgroundTasks > 0) {
      return {
        avatarState: "working",
        dot: "bg-info animate-pulse",
        label: "Tâche en cours",
        mood: "pc",
      };
    }
    return {
      avatarState: "idle",
      dot: "bg-success",
      label: "Disponible",
      mood: headerMoodFlash ?? undefined,
    };
  }, [
    computerStatus.active,
    computerStatus.queuePosition,
    headerMoodFlash,
    messages,
    streamingMessageId,
    thread,
  ]);

  // ── États spéciaux ──────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex h-[100dvh] w-full flex-col items-center justify-center gap-4 bg-background px-4">
        <motion.div
          animate={{ opacity: 1, scale: 1 }}
          className="flex flex-col items-center gap-3"
          initial={{ opacity: 0, scale: 0.94 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        >
          <MayAvatar
            mood="coucou"
            priority
            state="breathing"
            variant="onboarding"
          />
          <Shimmer as="p" className="text-xs font-medium" duration={1.4}>
            Ouverture de May…
          </Shimmer>
        </motion.div>
      </div>
    );
  }

  if (accessError === "auth") {
    return (
      <div className="flex h-[100dvh] w-full flex-col items-center justify-center bg-background px-4 text-center">
        <motion.div
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col items-center gap-4"
          initial={{ opacity: 0, y: 10 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
        >
          <MayAvatar
            interactive
            mood="coucou"
            state="breathing"
            variant="onboarding"
          />
          <h1 className="text-xl font-semibold">
            Connectez-vous pour retrouver May
          </h1>
          <Button asChild>
            <Link href="/login">Se connecter</Link>
          </Button>
        </motion.div>
      </div>
    );
  }

  if (accessError === "free") {
    return (
      <div className="flex min-h-[100dvh] w-full flex-col items-center justify-center bg-background px-4 py-12">
        <motion.div
          animate={{ opacity: 1, scale: 1, y: 0 }}
          className="surface-card max-w-lg space-y-5 text-center"
          initial={{ opacity: 0, scale: 0.98, y: 12 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="flex justify-center">
            <MayAvatar
              interactive
              mood="coucou"
              priority
              state="breathing"
              variant="hero"
            />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight">
              Rencontrez May
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Votre assistante personnelle et compagne conversationnelle dans un
              fil unique infini : briefing quotidien à la première ouverture,
              revue de vos plugins, mémoire partagée, tâches en arrière-plan et
              réactions emoji.
            </p>
          </div>
          <p className="surface-muted text-xs text-muted-foreground">
            May est incluse à l&apos;identique dans les forfaits{" "}
            <strong className="text-foreground">Plus, Pro et Max</strong> (seul
            le quota global diffère).
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild variant="outline">
              <Link href="/">Retour à Chat</Link>
            </Button>
            <Button asChild>
              <Link href={MAI_UPGRADE_URL}>Découvrir les forfaits</Link>
            </Button>
          </div>
        </motion.div>
      </div>
    );
  }

  if (accessError === "flag" || accessError === "error" || !thread) {
    return (
      <div className="flex h-[100dvh] w-full flex-col items-center justify-center bg-background px-4 text-center">
        <motion.div
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col items-center gap-4"
          initial={{ opacity: 0, y: 10 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        >
          <MayAvatar state="breathing" variant="onboarding" />
          <h1 className="text-lg font-semibold">
            {accessError === "flag"
              ? "May arrive bientôt sur votre compte"
              : "Impossible d'ouvrir May pour le moment"}
          </h1>
          <p className="max-w-md text-sm text-muted-foreground">
            {accessError === "flag"
              ? "May est actuellement en phase d'accès progressif avant son ouverture générale."
              : "Une erreur temporaire est survenue. Réessayez dans quelques instants."}
          </p>
          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link href="/">Retour à Chat</Link>
            </Button>
            {accessError === "error" ? (
              <Button onClick={() => void loadThread()} type="button">
                Réessayer
              </Button>
            ) : null}
          </div>
        </motion.div>
      </div>
    );
  }

  // Onboarding obligatoire avant le premier fil (jamais rejoué une fois terminé)
  if (!thread.hasOnboarding) {
    return (
      <MayOnboarding
        initialTimezone={thread.settings.timezone}
        onCompleted={async () => {
          dailyOpenTriggeredRef.current = false;
          await loadThread();
        }}
      />
    );
  }

  const isFrozen =
    thread.settings.lifecycleState === "frozen" ||
    thread.settings.lifecycleState === "deletion_scheduled";
  const isQuotaExhausted = thread.quota.exhausted;
  const composerDisabled = isFrozen || isQuotaExhausted;
  const composerDisabledReason = isFrozen
    ? "May est gelée suite au passage au forfait Free. Vous pouvez relire, rechercher et exporter votre fil, ou réactiver un forfait payant."
    : isQuotaExhausted
      ? "Votre quota hebdomadaire est épuisé. May reprendra automatiquement dès son renouvellement."
      : null;

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-background">
      {/* En-tête flottant centré (avatar + pilule May) */}
      <header className="relative z-30 flex min-h-[calc(env(safe-area-inset-top)+4.5rem)] shrink-0 items-center justify-between gap-2 bg-background/85 px-3 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-2 backdrop-blur-md md:px-5">
        <div className="flex items-center">
          <Button
            aria-label="Retourner à Chat"
            asChild
            className="size-9 rounded-full border border-border/50 bg-card/85 shadow-[var(--shadow-composer)] backdrop-blur-md"
            size="icon-sm"
            title="Retour à mAI"
            variant="ghost"
          >
            <Link href="/">
              <ArrowLeftIcon className="size-4" />
            </Link>
          </Button>
        </div>

        <Link
          className="group absolute left-1/2 top-[calc(env(safe-area-inset-top)+0.45rem)] flex -translate-x-1/2 flex-col items-center"
          href="/settings?tab=may"
          title={
            statusIndicator?.label
              ? `May — ${statusIndicator.label}`
              : "Paramètres May"
          }
        >
          <MayAvatar
            className="size-10 drop-shadow-xs"
            interactive
            mood={statusIndicator?.mood}
            state={statusIndicator?.avatarState ?? "idle"}
            variant="header"
          />
          <span className="-mt-1.5 inline-flex items-center gap-1 rounded-full border border-border/60 bg-card/95 px-2.5 py-0.5 text-xs font-semibold leading-none text-foreground shadow-[var(--shadow-composer)] backdrop-blur-md transition-colors group-hover:bg-muted/80">
            {statusIndicator ? (
              <span
                aria-hidden
                className={cn(
                  "inline-block size-1.5 shrink-0 rounded-full",
                  statusIndicator.dot
                )}
              />
            ) : null}
            <span>May</span>
            <ChevronRightIcon className="size-3 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </span>
        </Link>

        <div className="flex items-center gap-1">
          {thread.quota.percent >= thread.quota.alertPercent ? (
            <Link
              className={cn(
                "mr-1 hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors sm:inline-flex",
                thread.quota.exhausted
                  ? "border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/15"
                  : "border-warning/40 bg-warning/10 text-warning hover:bg-warning/15"
              )}
              href="/settings?tab=may"
              title="Consulter l'usage hebdomadaire"
            >
              <span>Quota {thread.quota.percent}%</span>
            </Link>
          ) : null}
          {isFrozen ? (
            <Button
              onClick={() => void handleExportMay()}
              size="sm"
              type="button"
              variant="outline"
            >
              <DownloadIcon className="mr-1.5 size-3.5" />
              Exporter
            </Button>
          ) : null}
          <Button
            aria-label="Rechercher dans le fil May"
            className={cn(
              "size-9 rounded-full border border-border/50 bg-card/85 shadow-[var(--shadow-composer)] backdrop-blur-md transition-transform active:scale-90",
              panelMode === "search" && "bg-muted text-foreground"
            )}
            onClick={() =>
              setPanelMode((prev) => (prev === "search" ? null : "search"))
            }
            size="icon-sm"
            title="Rechercher"
            type="button"
            variant="ghost"
          >
            <SearchIcon className="size-4" />
          </Button>
          <Button
            aria-label="Afficher les épingles et favoris"
            className={cn(
              "size-9 rounded-full border border-border/50 bg-card/85 shadow-[var(--shadow-composer)] backdrop-blur-md transition-transform active:scale-90",
              panelMode === "pins" && "bg-muted text-foreground"
            )}
            onClick={() =>
              setPanelMode((prev) => (prev === "pins" ? null : "pins"))
            }
            size="icon-sm"
            title="Épingles et favoris"
            type="button"
            variant="ghost"
          >
            <PinIcon className="size-4" />
          </Button>
          <Button
            aria-label="Paramètres de May"
            asChild
            className="relative size-9 rounded-full border border-border/50 bg-card/85 shadow-[var(--shadow-composer)] backdrop-blur-md transition-transform active:scale-90"
            size="icon-sm"
            title="Paramètres May"
            variant="ghost"
          >
            <Link href="/settings?tab=may">
              <SettingsIcon className="size-4" />
              {thread.urgentUnreadCount > 0 ? (
                <span
                  aria-label={`${thread.urgentUnreadCount} alerte(s) urgente(s)`}
                  className="absolute right-1.5 top-1.5 inline-block size-1.5 rounded-full bg-destructive"
                />
              ) : null}
            </Link>
          </Button>
        </div>
      </header>

      {/* Corps principal : zone messages + panneau latéral optionnel */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div
            className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-4 pb-6 md:px-6"
            onScroll={handleScroll}
            ref={scrollContainerRef}
          >
            <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-0.5">
              {loadingOlder ? (
                <div className="space-y-2 py-2">
                  <div className="h-10 w-2/3 animate-pulse rounded-2xl bg-muted/40" />
                  <div className="ml-auto h-8 w-1/2 animate-pulse rounded-2xl bg-muted/40" />
                </div>
              ) : hasMoreBefore ? (
                <div className="flex justify-center py-1">
                  <Button
                    onClick={() => void loadOlderMessages()}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    Charger les messages plus anciens
                  </Button>
                </div>
              ) : null}

              {messages.length === 0 ? (
                <motion.div
                  animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col items-center justify-center py-16 text-center"
                  initial={{ opacity: 0, y: 10 }}
                  transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                >
                  <MayAvatar
                    interactive
                    mood="coucou"
                    priority
                    state="breathing"
                    variant="onboarding"
                  />
                  <p className="mt-4 text-base font-semibold text-foreground">
                    Bonjour, je suis May.
                  </p>
                  <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">
                    Je prépare votre premier briefing personnalisé… Vous pouvez
                    déjà m&apos;écrire ici à tout moment.
                  </p>
                  {composerDisabled ? null : (
                    <div className="mt-5 flex flex-wrap justify-center gap-2">
                      {[
                        "Résume mes priorités du jour",
                        "Fais le point sur mes plugins",
                        "Aide-moi à organiser ma semaine",
                      ].map((prompt) => (
                        <button
                          className="chip text-xs transition-transform active:scale-95"
                          key={prompt}
                          onClick={() =>
                            void handleSend({ attachments: [], text: prompt })
                          }
                          type="button"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  )}
                </motion.div>
              ) : (
                (() => {
                  const groupItems = messages.map((m) => ({
                    authorKey: m.role,
                    createdAt: m.createdAt,
                  }));
                  return messages.map((msg, index) => {
                    const prevMsg = index > 0 ? messages[index - 1] : null;
                    const showTimeSep = shouldShowCenteredTimestamp(
                      prevMsg?.createdAt,
                      msg.createdAt
                    );
                    const groupPosition = computeMessageGroupPosition(
                      groupItems,
                      index
                    );
                    const showAuthorHeader =
                      groupPosition === "single" || groupPosition === "first";

                    return (
                      <Fragment key={msg.id}>
                        {showTimeSep ? (
                          <div className="my-2.5 flex justify-center">
                            <button
                              className="cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                              onClick={() => setPanelMode("search")}
                              title="Sauter à une date"
                              type="button"
                            >
                              {formatCenteredTimestamp(msg.createdAt)}
                            </button>
                          </div>
                        ) : null}
                        <MayMessageItem
                          animateEntrance={animatedMessageIds.has(msg.id)}
                          disabled={composerDisabled}
                          groupPosition={groupPosition}
                          highlighted={highlightedId === msg.id}
                          isStreaming={streamingMessageId === msg.id}
                          message={msg}
                          onApprovalDecision={handleApprovalDecision}
                          onDelete={handleDelete}
                          onEdit={handleEdit}
                          onExportMay={() => void handleExportMay()}
                          onQuickPrompt={(prompt) => {
                            void handleSend({ attachments: [], text: prompt });
                          }}
                          onRegenerate={handleRegenerate}
                          onTogglePin={handleTogglePin}
                          onToggleReaction={handleToggleReaction}
                          showAuthorHeader={showAuthorHeader}
                        />
                      </Fragment>
                    );
                  });
                })()
              )}
              <div
                aria-hidden="true"
                className="h-2 shrink-0"
                ref={messagesEndRef}
              />
            </div>
          </div>

          <AnimatePresence>
            {showScrollBottom ? (
              <motion.div
                animate={{ opacity: 1, scale: 1, y: 0 }}
                className="absolute bottom-24 right-5 z-20"
                exit={{ opacity: 0, scale: 0.9, y: 10 }}
                initial={{ opacity: 0, scale: 0.9, y: 10 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
                <Button
                  aria-label="Revenir en bas du fil"
                  className="rounded-full border-border/60 bg-card/90 backdrop-blur-md shadow-[var(--shadow-float)] transition-transform active:scale-90"
                  onClick={() => scrollToBottom(true)}
                  size="icon-sm"
                  type="button"
                  variant="outline"
                >
                  <ArrowDownIcon className="size-4" />
                </Button>
              </motion.div>
            ) : null}
          </AnimatePresence>

          <AnimatePresence>
            {computerStatus.incidentMessage ||
            computerStatus.stepSummary ||
            computerStatus.queuePosition ? (
              <motion.div
                animate={{ opacity: 1, y: 0 }}
                className="mx-auto mb-1.5 flex w-full max-w-3xl items-center justify-between gap-3 px-3 md:px-4"
                exit={{ opacity: 0, y: 6 }}
                initial={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              >
                <div
                  className={cn(
                    "flex flex-1 items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs backdrop-blur-sm",
                    computerStatus.incidentMessage
                      ? "border-warning/40 bg-warning/10 text-warning"
                      : "border-border/60 bg-muted/40 text-muted-foreground"
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {computerStatus.incidentMessage ? null : (
                      <span className="inline-block size-2 shrink-0 animate-pulse rounded-full bg-info" />
                    )}
                    <span className="truncate">
                      {computerStatus.incidentMessage
                        ? computerStatus.incidentMessage
                        : computerStatus.queuePosition
                          ? `File d'attente : position ${computerStatus.queuePosition} · attente estimée ~${Math.max(1, Math.ceil((computerStatus.estimatedWaitSeconds ?? 60) / 60))} min`
                          : computerStatus.stepSummary}
                    </span>
                    {computerStatus.site && !computerStatus.incidentMessage ? (
                      <span className="shrink-0 rounded-full border border-border/60 bg-background/80 px-2 py-0.5 text-[10px] font-medium text-foreground">
                        {computerStatus.site}
                      </span>
                    ) : null}
                  </div>
                  {computerStatus.active || computerStatus.queuePosition ? (
                    <Button
                      className="h-6 shrink-0 px-2 text-[11px]"
                      onClick={handleStop}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      Arrêter
                    </Button>
                  ) : null}
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>

          <MayComposer
            computerBusy={Boolean(
              computerStatus.active || computerStatus.queuePosition
            )}
            disabled={composerDisabled}
            disabledReason={composerDisabledReason}
            isStreaming={Boolean(streamingMessageId)}
            onSend={handleSend}
            onStop={handleStop}
          />
        </div>

        <MaySidePanel
          mode={panelMode}
          onClose={() => setPanelMode(null)}
          onJumpToDate={(date) => {
            setPanelMode(null);
            void jumpToAround({ date });
          }}
          onJumpToMessage={(messageId) => {
            setPanelMode(null);
            void jumpToAround({ messageId });
          }}
          onUnpin={(messageId, kind) => handleTogglePin(messageId, kind, true)}
        />
      </div>
    </div>
  );
}
