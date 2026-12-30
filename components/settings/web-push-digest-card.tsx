"use client";

import {
  AlertTriangleIcon,
  BellIcon,
  CheckIcon,
  Loader2Icon,
  MailIcon,
} from "@mdevs/icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import {
  applicationServerKeysMatch,
  dispatchNotificationPermissionChanged,
  ensureServiceWorkerForPush,
  formatPushSubscribeError,
  getCurrentWebPushSupportState,
  NOTIFICATION_PERMISSION_EVENT,
  requestBrowserNotificationPermission,
  urlBase64ToUint8Array,
  type WebPushSupportState,
} from "@/lib/notifications/web-push-client";

type PushStatusResponse = {
  configured: boolean;
  count: number;
  publicKey: string | null;
  subscribed: boolean;
};

const fetchPushStatus = async (url: string): Promise<PushStatusResponse> => {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) {
    throw new Error("Impossible de charger l'état des notifications push.");
  }
  return res.json();
};

/**
 * Bloc Web Push réel (sur geste utilisateur explicite) et digest e-mail opt-in,
 * monté dans Paramètres > Notifications.
 */
export function WebPushDigestCard({
  digestFrequency,
  onDigestChange,
}: {
  digestFrequency: "daily" | "off" | "weekly";
  onDigestChange: (value: "daily" | "off" | "weekly") => Promise<void>;
}) {
  const { data, isLoading, mutate } = useSWR<PushStatusResponse>(
    "/api/notifications/push",
    fetchPushStatus,
    { revalidateOnFocus: false }
  );

  const [busy, setBusy] = useState(false);
  const [supportState, setSupportState] =
    useState<WebPushSupportState>("ready");
  // Garde une référence chaude du ServiceWorkerRegistration pour ne pas perdre
  // l'activation transitoire (geste utilisateur) requise par iOS / WebKit.
  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);

  const syncSupportState = useCallback(() => {
    setSupportState(getCurrentWebPushSupportState());
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    syncSupportState();

    // Précharge l'enregistrement du SW dès que l'API est disponible.
    if ("serviceWorker" in navigator) {
      ensureServiceWorkerForPush()
        .then((reg) => {
          swRegRef.current = reg;
        })
        .catch(() => undefined);
    }

    let permStatus: PermissionStatus | null = null;
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: "notifications" as PermissionName })
        .then((status) => {
          permStatus = status;
          syncSupportState();
          status.addEventListener("change", syncSupportState);
        })
        .catch(() => undefined);
    }

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        syncSupportState();
      }
    };
    window.addEventListener("focus", syncSupportState);
    window.addEventListener(NOTIFICATION_PERMISSION_EVENT, syncSupportState);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      permStatus?.removeEventListener("change", syncSupportState);
      window.removeEventListener("focus", syncSupportState);
      window.removeEventListener(
        NOTIFICATION_PERMISSION_EVENT,
        syncSupportState
      );
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [syncSupportState]);

  const handleSubscribe = async () => {
    if (!data?.configured || !data.publicKey) {
      toast.error("Les notifications push sont momentanément indisponibles.");
      return;
    }
    setBusy(true);
    try {
      const permission =
        window.Notification.permission === "granted"
          ? "granted"
          : await requestBrowserNotificationPermission();
      dispatchNotificationPermissionChanged();

      if (permission !== "granted") {
        setSupportState(permission === "denied" ? "denied" : "ready");
        toast.error(
          "Autorisation refusée. Activez les notifications dans les réglages de votre navigateur ou d'iOS."
        );
        return;
      }

      const registration =
        swRegRef.current ?? (await ensureServiceWorkerForPush());
      swRegRef.current = registration;

      if (!registration.pushManager) {
        setSupportState(getCurrentWebPushSupportState());
        toast.error(
          "Ce navigateur ne prend pas encore en charge les notifications push."
        );
        return;
      }

      let subscription = await registration.pushManager.getSubscription();
      if (
        subscription &&
        !applicationServerKeysMatch(
          subscription.options?.applicationServerKey,
          data.publicKey
        )
      ) {
        // Clé VAPID renouvelée : remplace proprement l'ancienne souscription.
        await subscription.unsubscribe().catch(() => undefined);
        subscription = null;
      }

      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          applicationServerKey: urlBase64ToUint8Array(data.publicKey),
          userVisibleOnly: true,
        });
      }

      const serialized = subscription.toJSON();
      if (
        !(
          serialized.endpoint &&
          serialized.keys?.p256dh &&
          serialized.keys?.auth
        )
      ) {
        toast.error(
          "L'abonnement push renvoyé par l'appareil est incomplet. Réessayez."
        );
        return;
      }

      const res = await fetch("/api/notifications/push", {
        body: JSON.stringify(serialized),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        toast.error(
          err.message || "Impossible d'enregistrer l'abonnement push."
        );
        return;
      }

      // Active aussi `enabled` pour que `createNotification()` ne filtre pas
      // les notifications mAI nouvellement souscrites.
      const prefsRes = await fetch("/api/notifications/preferences", {
        body: JSON.stringify({ enabled: true, pushEnabled: true }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      if (!prefsRes.ok) {
        toast.error(
          "Abonnement enregistré mais l'activation des préférences a échoué."
        );
        await mutate();
        return;
      }

      dispatchNotificationPermissionChanged();
      toast.success("Notifications push activées.");
      await mutate();
    } catch (error) {
      toast.error(formatPushSubscribeError(error));
    } finally {
      setBusy(false);
    }
  };

  const handleUnsubscribe = async () => {
    setBusy(true);
    try {
      let endpoint: string | undefined;
      if ("serviceWorker" in navigator) {
        const reg =
          swRegRef.current ??
          (await ensureServiceWorkerForPush().catch(() => null));
        const sub = await reg?.pushManager?.getSubscription();
        if (sub) {
          endpoint = sub.endpoint;
          await sub.unsubscribe().catch(() => undefined);
        }
      }
      const delRes = await fetch("/api/notifications/push", {
        body: JSON.stringify(endpoint ? { endpoint } : {}),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "DELETE",
      });
      if (!delRes.ok) {
        const err = (await delRes.json().catch(() => ({}))) as {
          message?: string;
        };
        toast.error(
          err.message || "Impossible de désactiver les notifications push."
        );
        return;
      }
      toast.success("Notifications push désactivées.");
      await mutate();
    } catch {
      toast.error("Impossible de désactiver les notifications push.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="surface-card flex flex-col gap-4" id="notif-web-push">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BellIcon className="size-4 text-foreground" />
          <h3 className="text-sm font-semibold text-foreground">
            Notifications push &amp; Récapitulatif e-mail
          </h3>
        </div>
        {data?.configured && data.subscribed ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2.5 py-0.5 text-xs font-medium text-success">
            <CheckIcon className="size-3.5" />
            Actif ({data.count} appareil{data.count > 1 ? "s" : ""})
          </span>
        ) : data && !data.configured ? (
          <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
            Non configuré
          </span>
        ) : null}
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" />
          Vérification des notifications push...
        </div>
      ) : data?.configured ? (
        supportState === "ios_not_installed" ? (
          <div className="surface-muted text-xs text-muted-foreground">
            Sur iOS / iPadOS, installez d&apos;abord mAI sur votre écran
            d&apos;accueil (Partager → Sur l&apos;écran d&apos;accueil) pour
            recevoir des notifications push.
          </div>
        ) : supportState === "unsupported" ? (
          <div className="surface-muted text-xs text-muted-foreground">
            Ce navigateur ne prend pas en charge les notifications push.
          </div>
        ) : supportState === "denied" ? (
          <div className="surface-muted text-xs text-destructive">
            Les notifications sont bloquées dans les réglages de votre
            navigateur. Autorisez-les pour ce site puis réessayez.
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="inline-flex items-center gap-2 rounded-xl bg-foreground text-background px-4 py-2 text-xs font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
              disabled={busy}
              onClick={handleSubscribe}
              type="button"
            >
              {busy && <Loader2Icon className="size-3.5 animate-spin" />}
              {data.subscribed ? "Actualiser" : "Activer les notifications"}
            </button>
            {data.subscribed && (
              <button
                className="inline-flex items-center gap-2 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50 cursor-pointer"
                disabled={busy}
                onClick={handleUnsubscribe}
                type="button"
              >
                Désactiver
              </button>
            )}
          </div>
        )
      ) : (
        <div className="surface-muted flex items-start gap-2 text-xs text-muted-foreground">
          <AlertTriangleIcon className="size-4 shrink-0 text-warning mt-0.5" />
          <p>
            Les notifications push sont momentanément indisponibles. Les alertes
            restent disponibles dans la cloche de l&apos;application.
          </p>
        </div>
      )}

      <div className="pt-3 border-t border-border/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2">
          <MailIcon className="size-4 text-muted-foreground mt-0.5 shrink-0" />
          <div className="text-xs">
            <p className="font-medium text-foreground">
              Récapitulatif e-mail (opt-in)
            </p>
            <p className="text-muted-foreground">
              Recevez un résumé groupé de vos notifications non lues, avec
              désinscription en un clic.
            </p>
          </div>
        </div>
        <select
          aria-label="Fréquence du récapitulatif e-mail"
          className="field-input text-xs w-full sm:w-44"
          onChange={(e) =>
            onDigestChange(e.target.value as "daily" | "off" | "weekly")
          }
          value={digestFrequency}
        >
          <option value="off">Désactivé</option>
          <option value="daily">Quotidien</option>
          <option value="weekly">Hebdomadaire</option>
        </select>
      </div>
    </div>
  );
}
