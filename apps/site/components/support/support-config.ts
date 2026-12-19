import type { IconProps } from "@mdevs/icons";
import { AlertCircleIcon as AlertCircle, ArchiveIcon as Archive, CheckCircle2Icon as CheckCircle2, ClockIcon as Clock, RotateCcwIcon as RotateCcw, ZapIcon as Zap } from "@mdevs/icons";
import type { SupportTicketStatus } from "@/app/actions/support-utils";

export type SupportPriority = "low" | "medium" | "high" | "urgent";

export type SupportPriorityOption = {
  id: SupportPriority;
  name: string;
  desc: string;
  badgeColor: string;
  activeColor: string;
};

export const PRIORITY_OPTIONS = [
  {
    id: "low",
    name: "Faible",
    desc: "Question générale ou amélioration mineure",
    badgeColor: "border-zinc-200 bg-zinc-50 text-zinc-800",
    activeColor: "ring-2 ring-zinc-700 bg-zinc-50/80 border-zinc-700 text-zinc-900",
  },
  {
    id: "medium",
    name: "Normale",
    desc: "Dysfonctionnement partiel ou demande standard",
    badgeColor: "border-zinc-200 bg-zinc-50 text-zinc-800",
    activeColor: "ring-2 ring-zinc-700 bg-zinc-50/80 border-zinc-700 text-zinc-900",
  },
  {
    id: "high",
    name: "Haute",
    desc: "Impact sérieux sur votre flux de travail",
    badgeColor: "border-orange-200 bg-orange-50 text-orange-700",
    activeColor: "ring-2 ring-orange-500 bg-orange-50/80 border-orange-500 text-orange-800",
  },
  {
    id: "urgent",
    name: "Critique",
    desc: "Panne bloquante ou interruption totale",
    badgeColor: "border-red-200 bg-red-50 text-red-700",
    activeColor: "ring-2 ring-red-500 bg-red-50/80 border-red-500 text-red-800",
  },
] as const satisfies readonly SupportPriorityOption[];

export type SupportTicketStatusVisual = {
  label: string;
  bg: string;
  icon: React.ComponentType<any>;
};

export const STATUS_CONFIG: Record<SupportTicketStatus, SupportTicketStatusVisual> = {
  open: { label: "Ouvert", bg: "bg-zinc-50 text-zinc-800 border-zinc-200", icon: Clock },
  in_progress: { label: "En cours", bg: "bg-amber-50 text-amber-700 border-amber-200", icon: Zap },
  waiting_user: { label: "En attente", bg: "bg-zinc-50 text-zinc-800 border-zinc-200", icon: AlertCircle },
  resolved: { label: "Résolu", bg: "bg-zinc-50 text-zinc-800 border-zinc-200", icon: CheckCircle2 },
  closed: { label: "Fermé", bg: "bg-slate-100 text-slate-700 border-slate-200", icon: CheckCircle2 },
  reopened: { label: "Réouvert", bg: "bg-orange-50 text-orange-700 border-orange-200", icon: RotateCcw },
  archived: { label: "Archivé", bg: "bg-slate-100 text-slate-600 border-slate-200", icon: Archive },
};

export const PRIORITY_BADGES: Record<SupportPriority, { label: string; bg: string }> = {
  urgent: { label: "Critique", bg: "bg-red-100 text-red-700 border-red-200" },
  high: { label: "Haute", bg: "bg-orange-100 text-orange-700 border-orange-200" },
  medium: { label: "Normale", bg: "bg-zinc-100 text-zinc-800 border-zinc-200" },
  low: { label: "Faible", bg: "bg-zinc-100 text-zinc-800 border-zinc-200" },
};
