import * as fs from "node:fs";
import * as path from "node:path";
import { parsePatch, reversePatch, formatPatch } from "diff";
import { app, type WebContents } from "electron";
import { getGitContextBlock } from "../gitContext.js";
import { modeExpandsWorkspaceFileContext } from "../llm/workspaceContextExpand.js";
import type { ComposerMode } from "../llm/composerMode.js";
import { loadMemoryPrompt } from "../memdir/memdir.js";
import { getSettings } from "../settingsStore.js";
import { readTextFileSyncWithMetadata, type TextEncoding, writeTextFileAtomicSync } from "../textEncoding.js";
import { isPathInsideRoot, resolveWorkspacePath } from "../workspace.js";
import { senderWorkspaceRoot } from "./agentRuntime.js";

/** 可选覆盖工作区根路径（须为已存在目录），否则使用当前窗口绑定的工作区 */
export function resolveWorkspaceScopeForThreads(
  event: { sender: WebContents },
  workspaceRootOverride?: unknown
): string | null {
  if (
    typeof workspaceRootOverride === "string" &&
    workspaceRootOverride.trim()
  ) {
    try {
      const resolved = path.resolve(workspaceRootOverride.trim());
      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
        return resolved;
      }
    } catch {
      /* ignore */
    }
  }
  return senderWorkspaceRoot(event);
}

export function appendSystemBlock(base: string | undefined, block: string): string {
  const trimmed = block.trim();
  if (!trimmed) {
    return base ?? "";
  }
  return base && base.trim() ? `${base}\n\n---\n${trimmed}` : trimmed;
}

export function logChatPipelineLatency(
  _channel: string,
  _threadId: string,
  _epochMs: number,
  _phase: string,
  _extra?: Record<string, string | number | boolean | null | undefined>
): void {
  /* intentionally quiet — was used for main-process chat pipeline latency tracing */
}

export function throwIfAbortRequested(
  signal: AbortSignal | undefined,
  _threadId: string,
  _phase: string
): void {
  if (!signal?.aborted) {
    return;
  }
  throw new DOMException("Aborted", "AbortError");
}

export async function appendMemoryAndRetrievalContext(params: {
  base: string | undefined;
  mode: ComposerMode;
  settings: ReturnType<typeof getSettings>;
  root: string | null;
  signal?: AbortSignal;
}): Promise<string> {
  let next = params.base ?? "";
  if (params.signal?.aborted) {
    return next;
  }

  if ((params.mode === "agent" || params.mode === "debug") && params.root) {
    const memoryPrompt = await loadMemoryPrompt(params.root);
    if (memoryPrompt) {
      next = appendSystemBlock(next, memoryPrompt);
    }
  }

  if (modeExpandsWorkspaceFileContext(params.mode) && params.root) {
    const gitBlock = await getGitContextBlock(params.root);
    if (gitBlock) {
      next = appendSystemBlock(next, gitBlock);
    }
  }

  return next;
}

export function readWorkspaceTextFileIfExists(
  relPath: string,
  workspaceRoot: string | null
): string | null {
  if (!workspaceRoot) {
    return null;
  }
  try {
    const full = resolveWorkspacePath(relPath, workspaceRoot);
    if (!fs.existsSync(full)) {
      return null;
    }
    return readTextFileSyncWithMetadata(full).text;
  } catch {
    return null;
  }
}

export function writeWorkspaceTextFilePreservingEncoding(
  full: string,
  content: string
): void {
  let encoding: TextEncoding = "utf8";
  if (fs.existsSync(full)) {
    encoding = readTextFileSyncWithMetadata(full).encoding;
  }
  writeTextFileAtomicSync(full, content, encoding);
}

export function contentsEqual(a: string | null, b: string | null): boolean {
  return (a ?? null) === (b ?? null);
}

export function normalizePatchChunk(chunk: string): string {
  return String(chunk ?? "")
    .replace(/\r\n/g, "\n")
    .trim();
}

export function reverseUnifiedPatch(chunk: string): string | null {
  const normalized = normalizePatchChunk(chunk);
  if (!normalized) {
    return null;
  }
  try {
    const patches = parsePatch(normalized);
    const first = patches[0];
    if (!first) {
      return null;
    }
    return formatPatch(reversePatch(first)).trim();
  } catch {
    return null;
  }
}

const MAX_PLAN_EXECUTE_INJECT_CHARS = 200_000;

export function readPlanFileForExecute(
  absPath: string,
  windowWorkspaceRoot: string | null
): string | null {
  let resolved: string;
  try {
    resolved = path.resolve(absPath);
  } catch {
    return null;
  }
  const userPlansDir = path.join(app.getPath("userData"), ".mai", "plans");
  const userPlansDirLegacy = path.join(
    app.getPath("userData"),
    ".async",
    "plans"
  );
  const root = windowWorkspaceRoot;
  const wsPlansDir = root ? path.join(root, ".mai", "plans") : null;
  const wsPlansDirLegacy = root ? path.join(root, ".async", "plans") : null;
  const allowed =
    isPathInsideRoot(resolved, userPlansDir) ||
    isPathInsideRoot(resolved, userPlansDirLegacy) ||
    (wsPlansDir != null && isPathInsideRoot(resolved, wsPlansDir)) ||
    (wsPlansDirLegacy != null && isPathInsideRoot(resolved, wsPlansDirLegacy));
  if (!allowed) {
    return null;
  }
  try {
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      return null;
    }
    let t = fs.readFileSync(resolved, "utf8");
    if (t.length > MAX_PLAN_EXECUTE_INJECT_CHARS) {
      t = `${t.slice(0, MAX_PLAN_EXECUTE_INJECT_CHARS)}\n\n… (truncated)`;
    }
    return t;
  } catch {
    return null;
  }
}

export function appendPlanExecuteToSystem(
  base: string | undefined,
  exec:
    | { fromAbsPath?: string; inlineMarkdown?: string; planTitle?: string }
    | undefined,
  windowWorkspaceRoot: string | null
): string {
  if (!exec) {
    return base ?? "";
  }
  let body: string | null = null;
  if (exec.fromAbsPath) {
    body = readPlanFileForExecute(exec.fromAbsPath, windowWorkspaceRoot);
  }
  const inline =
    typeof exec.inlineMarkdown === "string" ? exec.inlineMarkdown.trim() : "";
  if ((body == null || !body.trim()) && inline) {
    body =
      inline.length > MAX_PLAN_EXECUTE_INJECT_CHARS
        ? `${inline.slice(0, MAX_PLAN_EXECUTE_INJECT_CHARS)}\n\n… (truncated)`
        : inline;
  }
  if (body == null || !body.trim()) {
    return base ?? "";
  }
  const title = String(exec.planTitle ?? "Plan").trim() || "Plan";
  const block = [
    "## Saved plan document (execute strictly; the visible user message is only a trigger)",
    `Plan title: ${title}`,
    "",
    body,
  ].join("\n");
  const trimmedBase = base?.trim() ?? "";
  return trimmedBase ? `${trimmedBase}\n\n---\n${block}` : block;
}

