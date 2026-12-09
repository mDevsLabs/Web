// Contrat d'erreur de `fs:writeFile` (BUG-L20).
//
// Le handler promet `{ ok: false, error, code }` : un EACCES ou un ENOSPC ne
// doit jamais rejeter la promesse IPC. L'écriture est simulée pour produire
// l'errno voulu sans dépendre des permissions réelles de la machine de test.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type HandlerFn = (event: unknown, ...args: unknown[]) => unknown;

const mocks = vi.hoisted(() => {
  const handlers = new Map<string, HandlerFn>();
  const writeState: { error: { code: string; message: string } | null } = {
    error: null,
  };
  return { handlers, writeState };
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
  return {
    BrowserWindow,
    default: { BrowserWindow, dialog, ipcMain },
    dialog,
    ipcMain,
  };
});

vi.mock("../../textEncoding.js", () => ({
  isProbablyTextBuffer: () => true,
  readTextFileSyncWithMetadata: () => ({ encoding: "utf8", text: "" }),
  writeTextFileAtomicSync: () => {
    const pending = mocks.writeState.error;
    if (!pending) {
      return;
    }
    const error = new Error(pending.message) as NodeJS.ErrnoException;
    error.code = pending.code;
    throw error;
  },
}));

const { registerFsHandlers } = await import("./fsHandlers.js");
const { bindWorkspaceRootToWebContents } = await import("../../workspace.js");

function createFakeSender(id: number) {
  return { id, isDestroyed: () => false, send: vi.fn() };
}

function invokeWrite(sender: ReturnType<typeof createFakeSender>) {
  const handler = mocks.handlers.get("fs:writeFile");
  if (!handler) {
    throw new Error("Handler fs:writeFile absent");
  }
  return handler({ sender }, "nouveau-fichier.txt", "contenu");
}

let workspaceRoot = "";

beforeEach(() => {
  mocks.handlers.clear();
  mocks.writeState.error = null;
  workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mai-fs-write-"));
  registerFsHandlers();
});

afterEach(() => {
  if (workspaceRoot) {
    fs.rmSync(workspaceRoot, { force: true, recursive: true });
    workspaceRoot = "";
  }
});

describe("fs:writeFile — échecs disque", () => {
  it("renvoie un message lisible et le code sur EACCES", () => {
    const sender = createFakeSender(11);
    bindWorkspaceRootToWebContents(sender as never, workspaceRoot);
    mocks.writeState.error = {
      code: "EACCES",
      message: "EACCES: permission denied, open '/ws/nouveau-fichier.txt'",
    };

    const result = invokeWrite(sender) as {
      code?: string;
      error?: string;
      ok: boolean;
    };

    expect(result.ok).toBe(false);
    expect(result.code).toBe("EACCES");
    expect(result.error).toContain("Accès refusé");
    // Aucune pile d'appels ne sort du processus principal.
    expect(result.error).not.toContain("at ");
    bindWorkspaceRootToWebContents(sender as never, null);
  });

  it("renvoie un message lisible et le code sur ENOSPC", () => {
    const sender = createFakeSender(12);
    bindWorkspaceRootToWebContents(sender as never, workspaceRoot);
    mocks.writeState.error = {
      code: "ENOSPC",
      message: "ENOSPC: no space left on device, write",
    };

    const result = invokeWrite(sender) as {
      code?: string;
      error?: string;
      ok: boolean;
    };

    expect(result.ok).toBe(false);
    expect(result.code).toBe("ENOSPC");
    expect(result.error).toContain("Espace disque insuffisant");
    bindWorkspaceRootToWebContents(sender as never, null);
  });

  it("reste un succès explicite quand l'écriture aboutit", () => {
    const sender = createFakeSender(13);
    bindWorkspaceRootToWebContents(sender as never, workspaceRoot);

    expect(invokeWrite(sender)).toEqual({ ok: true });
    bindWorkspaceRootToWebContents(sender as never, null);
  });
});
