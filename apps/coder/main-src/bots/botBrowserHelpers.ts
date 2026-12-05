import * as fs from "node:fs";
import * as path from "node:path";
import { app, BrowserWindow, webContents } from "electron";
import { awaitBrowserCommandResult } from "../browser/browserController.js";
import type { ShellSettings } from "../settingsStore.js";
import type { BotPendingQrLoginState, BotSessionState } from "./botRuntime.js";

let headlessBotWindow: BrowserWindow | null = null;

function getOrCreateHeadlessBotWindow(): BrowserWindow | null {
  if (headlessBotWindow && !headlessBotWindow.isDestroyed()) {
    return headlessBotWindow;
  }
  try {
    headlessBotWindow = new BrowserWindow({
      height: 800,
      show: false,
      webPreferences: {
        backgroundThrottling: false,
        contextIsolation: true,
        nodeIntegration: false,
        offscreen: false,
      },
      width: 1280,
    });
    headlessBotWindow.on("closed", () => {
      headlessBotWindow = null;
    });
    void headlessBotWindow.loadURL("about:blank").catch(() => {});
    return headlessBotWindow;
  } catch (error) {
    console.warn(
      "[bots] headless host window create failed",
      error instanceof Error ? error.message : error
    );
    return null;
  }
}

function resolveBotHostWebContentsId(): number | null {
  const focused = BrowserWindow.getFocusedWindow();
  if (focused && !focused.isDestroyed()) {
    return focused.webContents.id;
  }
  const fallback = BrowserWindow.getAllWindows().find(
    (win) => !win.isDestroyed() && win !== headlessBotWindow
  );
  if (fallback) {
    return fallback.webContents.id;
  }
  const headless = getOrCreateHeadlessBotWindow();
  return headless?.webContents.id ?? null;
}

function isLiveWebContentsId(id: number | null | undefined): id is number {
  if (!Number.isInteger(id) || Number(id) <= 0) {
    return false;
  }
  try {
    const contents = webContents.fromId(Number(id));
    return Boolean(contents && !contents.isDestroyed());
  } catch {
    return false;
  }
}

export function resolveSessionBotHostWebContentsId(
  session: BotSessionState
): number | null {
  if (isLiveWebContentsId(session.browserHostWebContentsId)) {
    return session.browserHostWebContentsId;
  }
  if (session.browserHostWebContentsId != null) {
    session.browserHostWebContentsId = null;
  }
  if (isLiveWebContentsId(session.pendingQrLogin?.hostWebContentsId)) {
    const pendingId = Number(session.pendingQrLogin?.hostWebContentsId);
    session.browserHostWebContentsId = pendingId;
    return pendingId;
  }
  return resolveBotHostWebContentsId();
}

function parsePngDataUrl(dataUrl: string): Buffer {
  const match = /^data:image\/png;base64,(.+)$/i.exec(
    String(dataUrl ?? "").trim()
  );
  if (!match?.[1]) {
    throw new Error("浏览器截图未返回 PNG 数据。");
  }
  return Buffer.from(match[1], "base64");
}

function buildBotBrowserAttachmentDir(session: BotSessionState): string {
  if (session.workspaceRoot) {
    return path.join(session.workspaceRoot, ".mai", "bot-attachments");
  }
  return path.join(app.getPath("userData"), "async", "bot-attachments");
}

function buildBotBrowserScreenshotPath(
  session: BotSessionState,
  prefix: string
): string {
  const fileName = `${prefix}-${new Date().toISOString().replace(/[:.]/g, "-").replace(/Z$/, "Z")}.png`;
  return path.join(buildBotBrowserAttachmentDir(session), fileName);
}

export async function captureBrowserScreenshotForBot(params: {
  hostWebContentsId: number;
  session: BotSessionState;
  tabId?: string;
  timeoutMs?: number;
}): Promise<{
  path: string;
  pageUrl: string;
  title: string;
  width: number;
  height: number;
}> {
  const timeoutMs = Math.max(
    3000,
    Math.min(60_000, Math.floor(params.timeoutMs ?? 25_000))
  );
  const result = await awaitBrowserCommandResult(
    params.hostWebContentsId,
    {
      commandId: `bot-browser-shot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      tabId: params.tabId,
      type: "screenshotPage",
      waitForLoad: true,
    },
    timeoutMs
  );
  if (!result.ok) {
    throw new Error(result.error || "浏览器截图失败。");
  }
  const payload =
    result.result && typeof result.result === "object"
      ? (result.result as Record<string, unknown>)
      : {};
  const png = parsePngDataUrl(String(payload.dataUrl ?? ""));
  const outputPath = buildBotBrowserScreenshotPath(params.session, "qr-login");
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, png);
  return {
    height: Number(payload.height ?? 0) || 0,
    pageUrl: String(payload.url ?? ""),
    path: outputPath,
    title: String(payload.title ?? ""),
    width: Number(payload.width ?? 0) || 0,
  };
}

const QR_LOGIN_CONFIRM_PATTERNS = [
  /\b(?:logged\s*in|login\s*(?:done|complete|completed|ok)|qr\s*(?:done|complete|completed))\b/i,
  /(已登录|登录完成|登录好了|我已登录|已经登录|扫码完成|扫码好了|我已扫码|已经扫码|扫好了|扫完了)/,
];

const QR_LOGIN_RESEND_PATTERNS = [
  /\b(?:qr|code|resend|send again|show again)\b/i,
  /(二维码|再发|重发|重新发|看不到|发一下|再来一张)/,
];

export function looksLikeQrLoginConfirmation(text: string): boolean {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) {
    return false;
  }
  return QR_LOGIN_CONFIRM_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function looksLikeQrLoginScreenshotResendRequest(text: string): boolean {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) {
    return false;
  }
  return QR_LOGIN_RESEND_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function defaultQrLoginReplyText(_language: ShellSettings["language"]): string {
  return "La page de connexion par QR code vous a été envoyée. Veuillez la scanner avec votre téléphone, puis répondez « connecté » ici pour continuer.";
}

export function buildQrLoginResumeUserTurn(
  pending: BotPendingQrLoginState,
  userText: string,
  language: ShellSettings["language"]
): string {
  const followup = String(userText ?? "").trim() || "connecté";
  const lines =
    language === "zh-CN"
      ? [
          "[系统] 之前已经因为二维码登录而暂停。",
          `截图路径：${pending.screenshotPath}`,
          pending.pageUrl ? `上次页面 URL：${pending.pageUrl}` : "",
          "用户现在已经确认二维码登录完成。请继续使用现有浏览器会话，不要重新打开登录页。",
        ]
      : language === "fr"
        ? [
            "[Système] La connexion par QR code a été mise en pause pour confirmation manuelle.",
            `Chemin de capture : ${pending.screenshotPath}`,
            pending.pageUrl ? `Dernière URL de page : ${pending.pageUrl}` : "",
            "L'utilisateur a confirmé que la connexion par QR code est effectuée. Continuez à partir de la session de navigateur existante.",
          ]
        : [
            "[System] QR login was previously paused for manual user confirmation.",
            `Screenshot path: ${pending.screenshotPath}`,
            pending.pageUrl ? `Last page URL: ${pending.pageUrl}` : "",
            "The user has now confirmed the QR login step is complete. Continue from the existing browser session instead of reopening the login page.",
          ];
  return `${lines.filter(Boolean).join("\n")}\n\n[User follow-up]\n${followup}`;
}

