/**
 * Types et état initial du flux SSE bidirectionnel d'un run distant sur
 * appareil CLI.
 */
export type RemoteLiveToolItem = {
  toolCallId: string;
  toolName: string;
  status: "running" | "completed" | "failed" | string;
  inputPreview?: string;
  output?: string;
  error?: string;
};

export type RemoteLiveShellItem = {
  id: string;
  command: string;
  status: "running" | "completed" | "failed" | string;
  output?: string;
  exitCode?: number | null;
};

export type RemoteLiveApprovalItem = {
  id: string;
  toolName: string;
  target: string;
  effect: string;
  nonNegotiable?: boolean;
};

export type RemoteFormFieldOption = {
  value: string;
  label: string;
  description?: string;
};

export type RemoteFormField = {
  key: string;
  type:
    | "string"
    | "number"
    | "integer"
    | "boolean"
    | "multiselect"
    | "external";
  title?: string;
  description?: string;
  required?: boolean;
  placeholder?: string;
  default?: string | number | boolean | string[];
  options?: RemoteFormFieldOption[];
  url?: string;
};

export type RemoteLiveFormItem = {
  id: string;
  title: string;
  fields: RemoteFormField[];
  metadata?: Record<string, unknown>;
};

export type RemoteLiveStatus =
  | "idle"
  | "connecting"
  | "reconnecting"
  | "running"
  | "completed"
  | "stopped"
  | "failed"
  | "disconnected";

export type RemoteSyncedArtifact = {
  id: string;
  kind: string;
  title: string;
  diffText?: string | null;
  commandOutput?: string | null;
  diffExpired?: boolean;
  expiredNotice?: string | null;
  truncated?: boolean;
};

export type RemoteLiveUsage = {
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  totalTokens?: number;
};

export type RemoteLiveStreamState = {
  activeMode: "agent" | "plan" | null;
  activeModelId: string | null;
  activeReasoningLevel: string | null;
  artifacts: RemoteSyncedArtifact[];
  currentTurnId: string | null;
  durationMs: number | null;
  error: string | null;
  hasCheckpoint: boolean;
  pendingApprovals: RemoteLiveApprovalItem[];
  pendingForms: RemoteLiveFormItem[];
  reasoning: string;
  reconnectAttempt: number;
  shells: RemoteLiveShellItem[];
  status: RemoteLiveStatus;
  stepCount: number;
  text: string;
  tools: RemoteLiveToolItem[];
  usage: RemoteLiveUsage | null;
};

export const INITIAL_STREAM_STATE: RemoteLiveStreamState = {
  activeMode: null,
  activeModelId: null,
  activeReasoningLevel: null,
  artifacts: [],
  currentTurnId: null,
  durationMs: null,
  error: null,
  hasCheckpoint: false,
  pendingApprovals: [],
  pendingForms: [],
  reasoning: "",
  reconnectAttempt: 0,
  shells: [],
  status: "idle",
  stepCount: 0,
  text: "",
  tools: [],
  usage: null,
};

export const MAX_RECONNECT_ATTEMPTS = 8;
