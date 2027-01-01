"use client";

import { useEffect } from "react";

type CapacitorPushPlugin = {
  addListener: (
    eventName: string,
    listenerFunc: (data: Record<string, unknown>) => void
  ) => Promise<{ remove: () => Promise<void> }> | { remove: () => void };
  checkPermissions: () => Promise<{ receive: string }>;
  register: () => Promise<void>;
  requestPermissions: () => Promise<{ receive: string }>;
};

type CapacitorWindow = Window & {
  Capacitor?: {
    getPlatform?: () => string;
    isNativePlatform?: () => boolean;
    Plugins?: {
      PushNotifications?: CapacitorPushPlugin;
    };
  };
};

/**
 * Pont push natif Capacitor (APNs iOS / FCM Android) pour May.
 *
 * - Sur Web/Desktop : no-op complet (repli Web Push existant).
 * - Sur iOS/Android natif : enregistre le jeton auprès de `POST /api/may/devices`.
 * - Au clic sur une notification urgente : ouvre systématiquement la route
 *   authentifiée `/may?approval=:id` ou `/may?message=:id` (jamais d'approbation
 *   aveugle sans affichage des paramètres complets).
 */
export function useMayNativePush(options: {
  enabled: boolean;
  onDeepLink: (path: string) => void;
}) {
  const { enabled, onDeepLink } = options;

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    const cap = (window as CapacitorWindow).Capacitor;
    if (!cap?.isNativePlatform?.()) return;

    const push = cap.Plugins?.PushNotifications;
    if (!push) return;

    const platformRaw = cap.getPlatform?.();
    const platform =
      platformRaw === "ios" || platformRaw === "android" ? platformRaw : null;
    if (!platform) return;

    let cancelled = false;
    const removers: Array<() => void> = [];

    const setup = async () => {
      try {
        const current = await push.checkPermissions();
        const status =
          current.receive === "granted"
            ? current
            : await push.requestPermissions();
        if (cancelled || status.receive !== "granted") return;

        const regListener = await push.addListener("registration", (data) => {
          const token = typeof data.value === "string" ? data.value.trim() : "";
          if (!token) return;
          void fetch("/api/may/devices", {
            body: JSON.stringify({
              deviceLabel: platform === "ios" ? "iPhone / iPad" : "Android",
              platform,
              token,
            }),
            headers: { "Content-Type": "application/json" },
            method: "POST",
          }).catch(() => {});
        });
        removers.push(() => void regListener.remove());

        const actionListener = await push.addListener(
          "pushNotificationActionPerformed",
          (action) => {
            const notif = action.notification as
              | { data?: Record<string, unknown> }
              | undefined;
            const data = notif?.data ?? {};
            const approvalId =
              typeof data.approvalId === "string" ? data.approvalId : null;
            const messageId =
              typeof data.messageId === "string" ? data.messageId : null;
            const rawLink = typeof data.link === "string" ? data.link : null;

            if (approvalId) {
              onDeepLink(`/may?approval=${encodeURIComponent(approvalId)}`);
            } else if (messageId) {
              onDeepLink(`/may?message=${encodeURIComponent(messageId)}`);
            } else if (rawLink?.startsWith("/may")) {
              onDeepLink(rawLink);
            } else {
              onDeepLink("/may");
            }
          }
        );
        removers.push(() => void actionListener.remove());

        await push.register();
      } catch {
        // Échec natif silencieux : le repli Web Push et la cloche in-app restent actifs.
      }
    };

    void setup();

    return () => {
      cancelled = true;
      for (const remove of removers) {
        try {
          remove();
        } catch {
          // ignore
        }
      }
    };
  }, [enabled, onDeepLink]);
}
