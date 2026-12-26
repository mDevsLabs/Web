"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import { BrainIcon, CpuIcon, MicIcon } from "@mdevs/icons";
import {
  AgentUserInputCard,
  type AgentUserInputSubmit,
} from "@/components/agent/agent-user-input-card";
import { RetryDropdown } from "@/components/common/retry-dropdown";
import {
  ConnectorObjectCard,
  extractConnectorCards,
} from "@/components/connectors/connector-object-card";
import { DeepResearchChatCard } from "@/components/research/deep-research-chat-card";
import { unwrapAgentToolOutput } from "@/lib/agent/types";
import {
  formatUserFacingAiError,
  MAI_SERVER_DIFFICULTIES_MESSAGE,
} from "@/lib/ai/server-error-message";
import { isToolMessagePart } from "@/lib/ai/tools/display";
import { mcpHashedToolLabel } from "@/lib/mcp/provider-tool-label";
import type {
  ChatMessage,
  GenericToolPart,
  ImageToolOutputPayload,
} from "@/lib/types";
import { champTexte, sortieDe } from "@/lib/types";
import { cn, sanitizeText } from "@/lib/utils";
import { MessageContent, MessageResponse } from "../ai-elements/message";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "../ai-elements/tool";
import { AccountProfileCard } from "./account-profile-card";
import { AccountUsageCard } from "./account-usage-card";
import { AskUserCard } from "./ask-user-card";
import { CalendarReminderCard } from "./calendar-reminder-card";
import { CodeExecution } from "./code-execution";
import { DiagramCard } from "./diagram-card";
import { DocumentToolResult } from "./document";
import { DocumentParserCard } from "./document-parser-card";
import { DocumentPreview } from "./document-preview";
import {
  extractToolErrorMessage,
  HighlightedText,
  isToolErrorPayload,
  stripPlanSourceTags,
} from "./message-helpers";
import {
  AgentAudioToolResult,
  AgentImageToolResult,
  ImageToolResult,
} from "./message-media";
import { MessageReasoning } from "./message-reasoning";
import { ToolApprovalActions } from "./message-tool-approval";
import { MusicToolCard } from "./music-tool-card";
import { PodcastCard } from "./podcast-card";
import { ProfilePictureCard } from "./profile-picture-card";
import { QuizCard } from "./quiz-card";
import { isWeatherAtLocation, isWeatherErrorOutput, Weather } from "./weather";
import { WebCaptureCard } from "./web-capture-card";
import {
  type WebSearchResultItem,
  WebSearchResults,
} from "./web-search-results";

export type MergedReasoningState = {
  isStreaming: boolean;
  rendered: boolean;
  text: string;
};

export type MessagePartItemProps = {
  chatId: string;
  part: NonNullable<ChatMessage["parts"]>[number];
  index: number;
  message: ChatMessage;
  messageParts: NonNullable<ChatMessage["parts"]>;
  isLoading: boolean;
  isReadonly: boolean;
  hasAnyContent: boolean;
  mergedReasoning: MergedReasoningState;
  searchQuery?: string;
  isCurrentMatch?: boolean;
  addToolApprovalResponse: UseChatHelpers<ChatMessage>["addToolApprovalResponse"];
  regenerate: UseChatHelpers<ChatMessage>["regenerate"];
  submitUserInputAnswer?: AgentUserInputSubmit;
};

export function renderMessagePart({
  chatId,
  part,
  index,
  message,
  messageParts,
  isLoading,
  isReadonly,
  hasAnyContent,
  mergedReasoning,
  searchQuery,
  isCurrentMatch,
  addToolApprovalResponse,
  regenerate,
  submitUserInputAnswer,
}: MessagePartItemProps) {
  const { type } = part;
  const key = `message-${message.id}-part-${index}`;

  if (type === "reasoning") {
    if (!mergedReasoning.rendered && mergedReasoning.text) {
      mergedReasoning.rendered = true;
      // Le raisonnement n'est plus en streaming dès que du texte ou un outil a commencé à être émis
      const hasStartedGeneratingAnswer = messageParts.some(
        (p) =>
          (p.type === "text" && p.text?.trim().length > 0) ||
          isToolMessagePart(p)
      );
      const isReasoningStreaming = Boolean(
        isLoading &&
          !hasStartedGeneratingAnswer &&
          (mergedReasoning.isStreaming || !hasAnyContent)
      );

      return (
        <MessageReasoning
          isLoading={isReasoningStreaming}
          key={key}
          reasoning={mergedReasoning.text}
        />
      );
    }
    return null;
  }

  if (type === "text") {
    const hasSearch = !!searchQuery?.trim();
    const rawText = typeof part.text === "string" ? part.text : "";
    const displayText =
      message.role === "user" ? stripPlanSourceTags(rawText) : rawText;
    return (
      <MessageContent
        className={cn("text-[14px] sm:text-[13px] leading-[1.65]", {
          "w-fit max-w-[85%] sm:max-w-[min(80%,56ch)] overflow-hidden break-words rounded-2xl rounded-br-lg border border-border/60 bg-secondary/85 backdrop-blur-md px-3.5 py-2 sm:py-2 shadow-[inset_0_1px_0_var(--md-highlight),var(--md-shadow)]":
            message.role === "user",
        })}
        data-testid="message-content"
        key={key}
      >
        {hasSearch ? (
          <div className={cn(isCurrentMatch && "ring-1 ring-warning rounded")}>
            <HighlightedText
              isCurrent={isCurrentMatch}
              query={searchQuery}
              text={displayText}
            />
          </div>
        ) : (
          <MessageResponse>{sanitizeText(displayText)}</MessageResponse>
        )}
      </MessageContent>
    );
  }

  if ((type as string) === "error") {
    const errorText = formatUserFacingAiError(
      (part as { errorText?: string }).errorText ||
        MAI_SERVER_DIFFICULTIES_MESSAGE
    );
    return (
      <div
        className="flex items-start justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-[13px] text-destructive"
        key={key}
      >
        <span className="min-w-0 break-words">{errorText}</span>
        {!isReadonly && (
          <RetryDropdown
            align="end"
            label="Réessayer"
            onSelect={(variant) =>
              regenerate(
                variant === "default"
                  ? undefined
                  : { body: { regenerateVariant: variant } }
              )
            }
            variant="link"
          />
        )}
      </div>
    );
  }

  if (type === "tool-getWeather") {
    const { toolCallId, state } = part;
    const approvalId = (part as { approval?: { id: string } }).approval?.id;
    const isDenied =
      state === "output-denied" ||
      (state === "approval-responded" &&
        (part as { approval?: { approved?: boolean } }).approval?.approved ===
          false);
    const widthClass = "w-[min(100%,450px)]";

    if (state === "output-available") {
      // Le plugin peut renvoyer une erreur structurée (ville introuvable,
      // service indisponible): on l'affiche au lieu de dérouler une carte
      // météo sur des données incomplètes.
      if (isWeatherErrorOutput(part.output)) {
        return (
          <div className={widthClass} key={toolCallId}>
            <Tool className="w-full" defaultOpen={true}>
              <ToolHeader state="output-error" type="tool-getWeather" />
              <ToolContent>
                <div className="px-4 py-3 text-destructive text-sm bg-destructive/10 rounded-md">
                  {part.output.error}
                </div>
              </ToolContent>
            </Tool>
          </div>
        );
      }
      if (isWeatherAtLocation(part.output)) {
        return (
          <div className={widthClass} key={toolCallId}>
            <Weather weatherAtLocation={part.output} />
          </div>
        );
      }
      return null;
    }

    if (isDenied) {
      return (
        <div className={widthClass} key={toolCallId}>
          <Tool className="w-full" defaultOpen={true}>
            <ToolHeader state="output-denied" type="tool-getWeather" />
            <ToolContent>
              <div className="px-4 py-3 text-muted-foreground text-sm">
                La recherche météo a été refusée.
              </div>
            </ToolContent>
          </Tool>
        </div>
      );
    }

    if (state === "approval-responded") {
      return (
        <div className={widthClass} key={toolCallId}>
          <Tool className="w-full" defaultOpen={true}>
            <ToolHeader state={state} type="tool-getWeather" />
            <ToolContent>
              <ToolInput input={part.input} />
            </ToolContent>
          </Tool>
        </div>
      );
    }

    return (
      <div className={widthClass} key={toolCallId}>
        <Tool className="w-full" defaultOpen={true}>
          <ToolHeader state={state} type="tool-getWeather" />
          <ToolContent>
            {(state === "input-available" ||
              state === "approval-requested") && (
              <ToolInput input={part.input} />
            )}
            {state === "approval-requested" && approvalId && (
              <ToolApprovalActions
                addToolApprovalResponse={addToolApprovalResponse}
                approvalId={approvalId}
                chatId={chatId}
                isAgent={Boolean(submitUserInputAnswer)}
                toolCallId={toolCallId}
              />
            )}
          </ToolContent>
        </Tool>
      </div>
    );
  }

  if (type === "tool-createDocument") {
    const { toolCallId } = part;

    if (part.output && "error" in part.output) {
      return (
        <div
          className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
          key={toolCallId}
        >
          Erreur lors de la création du document: {String(part.output.error)}
        </div>
      );
    }

    return (
      <DocumentPreview
        isReadonly={isReadonly}
        key={toolCallId}
        result={part.output}
      />
    );
  }

  if (type === "tool-updateDocument") {
    const { toolCallId } = part;

    if (part.output && "error" in part.output) {
      return (
        <div
          className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
          key={toolCallId}
        >
          Erreur lors de la mise à jour du document: {String(part.output.error)}
        </div>
      );
    }

    return (
      <div className="relative" key={toolCallId}>
        <DocumentPreview
          args={{ ...part.output, isUpdate: true }}
          isReadonly={isReadonly}
          result={part.output}
        />
      </div>
    );
  }

  if (type === "tool-editDocument") {
    const { toolCallId, state } = part as unknown as GenericToolPart;

    if (state === "output-available" && part.output && "error" in part.output) {
      return (
        <div
          className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
          key={toolCallId}
        >
          Erreur lors de la modification du document:{" "}
          {String(part.output.error)}
        </div>
      );
    }

    if (state === "output-available" && part.output) {
      return (
        <div className="relative" key={toolCallId}>
          <DocumentPreview
            args={{ ...part.output, isUpdate: true }}
            isReadonly={isReadonly}
            result={part.output}
          />
        </div>
      );
    }

    // Streaming / input states
    const isEditError =
      state === "output-error" ||
      (state === "output-available" &&
        Boolean(part.output && "error" in part.output));
    const editHeaderState = isEditError ? "output-error" : state;
    return (
      <Tool className="w-[min(100%,450px)]" defaultOpen={true} key={toolCallId}>
        <ToolHeader state={editHeaderState} type="tool-editDocument" />
        <ToolContent>
          {state === "input-available" && <ToolInput input={part.input} />}
          {isEditError && (
            <ToolOutput
              errorText={
                part.output && "error" in part.output
                  ? String((part.output as { error?: unknown }).error)
                  : "Erreur lors de la modification du document."
              }
              output={undefined}
            />
          )}
          {state === "output-available" &&
            part.output &&
            !("error" in part.output) && (
              <ToolOutput
                errorText={undefined}
                output={
                  <DocumentToolResult
                    isReadonly={isReadonly}
                    result={part.output}
                    type="update"
                  />
                }
              />
            )}
        </ToolContent>
      </Tool>
    );
  }

  if (type === "tool-requestSuggestions") {
    const { toolCallId, state } = part;
    const isReqError =
      state === "output-error" ||
      (state === "output-available" &&
        Boolean(part.output && "error" in part.output));
    const reqHeaderState = isReqError ? "output-error" : state;

    return (
      <Tool className="w-[min(100%,450px)]" defaultOpen={true} key={toolCallId}>
        <ToolHeader state={reqHeaderState} type="tool-requestSuggestions" />
        <ToolContent>
          {state === "input-available" && <ToolInput input={part.input} />}
          {state === "output-available" && (
            <ToolOutput
              errorText={
                isReqError && part.output && "error" in part.output
                  ? String((part.output as { error?: unknown }).error)
                  : undefined
              }
              output={
                isReqError ? undefined : (
                  <DocumentToolResult
                    isReadonly={isReadonly}
                    result={part.output as never}
                    type="request-suggestions"
                  />
                )
              }
            />
          )}
          {state === "output-error" && (
            <ToolOutput
              errorText="Erreur lors de la récupération des suggestions."
              output={undefined}
            />
          )}
        </ToolContent>
      </Tool>
    );
  }

  if ((type as string) === "tool-generate_image") {
    const toolPart = part as unknown as GenericToolPart;
    const { toolCallId, state } = toolPart;
    const output = sortieDe(unwrapAgentToolOutput(toolPart.output));
    if (
      state === "output-available" &&
      output &&
      !output.error &&
      output.image_url
    ) {
      return (
        <AgentImageToolResult
          key={toolCallId ?? key}
          output={output as ImageToolOutputPayload}
          toolCallId={toolCallId ?? key}
        />
      );
    }
    const isError = state === "output-error" || Boolean(output?.error);
    const headerState = isError ? "output-error" : state;
    return (
      <Tool
        className="w-[min(100%,450px)]"
        defaultOpen={true}
        key={toolCallId ?? key}
      >
        <ToolHeader state={headerState} type={type as never} />
        <ToolContent>
          {(headerState === "input-available" ||
            headerState === "input-streaming" ||
            headerState === "approval-requested") && (
            <ToolInput input={toolPart.input} />
          )}
          {isError && (
            <ToolOutput
              errorText={
                toolPart.errorText ||
                (output?.error
                  ? String(output.error)
                  : "Erreur lors de la génération d'image.")
              }
              output={undefined}
            />
          )}
        </ToolContent>
      </Tool>
    );
  }

  if ((type as string) === "tool-generate_audio") {
    const toolPart = part as unknown as GenericToolPart;
    const { toolCallId, state } = toolPart;
    const output = sortieDe(unwrapAgentToolOutput(toolPart.output));
    if (
      state === "output-available" &&
      output &&
      !output.error &&
      output.audio_url
    ) {
      return (
        <AgentAudioToolResult
          key={toolCallId ?? key}
          output={
            output as {
              audio_url?: string;
              error?: string;
              model?: string;
              text?: string;
              voice?: string;
            }
          }
        />
      );
    }
    const isError = state === "output-error" || Boolean(output?.error);
    const headerState = isError ? "output-error" : state;
    return (
      <Tool
        className="w-[min(100%,450px)]"
        defaultOpen={true}
        key={toolCallId ?? key}
      >
        <ToolHeader state={headerState} type={type as never} />
        <ToolContent>
          {(headerState === "input-available" ||
            headerState === "input-streaming" ||
            headerState === "approval-requested") && (
            <ToolInput input={toolPart.input} />
          )}
          {isError && (
            <ToolOutput
              errorText={
                toolPart.errorText ||
                (output?.error
                  ? String(output.error)
                  : "Erreur lors de la synthèse vocale.")
              }
              output={undefined}
            />
          )}
        </ToolContent>
      </Tool>
    );
  }

  if (type === "tool-imageGenerate") {
    const { toolCallId, state } = part as unknown as GenericToolPart;
    if (state === "output-available" && part.output) {
      if ("error" in part.output) {
        return (
          <div
            className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            key={toolCallId}
          >
            Erreur génération image: {String(part.output.error)}
          </div>
        );
      }
      if (champTexte(part.output, "image_url")) {
        return (
          <ImageToolResult
            key={toolCallId}
            output={part.output as ImageToolOutputPayload}
            toolCallId={toolCallId}
          />
        );
      }
    }
    return (
      <Tool
        className="w-[min(100%,450px)]"
        defaultOpen={true}
        key={(part as unknown as GenericToolPart).toolCallId}
      >
        <ToolHeader state={state} type="tool-imageGenerate" />
        <ToolContent>
          {state === "input-available" && (
            <ToolInput input={(part as unknown as GenericToolPart).input} />
          )}
        </ToolContent>
      </Tool>
    );
  }

  if (type === "tool-audioGenerate") {
    const { toolCallId, state } = part as unknown as GenericToolPart;
    if (state === "output-available" && part.output) {
      if ("error" in part.output) {
        return (
          <div
            className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            key={toolCallId}
          >
            Erreur synthèse vocale: {String(part.output.error)}
          </div>
        );
      }
      const audioUrl = champTexte(part.output, "audio_url");
      if (audioUrl) {
        return (
          <div
            className="w-[min(100%,480px)] rounded-2xl border border-border/60 bg-card/90 p-4 shadow-sm backdrop-blur-xs flex flex-col gap-3"
            key={toolCallId}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground ring-1 ring-border/60">
                  <MicIcon className="size-4" />
                </span>
                <span className="font-semibold text-[13px] text-foreground">
                  Synthèse vocale mAI
                </span>
              </div>
              {champTexte(part.output, "voice") && (
                <span className="text-[11px] font-medium bg-muted/60 text-muted-foreground px-2 py-0.5 rounded-full border border-border/30">
                  Voix:{" "}
                  {champTexte(part.output, "voice")
                    .replace("flux-", "")
                    .replace("-en", "")}
                </span>
              )}
            </div>

            <audio
              className="w-full h-10 rounded-lg focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
              controls
              src={audioUrl}
            >
              Votre navigateur ne supporte pas l'élément audio.
            </audio>

            {champTexte(part.output, "text") && (
              <div className="text-[12px] leading-relaxed text-muted-foreground/90 italic bg-muted/30 p-2.5 rounded-xl border border-border/20">
                "{champTexte(part.output, "text")}"
              </div>
            )}
          </div>
        );
      }
    }
    return (
      <Tool
        className="w-[min(100%,450px)]"
        defaultOpen={true}
        key={(part as unknown as GenericToolPart).toolCallId}
      >
        <ToolHeader state={state} type="tool-audioGenerate" />
        <ToolContent>
          {state === "input-available" && (
            <ToolInput input={(part as unknown as GenericToolPart).input} />
          )}
        </ToolContent>
      </Tool>
    );
  }

  if (type === "tool-codeExecution") {
    const { toolCallId, state } = part as unknown as GenericToolPart;
    if (
      state === "output-available" &&
      part.output &&
      !("error" in part.output) &&
      champTexte(part.output, "code")
    ) {
      return (
        <div className="w-full" key={toolCallId}>
          <CodeExecution
            code={champTexte(part.output, "code")}
            language={champTexte(part.output, "language")}
          />
        </div>
      );
    }
    if (state === "output-available" && part.output && "error" in part.output) {
      return (
        <div
          className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
          key={toolCallId}
        >
          Erreur code: {String(sortieDe(part.output).error)}
        </div>
      );
    }
    return (
      <Tool
        className="w-[min(100%,450px)]"
        defaultOpen={true}
        key={(part as unknown as GenericToolPart).toolCallId}
      >
        <ToolHeader state={state} type="tool-codeExecution" />
        <ToolContent>
          {state === "input-available" && (
            <ToolInput input={(part as unknown as GenericToolPart).input} />
          )}
        </ToolContent>
      </Tool>
    );
  }

  if (type === "tool-webSearch") {
    const { toolCallId, state } = part;
    const output = unwrapAgentToolOutput(part.output);

    if (state === "output-available" && output) {
      if (typeof output === "object" && output !== null && "error" in output) {
        return (
          <div
            className="rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 text-sm text-destructive"
            key={toolCallId}
          >
            Recherche Web: {String((output as { error: unknown }).error)}
          </div>
        );
      }
      const result = output as {
        query?: string;
        results?: WebSearchResultItem[];
      };
      return (
        <WebSearchResults
          key={toolCallId}
          query={result.query}
          results={result.results || []}
        />
      );
    }

    return (
      <div className="w-[min(100%,450px)]" key={toolCallId}>
        <Tool className="w-full" defaultOpen={true}>
          <ToolHeader state={state} type="tool-webSearch" />
          <ToolContent>
            {(state === "input-available" || state === "input-streaming") && (
              <ToolInput input={part.input} />
            )}
          </ToolContent>
        </Tool>
      </div>
    );
  }

  if (type === "tool-memory") {
    const toolPart = part as unknown as GenericToolPart;
    const { state, toolCallId, input } = toolPart;
    const output = sortieDe(unwrapAgentToolOutput(toolPart.output));
    const entree = sortieDe(input);
    const memoire = sortieDe(output.memory);
    const action =
      champTexte(entree, "action") || champTexte(output, "action") || "add";
    const isAvailable = state === "output-available";
    const isError = state === "output-error" || (output && "error" in output);

    return (
      <div
        className="w-[min(100%,480px)] overflow-hidden rounded-2xl border border-border/70 bg-card shadow-xs backdrop-blur-xs transition"
        key={toolCallId || key}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border/50 bg-muted/35 px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground ring-1 ring-border/60">
              <BrainIcon className="size-4" />
            </span>
            <span className="font-semibold text-[13px] text-foreground">
              {action === "add"
                ? " Mémorisation utilisateur"
                : action === "delete"
                  ? " Oubli de mémoire"
                  : " Consultation de la mémoire"}
            </span>
          </div>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[10.5px] font-semibold",
              isError
                ? "bg-destructive/15 text-destructive"
                : isAvailable
                  ? "bg-success/15 text-success"
                  : "bg-info/15 text-info animate-pulse"
            )}
          >
            {isError ? "Erreur" : isAvailable ? "Enregistré" : "En cours..."}
          </span>
        </div>
        <div className="p-3 text-[12.5px] space-y-1.5">
          {action === "add" && (
            <p className="text-foreground italic bg-muted/40 p-2.5 rounded-xl border border-border/40">
              «{" "}
              {champTexte(entree, "content") ||
                champTexte(memoire, "content") ||
                "Enregistrement d'une information..."}{" "}
              »
            </p>
          )}
          {action === "delete" && (
            <p className="text-muted-foreground">
              {isAvailable
                ? "L'information a été retirée de votre mémoire avec succès."
                : "Suppression de l'entrée en mémoire..."}
            </p>
          )}
          {(action === "list" || action === "search") && (
            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground font-medium">
                {output?.count === undefined
                  ? "Recherche dans la mémoire..."
                  : `${output.count} information(s) trouvée(s):`}
              </span>
              {Array.isArray(output.memories) && output.memories.length > 0 && (
                <ul className="divide-y divide-border/30 rounded-lg border border-border/40 bg-muted/20 max-h-36 overflow-y-auto">
                  {output.memories.map(
                    (entreeMemoire: unknown, idx: number) => {
                      const m = sortieDe(entreeMemoire);
                      const id =
                        typeof m.id === "string" || typeof m.id === "number"
                          ? m.id
                          : idx;
                      return (
                        <li
                          className="p-2 text-[12px] text-foreground"
                          key={id}
                        >
                          • {champTexte(m, "content")}
                        </li>
                      );
                    }
                  )}
                </ul>
              )}
            </div>
          )}
          {isError && (
            <div className="text-destructive text-xs mt-1">
              {String(
                output?.error ||
                  "Une erreur est survenue lors de l'opération de mémoire."
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (
    type.startsWith("tool-mcp_") ||
    (type === "dynamic-tool" &&
      (part as unknown as GenericToolPart).toolName?.startsWith("mcp_"))
  ) {
    const toolPart = part as unknown as GenericToolPart;
    const { state, toolCallId, input } = toolPart;
    const output = unwrapAgentToolOutput(toolPart.output) as {
      error?: unknown;
    } | null;
    const rawId = String(toolPart.toolName || type).replace(/^tool-/, "");
    const hashed = mcpHashedToolLabel(rawId);
    const rawName = rawId.replace(/^mcp_/, "");
    const nameParts = rawName.split("_");
    const serverName = hashed
      ? hashed.serverLabel
      : nameParts.length > 1
        ? nameParts[0].toUpperCase()
        : "MCP";
    const methodName = hashed
      ? hashed.methodLabel
      : nameParts.length > 1
        ? nameParts.slice(1).join("_")
        : rawName;
    const isAvailable = state === "output-available";
    const isError = state === "output-error" || (output && "error" in output);

    return (
      <div
        className="w-[min(100%,480px)] overflow-hidden rounded-2xl border border-border/70 bg-card shadow-xs backdrop-blur-xs transition"
        key={toolCallId || key}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border/50 bg-muted/35 px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground ring-1 ring-border/60">
              <CpuIcon className="size-4" />
            </span>
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-[10.5px] bg-muted text-foreground border border-border/50 px-1.5 py-0.5 rounded uppercase tracking-wider">
                {serverName}
              </span>
              <span className="font-semibold text-[13px] text-foreground">
                {methodName}
              </span>
            </div>
          </div>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[10.5px] font-semibold",
              isError
                ? "bg-destructive/15 text-destructive"
                : isAvailable
                  ? "bg-success/15 text-success"
                  : "bg-info/15 text-info animate-pulse"
            )}
          >
            {isError ? "Erreur" : isAvailable ? "Terminé" : "Exécution..."}
          </span>
        </div>
        <div className="p-3 text-xs space-y-2">
          {input !== undefined && Object.keys(sortieDe(input)).length > 0 ? (
            <div>
              <span className="text-[10.5px] font-semibold text-muted-foreground uppercase tracking-wide">
                Paramètres
              </span>
              <div className="mt-1 rounded-lg bg-muted/40 p-2 overflow-x-auto max-h-28 text-[11.5px] font-mono border border-border/30">
                {JSON.stringify(input, null, 2)}
              </div>
            </div>
          ) : null}
          {isAvailable && output && (
            <div>
              <span className="text-[10.5px] font-semibold text-muted-foreground uppercase tracking-wide">
                Résultat
              </span>
              <div className="mt-1 rounded-lg bg-muted/40 p-2 overflow-x-auto max-h-40 text-[11.5px] font-mono border border-border/30">
                {typeof output === "string"
                  ? output
                  : JSON.stringify(output, null, 2)}
              </div>
            </div>
          )}
          {isError && (
            <div className="rounded-lg bg-destructive/10 border border-destructive/25 p-2 text-destructive text-xs">
              {String(
                output?.error ?? "Erreur lors de l'exécution de l'outil MCP."
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (type === "tool-askUser") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <AskUserCard
        args={(toolPart.input ?? toolPart.args) as never}
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
        toolCallId={toolPart.toolCallId}
      />
    );
  }

  // Clarification Agent: identifiant d'outil snake_case du registre Agent.
  // La carte enregistre la réponse côté serveur (jamais localement) et
  // s'appuie sur la sortie persistée de l'outil: la question reste posée
  // après un refresh, jusqu'à ce qu'une réponse soit enregistrée.
  // Les identifiants d'outils Agent viennent du registre serveur: le type
  // union du Chat ne peut pas les énumérer (même convention que "error").
  if ((type as string) === "tool-ask_user") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <AgentUserInputCard
        input={(toolPart.input ?? toolPart.args) as never}
        key={toolPart.toolCallId ?? key}
        onSubmit={submitUserInputAnswer}
        output={toolPart.output as never}
        toolCallId={toolPart.toolCallId}
      />
    );
  }

  if (type === "tool-updateAccountProfile") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <AccountProfileCard
        args={(toolPart.input ?? toolPart.args) as never}
        isReadonly={isReadonly}
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
        toolCallId={toolPart.toolCallId}
      />
    );
  }

  if (type === "tool-updateProfilePicture") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <ProfilePictureCard
        args={(toolPart.input ?? toolPart.args) as never}
        isReadonly={isReadonly}
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
        toolCallId={toolPart.toolCallId}
      />
    );
  }

  if (type === "tool-getAccountUsage") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <AccountUsageCard
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "tool-quizzly") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <QuizCard
        args={(toolPart.input ?? toolPart.args) as never}
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
      />
    );
  }

  if (type === "tool-generateDiagram") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <DiagramCard
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "tool-audioPodcast") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <PodcastCard
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "tool-webCapture") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <WebCaptureCard
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "tool-documentParser") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <DocumentParserCard
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "tool-calendarReminder") {
    const toolPart = part as unknown as GenericToolPart;
    return (
      <CalendarReminderCard
        key={toolPart.toolCallId ?? key}
        output={toolPart.output as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "tool-maiMusic") {
    const toolPart = part as unknown as GenericToolPart;
    const unwrapped = unwrapAgentToolOutput(toolPart.output);
    return (
      <MusicToolCard
        key={toolPart.toolCallId ?? key}
        output={unwrapped as never}
        state={toolPart.state}
      />
    );
  }

  if (type === "data-deep-research") {
    const rawData = (part as { data?: unknown }).data as
      | { jobId?: unknown; query?: unknown }
      | undefined;
    const jobId = typeof rawData?.jobId === "string" ? rawData.jobId : "";
    if (!jobId) {
      return null;
    }
    const initialQuery =
      typeof rawData?.query === "string" ? rawData.query : undefined;
    return (
      <DeepResearchChatCard
        initialQuery={initialQuery}
        jobId={jobId}
        key={`dr-${jobId}-${index}`}
      />
    );
  }

  if (type.startsWith("tool-") || type === "dynamic-tool") {
    const toolPart = part as unknown as GenericToolPart;
    const { state: originalState, toolCallId } = toolPart;
    const approvalId = toolPart.approval?.id || toolCallId;
    const unwrappedOutput = unwrapAgentToolOutput(toolPart.output);
    const connectorCards = extractConnectorCards(unwrappedOutput);
    const hasErrorOutput =
      originalState === "output-available" &&
      isToolErrorPayload(unwrappedOutput);
    const effectiveState = hasErrorOutput ? "output-error" : originalState;
    const effectiveErrorText =
      toolPart.errorText ||
      (hasErrorOutput ? extractToolErrorMessage(unwrappedOutput) : undefined);

    return (
      <Tool className="w-[min(100%,450px)]" defaultOpen key={toolCallId ?? key}>
        {type === "dynamic-tool" ? (
          <ToolHeader
            state={effectiveState}
            toolName={toolPart.toolName ?? "Outil MCP"}
            type={type}
          />
        ) : (
          <ToolHeader state={effectiveState} type={type as never} />
        )}
        <ToolContent>
          {(effectiveState === "input-available" ||
            effectiveState === "input-streaming" ||
            effectiveState === "approval-requested") && (
            <ToolInput input={toolPart.input} />
          )}
          {effectiveState === "output-available" &&
            (connectorCards.length > 0 ? (
              <div className="space-y-2 p-2">
                {connectorCards.slice(0, 6).map((card, cardIdx) => (
                  <ConnectorObjectCard
                    data={card}
                    key={`${card.provider}-${card.kind}-${card.url ?? cardIdx}`}
                  />
                ))}
              </div>
            ) : (
              <ToolOutput errorText={undefined} output={unwrappedOutput} />
            ))}

          {effectiveState === "output-error" && (
            <ToolOutput
              errorText={effectiveErrorText}
              output={unwrappedOutput}
            />
          )}
          {effectiveState === "approval-requested" && approvalId && (
            <ToolApprovalActions
              addToolApprovalResponse={addToolApprovalResponse}
              approvalId={approvalId}
              chatId={chatId}
              isAgent={Boolean(submitUserInputAnswer)}
              toolCallId={toolCallId}
            />
          )}
        </ToolContent>
      </Tool>
    );
  }

  return null;
}
