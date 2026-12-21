"use client";

import type { AgentMode } from "@/lib/agent/channel";
import { isLucideIconName } from "@/lib/plugins/core/icon-allowlist";
import type { UserPluginView } from "@/lib/plugins/core/user-plugin-input";
import type { AppManifest } from "@/lib/tools-platform/manifest";
import type {
  CommunityAppInitial,
  DraftHttpTool,
} from "./plugin-designer-sections";

export type PluginKind = "http" | "mcp" | "oauth";

export const userPluginFieldClass = "field-input h-11 w-full text-sm sm:h-9";

export const MODE_LABELS: Record<AgentMode, string> = {
  agent: "Agent",
  chat: "Chat",
  may: "May",
  plan: "Plan",
};

export function iconRefFromValue(value: string): AppManifest["icon"] {
  if (value.startsWith("/plugins/") && value.endsWith(".svg")) {
    return { src: value, type: "image" };
  }
  return { name: isLucideIconName(value) ? value : "Puzzle", type: "lucide" };
}

export function initialIconString(
  initial?: UserPluginView | null,
  communityApp?: CommunityAppInitial | null
): string {
  if (initial?.icon) return initial.icon;
  const icon = communityApp?.icon;
  if (icon?.type === "image" && icon.src) return icon.src;
  if (icon?.type === "lucide" && icon.name) return icon.name;
  return "Puzzle";
}

export function slugFromName(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function initialDraftTools(
  communityApp?: CommunityAppInitial | null
): DraftHttpTool[] {
  const tools = communityApp?.manifest?.tools ?? [];
  if (tools.length === 0) {
    return [
      {
        description: "Récupère le statut principal du service.",
        effects: ["read"],
        id: "fetch_status",
        key: "tool-init-1",
        label: "Lire le statut",
        method: "GET",
        pathTemplate: "/status",
        systemHint: "",
      },
    ];
  }
  return tools.map((tool, index) => ({
    description: tool.description,
    effects: tool.effects,
    id: tool.id,
    key: `tool-init-${index}-${tool.id}`,
    label: tool.label,
    method: tool.http?.method ?? "GET",
    pathTemplate: tool.http?.pathTemplate ?? "/status",
    systemHint: tool.systemHint ?? "",
  }));
}
