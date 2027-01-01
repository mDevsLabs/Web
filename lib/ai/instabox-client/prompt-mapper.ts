import "server-only";
import type {
  ChatCompletionContentPart,
  ChatCompletionMessageParam,
  ChatCompletionTool,
  ChatCompletionToolChoiceOption,
} from "openai/resources/chat/completions";
import type {
  V3CallOptions,
  V3FinishReason,
  V3PromptMessage,
  V3PromptPart,
  V3ToolChoice,
  V3Usage,
} from "./types";

function toImageUrl(
  data: Uint8Array | string | URL,
  mediaType: string
): string {
  if (data instanceof URL) {
    return data.toString();
  }
  if (typeof data === "string") {
    if (
      data.startsWith("data:") ||
      data.startsWith("http://") ||
      data.startsWith("https://")
    ) {
      return data;
    }
    return `data:${mediaType};base64,${data}`;
  }
  return `data:${mediaType};base64,${Buffer.from(data).toString("base64")}`;
}

export function decodeTextData(data: Uint8Array | string | URL): string | null {
  if (data instanceof URL) {
    return data.toString();
  }
  if (typeof data === "string") {
    if (data.startsWith("data:")) {
      const comma = data.indexOf(",");
      if (comma === -1) return null;
      const meta = data.slice(0, comma);
      const payload = data.slice(comma + 1);
      return meta.includes(";base64")
        ? Buffer.from(payload, "base64").toString("utf8")
        : decodeURIComponent(payload);
    }
    if (data.startsWith("http://") || data.startsWith("https://")) {
      return data;
    }
    try {
      return Buffer.from(data, "base64").toString("utf8");
    } catch {
      return data;
    }
  }
  return Buffer.from(data).toString("utf8");
}

export function serializeToolOutput(
  output: Extract<V3PromptPart, { type: "tool-result" }>["output"]
): string {
  switch (output.type) {
    case "text":
    case "error-text":
      return output.value;
    case "json":
    case "error-json":
      return JSON.stringify(output.value);
    case "execution-denied":
      return output.reason?.trim() || "Exécution de l'outil refusée.";
    case "content":
      return output.value
        .map((item) => {
          if (item.type === "text" && typeof item.text === "string") {
            return item.text;
          }
          return JSON.stringify(item);
        })
        .join("\n");
    default:
      return JSON.stringify(output);
  }
}

export function convertPromptToOpenAIMessages(
  prompt: V3PromptMessage[]
): ChatCompletionMessageParam[] {
  const messages: ChatCompletionMessageParam[] = [];

  for (const msg of prompt) {
    if (msg.role === "system") {
      messages.push({
        content: typeof msg.content === "string" ? msg.content : "",
        role: "system",
      });
      continue;
    }

    if (msg.role === "user") {
      if (typeof msg.content === "string") {
        messages.push({ content: msg.content, role: "user" });
        continue;
      }
      const parts: ChatCompletionContentPart[] = [];
      let hasNonText = false;

      for (const part of msg.content) {
        if (part.type === "text") {
          parts.push({ text: part.text, type: "text" });
        } else if (part.type === "file") {
          if (part.mediaType.startsWith("image/")) {
            hasNonText = true;
            parts.push({
              image_url: { url: toImageUrl(part.data, part.mediaType) },
              type: "image_url",
            });
          } else if (
            part.mediaType.startsWith("text/") ||
            part.mediaType === "application/json"
          ) {
            const decoded = decodeTextData(part.data);
            if (decoded) {
              parts.push({
                text: part.filename
                  ? `[Fichier: ${part.filename}]\n${decoded}`
                  : decoded,
                type: "text",
              });
            }
          } else {
            parts.push({
              text: `[Pièce jointe ${part.filename || part.mediaType}]`,
              type: "text",
            });
          }
        }
      }

      if (hasNonText) {
        messages.push({ content: parts, role: "user" });
      } else {
        messages.push({
          content: parts
            .map((p) => (p.type === "text" ? p.text : ""))
            .filter(Boolean)
            .join("\n"),
          role: "user",
        });
      }
      continue;
    }

    if (msg.role === "assistant") {
      if (typeof msg.content === "string") {
        messages.push({ content: msg.content, role: "assistant" });
        continue;
      }
      const textBlocks: string[] = [];
      const toolCalls: Array<{
        id: string;
        type: "function";
        function: { name: string; arguments: string };
      }> = [];

      for (const part of msg.content) {
        if (part.type === "text" && part.text) {
          textBlocks.push(part.text);
        } else if (part.type === "tool-call") {
          toolCalls.push({
            function: {
              arguments:
                typeof part.input === "string"
                  ? part.input
                  : JSON.stringify(part.input ?? {}),
              name: part.toolName,
            },
            id: part.toolCallId,
            type: "function",
          });
        }
      }

      messages.push({
        content: textBlocks.length > 0 ? textBlocks.join("") : null,
        role: "assistant",
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      });
      continue;
    }

    if (msg.role === "tool" && Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part.type === "tool-result") {
          messages.push({
            content: serializeToolOutput(part.output),
            role: "tool",
            tool_call_id: part.toolCallId,
          });
        }
      }
    }
  }

  return messages;
}

export function buildOpenAITools(
  tools: V3CallOptions["tools"]
): ChatCompletionTool[] | undefined {
  if (!tools?.length) {
    return undefined;
  }
  const mapped: ChatCompletionTool[] = [];
  for (const t of tools) {
    if (t.type !== "function") {
      continue;
    }
    mapped.push({
      function: {
        ...(t.description ? { description: t.description } : {}),
        name: t.name,
        parameters: t.inputSchema,
      },
      type: "function",
    });
  }
  return mapped.length > 0 ? mapped : undefined;
}

export function buildOpenAIToolChoice(
  toolChoice: V3ToolChoice | undefined
): ChatCompletionToolChoiceOption | undefined {
  if (!toolChoice) {
    return undefined;
  }
  switch (toolChoice.type) {
    case "auto":
      return "auto";
    case "none":
      return "none";
    case "required":
      return "required";
    case "tool":
      return { function: { name: toolChoice.toolName }, type: "function" };
  }
}

export function mapFinishReason(
  raw: string | null | undefined
): V3FinishReason {
  switch (raw) {
    case "stop":
      return { raw, unified: "stop" };
    case "length":
      return { raw, unified: "length" };
    case "content_filter":
      return { raw, unified: "content-filter" };
    case "tool_calls":
    case "function_call":
      return { raw, unified: "tool-calls" };
    default:
      return { raw: raw ?? undefined, unified: raw ? "other" : "stop" };
  }
}

export function mapUsage(
  usage:
    | {
        prompt_tokens?: number;
        completion_tokens?: number;
        completion_tokens_details?: { reasoning_tokens?: number };
        prompt_tokens_details?: { cached_tokens?: number };
      }
    | null
    | undefined
): V3Usage {
  const inputTotal = usage?.prompt_tokens;
  const cached = usage?.prompt_tokens_details?.cached_tokens;
  const outputTotal = usage?.completion_tokens;
  const reasoning = usage?.completion_tokens_details?.reasoning_tokens;
  return {
    inputTokens: {
      cacheRead: cached,
      cacheWrite: undefined,
      noCache:
        inputTotal !== undefined && cached !== undefined
          ? Math.max(0, inputTotal - cached)
          : inputTotal,
      total: inputTotal,
    },
    outputTokens: {
      reasoning,
      text:
        outputTotal !== undefined && reasoning !== undefined
          ? Math.max(0, outputTotal - reasoning)
          : outputTotal,
      total: outputTotal,
    },
  };
}

export function emptyUsage(): V3Usage {
  return {
    inputTokens: {
      cacheRead: undefined,
      cacheWrite: undefined,
      noCache: undefined,
      total: undefined,
    },
    outputTokens: {
      reasoning: undefined,
      text: undefined,
      total: undefined,
    },
  };
}
