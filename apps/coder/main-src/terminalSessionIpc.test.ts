import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type HandlerFn = (event: unknown, ...args: unknown[]) => unknown;

const mocks = vi.hoisted(() => {
  const handlers = new Map<string, HandlerFn>();
  const ptyInstances: Array<{
    kill: ReturnType<typeof vi.fn>;
    resize: ReturnType<typeof vi.fn>;
    write: ReturnType<typeof vi.fn>;
    onData: ReturnType<typeof vi.fn>;
    onExit: ReturnType<typeof vi.fn>;
  }> = [];
  const sftpInstances: Array<{
    connect: ReturnType<typeof vi.fn>;
    cwd: ReturnType<typeof vi.fn>;
    list: ReturnType<typeof vi.fn>;
    stat: ReturnType<typeof vi.fn>;
    lstat: ReturnType<typeof vi.fn>;
    realPath: ReturnType<typeof vi.fn>;
    mkdir: ReturnType<typeof vi.fn>;
    rmdir: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    posixRename: ReturnType<typeof vi.fn>;
    put: ReturnType<typeof vi.fn>;
    uploadDir: ReturnType<typeof vi.fn>;
    get: ReturnType<typeof vi.fn>;
    downloadDir: ReturnType<typeof vi.fn>;
    end: ReturnType<typeof vi.fn>;
  }> = [];
  return { handlers, ptyInstances, sftpInstances };
});

vi.mock("electron", () => {
  const ipcMain = {
    handle: (channel: string, fn: HandlerFn) => {
      mocks.handlers.set(channel, fn);
    },
  };
  const BrowserWindow = Object.assign(function BrowserWindow() {}, {
    fromWebContents: () => null,
    getAllWindows: () => [],
  });
  const dialog = {
    showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })),
    showSaveDialog: vi.fn(async () => ({ canceled: true, filePath: undefined })),
  };
  const shell = {
    openPath: vi.fn(async () => ""),
  };
  const nativeTheme = { shouldUseDarkColors: false };
  return {
    BrowserWindow,
    default: { BrowserWindow, dialog, ipcMain, nativeTheme, shell },
    dialog,
    ipcMain,
    nativeTheme,
    shell,
  };
});

vi.mock("node-pty", () => ({
  spawn: vi.fn(() => {
    const instance = {
      kill: vi.fn(),
      onData: vi.fn(() => ({ dispose: vi.fn() })),
      onExit: vi.fn(() => ({ dispose: vi.fn() })),
      resize: vi.fn(),
      write: vi.fn(),
    };
    mocks.ptyInstances.push(instance);
    return instance;
  }),
}));

vi.mock("ssh2-sftp-client", () => ({
  default: class FakeSftpClient {
    connect = vi.fn(async () => {});
    cwd = vi.fn(async () => "/home/user");
    list = vi.fn(async () => []);
    stat = vi.fn(async () => ({
      isDirectory: false,
      isSymbolicLink: false,
      modifyTime: 0,
      size: 10,
    }));
    lstat = vi.fn(async () => ({
      isDirectory: false,
      isSymbolicLink: false,
      modifyTime: 0,
      size: 10,
    }));
    realPath = vi.fn(async (p: string) => p);
    mkdir = vi.fn(async () => {});
    rmdir = vi.fn(async () => {});
    delete = vi.fn(async () => {});
    posixRename = vi.fn(async () => {});
    put = vi.fn(async () => {});
    uploadDir = vi.fn(async () => {});
    get = vi.fn(async () => {});
    downloadDir = vi.fn(async () => {});
    end = vi.fn(async () => {});

    constructor() {
      mocks.sftpInstances.push(this);
    }
  },
}));

vi.mock("./settingsStore.js", () => ({
  getSettings: () => ({ ui: {} }),
}));

vi.mock("./terminalBuiltinProfiles.js", () => ({
  listBuiltinTerminalProfiles: vi.fn(async () => []),
}));

vi.mock("./terminalProfileSecrets.js", () => ({
  clearTerminalProfilePassword: vi.fn(() => true),
  getTerminalProfilePassword: vi.fn(() => null),
  hasTerminalProfilePassword: vi.fn(() => false),
  setTerminalProfilePassword: vi.fn(() => true),
  setTerminalProfileRuntimePassword: vi.fn(() => true),
}));

vi.mock("./terminalProfileStore.js", () => ({
  syncTerminalSettings: vi.fn(() => ({ profileCount: 0 })),
}));

const { registerTerminalSessionIpc } = await import("./terminalSessionIpc.js");
const { createTerminalSession, revokeTerminalSessionsForWebContents } =
  await import("./terminalSessionService.js");
const { revokeTerminalSftpConnectionsForWebContents } = await import(
  "./terminalSftpService.js"
);
const { bindWorkspaceRootToWebContents } = await import("./workspace.js");

function createFakeSender(id: number) {
  const emitter = new EventEmitter();
  return Object.assign(emitter, {
    id,
    isDestroyed: () => false,
    send: vi.fn(),
  });
}

function invoke(channel: string, sender: ReturnType<typeof createFakeSender>, ...args: unknown[]) {
  const handler = mocks.handlers.get(channel);
  if (!handler) {
    throw new Error(`Handler absent : ${channel}`);
  }
  return handler({ sender }, ...args);
}

describe("Isolation IPC des sessions terminal et SFTP", () => {
  beforeEach(async () => {
    mocks.handlers.clear();
    mocks.ptyInstances.length = 0;
    mocks.sftpInstances.length = 0;
    revokeTerminalSessionsForWebContents(101);
    revokeTerminalSessionsForWebContents(202);
    await revokeTerminalSftpConnectionsForWebContents(101);
    await revokeTerminalSftpConnectionsForWebContents(202);
    registerTerminalSessionIpc();
  });

  it("empêche senderB de lister, lire, écrire, redimensionner ou tuer une session de senderA", async () => {
    const senderA = createFakeSender(101);
    const senderB = createFakeSender(202);

    const created = (await invoke("term:sessionCreate", senderA, {})) as {
      ok: boolean;
      session: { id: string };
    };
    expect(created.ok).toBe(true);
    const sessionId = created.session.id;
    const pty = mocks.ptyInstances[0]!;

    const listA = (await invoke("term:sessionList", senderA)) as {
      ok: boolean;
      sessions: Array<{ id: string }>;
    };
    const listB = (await invoke("term:sessionList", senderB)) as {
      ok: boolean;
      sessions: Array<{ id: string }>;
    };
    expect(listA.sessions.map((s) => s.id)).toEqual([sessionId]);
    expect(listB.sessions).toEqual([]);

    expect(
      ((await invoke("term:sessionInfo", senderB, sessionId)) as { ok: boolean })
        .ok
    ).toBe(false);
    expect(
      (
        (await invoke("term:sessionBuffer", senderB, sessionId)) as {
          ok: boolean;
        }
      ).ok
    ).toBe(false);
    expect(
      (
        (await invoke("term:sessionSubscribe", senderB, sessionId)) as {
          ok: boolean;
        }
      ).ok
    ).toBe(false);
    expect(
      (
        (await invoke("term:sessionUnsubscribe", senderB, sessionId)) as {
          ok: boolean;
        }
      ).ok
    ).toBe(false);
    expect(
      (
        (await invoke("term:sessionWrite", senderB, sessionId, "id\r")) as {
          ok: boolean;
        }
      ).ok
    ).toBe(false);
    expect(
      (
        (await invoke(
          "term:sessionRespondToPrompt",
          senderB,
          sessionId,
          "secret\r"
        )) as { ok: boolean }
      ).ok
    ).toBe(false);
    expect(
      (
        (await invoke("term:sessionClearPrompt", senderB, sessionId)) as {
          ok: boolean;
        }
      ).ok
    ).toBe(false);
    expect(
      (
        (await invoke("term:sessionResize", senderB, sessionId, 80, 24)) as {
          ok: boolean;
        }
      ).ok
    ).toBe(false);
    expect(
      (
        (await invoke("term:sessionRename", senderB, sessionId, "hijack")) as {
          ok: boolean;
        }
      ).ok
    ).toBe(false);
    expect(
      ((await invoke("term:sessionKill", senderB, sessionId)) as { ok: boolean })
        .ok
    ).toBe(false);

    expect(pty.write).not.toHaveBeenCalled();
    expect(pty.resize).not.toHaveBeenCalled();
    expect(pty.kill).not.toHaveBeenCalled();

    // Un session créée en interne (sans ownerWebContentsId) est aussi refusée par IPC.
    const agentSession = createTerminalSession({});
    expect(
      (
        (await invoke("term:sessionBuffer", senderA, agentSession.id)) as {
          ok: boolean;
        }
      ).ok
    ).toBe(false);

    // La destruction du webContents propriétaire révoque et tue sa session.
    senderA.emit("destroyed");
    expect(pty.kill).toHaveBeenCalledOnce();
    const afterDestroy = (await invoke("term:sessionList", senderA)) as {
      ok: boolean;
      sessions: Array<{ id: string }>;
    };
    expect(afterDestroy.sessions).toEqual([]);
  });

  it("rejette toute opération SFTP émise par un autre sender ou hors du workspace lié", async () => {
    const senderA = createFakeSender(101);
    const senderB = createFakeSender(202);
    bindWorkspaceRootToWebContents(senderA as never, "/tmp/ws-a");

    const connected = (await invoke(
      "term:sftpConnect",
      senderA,
      {
        id: "prof-1",
        kind: "ssh",
        sshAuthMode: "password",
        sshHost: "example.internal",
        sshPort: 22,
        sshUser: "deploy",
      },
      { passwordOverride: "test-password" }
    )) as { ok: boolean; connectionId: string };

    expect(connected.ok).toBe(true);
    const connectionId = connected.connectionId;
    const sftp = mocks.sftpInstances[0]!;

    const forbiddenOps: Array<[string, unknown[]]> = [
      ["term:sftpList", [connectionId, "/"]],
      ["term:sftpStat", [connectionId, "/etc/passwd"]],
      ["term:sftpRealPath", [connectionId, "/"]],
      ["term:sftpMkdir", [connectionId, "/tmp/pwn"]],
      ["term:sftpDelete", [connectionId, "/tmp/important", false]],
      ["term:sftpRename", [connectionId, "/a", "/b"]],
      ["term:sftpUploadFile", [connectionId, "/tmp/local", "/tmp/remote"]],
      ["term:sftpUploadDirectory", [connectionId, "/tmp/localdir", "/tmp/dir"]],
      ["term:sftpDownloadFile", [connectionId, "/etc/shadow", "/tmp/out"]],
      ["term:sftpDownloadDirectory", [connectionId, "/var", "/tmp/var"]],
      ["term:sftpEditLocal", [connectionId, "/etc/hosts", null]],
      ["term:sftpDisconnect", [connectionId]],
    ];

    for (const [channel, args] of forbiddenOps) {
      const res = (await invoke(channel, senderB, ...args)) as { ok: boolean };
      expect(res.ok).toBe(false);
    }

    expect(sftp.list).not.toHaveBeenCalled();
    expect(sftp.stat).not.toHaveBeenCalled();
    expect(sftp.realPath).not.toHaveBeenCalled();
    expect(sftp.mkdir).not.toHaveBeenCalled();
    expect(sftp.delete).not.toHaveBeenCalled();
    expect(sftp.rmdir).not.toHaveBeenCalled();
    expect(sftp.posixRename).not.toHaveBeenCalled();
    expect(sftp.put).not.toHaveBeenCalled();
    expect(sftp.uploadDir).not.toHaveBeenCalled();
    expect(sftp.get).not.toHaveBeenCalled();
    expect(sftp.downloadDir).not.toHaveBeenCalled();
    expect(sftp.end).not.toHaveBeenCalled();

    // Changer de workspace sur senderA invalide également la connexion liée à l'ancien workspace.
    bindWorkspaceRootToWebContents(senderA as never, "/tmp/ws-other");
    const staleList = (await invoke(
      "term:sftpList",
      senderA,
      connectionId,
      "/"
    )) as { ok: boolean };
    expect(staleList.ok).toBe(false);

    // La destruction de senderA ferme et révoque la connexion SFTP.
    senderA.emit("destroyed");
    await new Promise((r) => setTimeout(r, 0));
    expect(sftp.end).toHaveBeenCalledOnce();

    bindWorkspaceRootToWebContents(senderA as never, null);
  });
});

describe("Confinement du répertoire de travail du terminal", () => {
  let workspaceRoot = "";
  let outsideRoot = "";

  beforeEach(() => {
    mocks.handlers.clear();
    registerTerminalSessionIpc();
    workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mai-terminal-ws-"));
    outsideRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mai-terminal-out-"));
  });

  afterEach(() => {
    for (const dir of [workspaceRoot, outsideRoot]) {
      if (dir) {
        fs.rmSync(dir, { force: true, recursive: true });
      }
    }
    workspaceRoot = "";
    outsideRoot = "";
  });

  it("accepte un cwd absolu situé dans le workspace", async () => {
    const inside = path.join(workspaceRoot, "src");
    fs.mkdirSync(inside);
    const sender = createFakeSender(303);
    bindWorkspaceRootToWebContents(sender as never, workspaceRoot);

    const created = (await invoke("term:sessionCreate", sender, {
      cwd: inside,
    })) as { ok: boolean; session?: { cwd?: string } };

    expect(created.ok).toBe(true);
    // `realpath` : le chemin retenu est celui du disque, pas celui saisi.
    expect(created.session?.cwd).toBe(fs.realpathSync(inside));
    bindWorkspaceRootToWebContents(sender as never, null);
  });

  it("refuse un cwd absolu hors du workspace", async () => {
    const sender = createFakeSender(304);
    bindWorkspaceRootToWebContents(sender as never, workspaceRoot);

    const created = (await invoke("term:sessionCreate", sender, {
      cwd: outsideRoot,
    })) as { ok: boolean; error?: string };

    expect(created.ok).toBe(false);
    expect(created.error).toContain("espace de travail");
    bindWorkspaceRootToWebContents(sender as never, null);
  });

  it.skipIf(process.platform === "win32")(
    "refuse un lien symbolique qui sort du workspace",
    async () => {
      const link = path.join(workspaceRoot, "lien-sortant");
      fs.symlinkSync(outsideRoot, link, "dir");
      const sender = createFakeSender(305);
      bindWorkspaceRootToWebContents(sender as never, workspaceRoot);

      const created = (await invoke("term:sessionCreate", sender, {
        cwd: link,
      })) as { ok: boolean; error?: string };

      expect(created.ok).toBe(false);
      expect(created.error).toContain("espace de travail");
      bindWorkspaceRootToWebContents(sender as never, null);
    }
  );
});
