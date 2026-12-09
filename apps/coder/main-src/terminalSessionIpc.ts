/**
 * Shared terminal-session IPC — 给"全能终端"窗口与 agent Terminal tool 复用。
 * 会话本身由 terminalSessionService.ts 管理；这里只暴露 IPC 面。
 */

import { existsSync, statSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import {
  BrowserWindow,
  dialog,
  type FileFilter,
  ipcMain,
  nativeTheme,
  type WebContents,
} from "electron";
import {
  nativeWindowChromeFromAppearance,
  normalizeAppearanceSettings,
} from "../src/appearanceSettings.js";
import {
  INITIAL_WINDOW_THEME_QUERY_PARAM,
  serializeInitialWindowThemePayload,
} from "../src/initialWindowTheme.js";
import { getSettings } from "./settingsStore.js";
import { listBuiltinTerminalProfiles } from "./terminalBuiltinProfiles.js";
import {
  clearTerminalProfilePassword,
  getTerminalProfilePassword,
  hasTerminalProfilePassword,
  setTerminalProfilePassword,
  setTerminalProfileRuntimePassword,
} from "./terminalProfileSecrets.js";
import { syncTerminalSettings } from "./terminalProfileStore.js";
import {
  assertSessionOwnership,
  clearTerminalSessionAuthPrompt,
  createTerminalSession,
  getTerminalBuffer,
  getTerminalSession,
  killTerminalSession,
  listTerminalSessions,
  renameTerminalSession,
  resizeTerminalSession,
  respondToTerminalSessionAuthPrompt,
  subscribeToSession,
  type TerminalSessionCreateOpts,
  unsubscribeFromSession,
  writeTerminalSession,
} from "./terminalSessionService.js";
import {
  assertSftpOwnership,
  closeTerminalSftpConnection,
  createTerminalSftpDirectory,
  deleteTerminalSftpPath,
  downloadTerminalSftpDirectory,
  downloadTerminalSftpFile,
  listTerminalSftpDirectory,
  openTerminalSftpConnection,
  renameTerminalSftpPath,
  resolveTerminalSftpRealPath,
  startTerminalSftpEditSession,
  statTerminalSftpPath,
  uploadTerminalSftpDirectory,
  uploadTerminalSftpFile,
} from "./terminalSftpService.js";
import type { ThemeChromeScheme } from "./themeChrome.js";
import {
  getWorkspaceRootForWebContents,
  resolveWorkspacePath,
} from "./workspace.js";

const openPromisesByHost = new Map<number, Promise<number | null>>();
const terminalWindowRendererByHost = new Map<number, number>();
const terminalWindowHostByRenderer = new Map<number, number>();

type OpenTerminalWindowOptions = {
  startPage?: boolean;
};

function resolveInitialTerminalWindowTheme(): {
  queryValue: string;
  scheme: ThemeChromeScheme;
  chromeOverride: ReturnType<typeof nativeWindowChromeFromAppearance>;
} {
  const settings = getSettings();
  const ui = (settings.ui ?? {}) as Partial<Record<string, unknown>>;
  const colorMode =
    ui.colorMode === "light" ||
    ui.colorMode === "dark" ||
    ui.colorMode === "system"
      ? ui.colorMode
      : "dark";
  const scheme: ThemeChromeScheme =
    colorMode === "system"
      ? nativeTheme.shouldUseDarkColors
        ? "dark"
        : "light"
      : colorMode;
  const appearance = normalizeAppearanceSettings(ui, scheme);
  return {
    chromeOverride: nativeWindowChromeFromAppearance(appearance, scheme),
    queryValue: serializeInitialWindowThemePayload({
      colorMode,
      scheme,
      ui,
    }),
    scheme,
  };
}

function resolveHostId(sender: WebContents): number {
  return terminalWindowHostByRenderer.get(sender.id) ?? sender.id;
}

function cleanupTerminalWindowMapping(rendererId: number): void {
  const host = terminalWindowHostByRenderer.get(rendererId);
  if (host != null && terminalWindowRendererByHost.get(host) === rendererId) {
    terminalWindowRendererByHost.delete(host);
  }
  terminalWindowHostByRenderer.delete(rendererId);
}

function checkLocalPort(
  host: string,
  port: number
): Promise<{ listening: boolean; error?: string }> {
  // SSRF guard: only loopback hosts allowed from renderer.
  const normalized = host.trim().toLowerCase();
  const allowed =
    normalized === "127.0.0.1" ||
    normalized === "localhost" ||
    normalized === "::1" ||
    normalized === "::ffff:127.0.0.1";
  if (!allowed) {
    return Promise.resolve({ error: "host-not-allowed", listening: false });
  }
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      resolve({ error: "timeout", listening: false });
    }, 800);
    socket.once("connect", () => {
      clearTimeout(timer);
      socket.end();
      resolve({ listening: true });
    });
    socket.once("error", (error) => {
      clearTimeout(timer);
      resolve({
        error: error instanceof Error ? error.message : "connect-failed",
        listening: false,
      });
    });
  });
}

type ResolvedCwd =
  | { cwd: string | undefined; ok: true }
  | { error: string; ok: false };

/**
 * Résout le répertoire de travail d'une session terminal.
 *
 * Le workspace est la frontière : un `cwd` absolu n'y échappe pas. Le chemin
 * passe donc par `resolveWorkspacePath`, qui applique `isPathInsideRoot` puis
 * `fs.realpathSync` — un lien symbolique pointant hors de la racine est
 * refusé comme le serait son chemin réel.
 */
function resolveCwdForSender(
  sender: WebContents,
  cwdRaw?: unknown
): ResolvedCwd {
  const root = getWorkspaceRootForWebContents(sender);
  if (typeof cwdRaw !== "string" || !cwdRaw.trim()) {
    return { cwd: root && existsSync(root) ? root : undefined, ok: true };
  }
  const raw = cwdRaw.trim();
  if (!root) {
    // Aucun workspace ouvert : il n'y a pas de frontière à franchir, le
    // terminal autonome conserve donc son répertoire demandé.
    try {
      if (!path.isAbsolute(raw) || !existsSync(raw)) {
        return { cwd: undefined, ok: true };
      }
      const st = statSync(raw);
      return { cwd: st.isDirectory() ? raw : path.dirname(raw), ok: true };
    } catch {
      return { cwd: undefined, ok: true };
    }
  }
  let full: string;
  try {
    full = resolveWorkspacePath(raw, root);
  } catch (error) {
    const escapes =
      error instanceof Error &&
      /escapes workspace|symlink/i.test(error.message);
    return {
      error: escapes
        ? "Le répertoire de travail doit rester dans l'espace de travail ouvert."
        : "Répertoire de travail invalide.",
      ok: false,
    };
  }
  if (!existsSync(full)) {
    // Dossier encore inexistant : repli sur la racine, comme avant.
    return { cwd: root, ok: true };
  }
  const st = statSync(full);
  return { cwd: st.isDirectory() ? full : path.dirname(full), ok: true };
}

async function ensureTerminalWindowForHostId(
  hostId: number,
  options: OpenTerminalWindowOptions = {}
): Promise<number | null> {
  const existing = terminalWindowRendererByHost.get(hostId);
  if (existing != null) {
    try {
      const { webContents } = await import("electron");
      const contents = webContents.fromId(existing);
      if (contents && !contents.isDestroyed()) {
        return existing;
      }
    } catch {
      /* ignore */
    }
    cleanupTerminalWindowMapping(existing);
  }
  const pending = openPromisesByHost.get(hostId);
  if (pending) {
    return await pending;
  }
  const promise = (async () => {
    try {
      const { webContents } = await import("electron");
      const source = webContents.fromId(hostId);
      if (!source || source.isDestroyed()) {
        return null;
      }
      const initialWorkspace = getWorkspaceRootForWebContents(source);
      const { createAppWindow } = await import("./appWindow.js");
      const initialTheme = resolveInitialTerminalWindowTheme();
      const win = createAppWindow({
        blank: true,
        initialThemeChrome: {
          override: initialTheme.chromeOverride,
          scheme: initialTheme.scheme,
        },
        initialWorkspace,
        queryParams: {
          terminalWindow: "1",
          [INITIAL_WINDOW_THEME_QUERY_PARAM]: initialTheme.queryValue,
          ...(options.startPage ? { startPage: "1" } : {}),
        },
        surface: "agent",
      });
      const rendererId = win.webContents.id;
      terminalWindowRendererByHost.set(hostId, rendererId);
      terminalWindowHostByRenderer.set(rendererId, hostId);
      win.webContents.once("destroyed", () =>
        cleanupTerminalWindowMapping(rendererId)
      );
      win.once("closed", () => cleanupTerminalWindowMapping(rendererId));
      return rendererId;
    } catch {
      return null;
    } finally {
      openPromisesByHost.delete(hostId);
    }
  })();
  openPromisesByHost.set(hostId, promise);
  return await promise;
}

export async function openTerminalWindowForHostId(
  hostId: number,
  options: OpenTerminalWindowOptions = {}
): Promise<boolean> {
  const rendererId = await ensureTerminalWindowForHostId(hostId, options);
  if (rendererId == null) {
    return false;
  }
  try {
    const { webContents } = await import("electron");
    const contents = webContents.fromId(rendererId);
    if (!contents || contents.isDestroyed()) {
      return false;
    }
    const win = BrowserWindow.fromWebContents(contents);
    if (!win || win.isDestroyed()) {
      return false;
    }
    if (win.isMinimized()) {
      win.restore();
    }
    win.show();
    win.focus();
    return true;
  } catch {
    return false;
  }
}

export function registerTerminalSessionIpc(): void {
  ipcMain.handle("terminalWindow:open", async (event, rawOptions: unknown) => {
    const hostId = resolveHostId(event.sender);
    const options =
      rawOptions && typeof rawOptions === "object"
        ? {
            startPage:
              (rawOptions as Record<string, unknown>).startPage === true,
          }
        : {};
    const ok = await openTerminalWindowForHostId(hostId, options);
    return { ok };
  });

  ipcMain.handle("term:sessionCreate", (event, rawOpts: unknown) => {
    const opts = (
      rawOpts && typeof rawOpts === "object" ? rawOpts : {}
    ) as Record<string, unknown>;
    let args: string[] | undefined;
    if (Array.isArray(opts.args)) {
      args = (opts.args as unknown[])
        .filter(
          (v): v is string =>
            typeof v === "string" &&
            v.length > 0 &&
            v.length <= 4096 &&
            !v.includes("\0")
        )
        .slice(0, 64);
      if (args.length === 0) {
        args = undefined;
      }
    }
    let env: Record<string, string> | undefined;
    if (opts.env && typeof opts.env === "object") {
      const entries = Object.entries(opts.env as Record<string, unknown>)
        .filter(
          ([k, v]) =>
            typeof k === "string" &&
            typeof v === "string" &&
            k.length <= 256 &&
            (v as string).length <= 8192
        )
        .slice(0, 64) as [string, string][];
      if (entries.length) {
        env = Object.fromEntries(entries);
      }
    }
    // Clamp dimensions/title to avoid abuse.
    const cols =
      typeof opts.cols === "number" && Number.isFinite(opts.cols)
        ? Math.max(2, Math.min(1000, Math.floor(opts.cols)))
        : undefined;
    const rows =
      typeof opts.rows === "number" && Number.isFinite(opts.rows)
        ? Math.max(1, Math.min(1000, Math.floor(opts.rows)))
        : undefined;
    const title =
      typeof opts.title === "string" ? opts.title.slice(0, 128) : undefined;
    const resolvedCwd = resolveCwdForSender(event.sender, opts.cwd);
    if (!resolvedCwd.ok) {
      return { error: resolvedCwd.error, ok: false as const };
    }
    const createOpts: TerminalSessionCreateOpts = {
      args,
      cols,
      cwd: resolvedCwd.cwd,
      env,
      ownerWebContents: event.sender,
      ownerWebContentsId: event.sender.id,
      passwordAutofill:
        typeof opts.profileId === "string" &&
        (typeof opts.sshAuthMode !== "string" ||
          opts.sshAuthMode === "auto" ||
          opts.sshAuthMode === "password")
          ? getTerminalProfilePassword(opts.profileId) || undefined
          : undefined,
      rows,
      shell:
        typeof opts.shell === "string" && opts.shell.trim()
          ? opts.shell.trim().slice(0, 512)
          : undefined,
      title,
    };
    try {
      const info = createTerminalSession(createOpts);
      return { ok: true as const, session: info };
    } catch (e) {
      return {
        error: e instanceof Error ? e.message : String(e),
        ok: false as const,
      };
    }
  });

  ipcMain.handle("term:sessionWrite", (event, id: unknown, data: unknown) => {
    if (typeof id !== "string" || typeof data !== "string") {
      return { ok: false as const };
    }
    try {
      assertSessionOwnership(id, event.sender.id);
      return { ok: writeTerminalSession(id, data, event.sender.id) };
    } catch (e) {
      return {
        error: e instanceof Error ? e.message : String(e),
        ok: false as const,
      };
    }
  });

  ipcMain.handle(
    "term:sessionRespondToPrompt",
    (event, id: unknown, data: unknown) => {
      if (typeof id !== "string" || typeof data !== "string") {
        return { ok: false as const };
      }
      try {
        assertSessionOwnership(id, event.sender.id);
        return {
          ok: respondToTerminalSessionAuthPrompt(id, data, event.sender.id),
        };
      } catch (e) {
        return {
          error: e instanceof Error ? e.message : String(e),
          ok: false as const,
        };
      }
    }
  );

  ipcMain.handle("term:sessionClearPrompt", (event, id: unknown) => {
    if (typeof id !== "string") {
      return { ok: false as const };
    }
    try {
      assertSessionOwnership(id, event.sender.id);
      return { ok: clearTerminalSessionAuthPrompt(id, event.sender.id) };
    } catch (e) {
      return {
        error: e instanceof Error ? e.message : String(e),
        ok: false as const,
      };
    }
  });

  ipcMain.handle(
    "term:sessionResize",
    (event, id: unknown, cols: unknown, rows: unknown) => {
      if (
        typeof id !== "string" ||
        typeof cols !== "number" ||
        typeof rows !== "number"
      ) {
        return { ok: false as const };
      }
      try {
        assertSessionOwnership(id, event.sender.id);
        return { ok: resizeTerminalSession(id, cols, rows, event.sender.id) };
      } catch (e) {
        return {
          error: e instanceof Error ? e.message : String(e),
          ok: false as const,
        };
      }
    }
  );

  ipcMain.handle("term:sessionKill", (event, id: unknown) => {
    if (typeof id !== "string") {
      return { ok: false as const };
    }
    try {
      assertSessionOwnership(id, event.sender.id);
      return { ok: killTerminalSession(id, event.sender.id) };
    } catch (e) {
      return {
        error: e instanceof Error ? e.message : String(e),
        ok: false as const,
      };
    }
  });

  ipcMain.handle(
    "term:sessionRename",
    (event, id: unknown, title: unknown) => {
      if (typeof id !== "string" || typeof title !== "string") {
        return { ok: false as const };
      }
      try {
        assertSessionOwnership(id, event.sender.id);
        return { ok: renameTerminalSession(id, title, event.sender.id) };
      } catch (e) {
        return {
          error: e instanceof Error ? e.message : String(e),
          ok: false as const,
        };
      }
    }
  );

  ipcMain.handle("term:sessionList", (event) => ({
    ok: true as const,
    sessions: listTerminalSessions(event.sender.id),
  }));

  ipcMain.handle("term:settingsSync", (_event, rawSettings: unknown) => {
    try {
      const result = syncTerminalSettings(rawSettings);
      return { ok: true as const, profileCount: result.profileCount };
    } catch (e) {
      return {
        error: e instanceof Error ? e.message : String(e),
        ok: false as const,
      };
    }
  });

  ipcMain.handle("term:listBuiltinProfiles", async () => {
    try {
      return {
        ok: true as const,
        profiles: await listBuiltinTerminalProfiles(),
      };
    } catch (e) {
      return {
        error: e instanceof Error ? e.message : String(e),
        ok: false as const,
      };
    }
  });

  ipcMain.handle("term:profilePasswordState", (_event, profileId: unknown) => {
    if (typeof profileId !== "string") {
      return { ok: false as const };
    }
    return {
      hasPassword: hasTerminalProfilePassword(profileId),
      ok: true as const,
    };
  });

  ipcMain.handle(
    "term:profilePasswordSet",
    (_event, profileId: unknown, password: unknown) => {
      if (typeof profileId !== "string" || typeof password !== "string") {
        return { ok: false as const };
      }
      return {
        ok: setTerminalProfilePassword(profileId, password),
      };
    }
  );

  ipcMain.handle(
    "term:profilePasswordCacheSet",
    (_event, profileId: unknown, password: unknown) => {
      if (typeof profileId !== "string" || typeof password !== "string") {
        return { ok: false as const };
      }
      return {
        ok: setTerminalProfileRuntimePassword(profileId, password),
      };
    }
  );

  ipcMain.handle("term:profilePasswordClear", (_event, profileId: unknown) => {
    if (typeof profileId !== "string") {
      return { ok: false as const };
    }
    return {
      ok: clearTerminalProfilePassword(profileId),
    };
  });

  ipcMain.handle("term:portCheck", async (_event, rawForward: unknown) => {
    const forward =
      rawForward && typeof rawForward === "object"
        ? (rawForward as Record<string, unknown>)
        : null;
    if (!forward) {
      return { error: "invalid-args" as const, ok: false as const };
    }
    const type =
      forward.type === "remote" || forward.type === "dynamic"
        ? forward.type
        : "local";
    const port =
      typeof forward.port === "number" ? Math.floor(forward.port) : Number.NaN;
    if (!Number.isFinite(port) || port <= 0 || port > 65_535) {
      return { error: "invalid-port" as const, ok: false as const };
    }
    if (type === "remote") {
      return { ok: true as const, status: "remote-unchecked" as const };
    }
    const host =
      typeof forward.host === "string" && forward.host.trim()
        ? forward.host.trim().slice(0, 255)
        : "127.0.0.1";
    const result = await checkLocalPort(host, port);
    return {
      error: result.error,
      ok: true as const,
      status: result.listening ? ("listening" as const) : ("closed" as const),
    };
  });

  ipcMain.handle("term:pickPath", async (event, rawOpts: unknown) => {
    const opts = (
      rawOpts && typeof rawOpts === "object" ? rawOpts : {}
    ) as Record<string, unknown>;
    const kind = opts.kind === "directory" ? "directory" : "file";
    const multi = opts.multi === true;
    const title =
      typeof opts.title === "string" && opts.title.trim()
        ? opts.title.trim()
        : undefined;
    const filters = Array.isArray(opts.filters)
      ? opts.filters
          .map((item) => {
            if (!item || typeof item !== "object") {
              return null;
            }
            const record = item as Record<string, unknown>;
            const name =
              typeof record.name === "string" && record.name.trim()
                ? record.name.trim()
                : "";
            const extensions = Array.isArray(record.extensions)
              ? record.extensions.filter(
                  (value): value is string =>
                    typeof value === "string" && value.trim().length > 0
                )
              : [];
            if (!name || extensions.length === 0) {
              return null;
            }
            return {
              extensions,
              name,
            } satisfies FileFilter;
          })
          .filter((item): item is FileFilter => Boolean(item))
      : undefined;
    const win = BrowserWindow.fromWebContents(event.sender);
    const options = {
      filters: kind === "file" && filters?.length ? filters : undefined,
      properties:
        kind === "directory"
          ? multi
            ? ["openDirectory", "multiSelections", "createDirectory"]
            : ["openDirectory", "createDirectory"]
          : multi
            ? ["openFile", "multiSelections"]
            : ["openFile"],
      title,
    } satisfies Electron.OpenDialogOptions;
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths.length) {
      return { canceled: true as const, ok: false as const };
    }
    return {
      ok: true as const,
      path: result.filePaths[0],
      paths: result.filePaths,
    };
  });

  ipcMain.handle("term:pickSavePath", async (event, rawOpts: unknown) => {
    const opts = (
      rawOpts && typeof rawOpts === "object" ? rawOpts : {}
    ) as Record<string, unknown>;
    const title =
      typeof opts.title === "string" && opts.title.trim()
        ? opts.title.trim()
        : undefined;
    const defaultPath =
      typeof opts.defaultPath === "string" && opts.defaultPath.trim()
        ? opts.defaultPath.trim()
        : undefined;
    const filters = Array.isArray(opts.filters)
      ? opts.filters
          .map((item) => {
            if (!item || typeof item !== "object") {
              return null;
            }
            const record = item as Record<string, unknown>;
            const name =
              typeof record.name === "string" && record.name.trim()
                ? record.name.trim()
                : "";
            const extensions = Array.isArray(record.extensions)
              ? record.extensions.filter(
                  (value): value is string =>
                    typeof value === "string" && value.trim().length > 0
                )
              : [];
            if (!name || extensions.length === 0) {
              return null;
            }
            return { extensions, name } satisfies FileFilter;
          })
          .filter((item): item is FileFilter => Boolean(item))
      : undefined;
    const win = BrowserWindow.fromWebContents(event.sender);
    const options = {
      defaultPath,
      filters: filters?.length ? filters : undefined,
      title,
    } satisfies Electron.SaveDialogOptions;
    const result = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) {
      return { canceled: true as const, ok: false as const };
    }
    return {
      ok: true as const,
      path: result.filePath,
    };
  });

  ipcMain.handle(
    "term:sftpConnect",
    async (event, rawProfile: unknown, rawOptions: unknown) => {
      const profile =
        rawProfile && typeof rawProfile === "object"
          ? (rawProfile as Parameters<typeof openTerminalSftpConnection>[0])
          : null;
      if (!profile) {
        return { error: "invalid-profile", ok: false as const };
      }
      const passwordOverride =
        rawOptions &&
        typeof rawOptions === "object" &&
        typeof (rawOptions as Record<string, unknown>).passwordOverride ===
          "string"
          ? String((rawOptions as Record<string, unknown>).passwordOverride)
          : null;
      return await openTerminalSftpConnection(profile, {
        ownerWebContents: event.sender,
        ownerWebContentsId: event.sender.id,
        passwordOverride,
        workspaceRoot: getWorkspaceRootForWebContents(event.sender),
      });
    }
  );

  ipcMain.handle(
    "term:sftpDisconnect",
    async (event, connectionId: unknown) => {
      if (typeof connectionId !== "string") {
        return { ok: false as const };
      }
      const workspaceRoot = getWorkspaceRootForWebContents(event.sender);
      try {
        assertSftpOwnership(connectionId, event.sender.id, workspaceRoot);
        return {
          ok: await closeTerminalSftpConnection(
            connectionId,
            event.sender.id,
            workspaceRoot
          ),
        };
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : String(error),
          ok: false as const,
        };
      }
    }
  );

  ipcMain.handle(
    "term:sftpList",
    async (event, connectionId: unknown, remotePath: unknown) => {
      if (typeof connectionId !== "string" || typeof remotePath !== "string") {
        return { error: "invalid-args", ok: false as const };
      }
      const workspaceRoot = getWorkspaceRootForWebContents(event.sender);
      try {
        assertSftpOwnership(connectionId, event.sender.id, workspaceRoot);
        return {
          entries: await listTerminalSftpDirectory(
            connectionId,
            remotePath,
            event.sender.id,
            workspaceRoot
          ),
          ok: true as const,
        };
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : String(error),
          ok: false as const,
        };
      }
    }
  );

  ipcMain.handle(
    "term:sftpStat",
    async (event, connectionId: unknown, remotePath: unknown) => {
      if (typeof connectionId !== "string" || typeof remotePath !== "string") {
        return { error: "invalid-args", ok: false as const };
      }
      const workspaceRoot = getWorkspaceRootForWebContents(event.sender);
      try {
        assertSftpOwnership(connectionId, event.sender.id, workspaceRoot);
        return {
          entry: await statTerminalSftpPath(
            connectionId,
            remotePath,
            event.sender.id,
            workspaceRoot
          ),
          ok: true as const,
        };
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : String(error),
          ok: false as const,
        };
      }
    }
  );

  ipcMain.handle(
    "term:sftpRealPath",
    async (event, connectionId: unknown, remotePath: unknown) => {
      if (typeof connectionId !== "string" || typeof remotePath !== "string") {
        return { error: "invalid-args", ok: false as const };
      }
      const workspaceRoot = getWorkspaceRootForWebContents(event.sender);
      try {
        assertSftpOwnership(connectionId, event.sender.id, workspaceRoot);
        return {
          ok: true as const,
          path: await resolveTerminalSftpRealPath(
            connectionId,
            remotePath,
            event.sender.id,
            workspaceRoot
          ),
        };
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : String(error),
          ok: false as const,
        };
      }
    }
  );

  ipcMain.handle(
    "term:sftpMkdir",
    async (event, connectionId: unknown, remotePath: unknown) => {
      if (typeof connectionId !== "string" || typeof remotePath !== "string") {
        return { error: "invalid-args", ok: false as const };
      }
      const workspaceRoot = getWorkspaceRootForWebContents(event.sender);
      try {
        assertSftpOwnership(connectionId, event.sender.id, workspaceRoot);
        await createTerminalSftpDirectory(
          connectionId,
          remotePath,
          event.sender.id,
          workspaceRoot
        );
        return { ok: true as const };
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : String(error),
          ok: false as const,
        };
      }
    }
  );

  ipcMain.handle(
    "term:sftpDelete",
    async (
      event,
      connectionId: unknown,
      remotePath: unknown,
      recursive: unknown
    ) => {
      if (typeof connectionId !== "string" || typeof remotePath !== "string") {
        return { error: "invalid-args", ok: false as const };
      }
      const workspaceRoot = getWorkspaceRootForWebContents(event.sender);
      try {
        assertSftpOwnership(connectionId, event.sender.id, workspaceRoot);
        await deleteTerminalSftpPath(
          connectionId,
          remotePath,
          recursive === true,
          event.sender.id,
          workspaceRoot
        );
        return { ok: true as const };
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : String(error),
          ok: false as const,
        };
      }
    }
  );

  ipcMain.handle(
    "term:sftpRename",
    async (
      event,
      connectionId: unknown,
      fromPath: unknown,
      toPath: unknown
    ) => {
      if (
        typeof connectionId !== "string" ||
        typeof fromPath !== "string" ||
        typeof toPath !== "string"
      ) {
        return { error: "invalid-args", ok: false as const };
      }
      const workspaceRoot = getWorkspaceRootForWebContents(event.sender);
      try {
        assertSftpOwnership(connectionId, event.sender.id, workspaceRoot);
        await renameTerminalSftpPath(
          connectionId,
          fromPath,
          toPath,
          event.sender.id,
          workspaceRoot
        );
        return { ok: true as const };
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : String(error),
          ok: false as const,
        };
      }
    }
  );

  ipcMain.handle(
    "term:sftpUploadFile",
    async (
      event,
      connectionId: unknown,
      localPath: unknown,
      remotePath: unknown
    ) => {
      if (
        typeof connectionId !== "string" ||
        typeof localPath !== "string" ||
        typeof remotePath !== "string"
      ) {
        return { error: "invalid-args", ok: false as const };
      }
      const workspaceRoot = getWorkspaceRootForWebContents(event.sender);
      try {
        assertSftpOwnership(connectionId, event.sender.id, workspaceRoot);
        await uploadTerminalSftpFile(
          connectionId,
          localPath,
          remotePath,
          event.sender.id,
          workspaceRoot
        );
        return { ok: true as const };
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : String(error),
          ok: false as const,
        };
      }
    }
  );

  ipcMain.handle(
    "term:sftpUploadDirectory",
    async (
      event,
      connectionId: unknown,
      localPath: unknown,
      remotePath: unknown
    ) => {
      if (
        typeof connectionId !== "string" ||
        typeof localPath !== "string" ||
        typeof remotePath !== "string"
      ) {
        return { error: "invalid-args", ok: false as const };
      }
      const workspaceRoot = getWorkspaceRootForWebContents(event.sender);
      try {
        assertSftpOwnership(connectionId, event.sender.id, workspaceRoot);
        await uploadTerminalSftpDirectory(
          connectionId,
          localPath,
          remotePath,
          event.sender.id,
          workspaceRoot
        );
        return { ok: true as const };
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : String(error),
          ok: false as const,
        };
      }
    }
  );

  ipcMain.handle(
    "term:sftpDownloadFile",
    async (
      event,
      connectionId: unknown,
      remotePath: unknown,
      localPath: unknown
    ) => {
      if (
        typeof connectionId !== "string" ||
        typeof remotePath !== "string" ||
        typeof localPath !== "string"
      ) {
        return { error: "invalid-args", ok: false as const };
      }
      const workspaceRoot = getWorkspaceRootForWebContents(event.sender);
      try {
        assertSftpOwnership(connectionId, event.sender.id, workspaceRoot);
        await downloadTerminalSftpFile(
          connectionId,
          remotePath,
          localPath,
          event.sender.id,
          workspaceRoot
        );
        return { ok: true as const };
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : String(error),
          ok: false as const,
        };
      }
    }
  );

  ipcMain.handle(
    "term:sftpDownloadDirectory",
    async (
      event,
      connectionId: unknown,
      remotePath: unknown,
      localPath: unknown
    ) => {
      if (
        typeof connectionId !== "string" ||
        typeof remotePath !== "string" ||
        typeof localPath !== "string"
      ) {
        return { error: "invalid-args", ok: false as const };
      }
      const workspaceRoot = getWorkspaceRootForWebContents(event.sender);
      try {
        assertSftpOwnership(connectionId, event.sender.id, workspaceRoot);
        await downloadTerminalSftpDirectory(
          connectionId,
          remotePath,
          localPath,
          event.sender.id,
          workspaceRoot
        );
        return { ok: true as const };
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : String(error),
          ok: false as const,
        };
      }
    }
  );

  ipcMain.handle(
    "term:sftpEditLocal",
    async (
      event,
      connectionId: unknown,
      remotePath: unknown,
      mode: unknown
    ) => {
      if (typeof connectionId !== "string" || typeof remotePath !== "string") {
        return { error: "invalid-args", ok: false as const };
      }
      const workspaceRoot = getWorkspaceRootForWebContents(event.sender);
      try {
        assertSftpOwnership(connectionId, event.sender.id, workspaceRoot);
        const result = await startTerminalSftpEditSession(
          connectionId,
          remotePath,
          typeof mode === "number" ? mode : null,
          event.sender.id,
          workspaceRoot
        );
        return { ok: true as const, ...result };
      } catch (error) {
        return {
          error: error instanceof Error ? error.message : String(error),
          ok: false as const,
        };
      }
    }
  );

  ipcMain.handle("term:sessionInfo", (event, id: unknown) => {
    if (typeof id !== "string") {
      return { ok: false as const };
    }
    try {
      assertSessionOwnership(id, event.sender.id);
      const info = getTerminalSession(id, event.sender.id);
      return info ? { ok: true as const, session: info } : { ok: false as const };
    } catch (e) {
      return {
        error: e instanceof Error ? e.message : String(e),
        ok: false as const,
      };
    }
  });

  ipcMain.handle(
    "term:sessionBuffer",
    (event, id: unknown, maxBytes?: unknown) => {
      if (typeof id !== "string") {
        return { ok: false as const };
      }
      try {
        assertSessionOwnership(id, event.sender.id);
        const slice = getTerminalBuffer(
          id,
          typeof maxBytes === "number" ? maxBytes : undefined,
          event.sender.id
        );
        return slice ? { ok: true as const, slice } : { ok: false as const };
      } catch (e) {
        return {
          error: e instanceof Error ? e.message : String(e),
          ok: false as const,
        };
      }
    }
  );

  ipcMain.handle("term:sessionSubscribe", (event, id: unknown) => {
    if (typeof id !== "string") {
      return { ok: false as const };
    }
    try {
      assertSessionOwnership(id, event.sender.id);
      const slice = subscribeToSession(id, event.sender);
      return slice ? { ok: true as const, slice } : { ok: false as const };
    } catch (e) {
      return {
        error: e instanceof Error ? e.message : String(e),
        ok: false as const,
      };
    }
  });

  ipcMain.handle("term:sessionUnsubscribe", (event, id: unknown) => {
    if (typeof id !== "string") {
      return { ok: false as const };
    }
    try {
      assertSessionOwnership(id, event.sender.id);
      unsubscribeFromSession(id, event.sender);
      return { ok: true as const };
    } catch (e) {
      return {
        error: e instanceof Error ? e.message : String(e),
        ok: false as const,
      };
    }
  });
}
