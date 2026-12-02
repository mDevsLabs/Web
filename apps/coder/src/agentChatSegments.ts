import {
  agentSegmentDebugEnabled,
  agentSegmentDebugLog,
  segmentTypeHistogram,
} from "./agentSegmentDebug";
import {
  parseAgentAssistantPayload,
  structuredToLegacyAgentXml,
} from "./agentStructuredMessage";
import { defaultT, type TFunction } from "./i18n";
import {
  assistantDisplayStripQuestionBlock,
  stripPlanDocumentForChatDisplay,
} from "./planParser";

/**
 * 将助手消息拆成 Markdown / 活动行 / 内联文件编辑卡片（Cursor 风格）。
 *
 * 每次写操作（str_replace / write_to_file）→ 内联 file_edit 卡片（显示文件名+增删行）
 * 读操作 / 搜索 / 命令 → 灰色活动行
 */

import {
  agentChangeKeyFromDiff,
  buildFileEditPreviewDiff,
  collectFileChanges,
  countDiffAddDel,
  countLines,
  diffPathToWorkspaceRel,
  extractDiffDisplayPath,
  extractLastTodosFromContent,
  fileEditChangeKey,
  firstHunkNewStartLine,
} from "./agentChatDiffUtils";
import type {
  ActivityGroupSegment,
  ActivityResultLine,
  ActivitySegment,
  ActivityStatus,
  AgentReadFileLink,
  AssistantSegment,
  FileChangeSummary,
  FileEditSegment,
  ParsedMarker,
  PlanTodoSegment,
  SegmentAssistantOptions,
  StreamingToolPreview,
  ToolCallSegment,
} from "./agentChatSegmentsTypes";
import {
  assistantMessageUsesAgentToolProtocol,
  buildStreamingFileEditSegment,
  clipPreviewText,
  computeStableAgentToolProtocolPrefixLen,
  filePathFromToolArgs,
  findAllToolCallMarkers,
  findAllToolResultBlocks,
  firstStringArg,
  NEW_STRING_ARG_KEYS,
  OLD_STRING_ARG_KEYS,
  summarizeToolActivity,
  tryParseToolArgs,
  WRITE_TOOLS,
} from "./agentChatToolParsers";

export {
  assistantMessageUsesAgentToolProtocol,
  computeStableAgentToolProtocolPrefixLen,
  agentChangeKeyFromDiff,
  buildFileEditPreviewDiff,
  collectFileChanges,
  countDiffAddDel,
  diffPathToWorkspaceRel,
  extractDiffDisplayPath,
  extractLastTodosFromContent,
  fileEditChangeKey,
  firstHunkNewStartLine,
  type ActivityGroupSegment,
  type ActivityResultLine,
  type ActivitySegment,
  type ActivityStatus,
  type AgentReadFileLink,
  type AssistantSegment,
  type FileChangeSummary,
  type FileEditSegment,
  type PlanTodoSegment,
  type SegmentAssistantOptions,
  type StreamingToolPreview,
  type ToolCallSegment,
};

const ACTIVITY_PARAGRAPH =
  /^(Explored\b|Ran\b|Verified\b|Verify\b|Linting\b|Linted\b|Searched\b|Checked\b|Reading\b|Editing\b|Searching\b|Wrote\b|Updated\b|Applied\b|Running\b)[\s\S]{0,500}$/i;

function splitUnifiedDiffFiles(raw: string): string[] {
  const t = raw.trim();
  if (!t) return [];
  if (!/^diff --git /m.test(t)) return [t];
  const lines = t.split("\n");
  const chunks: string[][] = [];
  let cur: string[] = [];
  for (const line of lines) {
    if (line.startsWith("diff --git ") && cur.length > 0) {
      chunks.push(cur);
      cur = [line];
    } else {
      cur.push(line);
    }
  }
  if (cur.length) chunks.push(cur);
  return chunks.map((c) => c.join("\n"));
}

function segmentParagraphsForActivity(text: string): AssistantSegment[] {
  const parts = text.split(/\n{2,}/);
  const out: AssistantSegment[] = [];
  for (const p of parts) {
    const trimmed = p.trim();
    if (!trimmed) continue;
    const lines = trimmed.split("\n");
    if (lines.length === 1 && ACTIVITY_PARAGRAPH.test(trimmed)) {
      out.push({ status: "info", text: trimmed, type: "activity" });
    } else {
      out.push({ text: p, type: "markdown" });
    }
  }
  return out;
}

function isUnifiedDiffBody(body: string): boolean {
  return /^\s*diff --git /m.test(body);
}

function isShortCommandFence(lang: string, body: string): boolean {
  const L = lang.toLowerCase();
  if (!["bash", "shell", "sh", "zsh", "powershell", "pwsh", "cmd"].includes(L))
    return false;
  const lines = body.split("\n").filter((l) => l.trim().length > 0);
  return lines.length <= 4 && body.length <= 400;
}

/**
 * 在任意文本切片内解析 fenced code（含未闭合围栏）与活动段落。
 * 该函数不解析 tool 协议，仅用于 tool 标记之外的纯文本区域。
 */
/** 防止畸形输入或逻辑错误导致 while 死循环；正常文档远低于此值 */
const MAX_FENCE_SCAN_ITERATIONS = 16_000;

function segmentTextWithFenceSupport(text: string): AssistantSegment[] {
  const out: AssistantSegment[] = [];
  let i = 0;
  const n = text.length;
  let scanIters = 0;

  const pushText = (slice: string) => {
    if (!slice) return;
    out.push(...segmentParagraphsForActivity(slice));
  };

  while (i < n) {
    if (++scanIters > MAX_FENCE_SCAN_ITERATIONS) {
      // eslint-disable-next-line no-console
      console.warn(
        "[agentSegments] segmentTextWithFenceSupport: iteration cap hit, see ASYNC_DEBUG_AGENT_SEGMENTS",
        {
          cursor: i,
          segmentsSoFar: out.length,
          textLen: n,
        }
      );
      agentSegmentDebugLog(
        "segmentTextWithFenceSupport: iteration cap, flushing tail as markdown",
        {
          cursor: i,
          segmentsSoFar: out.length,
          textLen: n,
        }
      );
      out.push({ text: text.slice(i), type: "markdown" });
      break;
    }
    const fence = text.indexOf("```", i);
    if (fence === -1) {
      pushText(text.slice(i));
      break;
    }
    pushText(text.slice(i, fence));
    const langEnd = text.indexOf("\n", fence + 3);
    if (langEnd === -1) {
      const afterFence = text.slice(fence + 3);
      // 仍在同一行补全语言标记（无换行）：尽早出卡片壳，避免裸露 ``` 文本
      if (/^[\w+#.+-]*$/.test(afterFence)) {
        out.push({ body: "", lang: afterFence, type: "streaming_code" });
      } else {
        out.push({ text: text.slice(fence), type: "markdown" });
      }
      break;
    }
    const lang = text.slice(fence + 3, langEnd).trim();
    const close = text.indexOf("```", langEnd + 1);
    if (close === -1) {
      out.push({
        body: text.slice(langEnd + 1),
        lang,
        type: "streaming_code",
      });
      break;
    }
    const body = text.slice(langEnd + 1, close);
    if (lang === "diff" || isUnifiedDiffBody(body)) {
      for (const piece of splitUnifiedDiffFiles(body)) {
        if (piece.trim()) out.push({ diff: piece.trimEnd(), type: "diff" });
      }
    } else if (isShortCommandFence(lang, body)) {
      out.push({ body: body.trimEnd(), lang, type: "command" });
    } else {
      out.push({ text: text.slice(fence, close + 3), type: "markdown" });
    }
    const nextI = close + 3;
    if (nextI <= i) {
      // eslint-disable-next-line no-console
      console.warn(
        "[agentSegments] segmentTextWithFenceSupport: non-advancing cursor",
        {
          close,
          fence,
          i,
          nextI,
        }
      );
      agentSegmentDebugLog(
        "segmentTextWithFenceSupport: non-advancing cursor, breaking",
        {
          close,
          fence,
          i,
          nextI,
        }
      );
      break;
    }
    i = nextI;
  }

  return mergeAdjacentMarkdown(out);
}

// ─── Tool marker parsing ────────────────────────────────────────────────

/** 与主进程写入一致：避免 tool 输出里含字面量 `</tool_result>` 时提前截断。 */

export function buildStreamingToolSegments(
  preview: StreamingToolPreview | null | undefined,
  options?: SegmentAssistantOptions
): AssistantSegment[] {
  if (!preview) {
    return [];
  }
  const t = options?.t ?? defaultT;
  const mk: ParsedMarker = {
    args: tryParseToolArgs(preview.partialJson),
    end: 0,
    isStreaming: true,
    name: preview.name,
    rawJson: preview.partialJson,
    start: 0,
  };
  const activity = summarizeToolActivity(mk, t);
  if (!WRITE_TOOLS.has(preview.name)) {
    return [activity];
  }
  const edit = buildStreamingFileEditSegment(mk);
  return edit ? [activity, edit] : [activity];
}

function markerHasSubstantiveTail(content: string, mk: ParsedMarker): boolean {
  if (mk.isStreaming || mk.result !== undefined) {
    return false;
  }
  return content.slice(mk.end).trim().length > 0;
}

function extractToolSegments(
  content: string,
  t: TFunction
): { segments: AssistantSegment[]; hasTools: boolean } {
  const dbg = agentSegmentDebugEnabled();
  const resultBlocks = findAllToolResultBlocks(content);
  const markers = findAllToolCallMarkers(content, resultBlocks);
  if (markers.length === 0 && resultBlocks.length === 0) {
    return { hasTools: false, segments: [] };
  }
  if (dbg) {
    agentSegmentDebugLog("extractToolSegments:start", {
      contentLen: content.length,
      markers: markers.length,
      toolResultBlocks: resultBlocks.length,
    });
  }
  // 有 tool_result 块但没有对应 tool_call 标记时（如流式时序差异），
  // 为每个孤立的 tool_result 块合成虚拟 marker，避免原始 XML 泄漏到渲染层
  if (markers.length === 0 && resultBlocks.length > 0) {
    const syntheticSegments: AssistantSegment[] = [];
    let cursor = 0;
    for (const r of resultBlocks) {
      if (r.index > cursor) {
        const text = content.slice(cursor, r.index).trim();
        if (text) syntheticSegments.push(...segmentTextWithFenceSupport(text));
      }
      // 判断是否为流式未闭合块：fullEnd 等于 content.length 且 body 为空或未完整
      const isStreaming =
        r.fullEnd === content.length && !content.endsWith("</tool_result>");
      const synMk: ParsedMarker = {
        args: {},
        end: r.fullEnd,
        isStreaming,
        name: r.name || "tool",
        // 流式未闭合时不设置 result，让 summarizeToolActivity 认为它是进行中的
        result: isStreaming ? undefined : r.body,
        start: r.index,
        success: r.success,
      };
      syntheticSegments.push(summarizeToolActivity(synMk, t));
      cursor = r.fullEnd;
    }
    if (cursor < content.length) {
      const text = content.slice(cursor).trim();
      if (text) syntheticSegments.push(...segmentTextWithFenceSupport(text));
    }
    const merged = groupActivities(mergeAdjacentMarkdown(syntheticSegments));
    if (dbg) {
      agentSegmentDebugLog("extractToolSegments:synthetic", {
        histogram: segmentTypeHistogram(merged),
        segmentCount: merged.length,
      });
    }
    return { hasTools: true, segments: merged };
  }
  for (const r of resultBlocks) {
    const prev = markers.find(
      (mk) => mk.name === r.name && mk.end <= r.index && mk.result === undefined
    );
    if (prev) {
      prev.result = r.body;
      prev.success = r.success;
      prev.end = r.fullEnd;
    } else {
      // 孤立的 tool_result：没有对应 tool_call，合成虚拟 marker 避免原始 XML 泄漏
      const isStreaming =
        r.fullEnd === content.length && !content.endsWith("</tool_result>");
      markers.push({
        args: {},
        end: r.fullEnd,
        isStreaming,
        name: r.name || "tool",
        result: isStreaming ? undefined : r.body,
        start: r.index,
        success: r.success,
      });
    }
  }

  markers.sort((a, b) => a.start - b.start);

  const segments: AssistantSegment[] = [];
  let cursor = 0;

  for (const mk of markers) {
    if (mk.start > cursor) {
      const text = content.slice(cursor, mk.start).trim();
      if (text) segments.push(...segmentTextWithFenceSupport(text));
    }

    if (mk.isPlan) {
      const lines = (mk.rawJson || "").split("\n");
      const todos: Array<{
        id: string;
        content: string;
        status: "pending" | "completed";
      }> = [];
      let stepNum = 0;
      for (const line of lines) {
        const m = line.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
        if (m) {
          stepNum++;
          todos.push({
            content: m[2]!.trim(),
            id: `todo-${mk.start}-${stepNum}`,
            status:
              m[1]!.trim().toLowerCase() === "x" ? "completed" : "pending",
          });
        }
      }
      if (todos.length > 0) {
        segments.push({ todos, type: "plan_todo" });
      }
      cursor = mk.end;
      continue;
    }

    if (mk.name === "begin_outcome") {
      segments.push({ type: "outcome_marker" });
      cursor = mk.end;
      continue;
    }

    const normalizedMk = markerHasSubstantiveTail(content, mk)
      ? { ...mk, result: "", success: true as const }
      : mk;
    const activity = summarizeToolActivity(normalizedMk, t);

    if (WRITE_TOOLS.has(mk.name)) {
      if (normalizedMk.success) {
        segments.push(activity);
        const filePath = filePathFromToolArgs(mk.args, mk.rawJson);
        if (mk.name === "str_replace" || mk.name === "Edit") {
          const oldStr = firstStringArg(mk.args, OLD_STRING_ARG_KEYS);
          const newStr = firstStringArg(mk.args, NEW_STRING_ARG_KEYS);
          const lineMatch =
            mk.result?.match(/at line (\d+)/) ??
            mk.result?.match(/first at line (\d+)/);
          segments.push({
            additions: countLines(newStr),
            deletions: countLines(oldStr),
            newStr: clipPreviewText(newStr),
            oldStr: clipPreviewText(oldStr),
            path: filePath,
            startLine: lineMatch
              ? Number.parseInt(lineMatch[1]!, 10)
              : undefined,
            type: "file_edit",
          });
        } else {
          const c = String(mk.args.content ?? "");
          segments.push({
            additions: countLines(c),
            deletions: 0,
            isNew: true,
            newStr: clipPreviewText(c),
            path: filePath,
            type: "file_edit",
          });
        }
      } else if (mk.isStreaming && mk.rawJson) {
        segments.push(activity);
        const streamingEdit = buildStreamingFileEditSegment(mk);
        if (streamingEdit) {
          segments.push(streamingEdit);
        }
      } else if (
        mk.result === undefined &&
        mk.rawJson &&
        !markerHasSubstantiveTail(content, mk)
      ) {
        segments.push(activity);
        const pendingEdit = buildStreamingFileEditSegment(mk);
        if (pendingEdit) {
          segments.push(pendingEdit);
        }
      } else {
        segments.push(activity);
      }
    } else if (mk.isStreaming && mk.rawJson) {
      segments.push(activity);
      const streamingEdit = buildStreamingFileEditSegment(mk);
      if (streamingEdit) {
        segments.push(streamingEdit);
      }
    } else if (
      mk.result === undefined &&
      mk.rawJson &&
      !markerHasSubstantiveTail(content, mk)
    ) {
      segments.push(activity);
      const pendingEdit = buildStreamingFileEditSegment(mk);
      if (pendingEdit) {
        segments.push(pendingEdit);
      }
    } else {
      // TodoWrite: render as plan_todo segment instead of generic activity
      if (mk.name === "TodoWrite") {
        const todosRaw = Array.isArray(mk.args.todos) ? mk.args.todos : [];
        const todos = todosRaw.map(
          (t: Record<string, unknown>, idx: number) => ({
            activeForm:
              typeof t.activeForm === "string" ? t.activeForm : undefined,
            content: String(t.content ?? ""),
            id: `todo-${mk.start}-${idx}`,
            status: (["pending", "in_progress", "completed"].includes(
              String(t.status)
            )
              ? String(t.status)
              : "pending") as "pending" | "in_progress" | "completed",
          })
        );
        if (todos.length > 0) {
          segments.push({ todos, type: "plan_todo" });
        } else {
          segments.push(activity);
        }
      } else {
        segments.push(activity);
      }
    }

    cursor = mk.end;
  }

  if (cursor < content.length) {
    const text = content.slice(cursor).trim();
    if (text) segments.push(...segmentTextWithFenceSupport(text));
  }

  const done = groupActivities(mergeAdjacentMarkdown(segments));
  if (dbg) {
    agentSegmentDebugLog("extractToolSegments:done", {
      histogram: segmentTypeHistogram(done),
      segmentCount: done.length,
    });
  }
  return { hasTools: true, segments: done };
}

/** 仅 tool_call、尚无 tool_result：用于「工具执行中」活动行（pending） */
export function segmentsFromPendingToolCall(
  name: string,
  argsJson: string,
  t: TFunction
): AssistantSegment[] {
  const wire = `\n<tool_call tool="${name}">${argsJson}</tool_call>\n`;
  return extractToolSegments(wire, t).segments;
}

/** 单轮已闭合 tool_call + tool_result，与整段协议解析结果一致 */
export function segmentsFromClosedToolRound(
  name: string,
  argsJson: string,
  result: string,
  success: boolean,
  t: TFunction
): AssistantSegment[] {
  const safe = result.split("</tool_result>").join("</tool\u200c_result>");
  const wire = `\n<tool_call tool="${name}">${argsJson}</tool_call>\n<tool_result tool="${name}" success="${success ? "true" : "false"}">${safe}</tool_result>\n`;
  return extractToolSegments(wire, t).segments;
}

/** 合并相邻 markdown 并折叠 activity_group，供 live blocks 与解析结果共用 */
export function finalizeAssistantSegmentsForRender(
  segments: AssistantSegment[]
): AssistantSegment[] {
  const deduped = deduplicatePlanTodos(mergeAdjacentMarkdown(segments));
  return groupActivities(deduped);
}

/**
 * 去重 plan_todo 段：同一条消息中可能有多个 TodoWrite 调用，
 * 每次调用都是完整列表替换，因此只保留最后一个并移到末尾。
 */
function deduplicatePlanTodos(
  segments: AssistantSegment[]
): AssistantSegment[] {
  let lastPlanTodo: AssistantSegment | null = null;
  const out: AssistantSegment[] = [];
  for (const seg of segments) {
    if (seg.type === "plan_todo") {
      lastPlanTodo = seg;
    } else {
      out.push(seg);
    }
  }
  if (lastPlanTodo) {
    out.push(lastPlanTodo);
  }
  return out;
}


function expandSubAgentsInSegments(
  segs: AssistantSegment[]
): AssistantSegment[] {
  const out: AssistantSegment[] = [];
  const re =
    /<sub_agent_delta parent="([^"]*)" depth="(\d+)">([\s\S]*?)<\/sub_agent_delta>|<sub_agent_thinking parent="([^"]*)" depth="(\d+)">([\s\S]*?)<\/sub_agent_thinking>/g;
  for (const s of segs) {
    if (s.type !== "markdown") {
      out.push(s);
      continue;
    }
    const text = s.text;
    let last = 0;
    let matched = false;
    let m: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((m = re.exec(text)) !== null) {
      matched = true;
      if (m.index > last) {
        const chunk = text.slice(last, m.index).trim();
        if (chunk) out.push(...segmentParagraphsForActivity(chunk));
      }
      // Historical streams may contain nested sub-agent XML markers in the main
      // assistant text. Sub-agent details now live in the Agent session sidebar,
      // so these markers are intentionally dropped from chat rendering.
      last = m.index + m[0].length;
    }
    if (matched) {
      if (last < text.length) {
        const chunk = text.slice(last).trim();
        if (chunk) out.push(...segmentParagraphsForActivity(chunk));
      }
    } else {
      out.push(s);
    }
  }
  return out;
}

function segmentAssistantContentCore(
  content: string,
  t: TFunction,
  planUi = false
): AssistantSegment[] {
  const dbg = agentSegmentDebugEnabled();
  const t0 = dbg ? performance.now() : 0;
  const questionDisplay = planUi
    ? assistantDisplayStripQuestionBlock(content)
    : { questionState: "none" as const, text: content };
  const displayText = planUi
    ? stripPlanDocumentForChatDisplay(questionDisplay.text)
    : questionDisplay.text;
  const planQuestionActivity =
    questionDisplay.questionState === "none"
      ? null
      : ({
          status:
            questionDisplay.questionState === "pending" ? "pending" : "info",
          text:
            questionDisplay.questionState === "pending"
              ? t("plan.q.chatActivityPending")
              : t("plan.q.chatActivity"),
          type: "activity",
        } satisfies ActivitySegment);

  const { segments: toolSegments, hasTools } = extractToolSegments(
    displayText,
    t
  );
  if (hasTools) {
    const out = planQuestionActivity
      ? [...toolSegments, planQuestionActivity]
      : toolSegments;
    if (dbg) {
      agentSegmentDebugLog("segmentAssistantContentCore:tools", {
        contentLen: content.length,
        histogram: segmentTypeHistogram(out),
        ms: Number((performance.now() - t0).toFixed(2)),
        segmentCount: out.length,
      });
    }
    return out;
  }
  const plain = segmentTextWithFenceSupport(displayText);
  const out = planQuestionActivity ? [...plain, planQuestionActivity] : plain;
  if (dbg) {
    agentSegmentDebugLog("segmentAssistantContentCore:plain", {
      contentLen: content.length,
      histogram: segmentTypeHistogram(out),
      ms: Number((performance.now() - t0).toFixed(2)),
      segmentCount: out.length,
    });
  }
  return out;
}

export function segmentAssistantContent(
  content: string,
  options?: SegmentAssistantOptions
): AssistantSegment[] {
  const t = options?.t ?? defaultT;
  return expandSubAgentsInSegments(
    segmentAssistantContentCore(content, t, options?.planUi)
  );
}

/**
 * 助手正文：优先解析结构化 JSON（Agent 落盘格式），否则走内嵌 XML 协议解析。
 * 渲染结果与旧版 XML 路径一致，保持 UI 观感不变。
 */
export function segmentAssistantContentUnified(
  content: string,
  options?: SegmentAssistantOptions
): AssistantSegment[] {
  const t = options?.t ?? defaultT;
  const dbg = agentSegmentDebugEnabled();
  const t0 = dbg ? performance.now() : 0;
  const p = parseAgentAssistantPayload(content);
  let out: AssistantSegment[];
  if (p) {
    const merged: AssistantSegment[] = [];
    for (const part of p.parts) {
      if (part.type === "text") {
        if (part.text)
          merged.push(
            ...segmentAssistantContentCore(part.text, t, options?.planUi)
          );
      } else {
        const mini = structuredToLegacyAgentXml({
          _asyncAssistant: 1,
          parts: [part],
          v: 1,
        });
        merged.push(...extractToolSegments(mini, t).segments);
      }
    }
    /** `parts: []` 或仅有空 text 时落盘 JSON 无可见内容，避免把原始协议串显示给用户 */
    if (merged.length === 0) {
      merged.push({ text: t("agent.emptyStructuredReply"), type: "markdown" });
    }
    out = expandSubAgentsInSegments(
      groupActivities(mergeAdjacentMarkdown(merged))
    );
  } else {
    out = segmentAssistantContent(content, options);
  }
  if (dbg) {
    agentSegmentDebugLog("segmentAssistantContentUnified:summary", {
      contentLen: content.length,
      histogram: segmentTypeHistogram(out),
      ms: Number((performance.now() - t0).toFixed(2)),
      parts: p?.parts.length,
      segmentCount: out.length,
      structured: Boolean(p),
    });
  }
  return out;
}

function mergeAdjacentMarkdown(segs: AssistantSegment[]): AssistantSegment[] {
  const m: AssistantSegment[] = [];
  for (const s of segs) {
    const last = m[m.length - 1];
    if (s.type === "markdown" && last?.type === "markdown") {
      last.text += `\n\n${s.text}`;
    } else {
      m.push(s);
    }
  }
  return m;
}

function isExplorationActivity(seg: ActivitySegment): boolean {
  return (
    seg.resultKind === "search" ||
    seg.resultKind === "read" ||
    seg.resultKind === "dir"
  );
}

/** 为一组 activity 生成摘要标签（仿 Cursor "Explored N files, M searches"） */
function buildGroupSummary(items: ActivitySegment[]): string {
  let reads = 0,
    searches = 0,
    dirs = 0,
    cmds = 0,
    writes = 0,
    others = 0;
  for (const it of items) {
    const t = it.text.toLowerCase();
    if (it.resultKind === "read" || /read|reading/.test(t)) reads++;
    else if (
      it.resultKind === "search" ||
      /search|searched|searching|grepped/.test(t)
    )
      searches++;
    else if (it.resultKind === "dir" || /list|listed|listing/.test(t)) dirs++;
    else if (/ran|running|run|executed|command/.test(t)) cmds++;
    else if (/wrote|write|created|updated|edited|edit/.test(t)) writes++;
    else others++;
  }
  const parts: string[] = [];
  const total = reads + searches + dirs + cmds + writes + others;
  if (reads > 0) parts.push(`${reads} file${reads > 1 ? "s" : ""}`);
  if (searches > 0) parts.push(`${searches} search${searches > 1 ? "es" : ""}`);
  if (dirs > 0) parts.push(`${dirs} dir${dirs > 1 ? "s" : ""}`);
  if (cmds > 0) parts.push(`${cmds} command${cmds > 1 ? "s" : ""}`);
  if (writes > 0) parts.push(`${writes} edit${writes > 1 ? "s" : ""}`);
  if (others > 0 && parts.length === 0)
    parts.push(`${others} step${others > 1 ? "s" : ""}`);
  if (parts.length === 0) return `${total} step${total > 1 ? "s" : ""}`;
  return `Explored ${parts.join(", ")}`;
}

/**
 * 把连续的 activity 行（以及紧跟其后的 file_edit）合并成 activity_group。
 * file_edit 不进入 group，保持独立渲染（diff 卡片）。
 * 单个 pending activity 不合并（仍单独显示，避免"进行中"状态被折叠）。
 */
function groupActivities(segs: AssistantSegment[]): AssistantSegment[] {
  const out: AssistantSegment[] = [];
  let i = 0;
  while (i < segs.length) {
    const s = segs[i]!;
    if (s.type !== "activity") {
      out.push(s);
      i++;
      continue;
    }
    const firstActivity = s as ActivitySegment;
    if (!isExplorationActivity(firstActivity)) {
      out.push(s);
      i++;
      continue;
    }
    // 仅收集连续的“探索类” activity（允许中间夹 file_edit，file_edit 不进 group）
    const groupItems: ActivitySegment[] = [];
    let j = i;
    const firstNest = firstActivity.nestParent ?? "";
    while (
      j < segs.length &&
      (segs[j]!.type === "activity" || segs[j]!.type === "file_edit")
    ) {
      if (segs[j]!.type === "activity") {
        const aj = segs[j] as ActivitySegment;
        if ((aj.nestParent ?? "") !== firstNest) {
          break;
        }
        if (!isExplorationActivity(aj)) {
          break;
        }
        groupItems.push(aj);
      }
      j++;
    }
    // 单行 pending 不折叠（保持原来的进行中指示器）
    if (groupItems.length <= 1) {
      out.push(s);
      i++;
      continue;
    }
    const pending = groupItems[groupItems.length - 1]!.status === "pending";
    const summary = buildGroupSummary(groupItems);
    out.push({ items: groupItems, pending, summary, type: "activity_group" });
    // file_edit 仍独立输出（在 group 之后）
    for (let k = i; k < j; k++) {
      if (segs[k]!.type === "file_edit") out.push(segs[k]!);
    }
    i = j;
  }
  return out;
}

// ─── Utility exports ────────────────────────────────────────────────────

/**
 * Extract the last TodoWrite todos from raw assistant message content.
 *
 * Legacy TodoWrite-only — Task* (TaskCreate / TaskList / TaskGet / TaskOutput /
 * TaskUpdate / TaskStop) tools manage live sub-agent jobs, not a todo list,
 * so they are intentionally NOT folded into this view.
 */
