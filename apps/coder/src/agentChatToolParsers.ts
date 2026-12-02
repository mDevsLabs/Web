import { isStructuredAssistantMessage } from "./agentStructuredMessage";
import type { TFunction } from "./i18n";
import { countLines } from "./agentChatDiffUtils";
import type {
  ActivityResultLine,
  ActivitySegment,
  AgentReadFileLink,
  FileEditSegment,
  ParsedMarker,
  ToolResultBlock,
} from "./agentChatSegmentsTypes";

const TOOL_RESULT_CLOSE_ESC = "</tool\u200c_result>";

export const WRITE_TOOLS = new Set(["Edit", "str_replace", "Write", "write_to_file"]);

export const TOOL_CALL_OPEN = '<tool_call tool="';
export const PLAN_OPEN_1 = "<plan>";
export const PLAN_OPEN_2 = "<todo>";

function unescapeJsonFragment(s: string): string {
  let out = "";
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (c === "\\" && i + 1 < s.length) {
      const n = s[i + 1]!;
      if (n === "n") out += "\n";
      else if (n === "t") out += "\t";
      else if (n === "r") out += "\r";
      else if (n === '"') out += '"';
      else if (n === "\\") out += "\\";
      else out += n;
      i += 2;
      continue;
    }
    if (c === '"') break;
    out += c;
    i++;
  }
  return out;
}

function tailAfterKey(partialJson: string, key: string): string | null {
  const re = new RegExp(`"${key}"\\s*:\\s*"`, "m");
  const m = partialJson.match(re);
  if (m == null || m.index === undefined) return null;
  const start = m.index + m[0].length;
  return unescapeJsonFragment(partialJson.slice(start));
}

const FILE_PATH_ARG_KEYS = [
  "file_path",
  "path",
  "filePath",
  "filepath",
  "filename",
  "target_file",
  "targetFile",
  "target_path",
  "targetPath",
] as const;

export const OLD_STRING_ARG_KEYS = [
  "old_string",
  "old_str",
  "oldString",
  "oldStr",
] as const;
export const NEW_STRING_ARG_KEYS = [
  "new_string",
  "new_str",
  "newString",
  "newStr",
] as const;

export function firstStringArg(
  args: Record<string, unknown>,
  keys: readonly string[]
): string {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return "";
}

function tailAfterAnyKey(
  partialJson: string | undefined,
  keys: readonly string[]
): string | null {
  if (!partialJson) {
    return null;
  }
  let emptyValue: string | null = null;
  for (const key of keys) {
    const value = tailAfterKey(partialJson, key);
    if (value == null) {
      continue;
    }
    if (value.trim()) {
      return value.trim();
    }
    emptyValue ??= value;
  }
  return emptyValue;
}

function stringArgOrStreamingTail(
  args: Record<string, unknown>,
  rawJson: string | undefined,
  keys: readonly string[]
): string {
  return firstStringArg(args, keys) || tailAfterAnyKey(rawJson, keys) || "";
}

export function filePathFromToolArgs(
  args: Record<string, unknown>,
  rawJson?: string
): string {
  return stringArgOrStreamingTail(args, rawJson, FILE_PATH_ARG_KEYS);
}


function parseToolCallOpen(
  content: string,
  absStart: number
): {
  name: string;
  jsonStart: number;
  subParent?: string;
  subDepth?: number;
} | null {
  if (!content.startsWith(TOOL_CALL_OPEN, absStart)) {
    return null;
  }
  const nameStart = absStart + TOOL_CALL_OPEN.length;
  const nameQuote = content.indexOf('"', nameStart);
  if (nameQuote === -1) {
    return null;
  }
  const name = content.slice(nameStart, nameQuote);
  let pos = nameQuote + 1;
  let subParent: string | undefined;
  let subDepth: number | undefined;
  while (pos < content.length && /\s/.test(content[pos]!)) {
    pos++;
  }
  while (pos < content.length && content[pos] !== ">") {
    if (content.startsWith('sub_parent="', pos)) {
      pos += 'sub_parent="'.length;
      const eq = content.indexOf('"', pos);
      if (eq === -1) {
        return null;
      }
      subParent = content.slice(pos, eq);
      pos = eq + 1;
      while (pos < content.length && /\s/.test(content[pos]!)) {
        pos++;
      }
      continue;
    }
    if (content.startsWith('sub_depth="', pos)) {
      pos += 'sub_depth="'.length;
      const eq = content.indexOf('"', pos);
      if (eq === -1) {
        return null;
      }
      subDepth = Number.parseInt(content.slice(pos, eq), 10) || 1;
      pos = eq + 1;
      while (pos < content.length && /\s/.test(content[pos]!)) {
        pos++;
      }
      continue;
    }
    return null;
  }
  if (pos >= content.length || content[pos] !== ">") {
    return null;
  }
  return { jsonStart: pos + 1, name, subDepth, subParent };
}

function withNestActivity(
  seg: ActivitySegment,
  mk: ParsedMarker
): ActivitySegment {
  if (!mk.subParent) {
    return seg;
  }
  return { ...seg, nestDepth: mk.subDepth ?? 1, nestParent: mk.subParent };
}

function skipJsonObject(s: string, i: number): number {
  if (s[i] !== "{") {
    return -1;
  }
  let depth = 0;
  let state: "normal" | "string" | "escape" = "normal";
  for (let p = i; p < s.length; p++) {
    const ch = s[p]!;
    if (state === "escape") {
      state = "string";
      continue;
    }
    if (state === "string") {
      if (ch === "\\") {
        state = "escape";
      } else if (ch === '"') {
        state = "normal";
      }
      continue;
    }
    if (ch === '"') {
      state = "string";
      continue;
    }
    if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return p + 1;
      }
    }
  }
  return -1;
}

function findResultBlockContaining(
  resultBlocks: ToolResultBlock[],
  index: number
): ToolResultBlock | null {
  for (const block of resultBlocks) {
    if (index < block.index) {
      return null;
    }
    if (index >= block.index && index < block.fullEnd) {
      return block;
    }
  }
  return null;
}

export function findAllToolCallMarkers(
  content: string,
  resultBlocks: ToolResultBlock[]
): ParsedMarker[] {
  const markers: ParsedMarker[] = [];
  let from = 0;
  while (from < content.length) {
    const start = content.indexOf(TOOL_CALL_OPEN, from);
    if (start === -1) {
      break;
    }
    const containingResult = findResultBlockContaining(resultBlocks, start);
    if (containingResult) {
      from = containingResult.fullEnd;
      continue;
    }
    const openParsed = parseToolCallOpen(content, start);
    if (!openParsed) {
      break;
    }
    const { name, jsonStart, subParent, subDepth } = openParsed;
    const jsonEnd = skipJsonObject(content, jsonStart);
    const close = "</tool_call>";

    let args: Record<string, unknown> = {};
    let isStreaming = false;
    let rawJson = "";
    let fullEnd = start;

    if (jsonEnd === -1) {
      isStreaming = true;
      rawJson = content.slice(jsonStart);
      fullEnd = content.length;
    } else {
      const closeIdx = content.indexOf(close, jsonEnd);
      if (closeIdx === -1) {
        isStreaming = true;
        rawJson = content.slice(jsonStart, jsonEnd);
        fullEnd = content.length;
        try {
          const parsed: unknown = JSON.parse(rawJson);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            args = parsed as Record<string, unknown>;
          }
        } catch {
          // ignore
        }
      } else {
        rawJson = content.slice(jsonStart, jsonEnd);
        fullEnd = closeIdx + close.length;
        try {
          const parsed: unknown = JSON.parse(rawJson);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            args = parsed as Record<string, unknown>;
          }
        } catch {
          args = {};
        }
      }
    }

    markers.push({
      args,
      end: fullEnd,
      isStreaming,
      name,
      rawJson,
      start,
      subDepth,
      subParent,
    });

    if (isStreaming) {
      break;
    }

    from = fullEnd;
  }

  const planRe = /<(plan|todo)>([\s\S]*?)(?:<\/\1>|$)/gi;
  let mPlan;
  while ((mPlan = planRe.exec(content)) !== null) {
    if (findResultBlockContaining(resultBlocks, mPlan.index) != null) {
      continue;
    }
    markers.push({
      args: {},
      end: mPlan.index + mPlan[0].length,
      isPlan: true,
      name: mPlan[1]!.toLowerCase(),
      rawJson: mPlan[2],
      start: mPlan.index,
    });
  }

  return markers;
}

function unescapeToolResultBody(body: string): string {
  return body.split(TOOL_RESULT_CLOSE_ESC).join("</tool_result>");
}

/**
 * 流式追加时，此前缀之后的正文尚未形成完整 tool 协议闭合，分段结果可能仍变化。
 * 用于解析缓存等场景判断「稳定边界」（与 findAllToolResultBlocks / findAllToolCallMarkers 语义一致）。
 */
export function computeStableAgentToolProtocolPrefixLen(
  content: string
): number {
  const resultBlocks = findAllToolResultBlocks(content);
  const lastRb = resultBlocks[resultBlocks.length - 1];
  if (lastRb && lastRb.fullEnd === content.length) {
    const fromOpen = content.slice(lastRb.index);
    if (!fromOpen.includes("</tool_result>")) {
      return lastRb.index;
    }
  }
  const markers = findAllToolCallMarkers(content, resultBlocks);
  for (let i = markers.length - 1; i >= 0; i--) {
    const mk = markers[i]!;
    if (mk.isStreaming) {
      return mk.start;
    }
  }
  return content.length;
}

export function findAllToolResultBlocks(content: string): ToolResultBlock[] {
  const out: ToolResultBlock[] = [];
  const open = '<tool_result tool="';
  const successMid = '" success="';
  let from = 0;
  while (from < content.length) {
    const start = content.indexOf(open, from);
    if (start === -1) {
      break;
    }
    const nameStart = start + open.length;
    const nameEnd = content.indexOf(successMid, nameStart);
    if (nameEnd === -1) {
      // 流式：头部还没完整，把整个尾部标记为"进行中"块，避免泄漏
      out.push({
        body: "",
        fullEnd: content.length,
        index: start,
        name: "",
        success: true,
      });
      break;
    }
    const successStart = nameEnd + successMid.length;
    const successEnd = content.indexOf('">', successStart);
    if (successEnd === -1) {
      // 流式：success 属性还没完整
      out.push({
        body: "",
        fullEnd: content.length,
        index: start,
        name: content.slice(nameStart, nameEnd),
        success: true,
      });
      break;
    }
    const successRaw = content.slice(successStart, successEnd);
    if (successRaw !== "true" && successRaw !== "false") {
      from = successEnd + 2;
      continue;
    }
    const bodyStart = successEnd + 2;
    const closeTag = "</tool_result>";
    const closeIdx = content.indexOf(closeTag, bodyStart);
    if (closeIdx === -1) {
      // 流式：body 还没完整，把到目前为止的内容作为 body
      const partialBody = unescapeToolResultBody(content.slice(bodyStart));
      out.push({
        body: partialBody,
        fullEnd: content.length,
        index: start,
        name: content.slice(nameStart, nameEnd),
        success: successRaw === "true",
      });
      break;
    }
    const body = unescapeToolResultBody(content.slice(bodyStart, closeIdx));
    out.push({
      body,
      fullEnd: closeIdx + closeTag.length,
      index: start,
      name: content.slice(nameStart, nameEnd),
      success: successRaw === "true",
    });
    from = closeIdx + closeTag.length;
  }
  return out;
}

/** 助手气泡是否含本应用序列化的 Agent 工具协议（用于从历史记录恢复时仍渲染工具卡片）。 */
export function assistantMessageUsesAgentToolProtocol(
  content: string
): boolean {
  return (
    isStructuredAssistantMessage(content) ||
    content.includes(TOOL_CALL_OPEN) ||
    content.includes('<tool_result tool="') ||
    content.includes(PLAN_OPEN_1) ||
    content.includes(PLAN_OPEN_2)
  );
}

export function tryParseToolArgs(rawJson: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Keep partial-json fallback behavior.
  }
  return {};
}

/** 从 read_file 返回的正文（6 位行号|内容）解析实际读取区间 */
function parseNumberedResultLineRange(
  result: string
): { start: number; end: number } | null {
  const re = /^\s*(\d+)\|/gm;
  let m: RegExpExecArray | null;
  let min = Number.POSITIVE_INFINITY;
  let max = 0;
  while ((m = re.exec(result)) !== null) {
    const n = Number.parseInt(m[1]!, 10);
    if (Number.isFinite(n)) {
      min = Math.min(min, n);
      max = Math.max(max, n);
    }
  }
  if (!Number.isFinite(min) || min === Number.POSITIVE_INFINITY) {
    return null;
  }
  return { end: Math.max(max, min), start: min };
}

function computeReadFileAgentLink(
  mk: ParsedMarker,
  path: string,
  inProgress: boolean
): AgentReadFileLink | undefined {
  if (!path.trim() || mk.success === false) {
    return;
  }
  const p = path.trim();

  if (mk.result !== undefined && mk.result.trim()) {
    const head = mk.result.slice(0, 160);
    if (/^(File not found|Error:|Skipped binary)/i.test(head)) {
      return;
    }
    const parsed = parseNumberedResultLineRange(mk.result);
    if (parsed) {
      return { endLine: parsed.end, path: p, startLine: parsed.start };
    }
  }

  const off = Number(mk.args.offset);
  const lim = Number(mk.args.limit);
  if (Number.isFinite(off) && off > 0) {
    const o = Math.floor(off);
    if (Number.isFinite(lim) && lim > 0) {
      const l = Math.floor(lim);
      return { endLine: Math.max(o, o + l - 1), path: p, startLine: o };
    }
    return { endLine: o, path: p, startLine: o };
  }
  const sl = Number(mk.args.start_line);
  const el = Number(mk.args.end_line);
  const hasS = Number.isFinite(sl) && sl > 0;
  const hasE = Number.isFinite(el) && el > 0;
  if (hasS && hasE) {
    const a = Math.floor(sl);
    const b = Math.floor(el);
    return { endLine: Math.max(a, b), path: p, startLine: Math.min(a, b) };
  }
  if (hasS) {
    const a = Math.floor(sl);
    return { endLine: a, path: p, startLine: a };
  }

  if (inProgress) {
    return { endLine: 1, path: p, startLine: 1 };
  }
}

function readFileActivityLabel(
  t: TFunction,
  path: string,
  link: AgentReadFileLink | undefined,
  inProgress: boolean,
  failed: boolean
): string {
  if (failed) {
    return t("agent.activity.read", { path });
  }
  if (!link) {
    return inProgress
      ? t("agent.activity.reading", { path })
      : t("agent.activity.read", { path });
  }
  const { startLine: s, endLine: e } = link;
  if (inProgress) {
    if (s === 1 && e === 1) {
      return t("agent.activity.reading", { path });
    }
    if (s === e) {
      return t("agent.activity.readingAtLine", { line: s, path });
    }
    return t("agent.activity.readingWithRange", { end: e, path, start: s });
  }
  if (s === e) {
    return t("agent.activity.readAtLine", { line: s, path });
  }
  return t("agent.activity.readWithRange", { end: e, path, start: s });
}

function extractResultSummary(
  name: string,
  result: string | undefined,
  t: TFunction
): string | undefined {
  if (!result) return;
  switch (name) {
    case "Read":
    case "read_file": {
      const lines = result.split("\n");
      const count =
        lines.filter((l) => /^\s*\d+\|/.test(l)).length || lines.length;
      return t("agent.summary.readLines", { count });
    }
    case "Glob": {
      if (result === "No files found") return t("agent.summary.noMatches");
      const lines = result
        .split("\n")
        .filter((l) => l.trim() && !/^Found\s/i.test(l));
      return t("agent.summary.dirEntries", { count: lines.length });
    }
    case "list_dir": {
      const entries = result.split("\n").filter((l) => l.trim()).length;
      if (result === "(empty directory)") return t("agent.summary.emptyDir");
      return t("agent.summary.dirEntries", { count: entries });
    }
    case "search_files":
    case "Grep": {
      if (
        result === "No matches found." ||
        result === "No files found" ||
        result.startsWith("No matches found")
      ) {
        return t("agent.summary.noMatches");
      }
      const lines = result.split("\n").filter((l) => l.trim());
      return t("agent.summary.searchMatches", { count: lines.length });
    }
    case "Bash":
    case "execute_command": {
      const lines = result.split("\n").filter((l) => l.trim());
      if (
        lines.length === 1 &&
        result.includes("(command completed with no output)")
      )
        return t("agent.summary.cmdNoOutput");
      return t("agent.summary.cmdOutput", { lines: lines.length });
    }
    case "Write":
    case "write_to_file":
    case "Edit":
    case "str_replace":
      return;
    default:
      return;
  }
}

/** 解析 Grep content / 旧 search_files 结果行：格式为 "path:lineNo:content" */
function parseSearchResultLines(result: string): ActivityResultLine[] {
  if (!result || result === "No matches found.") return [];
  return result
    .split("\n")
    .filter((l) => l.trim())
    .map((line) => {
      // rg 输出格式：path:lineNo:content（路径可能含冒号，lineNo 是纯数字）
      const m = line.match(/^(.+?):(\d+):(.*)$/);
      if (m) {
        return {
          filePath: m[1],
          lineNo: Number.parseInt(m[2]!, 10),
          matchText: m[3],
          text: line,
        };
      }
      return { text: line };
    });
}

/** 解析 read_file 结果行：格式为 "  123|content" */
function parseReadFileResultLines(result: string): ActivityResultLine[] {
  if (!result) return [];
  return result.split("\n").map((line) => {
    const m = line.match(/^\s*(\d+)\|(.*)$/);
    if (m) {
      return {
        lineNo: Number.parseInt(m[1]!, 10),
        matchText: m[2],
        text: line,
      };
    }
    return { text: line };
  });
}

/** 解析 list_dir 结果行 */
function parseDirResultLines(result: string): ActivityResultLine[] {
  if (!result || result === "(empty directory)") return [];
  return result
    .split("\n")
    .filter((l) => l.trim())
    .map((line) => ({ text: line }));
}

/** 解析 Bash / execute_command 标准输出（保留空行，与终端一致） */
function parseCommandResultLines(result: string): ActivityResultLine[] {
  if (!result || result.includes("(command completed with no output)"))
    return [];
  return result.split("\n").map((line) => ({ text: line }));
}

export function summarizeToolActivity(
  mk: ParsedMarker,
  t: TFunction
): ActivitySegment {
  const inProgress = mk.result === undefined;
  const failed = mk.success === false;
  const detail = failed ? compactActivityDetail(mk.result, t) : undefined;
  const summary =
    !inProgress && !failed
      ? extractResultSummary(mk.name, mk.result, t)
      : undefined;

  const getPath = (argName = "path") => {
    if (mk.args[argName]) return String(mk.args[argName]);
    if (mk.isStreaming && mk.rawJson)
      return tailAfterKey(mk.rawJson, argName) ?? "";
    return "";
  };

  const filePathFromArgs = () =>
    filePathFromToolArgs(mk.args, mk.isStreaming ? mk.rawJson : undefined);

  switch (mk.name) {
    case "Read":
    case "read_file": {
      const p = filePathFromArgs();
      const agentReadLink = computeReadFileAgentLink(mk, p, inProgress);
      const resultLines =
        !inProgress && !failed && mk.result
          ? parseReadFileResultLines(mk.result)
          : undefined;
      return withNestActivity(
        {
          agentReadLink,
          detail,
          resultKind: resultLines ? "read" : undefined,
          resultLines,
          status: inProgress ? "pending" : failed ? "error" : "success",
          summary,
          text: readFileActivityLabel(t, p, agentReadLink, inProgress, failed),
          type: "activity",
        },
        mk
      );
    }
    case "Write":
    case "write_to_file": {
      const p = filePathFromArgs();
      let text = t("agent.activity.wrote", { path: p });
      if (typeof mk.result === "string") {
        if (mk.result.startsWith("Created "))
          text = t("agent.activity.created", { path: p });
        else if (mk.result.startsWith("Updated "))
          text = t("agent.activity.updated", { path: p });
      }
      return withNestActivity(
        {
          detail,
          status: failed ? "error" : inProgress ? "pending" : "success",
          text: failed
            ? t("agent.activity.writeFailed", { path: p })
            : inProgress
              ? t("agent.activity.writing", { path: p })
              : text,
          type: "activity",
        },
        mk
      );
    }
    case "Edit":
    case "str_replace": {
      const p = filePathFromArgs();
      return withNestActivity(
        {
          detail,
          status: failed ? "error" : inProgress ? "pending" : "success",
          text: failed
            ? t("agent.activity.editFailed", { path: p })
            : inProgress
              ? t("agent.activity.editing", { path: p })
              : t("agent.activity.edited", { path: p }),
          type: "activity",
        },
        mk
      );
    }
    case "Glob": {
      const pat = getPath("pattern") || "*";
      const body = mk.result?.replace(/^Found[^\n]*\n?/m, "").trim() ?? "";
      const resultLines =
        !inProgress && !failed && body && mk.result !== "No files found"
          ? parseDirResultLines(body)
          : undefined;
      return withNestActivity(
        {
          detail,
          resultKind: resultLines ? "dir" : undefined,
          resultLines,
          status: inProgress ? "pending" : "success",
          summary,
          text: inProgress
            ? t("agent.activity.searching", { pattern: pat })
            : t("agent.activity.searched", { pattern: pat }),
          type: "activity",
        },
        mk
      );
    }
    case "list_dir": {
      const p = getPath() || ".";
      const resultLines =
        !inProgress && !failed && mk.result
          ? parseDirResultLines(mk.result)
          : undefined;
      return withNestActivity(
        {
          detail,
          resultKind: resultLines ? "dir" : undefined,
          resultLines,
          status: inProgress ? "pending" : "success",
          summary,
          text: inProgress
            ? t("agent.activity.listing", { path: p })
            : t("agent.activity.listed", { path: p }),
          type: "activity",
        },
        mk
      );
    }
    case "search_files":
    case "Grep": {
      const pat = getPath("pattern");
      const res = mk.result;
      const canParseLines =
        !inProgress &&
        !failed &&
        res &&
        res !== "No matches found." &&
        res !== "No files found" &&
        !res.startsWith("Found ") &&
        !res.includes("total occurrence");
      const resultLines = canParseLines
        ? parseSearchResultLines(res)
        : undefined;
      return withNestActivity(
        {
          detail,
          resultKind: resultLines ? "search" : undefined,
          resultLines,
          status: inProgress ? "pending" : "success",
          summary,
          text: inProgress
            ? t("agent.activity.searching", { pattern: pat })
            : t("agent.activity.searched", { pattern: pat }),
          type: "activity",
        },
        mk
      );
    }
    case "WebSearch": {
      const query = String(mk.args.query ?? "").trim();
      return withNestActivity(
        {
          detail,
          status: inProgress ? "pending" : failed ? "error" : "success",
          summary,
          text: inProgress
            ? t("agent.activity.webSearching", { query: query || "…" })
            : t("agent.activity.webSearched", { query: query || "…" }),
          type: "activity",
        },
        mk
      );
    }
    case "Fetch": {
      const fetchUrl = String(mk.args.url ?? "").trim();
      const fetchMethod = String(mk.args.method ?? "GET").toUpperCase();
      return withNestActivity(
        {
          detail,
          status: inProgress ? "pending" : failed ? "error" : "success",
          summary,
          text: inProgress
            ? t("agent.activity.fetching", {
                method: fetchMethod,
                url: fetchUrl || "…",
              })
            : t("agent.activity.fetched", {
                method: fetchMethod,
                url: fetchUrl || "…",
              }),
          type: "activity",
        },
        mk
      );
    }
    case "ask_plan_question": {
      return withNestActivity(
        {
          detail,
          purpose: "user_clarification",
          status: inProgress ? "pending" : failed ? "error" : "success",
          text: inProgress
            ? t("plan.q.toolActivityPending")
            : failed
              ? t("plan.q.toolActivityFailed")
              : t("plan.q.toolActivityDone"),
          type: "activity",
        },
        mk
      );
    }
    case "request_user_input": {
      return withNestActivity(
        {
          detail,
          purpose: "user_clarification",
          status: inProgress ? "pending" : failed ? "error" : "success",
          text: inProgress
            ? t("agent.userInput.toolActivityPending")
            : failed
              ? t("agent.userInput.toolActivityFailed")
              : t("agent.userInput.toolActivityDone"),
          type: "activity",
        },
        mk
      );
    }
    case "plan_submit_draft": {
      return withNestActivity(
        {
          detail,
          status: inProgress ? "pending" : failed ? "error" : "success",
          text: inProgress
            ? t("plan.draft.toolActivityPending")
            : failed
              ? t("plan.draft.toolActivityFailed")
              : t("plan.draft.toolActivityDone"),
          type: "activity",
        },
        mk
      );
    }
    case "Bash":
    case "execute_command": {
      const cmd = getPath("command").slice(0, 60);
      const resultLines =
        !inProgress && !failed && mk.result
          ? parseCommandResultLines(mk.result)
          : undefined;
      return withNestActivity(
        {
          detail,
          resultKind: resultLines?.length ? "plain" : undefined,
          resultLines: resultLines?.length ? resultLines : undefined,
          status: failed ? "error" : inProgress ? "pending" : "success",
          summary,
          text: failed
            ? t("agent.activity.cmdFailed", { cmd })
            : inProgress
              ? t("agent.activity.running", { cmd })
              : t("agent.activity.ran", { cmd }),
          type: "activity",
        },
        mk
      );
    }
    case "Agent":
    case "delegate_task":
    case "Task": {
      const hint = String(mk.args.prompt ?? mk.args.task ?? "")
        .trim()
        .slice(0, 72);
      const subT = String(mk.args.subagent_type ?? "").trim();
      const label =
        subT && hint
          ? `${mk.name} (${subT}): ${hint}${hint.length >= 72 ? "…" : ""}`
          : hint
            ? `${mk.name}: ${hint}${hint.length >= 72 ? "…" : ""}`
            : mk.name;
      return withNestActivity(
        {
          detail,
          status: inProgress ? "pending" : failed ? "error" : "info",
          text: inProgress ? t("agent.toolPending", { name: label }) : label,
          type: "activity",
        },
        mk
      );
    }
    case "TodoWrite": {
      return withNestActivity(
        {
          detail,
          status: inProgress ? "pending" : failed ? "error" : "success",
          text: inProgress
            ? t("agent.toolPending", { name: "TodoWrite" })
            : failed
              ? t("agent.activity.cmdFailed", { cmd: "TodoWrite" })
              : t("agent.todoWrite.updated"),
          type: "activity",
        },
        mk
      );
    }
    default:
      return withNestActivity(
        {
          detail,
          status: inProgress ? "pending" : failed ? "error" : "info",
          text: inProgress
            ? t("agent.toolPending", { name: mk.name })
            : mk.name,
          type: "activity",
        },
        mk
      );
  }
}

function compactActivityDetail(
  detail: string | undefined,
  t: TFunction
): string | undefined {
  if (!detail) return;
  const cleaned = detail.trim();
  if (!cleaned) return;
  return cleaned.length > 1200
    ? `${cleaned.slice(0, 1200)}${t("common.truncatedSuffix")}`
    : cleaned;
}

export function clipPreviewText(text: string, maxChars = 8000): string | undefined {
  if (!text) return;
  return text.length > maxChars ? text.slice(0, maxChars) : text;
}

export function buildStreamingFileEditSegment(
  mk: ParsedMarker
): FileEditSegment | null {
  if (!mk.rawJson || !WRITE_TOOLS.has(mk.name)) {
    return null;
  }

  const pathGuess = filePathFromToolArgs(mk.args, mk.rawJson);
  if (!pathGuess) {
    return null;
  }
  if (mk.name === "str_replace" || mk.name === "Edit") {
    const oldStr = stringArgOrStreamingTail(
      mk.args,
      mk.rawJson,
      OLD_STRING_ARG_KEYS
    );
    const newStr = stringArgOrStreamingTail(
      mk.args,
      mk.rawJson,
      NEW_STRING_ARG_KEYS
    );
    return {
      additions: countLines(newStr),
      deletions: countLines(oldStr),
      isStreaming: true,
      newStr: clipPreviewText(newStr),
      oldStr: clipPreviewText(oldStr),
      path: pathGuess,
      type: "file_edit",
    };
  }

  const content =
    tailAfterKey(mk.rawJson, "content") ?? String(mk.args.content ?? "");
  return {
    additions: countLines(content),
    deletions: 0,
    isNew: true,
    isStreaming: true,
    newStr: clipPreviewText(content),
    path: pathGuess,
    type: "file_edit",
  };
}

