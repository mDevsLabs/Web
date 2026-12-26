import { contextBridge, ipcRenderer } from "electron";

const ALLOWED_HTTPS_ORIGINS = new Set([
  "https://mai-officiel.vercel.app",
  "https://mai-web.vercel.app",
]);

function isLoopbackHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "[::1]"
  );
}

const allowDevLoopback = process.argv.includes("--mai-allow-dev-loopback");
const isTrustedWebOrigin =
  (window.location.protocol === "https:" &&
    ALLOWED_HTTPS_ORIGINS.has(window.location.origin)) ||
  (allowDevLoopback &&
    window.location.protocol === "http:" &&
    isLoopbackHost(window.location.hostname));

const isOfflinePage =
  window.location.protocol === "file:" &&
  window.location.pathname.endsWith("/offline/index.html");

if (isTrustedWebOrigin) {
  // Signale seulement l’activité récente pour différer le rechargement Web ;
  // aucune saisie ni donnée de page ne quitte le renderer.
  let derniereActiviteSignalee = 0;
  const signalerActivite = () => {
    const maintenant = Date.now();
    if (maintenant - derniereActiviteSignalee < 1000) return;
    derniereActiviteSignalee = maintenant;
    ipcRenderer.send("desktop:user-activity");
  };

  for (const type of [
    "pointerdown",
    "keydown",
    "input",
    "change",
    "focusin",
    "scroll",
    "touchstart",
  ]) {
    document.addEventListener(type, signalerActivite, {
      capture: true,
      passive: true,
    });
  }

  // Expose une API minimale et sécurisée uniquement au renderer mAI Web vérifié.
  contextBridge.exposeInMainWorld("maiDesktop", {
    applyWebUpdate: () => ipcRenderer.invoke("desktop:apply-web-update"),
    getCodeStatus: () => ipcRenderer.invoke("desktop:get-code-status"),
    getUpdateState: () => ipcRenderer.invoke("desktop:get-update-state"),
    launchMaiCode: (opts?: { workspacePath?: string }) =>
      ipcRenderer.invoke("desktop:launch-mai-code", opts),
    listLocalSessions: () =>
      ipcRenderer.invoke("desktop:list-local-sessions"),
    openLocalSession: (opts: {
      mode: "agent" | "plan";
      sessionId?: string;
    }) => ipcRenderer.invoke("desktop:open-local-session", opts),
    setLocalViewBounds: (bounds: {
      height: number;
      width: number;
      x: number;
      y: number;
    }) => ipcRenderer.invoke("desktop:set-local-view-bounds", bounds),
    setLocalViewVisible: (visible: boolean) =>
      ipcRenderer.invoke("desktop:set-local-view-visible", visible),
    openAbout: () => ipcRenderer.invoke("desktop:open-about"),
    openCli: () => ipcRenderer.invoke("desktop:open-cli"),
    quit: () => ipcRenderer.send("desktop:quit"),
    retryConnection: () => ipcRenderer.invoke("desktop:retry-connection"),
    hasCode: false,
    // Permet au site de détecter qu'il tourne dans Electron
    isElectron: true,
    // Gestion d'événements IPC autorisés
    on: (channel: string, callback: (...args: unknown[]) => void) => {
      const validChannels = [
        "update-available",
        "update-downloaded",
        "desktop:update-available",
        "desktop:web-update",
      ];
      if (validChannels.includes(channel)) {
        ipcRenderer.on(channel, (_event, ...args) => callback(...args));
      }
    },
    onUpdateAvailable: (
      callback: (payload?: { version?: string } | null) => void
    ) => {
      const listener = (_event: Electron.IpcRendererEvent, payload?: unknown) =>
        callback((payload as { version?: string } | null) ?? null);
      ipcRenderer.on("desktop:update-available", listener);
      return () =>
        ipcRenderer.removeListener("desktop:update-available", listener);
    },
    onWebUpdate: (callback: (payload?: { pending?: boolean }) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload?: unknown) =>
        callback((payload as { pending?: boolean }) ?? {});
      ipcRenderer.on("desktop:web-update", listener);
      return () => ipcRenderer.removeListener("desktop:web-update", listener);
    },
    platform: process.platform,
    targetApp: (() => {
      const arg = process.argv.find((a) => a.startsWith("--app="));
      if (arg) return arg.split("=")[1].toLowerCase().trim();
      return null;
    })(),
    version: process.argv
      .find((arg) => arg.startsWith("--mai-version="))
      ?.slice("--mai-version=".length),
  });
} else if (isOfflinePage) {
  // La page hors-ligne locale ne reçoit que la relance de connexion et quitter.
  contextBridge.exposeInMainWorld("maiDesktop", {
    isElectron: true,
    platform: process.platform,
    quit: () => ipcRenderer.send("desktop:quit"),
    retryConnection: () => ipcRenderer.invoke("desktop:retry-connection"),
  });
}
