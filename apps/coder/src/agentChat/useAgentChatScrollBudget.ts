import {
  type ComponentProps,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  computeTurnSectionSpacerPx,
  findLatestTurnStartUserIndex,
  findStickyUserIndexForViewport,
  type MeasuredTurnFocusRow,
  resolveStickyUserIndex,
  shouldEnableLatestTurnSpacer,
} from "../agentTurnFocus";
import type { ChatComposer } from "../ChatComposer";
import type { ChatMessage } from "../threadTypes";
import {
  ESTIMATED_MESSAGE_ROW_PX,
  expandStartIndexByPixelBudget,
  HEIGHT_BUDGET_OVERSCAN_PX,
  HEIGHT_BUDGET_VIEWPORT_MULT,
  SCROLL_UP_LOAD_EXTRA_PX,
  SCROLL_UP_LOAD_VIEWPORT_MULT,
  startIndexForHeightBudget,
} from "./chatLayoutUtils";
import type { ChatRenderRow } from "./types";

export type UseAgentChatScrollBudgetArgs = {
  hasConversation: boolean;
  composerMode: ComponentProps<typeof ChatComposer>["composerMode"];
  conversationRenderKey: string;
  displayMessages: ChatMessage[];
  streaming: string;
  hasTeamSupplementalRows: boolean;
  shouldUseStableTeamLiveLayout: boolean;
  isEditorRail: boolean;
  messagesViewportRef: RefObject<HTMLDivElement | null>;
  messagesTrackRef: RefObject<HTMLDivElement | null>;
  bottomTodoAtBottomRef: RefObject<boolean>;
  scheduleMessagesScrollToBottom: () => void;
};

/**
 * 维护消息列表的高虚拟化预算窗口、向上懒加载历史切片与 turn sticky/spacer 测量。
 */
export function useAgentChatScrollBudget({
  hasConversation,
  composerMode,
  conversationRenderKey,
  displayMessages,
  streaming,
  hasTeamSupplementalRows,
  shouldUseStableTeamLiveLayout,
  isEditorRail,
  messagesViewportRef,
  messagesTrackRef,
  bottomTodoAtBottomRef,
  scheduleMessagesScrollToBottom,
}: UseAgentChatScrollBudgetArgs) {
  const trackGapPx = isEditorRail ? 20 : 22;
  const messageRowHeightsRef = useRef<Map<number, number>>(new Map());
  /**
   * 「过程区」独立行（preflight row）高度缓存：key 为它附属的 assistant 消息 index。
   * 仅用于向上懒加载时的高度预算估算，不参与 turn sticky 归属判断。
   */
  const preflightRowHeightsRef = useRef<Map<number, number>>(new Map());
  const renderRowsRef = useRef<ChatRenderRow[]>([]);
  const [messageStartIndex, setMessageStartIndex] = useState(0);
  const [activeTurnSpacerPx, setActiveTurnSpacerPx] = useState(0);
  const [stickyUserIndex, setStickyUserIndex] = useState<number | null>(null);
  const [stickyUserTopPx, setStickyUserTopPx] = useState(0);
  const [layoutMeasureVersion, setLayoutMeasureVersion] = useState(0);
  const messagesTopSentinelRef = useRef<HTMLDivElement | null>(null);
  const pendingPrependScrollRef = useRef<{ prevScrollHeight: number } | null>(
    null
  );
  const prevDisplayMessagesLenRef = useRef(displayMessages.length);
  const prevConversationForLenRef = useRef<string | null>(null);
  const lastLayoutMeasureSigRef = useRef("");
  const layoutMeasureSettleTimerRef = useRef<number | null>(null);
  const pinnedToBottomRef = useRef(true);

  const getRowHeightForBudget = useCallback(
    (i: number) =>
      messageRowHeightsRef.current.get(i) ?? ESTIMATED_MESSAGE_ROW_PX,
    []
  );

  const len = displayMessages.length;
  const allHistoryRendered = messageStartIndex <= 0;
  const latestTurnStartUserIndex = useMemo(
    () =>
      findLatestTurnStartUserIndex(
        displayMessages,
        composerMode,
        hasTeamSupplementalRows
      ),
    [displayMessages, composerMode, hasTeamSupplementalRows]
  );
  const latestTurnSpacerEnabled = useMemo(
    () => shouldEnableLatestTurnSpacer(composerMode),
    [composerMode]
  );
  const effectiveActiveTurnSpacerPx = latestTurnSpacerEnabled
    ? activeTurnSpacerPx
    : 0;
  const lastDisplayedMessage = len > 0 ? displayMessages[len - 1] : undefined;
  const lastMessageLayoutSig = useMemo(
    () =>
      len === 0
        ? "0"
        : `${lastDisplayedMessage?.role ?? ""}:${(lastDisplayedMessage?.content ?? "").length}:${streaming.length}`,
    [len, lastDisplayedMessage?.role, lastDisplayedMessage?.content, streaming]
  );
  const collectMeasuredTurnRows = useCallback((): MeasuredTurnFocusRow[] => {
    const viewport = messagesViewportRef.current;
    const track = messagesTrackRef.current;
    if (!viewport || !track) {
      return [];
    }
    const viewportRect = viewport.getBoundingClientRect();
    const rowsById = new Map(
      renderRowsRef.current.map((row) => [row.rowId, row])
    );
    return Array.from(
      track.querySelectorAll<HTMLElement>(".ref-msg-row-measure[data-row-id]")
    )
      .map((rowEl) => {
        const rowId = rowEl.dataset.rowId;
        const meta = rowId ? rowsById.get(rowId) : undefined;
        if (!meta) {
          return null;
        }
        /**
         * 不能用 offsetTop：在 editor-rail 下 offsetParent 可能是外层
         * .ref-chat-drop-zone（position:relative），不是 viewport/track，
         * 参考系会错乱，sticky user 选中就会在滚动过程中抖动甚至闪烁。
         */
        const rowRect = rowEl.getBoundingClientRect();
        const top = rowRect.top - viewportRect.top;
        const turnFocusFillPx = Array.from(
          rowEl.querySelectorAll<HTMLElement>("[data-turn-focus-fill-px]")
        ).reduce((sum, el) => {
          const raw = el.dataset.turnFocusFillPx;
          const px = raw == null ? 0 : Number(raw);
          return sum + (Number.isFinite(px) ? Math.max(0, px) : 0);
        }, 0);
        const rawHeight = Math.max(
          0,
          Math.ceil(rowRect.height) || rowEl.offsetHeight
        );
        const height = Math.max(0, rawHeight - turnFocusFillPx);
        return {
          height,
          isTurnStart: meta.isTurnStart,
          messageIndex: meta.messageIndex,
          offsetTop: Math.max(0, viewport.scrollTop + top),
          rowId: meta.rowId,
          stickyUserIndex: meta.stickyUserIndex,
          top,
          turnOwnerUserIndex: meta.turnOwnerUserIndex,
        };
      })
      .filter((row): row is MeasuredTurnFocusRow => row != null);
  }, [messagesTrackRef, messagesViewportRef]);
  const notifyTeamCardLayoutChange = useCallback(() => {
    setLayoutMeasureVersion((version) => version + 1);
    scheduleMessagesScrollToBottom();
    window.requestAnimationFrame(() => {
      scheduleMessagesScrollToBottom();
      window.requestAnimationFrame(() => {
        scheduleMessagesScrollToBottom();
      });
    });
  }, [scheduleMessagesScrollToBottom]);
  const notifyPreflightLayoutChange = useCallback(() => {
    setLayoutMeasureVersion((version) => version + 1);
    if (!pinnedToBottomRef.current) {
      return;
    }
    scheduleMessagesScrollToBottom();
    window.requestAnimationFrame(() => {
      scheduleMessagesScrollToBottom();
    });
  }, [scheduleMessagesScrollToBottom]);
  const shouldInstantTogglePreflight = useCallback(
    () => pinnedToBottomRef.current,
    []
  );

  /**
   * 切换对话：清空测量并按视口高度预算重算起点。
   * 同一会话内仅列表变短时重算；变长（新消息）不缩小起点，末尾始终在切片内。
   */
  useEffect(() => {
    const n = displayMessages.length;
    const vpGuess =
      typeof window === "undefined"
        ? 1200
        : window.innerHeight * HEIGHT_BUDGET_VIEWPORT_MULT +
          HEIGHT_BUDGET_OVERSCAN_PX;
    const prevConv = prevConversationForLenRef.current;
    if (prevConv !== conversationRenderKey) {
      prevConversationForLenRef.current = conversationRenderKey;
      prevDisplayMessagesLenRef.current = n;
      pendingPrependScrollRef.current = null;
      messageRowHeightsRef.current.clear();
      preflightRowHeightsRef.current.clear();
      setMessageStartIndex(
        startIndexForHeightBudget(
          n,
          vpGuess,
          () => ESTIMATED_MESSAGE_ROW_PX,
          trackGapPx
        )
      );
      return;
    }
    const prevLen = prevDisplayMessagesLenRef.current;
    if (n < prevLen) {
      setMessageStartIndex(
        startIndexForHeightBudget(
          n,
          vpGuess,
          () => ESTIMATED_MESSAGE_ROW_PX,
          trackGapPx
        )
      );
    }
    prevDisplayMessagesLenRef.current = n;
  }, [displayMessages.length, conversationRenderKey, trackGapPx]);

  useLayoutEffect(() => {
    setActiveTurnSpacerPx(0);
    setStickyUserIndex(null);
    setStickyUserTopPx(0);
  }, [conversationRenderKey]);

  useLayoutEffect(() => {
    if (!hasConversation) {
      setStickyUserTopPx((prev) => (prev === 0 ? prev : 0));
      return;
    }
    /* sticky 元素的 top 已经是相对 viewport 的 padding-box 顶部,
		   再叠加 padding-top 会把它二次下推,且 padding 任何变化都会
		   触发 sticky 落点跳动(sidebar 展开/收起时尤其明显)。
		   固定 0,让 sticky 视觉上正好停在 padding 内边沿。 */
    setStickyUserTopPx((prev) => (prev === 0 ? prev : 0));
  }, [
    hasConversation,
    conversationRenderKey,
    layoutMeasureVersion,
    messagesViewportRef,
  ]);

  /** 顶部哨兵：再往上加载约「一整屏」高的内容（按已测/估算行高累计） */
  useEffect(() => {
    if (!hasConversation || allHistoryRendered) {
      return;
    }
    const root = messagesViewportRef.current;
    const target = messagesTopSentinelRef.current;
    if (!root || !target) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const hit = entries.some((e) => e.isIntersecting);
        if (!hit) {
          return;
        }
        const viewport = messagesViewportRef.current;
        if (!viewport) {
          return;
        }
        if (pendingPrependScrollRef.current != null) {
          return;
        }
        const loadBudget =
          viewport.clientHeight * SCROLL_UP_LOAD_VIEWPORT_MULT +
          SCROLL_UP_LOAD_EXTRA_PX;
        pendingPrependScrollRef.current = {
          prevScrollHeight: viewport.scrollHeight,
        };
        setMessageStartIndex((s) =>
          expandStartIndexByPixelBudget(
            s,
            loadBudget,
            getRowHeightForBudget,
            trackGapPx
          )
        );
      },
      { root, rootMargin: "200px 0px 0px 0px", threshold: 0 }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [
    hasConversation,
    allHistoryRendered,
    displayMessages.length,
    conversationRenderKey,
    getRowHeightForBudget,
    trackGapPx,
    messagesViewportRef,
  ]);

  /** 测量行高；若轨道仍低于高度预算则继续往上扩大切片（粘底时用 scrollHeight 差补偿） */
  useLayoutEffect(() => {
    if (!hasConversation || len === 0) {
      return;
    }
    const viewport = messagesViewportRef.current;
    const track = messagesTrackRef.current;
    if (!viewport || !track) {
      return;
    }
    const wraps = track.querySelectorAll<HTMLElement>(
      ".ref-msg-row-measure[data-msg-index]"
    );
    for (const el of wraps) {
      const raw = el.dataset.msgIndex;
      if (!raw) {
        continue;
      }
      const idx = Number(raw);
      if (!Number.isFinite(idx)) {
        continue;
      }
      const h = el.offsetHeight;
      if (h > 0) {
        messageRowHeightsRef.current.set(idx, h);
      }
    }
    const preflightRows = track.querySelectorAll<HTMLElement>(
      ".ref-msg-preflight-row[data-preflight-for]"
    );
    for (const el of preflightRows) {
      const raw = el.dataset.preflightFor;
      if (!raw) continue;
      const idx = Number(raw);
      if (!Number.isFinite(idx)) continue;
      const h = el.offsetHeight;
      if (h > 0) {
        preflightRowHeightsRef.current.set(idx, h);
      }
    }
    const target =
      viewport.clientHeight * HEIGHT_BUDGET_VIEWPORT_MULT +
      HEIGHT_BUDGET_OVERSCAN_PX;
    if (messageStartIndex <= 0 || track.scrollHeight >= target) {
      return;
    }
    const deficit = target - track.scrollHeight;
    if (deficit <= 0) {
      return;
    }
    const newStart = expandStartIndexByPixelBudget(
      messageStartIndex,
      deficit,
      getRowHeightForBudget,
      trackGapPx
    );
    if (newStart < messageStartIndex) {
      pendingPrependScrollRef.current = {
        prevScrollHeight: viewport.scrollHeight,
      };
      setMessageStartIndex(newStart);
    }
  }, [
    hasConversation,
    len,
    messageStartIndex,
    lastMessageLayoutSig,
    layoutMeasureVersion,
    conversationRenderKey,
    getRowHeightForBudget,
    trackGapPx,
    messagesViewportRef,
    messagesTrackRef,
  ]);

  useLayoutEffect(() => {
    const pending = pendingPrependScrollRef.current;
    if (!pending) {
      return;
    }
    const viewport = messagesViewportRef.current;
    if (!viewport) {
      pendingPrependScrollRef.current = null;
      return;
    }
    const delta = viewport.scrollHeight - pending.prevScrollHeight;
    pendingPrependScrollRef.current = null;
    if (delta !== 0) {
      viewport.scrollTop += delta;
    }
  }, [messageStartIndex, displayMessages.length, messagesViewportRef]);

  useLayoutEffect(() => {
    if (
      !hasConversation ||
      !latestTurnSpacerEnabled ||
      latestTurnStartUserIndex == null ||
      shouldUseStableTeamLiveLayout
    ) {
      setActiveTurnSpacerPx((prev) => (prev === 0 ? prev : 0));
      return;
    }
    const viewport = messagesViewportRef.current;
    if (!viewport) {
      return;
    }
    const viewportStyle = window.getComputedStyle(viewport);
    const topPadding = Number.parseFloat(viewportStyle.paddingTop || "0") || 0;
    const bottomPadding =
      Number.parseFloat(viewportStyle.paddingBottom || "0") || 0;
    const renderedRows = collectMeasuredTurnRows();
    const baseSpacer = computeTurnSectionSpacerPx({
      activeTurnStartUserIndex: latestTurnStartUserIndex,
      bottomPadding,
      renderedRows,
      stickyTopPx: stickyUserTopPx,
      topPadding,
      viewportHeight: viewport.clientHeight,
    });
    const nextSpacer = Math.max(0, baseSpacer);
    setActiveTurnSpacerPx((prev) =>
      Math.abs(prev - nextSpacer) <= 1 ? prev : nextSpacer
    );
  }, [
    hasConversation,
    latestTurnSpacerEnabled,
    latestTurnStartUserIndex,
    shouldUseStableTeamLiveLayout,
    lastMessageLayoutSig,
    layoutMeasureVersion,
    conversationRenderKey,
    collectMeasuredTurnRows,
    messagesViewportRef,
    stickyUserTopPx,
  ]);

  /**
   * user 图片 chip / 窗口宽度 / 字体加载等都会改变 user row 的真实高度，
   * 但这些变化未必伴随 messages.length 或 content.length 变化。
   * 这里单独订阅 viewport + track 的布局尺寸，在轨道重新排版后触发一次高度重测与 spacer 重算。
   */
  useEffect(() => {
    if (!hasConversation) {
      lastLayoutMeasureSigRef.current = "";
      if (layoutMeasureSettleTimerRef.current !== null) {
        window.clearTimeout(layoutMeasureSettleTimerRef.current);
        layoutMeasureSettleTimerRef.current = null;
      }
      return;
    }
    const viewport = messagesViewportRef.current;
    const track = messagesTrackRef.current;
    if (!viewport || !track) {
      return;
    }
    let rafId = 0;
    let lastCommittedAt = 0;
    const flush = () => {
      rafId = 0;
      const nextSig = [
        viewport.clientWidth,
        viewport.clientHeight,
        track.clientWidth,
        track.scrollHeight,
      ].join(":");
      if (nextSig === lastLayoutMeasureSigRef.current) {
        return;
      }
      lastLayoutMeasureSigRef.current = nextSig;
      const now = performance.now();
      if (now - lastCommittedAt >= 120) {
        lastCommittedAt = now;
        setLayoutMeasureVersion((v) => v + 1);
      }
      if (layoutMeasureSettleTimerRef.current !== null) {
        window.clearTimeout(layoutMeasureSettleTimerRef.current);
      }
      layoutMeasureSettleTimerRef.current = window.setTimeout(() => {
        layoutMeasureSettleTimerRef.current = null;
        lastCommittedAt = performance.now();
        setLayoutMeasureVersion((v) => v + 1);
      }, 140);
    };
    const schedule = () => {
      if (rafId !== 0) {
        return;
      }
      rafId = window.requestAnimationFrame(flush);
    };
    schedule();
    const resizeObserver = new ResizeObserver(schedule);
    resizeObserver.observe(viewport);
    resizeObserver.observe(track);
    return () => {
      resizeObserver.disconnect();
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
      if (layoutMeasureSettleTimerRef.current !== null) {
        window.clearTimeout(layoutMeasureSettleTimerRef.current);
        layoutMeasureSettleTimerRef.current = null;
      }
    };
  }, [
    hasConversation,
    conversationRenderKey,
    messagesViewportRef,
    messagesTrackRef,
  ]);

  /**
   * 监听 preflight shell 的 CSS transition 结束，立即触发 spacer 重算。
   */
  useEffect(() => {
    if (!hasConversation) return;
    const track = messagesTrackRef.current;
    if (!track) return;
    const onTransitionEnd = (e: TransitionEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.closest(".ref-preflight-shell-collapse")) return;
      if (e.propertyName !== "max-height") return;
      setLayoutMeasureVersion((v) => v + 1);
    };
    track.addEventListener("transitionend", onTransitionEnd);
    return () => track.removeEventListener("transitionend", onTransitionEnd);
  }, [hasConversation, conversationRenderKey, messagesTrackRef]);

  /**
   * sticky 同步逻辑：用 ref 持有最新闭包，让监听器订阅 effect 只在「会话级」变量变化时
   * 重订阅，避免流式 token 推送期间反复 add/removeEventListener 与 ResizeObserver 拆装。
   */
  const syncStickyUserIndexRef = useRef<() => void>(() => {});
  syncStickyUserIndexRef.current = () => {
    if (shouldUseStableTeamLiveLayout) {
      setStickyUserIndex((prev) => (prev == null ? prev : null));
      return;
    }
    const viewport = messagesViewportRef.current;
    if (!viewport) {
      return;
    }
    const distFromBottom = Math.max(
      0,
      viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
    );
    const isAtBottom =
      distFromBottom <= 16 ||
      viewport.scrollHeight <= viewport.clientHeight + 16;
    bottomTodoAtBottomRef.current = isAtBottom;
    pinnedToBottomRef.current = isAtBottom;
    const renderedRows = collectMeasuredTurnRows();
    const nextStickyIndex = findStickyUserIndexForViewport({
      latestTurnSpacerPx: effectiveActiveTurnSpacerPx,
      latestTurnStartUserIndex,
      renderedRows,
      stickyTopPx: stickyUserTopPx,
    });
    const shouldSuppressPinnedTeamSticky =
      composerMode === "team" &&
      isAtBottom &&
      effectiveActiveTurnSpacerPx > 0 &&
      nextStickyIndex === latestTurnStartUserIndex;
    const resolvedStickyIndex = resolveStickyUserIndex(
      shouldSuppressPinnedTeamSticky ? null : nextStickyIndex
    );
    setStickyUserIndex((prev) =>
      prev === resolvedStickyIndex ? prev : resolvedStickyIndex
    );
  };

  useLayoutEffect(() => {
    if (!hasConversation) {
      setStickyUserIndex((prev) => (prev == null ? prev : null));
      return;
    }
    const viewport = messagesViewportRef.current;
    const track = messagesTrackRef.current;
    if (!viewport || !track) {
      return;
    }
    let rafId = 0;
    const schedule = () => {
      if (rafId !== 0) {
        return;
      }
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        syncStickyUserIndexRef.current();
      });
    };
    schedule();
    viewport.addEventListener("scroll", schedule, { passive: true });
    const resizeObserver = new ResizeObserver(schedule);
    resizeObserver.observe(track);
    return () => {
      viewport.removeEventListener("scroll", schedule);
      resizeObserver.disconnect();
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [
    hasConversation,
    conversationRenderKey,
    messagesViewportRef,
    messagesTrackRef,
  ]);

  /**
   * 数据/布局变化时主动触发一次同步——监听器订阅 effect 不再覆盖这些维度。
   * 注意：activeTurnSpacerPx 必须在这里，因为 spacer 高度变化会改变所有行的 top，
   * 必须重新评估 sticky 候选；否则上一帧选定的 user 可能已经不再贴顶。
   */
  useLayoutEffect(() => {
    if (!hasConversation) {
      return;
    }
    syncStickyUserIndexRef.current();
  }, [
    hasConversation,
    lastMessageLayoutSig,
    effectiveActiveTurnSpacerPx,
    stickyUserTopPx,
    latestTurnStartUserIndex,
    messageStartIndex,
    shouldUseStableTeamLiveLayout,
  ]);

  /**
   * 实时跟踪消息列表是否「贴底」——结果写入 `bottomTodoAtBottomRef`，仅供下次「展开 TODO」
   * 那一瞬间读取，用来锁定 layoutMode；故意不用 state，避免每次滚动触发 AgentChatPanel 重渲染。
   */
  useEffect(() => {
    if (!hasConversation) {
      bottomTodoAtBottomRef.current = true;
      return;
    }
    const viewport = messagesViewportRef.current;
    const track = messagesTrackRef.current;
    if (!viewport) {
      return;
    }
    let rafId = 0;
    const update = () => {
      rafId = 0;
      const dist =
        viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
      const isAtBottom =
        dist <= 16 || viewport.scrollHeight <= viewport.clientHeight + 16;
      bottomTodoAtBottomRef.current = isAtBottom;
      pinnedToBottomRef.current = isAtBottom;
    };
    const schedule = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(update);
    };
    schedule();
    viewport.addEventListener("scroll", schedule, { passive: true });
    const ro = new ResizeObserver(schedule);
    ro.observe(viewport);
    if (track) ro.observe(track);
    return () => {
      viewport.removeEventListener("scroll", schedule);
      ro.disconnect();
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
    };
  }, [
    hasConversation,
    conversationRenderKey,
    messagesViewportRef,
    messagesTrackRef,
    bottomTodoAtBottomRef,
  ]);

  return {
    allHistoryRendered,
    effectiveActiveTurnSpacerPx,
    messageStartIndex,
    messagesTopSentinelRef,
    notifyPreflightLayoutChange,
    notifyTeamCardLayoutChange,
    renderRowsRef,
    shouldInstantTogglePreflight,
    stickyUserIndex,
    stickyUserTopPx,
  };
}
