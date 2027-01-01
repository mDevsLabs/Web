// Le terminal reste dans une fenêtre locale ; le web ne reçoit aucun accès PTY.
import { existsSync, mkdirSync, writeFileSync, chmodSync, rmSync } from "node:fs";
import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { app, BrowserWindow, ipcMain, shell } from "electron";
import type { Event as ElectronEvent, IpcMainEvent, IpcMainInvokeEvent } from "electron";
import type { IPty } from "node-pty";
import type { CliState } from "./cli-protocol";
import { resolveCodeApiBase, sanitizeCodeChildEnv } from "./cli-env";

type PtyModule = typeof import("node-pty");
let ptyModule: Promise<PtyModule> | null = null;
let cliSessionTokenProvider: (() => Promise<string | null>) | null = null;

export function registerCliSessionTokenProvider(
  provider: () => Promise<string | null>
): void {
  cliSessionTokenProvider = provider;
}

function loadPty(): Promise<PtyModule> {
  if (!ptyModule) {
    ptyModule = import("node-pty").catch(() => {
      ptyModule = null;
      throw new Error(
        "Le terminal local est indisponible : le module natif node-pty manque dans cette installation. Réinstallez mAI Desktop."
      );
    });
  }
  return ptyModule;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Impossible de démarrer le terminal CLI.";
}

const executeFile = promisify(execFile);
const sessions = new Map<number, CliSession>();
type CliSession = {
  window: BrowserWindow;
  terminal?: IPty;
  state: CliState;
  busy: boolean;
};
const windows = process.platform === "win32";
const shellPath = windows ? (process.env.ComSpec || "cmd.exe") : (process.env.SHELL || "/bin/sh");
const terminalUrl = () => pathToFileURL(path.join(__dirname, "terminal/index.html")).href;

export function resolveBundledCliCandidates(options?: {
  appPath?: string;
  arch?: string;
  isPackaged?: boolean;
  platform?: NodeJS.Platform;
  resourcesPath?: string;
}): string[] {
  const platform = options?.platform ?? process.platform;
  const arch = options?.arch ?? process.arch;
  const isPackaged = options?.isPackaged ?? app.isPackaged;
  const exe = platform === "win32" ? "mai.exe" : "mai";

  if (isPackaged) {
    const resPath = options?.resourcesPath ?? process.resourcesPath;
    return [path.join(resPath, "cli", "bin", exe)];
  }

  const appPath = options?.appPath ?? app.getAppPath();
  const mappedPlatform = platform === "win32" ? "windows" : platform;
  return [
    path.resolve(appPath, `build/cli-${arch}/bin/${exe}`),
    path.resolve(appPath, `../code/packages/cli/dist/bin/${exe}`),
    path.resolve(
      appPath,
      `../code/packages/cli/dist/cli-${mappedPlatform}-${arch}-baseline/bin/${exe}`
    ),
    path.resolve(
      appPath,
      `../code/packages/cli/dist/cli-${mappedPlatform}-${arch}/bin/${exe}`
    ),
  ];
}

export function resolveBundledCliExecutable(): string | null {
  for (const candidate of resolveBundledCliCandidates()) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

const commandPathCache = new Map<string, { path: string | null; ts: number }>();
const COMMAND_PATH_CACHE_TTL_MS = 60_000;

async function commandPath(command: "mai" | "npm" | "node"): Promise<string | null> {
  if (command === "mai") {
    const bundled = resolveBundledCliExecutable();
    if (bundled) return bundled;
  }

  const cached = commandPathCache.get(command);
  if (cached && Date.now() - cached.ts < COMMAND_PATH_CACHE_TTL_MS) {
    return cached.path;
  }

  // BUG-65 : résolution PATH sans shell interactif en premier (évite 3 shells -ilc
  // lents et les effets de bord des rc files à chaque ouverture du terminal).
  if (!windows) {
    const pathDirs = (process.env.PATH || "")
      .split(path.delimiter)
      .filter(Boolean);
    for (const dir of pathDirs) {
      const candidate = path.join(dir, command);
      if (existsSync(candidate)) {
        commandPathCache.set(command, { path: candidate, ts: Date.now() });
        return candidate;
      }
    }
  }

  const home = app.getPath("home");
  const desktopExe = path.resolve(process.execPath).toLowerCase();
  const desktopName = path.basename(desktopExe);

  try {
    const { stdout } = windows
      ? await executeFile("where.exe", [command], { cwd: home, timeout: 6000, windowsHide: true })
      : await executeFile(shellPath, ["-ilc", "command -v " + command], { cwd: home, timeout: 6000 });
    const rawCandidates = stdout.trim().split(/\r?\n/).map((c) => c.trim()).filter(Boolean);

    if (windows) {
      const safeCandidates = rawCandidates.filter((item) => {
        const resolved = path.resolve(item).toLowerCase();
        if (resolved === desktopExe) return false;
        if (path.basename(resolved) === desktopName) return false;
        if (resolved.includes("appdata\\local\\temp") && resolved.endsWith(".exe")) return false;
        return true;
      });

      if (command === "mai") {
        const exeCandidate = safeCandidates.find((item) => /\.exe$/i.test(item));
        if (exeCandidate) return exeCandidate;
        const scriptCandidate = safeCandidates.find((item) => /\.(cmd|bat)$/i.test(item));
        if (scriptCandidate) return scriptCandidate;
      }

      const match = safeCandidates.find((item) => /\.(cmd|exe|bat)$/i.test(item));
      if (match) return match;
    } else {
      const match = rawCandidates.at(-1)?.trim();
      if (match) return match;
    }
  } catch {
    return null;
  }

  return null;
}

async function detectCommands() {
  const bundled = resolveBundledCliExecutable();
  const [mai, npm, node] = await Promise.all([
    bundled ? Promise.resolve(bundled) : commandPath("mai"),
    commandPath("npm"),
    commandPath("node"),
  ]);
  return { bundled: Boolean(bundled), mai, npm, node };
}

function publish(session: CliSession, patch: Partial<CliState>) {
  session.state = { ...session.state, ...patch };
  if (!session.window.isDestroyed()) {
    session.window.webContents.send("cli:state", session.state);
  }
  return session.state;
}

function localSession(event: IpcMainEvent | IpcMainInvokeEvent) {
  const session = sessions.get(event.sender.id);
  if (!session || session.window.isDestroyed() ||
      event.senderFrame !== event.sender.mainFrame ||
      event.senderFrame?.url !== terminalUrl()) {
    throw new Error("Accès au terminal local refusé.");
  }
  return session;
}

function quoteCommand(file: string) {
  if (/[\r\n]/.test(file)) { throw new Error("Chemin de commande invalide."); }
  if (windows) {
    if (file.includes('"')) { throw new Error("Chemin de commande invalide."); }
    return '"' + file + '"';
  }
  return "'" + file.replaceAll("'", "'\\''") + "'";
}

async function spawnTerminal(
  session: CliSession,
  args: string[]
): Promise<{ terminal: IPty; tokenFilePath: string | null }> {
  const pty = await loadPty();
  const baseEnv = sanitizeCodeChildEnv(process.env);
  const activeToken = cliSessionTokenProvider
    ? await cliSessionTokenProvider().catch(() => null)
    : null;
  const ptyEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(baseEnv)) {
    if (typeof value === "string") ptyEnv[key] = value;
  }
  const apiBase = resolveCodeApiBase(process.env);
  ptyEnv.TERM = "xterm-256color";
  ptyEnv.MAI_CODE_API_BASE = apiBase;
  ptyEnv.MAI_API_BASE = apiBase;
  // SEC-22 : le JWT n'est jamais exposé dans l'environnement PTY ; il transite
  // par un fichier aléatoire O_EXCL|O_NOFOLLOW 0600 dans userData privé (jamais /tmp partagé).
  delete ptyEnv.MAI_SESSION_TOKEN;
  let tokenFilePath: string | null = null;
  if (activeToken) {
    const { randomBytes } = await import("node:crypto");
    const { closeSync, constants, fchmodSync, lstatSync, openSync, writeFileSync: writeFd } = await import("node:fs");
    const handoffDir = path.join(app.getPath("userData"), "cli-handoff");
    if (!existsSync(handoffDir)) {
      mkdirSync(handoffDir, { recursive: true, mode: 0o700 });
    }
    const dirStat = lstatSync(handoffDir);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
      throw new Error("Dossier de transfert de session compromis (lien symbolique détecté).");
    }
    tokenFilePath = path.join(handoffDir, `mai-${randomBytes(16).toString("hex")}.tok`);
    const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0);
    const fd = openSync(tokenFilePath, flags, 0o600);
    try {
      try {
        fchmodSync(fd, 0o600);
      } catch {
        // fchmod optionnel sous Windows
      }
      writeFd(fd, activeToken, "utf8");
    } finally {
      closeSync(fd);
    }
  }

  let terminal: IPty;
  try {
    terminal = pty.spawn(shellPath, args, {
      name: "xterm-256color", cols: 100, rows: 30,
      cwd: app.getPath("home"),
      env: ptyEnv,
    });
  } catch (spawnError) {
    // BUG-61 : ne jamais laisser fuir le fichier token si pty.spawn lève.
    if (tokenFilePath) {
      try {
        rmSync(tokenFilePath, { force: true });
      } catch (rmErr) {
        console.warn("[mAI CLI] Nettoyage du fichier token impossible:", rmErr);
      }
    }
    throw spawnError;
  }
  session.terminal = terminal;
  terminal.onData((data: string) => {
    if (!session.window.isDestroyed()) {
      session.window.webContents.send("cli:data", data);
    }
  });
  return { terminal, tokenFilePath };
}

async function launchMai(session: CliSession, mai: string, bundled: boolean) {
  const { terminal, tokenFilePath } = await spawnTerminal(
    session,
    windows ? ["/d", "/q"] : ["-l"]
  );
  terminal.onExit(({ exitCode }: { exitCode: number }) => {
    if (tokenFilePath) {
      try {
        rmSync(tokenFilePath, { force: true });
      } catch {
        // Déjà effacé par le CLI après lecture
      }
    }
    if (session.terminal !== terminal || session.window.isDestroyed()) { return; }
    session.terminal = undefined;
    publish(session, { running: false, error: exitCode ? "Le terminal s'est fermé avec une erreur." : undefined });
  });
  const tokenArg = tokenFilePath
    ? ` --mai-session-token-file=${quoteCommand(tokenFilePath)}`
    : "";
  terminal.write(`${quoteCommand(mai)}${tokenArg}\r`);
  return publish(session, {
    bundledCli: bundled,
    running: true,
    installing: false,
    error: undefined,
  });
}

ipcMain.handle("cli:start", async (event: IpcMainInvokeEvent) => {
  const session = localSession(event);
  if (session.busy || session.terminal) { return session.state; }
  session.busy = true;
  try {
    const commands = await detectCommands();
    if (session.window.isDestroyed()) { return session.state; }
    publish(session, {
      bundledCli: commands.bundled,
      maiInstalled: Boolean(commands.mai),
      npmInstalled: Boolean(commands.npm),
      nodeInstalled: Boolean(commands.node),
      error: undefined,
    });
    if (commands.mai && (commands.bundled || commands.node || !commands.mai.endsWith(".cjs"))) {
      return await launchMai(session, commands.mai, commands.bundled);
    }
    return publish(session, {
      error: "Binaire mAI CLI introuvable. Exécutez `pnpm --dir apps/desktop run prepare:code` ou réinstallez mAI Desktop.",
    });
  } catch (error) {
    return publish(session, { error: errorMessage(error) });
  } finally { session.busy = false; }
});

ipcMain.handle("cli:install", async (event: IpcMainInvokeEvent) => {
  const session = localSession(event);
  return publish(session, {
    installing: false,
    error: "Le binaire mAI CLI est directement embarqué dans mAI Desktop (aucun paquet global npm requis).",
  });
});

ipcMain.on("cli:write", (event: IpcMainEvent, data: unknown) => {
  try {
    const session = localSession(event);
    if (typeof data === "string" && data.length <= 65536 && (session.state.running || session.state.installing)) {
      session.terminal?.write(data);
    }
  } catch { /* Les messages d'une autre fenêtre sont ignorés. */ }
});
ipcMain.on("cli:resize", (event: IpcMainEvent, cols: unknown, rows: unknown) => {
  try {
    const session = localSession(event);
    if (typeof cols === "number" && typeof rows === "number" &&
        Number.isInteger(cols) && Number.isInteger(rows) &&
        cols >= 2 && cols <= 500 && rows >= 2 && rows <= 300) {
      session.terminal?.resize(cols, rows);
    }
  } catch { /* Une fenêtre distante ne peut pas redimensionner le PTY. */ }
});
ipcMain.handle("cli:help", (event: IpcMainInvokeEvent) => {
  localSession(event);
  return shell.openExternal("https://github.com/mDevsLabs/Web/releases");
});

export async function openCliWindow(): Promise<{ success: boolean; error?: string }> {
  let window: BrowserWindow | undefined;
  try {
    window = new BrowserWindow({
      width: 1100, height: 720, minWidth: 640, minHeight: 420,
      title: "mAI CLI", backgroundColor: "#0a0a0a", show: false,
      webPreferences: { preload: path.join(__dirname, "terminal-preload.js"),
        contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true },
    });
    const session: CliSession = { window, busy: false, state: {
      maiInstalled: false, bundledCli: false, npmInstalled: false, nodeInstalled: false, running: false, installing: false,
    }};
    sessions.set(window.webContents.id, session);
    const id = window.webContents.id;
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event: ElectronEvent) => { event.preventDefault(); });
    window.on("closed", () => {
      sessions.delete(id);
      try { session.terminal?.kill(); } catch { /* Le processus peut déjà être fermé. */ }
    });
    window.once("ready-to-show", () => { window?.show(); window?.focus(); });
    await window.loadURL(terminalUrl());
    return { success: true };
  } catch {
    window?.destroy();
    return { success: false, error: "Impossible d'ouvrir la fenêtre du terminal CLI." };
  }
}
