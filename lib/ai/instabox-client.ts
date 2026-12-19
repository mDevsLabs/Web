import "server-only";

import type { LanguageModel } from "ai";
import OpenAI from "openai";
import type {
  ChatCompletion,
  ChatCompletionChunk,
  ChatCompletionContentPart,
  ChatCompletionCreateParamsNonStreaming,
  ChatCompletionCreateParamsStreaming,
  ChatCompletionMessageParam,
  ChatCompletionTool,
  ChatCompletionToolChoiceOption,
} from "openai/resources/chat/completions";
import { INSTABOX_FOURNISSEUR } from "@/lib/ai/instabox-access";
import { injectMaiIdentityPrompt } from "@/lib/ai/mai-identity";

/**
 * Client officiel OpenAI et adaptateur `LanguageModel` (AI SDK v3) pour
 * l'API compatible OpenAI hébergée sur Instabox (`https://mai.tunnel.to/v1`).
 *
 * Ce module est strictement `server-only` afin que `MAI_API_KEY` ne transite
 * jamais vers le navigateur ni les bundles clients.
 */

export const INSTABOX_DEFAULT_BASE_URL = "https://mai.tunnel.to/v1";
export const INSTABOX_DEFAULT_TIMEOUT_MS = 120_000;

export function getInstaboxBaseUrl(): string {
  return (
    process.env.MAI_API_BASE_URL?.trim().replace(/\/+$/, "") ||
    INSTABOX_DEFAULT_BASE_URL
  );
}

export function getInstaboxApiKey(): string {
  const key = process.env.MAI_API_KEY?.trim();
  if (!key) {
    throw new Error(
      "Clé API mAI manquante : configurez MAI_API_KEY côté serveur."
    );
  }
  return key;
}

export function hasInstaboxApiKey(): boolean {
  return Boolean(process.env.MAI_API_KEY?.trim());
}

export function createInstaboxOpenAIClient(options?: {
  apiKey?: string;
  baseURL?: string;
  fetch?: typeof fetch;
  maxRetries?: number;
  timeoutMs?: number;
}): OpenAI {
  return new OpenAI({
    apiKey: options?.apiKey?.trim() || getInstaboxApiKey(),
    baseURL:
      options?.baseURL?.trim().replace(/\/+$/, "") || getInstaboxBaseUrl(),
    ...(options?.fetch ? { fetch: options.fetch } : {}),
    maxRetries: options?.maxRetries ?? 1,
    timeout: options?.timeoutMs ?? INSTABOX_DEFAULT_TIMEOUT_MS,
  });
}

// Forme minimale des contrats AI SDK v3 (`LanguageModelV3`) pour implémenter
// un adaptateur typé sans importer directement le paquet interne `@ai-sdk/provider`.
type V3PromptPart =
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

type V3PromptMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | V3PromptPart[];
};

type V3FunctionTool = {
  type: "function";
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
};

type V3ProviderTool = {
  type: "provider";
  id: string;
  name: string;
  args: Record<string, unknown>;
};

type V3ToolChoice =
  | { type: "auto" }
  | { type: "none" }
  | { type: "required" }
  | { type: "tool"; toolName: string };

type V3CallOptions = {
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

type V3FinishReason = {
  unified:
    | "stop"
    | "length"
    | "content-filter"
    | "tool-calls"
    | "error"
    | "other";
  raw: string | undefined;
};

type V3Usage = {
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

function decodeTextData(data: Uint8Array | string | URL): string | null {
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

function serializeToolOutput(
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

function buildOpenAITools(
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

function buildOpenAIToolChoice(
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

function mapFinishReason(raw: string | null | undefined): V3FinishReason {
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

function mapUsage(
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

function emptyUsage(): V3Usage {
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

function extractInlineThinkTags(rawText: string): {
  reasoning: string;
  text: string;
} {
  const reasoningParts: string[] = [];
  const text = rawText
    .replace(/<think>([\s\S]*?)<\/think>/gi, (_match, inner: string) => {
      if (inner.trim()) {
        reasoningParts.push(inner.trim());
      }
      return "";
    })
    .trim();
  return {
    reasoning: reasoningParts.join("\n"),
    text,
  };
}

/**
 * Découpeur incrémental `<think>...</think>` pour les flux SSE Ollama qui
 * incorporent le raisonnement directement dans `delta.content`.
 */
export function createThinkStreamSplitter() {
  let inThink = false;
  let pending = "";

  const OPEN_TAG = "<think>";
  const CLOSE_TAG = "</think>";

  const trailingTagPrefixLength = (value: string, tag: string): number => {
    const maxCheck = Math.min(value.length, tag.length - 1);
    for (let len = maxCheck; len > 0; len--) {
      if (value.slice(-len).toLowerCase() === tag.slice(0, len)) {
        return len;
      }
    }
    return 0;
  };

  return {
    flush(): Array<{ kind: "reasoning" | "text"; value: string }> {
      if (!pending) return [];
      const out = [
        {
          kind: inThink ? ("reasoning" as const) : ("text" as const),
          value: pending,
        },
      ];
      pending = "";
      return out;
    },
    push(chunk: string): Array<{ kind: "reasoning" | "text"; value: string }> {
      if (!chunk) return [];
      pending += chunk;
      const events: Array<{ kind: "reasoning" | "text"; value: string }> = [];

      while (pending.length > 0) {
        const lower = pending.toLowerCase();
        if (!inThink) {
          const openIdx = lower.indexOf(OPEN_TAG);
          if (openIdx !== -1) {
            if (openIdx > 0) {
              events.push({ kind: "text", value: pending.slice(0, openIdx) });
            }
            pending = pending.slice(openIdx + OPEN_TAG.length);
            inThink = true;
            continue;
          }
          const keep = trailingTagPrefixLength(pending, OPEN_TAG);
          const emitLen = pending.length - keep;
          if (emitLen > 0) {
            events.push({ kind: "text", value: pending.slice(0, emitLen) });
            pending = pending.slice(emitLen);
          }
          break;
        }

        const closeIdx = lower.indexOf(CLOSE_TAG);
        if (closeIdx !== -1) {
          if (closeIdx > 0) {
            events.push({
              kind: "reasoning",
              value: pending.slice(0, closeIdx),
            });
          }
          pending = pending.slice(closeIdx + CLOSE_TAG.length);
          inThink = false;
          continue;
        }
        const keep = trailingTagPrefixLength(pending, CLOSE_TAG);
        const emitLen = pending.length - keep;
        if (emitLen > 0) {
          events.push({ kind: "reasoning", value: pending.slice(0, emitLen) });
          pending = pending.slice(emitLen);
        }
        break;
      }

      return events;
    },
  };
}

function buildBaseCreateParams(
  modelId: string,
  options: V3CallOptions
): Omit<ChatCompletionCreateParamsNonStreaming, "stream"> {
  const rawMessages = convertPromptToOpenAIMessages(options.prompt);
  const { messages } = injectMaiIdentityPrompt(
    { messages: rawMessages },
    modelId,
    "openai"
  );
  const tools = buildOpenAITools(options.tools);
  const toolChoice = tools
    ? buildOpenAIToolChoice(options.toolChoice)
    : undefined;

  let responseFormat: ChatCompletionCreateParamsNonStreaming["response_format"];
  if (options.responseFormat?.type === "json") {
    responseFormat = options.responseFormat.schema
      ? {
          json_schema: {
            ...(options.responseFormat.description
              ? { description: options.responseFormat.description }
              : {}),
            name: options.responseFormat.name || "response",
            schema: options.responseFormat.schema,
          },
          type: "json_schema",
        }
      : { type: "json_object" };
  }

  return {
    messages,
    model: modelId,
    ...(typeof options.maxOutputTokens === "number" &&
    options.maxOutputTokens > 0
      ? { max_tokens: options.maxOutputTokens }
      : {}),
    ...(typeof options.temperature === "number"
      ? { temperature: options.temperature }
      : {}),
    ...(typeof options.topP === "number" ? { top_p: options.topP } : {}),
    ...(typeof options.presencePenalty === "number"
      ? { presence_penalty: options.presencePenalty }
      : {}),
    ...(typeof options.frequencyPenalty === "number"
      ? { frequency_penalty: options.frequencyPenalty }
      : {}),
    ...(options.stopSequences?.length ? { stop: options.stopSequences } : {}),
    ...(typeof options.seed === "number" && Number.isSafeInteger(options.seed)
      ? { seed: options.seed }
      : {}),
    ...(responseFormat ? { response_format: responseFormat } : {}),
    ...(tools ? { tools } : {}),
    ...(toolChoice ? { tool_choice: toolChoice } : {}),
  };
}

function attachUpstreamStatus(error: unknown): Error {
  if (error instanceof OpenAI.APIError) {
    const wrapped = new Error(error.message) as Error & {
      status?: number;
      statusCode?: number;
    };
    wrapped.name = error.name;
    wrapped.status = error.status;
    wrapped.statusCode = error.status;
    return wrapped;
  }
  return error instanceof Error ? error : new Error(String(error));
}

function getBadRequestParamStatus(error: unknown): number | null {
  if (
    error instanceof OpenAI.APIError &&
    (error.status === 400 || error.status === 422)
  ) {
    return error.status;
  }
  return null;
}

function stripUnsupportedOptionalParams<T extends object>(params: T): T {
  const {
    frequency_penalty: _fp,
    presence_penalty: _pp,
    response_format: _rf,
    seed: _seed,
    stream_options: _so,
    tool_choice: _tc,
    ...rest
  } = params as T & Record<string, unknown>;
  return rest as T;
}

export function createInstaboxLanguageModel(
  modelId: string,
  config?: {
    apiKey?: string;
    baseURL?: string;
    client?: OpenAI;
    timeoutMs?: number;
  }
): LanguageModel {
  const getClient = () =>
    config?.client ??
    createInstaboxOpenAIClient({
      apiKey: config?.apiKey,
      baseURL: config?.baseURL,
      timeoutMs: config?.timeoutMs,
    });

  return {
    doGenerate: async (options: V3CallOptions) => {
      const client = getClient();
      const baseParams = buildBaseCreateParams(modelId, options);
      const reqParams: ChatCompletionCreateParamsNonStreaming = {
        ...baseParams,
        stream: false,
      };

      let completion: ChatCompletion;
      try {
        completion = await client.chat.completions.create(reqParams, {
          signal: options.abortSignal,
        });
      } catch (error) {
        const badStatus = getBadRequestParamStatus(error);
        if (badStatus === null) {
          throw attachUpstreamStatus(error);
        }
        console.warn(
          `[instabox] retry_without_optional_params model=${modelId} status=${badStatus}`
        );
        try {
          completion = await client.chat.completions.create(
            stripUnsupportedOptionalParams(reqParams),
            { signal: options.abortSignal }
          );
        } catch (retryError) {
          throw attachUpstreamStatus(retryError);
        }
      }

      const choice = completion.choices?.[0];
      const msg = choice?.message as
        | (ChatCompletion.Choice["message"] & {
            reasoning?: string;
            reasoning_content?: string;
          })
        | undefined;
      const contentParts: Record<string, unknown>[] = [];

      const explicitReasoning =
        (typeof msg?.reasoning === "string" && msg.reasoning) ||
        (typeof msg?.reasoning_content === "string" && msg.reasoning_content) ||
        "";
      const rawText = typeof msg?.content === "string" ? msg.content : "";
      const extracted = explicitReasoning
        ? { reasoning: explicitReasoning, text: rawText }
        : extractInlineThinkTags(rawText);

      if (extracted.reasoning) {
        contentParts.push({ text: extracted.reasoning, type: "reasoning" });
      }
      if (extracted.text) {
        contentParts.push({ text: extracted.text, type: "text" });
      }
      if (Array.isArray(msg?.tool_calls)) {
        for (const tc of msg.tool_calls) {
          if (tc.type === "function") {
            contentParts.push({
              input: tc.function.arguments || "{}",
              toolCallId: tc.id,
              toolName: tc.function.name,
              type: "tool-call",
            });
          }
        }
      }

      return {
        content: contentParts,
        finishReason: mapFinishReason(choice?.finish_reason),
        response: {
          id: completion.id,
          modelId,
          timestamp: completion.created
            ? new Date(completion.created * 1000)
            : new Date(),
        },
        usage: mapUsage(completion.usage),
        warnings: [],
      };
    },

    doStream: async (options: V3CallOptions) => {
      const client = getClient();
      const baseParams = buildBaseCreateParams(modelId, options);
      const streamParams: ChatCompletionCreateParamsStreaming = {
        ...baseParams,
        stream: true,
        stream_options: { include_usage: true },
      };

      let streamResp: AsyncIterable<ChatCompletionChunk>;
      try {
        streamResp = await client.chat.completions.create(streamParams, {
          signal: options.abortSignal,
        });
      } catch (error) {
        const badStatus = getBadRequestParamStatus(error);
        if (badStatus === null) {
          throw attachUpstreamStatus(error);
        }
        console.warn(
          `[instabox] stream_retry_without_optional_params model=${modelId} status=${badStatus}`
        );
        try {
          streamResp = await client.chat.completions.create(
            stripUnsupportedOptionalParams(streamParams),
            { signal: options.abortSignal }
          );
        } catch (retryError) {
          throw attachUpstreamStatus(retryError);
        }
      }

      const stream = new ReadableStream({
        async start(controller) {
          const textId = "instabox-text-0";
          const reasoningId = "instabox-reasoning-0";
          const thinkSplitter = createThinkStreamSplitter();

          let sentMetadata = false;
          let textStarted = false;
          let reasoningStarted = false;
          let finalFinishReason: string | null | undefined;
          let finalUsage: ChatCompletionChunk["usage"] | null | undefined;

          const activeToolCalls = new Map<
            number,
            { id: string; name: string; arguments: string; ended: boolean }
          >();

          const openReasoning = () => {
            if (!reasoningStarted) {
              reasoningStarted = true;
              controller.enqueue({ id: reasoningId, type: "reasoning-start" });
            }
          };

          const closeReasoning = () => {
            if (reasoningStarted) {
              controller.enqueue({ id: reasoningId, type: "reasoning-end" });
              reasoningStarted = false;
            }
          };

          const openText = () => {
            if (!textStarted) {
              textStarted = true;
              controller.enqueue({ id: textId, type: "text-start" });
            }
          };

          const closeText = () => {
            if (textStarted) {
              controller.enqueue({ id: textId, type: "text-end" });
              textStarted = false;
            }
          };

          const flushToolCalls = () => {
            for (const tc of activeToolCalls.values()) {
              if (!tc.ended) {
                tc.ended = true;
                controller.enqueue({ id: tc.id, type: "tool-input-end" });
                controller.enqueue({
                  input: tc.arguments || "{}",
                  toolCallId: tc.id,
                  toolName: tc.name,
                  type: "tool-call",
                });
              }
            }
          };

          controller.enqueue({ type: "stream-start", warnings: [] });

          try {
            for await (const chunk of streamResp) {
              if (!sentMetadata && (chunk.id || chunk.model)) {
                sentMetadata = true;
                controller.enqueue({
                  ...(chunk.id ? { id: chunk.id } : {}),
                  modelId,
                  timestamp: chunk.created
                    ? new Date(chunk.created * 1000)
                    : new Date(),
                  type: "response-metadata",
                });
              }

              if (chunk.usage) {
                finalUsage = chunk.usage;
              }

              const choice = chunk.choices?.[0];
              if (!choice) {
                continue;
              }
              if (choice.finish_reason) {
                finalFinishReason = choice.finish_reason;
              }

              const delta = choice.delta as
                | (ChatCompletionChunk.Choice.Delta & {
                    reasoning?: string;
                    reasoning_content?: string;
                  })
                | undefined;
              if (!delta) {
                continue;
              }

              const explicitReasoning =
                (typeof delta.reasoning === "string" && delta.reasoning) ||
                (typeof delta.reasoning_content === "string" &&
                  delta.reasoning_content) ||
                "";

              if (explicitReasoning) {
                openReasoning();
                controller.enqueue({
                  delta: explicitReasoning,
                  id: reasoningId,
                  type: "reasoning-delta",
                });
              }

              if (
                typeof delta.content === "string" &&
                delta.content.length > 0
              ) {
                for (const part of thinkSplitter.push(delta.content)) {
                  if (part.kind === "reasoning") {
                    openReasoning();
                    controller.enqueue({
                      delta: part.value,
                      id: reasoningId,
                      type: "reasoning-delta",
                    });
                  } else {
                    closeReasoning();
                    openText();
                    controller.enqueue({
                      delta: part.value,
                      id: textId,
                      type: "text-delta",
                    });
                  }
                }
              }

              if (Array.isArray(delta.tool_calls)) {
                closeReasoning();
                closeText();
                for (const tc of delta.tool_calls) {
                  const idx = tc.index ?? 0;
                  let entry = activeToolCalls.get(idx);
                  if (!entry) {
                    const tcId = tc.id || `call_${idx}`;
                    const tcName = tc.function?.name || "";
                    entry = {
                      arguments: "",
                      ended: false,
                      id: tcId,
                      name: tcName,
                    };
                    activeToolCalls.set(idx, entry);
                    controller.enqueue({
                      id: tcId,
                      toolName: tcName,
                      type: "tool-input-start",
                    });
                  } else if (tc.function?.name && !entry.name) {
                    entry.name = tc.function.name;
                  }
                  const argDelta = tc.function?.arguments;
                  if (typeof argDelta === "string" && argDelta.length > 0) {
                    entry.arguments += argDelta;
                    controller.enqueue({
                      delta: argDelta,
                      id: entry.id,
                      type: "tool-input-delta",
                    });
                  }
                }
              }
            }

            for (const part of thinkSplitter.flush()) {
              if (part.kind === "reasoning") {
                openReasoning();
                controller.enqueue({
                  delta: part.value,
                  id: reasoningId,
                  type: "reasoning-delta",
                });
              } else {
                closeReasoning();
                openText();
                controller.enqueue({
                  delta: part.value,
                  id: textId,
                  type: "text-delta",
                });
              }
            }

            closeReasoning();
            closeText();
            flushToolCalls();

            controller.enqueue({
              finishReason: mapFinishReason(finalFinishReason),
              type: "finish",
              usage: finalUsage ? mapUsage(finalUsage) : emptyUsage(),
            });
            controller.close();
          } catch (error) {
            controller.enqueue({
              error: attachUpstreamStatus(error),
              type: "error",
            });
            controller.close();
          }
        },
      });

      return { stream };
    },
    modelId,
    provider: INSTABOX_FOURNISSEUR,
    specificationVersion: "v3",
    supportedUrls: {},
  } as unknown as LanguageModel;
}
