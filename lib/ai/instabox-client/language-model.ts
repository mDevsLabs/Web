import "server-only";
import type { LanguageModel } from "ai";
import OpenAI from "openai";
import type {
  ChatCompletion,
  ChatCompletionChunk,
  ChatCompletionCreateParamsNonStreaming,
  ChatCompletionCreateParamsStreaming,
} from "openai/resources/chat/completions";
import { INSTABOX_FOURNISSEUR } from "@/lib/ai/instabox-access";
import { injectMaiIdentityPrompt } from "@/lib/ai/mai-identity";
import { createInstaboxOpenAIClient } from "./config";
import {
  buildOpenAIToolChoice,
  buildOpenAITools,
  convertPromptToOpenAIMessages,
  emptyUsage,
  mapFinishReason,
  mapUsage,
} from "./prompt-mapper";
import {
  createThinkStreamSplitter,
  extractInlineThinkTags,
} from "./think-splitter";
import type { V3CallOptions } from "./types";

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
