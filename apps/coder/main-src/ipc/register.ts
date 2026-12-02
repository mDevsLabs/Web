import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  BrowserWindow,
  dialog,
  ipcMain,
} from "electron";
import sharp from "sharp";
import { imageMimeFromExt, isImagePath } from "../../src/messageParts.js";
import {
  applyThemeChromeToWindow,
  type NativeChromeOverride,
  type ThemeChromeScheme,
} from "../themeChrome.js";
import { isPathInsideRoot } from "../workspace.js";
import {
  registerKnownWorkspaceRelPath,
  setWorkspaceFileIndexReadyBroadcaster,
  setWorkspaceFsTouchNotifier,
} from "../workspaceFileIndex.js";
import { registerTerminalSessionIpc } from "../terminalSessionIpc.js";
import { senderWorkspaceRoot } from "./agentRuntime.js";
import { registerAgentSessionHandlers } from "./handlers/agentSessionHandlers.js";
import { registerAppHandlers } from "./handlers/appHandlers.js";
import { registerAutoUpdateHandlers } from "./handlers/autoUpdateHandlers.js";
import { registerBrowserHandlers } from "./handlers/browserHandlers.js";
import { registerClipboardHandlers } from "./handlers/clipboardHandlers.js";
import { registerFsHandlers } from "./handlers/fsHandlers.js";
import { registerGitHandlers } from "./handlers/gitHandlers.js";
import { registerLspHandlers } from "./handlers/lspHandlers.js";
import { registerMaiAuthHandlers } from "./handlers/maiAuthHandlers.js";
import { registerMcpHandlers } from "./handlers/mcpHandlers.js";
import { registerPluginsHandlers } from "./handlers/pluginsHandlers.js";
import { registerSettingsHandlers } from "./handlers/settingsHandlers.js";
import { registerShellHandlers } from "./handlers/shellHandlers.js";
import { registerTerminalExecHandlers } from "./handlers/terminalExecHandlers.js";
import { registerThreadRuntimeHandlers } from "./handlers/threadRuntimeHandlers.js";
import { registerUsageStatsHandlers } from "./handlers/usageStatsHandlers.js";
import { registerWorkspaceAgentMemoryHandlers } from "./handlers/workspaceAgentMemoryHandlers.js";
import { registerWorkspaceHandlers } from "./handlers/workspaceHandlers.js";

setWorkspaceFileIndexReadyBroadcaster((rootNorm) => {
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed()) {
      continue;
    }
    try {
      w.webContents.send("mai-coder:workspaceFileIndexReady", rootNorm);
    } catch {
      /* ignore */
    }
  }
});

export function registerIpc(): void {
  registerTerminalSessionIpc();

  setWorkspaceFsTouchNotifier(() => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send("mai-coder:workspaceFsTouched");
      }
    }
  });

  registerAppHandlers();
  registerWorkspaceHandlers();
  registerFsHandlers();
  registerShellHandlers();
  registerGitHandlers();
  registerBrowserHandlers();
  registerSettingsHandlers();
  registerMaiAuthHandlers();
  registerPluginsHandlers();
  registerMcpHandlers();
  registerTerminalExecHandlers();
  registerLspHandlers();
  registerClipboardHandlers();
  registerUsageStatsHandlers();
  registerAutoUpdateHandlers();

  const COMPOSER_ATTACH_MAX_BYTES = 8 * 1024 * 1024;

  async function probeImageMeta(
    buf: Buffer,
    relPath: string
  ): Promise<{
    mimeType: string;
    sizeBytes: number;
    width: number;
    height: number;
    sha256: string;
  } | null> {
    if (!isImagePath(relPath)) {
      return null;
    }
    try {
      const meta = await sharp(buf).metadata();
      if (!meta.width || !meta.height) {
        return null;
      }
      const ext = (path.extname(relPath).slice(1) || "").toLowerCase();
      const mimeType = imageMimeFromExt(ext) ?? "application/octet-stream";
      const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
      return {
        height: meta.height,
        mimeType,
        sha256,
        sizeBytes: buf.length,
        width: meta.width,
      };
    } catch {
      return null;
    }
  }

  type ComposerImageMetaDto = {
    mimeType: string;
    sizeBytes: number;
    width: number;
    height: number;
    sha256: string;
  };

  type ComposerAttachmentResult =
    | { ok: true; relPath: string; imageMeta?: ComposerImageMetaDto }
    | {
        ok: false;
        error: "no-workspace" | "empty" | "too-large" | "write-failed";
      };

  function sanitizeComposerAttachmentName(rawName: string | undefined): string {
    const baseName =
      typeof rawName === "string" && rawName.trim()
        ? path.basename(rawName)
        : "attachment";
    return (
      baseName
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, "")
        .replace(/[. ]+$/g, "")
        .slice(0, 120) || "attachment"
    );
  }

  async function persistComposerAttachmentBuffer(
    root: string | null,
    buf: Buffer,
    rawName: string | undefined
  ): Promise<ComposerAttachmentResult> {
    if (!root) {
      return { error: "no-workspace" as const, ok: false as const };
    }
    if (buf.length === 0) {
      return { error: "empty" as const, ok: false as const };
    }
    if (buf.length > COMPOSER_ATTACH_MAX_BYTES) {
      return { error: "too-large" as const, ok: false as const };
    }
    const safeName = sanitizeComposerAttachmentName(rawName);
    const dirRel = ".mai/composer-drops";
    const dirAbs = path.join(root, dirRel);
    try {
      fs.mkdirSync(dirAbs, { recursive: true });
      const parsed = path.parse(safeName);
      const baseName = parsed.name || "attachment";
      const ext = parsed.ext || "";
      let finalName = `${baseName}${ext}`;
      let seq = 2;
      while (true) {
        const candidateAbs = path.join(dirAbs, finalName);
        if (!fs.existsSync(candidateAbs)) {
          break;
        }
        try {
          const existingBuf = fs.readFileSync(candidateAbs);
          if (Buffer.compare(existingBuf, buf) === 0) {
            const relPath = `${dirRel}/${finalName}`;
            registerKnownWorkspaceRelPath(relPath, root);
            const imageMeta = await probeImageMeta(buf, relPath);
            return imageMeta
              ? { imageMeta, ok: true as const, relPath }
              : { ok: true as const, relPath };
          }
        } catch {
          /* 读取失败时继续找下一个可用名称 */
        }
        finalName = `${baseName} (${seq})${ext}`;
        seq += 1;
      }
      const relPath = `${dirRel}/${finalName}`;
      fs.writeFileSync(path.join(root, relPath), buf);
      registerKnownWorkspaceRelPath(relPath, root);
      const imageMeta = await probeImageMeta(buf, relPath);
      return imageMeta
        ? { imageMeta, ok: true as const, relPath }
        : { ok: true as const, relPath };
    } catch {
      return { error: "write-failed" as const, ok: false as const };
    }
  }

  ipcMain.handle(
    "workspace:saveComposerAttachment",
    async (
      event,
      payload: { base64?: string; fileName?: string }
    ): Promise<ComposerAttachmentResult> => {
      const root = senderWorkspaceRoot(event);
      let buf: Buffer;
      try {
        buf = Buffer.from(String(payload?.base64 ?? ""), "base64");
      } catch {
        return { error: "empty" as const, ok: false as const };
      }
      return persistComposerAttachmentBuffer(root, buf, payload?.fileName);
    }
  );

  ipcMain.handle(
    "workspace:pickComposerImages",
    async (
      event
    ): Promise<
      | {
          ok: true;
          attachments: Array<{
            relPath: string;
            imageMeta?: ComposerImageMetaDto;
          }>;
        }
      | { ok: false; error: "no-workspace"; attachments: [] }
      | { ok: false; canceled: true; attachments: [] }
    > => {
      const root = senderWorkspaceRoot(event);
      if (!root) {
        return {
          attachments: [],
          error: "no-workspace" as const,
          ok: false as const,
        };
      }
      const win = BrowserWindow.fromWebContents(event.sender);
      const options = {
        defaultPath: root,
        filters: [
          {
            extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg"],
            name: "Images",
          },
        ],
        properties: ["openFile", "multiSelections"],
      } satisfies Electron.OpenDialogOptions;
      const r = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options);
      if (r.canceled || r.filePaths.length === 0) {
        return { attachments: [], canceled: true as const, ok: false as const };
      }
      const attachments: Array<{
        relPath: string;
        imageMeta?: ComposerImageMetaDto;
      }> = [];
      for (const rawPath of r.filePaths) {
        const abs = path.resolve(rawPath);
        try {
          if (!fs.statSync(abs).isFile()) {
            continue;
          }
        } catch {
          continue;
        }
        if (isPathInsideRoot(abs, root)) {
          const relPath = path.relative(root, abs).replace(/\\/g, "/");
          registerKnownWorkspaceRelPath(relPath, root);
          try {
            const imageMeta = await probeImageMeta(
              fs.readFileSync(abs),
              relPath
            );
            attachments.push(imageMeta ? { imageMeta, relPath } : { relPath });
          } catch {
            attachments.push({ relPath });
          }
          continue;
        }
        try {
          const saveResult = await persistComposerAttachmentBuffer(
            root,
            fs.readFileSync(abs),
            path.basename(abs)
          );
          if (saveResult.ok) {
            attachments.push(
              saveResult.imageMeta
                ? {
                    imageMeta: saveResult.imageMeta,
                    relPath: saveResult.relPath,
                  }
                : { relPath: saveResult.relPath }
            );
          }
        } catch {
          /* skip unreadable selections */
        }
      }
      return { attachments, ok: true as const };
    }
  );

  ipcMain.handle(
    "workspace:resolveDroppedFilePath",
    async (
      event,
      payload: { fullPath?: string }
    ): Promise<
      | { ok: true; relPath: string; imageMeta?: ComposerImageMetaDto }
      | { ok: false; error: "no-workspace" | "outside-workspace" | "not-file" }
    > => {
      const root = senderWorkspaceRoot(event);
      if (!root) {
        return { error: "no-workspace" as const, ok: false as const };
      }
      const raw =
        typeof payload?.fullPath === "string" ? payload.fullPath.trim() : "";
      if (!raw) {
        return { error: "not-file" as const, ok: false as const };
      }
      const abs = path.resolve(raw);
      if (!isPathInsideRoot(abs, root)) {
        return { error: "outside-workspace" as const, ok: false as const };
      }
      try {
        if (!fs.statSync(abs).isFile()) {
          return { error: "not-file" as const, ok: false as const };
        }
      } catch {
        return { error: "not-file" as const, ok: false as const };
      }
      const relPath = path.relative(root, abs).replace(/\\/g, "/");
      registerKnownWorkspaceRelPath(relPath, root);
      try {
        const imageMeta = await probeImageMeta(fs.readFileSync(abs), relPath);
        return imageMeta
          ? { imageMeta, ok: true as const, relPath }
          : { ok: true as const, relPath };
      } catch {
        return { ok: true as const, relPath };
      }
    }
  );

  ipcMain.handle(
    "theme:applyChrome",
    (
      e,
      payload: {
        scheme?: string;
        backgroundColor?: string;
        titleBarColor?: string;
        symbolColor?: string;
      }
    ) => {
      const s = payload?.scheme;
      if (s !== "light" && s !== "dark") {
        return { error: "bad-scheme" as const, ok: false as const };
      }
      const win = BrowserWindow.fromWebContents(e.sender);
      if (!win) {
        return { error: "no-window" as const, ok: false as const };
      }
      const hex = /^#[0-9a-fA-F]{6}$/;
      const hasCustom =
        typeof payload?.backgroundColor === "string" &&
        typeof payload?.titleBarColor === "string" &&
        typeof payload?.symbolColor === "string" &&
        hex.test(payload.backgroundColor.trim()) &&
        hex.test(payload.titleBarColor.trim()) &&
        hex.test(payload.symbolColor.trim());
      const override: NativeChromeOverride | null = hasCustom
        ? {
            backgroundColor: payload!.backgroundColor!.trim(),
            symbolColor: payload!.symbolColor!.trim(),
            titleBarColor: payload!.titleBarColor!.trim(),
          }
        : null;
      applyThemeChromeToWindow(win, s as ThemeChromeScheme, override);
      return { ok: true as const };
    }
  );


  registerWorkspaceAgentMemoryHandlers();
  registerThreadRuntimeHandlers();
  registerAgentSessionHandlers();
}
