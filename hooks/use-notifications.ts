"use client";

import { useEffect, useRef } from "react";
import useSWR from "swr";
import {
  DEFAULT_IDLE_DELAY_MS,
  useIdle,
  usePageVisible,
} from "@/hooks/use-idle";
import {
  NOTIFICATION_ORIGIN_LABELS,
  NOTIFICATION_ORIGINS,
  NOTIFICATION_TYPES,
  type NotificationOrigin,
  type NotificationType,
} from "@/lib/notifications/types";
import { useEconomy } from "@/lib/resources/economy";
import { fetcher } from "@/lib/utils";

// La liste canonique des types vit dans lib/notifications/types.ts (elle est
// contrainte par la base) : on la réexporte pour que les composants n'aient
// qu'un point d'entrée.
export {
  NOTIFICATION_ORIGIN_LABELS,
  NOTIFICATION_ORIGINS,
  NOTIFICATION_TYPES,
  type NotificationOrigin,
  type NotificationType,
};

export type NotificationItem = {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  isRead: boolean;
  createdAt: string;
  origin: NotificationOrigin;
  sourceId: string | null;
  sourceMeta: Record<string, unknown> | null;
};

export type NotificationPrefs = {
  userId: string;
  enabled: boolean;
  aiResponse: boolean;
  agentApprovalRequired: boolean;
  agentRunFailed: boolean;
  agentRunFinished: boolean;
  agentUserInputRequired: boolean;
  mcpAccessRequest: boolean;
  mcpCreated: boolean;
  news: boolean;
  planningTaskCompleted: boolean;
  projectCreated: boolean;
  quotaWarning: boolean;
  regenerateMode: "truncate" | "fork";
  createdAt: string;
  updatedAt: string;
};

export type NotificationsResponse = {
  notifications: NotificationItem[];
  unreadCount: number;
};

function useRefreshOnUserReturn(
  isActive: boolean,
  onReturn: () => unknown
): void {
  const wasActiveRef = useRef(isActive);
  useEffect(() => {
    if (!wasActiveRef.current && isActive) {
      void onReturn();
    }
    wasActiveRef.current = isActive;
  }, [isActive, onReturn]);
}

export function useNotifications(limit = 20) {
  // VEILLE, onglet masqué ou inactivité > 10 min : le rafraîchissement s'arrête,
  // puis reprend immédiatement au retour de l'utilisateur.
  const { isTabHidden, isVeille } = useEconomy();
  const isVisible = usePageVisible();
  const isIdle = useIdle(DEFAULT_IDLE_DELAY_MS);
  const isActive = !isVeille && !isTabHidden && isVisible && !isIdle;

  const swr = useSWR<NotificationsResponse>(
    `/api/notifications?limit=${limit}`,
    fetcher,
    {
      dedupingInterval: 60_000,
      refreshInterval: isActive ? 900_000 : 0,
      revalidateOnFocus: false,
    }
  );

  useRefreshOnUserReturn(isActive, swr.mutate);
  return swr;
}

/**
 * Notifications d'une seule origine.
 */
export function useNotificationsByOrigin(
  origin: NotificationOrigin | "all",
  limit = 20
) {
  const { isTabHidden, isVeille } = useEconomy();
  const isVisible = usePageVisible();
  const isIdle = useIdle(DEFAULT_IDLE_DELAY_MS);
  const isActive = !isVeille && !isTabHidden && isVisible && !isIdle;

  const query =
    origin === "all" ? `?limit=${limit}` : `?limit=${limit}&origins=${origin}`;
  const swr = useSWR<NotificationsResponse>(
    `/api/notifications${query}`,
    fetcher,
    {
      dedupingInterval: 60_000,
      refreshInterval: isActive ? 900_000 : 0,
      revalidateOnFocus: false,
    }
  );

  useRefreshOnUserReturn(isActive, swr.mutate);
  return swr;
}

export function useNotificationPrefs() {
  return useSWR<NotificationPrefs>("/api/notifications/preferences", fetcher, {
    dedupingInterval: 10_000,
  });
}
