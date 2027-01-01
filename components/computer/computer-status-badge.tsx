"use client";

import {
  AlertTriangleIcon,
  HandIcon,
  Loader2Icon,
  LockIcon,
  MonitorIcon,
  MoonIcon,
} from "@mdevs/icons";
import type { MayComputerLiveStateDTO } from "@/lib/may/computer/constants";
import { cn } from "@/lib/utils";

export type ComputerBadgeKind =
  | "locked"
  | "incident"
  | "user_control"
  | "starting"
  | "queued"
  | "active_ai"
  | "ready"
  | "sleeping";

export function resolveComputerBadge(params: {
  isFree?: boolean;
  live: MayComputerLiveStateDTO | null;
}): {
  dotClass: string;
  kind: ComputerBadgeKind;
  label: string;
  shortLabel: string;
  toneClass: string;
} {
  if (params.isFree) {
    return {
      dotClass: "bg-muted-foreground/50",
      kind: "locked",
      label: "Réservée Plus/Pro/Max",
      shortLabel: "VM",
      toneClass: "border-border/60 bg-muted/40 text-muted-foreground",
    };
  }
  const live = params.live;
  if (!live) {
    return {
      dotClass: "bg-muted-foreground/50",
      kind: "sleeping",
      label: "En veille",
      shortLabel: "VM",
      toneClass: "border-border/60 bg-card/70 text-muted-foreground",
    };
  }
  if (
    !live.available ||
    live.vmStatus === "error" ||
    live.vmStatus === "missing"
  ) {
    return {
      dotClass: "bg-destructive",
      kind: "incident",
      label: "Indisponible",
      shortLabel: "Hors ligne",
      toneClass: "border-destructive/30 bg-destructive/10 text-destructive",
    };
  }
  if (live.controlOwner === "user" && live.session?.status === "active") {
    return {
      dotClass: "bg-warning animate-pulse",
      kind: "user_control",
      label: "Contrôle utilisateur",
      shortLabel: "En main",
      toneClass: "border-warning/40 bg-warning/10 text-warning",
    };
  }
  if (live.queue?.status === "waiting") {
    return {
      dotClass: "bg-info animate-pulse",
      kind: "queued",
      label: `En file (#${live.queue.position})`,
      shortLabel: `File #${live.queue.position}`,
      toneClass: "border-info/30 bg-info/10 text-info",
    };
  }
  if (live.session?.status === "starting" || live.vmStatus === "starting") {
    return {
      dotClass: "bg-info animate-pulse",
      kind: "starting",
      label: "Démarrage…",
      shortLabel: "Démarrage",
      toneClass: "border-info/30 bg-info/10 text-info",
    };
  }
  if (live.session?.status === "active") {
    return {
      dotClass: "bg-info animate-pulse",
      kind: "active_ai",
      label: "Utilisée par l'IA",
      shortLabel: "Active",
      toneClass: "border-info/30 bg-info/10 text-info",
    };
  }
  if (live.vmStatus === "running") {
    return {
      dotClass: "bg-success",
      kind: "ready",
      label: "Allumée (prête)",
      shortLabel: "Prête",
      toneClass: "border-success/30 bg-success/10 text-success",
    };
  }
  return {
    dotClass: "bg-muted-foreground/60",
    kind: "sleeping",
    label: "En veille",
    shortLabel: "Veille",
    toneClass: "border-border/60 bg-muted/40 text-muted-foreground",
  };
}

export function ComputerStatusBadge({
  className,
  compact = false,
  isFree = false,
  live,
}: {
  className?: string;
  compact?: boolean;
  isFree?: boolean;
  live: MayComputerLiveStateDTO | null;
}) {
  const badge = resolveComputerBadge({ isFree, live });
  const Icon =
    badge.kind === "locked"
      ? LockIcon
      : badge.kind === "incident"
        ? AlertTriangleIcon
        : badge.kind === "user_control"
          ? HandIcon
          : badge.kind === "starting" || badge.kind === "queued"
            ? Loader2Icon
            : badge.kind === "active_ai" || badge.kind === "ready"
              ? MonitorIcon
              : MoonIcon;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none",
        badge.toneClass,
        className
      )}
    >
      <Icon
        className={cn(
          "size-3 shrink-0",
          (badge.kind === "starting" || badge.kind === "queued") &&
            "animate-spin"
        )}
      />
      <span className="truncate">
        {compact ? badge.shortLabel : badge.label}
      </span>
    </span>
  );
}
