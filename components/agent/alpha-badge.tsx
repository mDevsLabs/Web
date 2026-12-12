"use client";

import { FlaskConicalIcon, ShieldCheckIcon, SparklesIcon } from "@mdevs/icons";
import { type AgentChannel, getAgentChannelInfo } from "@/lib/agent/channel";
import { cn } from "@/lib/utils";

// Badge de canal (Alpha aujourd'hui, Beta puis Stable sans toucher au reste de
// l'interface) : la valeur vient de la constante AGENT_CHANNEL.

const CHANNEL_STYLES: Record<AgentChannel, string> = {
  alpha: "border-warning/40 bg-warning/10 text-warning",
  beta: "border-info/40 bg-info/10 text-info",
  stable: "border-success/40 bg-success/10 text-success",
};

const CHANNEL_ICONS: Record<AgentChannel, typeof FlaskConicalIcon> = {
  alpha: FlaskConicalIcon,
  beta: SparklesIcon,
  stable: ShieldCheckIcon,
};

export function AgentChannelBadge({
  className,
  channel,
}: {
  channel?: AgentChannel;
  className?: string;
}) {
  const info = getAgentChannelInfo(channel);
  if (info.channel === "stable") {
    return null;
  }
  const Icon = CHANNEL_ICONS[info.channel];

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
        CHANNEL_STYLES[info.channel],
        className
      )}
      data-testid="agent-channel-badge"
    >
      <Icon aria-hidden className="size-3" />
      {info.label}
    </span>
  );
}

export function AgentChannelNotice({
  channel,
  className,
}: {
  channel?: AgentChannel;
  className?: string;
}) {
  const info = getAgentChannelInfo(channel);
  if (!info.notice) {
    return null;
  }

  return (
    <p
      className={cn(
        "text-[11.5px] leading-relaxed text-muted-foreground",
        className
      )}
    >
      {info.notice}
    </p>
  );
}
