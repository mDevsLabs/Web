import type { UseChatHelpers } from "@ai-sdk/react";
import type { Dispatch, SetStateAction } from "react";
import type { VisibilityType } from "@/components/chat/visibility-selector";
import type { ToolId } from "@/lib/ai/tools/config";
import type { PendingCommand } from "@/lib/commands/exec";
import type { Agent, Skill, Vote } from "@/lib/db/schema";
import type { ChatMessage } from "@/lib/types";

export type PendingProject = {
  id: string;
  name: string;
  color?: string;
  icon?: string;
} | null;

export type ActiveChatContextValue = {
  chatId: string;
  currentChatTitle?: string;
  messages: ChatMessage[];
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  sendMessage: UseChatHelpers<ChatMessage>["sendMessage"];
  status: UseChatHelpers<ChatMessage>["status"];
  stop: UseChatHelpers<ChatMessage>["stop"];
  regenerate: UseChatHelpers<ChatMessage>["regenerate"];
  // Régénération « truncate » (issue #46) : la suppression des messages de
  // queue est différée côté serveur et n'a lieu qu'après la nouvelle réponse ;
  // l'écran est restauré si la génération échoue.
  regenerateTruncated: (params: {
    removedMessages: ChatMessage[];
    targetMessageId: string;
    variant?: "default" | "shorter" | "longer";
  }) => void;
  addToolApprovalResponse: UseChatHelpers<ChatMessage>["addToolApprovalResponse"];
  addToolOutput: UseChatHelpers<ChatMessage>["addToolOutput"];
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  visibilityType: VisibilityType;
  isReadonly: boolean;
  isLocked: boolean;
  isSecure: boolean;
  isOwner: boolean;
  refreshChat: () => void;
  isLoading: boolean;
  votes: Vote[] | undefined;
  currentModelId: string;
  setCurrentModelId: (id: string) => void;
  activeAgent: Agent | null;
  setActiveAgent: (agent: Agent | null) => void;
  clearActiveAgent: () => void;
  // Deprecated alias for backward compat (maps to activeAgent)
  currentModeId: string | null;
  setCurrentModeId: (id: string | null) => void;
  pendingProject: PendingProject;
  setPendingProject: (p: PendingProject) => void;
  clearPendingProject: () => void;
  activeSkill: Skill | null;
  setActiveSkill: (skill: Skill | null) => void;
  clearActiveSkill: () => void;
  pendingTools: ToolId[];
  setPendingTools: (tools: ToolId[]) => void;
  togglePendingTool: (tool: ToolId) => void;
  clearPendingTools: () => void;
  skillParamValues: Record<string, string> | null;
  setSkillParamValues: (values: Record<string, string> | null) => void;
  clearSkillParamValues: () => void;
  pendingCommand: PendingCommand;
  setPendingCommand: (command: PendingCommand) => void;
  clearPendingCommand: () => void;
  resetChat: () => void;
  // Compteur de « nouvelle conversation ». `resetChat` ne fait que vider l'état
  // Chat ; ce compteur est le signal que l'écran Agent doit écouter pour vider,
  // lui, le sien — l'AgentStreamProvider est monté plus bas, dans SidebarInset,
  // et n'englobe donc pas le sidebar qui déclenche le reset.
  resetEpoch: number;
  showCreditCardAlert: boolean;
  setShowCreditCardAlert: Dispatch<SetStateAction<boolean>>;
  chatError: {
    code?: string;
    isQuotaOrLimit: boolean;
    message: string;
  } | null;
  clearChatError: () => void;
  isGhostMode: boolean;
  setIsGhostMode: Dispatch<SetStateAction<boolean>>;
  toggleGhostMode: () => void;
};

export function extractChatId(pathname: string): string | null {
  const match = pathname.match(/\/chat\/([^/]+)/);
  return match ? match[1] : null;
}
