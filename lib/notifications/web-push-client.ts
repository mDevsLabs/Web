/**
 * Utilitaires clients purs pour l'activation Web Push compatible iOS / iPadOS
 * (Safari et PWA installées sur l'écran d'accueil, jusqu'à iOS 27.3).
 *
 * Pourquoi ce module existe :
 * - Sur iOS, `matchMedia("(display-mode: standalone)")` peut renvoyer `false`
 *   alors que les APIs `PushManager`, `Notification` et `serviceWorker` sont
 *   effectivement disponibles dans la PWA : tester la capacité réelle AVANT
 *   le repli `ios_not_installed` évite un blocage abusif.
 * - Sur WebKit, l'activation transitoire (geste utilisateur) est fragile :
 *   précharger l'enregistrement du Service Worker et éviter un appel inutile à
 *   `Notification.requestPermission()` quand la permission est déjà accordée
 *   permet à `pushManager.subscribe()` d'aboutir.
 */

export const NOTIFICATION_PERMISSION_EVENT =
  "mai-notification-permission-changed";

export type WebPushSupportState =
  "denied" | "ios_not_installed" | "ready" | "unsupported";

export type WebPushEnvironmentInput = {
  hasNotification: boolean;
  hasPushManager: boolean;
  hasServiceWorker: boolean;
  isIOS: boolean;
  isStandalone: boolean;
  permission?: NotificationPermission | null;
};

export function detectWebPushSupport(
  env: WebPushEnvironmentInput
): WebPushSupportState {
  const hasPushApis =
    env.hasServiceWorker && env.hasPushManager && env.hasNotification;

  // Priorité à la capacité réelle exposée par le navigateur : ne jamais
  // masquer le bouton d'activation sur iOS quand PushManager est disponible.
  if (hasPushApis) {
    if (env.permission === "denied") {
      return "denied";
    }
    return "ready";
  }

  if (env.isIOS && !env.isStandalone) {
    return "ios_not_installed";
  }

  return "unsupported";
}

export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

export function isStandaloneDisplayMode(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const navStandalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (navStandalone) {
    return true;
  }
  if (typeof window.matchMedia !== "function") {
    return false;
  }
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches
  );
}

export function getCurrentWebPushSupportState(): WebPushSupportState {
  if (typeof window === "undefined") {
    return "ready";
  }
  const hasNotification = "Notification" in window;
  const hasPushManager = "PushManager" in window;
  const hasServiceWorker = "serviceWorker" in navigator;
  return detectWebPushSupport({
    hasNotification,
    hasPushManager,
    hasServiceWorker,
    isIOS: isIosDevice(),
    isStandalone: isStandaloneDisplayMode(),
    permission: hasNotification ? window.Notification.permission : null,
  });
}

export function dispatchNotificationPermissionChanged(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(new CustomEvent(NOTIFICATION_PERMISSION_EVENT));
}

export function urlBase64ToUint8Array(
  base64String: string
): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = globalThis.atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

export function applicationServerKeysMatch(
  existingKey: ArrayBuffer | null | undefined,
  expectedPublicKeyBase64Url: string
): boolean {
  if (!existingKey) {
    return true;
  }
  const existing = new Uint8Array(existingKey);
  const expected = urlBase64ToUint8Array(expectedPublicKeyBase64Url);
  if (existing.length !== expected.length) {
    return false;
  }
  for (let i = 0; i < existing.length; i += 1) {
    if (existing[i] !== expected[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Demande la permission de notification en gérant les implémentations Promise
 * et callback historiques de WebKit, sans appel superflu si déjà accordée.
 */
export async function requestBrowserNotificationPermission(): Promise<NotificationPermission> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "denied";
  }
  if (window.Notification.permission === "granted") {
    return "granted";
  }
  if (window.Notification.permission === "denied") {
    return "denied";
  }

  return await new Promise<NotificationPermission>((resolve, reject) => {
    let settled = false;
    const finish = (value: NotificationPermission) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    try {
      const maybePromise = window.Notification.requestPermission(finish);
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then(finish, (err) => {
          if (!settled) {
            settled = true;
            reject(err);
          }
        });
      }
    } catch (err) {
      if (!settled) {
        settled = true;
        reject(err);
      }
    }
  });
}

/**
 * Obtient un `ServiceWorkerRegistration` prêt pour Web Push sans jamais rester
 * bloqué indéfiniment sur `navigator.serviceWorker.ready` (notamment sur iOS
 * si l'enregistrement automatique a été différé ou sauté par le mode veille).
 */
export async function ensureServiceWorkerForPush(
  timeoutMs = 8000
): Promise<ServiceWorkerRegistration> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    throw new Error("Service worker indisponible.");
  }

  let registration = await navigator.serviceWorker
    .getRegistration("/")
    .catch(() => undefined);

  if (!registration) {
    registration = await navigator.serviceWorker.register("/sw.js", {
      scope: "/",
      updateViaCache: "none",
    });
  }

  if (registration.active) {
    return registration;
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const readyRegistration = await Promise.race<ServiceWorkerRegistration>([
      navigator.serviceWorker.ready,
      new Promise<ServiceWorkerRegistration>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error("Délai dépassé pour le service worker."));
        }, timeoutMs);
      }),
    ]);
    return readyRegistration;
  } catch {
    if (
      registration.active ||
      registration.waiting ||
      registration.installing
    ) {
      return registration;
    }
    throw new Error("Service worker non prêt.");
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export function formatPushSubscribeError(error: unknown): string {
  const name =
    error && typeof error === "object" && "name" in error
      ? String((error as { name: unknown }).name)
      : "";
  if (name === "NotAllowedError") {
    return "Autorisation refusée par iOS ou le navigateur. Vérifiez Réglages → Notifications → mAI.";
  }
  if (name === "InvalidStateError") {
    return "Le service worker n'est pas encore actif. Fermez puis rouvrez l'application et réessayez.";
  }
  if (name === "SecurityError") {
    return "Les notifications push nécessitent une connexion HTTPS sécurisée.";
  }
  if (name === "AbortError") {
    return "La souscription au service push a été interrompue. Réessayez dans quelques instants.";
  }
  return "Impossible d'activer les notifications push.";
}
