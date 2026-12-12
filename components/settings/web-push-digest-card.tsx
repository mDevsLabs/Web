"use client";

import {
  AlertTriangleIcon,
  BellIcon,
  CheckIcon,
  Loader2Icon,
  MailIcon,
} from "@mdevs/icons";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";

type PushStatusResponse = {
  configured: boolean;
  count: number;
  publicKey: string | null;
  subscribed: boolean;
};

const fetchPushStatus = async (url: string): Promise<PushStatusResponse> => {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) {
    throw new Error("Impossible de charger l'état Web Push.");
  }
  return res.json();
};

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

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
  const [supportState, setSupportState] = useState<
    "denied" | "ios_not_installed" | "ready" | "unsupported"
  >("ready");

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const isIOS =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;

    if (isIOS && !isStandalone) {
      setSupportState("ios_not_installed");
      return;
    }
    if (
      !(
        "serviceWorker" in navigator &&
        "PushManager" in window &&
        "Notification" in window
      )
    ) {
      setSupportState("unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setSupportState("denied");
      return;
    }
    setSupportState("ready");
  }, []);

  const handleSubscribe = async () => {
    if (!data?.configured || !data.publicKey) {
      toast.error("Le Web Push n'est pas configuré sur cette instance.");
      return;
    }
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setSupportState(permission === "denied" ? "denied" : "ready");
        toast.error(
          "Autorisation refusée. Activez les notifications dans votre navigateur."
        );
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      const subscription =
        existing ??
        (await registration.pushManager.subscribe({
          applicationServerKey: urlBase64ToUint8Array(data.publicKey),
          userVisibleOnly: true,
        }));

      const res = await fetch("/api/notifications/push", {
        body: JSON.stringify(subscription.toJSON()),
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

      await fetch("/api/notifications/preferences", {
        body: JSON.stringify({ pushEnabled: true }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      }).catch(() => undefined);

      toast.success("Notifications push activées sur cet appareil.");
      await mutate();
    } catch {
      toast.error(
        "Impossible d'activer les notifications push sur cet appareil."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleUnsubscribe = async () => {
    setBusy(true);
    try {
      let endpoint: string | undefined;
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          endpoint = sub.endpoint;
          await sub.unsubscribe().catch(() => undefined);
        }
      }
      await fetch("/api/notifications/push", {
        body: JSON.stringify(endpoint ? { endpoint } : {}),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "DELETE",
      });
      toast.success("Notifications push désactivées sur cet appareil.");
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
            Notifications Web Push &amp; Récapitulatif e-mail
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
          Vérification de la configuration Web Push...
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
            Ce navigateur ne prend pas en charge les notifications Web Push.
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
              {data.subscribed
                ? "Actualiser cet appareil"
                : "Activer les notifications"}
            </button>
            {data.subscribed && (
              <button
                className="inline-flex items-center gap-2 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50 cursor-pointer"
                disabled={busy}
                onClick={handleUnsubscribe}
                type="button"
              >
                Désactiver sur cet appareil
              </button>
            )}
          </div>
        )
      ) : (
        <div className="surface-muted flex items-start gap-2 text-xs text-muted-foreground">
          <AlertTriangleIcon className="size-4 shrink-0 text-warning mt-0.5" />
          <p>
            Le transport Web Push n&apos;est pas configuré sur cette instance
            (clés VAPID ou coffre de secrets absents). Les alertes restent
            disponibles dans la cloche de l&apos;application.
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
