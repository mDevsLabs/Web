"use client";

import {
  ArrowDownIcon,
  ArrowLeftIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  ForwardIcon,
  PinIcon,
  SearchIcon,
  SettingsIcon,
  Volume2Icon,
  XIcon,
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
import {
  type MayAttachment,
  MayComposer,
  type MayReplyTarget,
} from "@/components/may/may-composer";
import {
  MayHubDialog,
  type MayHubSection,
} from "@/components/may/may-hub-dialog";
import { MayMessageItem } from "@/components/may/may-message";
import { MayOnboarding } from "@/components/may/may-onboarding";
import { MaySidePanel } from "@/components/may/may-panels";
import { Button } from "@/components/ui/button";
import { useMayNativePush } from "@/hooks/use-may-native-push";
import { useMaySync } from "@/hooks/use-may-sync";
import type { PendingQuotedMessage } from "@/lib/chat/quoted-message";
import { MAI_PENDING_ATTACHMENT_KEY, MAI_UPGRADE_URL } from "@/lib/constants";
import type { MayActivityState } from "@/lib/may/activity";
import {
  type MayFeedbackRating,
  type MayFeedbackView,
  type MayFollowupsPart,
  type MayReactionView,
  type MayReplyPart,
  type MaySettingsDTO,
  type MayThreadFilter,
  type MayThreadMessage,
  resolveMayDisplayName,
} from "@/lib/may/contracts";
import {
  downloadMayMarkdown,
  extractMayMessageExcerpt,
  extractMayMessagePlainText,
  formatMayMessagesToMarkdown,
} from "@/lib/may/export-markdown";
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
  const [liveActivity, setLiveActivity] = useState<MayActivityState | null>(
    null
  );
  const [animatedMessageIds, setAnimatedMessageIds] = useState<Set<string>>(
    () => new Set()
  );
  const [panelMode, setPanelMode] = useState<
    "search" | "pins" | "voice" | null
  >(null);
  const [hubOpen, setHubOpen] = useState(false);
  const [hubSection, setHubSection] = useState<MayHubSection>("schedules");
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [replyTarget, setReplyTarget] = useState<MayReplyTarget | null>(null);
  const [threadFilter, setThreadFilter] = useState<MayThreadFilter>("all");
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [externalEditId, setExternalEditId] = useState<string | null>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);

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
    controlOwner: "ai" | "user";
    estimatedWaitSeconds: number | null;
    incidentMessage: string | null;
    queuePosition: number | null;
    site: string | null;
    stepSummary: string | null;
  }>({
    active: false,
    controlOwner: "ai",
    estimatedWaitSeconds: null,
    incidentMessage: null,
    queuePosition: null,
    site: null,
    stepSummary: null,
  });
  const [headerMoodFlash] = useState<MayMood | null>(null);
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
                live?: {
                  controlOwner?: "ai" | "user";
                  currentActionFr?: string | null;
                  currentSite?: string | null;
                };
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
              const rawTs =
                c.session?.lastActivityAt ?? c.session?.updatedAt ?? "";
              const sessionTs = rawTs ? Date.parse(rawTs) : Number.NaN;
              const sessionFresh =
                Number.isFinite(sessionTs) &&
                Date.now() - sessionTs < 2 * 60_000;
              const sessActive =
                sessionFresh &&
                (c.session?.status === "starting" ||
                  c.session?.status === "queued");
              setComputerStatus((prev) => ({
                ...prev,
                active: Boolean(sessActive),
                controlOwner: c.live?.controlOwner ?? "ai",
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
                site: c.live?.currentSite ?? prev.site,
                stepSummary: sessActive
                  ? (c.live?.currentActionFr ?? prev.stepSummary)
                  : null,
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

  useMaySync({
    busy: Boolean(
      computerStatus.active ||
        computerStatus.queuePosition ||
        (thread?.activeBackgroundTasks ?? 0) > 0
    ),
    enabled: Boolean(thread?.hasOnboarding && !streamingMessageId),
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
    },
    [loadThread, markMessageAnimated, scrollToBottom]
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
          : "Merci, May en tiendra compte."
      );
    },
    []
  );

  const handleDeleteFeedback = useCallback(async (messageId: string) => {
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
  }, []);

  const handleReply = useCallback((msg: MayThreadMessage) => {
    setReplyTarget({
      excerpt: extractMayMessageExcerpt(msg, 180),
      messageId: msg.id,
      role: msg.role,
    });
  }, []);

  const handleForwardToChat = useCallback(
    (msg: MayThreadMessage) => {
      const author = msg.role === "user" ? "Vous" : "May";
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
    [router]
  );

  const handleToggleFavorite = useCallback(async (msg: MayThreadMessage) => {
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
  }, []);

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

  const filteredMessages = useMemo(() => {
    if (threadFilter === "all") return messages;
    return messages.filter((m) => {
      const parts = (Array.isArray(m.parts) ? m.parts : []) as Record<
        string,
        unknown
      >[];
      if (threadFilter === "favorites") {
        return Boolean(m.favorited || m.pinned);
      }
      if (threadFilter === "files") {
        return parts.some(
          (p) => p?.type === "file" && typeof p.url === "string"
        );
      }
      if (threadFilter === "briefings") {
        return parts.some(
          (p) =>
            p?.type === "data-may-card" &&
            (p.cardKind === "briefing" || p.cardKind === "catchup")
        );
      }
      if (threadFilter === "tasks") {
        return parts.some(
          (p) => p?.type === "data-may-card" && p.cardKind === "task_result"
        );
      }
      if (threadFilter === "approvals") {
        return parts.some(
          (p) =>
            p?.type === "data-may-card" &&
            (p.cardKind === "approval" || p.cardKind === "urgent_alert")
        );
      }
      return true;
    });
  }, [messages, threadFilter]);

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
        const who = m.role === "user" ? "Vous" : "May";
        return `**${who}** : ${extractMayMessagePlainText(m) || extractMayMessageExcerpt(m)}`;
      })
      .join("\n\n");
    const quotedMessage: PendingQuotedMessage = {
      author: "Sélection May",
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
  }, [handleClearSelection, router, selectedMessages]);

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

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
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
    handleClearSelection,
    handleReply,
    messages,
    panelMode,
    replyTarget,
    selectionMode,
    streamingMessageId,
    thread?.hasOnboarding,
  ]);

  const handleStop = useCallback(() => {
    const hadActiveStream =
      abortControllerRef.current !== null || streamingMessageId !== null;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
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
      if (liveActivity) {
        const isWriting = liveActivity.kind === "writing";
        const isSearchingOrBrowsing =
          liveActivity.kind === "searching" ||
          liveActivity.kind === "browsing" ||
          liveActivity.kind === "reading";
        const isExecuting = liveActivity.kind === "executing";
        return {
          avatarState: isWriting
            ? "streaming"
            : isExecuting
              ? "working"
              : "thinking",
          dot: isWriting
            ? "bg-foreground animate-pulse"
            : "bg-info animate-pulse",
          label: liveActivity.label,
          mood: isExecuting
            ? "pc"
            : isSearchingOrBrowsing
              ? "recherche"
              : "recherche",
        };
      }
      return hasText
        ? {
            avatarState: "streaming",
            dot: "bg-foreground animate-pulse",
            label: "Rédaction…",
            mood: "recherche",
          }
        : {
            avatarState: "thinking",
            dot: "bg-info animate-pulse",
            label: "Réflexion…",
            mood: "recherche",
          };
    }
    if (computerStatus.controlOwner === "user") {
      return {
        avatarState: "idle",
        dot: "bg-warning animate-pulse",
        label: "Contrôle utilisateur",
        mood: "pc",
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
    computerStatus.controlOwner,
    computerStatus.queuePosition,
    headerMoodFlash,
    liveActivity,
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

  const assistantName = resolveMayDisplayName(thread.settings.displayName);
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
      {/* En-tête flottant centré (avatar + pilule nom + action en direct) */}
      <header className="relative z-30 flex min-h-[calc(env(safe-area-inset-top)+5.25rem)] shrink-0 items-center justify-between gap-2 bg-background/85 px-3 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-2 backdrop-blur-md md:px-5">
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

        <button
          className="group absolute left-1/2 top-[calc(env(safe-area-inset-top)+0.45rem)] flex -translate-x-1/2 cursor-pointer flex-col items-center"
          onClick={() => {
            setHubSection("schedules");
            setHubOpen(true);
          }}
          title={
            statusIndicator?.label
              ? `${assistantName} — ${statusIndicator.label} (ouvrir le menu ${assistantName})`
              : `Ouvrir le menu ${assistantName}`
          }
          type="button"
        >
          <MayAvatar
            alt={assistantName}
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
            <span className="max-w-[160px] truncate">{assistantName}</span>
            <ChevronRightIcon className="size-3 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </span>
          {statusIndicator &&
          (streamingMessageId ||
            computerStatus.active ||
            computerStatus.queuePosition ||
            thread.activeBackgroundTasks > 0) ? (
            <span
              aria-live="polite"
              className="mt-1 inline-flex items-center gap-1 text-[10.5px] font-medium leading-none text-muted-foreground"
            >
              <span
                aria-hidden
                className={cn(
                  "inline-block size-1.5 shrink-0 rounded-full",
                  statusIndicator.dot
                )}
              />
              <Shimmer as="span" duration={1.4}>
                {statusIndicator.label}
              </Shimmer>
            </span>
          ) : null}
        </button>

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
            aria-label="Paramètres Voix de May"
            className={cn(
              "size-9 rounded-full border border-border/50 bg-card/85 shadow-[var(--shadow-composer)] backdrop-blur-md transition-transform active:scale-90",
              panelMode === "voice" && "bg-muted text-foreground"
            )}
            onClick={() =>
              setPanelMode((prev) => (prev === "voice" ? null : "voice"))
            }
            size="icon-sm"
            title="Paramètres Voix"
            type="button"
            variant="ghost"
          >
            <Volume2Icon className="size-4" />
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

      {/* Barre de filtres discrète */}
      <div className="shrink-0 border-b border-border/40 bg-background/75 px-3 py-1.5 backdrop-blur-sm md:px-5">
        <div className="mx-auto flex max-w-3xl items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: "all", label: "Tout" },
              { id: "briefings", label: "Briefings" },
              { id: "tasks", label: "Tâches" },
              { id: "approvals", label: "Approbations" },
              { id: "files", label: "Fichiers" },
              { id: "favorites", label: "Favoris" },
            ] as const
          ).map((f) => (
            <button
              className="chip shrink-0 cursor-pointer px-2.5 py-0.5 text-[11px]"
              data-active={threadFilter === f.id ? "true" : undefined}
              key={f.id}
              onClick={() => setThreadFilter(f.id)}
              type="button"
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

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
                    alt={assistantName}
                    interactive
                    mood="coucou"
                    priority
                    state="breathing"
                    variant="onboarding"
                  />
                  <p className="mt-4 text-base font-semibold text-foreground">
                    Bonjour, je suis {assistantName}.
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
              ) : filteredMessages.length === 0 ? (
                <div className="py-16 text-center text-xs text-muted-foreground">
                  Aucun message pour ce filtre.{" "}
                  <button
                    className="cursor-pointer font-medium text-foreground underline underline-offset-2"
                    onClick={() => setThreadFilter("all")}
                    type="button"
                  >
                    Tout afficher
                  </button>
                </div>
              ) : (
                (() => {
                  const groupItems = filteredMessages.map((m) => ({
                    authorKey: m.role,
                    createdAt: m.createdAt,
                  }));
                  const lastAssistantId =
                    [...filteredMessages]
                      .reverse()
                      .find((m) => m.role === "assistant")?.id ?? null;
                  return filteredMessages.map((msg, index) => {
                    const prevMsg =
                      index > 0 ? filteredMessages[index - 1] : null;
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
                          activityLabel={
                            streamingMessageId === msg.id
                              ? (liveActivity?.label ?? null)
                              : null
                          }
                          animateEntrance={animatedMessageIds.has(msg.id)}
                          assistantName={assistantName}
                          disabled={composerDisabled}
                          externalEditRequested={externalEditId === msg.id}
                          groupPosition={groupPosition}
                          highlighted={highlightedId === msg.id}
                          isLatestAssistant={msg.id === lastAssistantId}
                          isStreaming={streamingMessageId === msg.id}
                          message={msg}
                          onApprovalDecision={handleApprovalDecision}
                          onDelete={handleDelete}
                          onDeleteFeedback={handleDeleteFeedback}
                          onEdit={handleEdit}
                          onExportMay={() => void handleExportMay()}
                          onExternalEditConsumed={() => setExternalEditId(null)}
                          onForwardToChat={handleForwardToChat}
                          onJumpToMessage={(messageId) =>
                            void jumpToAround({ messageId })
                          }
                          onQuickPrompt={(prompt) => {
                            void handleSend({ attachments: [], text: prompt });
                          }}
                          onRegenerate={handleRegenerate}
                          onReply={handleReply}
                          onStartSelection={handleStartSelection}
                          onSubmitFeedback={handleSubmitFeedback}
                          onToggleFavorite={handleToggleFavorite}
                          onToggleReaction={handleToggleReaction}
                          onToggleSelect={handleToggleSelect}
                          selected={selectedIds.has(msg.id)}
                          selectionMode={selectionMode}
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
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      className="h-6 shrink-0 px-2 text-[11px]"
                      onClick={() => {
                        setHubSection("computer");
                        setHubOpen(true);
                      }}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      Voir la VM
                    </Button>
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
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>

          <AnimatePresence>
            {selectionMode ? (
              <motion.div
                animate={{ opacity: 1, y: 0 }}
                className="mx-auto mb-1.5 flex w-full max-w-3xl flex-wrap items-center justify-between gap-2 px-3 md:px-4"
                exit={{ opacity: 0, y: 8 }}
                initial={{ opacity: 0, y: 8 }}
                transition={{ duration: 0.16 }}
              >
                <div className="flex flex-1 flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/70 bg-card/95 px-3 py-2 text-xs shadow-[var(--shadow-float)] backdrop-blur-md">
                  <div className="flex items-center gap-2 font-medium text-foreground">
                    <CheckIcon className="size-3.5 text-info" />
                    <span>{selectedIds.size} sélectionné(s)</span>
                    <button
                      className="cursor-pointer text-[11px] font-normal text-muted-foreground underline underline-offset-2 hover:text-foreground"
                      onClick={() =>
                        setSelectedIds(
                          selectedIds.size === filteredMessages.length
                            ? new Set()
                            : new Set(filteredMessages.map((m) => m.id))
                        )
                      }
                      type="button"
                    >
                      {selectedIds.size === filteredMessages.length
                        ? "Tout désélectionner"
                        : "Tout sélectionner"}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <Button
                      disabled={selectedIds.size === 0}
                      onClick={() => void handleCopySelection()}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      <CopyIcon className="mr-1 size-3.5" />
                      Copier
                    </Button>
                    <Button
                      disabled={selectedIds.size === 0}
                      onClick={() => {
                        downloadMayMarkdown(selectedMessages);
                        toast.success("Sélection exportée en Markdown.");
                      }}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      <DownloadIcon className="mr-1 size-3.5" />
                      Export .md
                    </Button>
                    <Button
                      disabled={selectedIds.size === 0}
                      onClick={handleForwardSelectionToChat}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      <ForwardIcon className="mr-1 size-3.5" />
                      Vers Chat
                    </Button>
                    <Button
                      aria-label="Quitter la sélection"
                      onClick={handleClearSelection}
                      size="icon-sm"
                      type="button"
                      variant="ghost"
                    >
                      <XIcon className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>

          <MayComposer
            assistantName={assistantName}
            computerBusy={Boolean(
              computerStatus.stepSummary || computerStatus.queuePosition
            )}
            disabled={composerDisabled}
            disabledReason={composerDisabledReason}
            externalTextareaRef={composerTextareaRef}
            isStreaming={Boolean(streamingMessageId)}
            onCancelReply={() => setReplyTarget(null)}
            onSend={handleSend}
            onStop={handleStop}
            onVoiceCallEnded={() => void loadThread()}
            replyTarget={replyTarget}
          />
        </div>

        <MaySidePanel
          assistantName={assistantName}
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
      <MayHubDialog
        assistantName={assistantName}
        avatarState={statusIndicator?.avatarState ?? "idle"}
        disabled={composerDisabled}
        initialSection={hubSection}
        mood={statusIndicator?.mood}
        onExportMay={() => void handleExportMay()}
        onJumpToDate={(date) => void jumpToAround({ date })}
        onJumpToMessage={(messageId) => void jumpToAround({ messageId })}
        onOpenChange={setHubOpen}
        onUnpin={(messageId, kind) => handleTogglePin(messageId, kind, true)}
        open={hubOpen}
        quota={thread.quota}
        settings={thread.settings}
        statusLabel={statusIndicator?.label ?? "Disponible"}
      />
    </div>
  );
}
