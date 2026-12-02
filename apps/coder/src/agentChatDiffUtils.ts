import type {
  AssistantSegment,
  FileChangeSummary,
  FileEditSegment,
} from "./agentChatSegmentsTypes";

export function countLines(s: string): number {
  if (!s) return 0;
  return s.split("\n").length;
}

export function normalizeSnippetLines(text: string | undefined): string[] {
  const normalized = String(text ?? "").replace(/\r\n?/g, "\n");
  if (!normalized) {
    return [];
  }
  return normalized.split("\n");
}

function normalizeChangeKeyInput(text: string): string {
  return text.replace(/\r\n?/g, "\n").trim();
}

function hashChangeKeySource(text: string): string {
  let h = 2_166_136_261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16_777_619);
  }
  return `${(h >>> 0).toString(16)}:${text.length}`;
}

export function agentChangeKeyFromDiff(
  diff: string | null | undefined
): string | null {
  const normalized = normalizeChangeKeyInput(String(diff ?? ""));
  if (!normalized) {
    return null;
  }
  return `diff:${hashChangeKeySource(normalized)}`;
}

export function buildFileEditPreviewDiff(edit: {
  path: string;
  startLine?: number;
  oldStr?: string;
  newStr?: string;
  isNew?: boolean;
}): string {
  const path = String(edit.path ?? "")
    .trim()
    .replace(/\\/g, "/");
  const oldLines = normalizeSnippetLines(edit.oldStr);
  const newLines = normalizeSnippetLines(edit.newStr);
  if (!path || (oldLines.length === 0 && newLines.length === 0)) {
    return "";
  }
  if (edit.isNew && oldLines.length === 0) {
    const body = newLines.map((line) => `+${line}`).join("\n");
    return [
      `diff --git a/${path} b/${path}`,
      "new file mode 100644",
      "--- /dev/null",
      `+++ b/${path}`,
      `@@ -0,0 +1,${newLines.length} @@`,
      body,
    ].join("\n");
  }
  const startLine =
    typeof edit.startLine === "number" &&
    Number.isFinite(edit.startLine) &&
    edit.startLine > 0
      ? Math.floor(edit.startLine)
      : 1;
  const oldCount = oldLines.length;
  const newCount = newLines.length;
  const body = [
    ...oldLines.map((line) => `-${line}`),
    ...newLines.map((line) => `+${line}`),
  ].join("\n");
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -${startLine},${oldCount} +${startLine},${newCount} @@`,
    body,
  ].join("\n");
}

/** Extract cumulative file changes from all segments (for the sticky bottom panel) */
export function collectFileChanges(
  segments: AssistantSegment[]
): FileChangeSummary[] {
  const map = new Map<string, FileChangeSummary>();
  for (const seg of segments) {
    if (seg.type === "file_edit") {
      const existing = map.get(seg.path) ?? {
        additions: 0,
        deletions: 0,
        path: seg.path,
      };
      existing.additions += seg.additions;
      existing.deletions += seg.deletions;
      if (seg.startLine && !existing.startLine)
        existing.startLine = seg.startLine;
      if (!existing.diff) {
        const syntheticDiff = buildFileEditPreviewDiff(seg);
        if (syntheticDiff) {
          existing.diff = syntheticDiff;
        }
      }
      map.set(seg.path, existing);
    }
  }
  return Array.from(map.values());
}

export function fileEditChangeKey(
  edit: Pick<
    FileEditSegment,
    "path" | "startLine" | "oldStr" | "newStr" | "isNew"
  >
): string | null {
  return agentChangeKeyFromDiff(buildFileEditPreviewDiff(edit));
}

// ─── Main entry ─────────────────────────────────────────────────────────


export function extractLastTodosFromContent(content: string): Array<{
  id: string;
  content: string;
  status: "pending" | "in_progress" | "completed";
  activeForm?: string;
}> | null {
  const pattern = /<tool_call\s+tool="TodoWrite"[^>]*>([\s\S]*?)<\/tool_call>/g;
  let lastMatch: string | null = null;
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(content)) !== null) {
    lastMatch = m[1];
  }
  if (!lastMatch) return null;
  try {
    const args = JSON.parse(lastMatch);
    const todosRaw = Array.isArray(args.todos) ? args.todos : [];
    if (todosRaw.length === 0) return null;
    return todosRaw.map((t: Record<string, unknown>, idx: number) => ({
      activeForm: typeof t.activeForm === "string" ? t.activeForm : undefined,
      content: String(t.content ?? ""),
      id: `ext-todo-${idx}`,
      status: (["pending", "in_progress", "completed"].includes(
        String(t.status)
      )
        ? String(t.status)
        : "pending") as "pending" | "in_progress" | "completed",
    }));
  } catch {
    return null;
  }
}

export function extractDiffDisplayPath(diff: string): string {
  const m = diff.match(/^diff --git a\/(.+?) b\/(.+?)$/m);
  if (m) return m[2] ?? m[1] ?? "file";
  const p = diff.match(/^\+\+\+ b\/(.+)$/m);
  if (p) return p[1] ?? "file";
  return "patch";
}

export function countDiffAddDel(diff: string): {
  additions: number;
  deletions: number;
} {
  let additions = 0;
  let deletions = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) additions++;
    else if (line.startsWith("-") && !line.startsWith("---")) deletions++;
  }
  return { additions, deletions };
}

export function firstHunkNewStartLine(diff: string): number | null {
  const m = diff.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/m);
  if (!m) return null;
  const n = Number.parseInt(m[1]!, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function diffPathToWorkspaceRel(
  displayPath: string,
  workspaceRoot: string | null | undefined
): string {
  const d = displayPath.replace(/\\/g, "/").trim();
  if (!d) return "";
  if (!workspaceRoot) return d;
  const root = workspaceRoot.replace(/\\/g, "/").replace(/\/$/, "");
  const dl = d.toLowerCase();
  const rl = root.toLowerCase();
  if (dl === rl || dl === `${rl}/`) return "";
  if (dl.startsWith(`${rl}/`)) return d.slice(root.length + 1);
  return d;
}

