"use client";

import type { ComponentProps } from "react";
import { AgentHome } from "@/components/agent/agent-home";
import { HomeModeSwitcher } from "@/components/chat/home-mode-switcher";
import { resolveChatExperience } from "@/lib/agent/mode-gate";

type BaseHomeProps = Omit<
  ComponentProps<typeof AgentHome>,
  "executionTargetLocked" | "modeSwitcher"
>;

export function AgentHomeSlot({
  flagsTier,
  homeProps,
  isDesktop,
  isNewChat,
  isSettingsFree,
  isSettingsTierLoaded,
  onBlockedAgentSelect,
  onNavigateHome,
  onRequestPreserveDraft,
  onSetMode,
}: {
  flagsTier: "free" | "plus" | "pro" | "max" | null | undefined;
  homeProps: BaseHomeProps;
  isDesktop: boolean;
  isNewChat: boolean;
  isSettingsFree: boolean;
  isSettingsTierLoaded: boolean;
  onBlockedAgentSelect?: () => void;
  onNavigateHome: () => void;
  onRequestPreserveDraft: () => void;
  onSetMode: ComponentProps<typeof HomeModeSwitcher>["onModeChange"];
}) {
  return (
    <div className="flex min-h-full flex-col">
      <AgentHome
        {...homeProps}
        executionTargetLocked={false}
        modeSwitcher={
          <HomeModeSwitcher
            mode={homeProps.mode ?? "agent"}
            onBlockedAgentSelect={onBlockedAgentSelect}
            onModeChange={(next) => {
              const knownTier =
                flagsTier ??
                (isSettingsTierLoaded
                  ? isSettingsFree
                    ? "free"
                    : "paid"
                  : null);
              const probe = resolveChatExperience({
                agentEnabled: homeProps.flags["agent.enabled"],
                isDesktop,
                mode: next,
                tier: knownTier,
              });
              if (probe.status === "blocked") {
                onBlockedAgentSelect?.();
                return;
              }
              if (!isNewChat && next !== homeProps.mode) {
                onRequestPreserveDraft();
              }
              onSetMode(next);
              if (!isNewChat && next !== homeProps.mode) {
                onNavigateHome();
              }
            }}
          />
        }
      />
    </div>
  );
}
