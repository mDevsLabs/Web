"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import { BrainIcon, CpuIcon } from "@mdevs/icons";
import type { ReactNode } from "react";
import {
  ConnectorObjectCard,
  extractConnectorCards,
} from "@/components/connectors/connector-object-card";
import { unwrapAgentToolOutput } from "@/lib/agent/types";
import { mcpHashedToolLabel } from "@/lib/mcp/provider-tool-label";
import type { ChatMessage, GenericToolPart } from "@/lib/types";
import { champTexte, sortieDe } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "../../ai-elements/tool";
import { CodeExecution } from "../code-execution";
import {
  extractToolErrorMessage,
  isToolErrorPayload,
} from "../message-helpers";
import { ToolApprovalActions } from "../message-tool-approval";
import { isWeatherAtLocation, isWeatherErrorOutput, Weather } from "../weather";
import {
  type WebSearchResultItem,
  WebSearchResults,
} from "../web-search-results";

/**
 * Rendu des outils système et génériques d'un message (météo, exécution de
 * code, recherche Web, mémoire, MCP et repli générique avec approbation).
 */
export function renderSystemToolPart({
  addToolApprovalResponse,
  chatId,
  isAgent,
  isReadonly = false,
  key,
  part,
}: {
  addToolApprovalResponse: UseChatHelpers<ChatMessage>["addToolApprovalResponse"];
  chatId: string;
  isAgent: boolean;
  isReadonly?: boolean;
  key: string;
  part: NonNullable<ChatMessage["parts"]>[number];
}): ReactNode | undefined {
  const { type } = part;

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
                isAgent={isAgent}
                toolCallId={toolCallId}
              />
            )}
          </ToolContent>
        </Tool>
      </div>
    );
  }

  if (type === "tool-codeExecution") {
    const toolPart = part as unknown as GenericToolPart;
    const { toolCallId, state } = toolPart;
    const outputObj = sortieDe(part.output);
    const inputObj = sortieDe(toolPart.input);
    const codeText = champTexte(part.output, "code");
    const rawTimeout =
      typeof outputObj.timeoutMs === "number"
        ? outputObj.timeoutMs
        : typeof inputObj.timeoutMs === "number"
          ? inputObj.timeoutMs
          : undefined;

    if (state === "output-available" && part.output && codeText) {
      return (
        <div className="w-full" key={toolCallId}>
          <CodeExecution
            code={codeText}
            isAgent={isAgent}
            isReadonly={isReadonly}
            language={champTexte(part.output, "language")}
            rawOutput={outputObj as never}
            timeoutMs={rawTimeout}
            toolCallId={toolCallId}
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
          Erreur code : {String(outputObj.error)}
        </div>
      );
    }
    return (
      <Tool className="w-[min(100%,450px)]" defaultOpen={true} key={toolCallId}>
        <ToolHeader state={state} type="tool-codeExecution" />
        <ToolContent>
          {state === "input-available" && <ToolInput input={toolPart.input} />}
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
              isAgent={isAgent}
              toolCallId={toolCallId}
            />
          )}
        </ToolContent>
      </Tool>
    );
  }

  return undefined;
}
