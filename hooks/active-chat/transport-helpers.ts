import {
  ACCOUNT_PROFILE_TOOL,
  isProfileAwaiting,
} from "@/lib/ai/tools/account-status";
import type { ChatMessage } from "@/lib/types";

export function isCodeExecutionAwaiting(output: unknown): boolean {
  if (!output || typeof output !== "object") {
    return false;
  }
  const record = output as {
    executionStatus?: unknown;
    needsClientExecution?: unknown;
  };
  return (
    record.needsClientExecution === true &&
    record.executionStatus !== "success" &&
    record.executionStatus !== "error"
  );
}

/**
 * Fonctions pures de gestion du cycle de vie des messages de chat :
 * continuation automatique après approbation/outil et nettoyage d'une bulle
 * assistant restée vide après un échec de flux.
 */
export function shouldAutoContinueChat({
  messages: currentMessages,
}: {
  messages: ChatMessage[];
}): boolean {
  const lastMessage = currentMessages.at(-1);
  if (!lastMessage) return false;

  const hasAwaitingProfileConfirmation = lastMessage.parts?.some(
    (part) =>
      (part as { type?: string }).type === `tool-${ACCOUNT_PROFILE_TOOL}` &&
      isProfileAwaiting((part as { output?: unknown }).output)
  );
  if (hasAwaitingProfileConfirmation) return false;

  const hasAwaitingCodeExecution = lastMessage.parts?.some(
    (part) =>
      (part as { type?: string }).type === "tool-codeExecution" &&
      isCodeExecutionAwaiting((part as { output?: unknown }).output)
  );
  if (hasAwaitingCodeExecution) return false;

  const hasApprovedTool = lastMessage.parts?.some(
    (part) =>
      "state" in part &&
      part.state === "approval-responded" &&
      "approval" in part &&
      (part.approval as { approved?: boolean })?.approved === true
  );
  if (hasApprovedTool) return true;

  const hasToolOutput = lastMessage.parts?.some(
    (part) =>
      "state" in part &&
      part.state === "output-available" &&
      "toolCallId" in part
  );
  return hasToolOutput ?? false;
}

export function stripEmptyTrailingAssistant(
  current: ChatMessage[]
): ChatMessage[] {
  const last = current.at(-1);
  if (last?.role !== "assistant") {
    return current;
  }
  const parts = Array.isArray(last.parts) ? last.parts : [];
  const hasVisible = parts.some(
    (part: any) =>
      (part?.type === "text" &&
        typeof part.text === "string" &&
        part.text.trim().length > 0) ||
      (part?.type === "reasoning" &&
        typeof part.text === "string" &&
        part.text.trim().length > 0) ||
      part?.type === "file" ||
      (typeof part?.type === "string" && part.type.startsWith("tool-"))
  );
  return hasVisible ? current : current.slice(0, -1);
}
