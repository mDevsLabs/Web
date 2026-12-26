import type { MayAvatarState, MayMood } from "@/components/may/may-avatar";
import type { MayActivityState } from "@/lib/may/activity";
import type {
  MaySettingsDTO,
  MayThreadFilter,
  MayThreadMessage,
} from "@/lib/may/contracts";

/**
 * Types partagés et logique pure du shell May : évite de concentrer la
 * modélisation du fil, le filtrage et le calcul d'indicateur de statut dans
 * `may-shell.tsx`.
 */

export type MayThreadPayload = {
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

export type MayComputerStatusState = {
  active: boolean;
  controlOwner: "ai" | "user";
  estimatedWaitSeconds: number | null;
  incidentMessage: string | null;
  queuePosition: number | null;
  site: string | null;
  stepSummary: string | null;
};

export type MayStatusIndicator = {
  avatarState: MayAvatarState;
  dot: string;
  label: string;
  mood?: MayMood;
};

export const INITIAL_MAY_COMPUTER_STATUS: MayComputerStatusState = {
  active: false,
  controlOwner: "ai",
  estimatedWaitSeconds: null,
  incidentMessage: null,
  queuePosition: null,
  site: null,
  stepSummary: null,
};

export type MayComputerApiResponse = {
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
};

export function mergeComputerApiStatus(
  prev: MayComputerStatusState,
  payload: MayComputerApiResponse
): MayComputerStatusState {
  const rawTs =
    payload.session?.lastActivityAt ?? payload.session?.updatedAt ?? "";
  const sessionTs = rawTs ? Date.parse(rawTs) : Number.NaN;
  const sessionFresh =
    Number.isFinite(sessionTs) && Date.now() - sessionTs < 2 * 60_000;
  const sessActive =
    sessionFresh &&
    (payload.session?.status === "starting" ||
      payload.session?.status === "queued");

  return {
    ...prev,
    active: Boolean(sessActive),
    controlOwner: payload.live?.controlOwner ?? "ai",
    estimatedWaitSeconds:
      payload.queue?.status === "waiting"
        ? payload.queue.estimatedWaitSeconds
        : null,
    incidentMessage:
      payload.available === false
        ? (payload.incidentMessage ??
          "L'ordinateur de May est momentanément indisponible. Je continue sans ordinateur dès que possible.")
        : null,
    queuePosition:
      payload.queue?.status === "waiting" ? payload.queue.position : null,
    site: payload.live?.currentSite ?? prev.site,
    stepSummary: sessActive
      ? (payload.live?.currentActionFr ?? prev.stepSummary)
      : null,
  };
}

export function filterMayMessages(
  messages: MayThreadMessage[],
  threadFilter: MayThreadFilter
): MayThreadMessage[] {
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
      return parts.some((p) => p?.type === "file" && typeof p.url === "string");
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
}

export function computeMayStatusIndicator({
  computerStatus,
  headerMoodFlash,
  liveActivity,
  messages,
  streamingMessageId,
  thread,
}: {
  computerStatus: MayComputerStatusState;
  headerMoodFlash: MayMood | null;
  liveActivity: MayActivityState | null;
  messages: MayThreadMessage[];
  streamingMessageId: string | null;
  thread: MayThreadPayload | null;
}): MayStatusIndicator | null {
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
}
