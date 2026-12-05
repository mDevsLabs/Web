import type { TFunction } from "./i18n";

export type FileChangeSummary = {
  path: string;
  additions: number;
  deletions: number;
  startLine?: number;
  diff?: string;
};

export type FileEditSegment = {
  type: "file_edit";
  path: string;
  additions: number;
  deletions: number;
  startLine?: number;
  oldStr?: string;
  newStr?: string;
  isNew?: boolean;
  isStreaming?: boolean;
};

export type ActivityStatus = "info" | "pending" | "success" | "error";

/** read_file 活动行：点击后在编辑器中打开并高亮行范围 */
export type AgentReadFileLink = {
  path: string;
  startLine: number;
  endLine: number;
};

/** search_files / read_file / list_dir 成功后可折叠展示的结果行 */
export type ActivityResultLine = {
  /** 原始文本行 */
  text: string;
  /** 可选：文件路径（search_files 每行格式 path:line:content） */
  filePath?: string;
  /** 可选：行号（search_files） */
  lineNo?: number;
  /** 可选：匹配内容（search_files） */
  matchText?: string;
};

export type ActivitySegment = {
  type: "activity";
  text: string;
  status: ActivityStatus;
  /**
   * 需要用户在 UI 作答的澄清工具（如 ask_plan_question / request_user_input）。
   * 供 preflight/outcome 切分：这些内容必须出在 assistant 区，而不可留在可收起的壳内。
   */
  purpose?: "user_clarification";
  /** 嵌套子 Agent 工具活动：归属父 tool_call id */
  nestParent?: string;
  nestDepth?: number;
  detail?: string;
  summary?: string;
  /** 仅 read_file：可点击跳转 Monaco 并高亮 */
  agentReadLink?: AgentReadFileLink;
  /** search_files / read_file / list_dir 成功结果行，用于可折叠内联展示 */
  resultLines?: ActivityResultLine[];
  /** resultLines 对应的工具名，用于选择渲染样式 */
  resultKind?: "search" | "read" | "dir" | "plain";
};

export type ToolCallSegment = {
  type: "tool_call";
  name: string;
  args: Record<string, unknown>;
  result?: string;
  success?: boolean;
};

export type PlanTodoSegment = {
  type: "plan_todo";
  todos: Array<{
    id: string;
    content: string;
    status: "pending" | "in_progress" | "completed";
    activeForm?: string;
  }>;
};

export type StreamingToolPreview = {
  name: string;
  partialJson: string;
  index: number;
};

/** 连续 activity 行合并后的分组（对应 Cursor "Explored N files" 折叠块） */
export type ActivityGroupSegment = {
  type: "activity_group";
  /** 组内所有 activity（含 resultLines） */
  items: ActivitySegment[];
  /** 整组是否仍在进行中（最后一项 pending） */
  pending: boolean;
  /** 摘要标签，如 "Explored 3 files, 2 searches" */
  summary: string;
};

export type AssistantSegment =
  | { type: "markdown"; text: string }
  | {
      type: "thinking";
      id: string;
      text: string;
      startedAt?: number;
      endedAt?: number;
    }
  | { type: "diff"; diff: string }
  | { type: "command"; lang: string; body: string }
  /** 围栏已开、闭合 ``` 未到达（流式），独立成段以便立即渲染代码卡片壳 */
  | { type: "streaming_code"; lang: string; body: string }
  | ActivitySegment
  | ActivityGroupSegment
  | { type: "file_changes"; files: FileChangeSummary[] }
  | FileEditSegment
  | ToolCallSegment
  | PlanTodoSegment
  /** LLM 调用 begin_outcome 工具的不可见标记：preflight ↔ outcome 切分点 */
  | { type: "outcome_marker" }
  | {
      type: "sub_agent_markdown";
      parentToolCallId: string;
      depth: number;
      text: string;
      variant: "text" | "thinking";
    };


export type SegmentAssistantOptions = {
  t?: TFunction;
  planUi?: boolean;
};


export type ParsedMarker = {
  start: number;
  end: number;
  name: string;
  args: Record<string, unknown>;
  result?: string;
  success?: boolean;
  isStreaming?: boolean;
  rawJson?: string;
  isPlan?: boolean;
  subParent?: string;
  subDepth?: number;
  error?: boolean;
  nestedActivity?: ActivitySegment[];
};

export type ToolResultBlock = {
  index: number;
  name: string;
  success: boolean;
  body: string;
  fullEnd: number;
};
