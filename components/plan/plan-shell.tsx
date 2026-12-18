"use client";

import { AgentShell } from "@/components/agent/agent-shell";
import type { AgentMode } from "@/lib/agent/channel";

/**
 * Interface du mode Plan : duplication de l'expérience Agent en lecture seule,
 * avec l'option Tâches activée de base et non désactivable.
 */
export function PlanShell({
  onBlockedAgentSelect,
}: {
  onBlockedAgentSelect?: () => void;
  onModeChange?: (next: AgentMode) => void;
}) {
  return <AgentShell mode="plan" onBlockedAgentSelect={onBlockedAgentSelect} />;
}
