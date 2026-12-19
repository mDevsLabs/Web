// Le bureau charge le site officiel à jour et réserve les accès locaux aux ponts IPC.
import { app, BrowserWindow, Menu, shell, dialog, nativeImage, ipcMain, globalShortcut } from "electron";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { openCliWindow, registerCliSessionTokenProvider } from "./cli-window";
import {
  codeVersionError,
  launchCode,
  readEmbeddedCodeVersion,
  resolveCodeExecutable,
} from "./code-launcher";
import { openAboutWindow } from "./about-window";
import {
  type AppUrlValidationOptions,
  getTrustedOrigin,
  isExplicitDevMode,
  isTrustedSenderOrigin,
  isValidAppUrl,
  normalizeAppOrigin,
  OFFICIAL_APP_ORIGIN,
  readAndSanitizeStoredAppUrl,
  resolveDefaultAppUrl,
} from "./app-url";
import { pickSessionToken, sessionTokenError } from "./session-token";
import { parseDeepLink } from "./deep-link";
import { notifierBureau } from "./notifications";
import { LocalRuntimeViewController } from "./local-runtime-view";
import { applyLinuxGpuFallback } from "./gpu-fallback";
import { createTray, destroyTray } from "./tray";
import { checkForUpdates } from "./updater";

function getUrlValidationOptions(): AppUrlValidationOptions {
  const isPackaged = Boolean(app.isPackaged);
  return {
    allowDevLoopback: isExplicitDevMode(process.env, isPackaged),
    isPackaged,
  };
}

// L'URL par défaut est strictement validée contre l'allowlist HTTPS (ou loopback dev explicite).
const DEFAULT_APP_URL = resolveDefaultAppUrl(
  process.env.MAI_DESKTOP_APP_URL,
  getUrlValidationOptions()
);
const DESKTOP_CHANNEL = (process.env.MAI_DESKTOP_CHANNEL || "").toLowerCase().trim();
const APP_TITLE = DESKTOP_CHANNEL === "beta" ? "mAI (Bêta)" : "mAI";
const PREFERENCES_FILE = "preferences.json";

// Isoler le dossier de profil et de cache disque entre la version portable et la version installée
// pour éviter le blocage « Unable to move the cache: Accès refusé (0x5) ».
const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_DIR);
if (isPortable) {
  const portableData = path.join(process.env.PORTABLE_EXECUTABLE_DIR!, "data");
  app.setPath("userData", portableData);
  app.commandLine.appendSwitch("disk-cache-dir", path.join(portableData, "Cache"));
} else {
  const baseUserData = app.getPath("userData");
  app.commandLine.appendSwitch("disk-cache-dir", path.join(baseUserData, "Cache"));
}
// Neutraliser l'erreur cosmétique du client Crashpad s'il n'a pas de serveur
app.commandLine.appendSwitch("disable-crashpad");
// Bascule logicielle GPU sous Linux sans périphérique DRM (/dev/dri absent)
const gpuFallback = applyLinuxGpuFallback(app);
if (gpuFallback.disableHardwareAcceleration) {
  console.warn(`[mAI] Accélération matérielle désactivée (${gpuFallback.reason}).`);
}
let gpuCrashCount = 0;
app.on("child-process-gone", (_event, details) => {
  if (details.type !== "GPU") return;
  gpuCrashCount += 1;
  console.error("[mAI] Processus GPU interrompu :", {
    gpuCrashCount,
    reason: details.reason,
    exitCode: details.exitCode,
  });
  if (gpuCrashCount === 1 && details.reason !== "clean-exit" && !process.env.MAI_DISABLE_GPU) {
    process.env.MAI_DISABLE_GPU = "1";
  }
});

let APP_URL = DEFAULT_APP_URL;

// Empêche plusieurs instances
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let currentWebBuildId: string | null = null;
let pendingWebBuildId: string | null = null;
let reloadTargetBuildId: string | null = null;
let webReloadInProgress = false;
let reloadSafetyCheckInProgress = false;
let versionCheckInProgress = false;
let lastUserActivityAt = Date.now();
let safePageSince: number | null = null;
let pendingUpdateTimer: NodeJS.Timeout | null = null;
let mainLaunchUrl = APP_URL;
let offlineActive = false;
let lastNotifiedBuildId: string | null = null;
let appUpdateDisponible: { version?: string } | null = null;
let pendingDeepLinkPath: string | null = null;
let pendingDeepLinkRaw: string | null = null;

const WEB_VERSION_POLL_INTERVAL_MS = 60_000;
const PENDING_UPDATE_RETRY_INTERVAL_MS = 10_000;
const USER_IDLE_BEFORE_RELOAD_MS = 30_000;
const SAFE_PAGE_GRACE_MS = 20_000;

function persistAppUrl(url: string): void {
  try {
    const normalized = normalizeAppOrigin(url, getUrlValidationOptions());
    if (!normalized) {
      console.warn("[mAI] Refus de persister une appUrl non autorisée :", url);
      return;
    }
    const preferencesPath = path.join(app.getPath("userData"), PREFERENCES_FILE);
    fs.writeFileSync(preferencesPath, JSON.stringify({ appUrl: normalized }, null, 2), "utf8");
  } catch (error) {
    console.error("[mAI] persistAppUrl failed:", error);
  }
}

async function askAppUrl(prefill: string): Promise<string | null> {
  // Electron n'a pas de dialogue de saisie natif : on ouvre une petite fenêtre
  // autonome et on récupère la valeur via executeJavaScript (Promise).
  const localFontUrl = (file: string) => {
    const candidate = path.join(__dirname, "terminal", file);
    return fs.existsSync(candidate) ? pathToFileURL(candidate).href : "";
  };
  const interUrl = localFontUrl("inter-variable.woff2");
  const monoLatinUrl = localFontUrl("jetbrains-mono-latin-wght-normal.woff2");
  const monoLatinExtUrl = localFontUrl("jetbrains-mono-latin-ext-wght-normal.woff2");
  const fontFacesCss = [
    interUrl
      ? `@font-face { font-family:'Inter'; font-style:normal; font-weight:100 900; font-display:swap; src:url('${interUrl}') format('woff2'); }`
      : "",
    monoLatinExtUrl
      ? `@font-face { font-family:'JetBrains Mono'; font-style:normal; font-weight:100 800; font-display:swap; src:url('${monoLatinExtUrl}') format('woff2'); unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF; }`
      : "",
    monoLatinUrl
      ? `@font-face { font-family:'JetBrains Mono'; font-style:normal; font-weight:100 800; font-display:swap; src:url('${monoLatinUrl}') format('woff2'); unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD; }`
      : "",
  ]
    .filter(Boolean)
    .join("\n  ");

  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<style>
  ${fontFacesCss}
  :root { color-scheme: dark; }
  body { margin:0; font-family: 'Inter', system-ui, -apple-system, sans-serif; background:#0d0d10; color:#e4e4e7; display:flex; align-items:center; justify-content:center; height:100vh; }
  .card { background:#17171a; border:1px solid #2a2a30; border-radius:14px; padding:18px; width:360px; max-width:92vw; }
  h1 { font-size:15px; margin:0 0 6px; font-weight:600; }
  p { margin:0 0 12px; font-size:12px; color:#a1a1aa; line-height:1.5; }
  input { width:100%; box-sizing:border-box; padding:9px 11px; border-radius:9px; border:1px solid #2a2a30; background:#0c0c0e; color:#e4e4e7; font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; font-size:13px; }
  input:focus { outline:2px solid #7f92de; outline-offset:1px; }
  .actions { display:flex; gap:8px; justify-content:flex-end; margin-top:12px; }
  button { padding:7px 14px; border-radius:9px; border:1px solid #2a2a30; background:#0c0c0e; color:#e4e4e7; cursor:pointer; font-family:inherit; font-size:13px; }
  button.primary { background:#7f92de; color:#0c0c0e; border-color:#7f92de; }
</style>
</head>
<body>
  <div class="card">
    <h1>Adresse du serveur mAI</h1>
    <p>Saisissez l'URL du serveur à charger au démarrage. La valeur précédente est préremplie.</p>
    <input id="u" type="url" value="${prefill.replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;")}">
    <div class="actions">
      <button id="cancel">Annuler</button>
      <button class="primary" id="ok">Charger</button>
    </div>
  </div>
  <script>
    const u = document.getElementById("u");
    if (u) { u.focus(); u.select(); }
  </script>
</body>
</html>`;
  const window = new BrowserWindow({
    width: 420,
    height: 210,
    resizable: false,
    minimizable: false,
    maximizable: false,
    closable: true,
    alwaysOnTop: true,
    title: "mAI — serveur",
    backgroundColor: "#0d0d10",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const tempHtmlPath = path.join(app.getPath("temp"), `mai-ask-url-${Date.now()}.html`);
  fs.writeFileSync(tempHtmlPath, html, "utf8");
  try {
    await window.loadFile(tempHtmlPath);
  } finally {
    try { fs.unlinkSync(tempHtmlPath); } catch {}
  }

  try {
    const value = await window.webContents.executeJavaScript(
      `new Promise((resolve) => {
        const u=document.getElementById("u");
        const ok=document.getElementById("ok");
        const cancel=document.getElementById("cancel");
        const done=(v)=>resolve(v);
        if (ok) ok.onclick=()=>done(u.value);
        if (cancel) cancel.onclick=()=>done(null);
        if (u) {
          u.addEventListener("keydown",(e)=>{
            if (e.key==="Enter") done(u.value);
            if (e.key==="Escape") done(null);
          });
          u.focus(); u.select();
        }
      })`,
    );
    try { if (!window.isDestroyed()) window.close(); } catch {}
    return typeof value === "string" ? value : null;
  } catch {
    try { if (!window.isDestroyed()) window.close(); } catch {}
    return null;
  }
}

async function resolveAppUrl(): Promise<string> {
  const opts = getUrlValidationOptions();
  const preferencesPath = path.join(app.getPath("userData"), PREFERENCES_FILE);
  const { url: last, wasReset } = readAndSanitizeStoredAppUrl(preferencesPath, opts);
  if (last) {
    return last;
  }
  if (wasReset) {
    persistAppUrl(DEFAULT_APP_URL);
    return DEFAULT_APP_URL;
  }
  const prefill = DEFAULT_APP_URL;
  const chosen = await askAppUrl(prefill);
  const candidate = chosen && chosen.trim() ? chosen.trim() : prefill;
  const normalized = normalizeAppOrigin(candidate, opts);
  if (normalized) {
    persistAppUrl(normalized);
    return normalized;
  }
  persistAppUrl(prefill);
  return prefill;
}

async function readWebBuildId(): Promise<string | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(`${APP_URL}/api/app-version`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) return null;

    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || !("buildId" in data)) {
      return null;
    }
    const buildId = (data as { buildId?: unknown }).buildId;
    return typeof buildId === "string" && buildId.trim() ? buildId : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function isWebPageSafeToReload(window: BrowserWindow): Promise<boolean> {
  if (
    window.isDestroyed() ||
    window.webContents.isDestroyed() ||
    !window.isFocused() ||
    window.webContents.isLoadingMainFrame()
  ) {
    return false;
  }

  try {
    return await window.webContents.executeJavaScript(`
      (() => {
        if (document.visibilityState !== "visible") return false;

        const blocked = [...document.querySelectorAll("[data-app-update-blocked]")]
          .some((element) => {
            const value = element.getAttribute("data-app-update-blocked");
            return value !== null && !["false", "0", ""].includes(value.toLowerCase());
          });
        if (blocked) return false;

        const hasUnsavedFormValue = [...document.querySelectorAll(
          'input:not([type="file"]):not([type="hidden"]), textarea, select'
        )].some((field) => {
          if (field instanceof HTMLInputElement) {
            if (field.readOnly || field.disabled) return false;
            if (["checkbox", "radio"].includes(field.type)) {
              return field.checked !== field.defaultChecked;
            }
            return field.value !== field.defaultValue;
          }
          if (field instanceof HTMLTextAreaElement) {
            return !field.readOnly && !field.disabled && field.value !== field.defaultValue;
          }
          if (field instanceof HTMLSelectElement) {
            return !field.disabled && [...field.options].some(
              (option) => option.selected !== option.defaultSelected
            );
          }
          return false;
        });
        if (hasUnsavedFormValue) return false;

        if (document.querySelector(
          '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], dialog[open]'
        )) return false;

        const active = document.activeElement;
        if (active instanceof HTMLElement) {
          const editable = active.matches(
            'input:not([type="file"]):not([type="hidden"]), textarea, select'
          ) || active.isContentEditable;
          if (editable) {
            const isEmptyComposer = active instanceof HTMLTextAreaElement &&
              active.closest("[data-app-update-blocked]")?.getAttribute("data-app-update-blocked") === "false" &&
              !active.value.trim();
            if (!isEmptyComposer) return false;
          }
        }

        return true;
      })()
    `);
  } catch {
    return false;
  }
}

function stopPendingUpdateChecks(): void {
  if (pendingUpdateTimer) {
    clearInterval(pendingUpdateTimer);
    pendingUpdateTimer = null;
  }
}

function schedulePendingUpdateChecks(): void {
  if (pendingUpdateTimer) return;
  pendingUpdateTimer = setInterval(() => {
    void tryReloadForPendingWebUpdate();
  }, PENDING_UPDATE_RETRY_INTERVAL_MS);
  pendingUpdateTimer.unref();
}

async function tryReloadForPendingWebUpdate(): Promise<void> {
  const window = mainWindow;
  if (
    !window ||
    !pendingWebBuildId ||
    webReloadInProgress ||
    reloadSafetyCheckInProgress
  ) {
    return;
  }

  reloadSafetyCheckInProgress = true;
  try {
    if (!(await isWebPageSafeToReload(window))) {
      safePageSince = null;
      return;
    }

    const now = Date.now();
    safePageSince ??= now;
    if (
      now - lastUserActivityAt < USER_IDLE_BEFORE_RELOAD_MS ||
      now - safePageSince < SAFE_PAGE_GRACE_MS
    ) {
      return;
    }

    reloadTargetBuildId = pendingWebBuildId;
    webReloadInProgress = true;
    window.webContents.reload();
  } finally {
    reloadSafetyCheckInProgress = false;
  }
}

async function checkForWebUpdate(): Promise<void> {
  if (versionCheckInProgress || !mainWindow || mainWindow.isDestroyed()) return;
  versionCheckInProgress = true;

  try {
    const buildId = await readWebBuildId();
    if (!buildId) return;

    if (currentWebBuildId === null) {
      currentWebBuildId = buildId;
      sendWebUpdate();
      return;
    }

    if (buildId === currentWebBuildId) {
      pendingWebBuildId = null;
      safePageSince = null;
      stopPendingUpdateChecks();
      sendWebUpdate();
      return;
    }

    pendingWebBuildId = buildId;
    schedulePendingUpdateChecks();
    sendWebUpdate();
    notifyWebUpdate(buildId);
    await tryReloadForPendingWebUpdate();
  } finally {
    versionCheckInProgress = false;
  }
}

function getIconPath(): string | undefined {
  if (process.platform === "win32") {
    return path.join(__dirname, "../build/icon.ico");
  }
  if (process.platform === "darwin") {
    return path.join(__dirname, "../build/icon.icns");
  }
  return path.join(__dirname, "../build/icon.png");
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function showOfflinePage(): void {
  if (!mainWindow || mainWindow.isDestroyed() || offlineActive) return;
  offlineActive = true;
  void mainWindow
    .loadFile(path.join(__dirname, "offline/index.html"))
    .catch((error) => console.error("[mAI] page hors-ligne indisponible :", error));
}

function sendWebUpdate(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send("desktop:web-update", {
    pending: Boolean(pendingWebBuildId),
  });
}

function sendAppUpdate(): void {
  if (!mainWindow || mainWindow.isDestroyed() || !appUpdateDisponible) return;
  mainWindow.webContents.send("desktop:update-available", appUpdateDisponible);
}

function notifyWebUpdate(buildId: string): void {
  if (lastNotifiedBuildId === buildId) return;
  lastNotifiedBuildId = buildId;
  if (mainWindow?.isFocused()) return;
  notifierBureau({
    body: "La nouvelle version sera appliquée dès que possible.",
    iconPath: getIconPath(),
    onClick: showMainWindow,
    title: "Mise à jour de mAI prête",
  });
}

async function verifierMiseAJourBureau(): Promise<void> {
  try {
    const resultat = await checkForUpdates();
    if (!resultat.hasUpdate) return;
    appUpdateDisponible = { version: resultat.latestVersion };
    sendAppUpdate();
    if (mainWindow && !mainWindow.isFocused()) {
      notifierBureau({
        body: `Version ${resultat.latestVersion ?? ""} disponible. Ouvrez À propos pour l’installer.`,
        iconPath: getIconPath(),
        onClick: openAboutWindow,
        title: "mise à jour mAI",
      });
    }
  } catch (error) {
    console.warn("[mAI] vérification de version impossible :", error);
  }
}

function navigateDeepLink(chemin: string): void {
  pendingDeepLinkPath = chemin;
  showMainWindow();
  const window = mainWindow;
  if (!window || window.webContents.isLoadingMainFrame()) return;
  const cible = pendingDeepLinkPath;
  pendingDeepLinkPath = null;
  if (!cible) return;
  offlineActive = false;
  void window
    .loadURL(new URL(cible, APP_URL).toString(), {
      extraHeaders: "pragma: no-cache\n",
    })
    .catch(() => showOfflinePage());
}

async function lireJetonSessionBureau(): Promise<string | null> {
  const window = mainWindow;
  if (!window || window.isDestroyed()) return null;
  try {
    const trustedOrigin =
      getTrustedOrigin(window.webContents.getURL(), getUrlValidationOptions()) ??
      OFFICIAL_APP_ORIGIN;
    const cookies = await window.webContents.session.cookies.get({
      url: trustedOrigin,
    });
    return pickSessionToken(cookies);
  } catch (error) {
    console.warn("[mAI] lecture du cookie de session impossible :", error);
    return null;
  }
}

async function ouvrirCodeDepuisBureau(opts?: { workspacePath?: string }): Promise<void> {
  showMainWindow();
  const sessionToken = await lireJetonSessionBureau();
  if (!sessionToken) {
    notifierBureau({
      body: "Connectez-vous à mAI dans la fenêtre principale avant d’ouvrir mAICLI.",
      iconPath: getIconPath(),
      onClick: showMainWindow,
      title: "mAICLI",
    });
    return;
  }
  const resultat = await launchCode({ ...(opts ?? {}), sessionToken });
  if (!resultat.success) {
    notifierBureau({
      body: resultat.error ?? "Impossible d’ouvrir mAICLI.",
      iconPath: getIconPath(),
      onClick: showMainWindow,
      title: "mAICLI",
    });
  }
}

async function handleDeepLink(raw: string): Promise<void> {
  const lien = parseDeepLink(raw);
  if (!lien) return;
  if (lien.kind === "code") {
    await ouvrirCodeDepuisBureau();
    return;
  }
  if (lien.kind === "cli") {
    showMainWindow();
    const res = await openCliWindow();
    if (!res.success) {
      notifierBureau({
        body: res.error ?? "Impossible d’ouvrir mAI CLI.",
        iconPath: getIconPath(),
        onClick: showMainWindow,
        title: "mAI CLI",
      });
    }
    return;
  }
  navigateDeepLink(lien.path);
}

function createWindow(): void {
  const iconPath = getIconPath();

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: APP_TITLE,
    backgroundColor: "#0a0a0a",
    icon: iconPath,
    show: false, // on montre après ready-to-show pour éviter flash blanc
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      additionalArguments: [
        `--mai-version=${app.getVersion()}`,
        ...(getUrlValidationOptions().allowDevLoopback &&
        getUrlValidationOptions().isPackaged === false
          ? ["--mai-allow-dev-loopback"]
          : []),
      ],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Affiche quand le contenu est prêt
  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
    mainWindow?.focus();
  });

  mainWindow.webContents.on("did-finish-load", () => {
    if (reloadTargetBuildId) {
      currentWebBuildId = reloadTargetBuildId;
      pendingWebBuildId = null;
      reloadTargetBuildId = null;
      safePageSince = null;
      stopPendingUpdateChecks();
    }
    webReloadInProgress = false;
    const adresse = mainWindow?.webContents.getURL() ?? "";
    if (adresse.startsWith(APP_URL)) {
      offlineActive = false;
    }
    if (pendingDeepLinkPath && adresse.startsWith(APP_URL)) {
      const chemin = pendingDeepLinkPath;
      pendingDeepLinkPath = null;
      void mainWindow
        ?.loadURL(new URL(chemin, APP_URL).toString(), {
          extraHeaders: "pragma: no-cache\n",
        })
        .catch(() => showOfflinePage());
      return;
    }
    sendWebUpdate();
    void checkForWebUpdate();
  });

  mainWindow.on("focus", () => {
    lastUserActivityAt = Date.now();
    void checkForWebUpdate();
  });

  // Charge l'URL officielle (iframe = loadURL en Electron)
  const targetAppArg = process.argv.find((a) => a.startsWith("--app="));
  const targetApp = targetAppArg
    ? targetAppArg.split("=")[1].toLowerCase().trim()
    : (process.env.MAI_APP || "").toLowerCase().trim();
  const launchUrl = targetApp
    ? `${APP_URL}/?app=${encodeURIComponent(targetApp)}`
    : APP_URL;
  mainLaunchUrl = launchUrl;

  mainWindow.loadURL(launchUrl, { extraHeaders: "pragma: no-cache\n" }).catch((err) => {
    console.error("[mAI] loadURL failed:", err);
    showOfflinePage();
  });

  // Gestion des liens externes : ouvrir dans le navigateur système
  const handleExternal = (url: string): boolean => {
    try {
      const parsed = new URL(url);
      const isInternal =
        parsed.origin === new URL(APP_URL).origin &&
        isValidAppUrl(url, getUrlValidationOptions());
      if (isInternal) return false; // laisse Electron naviguer
      if (["https:", "http:", "mailto:"].includes(parsed.protocol)) {
        void shell.openExternal(url).catch(() => {
          dialog.showErrorBox("Lien inaccessible", "Impossible d’ouvrir ce lien dans votre navigateur.");
        });
      }
      return true;
    } catch {
      return true;
    }
  };

  // Intercepte les tentatives d'ouverture de nouvelle fenêtre (target=_blank, window.open)
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!handleExternal(url)) {
      void mainWindow?.loadURL(url, { extraHeaders: "pragma: no-cache\n" }).catch(() => {
        dialog.showErrorBox("Page inaccessible", "Impossible de charger cette page. Vérifiez votre connexion puis réessayez.");
      });
    }
    return { action: "deny" };
  });

  // Intercepte la navigation dans la même fenêtre vers un domaine externe
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (handleExternal(url)) {
      event.preventDefault();
    }
  });

  // Gestion des erreurs de chargement (offline)
  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (isMainFrame && webReloadInProgress) {
      webReloadInProgress = false;
      reloadTargetBuildId = null;
    }
    // Ignore les erreurs d'abandon (ex: navigation interrompue)
    if (errorCode === -3) return; // ERR_ABORTED
    console.error(`[mAI] did-fail-load ${errorCode} ${errorDescription} @ ${validatedURL}`);
    const echecDuLancement =
      validatedURL === launchUrl ||
      validatedURL === `${launchUrl}/` ||
      validatedURL === APP_URL ||
      validatedURL === `${APP_URL}/`;
    if (mainWindow && echecDuLancement) {
      showOfflinePage();
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  createMenu();
}

function createMenu(): void {
  const isMac = process.platform === "darwin";
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: APP_TITLE,
            submenu: [
              {
                label: "À propos de mAI",
                click: () => {
                  openAboutWindow();
                },
              },
              { type: "separator" as const },
              { role: "services" as const },
              { type: "separator" as const },
              { role: "hide" as const },
              { role: "hideOthers" as const },
              { role: "unhide" as const },
              { type: "separator" as const },
              { role: "quit" as const },
            ],
          },
        ]
      : []),
    {
      label: "Fichier",
      submenu: [isMac ? { role: "close" as const } : { role: "quit" as const }],
    },
    {
      label: "Édition",
      submenu: [
        { role: "undo" as const },
        { role: "redo" as const },
        { type: "separator" as const },
        { role: "cut" as const },
        { role: "copy" as const },
        { role: "paste" as const },
        { role: "selectAll" as const },
      ],
    },
    {
      label: "Affichage",
      submenu: [
        { role: "reload" as const },
        { role: "forceReload" as const },
        { role: "toggleDevTools" as const },
        { type: "separator" as const },
        { role: "resetZoom" as const },
        { role: "zoomIn" as const },
        { role: "zoomOut" as const },
        { type: "separator" as const },
        { role: "togglefullscreen" as const },
      ],
    },
    {
      label: "Applications",
      submenu: [
        {
          label: "Ouvrir mAICLI",
          click: () => {
            void ouvrirCodeDepuisBureau();
          },
        },
        {
          label: "Ouvrir mAI CLI (Terminal)",
          click: () => {
            void openCliWindow();
          },
        },
      ],
    },
    {
      label: "Fenêtre",
      submenu: [
        { role: "minimize" as const },
        { role: "zoom" as const },
        ...(isMac
          ? [
              { type: "separator" as const },
              { role: "front" as const },
              { type: "separator" as const },
              { role: "window" as const },
            ]
          : [{ role: "close" as const }]),
      ],
    },
    {
      role: "help",
      submenu: [
        {
          label: `Ouvrir ${APP_URL}`,
          click: async () => {
            await shell.openExternal(APP_URL);
          },
        },
        {
          label: "À propos de mAI",
          click: () => {
            openAboutWindow();
          },
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

// Seconde instance : focus la fenêtre existante
app.on("second-instance", (_event, argv) => {
  showMainWindow();
  const lien = argv.find((argument) => argument.startsWith("mai://"));
  if (lien) void handleDeepLink(lien);
});

app.on("open-url", (event, url) => {
  event.preventDefault();
  if (app.isReady()) {
    void handleDeepLink(url);
  } else {
    pendingDeepLinkRaw = url;
  }
});

app.whenReady().then(async () => {
  if (!gotLock) return;
  try {
    APP_URL = await resolveAppUrl();
  } catch (error) {
    console.error("[mAI] resolveAppUrl failed:", error);
  }
  // Sur macOS, icône dock (si png disponible)
  if (process.platform === "darwin") {
    try {
      const icon = nativeImage.createFromPath(path.join(__dirname, "../build/icon.png"));
      if (!icon.isEmpty()) app.dock?.setIcon(icon);
    } catch {
      // ignore
    }
  }

  createWindow();

  try {
    const defaultApp = (process as NodeJS.Process & { defaultApp?: boolean }).defaultApp;
    if (defaultApp && process.argv[1]) {
      app.setAsDefaultProtocolClient("mai", process.execPath, [path.resolve(process.argv[1])]);
    } else {
      app.setAsDefaultProtocolClient("mai");
    }
  } catch (error) {
    console.warn("[mAI] enregistrement du protocole mai:// impossible :", error);
  }

  registerCliSessionTokenProvider(lireJetonSessionBureau);

  createTray({
    iconPath: getIconPath(),
    onCheckUpdates: openAboutWindow,
    onOpenCli: () => {
      void openCliWindow();
    },
    onQuit: () => app.quit(),
    onShow: showMainWindow,
  });
  const raccourci = globalShortcut.register("CommandOrControl+Shift+M", showMainWindow);
  if (!raccourci) {
    console.warn("[mAI] raccourci global déjà utilisé : CommandOrControl+Shift+M");
  }

  const lienInitial =
    pendingDeepLinkRaw ?? process.argv.find((argument) => argument.startsWith("mai://"));
  pendingDeepLinkRaw = null;
  if (lienInitial) void handleDeepLink(lienInitial);

  const appUpdatePoll = setInterval(() => {
    void verifierMiseAJourBureau();
  }, 6 * 60 * 60 * 1000);
  appUpdatePoll.unref();
  setTimeout(() => void verifierMiseAJourBureau(), 4000).unref();

  const versionPoll = setInterval(() => {
    void checkForWebUpdate();
  }, WEB_VERSION_POLL_INTERVAL_MS);
  versionPoll.unref();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  destroyTray();
});

// Sécurité : désactive la navigation vers file:// etc
app.on("web-contents-created", (_event, contents) => {
  contents.on("will-attach-webview", (event) => {
    event.preventDefault();
  });
});

// Les fonctions locales sont réservées au frame principal d'une origine de confiance
// immuable (séparée de toute préférence utilisateur ou variable modifiable).
function trustedSender(
  event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent
): boolean {
  try {
    return (
      event.sender === mainWindow?.webContents &&
      event.senderFrame === event.sender.mainFrame &&
      isTrustedSenderOrigin(event.senderFrame?.url, getUrlValidationOptions())
    );
  } catch {
    return false;
  }
}

ipcMain.on("desktop:user-activity", (event) => {
  if (trustedSender(event)) {
    lastUserActivityAt = Date.now();
  }
});

// La page hors-ligne est un document local : elle ne peut pas passer la garde
// d'origine du site, mais elle doit pouvoir relancer la connexion.
function trustedOfflineSender(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean {
  try {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) {
      return false;
    }
    const url = event.senderFrame?.url ?? "";
    return url.startsWith("file://") && url.includes("/offline/index.html");
  } catch {
    return false;
  }
}

ipcMain.handle("desktop:retry-connection", (event) => {
  if (!trustedSender(event) && !trustedOfflineSender(event)) {
    return { success: false };
  }
  if (!mainWindow || mainWindow.isDestroyed()) {
    return { success: false };
  }
  offlineActive = false;
  void mainWindow
    .loadURL(mainLaunchUrl, { extraHeaders: "pragma: no-cache\n" })
    .catch(() => showOfflinePage());
  return { success: true };
});

ipcMain.on("desktop:quit", (event) => {
  if (trustedSender(event) || trustedOfflineSender(event)) {
    app.quit();
  }
});

ipcMain.handle("desktop:get-update-state", (event) => {
  if (!trustedSender(event)) {
    return { appUpdate: null, webPending: false };
  }
  return {
    appUpdate: appUpdateDisponible,
    webPending: Boolean(pendingWebBuildId),
  };
});

ipcMain.handle("desktop:apply-web-update", (event) => {
  if (!trustedSender(event)) {
    return { error: "Mise à jour refusée depuis cette fenêtre.", success: false };
  }
  if (!mainWindow || mainWindow.isDestroyed() || !pendingWebBuildId) {
    return { error: "Aucune mise à jour en attente.", success: false };
  }
  reloadTargetBuildId = pendingWebBuildId;
  webReloadInProgress = true;
  mainWindow.webContents.reload();
  return { success: true };
});

ipcMain.handle("desktop:open-about", (event) => {
  if (!trustedSender(event)) return;
  openAboutWindow();
});

ipcMain.handle("desktop:open-cli", async (event) => {
  if (!trustedSender(event)) return { success: false, error: "Ouverture du CLI refusée depuis cette fenêtre." };
  return openCliWindow();
});

async function handleLaunchCodeIpc(
  event: Electron.IpcMainInvokeEvent,
  opts?: { workspacePath?: string }
) {
  if (!trustedSender(event)) {
    return { success: false, error: "Ouverture de mAICLI refusée depuis cette fenêtre." };
  }
  // Le cookie de session mAI est httpOnly : seul le Main peut le lire. Il est
  // transmis à mAICLI via l environnement et un fichier 0600, jamais par CLI argv ou renderer.
  const trustedOrigin = getTrustedOrigin(
    event.senderFrame?.url,
    getUrlValidationOptions()
  );
  if (!trustedOrigin) {
    return { success: false, error: "Ouverture de mAICLI refusée depuis cette origine." };
  }
  let sessionToken: string | null = null;
  try {
    const originCookies = await event.sender.session.cookies.get({
      url: trustedOrigin,
    });
    sessionToken = pickSessionToken(originCookies);
  } catch (error) {
    console.warn("[mAI] lecture du cookie de session impossible :", error);
  }
  if (!sessionToken) {
    return { success: false, error: sessionTokenError() };
  }
  return launchCode({ ...(opts ?? {}), sessionToken });
}

function handleGetCodeStatusIpc(event: Electron.IpcMainInvokeEvent) {
  if (!trustedSender(event)) return { installed: false };
  const embedded = readEmbeddedCodeVersion();
  const error = codeVersionError();
  return {
    error: error ?? undefined,
    installed: Boolean(resolveCodeExecutable()) && !error,
    version: embedded?.version,
  };
}

const localRuntimeView = new LocalRuntimeViewController();

ipcMain.handle("desktop:launch-mai-code", (event, opts) => handleLaunchCodeIpc(event, opts));
ipcMain.handle("desktop:open-code", (event, opts) => handleLaunchCodeIpc(event, opts));
ipcMain.handle("desktop:get-code-status", (event) => handleGetCodeStatusIpc(event));
ipcMain.handle("desktop:list-local-sessions", async (event) => {
  if (!trustedSender(event)) return [];
  return localRuntimeView.listLocalSessions();
});
ipcMain.handle(
  "desktop:open-local-session",
  (event, opts: { mode: "agent" | "plan"; sessionId?: string }) => {
    if (!trustedSender(event) || !mainWindow || mainWindow.isDestroyed()) {
      return { ok: false };
    }
    const mode = opts?.mode === "plan" ? "plan" : "agent";
    const ok = localRuntimeView.ensureAttached(mainWindow, {
      mode,
      sessionId: opts?.sessionId,
    });
    return { ok };
  }
);
ipcMain.handle(
  "desktop:set-local-view-bounds",
  (event, bounds: { height: number; width: number; x: number; y: number }) => {
    if (!trustedSender(event)) return;
    localRuntimeView.setBounds(bounds);
  }
);
ipcMain.handle("desktop:set-local-view-visible", (event, visible: boolean) => {
  if (!trustedSender(event)) return;
  if (!visible) {
    localRuntimeView.hide();
  }
});
