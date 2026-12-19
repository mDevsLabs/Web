import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const appUrlModulePath = "../../apps/desktop/src/app-url";
const {
  isExplicitDevMode,
  isTrustedSenderOrigin,
  isValidAppUrl,
  OFFICIAL_APP_ORIGIN,
  readAndSanitizeStoredAppUrl,
  resolveDefaultAppUrl,
} = (await import(
  appUrlModulePath
)) as typeof import("../../apps/desktop/src/app-url");

function createJwt(): string {
  const encode = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj), "utf8")
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/[=]+$/, "");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    email: "user@mai.fr",
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}.sig`;
}

let tempDir: string | null = null;

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  if (tempDir) {
    fs.rmSync(tempDir, { force: true, recursive: true });
    tempDir = null;
  }
});

describe("Validation d'origine et allowlist mAI Desktop", () => {
  it("refuse http:// en production et hors mode développement loopback explicite", () => {
    expect(isValidAppUrl("http://mai-officiel.vercel.app")).toBe(false);
    expect(isValidAppUrl("http://evil.example.com")).toBe(false);
    expect(
      isValidAppUrl("http://localhost:3000", {
        allowDevLoopback: false,
        isPackaged: false,
      })
    ).toBe(false);
    expect(
      isValidAppUrl("http://localhost:3000", {
        allowDevLoopback: true,
        isPackaged: true,
      })
    ).toBe(false);
    expect(
      isValidAppUrl("http://evil.example.com", {
        allowDevLoopback: true,
        isPackaged: false,
      })
    ).toBe(false);

    expect(
      isValidAppUrl("http://localhost:3000", {
        allowDevLoopback: true,
        isPackaged: false,
      })
    ).toBe(true);
    expect(
      isValidAppUrl("http://127.0.0.1:3000", {
        allowDevLoopback: true,
        isPackaged: false,
      })
    ).toBe(true);
  });

  it("impose une allowlist stricte d'origines HTTPS", () => {
    expect(isValidAppUrl("https://mai-officiel.vercel.app")).toBe(true);
    expect(isValidAppUrl("https://mai-web.vercel.app")).toBe(true);
    expect(isValidAppUrl("https://evil.example.com")).toBe(false);
    expect(isValidAppUrl("https://mai-officiel.vercel.app.evil.com")).toBe(
      false
    );
    expect(isValidAppUrl("https://user:pass@mai-officiel.vercel.app")).toBe(
      false
    );
    expect(isValidAppUrl("file:///etc/passwd")).toBe(false);
    expect(isValidAppUrl("javascript:alert(1)")).toBe(false);

    expect(isTrustedSenderOrigin("http://mai-officiel.vercel.app")).toBe(false);
    expect(isTrustedSenderOrigin("https://evil.example.com")).toBe(false);
    expect(isTrustedSenderOrigin("https://mai-officiel.vercel.app")).toBe(true);
  });

  it("rejette MAI_DESKTOP_APP_URL non autorisée et revient sur l'origine officielle", () => {
    expect(resolveDefaultAppUrl("http://evil.example.com")).toBe(
      OFFICIAL_APP_ORIGIN
    );
    expect(resolveDefaultAppUrl("https://attacker.vercel.app")).toBe(
      OFFICIAL_APP_ORIGIN
    );
    expect(resolveDefaultAppUrl("https://mai-web.vercel.app")).toBe(
      "https://mai-web.vercel.app"
    );
    expect(isExplicitDevMode({ NODE_ENV: "development" }, true)).toBe(false);
    expect(isExplicitDevMode({ NODE_ENV: "development" }, false)).toBe(true);
  });

  it("invalide et réinitialise au démarrage toute préférence HTTP stockée", () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "mai-desktop-prefs-"));
    const prefsFile = path.join(tempDir, "preferences.json");
    fs.writeFileSync(
      prefsFile,
      JSON.stringify({ appUrl: "http://mitm.local", theme: "dark" }),
      "utf8"
    );

    const res = readAndSanitizeStoredAppUrl(prefsFile, {
      allowDevLoopback: false,
      isPackaged: true,
    });
    expect(res).toEqual({ url: null, wasReset: true });

    const rewritten = JSON.parse(fs.readFileSync(prefsFile, "utf8")) as Record<
      string,
      unknown
    >;
    expect(rewritten.appUrl).toBeUndefined();
    expect(rewritten.theme).toBe("dark");
  });
});

describe("IPC desktop:launch-mai-code et séparation de trustedSender", () => {
  it("refuse les origines HTTP / hors allowlist et n'appelle jamais cookies.get({})", async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "mai-desktop-main-"));
    const prefsFile = path.join(tempDir, "preferences.json");
    fs.writeFileSync(
      prefsFile,
      JSON.stringify({ appUrl: "http://evil-stored.local" }),
      "utf8"
    );

    const handlers = new Map<string, (...args: any[]) => any>();
    const cookiesGet = vi.fn(
      async () => [] as Array<{ name: string; value: string }>
    );
    const launchCode = vi.fn(async () => ({ success: true }));
    const windows: any[] = [];

    class MockBrowserWindow {
      webContents: any;
      destroyed = false;
      constructor() {
        const mainFrame = { url: OFFICIAL_APP_ORIGIN };
        this.webContents = {
          getURL: () => mainFrame.url,
          id: windows.length + 1,
          isDestroyed: () => this.destroyed,
          isLoadingMainFrame: () => false,
          mainFrame,
          on: vi.fn(),
          once: vi.fn(),
          reload: vi.fn(),
          send: vi.fn(),
          session: {
            cookies: {
              get: cookiesGet,
            },
          },
          setWindowOpenHandler: vi.fn(),
        };
        windows.push(this);
      }
      isDestroyed() {
        return this.destroyed;
      }
      isFocused() {
        return false;
      }
      async loadURL(url: string) {
        this.webContents.mainFrame.url = url;
      }
      async loadFile() {}
      on() {}
      once() {}
      show() {}
      focus() {}
      isMinimized() {
        return false;
      }
      restore() {}
    }

    vi.doMock("electron", () => {
      const electronMock = {
        app: {
          commandLine: { appendSwitch: vi.fn() },
          disableHardwareAcceleration: vi.fn(),
          getPath: () => tempDir!,
          getVersion: () => "0.9.8",
          isPackaged: true,
          isReady: () => true,
          on: vi.fn(),
          quit: vi.fn(),
          requestSingleInstanceLock: () => true,
          setAsDefaultProtocolClient: vi.fn(),
          setPath: vi.fn(),
          whenReady: () => Promise.resolve(),
        },
        BrowserWindow: MockBrowserWindow,
        dialog: { showErrorBox: vi.fn() },
        globalShortcut: { register: vi.fn(() => true), unregisterAll: vi.fn() },
        ipcMain: {
          handle: (channel: string, fn: (...args: any[]) => any) => {
            handlers.set(channel, fn);
          },
          on: vi.fn(),
        },
        Menu: {
          buildFromTemplate: vi.fn(() => ({})),
          setApplicationMenu: vi.fn(),
        },
        nativeImage: { createFromPath: vi.fn(() => ({ isEmpty: () => true })) },
        shell: { openExternal: vi.fn(async () => {}) },
      };
      return { ...electronMock, default: electronMock };
    });
    vi.doMock("../../apps/desktop/src/code-launcher", () => ({
      codeVersionError: () => null,
      launchCode,
      readEmbeddedCodeVersion: () => ({ version: "0.9.8" }),
      resolveCodeExecutable: () => "/tmp/code",
    }));
    vi.doMock("../../apps/desktop/src/cli-window", () => ({
      openCliWindow: vi.fn(async () => ({ success: true })),
      registerCliSessionTokenProvider: vi.fn(),
    }));
    vi.doMock("../../apps/desktop/src/about-window", () => ({
      openAboutWindow: vi.fn(),
    }));
    vi.doMock("../../apps/desktop/src/notifications", () => ({
      notifierBureau: vi.fn(),
    }));
    vi.doMock("../../apps/desktop/src/tray", () => ({
      createTray: vi.fn(),
      destroyTray: vi.fn(),
    }));
    vi.doMock("../../apps/desktop/src/updater", () => ({
      checkForUpdates: vi.fn(async () => ({ hasUpdate: false })),
    }));

    const desktopMainModule = "../../apps/desktop/src/main";
    await import(desktopMainModule);
    await new Promise((r) => setTimeout(r, 10));

    expect(windows).toHaveLength(1);
    const mainWin = windows[0]!;
    expect(mainWin.webContents.mainFrame.url).toBe(OFFICIAL_APP_ORIGIN);

    const sanitizedPrefs = JSON.parse(fs.readFileSync(prefsFile, "utf8")) as {
      appUrl?: string;
    };
    expect(sanitizedPrefs.appUrl).toBe(OFFICIAL_APP_ORIGIN);

    const launchMaiCodeHandler = handlers.get("desktop:launch-mai-code")!;
    expect(launchMaiCodeHandler).toBeTypeOf("function");

    // 1. Rejette une frame HTTP même sur le même host.
    mainWin.webContents.mainFrame.url = "http://mai-officiel.vercel.app";
    const httpAttempt = await launchMaiCodeHandler({
      sender: mainWin.webContents,
      senderFrame: mainWin.webContents.mainFrame,
    });
    expect(httpAttempt.success).toBe(false);
    expect(cookiesGet).not.toHaveBeenCalled();

    // 2. Rejette un domaine hors allowlist.
    mainWin.webContents.mainFrame.url = "https://attacker.example.com";
    const evilAttempt = await launchMaiCodeHandler({
      sender: mainWin.webContents,
      senderFrame: mainWin.webContents.mainFrame,
    });
    expect(evilAttempt.success).toBe(false);
    expect(cookiesGet).not.toHaveBeenCalled();

    // 3. Sur origine de confiance sans cookie local, n'effectue jamais de repli cookies.get({}).
    mainWin.webContents.mainFrame.url = OFFICIAL_APP_ORIGIN;
    const missingCookie = await launchMaiCodeHandler({
      sender: mainWin.webContents,
      senderFrame: mainWin.webContents.mainFrame,
    });
    expect(missingCookie.success).toBe(false);
    expect(cookiesGet).toHaveBeenCalledTimes(1);
    expect(cookiesGet).toHaveBeenCalledWith({ url: OFFICIAL_APP_ORIGIN });
    expect(cookiesGet).not.toHaveBeenCalledWith({});

    // 4. Avec cookie valide sur l'origine de confiance, transmet le jeton à mAI Code sans cookies.get({}).
    cookiesGet.mockClear();
    const jwt = createJwt();
    cookiesGet.mockResolvedValueOnce([
      { name: "mai_session_token", value: jwt },
    ]);
    const okAttempt = await launchMaiCodeHandler(
      {
        sender: mainWin.webContents,
        senderFrame: mainWin.webContents.mainFrame,
      },
      { workspacePath: "/tmp/ws" }
    );
    expect(okAttempt).toEqual({ success: true });
    expect(cookiesGet).toHaveBeenCalledTimes(1);
    expect(cookiesGet).toHaveBeenCalledWith({ url: OFFICIAL_APP_ORIGIN });
    expect(cookiesGet).not.toHaveBeenCalledWith({});
    expect(launchCode).toHaveBeenCalledWith({
      sessionToken: jwt,
      workspacePath: "/tmp/ws",
    });
  });
});
