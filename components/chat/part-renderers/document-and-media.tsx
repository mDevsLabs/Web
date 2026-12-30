"use client";

import { MicIcon } from "@mdevs/icons";
import type { ReactNode } from "react";
import { unwrapAgentToolOutput } from "@/lib/agent/types";
import type { GenericToolPart, ImageToolOutputPayload } from "@/lib/types";
import { champTexte, sortieDe } from "@/lib/types";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "../../ai-elements/tool";
import { DocumentToolResult } from "../document";
import { DocumentPreview } from "../document-preview";
import {
  AgentAudioToolResult,
  AgentImageToolResult,
  ImageToolResult,
} from "../message-media";

/**
 * Rendu des parties de message liées aux documents et à la génération média
 * (images et synthèse vocale, schémas Chat et Agent).
 */
export function renderDocumentOrMediaPart({
  isReadonly,
  key,
  part,
}: {
  isReadonly: boolean;
  key: string;
  part: NonNullable<import("@/lib/types").ChatMessage["parts"]>[number];
}): ReactNode | undefined {
  const { type } = part;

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
              Votre navigateur ne supporte pas l&apos;élément audio.
            </audio>

            {champTexte(part.output, "text") && (
              <div className="text-[12px] leading-relaxed text-muted-foreground/90 italic bg-muted/30 p-2.5 rounded-xl border border-border/20">
                &quot;{champTexte(part.output, "text")}&quot;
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

  return undefined;
}
