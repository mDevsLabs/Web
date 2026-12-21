// un adaptateur typé sans importer directement le paquet interne `@ai-sdk/provider`.
export type V3PromptPart =
  | { type: "text"; text: string }
  | { type: "reasoning"; text: string }
  | {
      type: "file";
      filename?: string;
      data: Uint8Array | string | URL;
      mediaType: string;
    }
  | {
      type: "tool-call";
      toolCallId: string;
      toolName: string;
      input: unknown;
    }
  | {
      type: "tool-result";
      toolCallId: string;
      toolName: string;
      output:
        | { type: "text"; value: string }
        | { type: "json"; value: unknown }
        | { type: "execution-denied"; reason?: string }
        | { type: "error-text"; value: string }
        | { type: "error-json"; value: unknown }
        | { type: "content"; value: Record<string, unknown>[] };
    }
  | { type: "tool-approval-response"; approvalId: string; approved: boolean };

export type V3PromptMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | V3PromptPart[];
};

export type V3FunctionTool = {
  type: "function";
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
};

export type V3ProviderTool = {
  type: "provider";
  id: string;
  name: string;
  args: Record<string, unknown>;
};

export type V3ToolChoice =
  | { type: "auto" }
  | { type: "none" }
  | { type: "required" }
  | { type: "tool"; toolName: string };

export type V3CallOptions = {
  prompt: V3PromptMessage[];
  maxOutputTokens?: number;
  temperature?: number;
  stopSequences?: string[];
  topP?: number;
  topK?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
  responseFormat?:
    | { type: "text" }
    | {
        type: "json";
        schema?: Record<string, unknown>;
        name?: string;
        description?: string;
      };
  seed?: number;
  tools?: Array<V3FunctionTool | V3ProviderTool>;
  toolChoice?: V3ToolChoice;
  abortSignal?: AbortSignal;
};

export type V3FinishReason = {
  unified:
    | "stop"
    | "length"
    | "content-filter"
    | "tool-calls"
    | "error"
    | "other";
  raw: string | undefined;
};

export type V3Usage = {
  inputTokens: {
    total: number | undefined;
    noCache: number | undefined;
    cacheRead: number | undefined;
    cacheWrite: number | undefined;
  };
  outputTokens: {
    total: number | undefined;
    text: number | undefined;
    reasoning: number | undefined;
  };
};
