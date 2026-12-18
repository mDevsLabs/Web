"use client";

import { MayAvatar } from "@/components/may/may-avatar";
import { PillSwitcher } from "@/components/ui/pill-switcher";
import {
  AGENT_MODE_LABELS,
  AGENT_MODES,
  type AgentMode,
} from "@/lib/agent/channel";

// Sélecteur Chat | Agent | Plan | May : un seul contrôle, animé, accessible
// au clavier (flèches gauche/droite, Origine/Fin). Le rendu est délégué à la
// primitive partagée PillSwitcher ; le parent décide des blocages.
export function AgentModeSwitcher({
  className,
  lockedModes,
  mayUrgentBadge = false,
  mode,
  onModeChange,
  onBlockedAgentSelect,
  onBlockedModeSelect,
  size = "md",
}: {
  className?: string;
  lockedModes?: Partial<Record<AgentMode, boolean>>;
  mayUrgentBadge?: boolean;
  mode: AgentMode;
  onBlockedAgentSelect?: () => void;
  onBlockedModeSelect?: (mode: AgentMode) => void;
  onModeChange: (mode: AgentMode) => void;
  size?: "md" | "sm";
}) {
  return (
    <PillSwitcher
      activeId={mode}
      ariaLabel="Choisir entre Chat, Agent, Plan et May"
      className={className}
      items={AGENT_MODES.map((candidate) => ({
        badge: candidate === "may" ? mayUrgentBadge : false,
        icon:
          candidate === "may" ? (
            <MayAvatar
              alt=""
              interactive
              state={mode === "may" ? "breathing" : "idle"}
              variant="tab"
            />
          ) : undefined,
        id: candidate,
        label: AGENT_MODE_LABELS[candidate],
        locked: Boolean(lockedModes?.[candidate]),
      }))}
      layoutId="agent-mode-pill"
      onBlockedSelect={(blockedId) => {
        if (onBlockedModeSelect) {
          onBlockedModeSelect(blockedId);
          return;
        }
        onBlockedAgentSelect?.();
      }}
      onSelect={onModeChange}
      size={size}
    />
  );
}
